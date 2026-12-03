import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { SOUNDS, impulseResponse } from '../src/adapters/procedural-sounds.ts';
import { classifyStroke, keyToAction, tapsToAction, SWIPE_PX } from '../src/adapters/touch-keyboard.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { catalog, ROOT } from '../tools/line-catalog.ts';
import { segmentsFor, type Segment } from '../src/player/segments.ts';
import { createFailureNotice, playSentence, type SentenceDeps } from '../src/player/sentence.ts';
import { WebAudioSpatialMixer, type NarrationSource } from '../src/adapters/web-audio-mixer.ts';
import { exitLabelKey, optionNumberKey } from '../src/engine/assets.ts';
import { UI } from '../src/player/i18n.ts';
import { INTENSITY_CEILING, clampLevel, intensityIntent, knobText } from '../src/player/intensity.ts';
import { initialLoading, loadingStep, markSentenceStarts, type LoadingInput, type LoadingModel } from '../src/player/loading.ts';
import { focusSurfaceAfter, liveText, optionKeyIntent, routeEvents, sayText, shouldTick, type RouteCtx, type TickGate } from '../src/player/routing.ts';
import { FADE_MS, MARK_COLOUR, MAX_DISTANCE_M, RING_COLOUR, blipMarks, fadeMarks, paintRadar, type Mark, type RadarContext } from '../src/player/visualizer.ts';
import type { RadarBlip } from '../src/engine/radar.ts';
import type { Lang, World } from '../src/engine/types.ts';

const worlds = ['tower', 'maze', 'booth'].map((w) => parseWorld(readFileSync(`story/${w}.json`, 'utf8')));


describe('procedural sound bank', () => {
  it('every sound referenced by the Tower and every cue exists', () => {
    const refs = new Set<string>();
    for (const w of worlds) for (const n of Object.values(w.nodes)) {
      for (const s of n.sources) refs.add(s.soundRef);
      if (n.ambienceRef) refs.add(n.ambienceRef);
    }
    for (const c of ['bump', 'turn', 'gesture_ok', 'gesture_fail', 'mic_on', 'mic_off', 'echo_open', 'echo_wall', 'unlock', 'locked']) refs.add(`cue/${c}`);
    refs.add('ui/static');
    for (const r of refs) expect(SOUNDS[r], r).toBeDefined();
  });
  it('every sound is finite, non-silent, never clips, and is deterministic', () => {
    for (const [ref, synth] of Object.entries(SOUNDS)) {
      const a = synth(22050);
      let peak = 0;
      let finite = true;
      for (const v of a) { if (!Number.isFinite(v)) finite = false; else if (Math.abs(v) > peak) peak = Math.abs(v); }
      expect(finite, ref).toBe(true);
      expect(peak, ref).toBeGreaterThan(0.01);
      expect(peak, ref).toBeLessThanOrEqual(1);
      const b = synth(22050);
      expect(b.length === a.length && b.every((v, i) => v === a[i]), `${ref} deterministic`).toBe(true);
    }
  });
  it('the carousel bells strike exactly four times per loop (the Maze lock depends on it)', () => {
    const a = SOUNDS['sfx/carousel_bells']!(8000);
    let onsets = 0; let prev = 0;
    const win = 160;
    for (let i = 0; i + win < a.length; i += win) {
      let e = 0; for (let j = i; j < i + win; j++) e = Math.max(e, Math.abs(a[j]!));
      if (e > 0.3 && prev <= 0.3 * 0.6) onsets++;
      prev = e;
    }
    expect(onsets).toBe(4);
  });
  it('impulse responses decay and are finite', () => {
    const [l, r] = impulseResponse(22050, 'ir/stairwell');
    expect(l.length).toBe(r.length);
    const head = l.slice(0, 2000).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    const tail = l.slice(-2000).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(tail).toBeLessThan(head);
  });
});

describe('keyboard and gestures (Req 3.2, 13.1)', () => {
  it('keys map to actions; repeats are ignored', () => {
    expect(keyToAction('ArrowLeft')).toEqual({ kind: 'turn_left' });
    expect(keyToAction('Enter')).toEqual({ kind: 'act' });
    expect(keyToAction('3')).toEqual({ kind: 'option', n: 3 });
    expect(keyToAction(' ')).toEqual({ kind: 'talk_start' });
    expect(keyToAction('ArrowUp', true)).toBeNull();
    expect(keyToAction('x')).toBeNull();
  });
  it('swipes classify by dominant axis', () => {
    fc.assert(
      fc.property(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -400, max: 400 }), (dx, dy) => {
        const g = classifyStroke({ pointers: 1, dx, dy, durationMs: 200 });
        if (Math.hypot(dx, dy) < SWIPE_PX) return;
        if (Math.abs(dx) >= Math.abs(dy)) expect(g).toEqual({ kind: dx < 0 ? 'turn_left' : 'turn_right' });
        else expect(g).toEqual({ kind: dy < 0 ? 'forward' : 'back' });
      }),
    );
  });
  it('multi-finger taps and tap counts', () => {
    expect(classifyStroke({ pointers: 2, dx: 0, dy: 0, durationMs: 100 })).toEqual({ kind: 'help' });
    expect(classifyStroke({ pointers: 3, dx: 2, dy: 1, durationMs: 100 })).toEqual({ kind: 'toggle_lang' });
    expect(classifyStroke({ pointers: 2, dx: -120, dy: 5, durationMs: 200 })).toEqual({ kind: 'menu' });
    expect(classifyStroke({ pointers: 1, dx: 0, dy: 0, durationMs: 80 })).toEqual({ kind: 'tap' });
    expect(tapsToAction(2)).toEqual({ kind: 'act' });
    expect(tapsToAction(3)).toEqual({ kind: 'repeat' });
  });
});

