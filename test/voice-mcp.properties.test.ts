import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { parseEnv, printEnv } from '../tools/voice-mcp/env.ts';
import { catalog, checkId } from '../tools/line-catalog.ts';

// voice-mcp has exactly two property-based tests (R14.1): Property 1 here, Property 2 added by task 2.3.

// ---- Property 1 generators ----

/** Keys valid under R3.7: [A-Za-z_][A-Za-z0-9_]{0,63}. */
const arbKey = fc
  .tuple(
    fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_'.split('')),
    fc.array(fc.constantFrom(...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'.split('')), {
      maxLength: 63,
    }),
  )
  .map(([head, tail]) => head + tail.join(''));

/** Any Unicode code point except lone surrogates, LF and CR. */
const arbCodePoint = fc
  .integer({ min: 0, max: 0x10ffff })
  .filter((cp) => !(cp >= 0xd800 && cp <= 0xdfff) && cp !== 0x0a && cp !== 0x0d)
  .map((cp) => String.fromCodePoint(cp));

/** Characters the parser treats specially, so they show up often. */
const arbSpecial = fc.constantFrom(' ', '\t', '#', '=', '"', "'");

const arbValue = fc
  .array(fc.oneof({ weight: 3, arbitrary: arbSpecial }, { weight: 2, arbitrary: arbCodePoint }), { maxLength: 1000 })
  .map((chars) => chars.join(''));

const arbEnvMap = fc
  .uniqueArray(fc.tuple(arbKey, arbValue), { maxLength: 32, selector: ([key]) => key })
  .map((pairs) => new Map<string, string>(pairs));

describe('voice-mcp properties', () => {
  it('Feature: voice-mcp, Property 1: Env round trip', () => {
    // Validates: Requirements 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 14.1
    fc.assert(
      fc.property(arbEnvMap, (m) => {
        const back = parseEnv(printEnv(m));
        expect([...back.entries()]).toEqual([...m.entries()]);
      }),
      { numRuns: 200 },
    );
  });

  // ---- Property 2: Id validation ----

  const lines = catalog();
  const realIds = lines.map((l) => l.id);
  const idSet = new Set(realIds);
  const oracle = (x: string): boolean => idSet.has(x);

  const arbReal = fc.constantFrom(...realIds);
  const arbChar = fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz0123456789_/.%\\ -'.split(''));

  /** Insert, delete or replace a character; drop or add a segment. */
  const arbMutated = fc.tuple(arbReal, fc.nat(), arbChar, fc.constantFrom(0, 1, 2, 3, 4)).map(([id, n, c, kind]) => {
    const i = n % (id.length + 1);
    const segs = id.split('/');
    switch (kind) {
      case 0: return id.slice(0, i) + c + id.slice(i);
      case 1: return id.slice(0, i) + id.slice(i + 1);
      case 2: return id.slice(0, i) + c + id.slice(i + 1);
      case 3: segs.splice(n % segs.length, 1); return segs.join('/');
      default: segs.splice(n % segs.length, 0, 'x' + (n % 10)); return segs.join('/');
    }
  });

  const latin = /[a-z]/;
  const cyr: Record<string, string> = { a: '\u0430', c: '\u0441', e: '\u0435', o: '\u043e', p: '\u0440', x: '\u0445', y: '\u0443' };
  const fullWidth = (ch: string): string => String.fromCharCode(ch.charCodeAt(0) + 0xfee0);
  /** Replace the char at `i` with a look-alike when one exists, else prepend a full-width one. */
  const swapAt = (id: string, i: number, to: (ch: string) => string | undefined): string => {
    const idx = [...id].map((ch, k) => (to(ch) !== undefined ? k : -1)).filter((k) => k >= 0);
    if (idx.length === 0) return id + '\uff41';
    const k = idx[i % idx.length]!;
    return id.slice(0, k) + to(id[k]!) + id.slice(k + 1);
  };

  const categories: Array<[string, (id: string, n: number) => string]> = [
    ['dot-dot segment', (id, n) => { const s = id.split('/'); s[n % s.length] = '..'; return s.join('/'); }],
    ['leading slash', (id) => '/' + id],
    ['backslash', (id, n) => { const i = id.indexOf('/', n % id.length); return i < 0 ? id.replace('/', '\\') : id.slice(0, i) + '\\' + id.slice(i + 1); }],
    ['percent-encoded dot-dot', (id) => '%2e%2e/' + id.split('/').slice(1).join('/')],
    ['NUL', (id, n) => { const i = n % (id.length + 1); return id.slice(0, i) + '\0' + id.slice(i); }],
    ['leading whitespace', (id, n) => ['  ', '\t', '\n', '\u00a0'][n % 4]! + id],
    ['trailing whitespace', (id, n) => id + [' ', '\t', '\r', '\u00a0'][n % 4]!],
    ['trailing LF', (id) => id + '\n'],
    ['uppercase', (id, n) => swapAt(id, n, (ch) => (latin.test(ch) ? ch.toUpperCase() : undefined))],
    ['full-width letter', (id, n) => swapAt(id, n, (ch) => (latin.test(ch) ? fullWidth(ch) : undefined))],
    ['Cyrillic look-alike', (id, n) => swapAt(id, n, (ch) => cyr[ch])],
    ['full-width underscore', (id, n) => swapAt(id, n, (ch) => (ch === '_' ? '\uff3f' : undefined))],
    ['full-width or division slash', (id, n) => swapAt(id, n, (ch) => (ch === '/' ? (n % 2 ? '\uff0f' : '\u2215') : undefined))],
  ];

  const arbCategory = fc
    .tuple(arbReal, fc.nat(), fc.constantFrom(...categories))
    .map(([id, n, [, make]]) => make(id, n));

  const arbAny = fc.oneof(
    { weight: 2, arbitrary: arbReal },
    { weight: 3, arbitrary: arbMutated },
    { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 200 }) },
    { weight: 4, arbitrary: arbCategory },
  );

  const check = (x: string): void => {
    const r = checkId(x, lines);
    expect(r.ok).toBe(oracle(x));
    if (r.ok) expect(r.line.id).toBe(x);
    else expect(['invalid_id', 'unknown_id']).toContain(r.code);
  };

  it('Feature: voice-mcp, Property 2: Id validation', () => {
    // Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.7, 14.1
    fc.assert(fc.property(arbAny, check), { numRuns: 300 });
  });

  it('Property 2 fixed examples: every real id passes, one example per R6.5 category fails', () => {
    // Validates: Requirements 6.1, 6.5, 6.7
    expect(realIds.length).toBeGreaterThan(0);
    for (const id of realIds) expect(checkId(id, lines).ok).toBe(true);
    const id = realIds.find((x) => x.split('/').length >= 3 && /[a-z]/.test(x) && x.includes('_')) ?? realIds[0]!;
    for (const [name, make] of categories) {
      const bad = make(id, 0);
      if (oracle(bad)) continue;
      const r = checkId(bad, lines);
      expect(r.ok, name).toBe(false);
    }
    expect(checkId(id + '\n', lines)).toEqual({ ok: false, code: 'invalid_id' });
    expect(checkId('..', lines)).toEqual({ ok: false, code: 'invalid_id' });
    expect(checkId('zz/zz/en', lines)).toEqual({ ok: false, code: 'unknown_id' });
  });
});
