// Offline audio pipeline (Req 6, voice-mcp R4, R9): Line_Catalog -> TTS -> mastering -> gate -> atomic commit.
// usage:
//   node tools/build-audio.ts [--engine zonos3|piper|fake] [--force]       render every Pending_Line (system lines included)
//   node tools/build-audio.ts --engine zonos3|fake --line <Line_Id>         render one Line, one JSON line on stdout
//   node tools/build-audio.ts --backfill-keys                               set renderKey on Manifest entries, no render
// Paths are relative to the working folder (the Repository_Root). Default engine: zonos3 if the local server answers, else piper.
// With the `fake` engine (tests) the render key is computed as for zonos3, so a fake render counts as up to date.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseWorld, serializeWorld } from '../src/engine/serialize.ts';
import { checkClip } from '../src/engine/clip-checks.ts';
import { clipFile, collectClips } from '../src/engine/assets.ts';
import type { CastEntry, Line, ManifestEntry, SystemLinesFile } from '../src/engine/types.ts';
import { FakeEngine, PiperEngine, TtsAuthError, Zonos3Engine, type TtsEngine } from './tts/engine.ts';
import { master, measureDuration, measureLufs, renderKey, requireTools } from './audio-measure.ts';
import { WORLD_FILES, catalog, hostVoice, pendingReason, readCast, validateCatalog } from './line-catalog.ts';

const args = process.argv.slice(2);
const flag = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const force = args.includes('--force');
const backfill = args.includes('--backfill-keys');
const lineId = flag('--line');
const lineMode = args.includes('--line');
const root = process.cwd();
const P = (...s: string[]) => join(root, ...s);
const MANIFEST = P('public/audio/manifest.json');
const CACHE = P('audio-cache/index.json');
const SYSTEM = P('story/system-lines.json');

type Code = 'gate_failed' | 'auth' | 'server_down' | 'catalog_invalid' | 'failed';
class GateError extends Error {
  reasons: string[];
  constructor(reasons: string[]) { super(reasons.join('; ')); this.reasons = reasons; }
}
const short = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').slice(0, 200);

/** Report a fatal problem and exit. In --line mode the only stdout is the one JSON line. */
function die(code: Code, reasons: string[], exitCode = 1): never {
  if (lineMode) console.log(JSON.stringify({ ok: false, code, reasons }));
  else console.error(`${code}:\n${reasons.join('\n')}`);
  process.exit(exitCode);
}

// --- temp folders and SIGTERM -------------------------------------------------------------------------------------
const tempDirs = new Set<string>();
const cleanTemps = () => { for (const d of tempDirs) rmSync(d, { recursive: true, force: true }); tempDirs.clear(); };
let terminated = false;
let committing = false;
process.on('SIGTERM', () => {
  terminated = true;
  if (!committing) { cleanTemps(); process.exit(143); } // during a commit the loop below rolls back, then exits
});

// --- atomic commit ------------------------------------------------------------------------------------------------
interface Step { target: string; src?: string; data?: string }

/**
 * All or nothing. Each new file goes to a sibling `.tmp`, each existing target is copied to a sibling `.prev`.
 * Then `.tmp` is renamed over the target in the given order. On any failure (or SIGTERM) the `.prev` files are
 * renamed back and new targets without a previous version are removed.
 * BUILD_AUDIO_FAIL_AT=<n> forces a failure before rename n (tests only).
 */
async function commit(steps: Step[]): Promise<void> {
  committing = true;
  const done: { target: string; tmp: string; prev: string | null; renamed: boolean }[] = [];
  try {
    for (const s of steps) {
      mkdirSync(dirname(s.target), { recursive: true });
      const d = { target: s.target, tmp: `${s.target}.tmp`, prev: null as string | null, renamed: false };
      done.push(d);
      if (s.src !== undefined) copyFileSync(s.src, d.tmp); else writeFileSync(d.tmp, s.data ?? '');
      if (existsSync(s.target)) { copyFileSync(s.target, `${s.target}.prev`); d.prev = `${s.target}.prev`; }
    }
    const failAt = Number(process.env.BUILD_AUDIO_FAIL_AT ?? -1);
    for (const [i, d] of done.entries()) {
      if (terminated) throw new Error('terminated');
      if (i === failAt) throw new Error(`forced failure at commit step ${i}`);
      renameSync(d.tmp, d.target);
      d.renamed = true;
      await new Promise((r) => setImmediate(r)); // lets a SIGTERM handler run between steps
    }
    for (const d of done) if (d.prev) rmSync(d.prev, { force: true });
  } catch (e) {
    for (const d of done.reverse()) {
      rmSync(d.tmp, { force: true });
      if (d.renamed) {
        if (d.prev) renameSync(d.prev, d.target); else rmSync(d.target, { force: true });
      } else if (d.prev) rmSync(d.prev, { force: true });
    }
    cleanTemps();
    if (terminated) process.exit(143);
    throw e;
  } finally {
    committing = false;
  }
}