// WCAG relative luminance contrast (Req 5.2; haunted-radio-ui R6.4, R8.1, R8.9). Every colour comes from src/player/style.css.
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

/** style.css as selector -> declarations. Comments stripped; rules inside @media or @keyframes are read as plain rules. */
function cssRules(css: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>();
  for (const [, sel = '', body = ''] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const key = sel.trim().replace(/\s+/g, ' ');
    const decls = rules.get(key) ?? {};
    for (const d of body.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    rules.set(key, decls);
  }
  return rules;
}

describe('palette contrast from style.css (Req 5.2, R6.4, R8.1, R8.9)', () => {
  const rules = cssRules(readFileSync('src/player/style.css', 'utf8'));
  const decl = (sel: string, prop: string): string => {
    const v = rules.get(sel)?.[prop];
    if (v === undefined) throw new Error(`style.css has no "${sel} { ${prop} }"`);
    return v;
  };
  const solid = (token: string): string => {
    const m = /^var\((--[\w-]+)\)$/.exec(token);
    if (m) return solid(decl(':root', m[1]!));
    if (/^#[0-9a-f]{3}$/i.test(token)) return `#${[...token.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
    if (/^#[0-9a-f]{6}$/i.test(token)) return token.toLowerCase();
    throw new Error(`not a solid colour: ${token}`);
  };
  /** The colours a value paints: one for a solid colour, every stop for a gradient (its darkest and lightest points). */
  const colours = (value: string): string[] => {
    const found = value.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|var\(--[\w-]+\)/g) ?? [];
    if (found.length === 0) throw new Error(`no colour in "${value}"`);
    return found.map(solid);
  };

  // Text surfaces, each read from the rule that paints it.
  const BG: Record<string, string> = {
    page: 'html, body', // body, Notice_Screen, Caption_Area, Option_List area, say form
    skip: '.skip:focus, .skip:focus-visible',
    button: 'button', // every button, including the Option_List and credits close button
    textInput: 'input[type=text]',
    cabinet: '.cabinet', // bakelite sheen and grain behind the Dial legend and the knob labels
    dialTile: '.dial label',
    surface: '#surface',
    credits: '#credits',
    grille: '.grille', // Speaker_Grille cloth around the Game_Surface (no text; checked for the focus ring)
    key: '.key, .knobs button, #options button', // key caps: knob row, Option_List, Control_Pad
    lampOff: '.on-air', // ON AIR lamp at rest
    lampOn: '.on-air::before', // ON AIR lamp lit (its layer covers the rest colour)
    dialWindow: '.dial-window', // backlit glass behind the FM numerals: sheen, --glass-1 centre and --glass-0 edge
  };
  const bg = (key: string): string[] => colours(decl(BG[key]!, 'background'));

  // Every rule in style.css that sets a text colour, with the surface it sits on.
  const TEXT: [selector: string, bgKey: string][] = [
    ['html, body', 'page'], ['h1', 'page'], ['#notice p', 'page'], ['details', 'page'], ['summary', 'page'],
    ['legend', 'page'], ['label', 'page'], ['.status', 'page'], ['#caption', 'page'],
    ['.sysline', 'page'], // system messages that have no caption, under #caption (radio-visual-polish D5)
    ['.skip:focus, .skip:focus-visible', 'skip'],
    ['button', 'button'], ['button.primary', 'button'], ['button[aria-pressed=true], button[aria-checked=true]', 'button'],
    ['button[aria-disabled=true]', 'button'],
    // Key caps take their text colour from the button rules above.
    ['button', 'key'], ['button[aria-pressed=true], button[aria-checked=true]', 'key'], ['button[aria-disabled=true]', 'key'],
    ['.on-air', 'lampOff'], ['.on-air', 'lampOn'],
    ['input[type=text]', 'textInput'],
    ['.dial legend', 'cabinet'], ['.knobs label', 'cabinet'],
    ['.deck-label', 'cabinet'], // Control_Pad group label; the deck has no background of its own
    ['#pad .key::before', 'key'], // Control_Pad direction glyphs on the key caps
    ['.lock-word', 'key'], // the visible "locked" word beside the Lock_Mark on an Exit_Button key cap
    ['.fm-scale', 'dialWindow'], // FM numerals and ticks paint currentColor from this rule
    ['.dial label', 'dialTile'], ['.dial label:has(input:checked)', 'dialTile'],
    ['#credits', 'credits'], ['#credits h2', 'credits'], ['#credits h3', 'credits'], ['#credits p, #credits li', 'credits'],
    ['#credits-copyright, #credits-license', 'credits'], ['#credits a', 'credits'],
    ['#credits a:hover, #credits a:focus-visible', 'credits'],
  ];
  const lowest = (fgs: string[], bgs: string[]) => Math.min(...fgs.flatMap((f) => bgs.map((b) => ratio(f, b))));
  const label = (fgs: () => string[], bgs: () => string[]) => {
    try { return `${fgs().join('/')} on ${bgs().join('/')} = ${lowest(fgs(), bgs()).toFixed(2)}:1`; } catch (e) { return (e as Error).message; }
  };
  const assertAtLeast = (fgs: string[], bgs: string[], min: number, what: string) => {
    for (const f of fgs) for (const b of bgs) expect(ratio(f, b), `${what}: ${f} on ${b}`).toBeGreaterThanOrEqual(min);
  };

  for (const fg of ['--ink', '--dim', '--amber', '--focus']) {
    for (const key of ['page', 'button']) {
      it(`${fg} on ${key}: ${label(() => [solid(`var(${fg})`)], () => bg(key))}`, () => {
        assertAtLeast([solid(`var(${fg})`)], bg(key), 4.5, fg);
      });
    }
  }

  for (const [sel, key] of TEXT) {
    it(`text "${sel}" on ${key}: ${label(() => colours(decl(sel, 'color')), () => bg(key))}`, () => {
      assertAtLeast(colours(decl(sel, 'color')), bg(key), 4.5, sel);
    });
  }

  it('every rule in style.css that sets a text colour is in the checked list', () => {
    const listed = new Set(TEXT.map(([sel]) => sel));
    const unlisted = [...rules].filter(([sel, d]) => d.color !== undefined && !listed.has(sel)).map(([sel]) => sel);
    expect(unlisted).toEqual([]);
  });

  const outlines = [...rules].filter(([, d]) => d.outline !== undefined && /#|var\(/.test(d.outline)).map(([sel, d]) => [sel, colours(d.outline!)] as const);
  it('the global :focus-visible outline is drawn in --focus', () => {
    expect(colours(decl(':focus-visible', 'outline'))).toEqual([solid('var(--focus)')]);
    expect(outlines.length).toBeGreaterThan(0);
  });
  for (const key of Object.keys(BG)) {
    it(`focus outline on ${key}: ${label(() => [...new Set(outlines.flatMap(([, c]) => c))], () => bg(key))}`, () => {
      for (const [sel, c] of outlines) assertAtLeast(c, bg(key), 3, `${sel} outline`);
    });
  }
});

// ---- Player units (voice-mcp 7.4; R13.1, R13.2, R13.5, R13.7, R13.9). Node env, no DOM: minimal fakes only ----
const load = (id: string): World => JSON.parse(readFileSync(join(ROOT, 'story', `${id}.json`), 'utf8')) as World;
const lines = catalog();
const texts = new Map(lines.map((l) => [l.id, l.text]));
const refs = (segs: Segment[]): string[] => segs.map((s) => s.ref);

// ---- The mapping table of the design ("Player change"), one example per row ----
describe('segmentsFor: one example per row of the mapping table', () => {
  const maze = load('maze');
  const booth = load('booth');
  const node = Object.values(maze.nodes).find((n) => n.exits.length >= 2)!;
  const ids = node.exits.slice(0, 2).map((e) => e.id);
  const ctx = (lang: Lang) => ({ world: maze, node, lang, texts });
  const label = (id: string, lang: Lang) => `${exitLabelKey(maze.id, node.id, id)}/${lang}`;

  it('play_narration and play_hint: the world clip', () => {
    const ref = node.narration.en.audio;
    expect(refs(segmentsFor({ kind: 'play_narration', ref }, ctx('en')))).toEqual([ref]);
    const hint = node.hints[0];
    if (hint) expect(refs(segmentsFor({ kind: 'play_hint', ref: hint.audio.es }, ctx('es')))).toEqual([hint.audio.es]);
  });
  it('announce without sys: none', () => {
    expect(segmentsFor({ kind: 'announce', text: 'x' }, ctx('en'))).toEqual([]);
  });
  it('announce no_way and no_exits', () => {
    expect(refs(segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'no_way' } }, ctx('en')))).toEqual(['sys/no_way/en']);
    expect(refs(segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'no_exits' } }, ctx('es')))).toEqual(['sys/no_exits/es']);
  });
  it('announce options: header, then number word and label for each exit', () => {
    const got = refs(segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'options', exitIds: ids } }, ctx('en')));
    expect(got).toEqual(['sys/options/en', `${optionNumberKey(1)}/en`, label(ids[0]!, 'en'), `${optionNumberKey(2)}/en`, label(ids[1]!, 'en')]);
  });
  it('announce exit: the exit label', () => {
    expect(refs(segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'exit', exitId: ids[0]! } }, ctx('es')))).toEqual([label(ids[0]!, 'es')]);
  });
  it('announce intensity: one, two or three', () => {
    const got = ([1, 2, 3] as const).map((level) => refs(segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'intensity', level } }, ctx('en'))));
    expect(got).toEqual([['sys/intensity/one/en'], ['sys/intensity/two/en'], ['sys/intensity/three/en']]);
  });
  it('reask', () => {
    expect(refs(segmentsFor({ kind: 'reask' }, ctx('en')))).toEqual(['sys/reask/en']);
  });
  it('clarify: sys/clarify, then label, sys/or, label; go: gives an exit label, others sys/cmd, duplicates removed', () => {
    const got = refs(segmentsFor({ kind: 'clarify', candidates: [`go:${ids[0]}`, 'turn:-90', 'turn:90', 'advance', 'act', 'listen', 'turn:90', `go:${ids[0]}`] }, ctx('en')));
    expect(got).toEqual([
      'sys/clarify/en', label(ids[0]!, 'en'), 'sys/or/en', 'sys/cmd/turn_left/en', 'sys/or/en', 'sys/cmd/turn_right/en',
      'sys/or/en', 'sys/cmd/advance/en', 'sys/or/en', 'sys/cmd/act/en', 'sys/or/en', 'sys/cmd/listen/en',
    ]);
  });
  it('clarify with global: candidates gives sys/cmd/<name>', () => {
    const got = refs(segmentsFor({ kind: 'clarify', candidates: ['global:repeat', 'global:help', 'global:menu'] }, ctx('en')));
    expect(got).toEqual(['sys/clarify/en', 'sys/cmd/repeat/en', 'sys/or/en', 'sys/cmd/help/en', 'sys/or/en', 'sys/cmd/menu/en']);
  });
  it('touch-choices notice', () => {
    expect(refs(segmentsFor({ kind: 'touch_choices' }, ctx('es')))).toEqual(['sys/touch_choices/es']);
  });
  it('bulletin: world clips plus live:name, or the noName clip alone', () => {
    const b = booth.bulletin!;
    const c = { world: booth, node: booth.nodes[booth.startNodeId]!, lang: 'en' as Lang, texts };
    expect(refs(segmentsFor({ kind: 'bulletin' }, { ...c, liveName: 'Ana, from Lima.' }))).toEqual([b.intro.en.audio, 'live:name', b.outro.en.audio]);
    expect(refs(segmentsFor({ kind: 'bulletin' }, c))).toEqual([b.noName.en.audio]);
  });
});

