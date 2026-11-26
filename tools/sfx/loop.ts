// Loop cutter (task 7.4, Req 6.3, 11.1): cuts an ambience bed to 30 to 60 s with a crossfade at the seam.
// usage: node tools/sfx/loop.ts <source> <out.wav> --length <30..60> [--crossfade <seconds, default 2>]
// Exit codes: 0 loop written, 1 loop rejected (nothing written), 2 usage error.
//
// The loop is the source from X to X + L, where X is the crossfade and L the loop length. Its last X seconds fade
// out while the source's first X seconds fade in, so the loop ends on the sample just before the one it starts on.
// The fade is equal-power (quarter sine), which keeps the level steady for noise-like beds; a steady tone that is
// in phase across the seam gets up to +3 dB in the middle of the fade.
// Loudness: one constant gain toward -16 LUFS, limited so the true peak stays at or below -1.5 dBTP. A constant gain
// keeps the seam intact (a dynamic normalizer or limiter would not). The result must pass checkClip (-19 to -15 LUFS).
import { execFileSync } from 'node:child_process';
import { renameSync, rmSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkClip } from '../../src/engine/clip-checks.ts';
import { measureDuration, measureLufs, measureSampleRate, measureTruePeak, requireTools } from '../audio-measure.ts';

export const MIN_LOOP_SEC = 30;
export const MAX_LOOP_SEC = 60;
export const DEFAULT_CROSSFADE_SEC = 2;
export const TARGET_LUFS = -16;
export const MAX_TRUE_PEAK_DB = -1.5;
/** ebur128 reports -70 LUFS when nothing is above its absolute gate. */
const SILENT_LUFS = -70;

export interface LoopPlan {
  sampleRate: number;
  /** Samples in the loop. The source must hold `loopSamples + crossfadeSamples`. */
  loopSamples: number;
  crossfadeSamples: number;
}

/** Pure: checks the loop length, crossfade and source length, and returns sample counts. Throws with every reason. */
export function planLoop(o: { lengthSec: number; crossfadeSec: number; sourceSec: number; sampleRate: number }): LoopPlan {
  const reasons: string[] = [];
  const { lengthSec: L, crossfadeSec: X, sourceSec: S, sampleRate: sr } = o;
  if (!Number.isFinite(L)) reasons.push('loop length is not a number');
  else if (L < MIN_LOOP_SEC || L > MAX_LOOP_SEC) reasons.push(`loop length ${L} s is outside ${MIN_LOOP_SEC}..${MAX_LOOP_SEC} s`);
  if (!Number.isFinite(X)) reasons.push('crossfade is not a number');
  else if (X <= 0) reasons.push(`crossfade ${X} s must be more than 0 s`);
  else if (Number.isFinite(L) && X > L / 2) reasons.push(`crossfade ${X} s is more than half the loop (${L / 2} s)`);
  if (!Number.isInteger(sr) || sr <= 0) reasons.push(`sample rate ${sr} is not a positive whole number`);
  if (reasons.length === 0) {
    const loopSamples = Math.round(L * sr);
    const crossfadeSamples = Math.max(1, Math.round(X * sr));
    const sourceSamples = Number.isFinite(S) ? Math.round(S * sr) : 0;
    if (sourceSamples < loopSamples + crossfadeSamples) {
      reasons.push(`source is ${S} s; a ${L} s loop with a ${X} s crossfade needs at least ${(loopSamples + crossfadeSamples) / sr} s`);
    } else {
      return { sampleRate: sr, loopSamples, crossfadeSamples };
    }
  }
  throw new Error(reasons.join('; '));
}

/** ffmpeg filter graph: head = source [0, X), body = source [X, X + L), then body crossfaded into head. */
export function loopFilter(p: LoopPlan): string {
  const x = p.crossfadeSamples;
  return [
    '[0:a]asplit=2[a][b]',
    `[a]atrim=start_sample=0:end_sample=${x},asetpts=PTS-STARTPTS[head]`,
    `[b]atrim=start_sample=${x}:end_sample=${x + p.loopSamples},asetpts=PTS-STARTPTS[body]`,
    `[body][head]acrossfade=ns=${x}:c1=qsin:c2=qsin[out]`,
  ].join(';');
}

