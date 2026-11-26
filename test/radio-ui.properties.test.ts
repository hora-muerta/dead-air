import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { UI } from '../src/player/i18n.ts';
import { intentFromAllowed, pickLang } from '../src/intent/matcher.ts';
import { noticeText, startState, stationLabel, stationOrder, stepStation, tunePlan, type StationId, type StationInfo } from '../src/player/dial.ts';
import { initialState, step } from '../src/engine/step.ts';
import { loadSave, parseWorld, serializeState } from '../src/engine/serialize.ts';
import type { Cue, EngineEvent, GameState, Intent, Lang, Level, SysSay, World } from '../src/engine/types.ts';
import { arbIntent, arbIntentSequence, arbValidWorld } from './arbitraries.ts';
import { SAY_MAX, focusSurfaceAfter, liveText, optionKeyIntent, routeEvents, sayText, shouldTick, type FocusHolder, type RouteCtx, type TickGate, type UiEffect } from '../src/player/routing.ts';
import { INTENSITY_CEILING, clampLevel, intensityIntent } from '../src/player/intensity.ts';
import { initialLoading, loadingStep, markSentenceStarts, type LoadingInput, type LoadingModel } from '../src/player/loading.ts';
import { PROFILE_MAX, bulletinName, parseProfile, profileField, serializeProfile, type Profile } from '../src/player/profile.ts';
import { sanitizeName } from '../src/intent/answer.ts';
import { lineCatalog } from '../src/engine/assets.ts';
import type { Node, SystemLinesFile } from '../src/engine/types.ts';
import { segmentsFor } from '../src/player/segments.ts';
import { playSentence, type SentenceDeps } from '../src/player/sentence.ts';
import { LIVE_NAME, WebAudioSpatialMixer, type NarrationSource } from '../src/adapters/web-audio-mixer.ts';
import { LiveLlmMapper } from '../src/adapters/live-llm-mapper.ts';
import { FADE_MS, blipMarks, fadeMarks, type Mark } from '../src/player/visualizer.ts';
import type { RadarBlip } from '../src/engine/radar.ts';
import { voiceRows, type VoiceRow } from '../src/player/credits.ts';

const RUNS = { numRuns: 200 };
const LANGS: readonly Lang[] = ['en', 'es'];

/** Every leaf key path of a UI_Strings tree; array entries are walked by index. */
function keyPaths(node: unknown, prefix: readonly string[] = []): string[][] {
  if (Array.isArray(node)) return node.flatMap((v, i) => keyPaths(v, [...prefix, String(i)]));
  if (node !== null && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => keyPaths(v, [...prefix, k]));
  }
  return [[...prefix]];
}

