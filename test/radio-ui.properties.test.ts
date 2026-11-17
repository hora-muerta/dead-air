import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { UI } from '../src/player/i18n.ts';
import { pickLang } from '../src/intent/matcher.ts';
import { noticeText, startState, stationLabel, stationOrder, stepStation, tunePlan, type StationId, type StationInfo } from '../src/player/dial.ts';
import { initialState, step } from '../src/engine/step.ts';
import { loadSave, parseWorld, serializeState } from '../src/engine/serialize.ts';
import type { GameState, Lang, Level, World } from '../src/engine/types.ts';
import { arbIntentSequence } from './arbitraries.ts';
import { INTENSITY_CEILING, clampLevel, intensityIntent } from '../src/player/intensity.ts';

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
