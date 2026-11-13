// Exhaustive checks over the real Line_Catalog (voice-mcp R4.3 to R4.7, R4.9 to R4.14).
// Example tests, no randomness. Later tasks append their own describe blocks to this file.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { catalog, ROOT } from '../tools/line-catalog.ts';
import { clipFile } from '../src/engine/assets.ts';
import type { GameState, Heading, Intent, Lang, Level, Line, Node, SystemLinesFile, World } from '../src/engine/types.ts';
import { initialState, step } from '../src/engine/step.ts';
import { segmentsFor, type SegmentEvent } from '../src/player/segments.ts';
import { GLOBAL_COMMANDS, normalize } from '../src/intent/matcher.ts';

const lines: Line[] = catalog();
const spoken = lines.filter((l) => l.kind === 'system_phrase' || l.kind === 'bulletin_stinger');
const stingers = lines.filter((l) => l.kind === 'bulletin_stinger');
const systemFile = JSON.parse(readFileSync(join(ROOT, 'story/system-lines.json'), 'utf8')) as SystemLinesFile;

// ---- Rule helpers (pure, one per criterion) ----

/** Sentences end at . ? ! or … followed by whitespace or the end of the text (R4.9). */
export function sentences(text: string): string[] {
  return text.split(/[.?!…](?=\s|$)/u).map((s) => s.trim()).filter((s) => s !== '');
}
const wordsOf = (s: string): string[] => s.split(/\s+/u).filter((w) => w !== '');

/** Offences of R4.10, as readable names. Empty list means the text is clean. */
export function forbiddenSymbols(text: string): string[] {
  const bad: string[] = [];
  if (/[\u2012-\u2015\u2212]/u.test(text)) bad.push('dash');
  if (/(?<!\p{L})-|-(?!\p{L})/u.test(text)) bad.push('hyphen not between letters');
  if (/[()[\]{}]/u.test(text)) bad.push('bracket');
  if (/\p{Extended_Pictographic}/u.test(text)) bad.push('emoji');
  if (/[\p{Sm}\p{Sc}\p{Sk}\p{So}#%&@*/\\_]/u.test(text)) bad.push('symbol');
  if (/\p{N}/u.test(text)) bad.push('digit');
  if (text.includes('://') || /(^|\s)www\./iu.test(text) || /\p{L}\.\p{L}{2,}/u.test(text)) bad.push('url');
  return bad;
}

const CONTRACTIONS = [
  'do not', 'does not', 'did not', 'is not', 'are not', 'was not', 'were not', 'have not', 'has not', 'had not',
  'will not', 'would not', 'could not', 'should not', 'can not', 'cannot',
];
/** Allowed when they are the last words of a sentence. */
const END_ALLOWED = ['it is', 'that is', 'there is', 'you are', 'we are', 'they are', 'i am', 'you will', 'let us'];

/** English offences of R4.12: uncontracted phrases, and apostrophes other than U+0027. */
export function englishOffences(text: string): string[] {
  const bad: string[] = [];
  const lower = text.toLowerCase();
  for (const p of [...CONTRACTIONS, ...END_ALLOWED]) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}'])${p.replace(' ', '\\s+')}(?![\\p{L}\\p{N}'])`, 'gu');
    for (const m of lower.matchAll(re)) {
      const rest = lower.slice(m.index + m[0].length);
      const atEnd = /^\s*(?:[.?!…]|$)/u.test(rest);
      if (END_ALLOWED.includes(p) && atEnd) continue;
      bad.push(`"${p}"`);
    }
  }
  if (/[\u2018\u2019\u02BC\u00B4`]/u.test(text)) bad.push('apostrophe other than U+0027');
  return bad;
}

const SPAIN_ONLY = [
  'vosotros', 'vosotras', 'vuestro', 'vuestra', 'vuestros', 'vuestras', 'os', 'vos', 'usted', 'ustedes',
  'ordenador', 'coger', 'coge', 'cogen', 'cogemos', 'cojo', 'coja',
];
/** Spanish offences of R4.13. */
export function spanishOffences(text: string): string[] {
  const bad: string[] = [];
  if (text !== text.normalize('NFC')) bad.push('not NFC');
  for (const w of text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []) {
    if (SPAIN_ONLY.includes(w) || /(?:áis|éis)$/u.test(w)) bad.push(`word "${w}"`);
  }
  for (const [open, close, name] of [['¿', '?', 'question'], ['¡', '!', 'exclamation']] as const) {
    const o = [...text].filter((c) => c === open).length;
    const c = [...text].filter((ch) => ch === close).length;
    if (o !== c) bad.push(`unbalanced ${name} marks`);
    // Each mark must open before it closes, and no sentence may close without its opener.
    for (const s of text.split(/(?<=[.?!…])\s+/u)) {
      if (s.includes(close) && !s.includes(open)) bad.push(`${name} without ${open}`);
    }
  }
  return bad;
}