/** Value at a key path, or `undefined` when any step is missing. */
function at(node: unknown, path: readonly string[]): unknown {
  let cur: unknown = node;
  for (const k of path) {
    if (cur === null || typeof cur !== 'object' || !Object.hasOwn(cur, k)) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

const joined = (lang: Lang) => new Set(keyPaths(UI[lang]).map((p) => p.join('.')));

describe('UI_Strings key paths', () => {
  it('walks array entries by index', () => {
    const en = joined('en');
    expect(en.has('intensityText.0')).toBe(true);
    expect(en.has('intensityText.2')).toBe(true);
    expect(en.has('controls.0')).toBe(true);
    expect(en.has('intensityText')).toBe(false);
  });
});

// Feature: haunted-radio-ui, Property 20: UI_Strings key parity
// **Validates: Requirements 14.3**
describe('Property 20: UI_Strings key parity', () => {
  const union = [...new Set([...joined('en'), ...joined('es')])].sort();

  it('both locales define the same key paths and every value is a non-empty string', () => {
    expect([...joined('en')].sort()).toEqual([...joined('es')].sort());
    fc.assert(
      fc.property(fc.constantFrom(...union), fc.constantFrom(...LANGS), (path, lang) => {
        const value = at(UI[lang], path.split('.'));
        expect(typeof value, `${lang}.${path}`).toBe('string');
        expect((value as string).trim().length, `${lang}.${path}`).toBeGreaterThan(0);
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 27: Default locale from the browser language
// **Validates: Requirements 14.1**
describe('Property 27: Default locale from the browser language', () => {
  /** Oracle: trim the whole value, take the part before the first `-` or `_`, compare case-insensitively. */
  const expected = (b: string): Lang => (b.trim().split(/[-_]/)[0]?.toLowerCase() === 'es' ? 'es' : 'en');

  const pad = fc.constantFrom('', ' ', '  ', '\t', '\n', ' \t');
  const esCase = fc.constantFrom('es', 'ES', 'Es', 'eS');
  const sep = fc.constantFrom('-', '_');
  /** `es` in any case, optionally followed by `-` or `_` and any region text, with outer padding. */
  const esTag = fc
    .tuple(pad, esCase, fc.option(fc.tuple(sep, fc.string({ maxLength: 12 })), { nil: undefined }), pad)
    .map(([l, p, rest, r]) => `${l}${p}${rest ? rest[0] + rest[1] : ''}${r}`);
  const anyText = fc.oneof(fc.string(), fc.string({ unit: 'grapheme' }), fc.constant(''));

  it('returns es for any es primary subtag in any case with - or _', () => {
    fc.assert(
      fc.property(esTag, (b) => {
        expect(pickLang(b), JSON.stringify(b)).toBe('es');
      }),
      RUNS,
    );
  });

  it('matches the oracle for random text and returns en when the primary subtag is not es', () => {
    fc.assert(
      fc.property(fc.oneof(anyText, esTag), (b) => {
        const got = pickLang(b);
        expect(got, JSON.stringify(b)).toBe(expected(b));
        expect(LANGS).toContain(got);
      }),
      RUNS,
    );
  });

  it('examples: empty, es variants and other languages', () => {
    expect(pickLang('')).toBe('en');
    expect(pickLang('es')).toBe('es');
    expect(pickLang('es-MX')).toBe('es');
    expect(pickLang('ES_mx')).toBe('es');
    expect(pickLang('en-US')).toBe('en');
    expect(pickLang('esperanto')).toBe('en');
    expect(pickLang('fr-ES')).toBe('en');
  });
});

// Feature: haunted-radio-ui, Property 6: Dial order and labels
// **Validates: Requirements 2.1, 2.9, 12.6**
describe('Property 6: Dial order and labels', () => {
  const IDS = ['tower', 'maze', 'booth'] as const;
  /** Markup and quoting characters mixed into random text, so titles must pass through literally. */
  const markup = fc.constantFrom('<', '>', '&', '"', "'", '<b>', '</p>', '<script>', '&amp;', '&lt;', '<!--', '`', '${x}');
  const title = fc.oneof(
    fc.string(),
    fc.array(fc.oneof(markup, fc.string({ maxLength: 4 })), { maxLength: 8 }).map((parts) => parts.join('')),
  );
  const titles = fc.record({ en: title, es: title });
  /** Three distinct frequencies in tenths of a MHz (87.5 to 108.0), or the real Station frequencies. */
  const dials = fc.oneof(
    fc.uniqueArray(fc.integer({ min: 875, max: 1080 }), { minLength: 3, maxLength: 3 }).map((xs) => xs.map((x) => x / 10)),
    fc.constant([88.3, 94.7, 101.1]),
  );
  const stations = fc
    .tuple(dials, fc.tuple(titles, titles, titles))
    .map(([ds, ts]) => IDS.map((id, i): StationInfo => ({ id, dial: ds[i]!, title: ts[i]! })));
  /** A permutation of the three Stations. */
  const permuted = stations.chain((sts) => fc.shuffledSubarray(sts, { minLength: 3, maxLength: 3 }));

  it('stationOrder returns the same Stations in strictly ascending dial order without mutating the input', () => {
    fc.assert(
      fc.property(permuted, (input) => {
        const before = [...input];
        const order = stationOrder(input);
        expect(input).toEqual(before);
        expect(order).toHaveLength(3);
        expect(new Set(order)).toEqual(new Set(input));
        for (let i = 1; i < order.length; i++) expect(order[i]!.dial).toBeGreaterThan(order[i - 1]!.dial);
      }),
      RUNS,
    );
  });

  it('stationLabel contains the frequency to one decimal and the title character for character', () => {
    fc.assert(
      fc.property(permuted, fc.constantFrom(...LANGS), (input, lang) => {
        for (const st of stationOrder(input)) {
          const label = stationLabel(st, lang);
          expect(label).toContain(st.dial.toFixed(1));
          expect(label).toContain(st.title[lang]);
        }
      }),
      RUNS,
    );
  });

  it('examples: real frequencies in any input order and a markup title kept literally', () => {
    const real: StationInfo[] = [
      { id: 'booth', dial: 101.1, title: { en: 'The Booth', es: 'La Cabina' } },
      { id: 'tower', dial: 88.3, title: { en: 'The Tower', es: 'La Torre' } },
      { id: 'maze', dial: 94.7, title: { en: 'The Mirror Maze', es: 'El Laberinto' } },
    ];
    expect(stationOrder(real).map((st) => st.dial)).toEqual([88.3, 94.7, 101.1]);
    const odd: StationInfo = { id: 'tower', dial: 90, title: { en: '<b>&amp;</b>', es: '"<x>"' } };
    expect(stationLabel(odd, 'en')).toBe('90.0 · <b>&amp;</b>');
    expect(stationLabel(odd, 'es')).toBe('90.0 · "<x>"');
  });
});

// Feature: haunted-radio-ui, Property 7: Dial wrap-around
// **Validates: Requirements 2.3, 2.4, 2.11**
describe('Property 7: Dial wrap-around', () => {
  const REAL_IDS: readonly StationId[] = ['tower', 'maze', 'booth'];
  /** n >= 1 Stations with distinct ids and distinct frequencies (tenths of a MHz), in random input order.
   *  Lists longer than the three real ids use synthetic ids: stepStation only compares ids for equality. */
  const stationList = fc
    .uniqueArray(fc.integer({ min: 875, max: 1080 }), { minLength: 1, maxLength: 8 })
    .map((tenths) =>
      tenths.map((x, i): StationInfo => ({
        id: (tenths.length <= REAL_IDS.length ? REAL_IDS[i]! : `st${i}`) as StationId,
        dial: x / 10,
        title: { en: `S${i}`, es: `E${i}` },
      })),
    );
  const dirs = fc.array(fc.constantFrom<1 | -1>(1, -1), { maxLength: 30 });
  const scenario = stationList.chain((sts) => fc.tuple(fc.constant(sts), fc.nat({ max: sts.length - 1 }), dirs));

  it('+1 moves to the next higher frequency or wraps highest to lowest; -1 mirrors it', () => {
    fc.assert(
      fc.property(scenario, ([input, start, steps]) => {
        const order = stationOrder(input);
        const n = order.length;
        const indexOf = (id: StationId) => order.findIndex((st) => st.id === id);
        let cur = order[start]!.id;
        for (const dir of steps) {
          const i = indexOf(cur);
          const next = stepStation(order, cur, dir);
          const j = indexOf(next);
          expect(j).toBeGreaterThanOrEqual(0);
          if (n === 1) {
            expect(next).toBe(cur);
          } else if (dir === 1) {
            if (i === n - 1) expect(j).toBe(0);
            else expect(order[j]!.dial).toBe(Math.min(...order.filter((st) => st.dial > order[i]!.dial).map((st) => st.dial)));
          } else {
            if (i === 0) expect(j).toBe(n - 1);
            else expect(order[j]!.dial).toBe(Math.max(...order.filter((st) => st.dial < order[i]!.dial).map((st) => st.dial)));
          }
          cur = next;
        }
      }),
      RUNS,
    );
  });

  it('+1 then -1 returns the start Station, and n steps of +1 return the start Station', () => {
    fc.assert(
      fc.property(scenario, ([input, start, steps]) => {
        const order = stationOrder(input);
        // Reach a random start by walking the direction sequence from the generated index.
        const from = steps.reduce<StationId>((id, d) => stepStation(order, id, d), order[start]!.id);
        expect(stepStation(order, stepStation(order, from, 1), -1)).toBe(from);
        expect(stepStation(order, stepStation(order, from, -1), 1)).toBe(from);
        let cur = from;
        for (let k = 0; k < order.length; k++) cur = stepStation(order, cur, 1);
        expect(cur).toBe(from);
      }),
      RUNS,
    );
  });

  it('examples: real frequencies wrap at both ends; a single Station stays put', () => {
    const order = stationOrder([
      { id: 'booth', dial: 101.1, title: { en: 'The Booth', es: 'La Cabina' } },
      { id: 'tower', dial: 88.3, title: { en: 'The Tower', es: 'La Torre' } },
      { id: 'maze', dial: 94.7, title: { en: 'The Mirror Maze', es: 'El Laberinto' } },
    ]);
    expect(stepStation(order, 'tower', 1)).toBe('maze');
    expect(stepStation(order, 'booth', 1)).toBe('tower');
    expect(stepStation(order, 'tower', -1)).toBe('booth');
    const one = [order[0]!];
    expect(stepStation(one, 'tower', 1)).toBe('tower');
    expect(stepStation(one, 'tower', -1)).toBe('tower');
  });
});

// Feature: haunted-radio-ui, Property 8: Station switch plan
// **Validates: Requirements 2.5, 2.6, 2.7, 2.8**
describe('Property 8: Station switch plan', () => {
  const station = fc.constantFrom<StationId>('tower', 'maze', 'booth');
  /** Half the runs re-select the current Station, so the noop branch is exercised often. */
  const pair = fc.oneof(
    station.map((s): [StationId, StationId] => [s, s]),
    fc.tuple(station, station),
  );

  it('returns noop exactly when the Stations are equal; otherwise switch with the two flags copied', () => {
    fc.assert(
      fc.property(pair, fc.boolean(), fc.boolean(), ([current, next], clipPlaying, hasSave) => {
        const plan = tunePlan(current, next, clipPlaying, hasSave);
        if (current === next) {
          expect(plan).toEqual({ kind: 'noop' });
        } else {
          expect(plan).toEqual({ kind: 'switch', stopNarrationFirst: clipPlaying, sendRepeat: hasSave });
        }
      }),
      RUNS,
    );
  });

  it('examples: re-select is a noop even while a clip plays with a save; a switch copies each flag', () => {
    expect(tunePlan('maze', 'maze', true, true)).toEqual({ kind: 'noop' });
    expect(tunePlan('tower', 'booth', true, false)).toEqual({ kind: 'switch', stopNarrationFirst: true, sendRepeat: false });
    expect(tunePlan('booth', 'tower', false, true)).toEqual({ kind: 'switch', stopNarrationFirst: false, sendRepeat: true });
  });
});

// Feature: haunted-radio-ui, Property 9: Starting state
// **Validates: Requirements 1.5, 1.7, 2.7, 4.2, 4.5**
describe('Property 9: Starting state', () => {
  const WORLDS: World[] = ['tower', 'maze', 'booth'].map((id) => parseWorld(readFileSync(`story/${id}.json`, 'utf8')));
  const world = fc.constantFrom(...WORLDS);
  const lang = fc.constantFrom(...LANGS);
  const name = fc.option(fc.oneof(fc.string(), fc.constantFrom('Ana', 'José', '<b>x</b>', '')), { nil: null });

  /** A valid saved state: initialState then engine steps from random Intents, kept only if loadSave accepts it. */
  const saved = fc
    .tuple(world, lang, name, arbIntentSequence)
    .map(([w, l0, n0, intents]) => {
      const s = intents.reduce<GameState>((st, i) => step(w, st, i), initialState(w, l0, n0));
      return { w, s: loadSave(serializeState(s), w) };
    })
    .filter((x): x is { w: World; s: GameState } => x.s !== null);

  it('a valid save is kept except lang, playerName and events; intensity is kept', () => {
    fc.assert(
      fc.property(saved, lang, name, ({ w, s }, l, n) => {
        const before = structuredClone(s);
        const got = startState(w, s, l, n);
        expect(got).toEqual({ ...before, lang: l, playerName: n, events: [] });
        expect(got.intensity).toBe(before.intensity);
        expect(s).toEqual(before);
      }),
      RUNS,
    );
  });

  it('with no save it equals initialState for the world, locale and name', () => {
    fc.assert(
      fc.property(world, lang, name, (w, l, n) => {
        expect(startState(w, null, l, n)).toEqual(initialState(w, l, n));
      }),
      RUNS,
    );
  });

  it('examples: a level-3 save stays level 3; no save starts at the start node at level 1', () => {
    const w = WORLDS[0]!;
    const s = step(w, initialState(w, 'en', 'Old'), { type: 'set_intensity', level: 3 });
    const got = startState(w, s, 'es', null);
    expect(got.intensity).toBe(3);
    expect(got.lang).toBe('es');
    expect(got.playerName).toBeNull();
    expect(got.events).toEqual([]);
    const fresh = startState(w, null, 'en', 'Ana');
    expect(fresh.nodeId).toBe(w.startNodeId);
    expect(fresh.intensity).toBe(1);
    expect(fresh.playerName).toBe('Ana');
  });
});

// Feature: haunted-radio-ui, Property 23: Content notice fallback
// **Validates: Requirements 10.2**
describe('Property 23: Content notice fallback', () => {
  /** Whitespace that String.prototype.trim removes, including Unicode spaces and line terminators. */
  const ws = fc.constantFrom(' ', '\t', '\n', '\r', '\v', '\f', '\u00A0', '\u1680', '\u2003', '\u2028', '\u2029', '\u3000', '\uFEFF');
  const blank = fc.array(ws, { maxLength: 6 }).map((xs) => xs.join(''));
  /** Any text, blank text, or a single visible character padded with whitespace. */
  const text = fc.oneof(
    fc.string(),
    fc.string({ unit: 'grapheme' }),
    blank,
    fc.tuple(blank, fc.constantFrom('a', 'ñ', '<', '0', '\u200B'), blank).map(([l, c, r]) => l + c + r),
  );
  const notice = fc.record({ en: text, es: text });
  /** Oracle: has a character that is not whitespace in the trim sense. */
  const visible = (s: string) => /\S/u.test(s);

  it('es returns the Spanish text when it has a visible character and the English text otherwise; en is always English', () => {
    fc.assert(
      fc.property(notice, (contentNotice) => {
        const w = { contentNotice };
        expect(noticeText(w, 'es'), JSON.stringify(contentNotice)).toBe(visible(contentNotice.es) ? contentNotice.es : contentNotice.en);
        expect(noticeText(w, 'en'), JSON.stringify(contentNotice)).toBe(contentNotice.en);
      }),
      RUNS,
    );
  });

  it('examples: blank and whitespace-only Spanish fall back; padded Spanish is kept as is', () => {
    expect(noticeText({ contentNotice: { en: 'Notice', es: '' } }, 'es')).toBe('Notice');
    expect(noticeText({ contentNotice: { en: 'Notice', es: ' \u00A0\n' } }, 'es')).toBe('Notice');
    expect(noticeText({ contentNotice: { en: 'Notice', es: ' Aviso ' } }, 'es')).toBe(' Aviso ');
    expect(noticeText({ contentNotice: { en: 'Notice', es: 'Aviso' } }, 'en')).toBe('Notice');
  });
});

// Feature: haunted-radio-ui, Property 10: Intensity clamping
// **Validates: Requirements 4.1, 4.4**
describe('Property 10: Intensity clamping', () => {
  const LEVELS = [1, 2, 3] as const;
  /** Any double (NaN, ±Infinity, -0 included), plus values near the levels, half-way points and far out of range. */
  const raw = fc.oneof(
    fc.double(),
    fc.constantFrom(Number.NaN, Infinity, -Infinity, -0, 0, 0.5, 1.5, 2.5, 3.5, -1, -2.5, Number.MAX_VALUE, -Number.MAX_VALUE, Number.MIN_VALUE),
    fc.double({ min: -2, max: 6, noNaN: true }),
    fc.integer({ min: -1000, max: 1000 }),
  );

  it('returns 1, 2 or 3; the nearest level for any non-NaN input; 1 for NaN; and is idempotent', () => {
    fc.assert(
      fc.property(raw, (x) => {
        const got = clampLevel(x);
        expect(LEVELS, String(x)).toContain(got);
        expect(INTENSITY_CEILING).toBe(3);
        if (Number.isNaN(x)) {
          expect(got).toBe(1);
        } else {
          // No allowed level is strictly nearer to x than the returned one (ties may go either way).
          for (const l of LEVELS) expect(Math.abs(x - got), `${x} vs ${l}`).toBeLessThanOrEqual(Math.abs(x - l));
        }
        expect(clampLevel(got)).toBe(got);
      }),
      { numRuns: 500 },
    );
  });

  it('examples: NaN, infinities, negatives, fractions and the levels themselves', () => {
    expect(clampLevel(Number.NaN)).toBe(1);
    expect(clampLevel(Infinity)).toBe(3);
    expect(clampLevel(-Infinity)).toBe(1);
    expect(clampLevel(-5)).toBe(1);
    expect(clampLevel(-0)).toBe(1);
    expect(clampLevel(1.4)).toBe(1);
    expect(clampLevel(1.6)).toBe(2);
    expect(clampLevel(2.4)).toBe(2);
    expect(clampLevel(7.9)).toBe(3);
    for (const l of LEVELS) expect(clampLevel(l)).toBe(l);
  });
});

// Feature: haunted-radio-ui, Property 11: Intensity Intent only on a real change
// **Validates: Requirements 4.3, 4.4, 4.10**
describe('Property 11: Intensity Intent only on a real change', () => {
  const level = fc.constantFrom<Level>(1, 2, 3);
  /** Any double, values near the levels, and out-of-range values, so both the null and the Intent branches run often. */
  const knob = fc.oneof(
    fc.double(),
    fc.constantFrom(Number.NaN, Infinity, -Infinity, -0, 0, 0.5, 1.5, 2.5, 3.5, 4, 99, -7),
    fc.double({ min: -2, max: 6, noNaN: true }),
    level,
  );
  const state = fc.option(fc.record({ intensity: level }), { nil: null });

  it('null with no state or no change; otherwise one set_intensity at clampLevel(knob), within 1..ceiling', () => {
    fc.assert(
      fc.property(knob, state, (x, s) => {
        const before = s ? { ...s } : null;
        const got = intensityIntent(x, s);
        if (s === null || clampLevel(x) === s.intensity) {
          expect(got, String(x)).toBeNull();
        } else {
          expect(got, String(x)).toEqual({ type: 'set_intensity', level: clampLevel(x) });
          const lvl = (got as { level: number }).level;
          expect(lvl).toBeGreaterThanOrEqual(1);
          expect(lvl).toBeLessThanOrEqual(INTENSITY_CEILING);
          expect(lvl).not.toBe(s.intensity);
        }
        expect(s).toEqual(before);
      }),
      { numRuns: 500 },
    );
  });

  it('examples: no state, same level, a fraction rounding to the same level, and a real change above the ceiling', () => {
    expect(intensityIntent(3, null)).toBeNull();
    expect(intensityIntent(2, { intensity: 2 })).toBeNull();
    expect(intensityIntent(2.4, { intensity: 2 })).toBeNull();
    expect(intensityIntent(Number.NaN, { intensity: 1 })).toBeNull();
    expect(intensityIntent(Number.NaN, { intensity: 3 })).toEqual({ type: 'set_intensity', level: 1 });
    expect(intensityIntent(99, { intensity: 1 })).toEqual({ type: 'set_intensity', level: 3 });
    expect(intensityIntent(99, { intensity: 3 })).toBeNull();
  });
});

// Feature: haunted-radio-ui, Property 12: Static plays only on the R3.1 triggers, once per Loading_State
// **Validates: Requirements 3.1, 3.7, 3.11, 3.12, 3.13, 3.14**
describe('Property 12: Static plays only on the R3.1 triggers, once per Loading_State', () => {
  type IdPick = { pick: 'current' } | { pick: 'past'; index: number } | { pick: 'random'; id: number };
  type Step =
    | { kind: 'trigger'; reason: 'first_start' | 'station' | 'retry' }
    | { kind: 'sentence_start' }
    | { kind: 'delay500' | 'started' | 'missing'; id: IdPick };
  /** Ids are picked against the live model: the current watch, an id handed out earlier (stale), or any small number. */
  const idPick: fc.Arbitrary<IdPick> = fc.oneof(
    { weight: 3, arbitrary: fc.constant<IdPick>({ pick: 'current' }) },
    { weight: 1, arbitrary: fc.nat(50).map<IdPick>((index) => ({ pick: 'past', index })) },
    { weight: 1, arbitrary: fc.integer({ min: -2, max: 60 }).map<IdPick>((id) => ({ pick: 'random', id })) },
  );
  const stepArb: fc.Arbitrary<Step> = fc.oneof(
    fc.constantFrom<'first_start' | 'station' | 'retry'>('first_start', 'station', 'retry').map<Step>((reason) => ({ kind: 'trigger', reason })),
    fc.constant<Step>({ kind: 'sentence_start' }),
    fc.record({ kind: fc.constantFrom<'delay500' | 'started' | 'missing'>('delay500', 'started', 'missing'), id: idPick }),
  );

  /** Turns a generated step into a concrete LoadingInput for the current model; `handed` lists every id seen so far. */
  function resolve(s: Step, m: LoadingModel, handed: readonly number[]): LoadingInput {
    if (s.kind === 'trigger' || s.kind === 'sentence_start') return s;
    let id: number;
    if (s.id.pick === 'current') id = m.watch?.id ?? m.nextId;
    else if (s.id.pick === 'past') id = handed.length ? handed[s.id.index % handed.length]! : m.nextId + s.id.index;
    else id = s.id.id;
    return { kind: s.kind, id };
  }

  it('one play_static per trigger or silent watched delay500, none otherwise; count equals Loading_States opened', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60 }), (steps) => {
        let m: LoadingModel = initialLoading;
        const handed: number[] = [];
        const opened = new Set<number>();
        let statics = 0;
        for (const s of steps) {
          const input = resolve(s, m, handed);
          const before = structuredClone(m);
          const { model, effects } = loadingStep(m, input);
          const nStatic = effects.filter((e) => e.kind === 'play_static').length;
          statics += nStatic;
          expect(m, 'loadingStep must not mutate its model').toEqual(before);

          const isCurrent = 'id' in input && m.watch !== null && m.watch.id === input.id;
          switch (input.kind) {
            case 'trigger':
              // R3.1 (a) to (c), R3.11, R3.12, R3.13: exactly one new Loading_State replaces any prior one.
              expect(nStatic).toBe(1);
              expect(model.active).not.toBeNull();
              expect(model.active!.reason).toBe(input.reason);
              expect(model.active!.id).not.toBe(m.active?.id);
              expect(model.watch).toBeNull();
              break;
            case 'sentence_start':
              // R3.14: a new sentence only arms a watch; it never opens or ends a Loading_State.
              expect(nStatic).toBe(0);
              expect(model.active).toEqual(m.active);
              break;
            case 'delay500':
              // R3.1 (d): static only when the watched sentence is still silent and nothing is loading.
              expect(nStatic).toBe(isCurrent && m.active === null ? 1 : 0);
              if (nStatic === 1) expect(model.active?.reason).toBe('sentence');
              break;
            case 'started':
            case 'missing':
              expect(nStatic).toBe(0);
              // R3.7: the requested audio started or is missing, so the Loading_State ends.
              if (isCurrent) expect(model.active).toBeNull();
              break;
          }
          if (!isCurrent && 'id' in input) {
            expect(effects).toEqual([]);
            expect(model).toBe(m);
          }

          if (model.active && model.active.id !== m.active?.id) {
            expect(opened.has(model.active.id), 'a Loading_State id is never reused').toBe(false);
            opened.add(model.active.id);
          }
          for (const e of effects) if (e.kind === 'watch_id') handed.push(e.id);
          if (model.active) handed.push(model.active.id);
          m = model;
        }
        expect(statics).toBe(opened.size);
      }),
      { numRuns: 300 },
    );
  });

  it('examples: Station switch mid-load, a fast sentence, a silent sentence, and a stale started', () => {
    let s = loadingStep(initialLoading, { kind: 'trigger', reason: 'first_start' });
    expect(s.effects).toEqual([{ kind: 'play_static' }]);
    s = loadingStep(s.model, { kind: 'trigger', reason: 'station' });
    expect(s.effects).toEqual([{ kind: 'play_static' }, { kind: 'loading_text' }]);
    s = loadingStep(s.model, { kind: 'sentence_start' });
    const firstWatch = s.model.watch!.id;
    s = loadingStep(s.model, { kind: 'started', id: firstWatch });
    expect(s.model.active).toBeNull();
    s = loadingStep(s.model, { kind: 'sentence_start' });
    const silent = s.model.watch!.id;
    const stale = loadingStep(s.model, { kind: 'started', id: firstWatch });
    expect(stale.model).toBe(s.model);
    expect(stale.effects).toEqual([]);
    s = loadingStep(s.model, { kind: 'delay500', id: silent });
    expect(s.effects).toEqual([{ kind: 'play_static' }, { kind: 'loading_text' }]);
    expect(loadingStep(s.model, { kind: 'delay500', id: silent }).effects).toEqual([]);
  });
});

// Feature: haunted-radio-ui, Property 13: The loading text rule
// **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.10**
describe('Property 13: The loading text rule', () => {
  type Reason = 'first_start' | 'station' | 'retry';
  type IdPick = { pick: 'current' } | { pick: 'past'; index: number } | { pick: 'random'; id: number };
  type Step = { kind: 'trigger'; reason: Reason } | { kind: 'sentence_start' } | { kind: 'delay500' | 'started' | 'missing'; id: IdPick };
  /** Same input space as Property 12: current watch ids most often, plus stale and arbitrary ids. */
  const idPick: fc.Arbitrary<IdPick> = fc.oneof(
    { weight: 3, arbitrary: fc.constant<IdPick>({ pick: 'current' }) },
    { weight: 1, arbitrary: fc.nat(50).map<IdPick>((index) => ({ pick: 'past', index })) },
    { weight: 1, arbitrary: fc.integer({ min: -2, max: 60 }).map<IdPick>((id) => ({ pick: 'random', id })) },
  );
  const stepArb: fc.Arbitrary<Step> = fc.oneof(
    fc.constantFrom<Reason>('first_start', 'station', 'retry').map<Step>((reason) => ({ kind: 'trigger', reason })),
    fc.constant<Step>({ kind: 'sentence_start' }),
    fc.record({ kind: fc.constantFrom<'delay500' | 'started' | 'missing'>('delay500', 'started', 'missing'), id: idPick }),
  );
  function resolve(s: Step, m: LoadingModel, handed: readonly number[]): LoadingInput {
    if (s.kind === 'trigger' || s.kind === 'sentence_start') return s;
    let id: number;
    if (s.id.pick === 'current') id = m.watch?.id ?? m.nextId;
    else if (s.id.pick === 'past') id = handed.length ? handed[s.id.index % handed.length]! : m.nextId + s.id.index;
    else id = s.id.id;
    return { kind: s.kind, id };
  }

  it('at most one loading_text per Loading_State, only on a Station trigger or a silent watched delay500', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60 }), (steps) => {
        let m: LoadingModel = initialLoading;
        const handed: number[] = [];
        /** Oracle: Loading_State ids that already got their loading text, counted from the effects alone. */
        const texted = new Map<number, number>();
        for (const s of steps) {
          const input = resolve(s, m, handed);
          const { model, effects } = loadingStep(m, input);
          const nText = effects.filter((e) => e.kind === 'loading_text').length;
          const nStatic = effects.filter((e) => e.kind === 'play_static').length;
          const isCurrent = 'id' in input && m.watch !== null && m.watch.id === input.id;

          let expected: number;
          switch (input.kind) {
            case 'trigger':
              // R3.3: a Station switch gets its text on the trigger; first start and Retry wait (R3.4, R3.10).
              expected = input.reason === 'station' ? 1 : 0;
              break;
            case 'delay500':
              // R3.4, R3.6, R3.10: a still-silent watched call gets the text once for its Loading_State.
              expected = isCurrent && (m.active === null || !texted.has(m.active.id)) ? 1 : 0;
              // A sentence Loading_State gets its text together with its static.
              if (isCurrent && m.active === null) expect(nStatic).toBe(1);
              if (nStatic === 1) expect(nText).toBe(1);
              break;
            default:
              // R3.5: sentence_start, started and missing never put a loading text.
              expected = 0;
          }
          expect(nText).toBe(expected);

          if (nText > 0) {
            expect(model.active, 'a loading text belongs to the active Loading_State').not.toBeNull();
            const id = model.active!.id;
            texted.set(id, (texted.get(id) ?? 0) + nText);
            expect(texted.get(id), 'R3.6: at most one loading text per Loading_State').toBe(1);
          }
          for (const e of effects) if (e.kind === 'watch_id') handed.push(e.id);
          if (model.active) handed.push(model.active.id);
          m = model;
        }
      }),
      { numRuns: 300 },
    );
  });

  it('examples: Retry text after 500 ms, none after onStart, none twice', () => {
    let s = loadingStep(initialLoading, { kind: 'trigger', reason: 'retry' });
    s = loadingStep(s.model, { kind: 'sentence_start' });
    const w = s.model.watch!.id;
    s = loadingStep(s.model, { kind: 'delay500', id: w });
    expect(s.effects).toEqual([{ kind: 'loading_text' }]);
    expect(loadingStep(s.model, { kind: 'delay500', id: w }).effects).toEqual([]);

    let f = loadingStep(initialLoading, { kind: 'trigger', reason: 'first_start' });
    f = loadingStep(f.model, { kind: 'sentence_start' });
    const fw = f.model.watch!.id;
    f = loadingStep(f.model, { kind: 'started', id: fw });
    expect(loadingStep(f.model, { kind: 'delay500', id: fw }).effects).toEqual([]);
  });
});

