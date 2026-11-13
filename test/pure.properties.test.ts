import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { toListenerSpace } from '../src/adapters/spatial-math.ts';
import { matchUtterance, pickLang, intentFromAllowed } from '../src/intent/matcher.ts';
import { feed, initialSupervisor, type Outcome } from '../src/intent/supervisor.ts';
import { allowedIds, validateGuideOutput } from '../src/intent/guide.ts';
import { checkClip } from '../src/engine/clip-checks.ts';
import { initialState, step } from '../src/engine/step.ts';
import { parseState, parseWorld, serializeState, serializeWorld, SchemaError } from '../src/engine/serialize.ts';
import type { Lang, Vec3 } from '../src/engine/types.ts';
import { arbBcp47, arbClip, arbIntentSequence, arbNoisy, arbRawModelOutput, arbValidWorld } from './arbitraries.ts';

const RUNS = { numRuns: 300 };
const arbLang = fc.constantFrom<Lang>('en', 'es');
const coord = fc.double({ min: -100, max: 100, noNaN: true });
const arbVec: fc.Arbitrary<Vec3> = fc.record({ x: coord, y: coord, z: coord });
const len = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

describe('Property 10: fixed sources stay fixed when the listener turns', () => {
  it('distance is preserved and turning by θ then -θ is identity', () => {
    fc.assert(
      fc.property(arbVec, arbVec, fc.double({ min: -720, max: 720, noNaN: true }), fc.double({ min: -360, max: 360, noNaN: true }), (src, lis, yaw, theta) => {
        const srcCopy = { ...src };
        const v = toListenerSpace(src, lis, yaw);
        expect(close(len(v), Math.hypot(src.x - lis.x, src.y - lis.y, src.z - lis.z))).toBe(true);
        // Rotating the listener by θ rotates the vector by -θ: the vertical component never changes.
        const r = toListenerSpace(src, lis, yaw + theta);
        expect(close(r.y, v.y)).toBe(true);
        expect(close(len(r), len(v))).toBe(true);
        const back = toListenerSpace(src, lis, yaw + theta - theta);
        expect(close(back.x, v.x) && close(back.z, v.z)).toBe(true);
        expect(src).toEqual(srcCopy);
      }),
      RUNS,
    );
  });
  it('a source straight ahead at heading 0 is at -z; turning right 90 puts it to the left', () => {
    const v0 = toListenerSpace({ x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: 0 }, 0);
    expect(close(v0.x, 0) && close(v0.z, -5)).toBe(true);
    const v90 = toListenerSpace({ x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: 0 }, 90);
    expect(close(v90.x, -5) && close(v90.z, 0)).toBe(true);
  });
});

describe('Property 11: authored phrases map to their intent despite noise', () => {
  it('every exit and intent phrase survives case, accents, spaces, punctuation', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, fc.nat(), fc.nat(), (w, lang, pick, which) => {
        const ids = Object.keys(w.nodes).filter((id) => w.nodes[id]!.exits.length > 0);
        const n = w.nodes[ids[pick % ids.length]!]!;
        const entries = [
          ...n.exits.map((e) => ({ phrase: e.phrases[lang][0]!, expect: { type: 'go', exitId: e.id } })),
          ...n.intents.map((a) => ({ phrase: a.phrases[lang][0]!, expect: intentFromAllowed(a) })),
        ];
        const ent = entries[which % entries.length]!;
        fc.assert(fc.property(arbNoisy(ent.phrase), (noisy) => { expect(matchUtterance(n, lang, noisy)).toEqual(ent.expect); }), { numRuns: 10 });
      }),
      { numRuns: 150 },
    );
  });
  it('phrases of the other language do not match', () => {
    fc.assert(
      fc.property(arbValidWorld, (w) => {
        const n = w.nodes[w.startNodeId]!;
        for (const e of n.exits) expect(matchUtterance(n, 'en', e.phrases.es[0]!).type).toBe('none');
      }),
      { numRuns: 50 },
    );
  });
});

describe('Property 12: recognition language follows the browser language', () => {
  it('es iff primary subtag is es', () => {
    fc.assert(
      fc.property(arbBcp47, (tag) => {
        const primary = tag.trim().split(/[-_]/)[0]!.toLowerCase();
        expect(pickLang(tag)).toBe(primary === 'es' ? 'es' : 'en');
      }),
      RUNS,
    );
  });
});

