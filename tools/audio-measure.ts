import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';

/** Integrated loudness (LUFS) via ffmpeg ebur128. */
export function measureLufs(file: string): number {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = [...r.stderr.matchAll(/I:\s+(-?\d+(?:\.\d+)?) LUFS/g)].pop();
  if (!m) throw new Error(`could not measure loudness of ${file}`);
  return Number(m[1]);
}

export function measureDuration(file: string): number {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  return Number(out.trim());
}

const CHAIN = 'highpass=f=80,lowpass=f=9500,acompressor=threshold=0.09:ratio=2.5:attack=8:release=180';
const TARGET = 'I=-16:TP=-1.5:LRA=9';

/** WAV -> loudness-normalized mono MP3 with a light radio color. Two-pass loudnorm (measure, then linear gain). */
export function master(inWav: string, outMp3: string): void {
  const probe = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', inWav, '-af', `${CHAIN},loudnorm=${TARGET}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const json = probe.stderr.slice(probe.stderr.lastIndexOf('{'), probe.stderr.lastIndexOf('}') + 1);
  const m = JSON.parse(json) as Record<string, string>;
  const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const mid = `${outMp3}.mid.wav`;
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', inWav, '-af', `${CHAIN},loudnorm=${TARGET}:${measured}`, '-ar', '44100', '-ac', '1', mid]);
  // loudnorm is unreliable under ~3 s of audio: measure the result and correct the gain, with a limiter for safety.
  const gainDb = Math.max(-12, Math.min(12, -16 - measureLufs(mid)));
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', mid,
    '-af', `volume=${gainDb.toFixed(2)}dB,alimiter=limit=0.89:level=false`,
    '-c:a', 'libmp3lame', '-b:a', '80k', outMp3,
  ]);
  rmSync(mid, { force: true });
}

export function requireTools(): void {
  for (const t of ['ffmpeg', 'ffprobe']) {
    const r = spawnSync(t, ['-version'], { stdio: 'ignore' });
    if (r.status !== 0) throw new Error(`${t} is not installed`);
  }
}
