// Property tests for the pure functions of radio-visual-polish (Requirement 2.10; design "Correctness Properties").
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fmPosition } from '../src/player/dial.ts';

const RUNS = { numRuns: 200 };

// Feature: radio-visual-polish, Property 4: FM_Scale position is monotone and bounded
// **Validates: Requirements 4.3**
describe('Property 4: FM_Scale position is monotone and bounded', () => {
  // fc.double emits NaN unless noNaN is set, and fmPosition(NaN) is 0 by design (D1), which is outside "frequencies
  // in [88, 108]". NaN is covered by the unit tests in test/radio-visual.units.test.ts.
  const mhz = fc.double({ min: 88, max: 108, noNaN: true });
  const sortedPair = fc.tuple(mhz, mhz).map(([a, b]): [number, number] => (a <= b ? [a, b] : [b, a]));

  // Strict increase is checked on pairs at least MIN_GAP_MHZ apart. In doubles the quarter sine is flat next to 108:
  // inputs a few ulps apart there give the same value (a 2 million ulp walk down from 108 gives no change at all), so
  // a strict oracle on raw pairs would fail on rounding, not on the dial law. The flattest place for a 1e-6 MHz gap
  // is [108 − 1e-6, 108], where the true rise is about 1.23 × (1e-6 / 20)² ≈ 3.1e-15, 28 ulps of 1, far above the
  // rounding of one sine. Every pair, however close, must still never go down (the non-decreasing check below).
  const MIN_GAP_MHZ = 1e-6;
  const separatedPair = sortedPair.filter(([lo, hi]) => hi - lo >= MIN_GAP_MHZ);

  it('stays in [0, 1] for every frequency in [88, 108]', () => {
    fc.assert(
      fc.property(mhz, (f) => {
        const p = fmPosition(f);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }),
      RUNS,
    );
  });

  it('gives exactly 0 at 88 MHz and exactly 1 at 108 MHz', () => {
    expect(fmPosition(88)).toBe(0);
    expect(fmPosition(108)).toBe(1);
  });

  it('is strictly increasing for two frequencies at least 1e-6 MHz apart', () => {
    fc.assert(
      fc.property(separatedPair, ([lo, hi]) => {
        expect(fmPosition(lo)).toBeLessThan(fmPosition(hi));
      }),
      RUNS,
    );
  });

  it('never decreases for any two frequencies, even a few ulps apart', () => {
    fc.assert(
      fc.property(sortedPair, ([lo, hi]) => {
        expect(fmPosition(lo)).toBeLessThanOrEqual(fmPosition(hi));
      }),
      RUNS,
    );
  });

  it('puts 88.3, 94.7 and 101.1 at increasing, distinct positions, 94.7 above the midpoint, 101.1 in the upper part', () => {
    const [tower, maze, booth] = [88.3, 94.7, 101.1].map(fmPosition) as [number, number, number];
    expect(tower).toBeLessThan(maze);
    expect(maze).toBeLessThan(booth);
    expect(new Set([tower, maze, booth]).size).toBe(3);
    expect(maze).toBeGreaterThan(0.5);
    // "Upper part" is read as the top quarter of the track (Requirement 4.3: "near the high end").
    expect(booth).toBeGreaterThanOrEqual(0.75);
  });
});