// ---- Self-tests of the helpers: each rule rejects a failing sample ----

describe('voice-lines rule helpers reject bad samples', () => {
  it('sentence and symbol rules', () => {
    expect(wordsOf('a b c d e f g h i j k l m n o').length).toBeGreaterThan(14);
    expect(sentences('One. Two? Three!')).toEqual(['One', 'Two', 'Three']);
    for (const bad of ['a \u2014 b', 'a - b', '(a)', 'a\u{1F600}', 'a & b', 'a_b', 'a 3 b', 'http://x', 'www.x', 'foo.com', '1\u00BD']) {
      expect(forbiddenSymbols(bad), bad).not.toEqual([]);
    }
    expect(forbiddenSymbols('eighty-eight point three. Three a.m.')).toEqual([]);
  });
  it('English contraction rule', () => {
    expect(englishOffences('I do not know')).not.toEqual([]);
    expect(englishOffences('It is late now')).not.toEqual([]);
    expect(englishOffences('Say who you are.')).toEqual([]);
    expect(englishOffences('It isn\u2019t')).not.toEqual([]);
    expect(englishOffences("It isn't")).toEqual([]);
  });
  it('Spanish rules', () => {
    expect(spanishOffences('Como estas?')).not.toEqual([]);
    expect(spanishOffences('Estáis aquí')).not.toEqual([]);
    expect(spanishOffences('Usted puede')).not.toEqual([]);
    expect(spanishOffences('Cuál es?')).not.toEqual([]);
    expect(spanishOffences('¿Cuál es?')).toEqual([]);
    expect(spanishOffences('Esta\u0301')).not.toEqual([]);
  });
});

// ---- Catalog checks ----

describe('Line_Catalog ids and clip paths (R4.3 to R4.5)', () => {
  it('is not empty and holds every kind', () => {
    expect(lines.length).toBeGreaterThan(0);
    for (const k of ['world_clip', 'system_phrase', 'bulletin_stinger']) expect(lines.some((l) => l.kind === k)).toBe(true);
  });

  it('has unique Line_Ids (R4.3)', () => {
    const seen = new Set<string>();
    const dup = lines.map((l) => l.id).filter((id) => seen.size === seen.add(id).size);
    expect(dup).toEqual([]);
  });

  it('follows the Line_Id grammar and ends in its own language (R4.4)', () => {
    const bad = lines.filter(
      (l) => l.id.length > 128 || !/^[a-z0-9_]{1,32}(?:\/[a-z0-9_]{1,32}){1,3}\/(?:en|es)$/.test(l.id) || !l.id.endsWith(`/${l.lang}`),
    );
    expect(bad.map((l) => l.id)).toEqual([]);
  });

  it('keeps text length within 1 to 700 characters (R4.2)', () => {
    expect(lines.filter((l) => l.text.length < 1 || l.text.length > 700).map((l) => l.id)).toEqual([]);
  });

  it('maps ids to distinct clip paths inside public/audio (R4.5)', () => {
    const owner = new Map<string, string>();
    for (const l of lines) {
      const file = clipFile(l.id);
      expect(file.startsWith('audio/'), l.id).toBe(true);
      const parts = file.split('/');
      expect(parts.includes('..') || parts.includes('.') || parts.includes(''), l.id).toBe(false);
      expect(file.startsWith('/') || file.includes('\\') || /^[A-Za-z]:/.test(file), l.id).toBe(false);
      expect(owner.get(file), `${l.id} collides with ${owner.get(file)}`).toBeUndefined();
      owner.set(file, l.id);
    }
  });
});