// Feature: haunted-radio-ui, Property 28: Only the first segment of each Narration_Sentence is watched
// **Validates: Requirements 3.1, 3.14**
describe('Property 28: Only the first segment of each Narration_Sentence is watched', () => {
  /** Groups of any size, empty groups included; each segment is a distinct object so order and identity are checked. */
  const groupsArb = fc.array(
    fc.array(fc.record({ text: fc.string({ maxLength: 4 }) }), { maxLength: 6 }),
    { maxLength: 10 },
  );

  it('flattens the groups in order and marks first exactly on the first item of each non-empty group', () => {
    fc.assert(
      fc.property(groupsArb, (groups) => {
        const out = markSentenceStarts(groups);
        const expected = groups.flatMap((g) => g.map((item, i) => ({ item, first: i === 0 })));
        expect(out.length).toBe(expected.length);
        out.forEach((o, k) => {
          expect(o.item).toBe(expected[k]!.item); // same object, same order
          expect(o.first).toBe(expected[k]!.first);
        });
        const nonEmpty = groups.filter((g) => g.length > 0).length;
        expect(out.filter((o) => o.first).length).toBe(nonEmpty);

        // Driving the Loading_State machine with one sentence_start per marked segment arms one watch per sentence.
        let m: LoadingModel = initialLoading;
        let watches = 0;
        for (const o of out) {
          if (!o.first) continue;
          const s = loadingStep(m, { kind: 'sentence_start' });
          watches += s.effects.filter((e) => e.kind === 'watch_id').length;
          m = s.model;
        }
        expect(watches).toBe(nonEmpty);
      }),
      { numRuns: 300 },
    );
  });

  it('examples: empty input, empty groups, and later segments unmarked', () => {
    expect(markSentenceStarts([])).toEqual([]);
    expect(markSentenceStarts([[], []])).toEqual([]);
    expect(markSentenceStarts([['a', 'b'], [], ['c']])).toEqual([
      { item: 'a', first: true },
      { item: 'b', first: false },
      { item: 'c', first: true },
    ]);
  });
});

// Feature: haunted-radio-ui, Property 1: Event routing keeps order and skips unknown events
// **Validates: Requirements 1.4, 1.12, 1.13**
describe('Property 1: Event routing keeps order and skips unknown events', () => {
  /** Effect kinds per Engine_Event kind, copied from the design's routing table (an oracle independent of routing.ts). */
  const TABLE: Record<EngineEvent['kind'], readonly UiEffect['kind'][]> = {
    set_scene: ['sync_scene'],
    set_listener: ['sync_scene'],
    play_narration: ['speak'],
    play_hint: ['speak'],
    bulletin: ['speak'],
    announce: ['live', 'speak'],
    reask: ['live', 'speak'],
    clarify: ['live', 'speak'],
    offer_options: ['options', 'live'],
    play_cue: ['cue'],
    lock_open: ['flourish'],
    show_menu: ['live', 'show_menu'],
    ending: ['end'],
  };
  const KNOWN = new Set<string>(Object.keys(TABLE));
  const CUES: readonly Cue[] = ['bump', 'turn', 'gesture_ok', 'gesture_fail', 'mic_on', 'mic_off', 'echo_open', 'echo_wall', 'unlock', 'locked'];
  const STATIONS: readonly StationId[] = ['tower', 'maze', 'booth'];

  const text = fc.oneof(fc.string(), fc.constantFrom('', '<b>x</b>', '&amp;', 'down'));
  const candidate = fc.oneof(text, text.map((t) => `go:${t}`), text.map((t) => `global:${t}`));
  const sys = fc.oneof(
    fc.constantFrom<SysSay>({ kind: 'no_way' }, { kind: 'no_exits' }),
    fc.array(text, { maxLength: 3 }).map((exitIds): SysSay => ({ kind: 'options', exitIds })),
    text.map((exitId): SysSay => ({ kind: 'exit', exitId })),
    fc.constantFrom<Level>(1, 2, 3).map((level): SysSay => ({ kind: 'intensity', level })),
  );
  /** One Engine_Event of any kind in front contract section 3, with random fields. */
  const arbEvent: fc.Arbitrary<EngineEvent> = fc.oneof(
    text.map((ref): EngineEvent => ({ kind: 'play_narration', ref })),
    text.map((ref): EngineEvent => ({ kind: 'play_hint', ref })),
    text.map((nodeId): EngineEvent => ({ kind: 'set_scene', nodeId })),
    fc.integer({ min: -360, max: 360 }).map((facingDeg): EngineEvent => ({ kind: 'set_listener', facingDeg })),
    fc.constantFrom(...CUES).map((cue): EngineEvent => ({ kind: 'play_cue', cue })),
    fc.constantFrom<EngineEvent>({ kind: 'reask' }, { kind: 'show_menu' }, { kind: 'bulletin' }),
    fc.array(text, { maxLength: 5 }).map((exitIds): EngineEvent => ({ kind: 'offer_options', exitIds })),
    fc.array(candidate, { maxLength: 4 }).map((candidates): EngineEvent => ({ kind: 'clarify', candidates })),
    fc
      .tuple(text, fc.option(sys, { nil: null }))
      .map(([t, s]): EngineEvent => (s ? { kind: 'announce', text: t, sys: s } : { kind: 'announce', text: t })),
    fc.tuple(text, fc.boolean()).map(([endingId, escaped]): EngineEvent => ({ kind: 'ending', endingId, escaped })),
    text.map((lockId): EngineEvent => ({ kind: 'lock_open', lockId })),
  );
  /** Real Engine output: every event of initialState and of each step for random Intents on a valid world. */
  const engineEvents = fc.tuple(arbValidWorld, fc.constantFrom(...LANGS), arbIntentSequence).map(([w, l, intents]) => {
    let s = initialState(w, l, null);
    const out: EngineEvent[] = [...s.events];
    for (const i of intents) {
      s = step(w, s, i);
      out.push(...s.events);
    }
    return out;
  });
  const knownList = fc.oneof(fc.array(arbEvent, { maxLength: 20 }), engineEvents);

  const isKnownKind = (v: unknown): boolean => {
    if (typeof v !== 'object' || v === null) return false;
    const k = (v as { kind?: unknown }).kind;
    return typeof k === 'string' && KNOWN.has(k);
  };
  /** Values whose kind is not in the routing table: any value, near-miss kind strings, and non-objects. */
  const unknownValue: fc.Arbitrary<unknown> = fc
    .oneof(
      fc.anything(),
      fc.constantFrom<unknown>(null, undefined, 0, Number.NaN, '', 'set_scene', [], {}, ['reask']),
      fc.record({
        kind: fc.oneof(
          fc.string(),
          fc.constantFrom('SET_SCENE', 'set-scene', 'play_narration ', 'tick', 'toString', '__proto__', 'constructor', 'hasOwnProperty'),
        ),
        ref: fc.string(),
        text: fc.string(),
        exitIds: fc.array(fc.string(), { maxLength: 2 }),
      }),
    )
    .filter((v) => !isKnownKind(v));

  /** Known events plus one list of unknown values per gap (before, between and after the known events). */
  const scenario = knownList.chain((known) =>
    fc.tuple(
      fc.constant(known),
      fc.array(fc.array(unknownValue, { maxLength: 3 }), { minLength: known.length + 1, maxLength: known.length + 1 }),
    ),
  );
  const ctxArb = fc
    .tuple(fc.constantFrom(...LANGS), fc.constantFrom(...STATIONS))
    .map(([lang, nextStation]): RouteCtx => ({ lang, ui: UI[lang], exitLabel: (id) => `label<${id}>`, nextStation }));

  const interleave = (known: readonly EngineEvent[], gaps: readonly (readonly unknown[])[]): unknown[] =>
    known.flatMap((e, i) => [...gaps[i]!, e]).concat(gaps[known.length]!);

  it('returns the in-order concatenation of each known event alone; unknown values add nothing; sync_scene comes first', () => {
    fc.assert(
      fc.property(scenario, ctxArb, ([known, gaps], ctx) => {
        const mixed = interleave(known, gaps);
        const got = routeEvents(mixed, ctx);
        const alone = known.map((e) => routeEvents([e], ctx));

        // R1.4, R1.13: order kept, unknown values skipped, the rest still routed.
        expect(got).toEqual(alone.flat());
        expect(routeEvents(known, ctx)).toEqual(got);
        for (const g of gaps) for (const u of g) expect(routeEvents([u], ctx)).toEqual([]);

        // Each known event alone yields the effect kinds of its routing-table row.
        alone.forEach((effs, i) => expect(effs.map((x) => x.kind), known[i]!.kind).toEqual(TABLE[known[i]!.kind]));

        // R1.12: a set_scene or set_listener's sync_scene comes before every effect of the events after it.
        let offset = 0;
        alone.forEach((effs, i) => {
          const k = known[i]!.kind;
          if (k === 'set_scene' || k === 'set_listener') {
            expect(got[offset]).toEqual({ kind: 'sync_scene' });
            const laterStart = offset + effs.length;
            const later = got.slice(laterStart);
            expect(later).toEqual(alone.slice(i + 1).flat());
            expect(laterStart).toBeGreaterThan(offset);
          }
          offset += effs.length;
        });
        expect(offset).toBe(got.length);
      }),
      RUNS,
    );
  });

  it('examples: unknown values around and between events are skipped and the rest keep their order', () => {
    const ctx: RouteCtx = { lang: 'en', ui: UI.en, exitLabel: (id) => `label<${id}>`, nextStation: 'maze' };
    const narration: EngineEvent = { kind: 'play_narration', ref: 'n0' };
    const got = routeEvents(
      [{ kind: 'tick' }, { kind: 'set_scene', nodeId: 'n0' }, null, 'reask', narration, { kind: 'SET_SCENE' }, { kind: 'lock_open', lockId: 'g' }, 42],
      ctx,
    );
    expect(got).toEqual([{ kind: 'sync_scene' }, { kind: 'speak', event: narration }, { kind: 'flourish' }]);
    expect(routeEvents([], ctx)).toEqual([]);
    expect(routeEvents([undefined, {}, [], { kind: 'constructor' }], ctx)).toEqual([]);
  });
});

