// Offline audio pipeline (Req 6): story text -> TTS -> mastering -> checks -> manifest, for every station.
// usage: node tools/build-audio.ts [--engine zonos3|piper|fake] [--force] [story/a.json ...]
//   default engine: zonos3 if the local server answers, else piper.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseWorld, serializeWorld } from '../src/engine/serialize.ts';
import { formatErrors, validateWorld } from '../src/engine/validate.ts';
import { checkClip } from '../src/engine/clip-checks.ts';
import { clipFile, collectClips } from '../src/engine/assets.ts';
import type { CastEntry, Lang, ManifestEntry } from '../src/engine/types.ts';
import { FakeEngine, PiperEngine, Zonos3Engine, type TtsEngine } from './tts/engine.ts';
import { master, measureDuration, measureLufs, requireTools } from './audio-measure.ts';

const args = process.argv.slice(2);
const flag = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const force = args.includes('--force');
const worlds = args.filter((a) => a.endsWith('.json'));
const worldPaths = worlds.length ? worlds : ['story/tower.json', 'story/maze.json', 'story/booth.json'];
const PUBLIC = 'public';
const CACHE = 'audio-cache/index.json';
const MASTER_VERSION = 'master-v3';

requireTools();

// Req 6.4 / 6.5: every voice licensed in THIRD_PARTY.md, never a clone of a real person.
const cast: CastEntry[] = JSON.parse(readFileSync('story/cast.json', 'utf8'));
const thirdParty = readFileSync('THIRD_PARTY.md', 'utf8');
for (const c of cast) {
  if (c.clonesRealPerson !== false) throw new Error(`voice ${c.voiceId}: clonesRealPerson must be false`);
  if (!thirdParty.includes(c.voiceId)) throw new Error(`voice ${c.voiceId} is missing from THIRD_PARTY.md`);
  if (c.engine === 'zonos3' && (!c.reference || !/^Synthetic:/.test(c.referenceOrigin ?? ''))) throw new Error(`voice ${c.voiceId}: zonos3 reference must be a documented synthetic clip`);
}

async function pickEngine(): Promise<TtsEngine> {
  const want = flag('--engine');
  if (want === 'fake') return new FakeEngine();
  if (want === 'piper') return new PiperEngine();
  const z = new Zonos3Engine();
  if (await z.health()) return z;
  if (want === 'zonos3') throw new Error('zonos3-server is not answering on 127.0.0.1:1919 (see tools/zonos3/README.md)');
  console.warn('zonos3-server not available: falling back to Piper');
  return new PiperEngine();
}
const engine = await pickEngine();
const voiceFor = (lang: Lang): CastEntry => {
  const want = engine.id === 'fake' ? 'piper' : engine.id;
  const v = cast.find((c) => c.lang === lang && c.engine === want);
  if (!v) throw new Error(`no ${want} voice for ${lang} in story/cast.json`);
  return v;
};

const cache: Record<string, string> = existsSync(CACHE) && !force ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};
const manifest: ManifestEntry[] = [];
const failures: string[] = [];
const done = new Map<string, ManifestEntry>();
mkdirSync('audio-cache/wav', { recursive: true });
let rendered = 0;
const t0 = Date.now();

for (const wp of worldPaths) {
  const world = parseWorld(readFileSync(wp, 'utf8'));
  const pre = validateWorld(world);
  if (pre.length) { console.error(`${wp}:\n${formatErrors(pre)}`); process.exit(1); }
  for (const j of collectClips(world)) {
    const voice = voiceFor(j.lang);
    let entry = done.get(j.ref);
    if (!entry) {
      const key = createHash('sha256').update(JSON.stringify([engine.id, voice.model, voice.reference ?? '', voice.controls ?? {}, voice.seed ?? 0, j.text, MASTER_VERSION])).digest('hex');
      const file = clipFile(j.ref);
      const out = join(PUBLIC, file);
      mkdirSync(dirname(out), { recursive: true });
      if (cache[j.ref] !== key || !existsSync(out)) {
        const wav = join('audio-cache/wav', `${key.slice(0, 16)}.wav`);
        await engine.synthesize(j.text, voice, j.lang, wav);
        master(wav, out);
        rmSync(wav, { force: true });
        cache[j.ref] = key;
        rendered++;
        process.stdout.write('.');
      }
      const durationSec = Math.round(measureDuration(out) * 100) / 100;
      const lufs = measureLufs(out);
      const check = checkClip({ durationSec, lufs });
      if (!check.ok) failures.push(`${j.ref}: ${check.reasons.join('; ')}`);
      entry = { ref: j.ref, file, durationSec, integratedLufs: lufs, voiceId: voice.voiceId, sha256: createHash('sha256').update(readFileSync(out)).digest('hex') };
      done.set(j.ref, entry);
      manifest.push(entry);
    }
    if (j.asset) j.asset.durationSec = entry.durationSec;
  }
  writeFileSync(wp, serializeWorld(world) + '\n');
}
process.stdout.write('\n');
mkdirSync(dirname(CACHE), { recursive: true });
writeFileSync(CACHE, JSON.stringify(cache, null, 2));

if (failures.length) {
  console.error(`audio checks failed (no manifest written):\n${failures.join('\n')}`);
  process.exit(1);
}
writeFileSync(join(PUBLIC, 'audio/manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
const total = manifest.reduce((t, m) => t + m.durationSec, 0);
console.log(`${engine.id}: ${manifest.length} clips (${rendered} rendered in ${Math.round((Date.now() - t0) / 1000)} s), ${Math.round(total)} s of audio, LUFS ${Math.min(...manifest.map((m) => m.integratedLufs))}..${Math.max(...manifest.map((m) => m.integratedLufs))}`);