// ---- Playback with the real mixer and fakes ----
interface FakeSynth { speak: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; getVoices: ReturnType<typeof vi.fn> }
interface FakeEl { textContent: string | null; hidden: boolean }

/** A mixer wired to a fake AudioContext. Clips in `available` play (and end on a microtask); all others are missing. */
function makeMixer(available: ReadonlySet<string>) {
  const log = { active: 0, maxActive: 0, started: [] as string[] };
  const param = { setTargetAtTime: () => {} };
  const ctx = {
    currentTime: 0,
    createBufferSource() {
      const src = {
        buffer: null as unknown, onended: null as null | (() => void), connect: () => {}, stop: () => {},
        start() {
          log.active += 1;
          log.maxActive = Math.max(log.maxActive, log.active);
          log.started.push(String(src.buffer));
          queueMicrotask(() => { log.active -= 1; src.onended?.(); });
        },
      };
      return src;
    },
  };
  const source: NarrationSource = { load: async (ref) => (available.has(ref) ? (ref as unknown as AudioBuffer) : null) };
  const mixer = new WebAudioSpatialMixer(source);
  Object.assign(mixer as unknown as Record<string, unknown>, {
    ctx, narrIn: {}, ambBus: { gain: param }, staticGain: { gain: param }, style: 'behind',
  });
  return { mixer, log };
}