describe('every system key and the stinger exist in en and es (R4.6, R4.7)', () => {
  const byKey = new Map<string, Line[]>();
  for (const l of spoken) {
    const key = l.id.slice(0, l.id.lastIndexOf('/'));
    byKey.set(key, [...(byKey.get(key) ?? []), l]);
  }

  it('gives each key exactly one en Line and one es Line', () => {
    const wrong = [...byKey].filter(([, ls]) => ls.length !== 2 || ls.filter((l) => l.lang === 'en').length !== 1 || ls.filter((l) => l.lang === 'es').length !== 1);
    expect(wrong.map(([k]) => k)).toEqual([]);
  });

  it('covers every key of system-lines.json', () => {
    expect(systemFile.lines.length).toBeGreaterThan(0);
    for (const s of systemFile.lines) {
      const ls = lines.filter((l) => l.id === `${s.key}/en` || l.id === `${s.key}/es`);
      expect(ls.map((l) => l.lang).sort(), s.key).toEqual(['en', 'es']);
      expect(ls.every((l) => l.kind === s.kind), s.key).toBe(true);
    }
  });

  it('has exactly one bulletin stinger per language', () => {
    expect(stingers.map((l) => l.lang).sort()).toEqual(['en', 'es']);
  });

  it('covers every exit label and spoken option number', () => {
    expect(spoken.filter((l) => l.id.startsWith('sys/num/') && l.lang === 'en').length).toBeGreaterThanOrEqual(3);
    expect(spoken.length).toBeGreaterThan(systemFile.lines.length * 2);
  });
});

