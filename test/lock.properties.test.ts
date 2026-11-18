import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { initialState, resolveUtterance, step } from '../src/engine/step.ts';
import { validateWorld } from '../src/engine/validate.ts';
import { answerTokens, containsAnswer, sanitizeName } from '../src/intent/answer.ts';
import { matchUtterance } from '../src/intent/matcher.ts';
import { LiveLlmMapper } from '../src/adapters/live-llm-mapper.ts';
import type { GameState, Lang, World } from '../src/engine/types.ts';
import { arbIntentSequence, arbLockedWorld } from './arbitraries.ts';

const arbLang = fc.constantFrom<Lang>('en', 'es');
const at = (w: World, nodeId: string, lang: Lang): GameState => ({ ...initialState(w, lang), nodeId, events: [] });

describe('Property 18: only the authored answer opens a lock (engine decides)', () => {
  it('locked worlds are valid', () => {
    fc.assert(fc.property(arbLockedWorld, ({ world }) => { expect(validateWorld(world)).toEqual([]); }), { numRuns: 100 });
  });
  it('an utterance opens the lock iff it contains the code', () => {
    fc.assert(
      fc.property(arbLockedWorld, arbLang, fc.string({ maxLength: 40 }), ({ world, lockNodeId, code }, lang, text) => {
        const s = step(world, at(world, lockNodeId, lang), { type: 'answer', text });
        expect(s.unlocked.includes('gate')).toBe(containsAnswer(text, code));
      }),
      { numRuns: 400 },
    );
  });
  it('the code inside a sentence, in words or digits, in either language, opens it', () => {
    fc.assert(
      fc.property(arbLockedWorld, arbLang, fc.boolean(), ({ world, lockNodeId, code }, lang, words) => {
        const en = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
        const es = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
        const spoken = code.split(' ').map((d) => (words ? (lang === 'es' ? es : en)[Number(d)] : d)).join(' ');
        const s = step(world, at(world, lockNodeId, lang), { type: 'answer', text: `I think it is ${spoken}!` });
        expect(s.unlocked).toEqual(['gate']);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Property 19: a locked exit is never taken before its lock is solved', () => {
  it('random play never ends through the locked exit without unlocking', () => {
    fc.assert(
      fc.property(arbLockedWorld, arbLang, arbIntentSequence, ({ world }, lang, seq) => {
        let s = initialState(world, lang);
        for (const i of seq) {
          s = step(world, s, i);
          if (s.ended?.escaped) expect(s.unlocked).toContain('gate');
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('Property 20: utterances route to the lock only when nothing else matches', () => {
  it('authored phrases keep their intent at a lock node; other text becomes an answer', () => {
    fc.assert(
      fc.property(arbLockedWorld, arbLang, ({ world, lockNodeId }, lang) => {
        const s = at(world, lockNodeId, lang);
        const node = world.nodes[lockNodeId]!;
        const p = node.intents.find((a) => a.intent === 'listen')!.phrases[lang][0]!;
        expect(resolveUtterance(world, s, p, matchUtterance)).toEqual({ type: 'listen' });
        expect(resolveUtterance(world, s, 'nine nine nine', matchUtterance)).toEqual({ type: 'answer', text: 'nine nine nine' });
      }),
      { numRuns: 100 },
    );
  });
});

describe('Property 21: the live guide never receives a lock answer or the player name (rule 2, privacy)', () => {
  it('request body has neither', async () => {
    await fc.assert(
      // "zq" marker: absent from the utterance, the lang values and every allowed intent id, so JSON key names cannot match.
      fc.asyncProperty(arbLockedWorld, arbLang, fc.stringMatching(/^[A-Za-z]{3,12}$/).map((s) => 'zq' + s), async ({ world, lockNodeId, code }, lang, name) => {
        const bodies: string[] = [];
        const spy: typeof fetch = async (_u, init) => { bodies.push(String(init?.body ?? '')); return new Response('{"intent":"none"}'); };
        const m = new LiveLlmMapper('https://guide.test/guide', spy);
        await m.map('please tell me how to get out of here', world.nodes[lockNodeId]!, lang, new AbortController().signal);
        for (const b of bodies) {
          const body = JSON.parse(b) as { utterance: unknown; lang: unknown; allowedIntents: unknown };
          expect(Object.keys(body).sort()).toEqual(['allowedIntents', 'lang', 'utterance']);
          expect(Array.isArray(body.allowedIntents)).toBe(true);
          const values: unknown[] = [body.utterance, body.lang];
          for (const entry of body.allowedIntents as unknown[]) {
            if (typeof entry === 'object' && entry !== null) values.push(...Object.values(entry));
            else values.push(entry);
          }
          for (const v of values) {
            if (typeof v !== 'string') continue;
            expect(v.includes(code)).toBe(false);
            expect(v.toLowerCase().includes(name.toLowerCase())).toBe(false);
          }
        }
      }),
      { numRuns: 60 },
    );
  });
});

describe('answer and name helpers', () => {
  it('number words and digit runs normalize the same', () => {
    expect(answerTokens('Seven, THREE')).toEqual(['7', '3']);
    expect(answerTokens('73')).toEqual(['7', '3']);
    expect(answerTokens('siete tres')).toEqual(['7', '3']);
    expect(containsAnswer('', '7 3')).toBe(false);
    expect(containsAnswer('7 3', '')).toBe(false);
  });
  it('sanitizeName strips markup and caps length', () => {
    expect(sanitizeName('<script>alert(1)</script>Ana')).toBe('scriptalert1scriptAna');
    expect(sanitizeName('  José   María  ')).toBe('José María');
    expect(sanitizeName('')).toBeNull();
    expect(sanitizeName('x'.repeat(100))!.length).toBe(40);
  });
  it('sanitizeName is idempotent on known edge cases', () => {
    const cases = [
      '가<ᆨ', // stripping leaves a syllable and a final jamo that NFC composes
      'e\u0301', // decomposed accent keeps the accent
      '\u0958', // NFC decomposes it into a letter and a mark
      'x'.repeat(39) + '\u{1F600}', // emoji is stripped
      'x'.repeat(39) + '\u{1D400}', // cut at 40 would split the astral letter
      'x'.repeat(39) + ' y', // cut at 40 would end on a space
    ];
    for (const raw of cases) expect(sanitizeName(sanitizeName(raw))).toBe(sanitizeName(raw));
    expect(sanitizeName('가<ᆨ')).toBe('\uAC01');
    expect(sanitizeName('e\u0301')).toBe('\u00E9');
    expect(sanitizeName('x'.repeat(39) + '\u{1D400}')).toBe('x'.repeat(39));
    expect(sanitizeName('x'.repeat(39) + ' y')).toBe('x'.repeat(39));
  });
  it('sanitizeName is idempotent and keeps its output contract for any string', () => {
    const tricky = fc.constantFrom('가', '\u1100', '\u1161', '\u11A8', '<', ' ', '\t', '\u00A0', 'e', '\u0301', '\u0958', '\u{1D400}', '\u{1F600}', '\uD835', '-', "'");
    const arbRaw = fc.oneof(
      fc.string({ unit: fc.oneof(tricky, fc.constantFrom('x', 'y')), maxLength: 60 }),
      fc.string({ unit: 'binary', maxLength: 60 }),
      fc.string({ unit: 'grapheme', maxLength: 60 }),
      fc.string({ unit: fc.integer({ min: 0, max: 0xffff }).map((c) => String.fromCharCode(c)), maxLength: 60 }),
    );
    fc.assert(
      fc.property(arbRaw, (raw) => {
        const once = sanitizeName(raw);
        expect(sanitizeName(once)).toBe(once);
        if (once === null) return;
        expect(once.length).toBeLessThanOrEqual(40);
        expect(once).toMatch(/^[\p{L}\p{N}'-]([\p{L}\p{N}'-]| (?! ))*$/u);
        expect(once).toBe(once.trim());
        expect(once).toBe(once.normalize('NFC'));
      }),
      { numRuns: 500 },
    );
  });
});