/** Fake #caption: records every text written to it. */
class FakeCaption {
  history: (string | null)[] = [];
  private t: string | null = '';
  set textContent(v: string | null) { this.t = v; this.history.push(v); }
  get textContent(): string | null { return this.t; }
}

function makePage(mixer: WebAudioSpatialMixer, lang: Lang = 'en') {
  const caption = new FakeCaption();
  const retry: FakeEl = { textContent: '', hidden: true };
  const announced: string[] = [];
  const notice = createFailureNotice({ announce: (t) => announced.push(t), message: () => UI[lang].audioFailed, retry });
  const deps: SentenceDeps = {
    playNarration: (ref, l, text, onStart) => mixer.playNarration(ref, l, text, onStart),
    caption, isCurrent: () => true, onMissing: notice.onMissing, pause: async () => {},
  };
  return { caption, retry, announced, notice, deps };
}

describe('playSentence', () => {
  let synth: FakeSynth;
  beforeEach(() => {
    synth = {
      speak: vi.fn((u: { onend?: () => void }) => { queueMicrotask(() => u.onend?.()); }),
      cancel: vi.fn(),
      getVoices: vi.fn(() => [{ name: 'local-en', lang: 'en-US', localService: true }, { name: 'local-es', lang: 'es-MX', localService: true }]),
    };
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; onend?: () => void; onerror?: () => void; constructor(t: string) { this.text = t; } });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const optionsSentence = (): Segment[] => {
    const w = load('maze');
    const n = Object.values(w.nodes).find((x) => x.exits.length >= 2)!;
    return segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'options', exitIds: n.exits.slice(0, 2).map((e) => e.id) } }, { world: w, node: n, lang: 'en', texts });
  };

  it('plays the clips in sentence order, never two at once, and sets each caption when its clip starts (R13.1, R13.5)', async () => {
    const segs = optionsSentence();
    expect(segs).toHaveLength(5);
    const { mixer, log } = makeMixer(new Set(refs(segs)));
    const page = makePage(mixer);
    expect(await playSentence(segs, 'en', page.deps)).toBe(true);
    expect(log.started).toEqual(refs(segs));
    expect(log.maxActive).toBe(1);
    expect(page.caption.history).toEqual(segs.map((s) => s.text));
    expect(page.announced).toEqual([]);
    expect(page.retry.hidden).toBe(true);
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('a missing clip shows the caption, announces once, shows Retry and never calls speechSynthesis.speak (R13.7, R13.2)', async () => {
    const segs = optionsSentence();
    const { mixer, log } = makeMixer(new Set()); // Manifest empty or missing
    const page = makePage(mixer);
    expect(await playSentence(segs, 'en', page.deps)).toBe(true);
    expect(log.started).toEqual([]);
    expect(page.caption.history).toEqual(segs.map((s) => s.text));
    expect(page.announced).toEqual([UI.en.audioFailed]); // once, although five clips failed
    expect(page.retry.hidden).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
    expect(synth.getVoices).not.toHaveBeenCalled();
  });

  it('one clip failing in the middle: its text becomes the caption, the rest still play, one announcement', async () => {
    const segs = optionsSentence();
    const gone = segs[2]!.ref;
    const { mixer, log } = makeMixer(new Set(refs(segs).filter((r) => r !== gone)));
    const page = makePage(mixer);
    await playSentence(segs, 'en', page.deps);
    expect(log.started).toEqual(refs(segs).filter((r) => r !== gone));
    expect(page.caption.history).toEqual(segs.map((s) => s.text));
    expect(page.announced).toHaveLength(1);
    expect(page.retry.hidden).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
  });

  it('Retry resets the notice: the button hides and the next failure announces again', async () => {
    const segs = optionsSentence().slice(0, 2);
    const { mixer } = makeMixer(new Set());
    const page = makePage(mixer);
    await playSentence(segs, 'en', page.deps);
    expect(page.announced).toHaveLength(1);
    page.notice.reset();
    expect(page.retry.hidden).toBe(true);
    await playSentence(segs, 'en', page.deps);
    expect(page.announced).toHaveLength(2);
    expect(page.retry.hidden).toBe(false);
  });

  it('a newer sentence cuts the old one short and later clips are not played', async () => {
    const segs = optionsSentence();
    const { mixer, log } = makeMixer(new Set(refs(segs)));
    const page = makePage(mixer);
    let current = true;
    const done = await playSentence(segs, 'en', { ...page.deps, isCurrent: () => current, playNarration: async (r, l, t, s) => { const out = await page.deps.playNarration(r, l, t, s); current = false; return out; } });
    expect(done).toBe(false);
    expect(log.started).toHaveLength(1);
  });

  it('live:name is the only ref that reaches speechSynthesis, with or without clips around it (R13.2, R13.3)', async () => {
    const booth = load('booth');
    const node = booth.nodes[booth.startNodeId]!;
    const segs = segmentsFor({ kind: 'bulletin' }, { world: booth, node, lang: 'en', texts, liveName: 'Ana, from Lima.' });
    for (const available of [new Set(refs(segs)), new Set<string>()]) {
      synth.speak.mockClear();
      const { mixer } = makeMixer(available);
      const page = makePage(mixer);
      await playSentence(segs, 'en', page.deps);
      expect(synth.speak).toHaveBeenCalledTimes(1);
      expect((synth.speak.mock.calls[0]![0] as { text: string }).text).toBe('Ana, from Lima.');
    }
  });

  it('live:name with no local voice is not spoken and stays in the caption (R13.13)', async () => {
    synth.getVoices.mockReturnValue([{ name: 'remote', lang: 'en-US', localService: false }]);
    const { mixer } = makeMixer(new Set());
    const page = makePage(mixer);
    await playSentence([{ ref: 'live:name', text: 'Ana, from Lima.' }], 'en', page.deps);
    expect(synth.speak).not.toHaveBeenCalled();
    expect(page.caption.history).toEqual(['Ana, from Lima.']);
  });

  it('no Line_Catalog ref reaches speechSynthesis.speak, with a clip or without, in both languages', async () => {
    for (const available of ['all', 'none'] as const) {
      const { mixer } = makeMixer(available === 'all' ? new Set(lines.map((l) => l.id)) : new Set());
      const page = makePage(mixer);
      for (const l of lines) await playSentence([{ ref: l.id, text: l.text }], l.lang, page.deps);
    }
    expect(synth.speak).not.toHaveBeenCalled();
    expect(synth.getVoices).not.toHaveBeenCalled();
  });

  it('with no AudioContext at all (audio never started) a clip is missing and nothing is spoken', async () => {
    const mixer = new WebAudioSpatialMixer(null);
    const page = makePage(mixer);
    await playSentence([{ ref: 'sys/reask/en', text: texts.get('sys/reask/en')! }], 'en', page.deps);
    expect(page.retry.hidden).toBe(false);
    expect(synth.speak).not.toHaveBeenCalled();
  });
});