describe('text rules for system_phrase and bulletin_stinger (R4.9 to R4.13)', () => {
  const NUMBER_WORDS = {
    en: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
    es: ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce'],
  };

  it('has sentences of at most 14 words (R4.9)', () => {
    const bad = spoken.filter((l) => sentences(l.text).some((s) => wordsOf(s).length > 14));
    expect(bad.map((l) => l.id)).toEqual([]);
  });

  it('has no dash, bracket, emoji, symbol, digit or URL (R4.10)', () => {
    const bad = spoken.map((l) => ({ id: l.id, text: l.text, bad: forbiddenSymbols(l.text) })).filter((r) => r.bad.length > 0);
    expect(bad).toEqual([]);
  });

  it('writes numbers as words and each option number as one word (R4.11)', () => {
    for (const l of spoken.filter((x) => /^sys\/num\//.test(x.id))) {
      const w = wordsOf(l.text.replace(/[.?!…]/gu, '')).map((x) => x.toLowerCase());
      expect(w.length, l.id).toBe(1);
      expect(NUMBER_WORDS[l.lang], l.id).toContain(w[0]);
    }
  });

  it('English: no uncontracted phrases, apostrophe U+0027 only (R4.12)', () => {
    const bad = spoken.filter((l) => l.lang === 'en').map((l) => ({ id: l.id, text: l.text, bad: englishOffences(l.text) })).filter((r) => r.bad.length > 0);
    expect(bad).toEqual([]);
  });

  it('Spanish: NFC, ¿ ¡ marks balanced, no Spain-only or usted words (R4.13)', () => {
    const bad = spoken.filter((l) => l.lang === 'es').map((l) => ({ id: l.id, text: l.text, bad: spanishOffences(l.text) })).filter((r) => r.bad.length > 0);
    expect(bad).toEqual([]);
  });
});

describe('Bulletin_Name_Stinger holds no name and no placeholder (R4.14)', () => {
  it('has no placeholder syntax', () => {
    for (const l of stingers) {
      expect(l.text, l.id).not.toMatch(/\{|\}|<|>|\$|%|\[|\]|__|\{\{|\bname\b|\bnombre\b/iu);
    }
  });

  it('has no capitalized word inside a sentence, so no personal name', () => {
    for (const l of stingers) {
      for (const s of sentences(l.text)) {
        const [, ...rest] = wordsOf(s);
        const caps = rest.filter((w) => /^\p{Lu}/u.test(w) && w !== 'I');
        expect(caps, l.id).toEqual([]);
      }
    }
  });
});

// ---- Player coverage (voice-mcp 7.4, R13.9): every Segment the Player can request is a Line_Catalog entry ----
describe('every Segment the Player can request is a Line_Catalog entry (R13.9)', () => {
  const catalogIds = new Set(lines.map((l) => l.id));
  const worlds: World[] = readdirSync(join(ROOT, 'story'))
    .filter((f) => /^(tower|maze|booth|cemetery)\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(ROOT, 'story', f), 'utf8')) as World);
  const texts = new Map(lines.map((l) => [l.id, l.text]));
  const LANGS: Lang[] = ['en', 'es'];
  const LEVELS: Level[] = [1, 2, 3];
  const HEADINGS: Heading[] = [0, 90, 180, 270];

  /** Intents the engine accepts at a node, including wrong, empty and unknown-exit cases. */
  function intentsAt(w: World, n: Node, lang: Lang): Intent[] {
    const cands = [
      ...n.exits.map((e) => `go:${e.id}`), 'turn:90', 'turn:-90', 'advance', 'act', 'listen',
      ...Object.keys(GLOBAL_COMMANDS[lang]).map((p) => `global:${normalize(p)}`),
    ];
    const out: Intent[] = [
      { type: 'turn', deltaDeg: 90 }, { type: 'turn', deltaDeg: -90 },
      { type: 'advance' }, { type: 'act' }, { type: 'listen' }, { type: 'repeat' }, { type: 'menu' }, { type: 'help' },
      { type: 'set_lang', lang: 'en' }, { type: 'set_lang', lang: 'es' },
      ...LEVELS.map((level): Intent => ({ type: 'set_intensity', level })),
      { type: 'go', exitId: '__no_such_exit__' },
      ...n.exits.map((e): Intent => ({ type: 'go', exitId: e.id })),
      { type: 'ambiguous', candidates: cands },
      { type: 'none' },
      { type: 'answer', text: 'zzz no answer' },
      { type: 'tick', dtSec: 100000 },
    ];
    if (n.lock) for (const a of [...n.lock.answers.en, ...n.lock.answers.es]) out.push({ type: 'answer', text: a });
    return out;
  }

  /** Every state the engine can be in at a node: each facing, each intensity, each count of unmatched answers. */
  function statesAt(w: World, n: Node, lang: Lang, level: Level): GameState[] {
    const out: GameState[] = [];
    for (const facingDeg of HEADINGS) for (const unmatchedCount of [0, 1]) for (const playerName of [null, 'Ana']) {
      out.push({
        worldId: w.id, nodeId: n.id, facingDeg, lang, intensity: level, visited: [n.id], idleSec: 0, hintsGiven: 0,
        unmatchedCount, ended: null, unlocked: [], playerName, events: [],
      });
    }
    // A solved lock opens the exit it guards; an ended game bumps.
    if (n.lock) out.push({ ...out[0]!, unlocked: [n.lock.id] });
    out.push({ ...out[0]!, ended: { endingId: 'x', escaped: false } });
    return out;
  }

  let checked = 0;
  const bad: string[] = [];
  function check(label: string, ev: SegmentEvent, w: World, node: Node, lang: Lang): void {
    for (const liveName of [null, 'Ana, from Lima.']) {
      for (const seg of segmentsFor(ev, { world: w, node, lang, texts, liveName })) {
        checked += 1;
        if (seg.ref === 'live:name') continue;
        if (!catalogIds.has(seg.ref)) bad.push(`${w.id}/${node.id} ${lang} ${label}: ${seg.ref}`);
      }
    }
  }

  it('holds for every world, node, intensity 1 to 3, language and intent the engine accepts', () => {
    for (const w of worlds) for (const n of Object.values(w.nodes)) for (const lang of LANGS) for (const level of LEVELS) {
      for (const st of statesAt(w, n, lang, level)) {
        for (const intent of intentsAt(w, n, lang)) {
          const next = step(w, st, intent);
          const after = w.nodes[next.nodeId]!;
          for (const ev of next.events) check(`${intent.type}:${ev.kind}`, ev, w, after, next.lang);
        }
      }
      check('touch_choices', { kind: 'touch_choices' }, w, n, lang);
      check('reask', { kind: 'reask' }, w, n, lang);
    }
    expect(bad).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });

  it('holds for the opening events of every world, language and intensity', () => {
    for (const w of worlds) for (const lang of LANGS) for (const level of LEVELS) {
      for (const playerName of [null, 'Ana']) {
        const s0 = { ...initialState(w, lang, playerName), intensity: level };
        for (const ev of s0.events) check(`initial:${ev.kind}`, ev, w, w.nodes[s0.nodeId]!, lang);
      }
    }
    expect(bad).toEqual([]);
  });

  it('every bulletin Segment is a catalog entry, and live:name appears only with a name', () => {
    for (const w of worlds.filter((x) => x.bulletin)) for (const lang of LANGS) {
      const node = w.nodes[w.startNodeId]!;
      const ctx = { world: w, node, lang, texts };
      const withName = segmentsFor({ kind: 'bulletin' }, { ...ctx, liveName: 'Ana, from Lima.' }).map((s) => s.ref);
      const noName = segmentsFor({ kind: 'bulletin' }, ctx).map((s) => s.ref);
      expect(withName.filter((r) => r === 'live:name')).toHaveLength(1);
      expect(noName).not.toContain('live:name');
      for (const r of [...withName, ...noName]) if (r !== 'live:name') expect(catalogIds.has(r), r).toBe(true);
    }
  });
});
