import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { initialState, step } from '../src/engine/step.ts';
import { STRUCTURAL_RULES, validateWorld, reachableAt } from '../src/engine/validate.ts';
import { availableExits } from '../src/engine/graph.ts';
import { matchUtterance } from '../src/intent/matcher.ts';
import type { GameState, Intent, Lang, World } from '../src/engine/types.ts';
import { arbIntentSequence, arbIntent, arbLevel, arbValidWorld, arbWorld } from './arbitraries.ts';
import { oracleNoEscape, oracleStructuralError } from './oracle.ts';

const RUNS = { numRuns: 300 };
const arbLang = fc.constantFrom<Lang>('en', 'es');

function play(world: World, lang: Lang, intents: Intent[]): GameState[] {
  const out: GameState[] = [];
  let s = initialState(world, lang);
  out.push(s);
  for (const i of intents) {
    s = step(world, s, i);
    out.push(s);
  }
  return out;
}

/** Puts the state at a chosen reachable node, ready for one more step. */
function stateAt(world: World, nodeId: string, lang: Lang, intensity: 1 | 2 | 3): GameState {
  return { ...initialState(world, lang), nodeId, intensity, events: [] };
}

describe('Property 1: validator agrees with the graph oracle', () => {
  it('structural error iff the oracle finds one', () => {
    fc.assert(
      fc.property(arbWorld, (w) => {
        const structural = validateWorld(w).some((e) => STRUCTURAL_RULES.includes(e.rule));
        expect(structural).toBe(oracleStructuralError(w));
      }),
      RUNS,
    );
  });
});