// Feature: haunted-radio-ui, Property 2: Text events always reach the Live_Region
// **Validates: Requirements 8.3, 4.9, 5.6, 2.10**
describe('Property 2: Text events always reach the Live_Region', () => {
  type TextEvent = Extract<EngineEvent, { kind: 'announce' | 'reask' | 'clarify' | 'offer_options' | 'show_menu' }>;
  const TEXT_KINDS = new Set<string>(['announce', 'reask', 'clarify', 'offer_options', 'show_menu']);
  const isTextEvent = (e: EngineEvent): e is TextEvent => TEXT_KINDS.has(e.kind);
  const STATIONS: readonly StationId[] = ['tower', 'maze', 'booth'];

  const markup = fc.constantFrom('<b>x</b>', '&amp;', '"', "'", '<script>', 'down', 'Intensity 3', 'No hay salidas.');
  const text = fc.oneof(fc.string(), markup);
  /** Engine texts are never empty (transcripts, hint texts, exit descriptions, the intensity line). */
  const engineText = fc.oneof(fc.string({ minLength: 1 }), markup);
  const candidate = fc.oneof(text, text.map((t) => `go:${t}`), text.map((t) => `global:${t}`));
  const sys = fc.oneof(
    fc.constantFrom<SysSay>({ kind: 'no_way' }, { kind: 'no_exits' }),
    fc.array(text, { maxLength: 3 }).map((exitIds): SysSay => ({ kind: 'options', exitIds })),
    text.map((exitId): SysSay => ({ kind: 'exit', exitId })),
    fc.constantFrom<Level>(1, 2, 3).map((level): SysSay => ({ kind: 'intensity', level })),
  );
  /** One text event of each kind with random fields, including empty lists and duplicate candidates. */
  const arbTextEvent: fc.Arbitrary<TextEvent> = fc.oneof(
    fc
      .tuple(engineText, fc.option(sys, { nil: null }))
      .map(([t, s]): TextEvent => (s ? { kind: 'announce', text: t, sys: s } : { kind: 'announce', text: t })),
    fc.constant<TextEvent>({ kind: 'reask' }),
    fc.constant<TextEvent>({ kind: 'show_menu' }),
    fc.array(candidate, { maxLength: 5 }).map((candidates): TextEvent => ({ kind: 'clarify', candidates })),
    fc.array(text, { maxLength: 8 }).map((exitIds): TextEvent => ({ kind: 'offer_options', exitIds })),
  );
  /** Real Engine output for random Intents on a valid world, in one locale. */
  const engineRun = fc.tuple(arbValidWorld, fc.constantFrom(...LANGS), arbIntentSequence).map(([w, l, intents]) => {
    let s = initialState(w, l, null);
    const out: EngineEvent[] = [...s.events];
    for (const i of intents) {
      s = step(w, s, i);
      out.push(...s.events);
    }
    return { lang: l, events: out };
  });
  /** Exit labels with markup characters, so candidate labels must appear literally. */
  const labelFn = fc.constantFrom<(id: string) => string>(
    (id) => `label<${id}>`,
    (id) => `«${id}» & co`,
    (id) => (id.length ? id.toUpperCase() : 'x'),
  );
  const ctxFor = (lang: Lang, exitLabel: (id: string) => string, nextStation: StationId): RouteCtx => ({
    lang,
    ui: UI[lang],
    exitLabel,
    nextStation,
  });
  const ctxArb = fc
    .tuple(fc.constantFrom(...LANGS), labelFn, fc.constantFrom(...STATIONS))
    .map(([lang, exitLabel, next]) => ctxFor(lang, exitLabel, next));

  /** Oracle for one clarify candidate's label, written from the design rather than read from routing.ts. */
  const oracleLabel = (c: string, ctx: RouteCtx): string =>
    c.startsWith('go:') ? ctx.exitLabel(c.slice('go:'.length)) : c.startsWith('global:') ? c.slice('global:'.length) : c;

  /** Checks the single live text of one text event against the locale and the event fields. */
  function checkLive(e: TextEvent, live: string, ctx: RouteCtx): void {
    expect(live.length, e.kind).toBeGreaterThan(0);
    switch (e.kind) {
      case 'announce':
        expect(live).toBe(e.text);
        break;
      case 'reask':
        expect(live).toBe(ctx.ui.reask);
        break;
      case 'show_menu':
        expect(live).toBe(ctx.ui.menu);
        break;
      case 'clarify':
        expect(live.startsWith(ctx.ui.clarify)).toBe(true);
        for (const c of e.candidates) expect(live, JSON.stringify(c)).toContain(oracleLabel(c, ctx));
        break;
      case 'offer_options':
        expect(live.startsWith(ctx.ui.optionsLive)).toBe(true);
        break;
    }
    if (e.kind !== 'announce') expect(live.trim().length, e.kind).toBeGreaterThan(0);
  }

  it('each text event alone yields exactly one live effect with non-empty text in the locale', () => {
    fc.assert(
      fc.property(arbTextEvent, ctxArb, (e, ctx) => {
        const lives = routeEvents([e], ctx).filter((x): x is Extract<UiEffect, { kind: 'live' }> => x.kind === 'live');
        expect(lives, e.kind).toHaveLength(1);
        checkLive(e, lives[0]!.text, ctx);
      }),
      RUNS,
    );
  });

  it('in real Engine output, the k-th live effect belongs to the k-th text event', () => {
    fc.assert(
      fc.property(engineRun, labelFn, fc.constantFrom(...STATIONS), ({ lang, events }, exitLabel, next) => {
        const ctx = ctxFor(lang, exitLabel, next);
        const textEvents = events.filter(isTextEvent);
        const lives = routeEvents(events, ctx).filter((x): x is Extract<UiEffect, { kind: 'live' }> => x.kind === 'live');
        expect(lives).toHaveLength(textEvents.length);
        textEvents.forEach((e, k) => checkLive(e, lives[k]!.text, ctx));
      }),
      RUNS,
    );
  });

  it('examples: intensity, listen and menu on a real Station; clarify lists both labels', () => {
    const w = parseWorld(readFileSync('story/tower.json', 'utf8'));
    for (const lang of LANGS) {
      const ctx = ctxFor(lang, (id) => `label<${id}>`, 'maze');
      const s0 = initialState(w, lang, null);
      const lives = (events: readonly EngineEvent[]) =>
        routeEvents(events, ctx).flatMap((x) => (x.kind === 'live' ? [x.text] : []));

      // R4.9: the intensity change is announced.
      const s1 = step(w, s0, { type: 'set_intensity', level: 2 });
      expect(lives(s1.events)).toContain(lang === 'es' ? 'Intensidad 2' : 'Intensity 2');
      // R5.6: listen describes the exits as text.
      const s2 = step(w, s0, { type: 'listen' });
      const listenAnnounce = s2.events.find((x) => x.kind === 'announce');
      expect(listenAnnounce).toBeDefined();
      expect(lives(s2.events)).toContain((listenAnnounce as { text: string }).text);
      // R2.10: show_menu puts the menu text in the Live_Region.
      const s3 = step(w, s0, { type: 'menu' });
      expect(lives(s3.events)).toEqual([UI[lang].menu]);
      // R8.3: clarify names every candidate.
      const clar = lives([{ kind: 'clarify', candidates: ['go:up', 'global:repeat'] }]);
      expect(clar).toEqual([`${UI[lang].clarify} label<up> ${UI[lang].or} repeat`]);
    }
  });
});

// Feature: haunted-radio-ui, Property 3: Option numbering and number keys agree
// **Validates: Requirements 8.4, 8.10, 8.11**
describe('Property 3: Option numbering and number keys agree', () => {
  type OptionsEffect = Extract<UiEffect, { kind: 'options' }>;
  const STATIONS: readonly StationId[] = ['tower', 'maze', 'booth'];
  const id = fc.oneof(fc.string({ maxLength: 8 }), fc.constantFrom('', 'up', 'down', '1', '10', '<b>x</b>', '&amp;'));
  /** 0 to 20 exitIds: distinct ids as the Engine gives, or any ids with repeats; lengths above 9 are common. */
  const exitIds = fc.oneof(
    fc.uniqueArray(id, { maxLength: 20 }),
    fc.array(id, { maxLength: 20 }),
    fc.integer({ min: 10, max: 20 }).chain((n) => fc.array(id, { minLength: n, maxLength: n })),
  );
  const labelFn = fc.constantFrom<(exitId: string) => string>(
    (x) => `label<${x}>`,
    (x) => `«${x}» & co`,
    (x) => (x.length ? x.toUpperCase() : 'x'),
  );
  const ctxArb = fc
    .tuple(fc.constantFrom(...LANGS), labelFn, fc.constantFrom(...STATIONS))
    .map(([lang, exitLabel, nextStation]): RouteCtx => ({ lang, ui: UI[lang], exitLabel, nextStation }));
  /** Keys outside 1 to 9: zero, negatives, 10 and above, fractions and non-finite numbers. */
  const otherKey = fc.oneof(
    fc.integer({ min: -5, max: 0 }),
    fc.integer({ min: 10, max: 25 }),
    fc.constantFrom(0.5, 1.5, 9.01, Number.NaN, Infinity, -Infinity),
  );

  it('one numbered item per exitId in order; keys 1 to 9 go to that item; no key reaches items 10 and above', () => {
    fc.assert(
      fc.property(exitIds, ctxArb, fc.array(otherKey, { maxLength: 5 }), (ids, ctx, others) => {
        const options = routeEvents([{ kind: 'offer_options', exitIds: ids }], ctx).filter(
          (x): x is OptionsEffect => x.kind === 'options',
        );
        expect(options).toHaveLength(1);
        const items = options[0]!.items;

        // R8.4, R8.11: a button for every exitId, in order, numbered from 1, labeled with its number and exit name.
        expect(items.map((it) => it.exitId)).toEqual(ids);
        items.forEach((it, i) => {
          expect(it.n).toBe(i + 1);
          expect(it.label.startsWith(String(i + 1)), it.label).toBe(true);
          expect(/\d/.test(it.label.charAt(String(i + 1).length)), it.label).toBe(false);
          expect(it.label).toContain(ctx.exitLabel(it.exitId));
        });

        // R8.10: number key n sends the Intent of button n, and nothing when there is no button n.
        const shown = items.map((it) => it.exitId);
        for (let n = 1; n <= 9; n++) {
          const item = items.find((it) => it.n === n);
          expect(optionKeyIntent(shown, n), `key ${n}`).toEqual(item ? { type: 'go', exitId: item.exitId } : null);
        }
        // R8.11: items 10 and above exist but no key maps to them.
        for (const k of others) expect(optionKeyIntent(shown, k), `key ${k}`).toBeNull();
        for (const it of items) if (it.n >= 10) expect(optionKeyIntent(shown, it.n), `key ${it.n}`).toBeNull();
      }),
      RUNS,
    );
  });

  it('examples: no options, exactly nine, and twelve options with keys 10 to 12 unmapped', () => {
    const ctx: RouteCtx = { lang: 'en', ui: UI.en, exitLabel: (x) => `label<${x}>`, nextStation: 'maze' };
    const itemsOf = (ids: string[]) =>
      (routeEvents([{ kind: 'offer_options', exitIds: ids }], ctx).find((x) => x.kind === 'options') as OptionsEffect).items;

    expect(itemsOf([])).toEqual([]);
    expect(optionKeyIntent([], 1)).toBeNull();

    const nine = Array.from({ length: 9 }, (_, i) => `e${i + 1}`);
    expect(itemsOf(nine)[8]).toEqual({ n: 9, exitId: 'e9', label: '9. label<e9>' });
    expect(optionKeyIntent(nine, 9)).toEqual({ type: 'go', exitId: 'e9' });

    const twelve = Array.from({ length: 12 }, (_, i) => `e${i + 1}`);
    const items = itemsOf(twelve);
    expect(items).toHaveLength(12);
    expect(items[11]).toEqual({ n: 12, exitId: 'e12', label: '12. label<e12>' });
    expect(optionKeyIntent(twelve, 1)).toEqual({ type: 'go', exitId: 'e1' });
    for (const k of [10, 11, 12, 0]) expect(optionKeyIntent(twelve, k)).toBeNull();
  });
});

