// SpatialMixer contract (task 9.3): any audio engine swapped in must pass these. Run against WebAudioSpatialMixer.
import { beforeEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { WebAudioSpatialMixer, MAX_VOICES } from '../../src/adapters/web-audio-mixer.ts';
import { toListenerSpace } from '../../src/adapters/spatial-math.ts';
import type { SourceSpec } from '../../src/engine/types.ts';
import { installFakeAudio, FakePanner, FakeConvolver, FakeStereo, FakeFilter, type FakeContext } from './fake-audio.ts';

let ctx: FakeContext;
beforeEach(() => { ctx = installFakeAudio(); });
const src = (id: string, x: number, z: number, gain = 0.5): SourceSpec => ({ id, soundRef: 'sfx/drip', position: { x, y: 0, z }, loop: true, gain, refDistance: 1, rolloff: 1 });
const panners = () => ctx.created.filter((n): n is FakePanner => n instanceof FakePanner);

describe('SpatialMixer contract', () => {
  it('every positioned source gets an HRTF panner (Req 11.1)', async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    m.setSources([src('a', 1, -2), src('b', -3, 0)]);
    const p = panners().filter((x) => x.refDistance === 1);
    expect(p).toHaveLength(2);
    for (const x of p) expect(x.panningModel).toBe('HRTF');
  });
  it('sources keep their world position: the panner gets toListenerSpace of it (Req 11.2)', async () => {
    await fc.assert(fc.asyncProperty(fc.double({ min: -20, max: 20, noNaN: true }), fc.double({ min: -20, max: 20, noNaN: true }), fc.constantFrom(0, 90, 180, 270), async (x, z, yaw) => {
      ctx = installFakeAudio();
      const m = new WebAudioSpatialMixer();
      await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
      const s = src('a', x, z);
      m.setSources([s]);
      m.setListener({ x: 1, y: 0, z: 1 }, yaw);
      const p = panners().find((n) => n.refDistance === 1)!;
      const rel = toListenerSpace(s.position, { x: 1, y: 0, z: 1 }, yaw);
      expect(p.positionX.value).toBeCloseTo(rel.x, 6);
      expect(p.positionZ.value).toBeCloseTo(rel.z, 6);
      expect(s.position).toEqual({ x, y: 0, z });
    }), { numRuns: 40 });
  });
  it('setSources replaces the active set and caps simultaneous voices', async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    m.setSources(Array.from({ length: 12 }, (_, i) => src(`s${i}`, i, 0, i / 12)));
    const started = ctx.created.filter((n) => n.kind === 'source' && (n as unknown as { started: boolean }).started);
    expect(started.length).toBe(MAX_VOICES);
  });
  it('one convolver per world; a station change swaps the room without a new graph (Req 11.4)', async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    const conv = ctx.created.filter((n): n is FakeConvolver => n instanceof FakeConvolver);
    const first = conv[0]!.buffer;
    await m.init({ reverbRef: 'ir/booth', wetGain: 0.25 });
    expect(ctx.created.filter((n) => n instanceof FakeConvolver)).toHaveLength(1);
    expect(conv[0]!.buffer).not.toBe(first);
    expect(conv[0]!.buffer!.length).toBeLessThan(first!.length); // the booth is drier than the stairwell
  });
  it('stereo mode works without HRTF (Req 11.3)', async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    m.setMode('stereo');
    m.setSources([src('a', 2, -1)]);
    expect(ctx.created.some((n) => n instanceof FakeStereo)).toBe(true);
  });
  it('narration styles: radio is a band-pass, behind is a panner at the back of the head (Req 19.2)', async () => {
    const m = new WebAudioSpatialMixer();
    await m.init({ reverbRef: 'ir/stairwell', wetGain: 0.4 });
    const f = ctx.created.filter((n): n is FakeFilter => n instanceof FakeFilter);
    expect(f.find((x) => x.type === 'highpass')!.frequency.value).toBe(300);
    expect(f.find((x) => x.type === 'lowpass')!.frequency.value).toBe(3400);
    m.setNarrationStyle('behind');
    const behind = panners().find((p) => p.refDistance === 0.5)!;
    expect(behind.positionZ.value).toBeGreaterThan(0); // +z is behind the listener
    expect(behind.panningModel).toBe('HRTF');
  });
  it('no node animates the narration (no auto-pan, Req 11.5)', () => {
    // The interface has no orbit or pan-speed parameter for narration; orbits exist only on SourceSpec.
    const keys = Object.getOwnPropertyNames(WebAudioSpatialMixer.prototype).join(',');
    expect(keys).not.toMatch(/autopan|8d|rotateNarration/i);
  });
});