describe('createFailureNotice', () => {
  it('announces once per failure run and toggles the button', () => {
    const retry = { hidden: true };
    const out: string[] = [];
    const n = createFailureNotice({ announce: (t) => out.push(t), message: () => 'm', retry });
    n.onMissing(); n.onMissing(); n.onMissing();
    expect(out).toEqual(['m']);
    expect(retry.hidden).toBe(false);
    n.reset();
    expect(retry.hidden).toBe(true);
    n.onMissing();
    expect(out).toEqual(['m', 'm']);
  });
});

describe('intensity knob logic (haunted-radio-ui task 3.1)', () => {
  it('clampLevel gives the nearest level, NaN to 1', () => {
    expect(INTENSITY_CEILING).toBe(3);
    expect([NaN, -Infinity, -2, 0, 1.4, 1.5, 2, 2.6, 3, 7, Infinity].map(clampLevel)).toEqual([1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 3]);
  });

  it('intensityIntent is null with no state or no change, else one set_intensity', () => {
    expect(intensityIntent(2, null)).toBeNull();
    expect(intensityIntent(2.2, { intensity: 2 })).toBeNull();
    expect(intensityIntent(9, { intensity: 1 })).toEqual({ type: 'set_intensity', level: 3 });
  });

  it('knobText reads intensityText in the given locale', () => {
    expect(knobText(1, 'en')).toBe(UI.en.intensityText[0]);
    expect(knobText(3, 'es')).toBe(UI.es.intensityText[2]);
  });
});