describe('Property 2: escape reachable from every node at every level', () => {
  it('generated valid worlds pass the validator with no errors', () => {
    fc.assert(fc.property(arbValidWorld, (w) => { expect(validateWorld(w)).toEqual([]); }), RUNS);
  });
  it('validator no_escape agrees with the oracle on arbitrary level-1 graphs', () => {
    fc.assert(
      fc.property(arbWorld.filter((w) => !oracleStructuralError(w)), (w) => {
        const flagged = validateWorld(w).some((e) => e.rule === 'no_escape');
        expect(flagged).toBe(oracleNoEscape(w));
      }),
      RUNS,
    );
  });
  it('a cycle with no exit is flagged', () => {
    fc.assert(
      fc.property(arbValidWorld, (w) => {
        const broken: World = structuredClone(w);
        const last = Object.values(broken.nodes).find((n) => n.exits.some((e) => e.routes.some((r) => r.target === 'end_ok')))!;
        last.exits = last.exits.map((e) => (e.id === 'down' ? { ...e, routes: [{ minIntensity: 1, maxIntensity: 3, target: 'n0' }] } : e));
        expect(validateWorld(broken).some((e) => e.rule === 'no_escape' || e.rule === 'unreachable')).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe('Property 3: every node is complete in both languages', () => {
  const defects = ['transcript', 'audio', 'duration', 'source', 'hint', 'exitPhrases'] as const;
  it('removing any required field is flagged', () => {
    fc.assert(
      fc.property(arbValidWorld, fc.nat(), arbLang, fc.constantFrom(...defects), (w, pick, lang, defect) => {
        const b: World = structuredClone(w);
        const ids = Object.keys(b.nodes).filter((id) => defect !== 'hint' || b.nodes[id]!.hints.length > 0).filter((id) => defect !== 'exitPhrases' || b.nodes[id]!.exits.length > 0);
        const n = b.nodes[ids[pick % ids.length]!]!;
        if (defect === 'transcript') n.narration[lang].transcript = '  ';
        if (defect === 'audio') n.narration[lang].audio = '';
        if (defect === 'duration') n.narration[lang].durationSec = 91;
        if (defect === 'source') n.sources[0]!.position.x = Number.NaN;
        if (defect === 'hint') n.hints[0]!.text[lang] = '';
        if (defect === 'exitPhrases') n.exits[0]!.phrases[lang] = [];
        const errs = validateWorld(b).filter((e) => e.nodeId === n.id);
        expect(errs.some((e) => e.rule === 'incomplete' || e.rule === 'non_finite_position')).toBe(true);
      }),
      RUNS,
    );
  });
});

describe('Property 4: reversible exits round trip', () => {
  it('go then return lands on the original node', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLevel, arbLang, (w, L, lang) => {
        for (const id of reachableAt(w, L)) {
          const node = w.nodes[id]!;
          for (const e of availableExits(w, node, L)) {
            if (e.oneWay) continue;
            const s1 = step(w, stateAt(w, id, lang, L), { type: 'go', exitId: e.id });
            const s2 = step(w, s1, { type: 'go', exitId: e.returnExitId! });
            expect(s2.nodeId).toBe(id);
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});

describe('Property 5: deterministic and does not mutate inputs', () => {
  it('same input gives deep-equal output; inputs unchanged', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, arbIntentSequence, arbIntent, (w, lang, seq, last) => {
        const states = play(w, lang, seq);
        const s = states[states.length - 1]!;
        const sCopy = structuredClone(s);
        const iCopy = structuredClone(last);
        const wCopy = structuredClone(w);
        const a = step(w, structuredClone(s), structuredClone(last));
        const b = step(w, structuredClone(s), structuredClone(last));
        expect(a).toEqual(b);
        step(w, s, last);
        expect(s).toEqual(sCopy);
        expect(last).toEqual(iCopy);
        expect(w).toEqual(wCopy);
      }),
      RUNS,
    );
  });
});

describe('Property 6: never leaves the allowed graph', () => {
  it('every state is a real node within the intensity', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, arbIntentSequence, (w, lang, seq) => {
        let s = initialState(w, lang);
        for (const i of seq) {
          s = step(w, s, i);
          const n = w.nodes[s.nodeId];
          expect(n).toBeDefined();
          expect(n!.intensity).toBeLessThanOrEqual(s.intensity);
          expect([0, 90, 180, 270]).toContain(s.facingDeg);
          if (i.type === 'set_intensity') expect(n!.intensity).toBeLessThanOrEqual(i.level);
        }
      }),
      RUNS,
    );
  });
});

describe('Property 7: none re-asks once, then offers options', () => {
  it('reask on first, offer_options after, node unchanged', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, arbIntentSequence, fc.integer({ min: 1, max: 5 }), (w, lang, seq, k) => {
        const states = play(w, lang, seq);
        let s = states[states.length - 1]!;
        s = step(w, s, { type: 'turn', deltaDeg: 90 }); // any other intent resets the count
        const node = s.nodeId;
        for (let i = 1; i <= k; i++) {
          s = step(w, s, { type: 'none' });
          expect(s.nodeId).toBe(node);
          if (i === 1) expect(s.events.some((e) => e.kind === 'reask')).toBe(true);
          else {
            const ev = s.events.find((e) => e.kind === 'offer_options');
            expect(ev).toBeDefined();
            const expected = availableExits(w, w.nodes[node]!, s.intensity).map((e) => e.id);
            expect(ev && ev.kind === 'offer_options' && ev.exitIds).toEqual(expected);
          }
        }
      }),
      RUNS,
    );
  });
});

describe('Property 8: ambiguous answers never pick a choice', () => {
  it('two phrases of different intents -> ambiguous -> clarify, no move', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, fc.nat(), (w, lang, pick) => {
        const ids = Object.keys(w.nodes).filter((id) => w.nodes[id]!.exits.length >= 1);
        const n = w.nodes[ids[pick % ids.length]!]!;
        const p1 = n.exits[0]!.phrases[lang][0]!;
        const p2 = n.intents.find((a) => a.intent === 'listen')!.phrases[lang][0]!;
        const intent = matchUtterance(n, lang, `${p1} ${p2}`);
        expect(intent.type).toBe('ambiguous');
        const s = step(w, stateAt(w, n.id, lang, 1), intent);
        expect(s.nodeId).toBe(n.id);
        expect(s.events.some((e) => e.kind === 'clarify')).toBe(true);
      }),
      RUNS,
    );
  });
});

describe('Property 9: repeat and menu are always available', () => {
  it('repeat replays narration in current language; menu shows menu', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, arbIntentSequence, (w, lang, seq) => {
        const states = play(w, lang, seq);
        const s = states[states.length - 1]!;
        const r = step(w, s, { type: 'repeat' });
        expect(r.nodeId).toBe(s.nodeId);
        expect(r.events).toContainEqual({ kind: 'play_narration', ref: w.nodes[s.nodeId]!.narration[s.lang].audio });
        const m = step(w, s, { type: 'menu' });
        expect(m.events).toContainEqual({ kind: 'show_menu' });
      }),
      RUNS,
    );
  });
});
