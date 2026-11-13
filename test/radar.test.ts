import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { sourcePositionAt, soundRadar } from '../src/engine/radar.ts';
import { initialState } from '../src/engine/step.ts';
import type { SourceSpec } from '../src/engine/types.ts';
import { arbValidWorld } from './arbitraries.ts';

const base: SourceSpec = { id: 'b', soundRef: 'sfx/carousel_bells', position: { x: 1, y: 2, z: 3 }, loop: true, gain: 0.5, refDistance: 1, rolloff: 1 };

describe('Property 22: orbiting sources keep their radius and period; fixed sources never move', () => {
  it('orbit radius constant, period exact', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.5, max: 10, noNaN: true }), fc.double({ min: 1, max: 30, noNaN: true }), fc.double({ min: 0, max: 1000, noNaN: true }), (r, p, t) => {
        const s = { ...base, orbit: { radius: r, periodSec: p } };
        const a = sourcePositionAt(s, t);
        expect(Math.hypot(a.x - 1, a.z - 3)).toBeCloseTo(r, 6);
        expect(a.y).toBe(2);
        const b = sourcePositionAt(s, t + p);
        expect(b.x).toBeCloseTo(a.x, 5);
        expect(b.z).toBeCloseTo(a.z, 5);
      }),
    );
  });
  it('fixed sources return their position at any time', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 1e6, noNaN: true }), (t) => { expect(sourcePositionAt(base, t)).toEqual(base.position); }));
  });
});

describe('sound radar', () => {
  it('a source straight ahead is at azimuth 0; turning right moves it to -90', () => {
    const w = { ...structuredClone(fc.sample(arbValidWorld, 1)[0]!) };
    const n = w.nodes[w.startNodeId]!;
    n.position = { x: 0, y: 0, z: 0 };
    n.sources = [{ ...base, position: { x: 0, y: 0, z: -4 } }];
    const s = initialState(w, 'en');
    expect(soundRadar(w, s, 0)[0]!.azimuthDeg).toBeCloseTo(0, 6);
    expect(soundRadar(w, { ...s, facingDeg: 90 }, 0)[0]!.azimuthDeg).toBeCloseTo(-90, 6);
    expect(soundRadar(w, { ...s, facingDeg: 180 }, 0)[0]!.azimuthDeg).toBeCloseTo(180, 6);
    expect(soundRadar(w, s, 0)[0]!.distance).toBeCloseTo(4, 6);
  });
});