// --- JSON stores --------------------------------------------------------------------------------------------------
function loadManifest(): ManifestEntry[] {
  if (!existsSync(MANIFEST)) return [];
  const v: unknown = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  if (!Array.isArray(v)) throw new Error('public/audio/manifest.json is not a list; refusing to overwrite it');
  return v as ManifestEntry[];
}
function loadCache(): Record<string, string> {
  try { return JSON.parse(readFileSync(CACHE, 'utf8')) as Record<string, string>; } catch { return {}; }
}
const sortedKeys = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** New text of the file that records the duration of `line`: its world JSON, or story/system-lines.json. */
function durationFiles(line: Line, durationSec: number): { target: string; data: string }[] {
  if (line.kind === 'world_clip') {
    // The ref prefix is not always a world id (the shared `station/` bulletin clips live in several worlds): search them all.
    const out: { target: string; data: string }[] = [];
    for (const rel of WORLD_FILES) {
      const world = parseWorld(readFileSync(P(rel), 'utf8'));
      let hit = false;
      for (const j of collectClips(world)) if (j.ref === line.id && j.asset) { j.asset.durationSec = durationSec; hit = true; }
      if (hit) out.push({ target: P(rel), data: serializeWorld(world) + '\n' });
    }
    if (!out.length) throw new Error(`${line.id} is not an asset of any world file`);
    return out;
  }
  const sys = JSON.parse(readFileSync(SYSTEM, 'utf8')) as SystemLinesFile & { durationSec?: Record<string, number> };
  sys.durationSec = sortedKeys({ ...(sys.durationSec ?? {}), [line.id]: durationSec });
  return [{ target: SYSTEM, data: JSON.stringify(sys, null, 2) + '\n' }];
}

// --- one line -----------------------------------------------------------------------------------------------------
interface Staged { entry: ManifestEntry; mp3: string; dir: string }

/** Synthesize, master, measure and check in an OS temp folder. Throws GateError; the folder is removed on failure. */
async function renderOne(line: Line, voice: CastEntry, keyEngine: string, engine: TtsEngine): Promise<Staged> {
  const dir = mkdtempSync(join(tmpdir(), 'deadair-'));
  tempDirs.add(dir);
  try {
    const wav = join(dir, 'line.wav');
    const mp3 = join(dir, 'line.mp3');
    await engine.synthesize(line.text, voice, line.lang, wav);
    master(wav, mp3);
    const durationSec = Math.round(measureDuration(mp3) * 100) / 100;
    const lufs = measureLufs(mp3);
    const check = checkClip({ durationSec, lufs });
    if (!check.ok) throw new GateError(check.reasons);
    const entry: ManifestEntry = {
      ref: line.id, file: clipFile(line.id), durationSec, integratedLufs: lufs, voiceId: voice.voiceId,
      sha256: createHash('sha256').update(readFileSync(mp3)).digest('hex'),
      renderKey: renderKey(keyEngine, voice, line.text),
    };
    return { entry, mp3, dir };
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    tempDirs.delete(dir);
    throw e;
  }
}

/** Commit order: clip, manifest.json, duration file, Cache_Index. */
async function commitLine(line: Line, s: Staged): Promise<void> {
  try {
    const manifest = loadManifest();
    const at = manifest.findIndex((m) => m.ref === line.id);
    if (at >= 0) manifest[at] = s.entry; else manifest.push(s.entry);
    const cache = loadCache();
    cache[line.id] = s.entry.renderKey!;
    const dur = durationFiles(line, s.entry.durationSec);
    await commit([
      { target: join(PUBLIC_DIR, s.entry.file), src: s.mp3 },
      { target: MANIFEST, data: JSON.stringify(manifest, null, 2) + '\n' },
      ...dur,
      { target: CACHE, data: JSON.stringify(cache, null, 2) },
    ]);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
    tempDirs.delete(s.dir);
  }
}
const PUBLIC_DIR = P('public');

