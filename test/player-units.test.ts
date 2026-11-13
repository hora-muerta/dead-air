import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SOUNDS, impulseResponse } from '../src/adapters/procedural-sounds.ts';
import { classifyStroke, keyToAction, tapsToAction, SWIPE_PX } from '../src/adapters/touch-keyboard.ts';
import { parseWorld } from '../src/engine/serialize.ts';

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

// WCAG relative luminance contrast (Req 5.2). Palette from src/player/style.css.
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('palette contrast >= 4.5:1 (Req 5.2)', () => {
  const css = readFileSync('src/player/style.css', 'utf8');
  const v = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))![1]!;
  for (const fg of ['ink', 'dim', 'amber', 'focus']) {
    it(`${fg} on bg`, () => { expect(ratio(v(fg), v('bg'))).toBeGreaterThanOrEqual(4.5); });
    it(`${fg} on button bg`, () => { expect(ratio(v(fg), '#14100b')).toBeGreaterThanOrEqual(4.5); });
  }
});