// Feature: haunted-radio-ui, Property 4: Identical live text is still announced again
describe('Property 4: Identical live text is still announced again', () => {
  /** **Validates: Requirements 8.12** */
  const NBSP = '\u00A0';
  const stripNbsp = (s: string): string => s.replace(/\u00A0+$/u, '');
  // A small alphabet rich in U+00A0 and spaces, so equal texts and trailing U+00A0 runs come up often.
  const text = fc.string({ unit: fc.constantFrom('a', 'b', ' ', NBSP, 'é', '?'), maxLength: 12 });
  // A (previous, next) pair: unrelated, identical, or differing only by trailing U+00A0 characters.
  const pair = fc.oneof(
    fc.tuple(text, text),
    text.map((t) => [t, t] as [string, string]),
    fc.tuple(text, fc.nat({ max: 3 }), fc.nat({ max: 3 })).map(
      ([t, a, b]) => [stripNbsp(t) + NBSP.repeat(a), stripNbsp(t) + NBSP.repeat(b)] as [string, string],
    ),
  );

  it('liveText(p, t) differs from p and keeps t up to trailing U+00A0', () => {
    fc.assert(
      fc.property(pair, ([p, t]) => {
        const out = liveText(p, t);
        expect(out).not.toBe(p);
        expect(stripNbsp(out)).toBe(stripNbsp(t));
      }),
      RUNS,
    );
  });

  it('a run of writes through liveText changes the Live_Region text on every write', () => {
    fc.assert(
      fc.property(text, fc.array(fc.oneof(text, fc.constant('')), { maxLength: 8 }), fc.nat({ max: 6 }), (start, mixed, repeats) => {
        // Up to six identical texts in a row (like repeated reask events), then mixed texts, written as
        // main.ts's announce(text) does: through liveText, starting from an empty region.
        const writes = [...Array.from({ length: repeats }, () => start), ...mixed];
        let region = '';
        for (const t of writes) {
          const next = liveText(region, t);
          expect(next).not.toBe(region);
          expect(stripNbsp(next)).toBe(stripNbsp(t));
          region = next;
        }
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 5: The tick gate
// **Validates: Requirements 1.9, 1.10, 13.9, 13.13**
describe('Property 5: The tick gate', () => {
  /** The value each flag must have for a tick to be due, written from the design rather than read from routing.ts. */
  const OPEN: Readonly<TickGate> = {
    radioShown: true,
    clipPlaying: false,
    noticeOpen: false,
    creditsOpen: false,
    listening: false,
    hasState: true,
    ended: false,
  };
  const FLAGS = Object.keys(OPEN) as (keyof TickGate)[];
  /** Oracle: a tick is due exactly when every flag has its open value. */
  const expected = (g: TickGate): boolean => FLAGS.every((f) => g[f] === OPEN[f]);
  /** Gate whose flag i is bit i of mask. */
  const fromMask = (mask: number): TickGate =>
    Object.fromEntries(FLAGS.map((f, i) => [f, (mask & (1 << i)) !== 0])) as unknown as TickGate;
  const gateArb: fc.Arbitrary<TickGate> = fc.record({
    radioShown: fc.boolean(),
    clipPlaying: fc.boolean(),
    noticeOpen: fc.boolean(),
    creditsOpen: fc.boolean(),
    listening: fc.boolean(),
    hasState: fc.boolean(),
    ended: fc.boolean(),
  });

  it('every one of the 2^7 flag combinations matches the oracle, and exactly one opens the gate', () => {
    expect(FLAGS).toHaveLength(7);
    let open = 0;
    for (let mask = 0; mask < 1 << FLAGS.length; mask++) {
      const g = fromMask(mask);
      const got = shouldTick(g);
      expect(got, JSON.stringify(g)).toBe(expected(g));
      if (got) {
        open++;
        expect(g).toEqual(OPEN);
      }
    }
    expect(open).toBe(1);
  });

  it('for any flags, shouldTick matches the oracle; flipping one flag of the open gate closes it', () => {
    fc.assert(
      fc.property(gateArb, fc.constantFrom(...FLAGS), (g, f) => {
        const before = { ...g };
        expect(shouldTick(g), JSON.stringify(g)).toBe(expected(g));
        expect(g).toEqual(before);
        // R1.10, R13.9: any single blocking condition (a clip, a recognition session, a screen, no state, ended) stops ticks.
        expect(shouldTick({ ...OPEN, [f]: !OPEN[f] }), f).toBe(false);
      }),
      RUNS,
    );
  });

  it('examples: ticks while idle on the radio; none while a clip plays, while listening, or with Credits open', () => {
    expect(shouldTick(OPEN)).toBe(true);
    expect(shouldTick({ ...OPEN, clipPlaying: true })).toBe(false);
    expect(shouldTick({ ...OPEN, listening: true })).toBe(false);
    expect(shouldTick({ ...OPEN, creditsOpen: true })).toBe(false);
    // R13.13: closing the Credits_Screen with nothing else blocking resumes ticks.
    expect(shouldTick({ ...OPEN, creditsOpen: false })).toBe(true);
  });
});

// Feature: haunted-radio-ui, Property 25: Blank Say_Form text sends nothing
// **Validates: Requirements 1.3, 1.2**
describe('Property 25: Blank Say_Form text sends nothing', () => {
  /** Every ECMAScript WhiteSpace and LineTerminator code point (the set String.prototype.trim removes), written out
   *  so the oracle does not depend on trim. U+180E and U+200B are not in it. */
  const WS = [
    '\t', '\n', '\v', '\f', '\r', ' ', '\u00A0', '\u1680',
    '\u2000', '\u2001', '\u2002', '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200A',
    '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF',
  ];
  const WS_SET = new Set(WS);
  const ws = fc.constantFrom(...WS);
  const blank = (maxLength: number) => fc.array(ws, { maxLength }).map((xs) => xs.join(''));
  /** Oracle: strip whitespace code units from both ends, then cut to 120 UTF-16 units. */
  const oracleTrim = (s: string): string => {
    let a = 0;
    let b = s.length;
    while (a < b && WS_SET.has(s[a]!)) a++;
    while (b > a && WS_SET.has(s[b - 1]!)) b--;
    return s.slice(a, b);
  };
  const isBlank = (s: string) => oracleTrim(s) === '';
  /** A visible (non-whitespace) character, including look-alikes that trim keeps and an astral character. */
  const visible = fc.constantFrom('a', 'ñ', '<', '0', '\u200B', '\u180E', '\u{1F47B}', 'Z');
  /** Mixed whitespace and other text with at least one visible character; long enough to cross the 120 cap often. */
  const nonBlank = fc
    .tuple(blank(8), fc.string({ maxLength: 160 }), blank(4), visible, fc.string({ maxLength: 160 }), blank(8))
    .map((parts) => parts.join(''));
  const anyText = fc.oneof(fc.string({ unit: 'binary', maxLength: 200 }), fc.string({ unit: 'grapheme', maxLength: 200 }), blank(12), nonBlank);

  it('whitespace-only text, the empty string included, returns null', () => {
    fc.assert(
      fc.property(blank(40), (s) => {
        expect(sayText(s), JSON.stringify(s)).toBeNull();
      }),
      RUNS,
    );
  });

  it('text with a visible character returns the trimmed text cut to 120 characters', () => {
    fc.assert(
      fc.property(nonBlank, (s) => {
        const got = sayText(s);
        const trimmed = oracleTrim(s);
        expect(got, JSON.stringify(s)).toBe(trimmed.slice(0, SAY_MAX));
        expect(got!.length).toBeGreaterThan(0);
        expect(got!.length).toBeLessThanOrEqual(120);
        expect(WS_SET.has(got![0]!)).toBe(false);
      }),
      RUNS,
    );
  });

  it('for any text, the result is null exactly when the text is blank; surrounding whitespace never changes it', () => {
    fc.assert(
      fc.property(anyText, blank(6), blank(6), (s, l, r) => {
        const got = sayText(s);
        expect(got, JSON.stringify(s)).toBe(isBlank(s) ? null : oracleTrim(s).slice(0, SAY_MAX));
        expect(sayText(l + s + r), JSON.stringify([l, s, r])).toBe(got);
      }),
      RUNS,
    );
  });

  it('examples: blank inputs send nothing; inner spaces are kept; the cap is 120', () => {
    expect(SAY_MAX).toBe(120);
    expect(sayText('')).toBeNull();
    expect(sayText(' \t\n\u00A0\u3000\uFEFF')).toBeNull();
    expect(sayText('  open the  door \n')).toBe('open the  door');
    expect(sayText('\u200B')).toBe('\u200B');
    expect(sayText(' ' + 'x'.repeat(130))).toBe('x'.repeat(120));
  });
});

// Feature: haunted-radio-ui, Property 26: Focus returns to the Game_Surface
// **Validates: Requirements 8.5**
describe('Property 26: Focus returns to the Game_Surface', () => {
  // A Record over Intent['type'] fails to compile when an Intent type is added or removed, so the list stays complete.
  const INTENT_TYPES_SET: Record<Intent['type'], true> = {
    turn: true, advance: true, go: true, act: true, listen: true, repeat: true, menu: true, help: true,
    set_lang: true, set_intensity: true, ambiguous: true, none: true, tick: true, answer: true,
  };
  const INTENT_TYPES = Object.keys(INTENT_TYPES_SET) as Intent['type'][];
  const HOLDERS_SET: Record<FocusHolder, true> = { surface: true, options: true, say: true, end: true, credits: true, other: true };
  const HOLDERS = Object.keys(HOLDERS_SET) as FocusHolder[];
  /** Holders that keep focus when the player put it there (R8.5). */
  const KEEPERS: ReadonlySet<FocusHolder> = new Set<FocusHolder>(['options', 'say', 'end', 'credits']);
  const oracle = (t: Intent['type'], h: FocusHolder, byPlayer: boolean): boolean =>
    t !== 'tick' && !(KEEPERS.has(h) && byPlayer);

  it('every Intent type, focus holder and byPlayer flag matches the rule', () => {
    expect(INTENT_TYPES).toHaveLength(14);
    expect(HOLDERS).toHaveLength(6);
    let checked = 0;
    for (const t of INTENT_TYPES) {
      for (const h of HOLDERS) {
        for (const byPlayer of [false, true]) {
          expect(focusSurfaceAfter(t, h, byPlayer), JSON.stringify([t, h, byPlayer])).toBe(oracle(t, h, byPlayer));
          checked++;
        }
      }
    }
    expect(checked).toBe(14 * 6 * 2);
  });

  it('tick never moves focus; any other Intent moves it unless a kept holder has it by the player', () => {
    fc.assert(
      fc.property(fc.oneof(arbIntent, fc.constantFrom(...INTENT_TYPES).map((type) => ({ type }) as Intent)), fc.constantFrom(...HOLDERS), fc.boolean(), (intent, h, byPlayer) => {
        const got = focusSurfaceAfter(intent.type, h, byPlayer);
        expect(got, JSON.stringify([intent.type, h, byPlayer])).toBe(oracle(intent.type, h, byPlayer));
        if (intent.type === 'tick') expect(got).toBe(false);
        // The Game_Surface itself and other elements never keep focus; focus set by code never keeps it.
        if (intent.type !== 'tick' && (!KEEPERS.has(h) || !byPlayer)) expect(got).toBe(true);
        // The answer depends on the Intent only through "is it tick".
        if (intent.type !== 'tick') expect(got).toBe(focusSurfaceAfter('none', h, byPlayer));
      }),
      RUNS,
    );
  });

  it('examples: a go from the Option_List keeps focus there; a code-set focus returns to the Game_Surface', () => {
    expect(focusSurfaceAfter('go', 'options', true)).toBe(false);
    expect(focusSurfaceAfter('answer', 'say', true)).toBe(false);
    expect(focusSurfaceAfter('menu', 'credits', true)).toBe(false);
    expect(focusSurfaceAfter('advance', 'end', true)).toBe(false);
    expect(focusSurfaceAfter('go', 'options', false)).toBe(true);
    expect(focusSurfaceAfter('turn', 'other', true)).toBe(true);
    expect(focusSurfaceAfter('listen', 'surface', true)).toBe(true);
    expect(focusSurfaceAfter('tick', 'surface', false)).toBe(false);
  });
});

// Feature: haunted-radio-ui, Property 16: Profile parsing never fails and keeps fields independent
// **Validates: Requirements 11.5, 11.7, 11.8, 11.9, 11.10**
describe('Property 16: Profile parsing never fails and keeps fields independent', () => {
  // Name-like characters plus markup, tab, NBSP, a combining mark and an astral emoji (two UTF-16 units).
  const FIELD_CHARS = [...'aZñÁü09 \'-<>&".,', '\t', '\u00A0', '\u0301', '\u{1F600}'];
  const arbText: fc.Arbitrary<string> = fc.oneof(
    fc.string({ maxLength: 60 }),
    fc.string({ unit: fc.constantFrom(...FIELD_CHARS), maxLength: 60 }),
    fc.string({ unit: 'binary', maxLength: 60 }),
    // Lengths around the 40-unit limit, one UTF-16 unit per character.
    fc.integer({ min: PROFILE_MAX - 2, max: PROFILE_MAX + 2 }).chain((n) => fc.string({ unit: fc.constantFrom(...'abc -'), minLength: n, maxLength: n })),
  );
  const arbWrongType: fc.Arbitrary<unknown> = fc.oneof(
    fc.integer(), fc.double(), fc.boolean(), fc.constant(null),
    fc.array(arbText, { maxLength: 3 }), arbText.map((t) => ({ value: t })), fc.jsonValue({ maxDepth: 2 }).filter((j) => typeof j !== 'string'),
  );
  /** A field value as stored; undefined means the key is absent (JSON.stringify drops it). */
  const arbSlot: fc.Arbitrary<unknown> = fc.option(fc.oneof(arbText, arbWrongType), { nil: undefined });
  const arbExtra = fc.dictionary(fc.string({ maxLength: 8 }).filter((k) => k !== 'name' && k !== 'city'), fc.jsonValue({ maxDepth: 1 }), { maxKeys: 3 });
  const stored = (name: unknown, city: unknown, extra: Record<string, unknown> = {}, cityFirst = false): string =>
    JSON.stringify(cityFirst ? { city, ...extra, name } : { ...extra, name, city });
  /** R11.5: a field that is not a string or is over 40 UTF-16 units is not given; a valid one is sanitized. */
  const expectField = (v: unknown): string | null => (typeof v === 'string' && v.length <= PROFILE_MAX ? sanitizeName(v) : null);
  const NONE: Profile = { name: null, city: null };
  const parsesToObject = (t: string): boolean => {
    try {
      const d: unknown = JSON.parse(t);
      return typeof d === 'object' && d !== null && !Array.isArray(d);
    } catch { return false; }
  };
  const wellFormed = (p: Profile): void => {
    expect(Object.keys(p).sort()).toEqual(['city', 'name']);
    for (const f of [p.name, p.city]) {
      if (f === null) continue;
      expect(typeof f).toBe('string');
      expect(f.length).toBeGreaterThanOrEqual(1);
      expect(f.length).toBeLessThanOrEqual(PROFILE_MAX);
      expect(f).toMatch(/^[\p{L}\p{N} '-]+$/u);
    }
  };

  it('returns a well-formed Profile for any stored text or null, without throwing', () => {
    const arbStored = fc.oneof(
      fc.constant(null),
      fc.string({ unit: 'binary', maxLength: 80 }),
      fc.string({ unit: fc.constantFrom(...'{}[]":,nameciytrufls 0-9e.\\'), maxLength: 40 }),
      fc.jsonValue().map((j) => JSON.stringify(j)),
      fc.tuple(arbSlot, arbSlot, arbExtra, fc.boolean()).map(([n, c, e, f]) => stored(n, c, e, f)),
    );
    fc.assert(fc.property(arbStored, (text) => { wellFormed(parseProfile(text)); }), RUNS);
  });

  it('text that is not JSON, or JSON that is not a plain object, gives both fields null', () => {
    const arbNotObject = fc.oneof(
      fc.string({ unit: 'binary', maxLength: 80 }).filter((t) => !parsesToObject(t)),
      fc.jsonValue().filter((j) => typeof j !== 'object' || j === null || Array.isArray(j)).map((j) => JSON.stringify(j)),
      fc.tuple(arbText, arbText).map(([n, c]) => JSON.stringify([{ name: n, city: c }])),
      fc.tuple(arbText, arbText).map(([n, c]) => stored(n, c).slice(0, -1)),
    );
    fc.assert(fc.property(arbNotObject, (text) => { expect(parseProfile(text)).toEqual(NONE); }), RUNS);
    expect(parseProfile(null)).toEqual(NONE);
  });

  it('each stored field follows its own rule: wrong type or over 40 units is null, else sanitizeName', () => {
    fc.assert(
      fc.property(arbSlot, arbSlot, arbExtra, fc.boolean(), (name, city, extra, cityFirst) => {
        const p = parseProfile(stored(name, city, extra, cityFirst));
        expect(p).toEqual({ name: expectField(name), city: expectField(city) });
        if (typeof name !== 'string' || name.length > PROFILE_MAX) expect(p.name).toBeNull();
        if (typeof city !== 'string' || city.length > PROFILE_MAX) expect(p.city).toBeNull();
      }),
      RUNS,
    );
  });

  it('a field gives the same value whatever the other field holds', () => {
    fc.assert(
      fc.property(arbSlot, arbSlot, arbSlot, arbExtra, (fixed, other1, other2, extra) => {
        const nameAlone = parseProfile(JSON.stringify({ name: fixed })).name;
        expect(parseProfile(stored(fixed, other1, extra, false)).name).toBe(nameAlone);
        expect(parseProfile(stored(fixed, other2, extra, true)).name).toBe(nameAlone);
        const cityAlone = parseProfile(JSON.stringify({ city: fixed })).city;
        expect(parseProfile(stored(other1, fixed, extra, false)).city).toBe(cityAlone);
        expect(parseProfile(stored(other2, fixed, extra, true)).city).toBe(cityAlone);
      }),
      RUNS,
    );
  });

  it('a valid name survives an invalid city and a valid city survives an invalid name (R11.7 to R11.10)', () => {
    const arbValid = fc.string({ unit: fc.constantFrom(...'abcñÁ09 -\''), minLength: 1, maxLength: PROFILE_MAX }).filter((s) => sanitizeName(s) !== null);
    const arbInvalid: fc.Arbitrary<unknown> = fc.oneof(
      arbWrongType,
      fc.string({ unit: fc.constantFrom(...'abc -'), minLength: PROFILE_MAX + 1, maxLength: 60 }),
    );
    fc.assert(
      fc.property(arbValid, arbInvalid, fc.boolean(), (valid, invalid, cityFirst) => {
        expect(parseProfile(stored(valid, invalid, {}, cityFirst))).toEqual({ name: sanitizeName(valid), city: null });
        expect(parseProfile(stored(invalid, valid, {}, cityFirst))).toEqual({ name: null, city: sanitizeName(valid) });
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 17: Profile round trip
// **Validates: Requirements 11.1, 10.8, 11.4**
describe('Property 17: Profile round trip', () => {
  // What a player can type or paste into a 40-unit field: name letters (composed and decomposed accents), digits,
  // markup, punctuation, tab and Unicode spaces, an astral letter and emoji, CJK, Hangul jamo and a syllable,
  // and a character that NFC decomposes (U+0958).
  const TYPED = [
    ...'aZñÁü09 \'-<>&".,夜가', 'e', '\u0301', '\t', '\u00A0', '\u2003', '\u3000',
    '\u{1D400}', '\u{1F600}', '\u1100', '\u1161', '\u11A8', '\u0958',
  ];
  const WHITESPACE = [' ', '\t', '\n', '\r', '\u00A0', '\u2003', '\u3000', '\uFEFF', '\u2028'];
  /** Raw field text as the Notice_Screen sees it: at most `maxlength="40"` UTF-16 units. */
  const arbRaw: fc.Arbitrary<string> = fc.oneof(
    fc.array(fc.constantFrom(...TYPED), { maxLength: PROFILE_MAX }).map((cs) => cs.join('')),
    // Short runs where NFC composition meets characters the filter strips (jamo, combining accent, markup, NBSP).
    fc.array(
      fc.tuple(fc.constantFrom('\u1100', '\u1161', '\u11A8', '가', 'e', 'a'), fc.constantFrom('', '<', '.', '\u0301', '\u00A0', ' ')),
      { maxLength: 6 },
    ).map((ts) => ts.flat().join('')),
    fc.string({ maxLength: PROFILE_MAX }),
    fc.string({ unit: 'binary', maxLength: PROFILE_MAX }),
    fc.string({ unit: fc.constantFrom(...WHITESPACE), maxLength: 6 }),
  ).filter((s) => s.length <= PROFILE_MAX);
  /** Design domain of a stored field: null, or 1 to 40 letters, digits, spaces, hyphens, apostrophes, trimmed. */
  const inDomain = (f: string | null): void => {
    if (f === null) return;
    expect(f.length).toBeGreaterThanOrEqual(1);
    expect(f.length).toBeLessThanOrEqual(PROFILE_MAX);
    expect(f).toMatch(/^[\p{L}\p{N} '-]+$/u);
    expect(f).toBe(f.trim());
  };

  it('what the Notice_Screen start stores is read back unchanged', () => {
    fc.assert(
      fc.property(arbRaw, arbRaw, (rawName, rawCity) => {
        const p: Profile = { name: profileField(rawName), city: profileField(rawCity) };
        inDomain(p.name);
        inDomain(p.city);
        expect(parseProfile(serializeProfile(p))).toEqual(p);
      }),
      RUNS,
    );
  });

  it('whitespace-only field text gives null', () => {
    const arbBlank = fc.string({ unit: fc.constantFrom(...WHITESPACE), maxLength: PROFILE_MAX });
    fc.assert(fc.property(arbBlank, (raw) => { expect(profileField(raw)).toBeNull(); }), RUNS);
  });
});

// Feature: haunted-radio-ui, Property 18: Bulletin name line
// **Validates: Requirements 6.2, 11.4, 11.7, 11.8, 11.9**
describe('Property 18: Bulletin name line', () => {
  // Field text as typed on the Notice_Screen: letters with accents, digits, hyphen, apostrophe, markup, spaces.
  const UNITS = [...'aZñÁü09 \'-<>&"夜가', 'e\u0301', '\t', '\u00A0', '\u{1D400}'];
  const arbRaw: fc.Arbitrary<string> = fc.oneof(
    fc.array(fc.constantFrom(...UNITS), { maxLength: PROFILE_MAX }).map((cs) => cs.join('')),
    fc.string({ maxLength: PROFILE_MAX }),
    fc.constantFrom('', ' ', '\t\u00A0'),
  );
  /** Profiles the Radio_UI can hold: from the Notice_Screen fields (R11.1, R11.4), or read back from storage. */
  const arbProfile: fc.Arbitrary<Profile> = fc.oneof(
    fc.record({ name: arbRaw.map(profileField), city: arbRaw.map(profileField) }),
    fc.tuple(arbRaw, arbRaw).map(([n, c]) => parseProfile(JSON.stringify({ name: n, city: c }))),
  );
  const cityPhrase = (lang: Lang): string => `, ${UI[lang].from}`;
  it('null exactly when the name is null; named lines hold the name and the city, or the name and no city', () => {
    fc.assert(
      fc.property(arbProfile, fc.constantFrom(...LANGS), (p, lang) => {
        const line = bulletinName(p, UI[lang]);
        expect(line === null).toBe(p.name === null);
        if (line === null || p.name === null) return;
        expect(line).toContain(p.name);
        if (p.city !== null) {
          expect(line).toContain(p.city);
        } else {
          // Sanitized names hold no comma, so the city phrase can only come from a city.
          expect(line).not.toContain(cityPhrase(lang));
        }
      }),
      RUNS,
    );
  });
  it('an invalid stored field changes only its own part of the line (R11.7 to R11.9)', () => {
    const arbValid = fc.array(fc.constantFrom(...'abcñÁ09 -\''), { minLength: 1, maxLength: PROFILE_MAX })
      .map((cs) => cs.join(''))
      .filter((s) => sanitizeName(s) !== null);
    // Too long (no '.' so it cannot match the line's own full stop), or not a string.
    const arbInvalid: fc.Arbitrary<unknown> = fc.oneof(
      fc.array(fc.constantFrom(...'abc -'), { minLength: PROFILE_MAX + 1, maxLength: 60 }).map((cs) => cs.join('')),
      fc.constantFrom<unknown>(42, true, null, [], {}),
    );
    fc.assert(
      fc.property(arbValid, arbValid, arbInvalid, fc.constantFrom(...LANGS), (name, city, bad, lang) => {
        const ui = UI[lang];
        // Only the city is invalid: the named line uses the valid name and has no city (R11.7, R11.8).
        const noCity = bulletinName(parseProfile(JSON.stringify({ name, city: bad })), ui);
        expect(noCity).not.toBeNull();
        expect(noCity).toContain(sanitizeName(name));
        expect(noCity).not.toContain(cityPhrase(lang));
        if (typeof bad === 'string') expect(noCity).not.toContain(bad);
        // Only the name is invalid: no named line, so the no-name bulletin plays (R11.9).
        expect(bulletinName(parseProfile(JSON.stringify({ name: bad, city })), ui)).toBeNull();
        // Both valid: the line holds both, character for character.
        const both = bulletinName(parseProfile(JSON.stringify({ name, city })), ui);
        expect(both).toContain(sanitizeName(name));
        expect(both).toContain(sanitizeName(city));
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 19: The Profile never leaves the device
// **Validates: Requirements 11.2, 11.3**
describe('Property 19: The Profile never leaves the device', () => {
  const WORLDS: World[] = ['tower', 'maze', 'booth'].map((id) => parseWorld(readFileSync(`story/${id}.json`, 'utf8')));
  const SYSTEM = JSON.parse(readFileSync('story/system-lines.json', 'utf8')) as SystemLinesFile;
  /** Line_Id -> text, built the same way main.ts builds its TEXTS map. */
  const TEXTS: ReadonlyMap<string, string> = new Map(lineCatalog(WORLDS, SYSTEM).map((l) => [l.id, l.text] as [string, string]));
  /** Player speech the authored matcher does not know, so the live guide is asked. It never holds the Profile. */
  const MUMBLE = ['hmm', 'uh what was that', 'mmm static on the line'] as const;

  /** One scripted move: an exit or authored intent of the current node, a lock answer, the player's own name, or any Intent. */
  type Move = { kind: 'exit' | 'authored' | 'solve' | 'say_name'; pick: number } | { kind: 'random'; intent: Intent };
  const arbMove: fc.Arbitrary<Move> = fc.oneof(
    { weight: 4, arbitrary: fc.record({ kind: fc.constantFrom<'exit' | 'authored' | 'solve' | 'say_name'>('exit', 'authored', 'solve', 'say_name'), pick: fc.nat(20) }) },
    { weight: 1, arbitrary: arbIntent.map((intent): Move => ({ kind: 'random', intent })) },
  );
  /** Unique markers that survive profileField unchanged and cannot occur in any authored ref or text. */
  const arbCase = fc.record({
    name: fc.stringMatching(/^[a-z0-9]{8,14}$/).map((x) => `Zqname${x}`),
    city: fc.stringMatching(/^[a-z0-9]{8,14}$/).map((x) => `Zqcity${x}`),
    withCity: fc.boolean(),
    lang: fc.constantFrom(...LANGS),
    available: fc.boolean(),
    mumble: fc.constantFrom(...MUMBLE),
    moves: fc.array(arbMove, { maxLength: 30 }),
  });

  function moveIntent(mv: Move, node: Node, s: GameState, profile: Profile): Intent {
    switch (mv.kind) {
      case 'random': return mv.intent;
      case 'exit': return node.exits.length ? { type: 'go', exitId: node.exits[mv.pick % node.exits.length]!.id } : { type: 'none' };
      case 'authored': return node.intents.length ? intentFromAllowed(node.intents[mv.pick % node.intents.length]!) : { type: 'none' };
      case 'solve': {
        const a = node.lock?.answers[s.lang] ?? [];
        return a.length ? { type: 'answer', text: a[mv.pick % a.length]! } : { type: 'none' };
      }
      case 'say_name': return { type: 'answer', text: profile.name ?? '' };
    }
  }

  /** The real mixer on a fake AudioContext (as makeMixer in player-units.test.ts); the narration source records every ref it is asked for. */
  function recordingMixer(available: boolean) {
    const loaded: string[] = [];
    const param = { setTargetAtTime: () => {} };
    const ctx = {
      currentTime: 0,
      createBufferSource() {
        const src = {
          buffer: null as unknown, onended: null as null | (() => void), connect: () => {}, stop: () => {},
          start() { queueMicrotask(() => src.onended?.()); },
        };
        return src;
      },
    };
    const source: NarrationSource = {
      load: async (ref) => { loaded.push(ref); return available ? (ref as unknown as AudioBuffer) : null; },
    };
    const mixer = new WebAudioSpatialMixer(source);
    Object.assign(mixer as unknown as Record<string, unknown>, {
      ctx, narrIn: {}, ambBus: { gain: param }, staticGain: { gain: param }, style: 'behind',
    });
    return { mixer, loaded };
  }

  it('no requested clip ref, no loaded ref and no live guide request holds the name or city marker', async () => {
    await fc.assert(
      fc.asyncProperty(arbCase, async (c) => {
        const markers = [c.name, c.city];
        for (const m of markers) expect(profileField(m)).toBe(m);
        const profile: Profile = { name: c.name, city: c.withCity ? c.city : null };
        const leaks = (x: string): boolean => markers.some((m) => x.toLowerCase().includes(m.toLowerCase()));

        const requests: { url: string; body: string; headers: string }[] = [];
        const spy: typeof fetch = async (u, init) => {
          requests.push({ url: String(u), body: String(init?.body ?? ''), headers: JSON.stringify(init?.headers ?? {}) });
          return new Response('{"intent":"none"}');
        };
        const guide = new LiveLlmMapper('https://guide.test/guide', spy);

        for (const w of WORLDS) {
          const { mixer, loaded } = recordingMixer(c.available);
          const requested: string[] = [];
          const shown: string[] = [];
          const deps: SentenceDeps = {
            playNarration: (ref, l, text, onStart) => { requested.push(ref); return mixer.playNarration(ref, l, text, onStart); },
            caption: {
              get textContent(): string | null { return shown.at(-1) ?? ''; },
              set textContent(v: string | null) { shown.push(v ?? ''); },
            },
            isCurrent: () => true,
            onMissing: () => {},
            pause: async () => {},
          };
          const speakEvents = async (s: GameState): Promise<void> => {
            for (const ev of s.events) {
              const liveName = bulletinName(profile, UI[s.lang]);
              const segs = segmentsFor(ev, { world: w, node: w.nodes[s.nodeId]!, lang: s.lang, texts: TEXTS, liveName });
              await playSentence(segs, s.lang, deps);
            }
          };
          // As main.ts: the live guide is asked only at a node without a lock.
          const askGuide = async (s: GameState): Promise<void> => {
            const here = w.nodes[s.nodeId]!;
            if (!here.lock) await guide.map(c.mumble, here, s.lang, new AbortController().signal);
          };

          let s = initialState(w, c.lang, profile.name);
          await speakEvents(s);
          await askGuide(s);
          for (const mv of c.moves) {
            s = step(w, s, moveIntent(mv, w.nodes[s.nodeId]!, s, profile));
            await speakEvents(s);
            await askGuide(s);
          }

          for (const r of requested) expect(leaks(r), `${w.id} requested ${r}`).toBe(false);
          for (const r of loaded) expect(leaks(r), `${w.id} loaded ${r}`).toBe(false);
          // The live:name Segment is spoken locally and never fetched.
          expect(loaded).not.toContain(LIVE_NAME);
          if (w.bulletinAtStart && w.bulletin) {
            // The start bulletin carries the Profile only to local playback and the caption (R11.3).
            expect(requested).toContain(LIVE_NAME);
            expect(shown).toContain(bulletinName(profile, UI[c.lang]));
          }
        }

        expect(requests.length, 'the live guide was asked at least once').toBeGreaterThan(0);
        for (const r of requests) {
          expect(leaks(r.url), r.url).toBe(false);
          expect(leaks(r.headers), r.headers).toBe(false);
          expect(leaks(r.body), r.body).toBe(false);
        }
      }),
      { numRuns: 100 },
    );
  });
});

// Feature: haunted-radio-ui, Property 21: Game_Text is passed through literally
// **Validates: Requirements 12.6, 12.1**
describe('Property 21: Game_Text is passed through literally', () => {
  /** Markup characters and fragments, including ones a browser would run if parsed as HTML. */
  const fragment = fc.constantFrom(
    '<', '>', '&', '"', "'", '<script>', '</script>', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>',
    '<img onerror=…>', '&amp;', '&lt;', '&#60;', '<!--', '-->', '<b>', '</p>', '<a href="javascript:x">', '${x}', '`',
  );
  /** Text that always holds at least one markup fragment, mixed with random text. */
  const markupText = fc
    .tuple(fc.array(fc.oneof(fragment, fc.string({ maxLength: 4 })), { maxLength: 6 }), fragment, fc.nat())
    .map(([parts, f, at]) => {
      const out = [...parts];
      out.splice(at % (out.length + 1), 0, f);
      return out.join('');
    });
  const lang = fc.constantFrom(...LANGS);

  it('stationLabel keeps a markup world title character for character', () => {
    fc.assert(
      fc.property(markupText, markupText, fc.integer({ min: 875, max: 1080 }), lang, (en, es, tenths, l) => {
        const st: StationInfo = { id: 'tower', dial: tenths / 10, title: { en, es } };
        const label = stationLabel(st, l);
        expect(label).toBe(`${st.dial.toFixed(1)} · ${st.title[l]}`);
        expect(label).toContain(st.title[l]);
      }),
      RUNS,
    );
  });

  it('routeEvents keeps markup announce text, exit labels and clarify labels unchanged', () => {
    const labels = fc.array(markupText, { minLength: 1, maxLength: 5 });
    fc.assert(
      fc.property(markupText, labels, lang, (announce, ls, l) => {
        const ids = ls.map((_, i) => `e${i}`);
        const ctx: RouteCtx = { lang: l, ui: UI[l], exitLabel: (id) => ls[Number(id.slice(1))]!, nextStation: 'maze' };
        const effects = routeEvents(
          [
            { kind: 'announce', text: announce },
            { kind: 'offer_options', exitIds: ids },
            { kind: 'clarify', candidates: ids.map((id) => `go:${id}`) },
          ],
          ctx,
        );
        const lives = effects.filter((e): e is Extract<UiEffect, { kind: 'live' }> => e.kind === 'live');
        expect(lives).toHaveLength(3);
        const [announceLive, optionsLive, clarifyLive] = lives;
        expect(announceLive!.text).toBe(announce);
        const spoken = effects.find((e) => e.kind === 'speak') as Extract<UiEffect, { kind: 'speak' }>;
        expect(spoken.event).toEqual({ kind: 'announce', text: announce });

        const options = effects.find((e) => e.kind === 'options') as Extract<UiEffect, { kind: 'options' }>;
        expect(options.items.map((it) => it.label)).toEqual(ls.map((x, i) => `${i + 1}. ${x}`));
        for (const x of ls) {
          expect(optionsLive!.text).toContain(x);
          expect(clarifyLive!.text).toContain(x);
        }
      }),
      RUNS,
    );
  });

  it('bulletinName keeps the name and city as given, and a name stored through profileField appears literally', () => {
    fc.assert(
      fc.property(markupText, fc.option(markupText, { nil: null }), lang, (raw, city, l) => {
        // bulletinName itself never escapes or strips: a markup name in the Profile is written as is.
        // markupText always holds a fragment, so the name is never empty here.
        const direct = bulletinName({ name: raw, city }, UI[l]);
        expect(direct).toContain(raw);
        if (city) expect(direct).toContain(city);
        // From the Notice_Screen the name passes through profileField/sanitizeName; whatever is stored is kept.
        const stored: Profile = { name: profileField(raw), city: city === null ? null : profileField(city) };
        const line = bulletinName(stored, UI[l]);
        if (stored.name === null) {
          expect(line).toBeNull();
        } else {
          expect(line).toContain(stored.name);
          if (stored.city) expect(line).toContain(stored.city);
          expect(bulletinName(parseProfile(serializeProfile(stored)), UI[l])).toBe(line);
        }
      }),
      RUNS,
    );
  });

  it('examples: script and img fragments pass through every function unchanged', () => {
    const odd = '<img src=x onerror=alert(1)>&amp;"';
    expect(stationLabel({ id: 'maze', dial: 94.7, title: { en: odd, es: odd } }, 'en')).toBe(`94.7 · ${odd}`);
    const ctx: RouteCtx = { lang: 'en', ui: UI.en, exitLabel: () => '<script>x</script>', nextStation: 'maze' };
    const got = routeEvents([{ kind: 'announce', text: odd }, { kind: 'offer_options', exitIds: ['a'] }], ctx);
    expect(got[0]).toEqual({ kind: 'live', text: odd });
    expect(got).toContainEqual({ kind: 'options', items: [{ n: 1, exitId: 'a', label: '1. <script>x</script>' }] });
    expect(bulletinName({ name: '<b>Ana</b>', city: '"Lima"' }, UI.en)).toBe(`<b>Ana</b>, ${UI.en.from} "Lima".`);
    const name = profileField('<b>Ana</b>');
    expect(name).toBe('bAnab');
    expect(bulletinName({ name, city: null }, UI.en)).toBe('bAnab.');
  });
});

// Feature: haunted-radio-ui, Property 14: Radar geometry
// **Validates: Requirements 5.1, 5.2, 5.3, 5.8**
describe('Property 14: Radar geometry', () => {
  /** Azimuth in (-180, 180]: any double in range, -180 itself excluded, plus the compass points and values near the ends. */
  const azimuth = fc.oneof(
    fc.double({ min: -180, max: 180, noNaN: true }).filter((a) => a > -180),
    fc.constantFrom(0, -0, 90, -90, 180, 179.999999, -179.999999, 45, -135, 1e-9, -1e-9),
  );
  /** Distances in metres: the centre, near the listener, around MAX_DISTANCE_M and past the rim. */
  const positiveDistance = fc.oneof(
    fc.double({ min: 1e-3, max: 50, noNaN: true }),
    fc.constantFrom(1e-3, 0.5, 6, 11.999, 12, 12.001, 50),
  );
  const distance = fc.oneof(positiveDistance, fc.constant(0));
  /** Authored gain is 0..1; values outside it check that the mapping stays monotone at the clamp. */
  const gain = fc.oneof(fc.double({ min: -1, max: 2, noNaN: true }), fc.constantFrom(0, 0.5, 1));
  const blipArb: fc.Arbitrary<RadarBlip> = fc.record({
    id: fc.oneof(fc.string({ maxLength: 6 }), fc.constantFrom('a', 'b', 'drip')),
    soundRef: fc.string({ maxLength: 6 }),
    azimuthDeg: azimuth,
    elevationDeg: fc.double({ min: -90, max: 90, noNaN: true }),
    distance,
    gain,
    moving: fc.boolean(),
  });
  const blips = fc.oneof(fc.constant<RadarBlip[]>([]), fc.array(blipArb, { maxLength: 12 }));

  const EPS = 1e-12;
  const radius = (m: { x: number; y: number }): number => Math.hypot(m.x, m.y);
  /** Signed difference a - b folded into [-180, 180). */
  const angleDiff = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;

  it('one mark per Blip with the same ids and order; angle equals azimuthDeg mod 360; radius at most 1', () => {
    fc.assert(
      fc.property(blips, (list) => {
        const before = structuredClone(list);
        const marks = blipMarks(list);
        expect(list).toEqual(before);
        // R5.1, R5.8: exactly one mark per Blip, none for an empty list.
        expect(marks).toHaveLength(list.length);
        if (list.length === 0) expect(marks).toEqual([]);
        marks.forEach((m, i) => {
          const b = list[i]!;
          expect(m.id).toBe(b.id);
          expect(radius(m), JSON.stringify(b)).toBeLessThanOrEqual(1 + EPS);
          // R5.2: 0 at the top (-y), +90 to the right (+x), 180 at the bottom.
          if (b.distance > 0) {
            const deg = (Math.atan2(m.x, -m.y) * 180) / Math.PI;
            expect(Math.abs(angleDiff(deg, b.azimuthDeg)), JSON.stringify(b)).toBeLessThanOrEqual(1e-6);
          }
        });
      }),
      RUNS,
    );
  });

  it('of two Blips that differ only in distance, the nearer one has a radius no greater than the farther one', () => {
    fc.assert(
      fc.property(blipArb, distance, distance, (base, d1, d2) => {
        const [near, far] = d1 <= d2 ? [d1, d2] : [d2, d1];
        const [mNear, mFar] = blipMarks([{ ...base, distance: near }, { ...base, distance: far }]);
        expect(radius(mNear!), `${near} vs ${far}`).toBeLessThanOrEqual(radius(mFar!) + EPS);
        expect(mNear!.alpha).toBe(mFar!.alpha);
      }),
      RUNS,
    );
  });

  it('of two Blips that differ only in gain, the higher gain has an alpha no lower than the other', () => {
    fc.assert(
      fc.property(blipArb, gain, gain, (base, g1, g2) => {
        const [low, high] = g1 <= g2 ? [g1, g2] : [g2, g1];
        const [mLow, mHigh] = blipMarks([{ ...base, gain: low }, { ...base, gain: high }]);
        expect(mHigh!.alpha, `${low} vs ${high}`).toBeGreaterThanOrEqual(mLow!.alpha);
        expect(mHigh!.x).toBe(mLow!.x);
        expect(mHigh!.y).toBe(mLow!.y);
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 15: No Flash from the Visualizer
// **Validates: Requirements 7.4, 5.7, 5.10**
describe('Property 15: No Flash from the Visualizer', () => {
  /** A small id pool so the same marks stay, leave and come back across frames. */
  const markId = fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f');
  /** blipMarks gives alphas in 0.25..0.85; wider and odd values check the clamp. */
  const alpha = fc.oneof(
    fc.double({ min: 0, max: 1, noNaN: true }),
    fc.double({ min: -0.5, max: 1.5, noNaN: true }),
    fc.constantFrom(0, 0.25, 0.85, 1, Number.NaN),
  );
  const markArb: fc.Arbitrary<Mark> = fc.record({
    id: markId,
    x: fc.double({ min: -1, max: 1, noNaN: true }),
    y: fc.double({ min: -1, max: 1, noNaN: true }),
    alpha,
  });
  /** One target list per frame. Blip ids are unique at a node, so ids are unique within a list. */
  const targetArb = fc.uniqueArray(markArb, { selector: (m) => m.id, maxLength: 6 });
  /** Frame intervals from 1 to 100 ms, with the common 60 Hz and 30 Hz intervals and both ends. */
  const dtArb = fc.oneof(fc.double({ min: 1, max: 100, noNaN: true }), fc.constantFrom(1, 1000 / 60, 1000 / 30, 100));
  /** About one frame in eight is a Station change: main.ts then passes an empty `prev` (R5.10). */
  const stationChange = fc.oneof({ arbitrary: fc.constant(false), weight: 7 }, { arbitrary: fc.constant(true), weight: 1 });
  const frameArb = fc.record({ target: targetArb, dtMs: dtArb, stationChange });
  const framesArb = fc.array(frameArb, { minLength: 1, maxLength: 60 });

  const EPS = 1e-12;

  it('between consecutive outputs no alpha changes by more than dtMs / FADE_MS, and every alpha stays in 0 to 1', () => {
    fc.assert(
      fc.property(framesArb, (frames) => {
        let shown: Mark[] = [];
        frames.forEach(({ target, dtMs, stationChange: change }, i) => {
          const prev = change ? [] : shown;
          const out = fadeMarks(prev, target, dtMs, false);
          const maxStep = dtMs / FADE_MS;
          const where = `frame ${i}, dt ${dtMs}, prev ${JSON.stringify(prev)}, target ${JSON.stringify(target)}, out ${JSON.stringify(out)}`;
          const before = new Map(prev.map((m) => [m.id, m.alpha]));
          expect(new Set(out.map((m) => m.id)).size, where).toBe(out.length);
          for (const m of out) {
            expect(Number.isFinite(m.alpha), where).toBe(true);
            expect(m.alpha, where).toBeGreaterThanOrEqual(0);
            expect(m.alpha, where).toBeLessThanOrEqual(1);
            // A mark new in this frame starts from alpha 0.
            expect(Math.abs(m.alpha - (before.get(m.id) ?? 0)), where).toBeLessThanOrEqual(maxStep + EPS);
          }
          // A mark that is no longer drawn went from its last alpha to 0 in this frame.
          const drawn = new Set(out.map((m) => m.id));
          for (const p of prev) {
            if (!drawn.has(p.id)) expect(p.alpha, where).toBeLessThanOrEqual(maxStep + EPS);
          }
          if (change) {
            const ids = new Set(target.map((t) => t.id));
            for (const m of out) expect(ids.has(m.id), where).toBe(true);
          }
          shown = out;
        });
      }),
      RUNS,
    );
  });

  it('with an empty prev (a Station change) the output holds only ids from the new target, each fading in from 0', () => {
    fc.assert(
      fc.property(framesArb, targetArb, dtArb, (history, target, dtMs) => {
        // Marks drawn on the previous Station, built by running the fade over a history of frames.
        let old: Mark[] = [];
        for (const f of history) old = fadeMarks(old, f.target, f.dtMs, false);
        const out = fadeMarks([], target, dtMs, false);
        const ids = new Set(target.map((t) => t.id));
        const where = `old ${JSON.stringify(old)}, target ${JSON.stringify(target)}, dt ${dtMs}, out ${JSON.stringify(out)}`;
        for (const m of out) {
          expect(ids.has(m.id), where).toBe(true);
          expect(m.alpha, where).toBeGreaterThanOrEqual(0);
          expect(m.alpha, where).toBeLessThanOrEqual(dtMs / FADE_MS + EPS);
        }
      }),
      RUNS,
    );
  });
});

// Feature: haunted-radio-ui, Property 24: Credits list exactly the recorded voices
// **Validates: Requirements 13.6**
describe('Property 24: Credits list exactly the recorded voices', () => {
  // The THIRD_PARTY.md columns; each generated table puts them in a random order.
  const COLUMNS = ['Asset', 'Source', 'Version', 'License', 'Voice or model id', 'Date checked', 'Verified by'] as const;
  type Column = (typeof COLUMNS)[number];
  const OTHER_COLUMNS = COLUMNS.filter((c) => c !== 'Voice or model id');
  const LOWER = [...'abcdefghijklmnopqrstuvwxyz'];
  const DIGITS = [...'0123456789'];
  // Cell text: letters, digits, spaces, markdown and HTML markup, non-ASCII, and `|` (written escaped as `\|`).
  // No backslash and no newline, so `\|` is the only escape in a row.
  const TEXT_CHARS = [...LOWER, ...'ABCXYZ', ...DIGITS, ' ', ' ', ...'*_`[]()<>#&!~:-.,/=+@é…', '|'];
  const textArb = fc.array(fc.constantFrom(...TEXT_CHARS), { maxLength: 24 }).map((cs) => cs.join('').trim());
  const roleArb = fc.oneof(
    fc.constantFrom('host', 'narrator'),
    fc.tuple(fc.constantFrom(...LOWER), fc.array(fc.constantFrom(...LOWER, ...DIGITS), { maxLength: 7 })).map(([h, t]) => h + t.join('')),
  );
  const langArb = fc.oneof(
    fc.constantFrom('en', 'es'),
    fc.array(fc.constantFrom(...LOWER), { minLength: 2, maxLength: 3 }).map((cs) => cs.join('')),
  );
  /** A voice id cell: `<role>-<lang> =` then any text. */
  const voiceIdArb = fc
    .tuple(roleArb, langArb, fc.constantFrom('', ' ', '  '), textArb)
    .map(([r, l, sp, t]) => `${r}-${l}${sp}=${t === '' ? '' : ' ' + t}`);
  /** An id cell that does not start with `<role>-<lang> =`. */
  const otherIdArb = fc.oneof(
    fc.constant(''),
    // Free text whose first character is not a lowercase letter (a runtime, a dataset, markup).
    fc.tuple(fc.constantFrom(...'ABZ019*_`[(<#&!~:-.,/=|é'), textArb).map(([c, t]) => (c + t).trim()),
    // `<role>-<lang>` with no `=` after it.
    fc.tuple(roleArb, langArb, textArb.filter((t) => !t.startsWith('='))).map(([r, l, t]) => `${r}-${l} ${t}`.trim()),
    // Underscore in place of the hyphen.
    fc.tuple(roleArb, langArb, textArb).map(([r, l, t]) => `${r}_${l} = ${t}`.trim()),
    // A voice id wrapped in markup.
    fc.tuple(fc.constantFrom(['*', '*'], ['**', '**'], ['`', '`'], ['[', ']'], ['<b>', '</b>']), roleArb, langArb, textArb)
      .map(([[open, close], r, l, t]) => `${open}${r}-${l}${close} = ${t}`.trim()),
  );
  const restArb = fc.array(textArb, { minLength: OTHER_COLUMNS.length, maxLength: OTHER_COLUMNS.length });
  const rowArb = fc.oneof(
    fc.record({ voice: fc.constant(true), id: voiceIdArb, rest: restArb }),
    fc.record({ voice: fc.constant(false), id: otherIdArb, rest: restArb }),
  );
  type Row = { voice: boolean; id: string; rest: string[] };
  const cellsOf = (row: Row): Record<Column, string> => {
    const out = { 'Voice or model id': row.id } as Record<Column, string>;
    OTHER_COLUMNS.forEach((c, i) => {
      out[c] = row.rest[i] ?? '';
    });
    return out;
  };
  const esc = (s: string) => s.replaceAll('|', '\\|');
  const tableLine = (cs: readonly string[]) => `| ${cs.map(esc).join(' | ')} |`;

  const docArb = fc.record({
    order: fc.shuffledSubarray([...COLUMNS], { minLength: COLUMNS.length, maxLength: COLUMNS.length }),
    rows: fc.array(rowArb, { maxLength: 12 }),
    // A table without a "Voice or model id" column, holding voice-like cells, before or after the voice table.
    otherTable: fc.constantFrom('none', 'before', 'after'),
    otherRows: fc.array(fc.tuple(voiceIdArb, textArb), { maxLength: 4 }),
    eol: fc.constantFrom('\n', '\r\n'),
  });

  it('voiceRows returns exactly the voice rows, in table order, with their Asset and License cells', () => {
    fc.assert(
      fc.property(docArb, ({ order, rows, otherTable, otherRows, eol }) => {
        const voiceTable = [
          tableLine(order),
          `|${order.map(() => '---').join('|')}|`,
          ...rows.map((r) => {
            const cs = cellsOf(r);
            return tableLine(order.map((c) => cs[c]));
          }),
        ];
        const other = [tableLine(['Advisory', 'License', 'Decision']), '|---|---|---|', ...otherRows.map(([id, t]) => tableLine([id, 'MIT', t]))];
        const doc = [
          '# Third-party assets',
          'Every voice is synthetic.',
          '',
          ...(otherTable === 'before' ? [...other, ''] : []),
          ...voiceTable,
          ...(otherTable === 'after' ? ['', ...other] : []),
          '',
        ].join(eol);
        const expected: VoiceRow[] = rows
          .filter((r) => r.voice)
          .map((r) => {
            const cs = cellsOf(r);
            return { asset: cs.Asset, voiceId: cs['Voice or model id'], license: cs.License };
          });
        expect(voiceRows(doc), `doc ${JSON.stringify(doc)}`).toEqual(expected);
      }),
      RUNS,
    );
  });
});