describe('Loading_State reducer (haunted-radio-ui task 4.1)', () => {
  const run = (inputs: LoadingInput[], from: LoadingModel = initialLoading) => {
    let m = from;
    const kinds: string[][] = [];
    for (const i of inputs) {
      const r = loadingStep(m, i);
      m = r.model;
      kinds.push(r.effects.map((e) => e.kind));
    }
    return { m, kinds };
  };

  it('first start: one static on the trigger, the text only after 500 ms of silence, ended by onStart', () => {
    const { m, kinds } = run([
      { kind: 'trigger', reason: 'first_start' },
      { kind: 'sentence_start' },
      { kind: 'delay500', id: 2 },
      { kind: 'delay500', id: 2 },
      { kind: 'started', id: 2 },
    ]);
    expect(kinds).toEqual([['play_static'], ['watch_id', 'arm_timer'], ['loading_text'], [], []]);
    expect(m.active).toBeNull();
    expect(m.watch).toBeNull();
  });

  it('station: static and text on the trigger, no second text at 500 ms', () => {
    const { kinds } = run([{ kind: 'trigger', reason: 'station' }, { kind: 'sentence_start' }, { kind: 'delay500', id: 2 }]);
    expect(kinds).toEqual([['play_static', 'loading_text'], ['watch_id', 'arm_timer'], []]);
  });

  it('a silent sentence with no Loading_State opens one; a sentence that starts in time gets nothing', () => {
    const slow = run([{ kind: 'sentence_start' }, { kind: 'delay500', id: 1 }]);
    expect(slow.kinds).toEqual([['watch_id', 'arm_timer'], ['play_static', 'loading_text']]);
    expect(slow.m.active?.reason).toBe('sentence');
    const fast = run([{ kind: 'sentence_start' }, { kind: 'started', id: 1 }, { kind: 'delay500', id: 1 }]);
    expect(fast.kinds).toEqual([['watch_id', 'arm_timer'], [], []]);
  });

  it('a new trigger ends the prior Loading_State and drops its watch; stale ids emit nothing', () => {
    const { m, kinds } = run([
      { kind: 'trigger', reason: 'first_start' },
      { kind: 'sentence_start' },
      { kind: 'trigger', reason: 'retry' },
      { kind: 'delay500', id: 2 },
      { kind: 'missing', id: 2 },
    ]);
    expect(kinds).toEqual([['play_static'], ['watch_id', 'arm_timer'], ['play_static'], [], []]);
    expect(m.active).toEqual({ id: 3, reason: 'retry', textShown: false });
    expect(m.watch).toBeNull();
  });

  it('missing for the current watch ends the Loading_State and does not mutate the input model', () => {
    const before = run([{ kind: 'trigger', reason: 'retry' }, { kind: 'sentence_start' }]).m;
    const copy = structuredClone(before);
    const r = loadingStep(before, { kind: 'missing', id: 2 });
    expect(r.effects).toEqual([]);
    expect(r.model.active).toBeNull();
    expect(before).toEqual(copy);
  });
});

describe('markSentenceStarts (haunted-radio-ui task 4.2)', () => {
  it('flattens in order and marks only the first item of each non-empty group', () => {
    expect(markSentenceStarts([['a', 'b'], [], ['c'], ['d', 'e', 'f']])).toEqual([
      { item: 'a', first: true },
      { item: 'b', first: false },
      { item: 'c', first: true },
      { item: 'd', first: true },
      { item: 'e', first: false },
      { item: 'f', first: false },
    ]);
  });

  it('returns an empty list for no groups or only empty groups', () => {
    expect(markSentenceStarts([])).toEqual([]);
    expect(markSentenceStarts([[], []])).toEqual([]);
  });
});

