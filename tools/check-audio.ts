// CLI: node tools/check-audio.ts [manifest.json]
// Audio gate: every clip must be within -19..-15 LUFS integrated and at most 90 s long.
// Reads the measurements stored in the manifest by `npm run build:audio`. It does not re-measure the files.
import { readFileSync } from 'node:fs';

const MIN_LUFS = -19;
const MAX_LUFS = -15;
const MAX_SEC = 90;

interface Clip {
  ref?: unknown;
  durationSec?: unknown;
  integratedLufs?: unknown;
}

const path = process.argv[2] ?? 'public/audio/manifest.json';
let clips: Clip[];
try {
  const data: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(data)) throw new Error('manifest is not an array');
  clips = data as Clip[];
} catch (e) {
  console.error(`audio-gate FAILED: cannot read ${path}: ${(e as Error).message}`);
  process.exit(1);
}

const problems: string[] = [];
for (const [i, c] of clips.entries()) {
  const id = typeof c.ref === 'string' ? c.ref : `entry #${i}`;
  const lufs = c.integratedLufs;
  const dur = c.durationSec;
  if (typeof lufs !== 'number' || !Number.isFinite(lufs)) problems.push(`${id}: integratedLufs missing or not a number`);
  else if (lufs < MIN_LUFS || lufs > MAX_LUFS) problems.push(`${id}: integratedLufs ${lufs} outside ${MIN_LUFS}..${MAX_LUFS}`);
  if (typeof dur !== 'number' || !Number.isFinite(dur)) problems.push(`${id}: durationSec missing or not a number`);
  else if (dur > MAX_SEC) problems.push(`${id}: durationSec ${dur} over ${MAX_SEC}`);
}

if (problems.length) {
  console.error(`audio-gate FAILED: ${problems.length} problem(s) in ${clips.length} clips`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`audio-gate OK: ${clips.length} clips`);