describe('Property 13: two consecutive failures offer touch choices', () => {
  it('matches a reference model', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<Outcome>('match', 'nomatch', 'failure'), { maxLength: 30 }), (seq) => {
        let s = initialSupervisor;
        for (const o of seq) s = feed(s, o);
        let tail = 0;
        for (let i = seq.length - 1; i >= 0 && seq[i] !== 'match'; i--) tail++;
        expect(s.offerTouchChoices).toBe(tail >= 2);
      }),
      RUNS,
    );
  });
});

describe('Property 14: guide output is always an allowed intent or none', () => {
  it('never returns an exit or intent outside the node', () => {
    fc.assert(
      fc.property(arbValidWorld, fc.nat(), arbRawModelOutput, (w, pick, raw) => {
        const ids = Object.keys(w.nodes);
        const n = w.nodes[ids[pick % ids.length]!]!;
        const out = validateGuideOutput(raw, n);
        const allowed = allowedIds(n);
        if (out.type === 'none') return;
        if (out.type === 'go') expect(n.exits.map((e) => e.id)).toContain(out.exitId);
        const key = out.type === 'go' ? `go:${out.exitId}` : out.type === 'turn' ? `turn:${out.deltaDeg}` : out.type;
        expect(allowed).toContain(key);
      }),
      RUNS,
    );
  });
  it('valid ids are accepted', () => {
    fc.assert(
      fc.property(arbValidWorld, (w) => {
        const n = w.nodes[w.startNodeId]!;
        expect(validateGuideOutput({ intent: 'go:down' }, n)).toEqual({ type: 'go', exitId: 'down' });
        expect(validateGuideOutput('{"intent":"listen"}', n)).toEqual({ type: 'listen' });
      }),
      { numRuns: 20 },
    );
  });
});

describe('Property 15: hint ladder fires in order, once, at thresholds', () => {
  it('hintsGiven equals thresholds crossed; one play_hint per threshold', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, fc.array(fc.double({ min: 0, max: 30, noNaN: true }), { maxLength: 20 }), (w, lang, dts) => {
        let s = initialState(w, lang);
        const hints = w.nodes[s.nodeId]!.hints;
        let idle = 0;
        let fired = 0;
        let prev = 0;
        for (const dt of dts) {
          s = step(w, s, { type: 'tick', dtSec: dt });
          idle += dt;
          fired += s.events.filter((e) => e.kind === 'play_hint').length;
          expect(s.hintsGiven).toBeGreaterThanOrEqual(prev);
          expect(s.hintsGiven).toBeLessThanOrEqual(hints.length);
          expect(s.hintsGiven).toBe(hints.filter((h) => h.afterIdleSec <= idle + 1e-9).length);
          prev = s.hintsGiven;
        }
        expect(fired).toBe(s.hintsGiven);
        const after = step(w, s, { type: 'listen' });
        expect(after.idleSec).toBe(0);
      }),
      RUNS,
    );
  });
});

describe('Property 16: clip checks accept exactly the allowed range', () => {
  it('ok iff duration <= 90 and -19 <= lufs <= -15', () => {
    fc.assert(
      fc.property(arbClip, (c) => {
        const expected = Number.isFinite(c.durationSec) && c.durationSec >= 0 && c.durationSec <= 90 && Number.isFinite(c.lufs) && c.lufs >= -19 && c.lufs <= -15;
        expect(checkClip(c).ok).toBe(expected);
      }),
      RUNS,
    );
  });
});

describe('Property 17: serialization round trip', () => {
  it('world and save state round trip; wrong schemaVersion rejected', () => {
    fc.assert(
      fc.property(arbValidWorld, arbLang, arbIntentSequence, (w, lang, seq) => {
        expect(parseWorld(serializeWorld(w))).toEqual(w);
        let s = initialState(w, lang);
        for (const i of seq) s = step(w, s, i);
        expect(parseState(serializeState(s))).toEqual(s);
        expect(() => parseWorld(JSON.stringify({ ...w, schemaVersion: 2 }))).toThrow(SchemaError);
        expect(() => parseState('{"schemaVersion":9,"state":{}}')).toThrow(SchemaError);
      }),
      { numRuns: 150 },
    );
  });
});