describe('routeEvents (haunted-radio-ui task 5.1)', () => {
  const labels: Record<string, string> = { stairs: 'the stairs', door: '<b>door</b> & "hall"' };
  const ctx = (lang: Lang): RouteCtx => ({ lang, ui: UI[lang], nextStation: 'maze', exitLabel: (id) => labels[id] ?? id });

  it('follows the routing table in event order and skips unknown values', () => {
    const events: unknown[] = [
      { kind: 'set_scene', nodeId: 'n1' },
      { kind: 'play_narration', ref: 'r1' },
      { kind: 'bogus' },
      null,
      { kind: 'announce', text: '<script>x</script>' },
      { kind: 'reask' },
      { kind: 'offer_options', exitIds: ['stairs', 'door'] },
      { kind: 'play_cue', cue: 'bump' },
      { kind: 'lock_open', lockId: 'l' },
      { kind: 'show_menu' },
      { kind: 'ending', endingId: 'e', escaped: true },
    ];
    const out = routeEvents(events, ctx('en'));
    expect(out.map((e) => e.kind)).toEqual([
      'sync_scene', 'speak', 'live', 'speak', 'live', 'speak', 'options', 'live', 'cue', 'flourish', 'live', 'show_menu', 'end',
    ]);
    expect(out[1]).toEqual({ kind: 'speak', event: events[1] });
    expect(out[2]).toEqual({ kind: 'live', text: '<script>x</script>' });
    expect(out[4]).toEqual({ kind: 'live', text: UI.en.reask });
    expect(out[6]).toEqual({ kind: 'options', items: [
      { n: 1, exitId: 'stairs', label: '1. the stairs' },
      { n: 2, exitId: 'door', label: '2. <b>door</b> & "hall"' },
    ] });
    expect(out[7]).toEqual({ kind: 'live', text: `${UI.en.optionsLive} 1. the stairs, 2. <b>door</b> & "hall"` });
    expect(out[10]).toEqual({ kind: 'live', text: UI.en.menu });
    expect(out[12]).toEqual({ kind: 'end', endingId: 'e', escaped: true, next: 'maze' });
  });

  it('clarify lists every candidate label in the current locale', () => {
    const out = routeEvents([{ kind: 'clarify', candidates: ['go:door', 'global:ayuda', 'advance'] }], ctx('es'));
    expect(out[0]).toEqual({ kind: 'live', text: `${UI.es.clarify} <b>door</b> & "hall" o ayuda o advance` });
    expect(out[1]?.kind).toBe('speak');
  });
});

describe('routing gates (haunted-radio-ui task 5.2)', () => {
  it('liveText re-announces an identical text by toggling a trailing U+00A0', () => {
    expect(liveText('a', 'b')).toBe('b');
    expect(liveText('a', 'a')).toBe('a\u00A0');
    expect(liveText('a\u00A0', 'a')).toBe('a');
    expect(liveText('a\u00A0', 'a\u00A0')).toBe('a');
    expect(liveText('', '')).toBe('\u00A0');
  });

  it('shouldTick is true only with every gate open, and listening blocks it', () => {
    const open: TickGate = { radioShown: true, clipPlaying: false, noticeOpen: false, creditsOpen: false, listening: false, hasState: true, ended: false };
    expect(shouldTick(open)).toBe(true);
    for (const k of Object.keys(open) as (keyof TickGate)[]) expect(shouldTick({ ...open, [k]: !open[k] })).toBe(false);
  });

  it('focusSurfaceAfter skips tick and player-held focus', () => {
    expect(focusSurfaceAfter('tick', 'surface', false)).toBe(false);
    expect(focusSurfaceAfter('go', 'surface', true)).toBe(true);
    expect(focusSurfaceAfter('go', 'options', true)).toBe(false);
    expect(focusSurfaceAfter('answer', 'say', true)).toBe(false);
    expect(focusSurfaceAfter('repeat', 'end', true)).toBe(false);
    expect(focusSurfaceAfter('menu', 'credits', true)).toBe(false);
    expect(focusSurfaceAfter('go', 'options', false)).toBe(true);
    expect(focusSurfaceAfter('advance', 'other', true)).toBe(true);
  });

  it('optionKeyIntent maps keys 1 to 9 only', () => {
    const shown = Array.from({ length: 12 }, (_, i) => `x${i + 1}`);
    expect(optionKeyIntent(shown, 1)).toEqual({ type: 'go', exitId: 'x1' });
    expect(optionKeyIntent(shown, 9)).toEqual({ type: 'go', exitId: 'x9' });
    expect(optionKeyIntent(shown, 10)).toBeNull();
    expect(optionKeyIntent(shown, 0)).toBeNull();
    expect(optionKeyIntent(['a', 'b'], 3)).toBeNull();
    expect(optionKeyIntent([], 1)).toBeNull();
  });

  it('sayText trims, gives null when blank and caps at 120', () => {
    expect(sayText('')).toBeNull();
    expect(sayText(' \t\n\u00A0')).toBeNull();
    expect(sayText('  open the door  ')).toBe('open the door');
    expect(sayText(` ${'a'.repeat(130)} `)).toBe('a'.repeat(120));
  });
});

