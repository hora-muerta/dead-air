import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { UI } from '../src/player/i18n.ts';
import { pickLang } from '../src/intent/matcher.ts';
import type { Lang } from '../src/engine/types.ts';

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
