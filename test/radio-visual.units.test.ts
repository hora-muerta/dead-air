// Unit tests for the pure functions of radio-visual-polish (Requirement 2.10).
import { describe, expect, it } from 'vitest';
import { fmPosition, fmTicks } from '../src/player/dial.ts';

/** fmPosition as a track percentage with two decimals, the form the Needle rules use. */
const pct = (mhz: number): string => (fmPosition(mhz) * 100).toFixed(2);

describe('fmPosition: quarter-sine FM_Scale law (R4.1, R4.3; design D1)', () => {
  it.each([
    [88, '0.00'],
    [88.3, '2.36'],
    [94.7, '50.23'],
    [101.1, '85.67'],
    [108, '100.00'],
  ])('%s MHz sits at %s percent of the track', (mhz, expected) => {
    expect(pct(mhz)).toBe(expected);
  });

  it('gives exactly 0 at 88 MHz and exactly 1 at 108 MHz', () => {
    expect(fmPosition(88)).toBe(0);
    expect(fmPosition(108)).toBe(1);
  });

  it('gives 0 for NaN', () => {
    expect(fmPosition(Number.NaN)).toBe(0);
  });

  it('clamps frequencies below 88 MHz to 0', () => {
    for (const mhz of [87.9, 80, 0, -50, Number.NEGATIVE_INFINITY]) expect(fmPosition(mhz)).toBe(0);
  });

  it('clamps frequencies above 108 MHz to 1', () => {
    for (const mhz of [108.1, 120, 1000, Number.POSITIVE_INFINITY]) expect(fmPosition(mhz)).toBe(1);
  });
});

describe('fmTicks: the FM_Scale tick table (R4.1)', () => {
  const ticks = fmTicks();

  it('holds every 1 MHz from 88 to 100, then 102, 104 and 108, in that order', () => {
    expect(ticks.map((t) => t.mhz)).toEqual([88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 102, 104, 108]);
  });

  it('labels exactly the five major ticks 88, 92, 96, 100 and 108 with their numeral', () => {
    const major = ticks.filter((t) => t.major);
    expect(major.map((t) => t.mhz)).toEqual([88, 92, 96, 100, 108]);
    expect(major.map((t) => t.label)).toEqual(['88', '92', '96', '100', '108']);
  });

  it('gives every other tick major: false and label: null', () => {
    const minor = ticks.filter((t) => !t.major);
    expect(minor).toHaveLength(11);
    for (const t of minor) expect(t.label).toBeNull();
  });
});