describe('Visualizer core (haunted-radio-ui task 7.1)', () => {
  const blip = (id: string, azimuthDeg: number, distance: number, gain: number): RadarBlip =>
    ({ id, soundRef: 's', azimuthDeg, elevationDeg: 30, distance, gain, moving: false });

  it('blipMarks places ahead at top, right at +x, behind at bottom, and clamps radius and gain', () => {
    expect(MAX_DISTANCE_M).toBe(12);
    const [ahead, right, behind, far] = blipMarks([blip('a', 0, 6, 0), blip('r', 90, 12, 1), blip('b', 180, 3, 0.5), blip('f', -90, 50, 7)]);
    expect(ahead!.x).toBeCloseTo(0); expect(ahead!.y).toBeCloseTo(-0.5); expect(ahead!.alpha).toBeCloseTo(0.25);
    expect(right!.x).toBeCloseTo(1); expect(right!.y).toBeCloseTo(0); expect(right!.alpha).toBeCloseTo(0.85);
    expect(behind!.x).toBeCloseTo(0); expect(behind!.y).toBeCloseTo(0.25); expect(behind!.alpha).toBeCloseTo(0.55);
    expect(far!.x).toBeCloseTo(-1); expect(far!.alpha).toBeCloseTo(0.85);
    expect(blipMarks([])).toEqual([]);
  });

  it('fadeMarks steps alpha by at most dtMs / FADE_MS, fades absent marks out and drops them at 0', () => {
    expect(FADE_MS).toBe(400);
    const target: Mark[] = [{ id: 'a', x: 0.1, y: 0.2, alpha: 0.85 }];
    const f1 = fadeMarks([], target, 100, false);
    expect(f1).toEqual([{ id: 'a', x: 0.1, y: 0.2, alpha: 0.25 }]);
    const f2 = fadeMarks(f1, target, 1000, false);
    expect(f2[0]!.alpha).toBeCloseTo(0.85);
    const gone1 = fadeMarks(f2, [], 200, false);
    expect(gone1).toHaveLength(1); expect(gone1[0]!.alpha).toBeCloseTo(0.35); expect(gone1[0]!.x).toBe(0.1);
    expect(fadeMarks(gone1, [], 200, false)).toEqual([]);
    expect(fadeMarks(f1, target, -5, false)).toEqual(f1);
  });

  it('fadeMarks with reduced motion returns the target as is', () => {
    const prev: Mark[] = [{ id: 'old', x: 0, y: 0, alpha: 0.5 }];
    const target: Mark[] = [{ id: 'a', x: 0.3, y: -0.4, alpha: 0.85 }];
    expect(fadeMarks(prev, target, 16, true)).toEqual(target);
  });
});

describe('paintRadar (haunted-radio-ui task 7.2)', () => {
  type Draw = { op: 'stroke' | 'fill'; x: number; y: number; r: number; alpha: number; colour: string };
  const fakeContext = () => {
    const draws: Draw[] = [];
    let clears = 0;
    let path: { x: number; y: number; r: number } | null = null;
    const g: RadarContext = {
      fillStyle: '', strokeStyle: '', lineWidth: 0, globalAlpha: 1,
      clearRect: () => { clears++; },
      beginPath: () => { path = null; },
      arc: (x, y, r) => { path = { x, y, r }; },
      fill: () => { draws.push({ op: 'fill', ...path!, alpha: g.globalAlpha, colour: String(g.fillStyle) }); },
      stroke: () => { draws.push({ op: 'stroke', ...path!, alpha: g.globalAlpha, colour: String(g.strokeStyle) }); },
    };
    return { g, draws, clears: () => clears };
  };
  // A real 2D context satisfies the minimal interface (compile-time check only).
  const asRadar = (c: CanvasRenderingContext2D): RadarContext => c;
  void asRadar;

  it('an empty list clears and draws only the ring, in the fixed ring colour', () => {
    const f = fakeContext();
    paintRadar(f.g, 200, 100, []);
    expect(f.clears()).toBe(1);
    expect(f.draws).toHaveLength(1);
    const ring = f.draws[0]!;
    expect(ring.op).toBe('stroke'); expect(ring.colour).toBe(RING_COLOUR);
    expect(ring.x).toBe(100); expect(ring.y).toBe(50); expect(ring.r).toBeGreaterThan(0); expect(ring.r).toBeLessThan(50);
    expect(ring.alpha).toBeLessThan(1);
  });

  it('draws one glow and one dot per mark at its position and alpha, glow dimmer than the dot', () => {
    const f = fakeContext();
    paintRadar(f.g, 100, 100, [{ id: 'a', x: 1, y: 0, alpha: 0.85 }, { id: 'b', x: 0, y: -0.5, alpha: 0.3 }]);
    const fills = f.draws.filter((d) => d.op === 'fill');
    expect(fills).toHaveLength(4);
    const ringR = f.draws[0]!.r;
    const [glowA, dotA, glowB, dotB] = fills;
    expect(dotA!.x).toBeCloseTo(50 + ringR); expect(dotA!.y).toBeCloseTo(50); expect(dotA!.alpha).toBeCloseTo(0.85);
    expect(dotB!.x).toBeCloseTo(50); expect(dotB!.y).toBeCloseTo(50 - ringR / 2); expect(dotB!.alpha).toBeCloseTo(0.3);
    expect(glowA!.alpha).toBeLessThan(dotA!.alpha); expect(glowA!.r).toBeGreaterThan(dotA!.r);
    expect(glowB!.alpha).toBeLessThan(dotB!.alpha);
    for (const d of fills) expect(d.colour).toBe(MARK_COLOUR);
    expect(f.g.globalAlpha).toBe(1);
  });

  it('is deterministic: the same marks give the same calls', () => {
    const marks: Mark[] = [{ id: 'a', x: 0.2, y: 0.4, alpha: 0.5 }];
    const f1 = fakeContext(); const f2 = fakeContext();
    paintRadar(f1.g, 120, 80, marks); paintRadar(f2.g, 120, 80, marks);
    expect(f2.draws).toEqual(f1.draws);
  });

  it('skips zero-alpha and non-finite marks, and draws nothing but a clear on a zero-size canvas', () => {
    const f = fakeContext();
    paintRadar(f.g, 100, 100, [{ id: 'z', x: 0, y: 0, alpha: 0 }, { id: 'n', x: Number.NaN, y: 0, alpha: 0.5 }]);
    expect(f.draws).toHaveLength(1);
    const e = fakeContext();
    paintRadar(e.g, 0, 100, [{ id: 'a', x: 0, y: 0, alpha: 0.5 }]);
    expect(e.clears()).toBe(1); expect(e.draws).toEqual([]);
  });
});