export interface LoopResult { out: string; durationSec: number; lufs: number; gainDb: number }

/**
 * Cuts `source` into a seamless loop at `out` (a .wav file). Writes `out` only when the loop passes every check.
 * Paths are resolved to absolute paths, so a name that starts with "-" or looks like a URL is read as a local file.
 */
export function cutLoop(source: string, out: string, o: { lengthSec: number; crossfadeSec?: number }): LoopResult {
  const src = resolve(source);
  const dst = resolve(out);
  // Lossy encoders add padding at the start and end, which would put a gap in the seam. Encode for the web later.
  if (extname(dst).toLowerCase() !== '.wav') throw new Error(`output must be a .wav file: ${out}`);
  if (src === dst) throw new Error('output must not be the source file');
  requireTools();
  const plan = planLoop({
    lengthSec: o.lengthSec,
    crossfadeSec: o.crossfadeSec ?? DEFAULT_CROSSFADE_SEC,
    sourceSec: measureDuration(src),
    sampleRate: measureSampleRate(src),
  });
  const cut = `${dst}.cut.tmp.wav`;
  const gained = `${dst}.gain.tmp.wav`;
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-filter_complex', loopFilter(plan), '-map', '[out]', '-c:a', 'pcm_f32le', cut]);
    const lufsIn = measureLufs(cut);
    const peakIn = measureTruePeak(cut);
    if (!Number.isFinite(peakIn) || lufsIn <= SILENT_LUFS) throw new Error('loop rejected: the cut is silent');
    const wanted = TARGET_LUFS - lufsIn;
    const gainDb = Math.min(wanted, MAX_TRUE_PEAK_DB - peakIn);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', cut, '-af', `volume=${gainDb.toFixed(2)}dB`, '-c:a', 'pcm_s16le', gained]);
    const durationSec = measureDuration(gained);
    const lufs = measureLufs(gained);
    const reasons = [...checkClip({ durationSec, lufs }).reasons];
    const expectedSec = plan.loopSamples / plan.sampleRate;
    if (Math.abs(durationSec - expectedSec) > 0.0005) reasons.push(`loop is ${durationSec} s, expected ${expectedSec} s`);
    if (reasons.length && gainDb < wanted) {
      reasons.push(`gain was limited to ${gainDb.toFixed(2)} dB (wanted ${wanted.toFixed(2)} dB) to keep the true peak at ${MAX_TRUE_PEAK_DB} dBTP`);
    }
    if (reasons.length) throw new Error(`loop rejected: ${reasons.join('; ')}`);
    renameSync(gained, dst);
    return { out: dst, durationSec, lufs, gainDb };
  } finally {
    rmSync(cut, { force: true });
    rmSync(gained, { force: true });
  }
}

if (import.meta.main) {
  let source: string, out: string, lengthSec: number, crossfadeSec: number;
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { length: { type: 'string' }, crossfade: { type: 'string' } } });
    if (positionals.length !== 2 || values.length === undefined) throw new Error('expected <source> <out.wav> --length <seconds>');
    [source, out] = positionals as [string, string];
    lengthSec = Number(values.length);
    crossfadeSec = values.crossfade === undefined ? DEFAULT_CROSSFADE_SEC : Number(values.crossfade);
  } catch (e) {
    console.error(`loop: ${(e as Error).message}`);
    console.error('usage: node tools/sfx/loop.ts <source> <out.wav> --length <30..60> [--crossfade <seconds>]');
    process.exit(2);
  }
  try {
    const r = cutLoop(source, out, { lengthSec, crossfadeSec });
    console.log(`loop OK: ${out} ${r.durationSec.toFixed(3)} s, ${r.lufs.toFixed(1)} LUFS, gain ${r.gainDb.toFixed(2)} dB`);
  } catch (e) {
    console.error(`loop FAILED: ${(e as Error).message}`);
    process.exit(1);
  }
}