// --- main ---------------------------------------------------------------------------------------------------------
async function main(): Promise<void> {
  let lines: Line[];
  try { lines = catalog(root); } catch (e) { die('catalog_invalid', [`catalog cannot be loaded: ${short(e)}`], 2); }
  const issues = validateCatalog(lines);
  if (issues.length) die('catalog_invalid', issues.map((i) => `${i.id}: criterion ${i.criterion}: ${i.message}`), 2);

  const cast = readCast(root);
  const host = (lang: 'en' | 'es') => hostVoice(cast, lang);

  if (backfill) {
    const cache = loadCache();
    const manifest = loadManifest();
    let set = 0;
    const missing: string[] = [];
    for (const m of manifest) {
      if (typeof m.renderKey === 'string') continue;
      const line = lines.find((l) => l.id === m.ref);
      const voice = line && host(line.lang);
      if (line && voice && cache[m.ref] === renderKey('zonos3', voice, line.text)) { m.renderKey = cache[m.ref]; set++; } else missing.push(m.ref);
    }
    if (set) {
      writeFileSync(`${MANIFEST}.tmp`, JSON.stringify(manifest, null, 2) + '\n');
      renameSync(`${MANIFEST}.tmp`, MANIFEST);
    }
    console.log(`backfill: ${set} entries got a renderKey, ${missing.length} still without${missing.length ? `: ${missing.join(', ')}` : ''}`);
    return;
  }

  try { requireTools(); } catch (e) { die('failed', [short(e)]); }
  const thirdParty = readFileSync(P('THIRD_PARTY.md'), 'utf8');
  for (const c of cast) {
    if (c.clonesRealPerson !== false) die('failed', [`voice ${c.voiceId}: clonesRealPerson must be false`]);
    if (!thirdParty.includes(c.voiceId)) die('failed', [`voice ${c.voiceId} is missing from THIRD_PARTY.md`]);
    if (c.engine === 'zonos3' && (!c.reference || !/^Synthetic:/.test(c.referenceOrigin ?? ''))) die('failed', [`voice ${c.voiceId}: zonos3 reference must be a documented synthetic clip`]);
  }

  // Engine. --line never falls back to Piper (R9.2).
  const want = flag('--engine');
  let engine: TtsEngine;
  if (lineMode) {
    if (want !== 'zonos3' && want !== 'fake') die('failed', ['--line needs --engine zonos3']);
    if (!lineId) die('failed', ['--line needs a Line_Id']);
    if (want === 'fake') engine = new FakeEngine();
    else {
      const z = new Zonos3Engine();
      const h = await z.health();
      if (h === 'auth') die('auth', ['zonos3 authentication failed']);
      if (h !== 'ok') die('server_down', ['zonos3-server is not answering on 127.0.0.1:1919']);
      engine = z;
    }
  } else if (want === 'fake') engine = new FakeEngine();
  else if (want === 'piper') engine = new PiperEngine();
  else {
    const z = new Zonos3Engine();
    const h = await z.health();
    if (h === 'ok') engine = z;
    else if (want === 'zonos3') die(h === 'auth' ? 'auth' : 'server_down', [h === 'auth' ? 'zonos3 authentication failed' : 'zonos3-server is not answering on 127.0.0.1:1919 (see tools/zonos3/README.md)']);
    else { console.warn('zonos3-server not available: falling back to Piper'); engine = new PiperEngine(); }
  }
  const keyEngine = engine.id === 'fake' ? 'zonos3' : engine.id;
  const voiceFor = (lang: 'en' | 'es'): CastEntry => {
    const v = engine.id === 'piper' ? cast.find((c) => c.lang === lang && c.engine === 'piper') : host(lang);
    if (!v) throw new Error(`no ${engine.id === 'piper' ? 'piper' : `host-${lang}`} voice for ${lang} in story/cast.json`);
    return v;
  };

  const attempt = async (line: Line): Promise<{ ok: true; entry: ManifestEntry } | { ok: false; code: Code; reasons: string[] }> => {
    try {
      const staged = await renderOne(line, voiceFor(line.lang), keyEngine, engine);
      await commitLine(line, staged);
      return { ok: true, entry: staged.entry };
    } catch (e) {
      if (e instanceof GateError) return { ok: false, code: 'gate_failed', reasons: e.reasons };
      if (e instanceof TtsAuthError) return { ok: false, code: 'auth', reasons: ['zonos3 authentication failed'] };
      return { ok: false, code: 'failed', reasons: [short(e)] };
    }
  };

  if (lineMode) {
    const line = lines.find((l) => l.id === lineId);
    if (!line) die('failed', [`unknown Line_Id: ${String(lineId).slice(0, 128)}`]);
    const r = await attempt(line);
    if (!r.ok) die(r.code, r.reasons);
    console.log(JSON.stringify({ ok: true, entry: r.entry }));
    return;
  }

  // Full run: every Pending_Line, record failures and continue.
  const manifest0 = loadManifest();
  const pending = lines.filter((l) => {
    if (force) return true;
    const r = pendingReason(l, manifest0, host(l.lang), root);
    if (r !== 'stale' || keyEngine === 'zonos3') return r !== null;
    return manifest0.find((m) => m.ref === l.id)?.renderKey !== renderKey(keyEngine, voiceFor(l.lang), l.text);
  });
  const failures: string[] = [];
  const t0 = Date.now();
  let rendered = 0;
  for (const line of pending) {
    if (terminated) process.exit(143);
    const r = await attempt(line);
    if (r.ok) { rendered++; process.stdout.write('.'); } else failures.push(`${line.id}: ${r.code}: ${r.reasons.join('; ')}`);
  }
  process.stdout.write('\n');
  console.log(`${engine.id}: ${pending.length} pending, ${rendered} rendered in ${Math.round((Date.now() - t0) / 1000)} s, ${failures.length} failed`);
  if (failures.length) {
    console.error(`audio build failed for ${failures.length} Line(s); previous files kept:\n${failures.join('\n')}`);
    process.exit(1);
  }
}

try {
  await main();
} catch (e) {
  cleanTemps();
  die('failed', [short(e)]);
}
