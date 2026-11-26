// Example tests for the voice-mcp feature.
// Later tasks (4.4, 5.4, 6.3) append their own top-level describe blocks below.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clipFile } from '../src/engine/assets.ts';
import type { Line, ManifestEntry } from '../src/engine/types.ts';
import { renderKey } from '../tools/audio-measure.ts';
import { catalog, hostVoice, pendingReason, readCast, readManifest } from '../tools/line-catalog.ts';
import { STOP_WARNING, createRenderer, installShutdown } from '../tools/voice-mcp/lifecycle.ts';
import type { BuildResult, RenderOutcome, ServeCommand, ServeResult, TimerApi } from '../tools/voice-mcp/lifecycle.ts';
import { createServer as createMcpServer } from '../tools/voice-mcp/server.ts';
import { ENV_ALLOW_LIST, REPO_ROOT, childEnv, redact, redactTail, run as runChild } from '../tools/voice-mcp/proc.ts';
import { ENV_MAX_BYTES, parseEnv, readZonosDir } from '../tools/voice-mcp/env.ts';

describe('voice-mcp env (task 3.3)', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'voice-mcp-env-'));
    mkdirSync(join(root, 'zonos'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const writeEnv = (text: string | Buffer): void => writeFileSync(join(root, '.env.local'), text);

  function expectMissing(): void {
    const r = readZonosDir(root);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe('config_missing');
    expect(r.message).toContain('ZONOS3_DIR');
    expect(r.message).not.toContain(root);
    expect(r.message).not.toContain(tmpdir());
  }

  describe('parseEnv', () => {
    it('last duplicate wins', () => {
      expect(parseEnv('A=1\nA=2\n').get('A')).toBe('2');
    });
    it('last duplicate wins even when it is empty', () => {
      expect(parseEnv('A=1\nA=\n').get('A')).toBe('');
    });
    it('skips blank, comment and invalid lines', () => {
      const m = parseEnv('\n# note\nnoequals\n1BAD=x\nbad key=y\n=z\nGOOD=ok\n');
      expect([...m.entries()]).toEqual([['GOOD', 'ok']]);
    });
    it('reads CRLF without carrying the CR into values', () => {
      const m = parseEnv('A=1\r\nB="two"\r\n');
      expect(m.get('A')).toBe('1');
      expect(m.get('B')).toBe('two');
    });
  });

  describe('readZonosDir', () => {
    it('resolves an absolute folder', () => {
      writeEnv(`ZONOS3_DIR=${join(root, 'zonos')}\n`);
      expect(readZonosDir(root)).toEqual({ ok: true, dir: join(root, 'zonos') });
    });
    it('resolves a relative value against the root', () => {
      writeEnv('ZONOS3_DIR=zonos\n');
      expect(readZonosDir(root)).toEqual({ ok: true, dir: join(root, 'zonos') });
    });
    it('uses the last duplicate key', () => {
      writeEnv('ZONOS3_DIR=nope\r\nZONOS3_DIR=zonos\r\n');
      expect(readZonosDir(root)).toEqual({ ok: true, dir: join(root, 'zonos') });
    });
    it('config_missing when the last duplicate is empty', () => {
      writeEnv('ZONOS3_DIR=zonos\nZONOS3_DIR=\n');
      expectMissing();
    });
    it('config_missing when the file is missing', () => {
      expectMissing();
    });
    it('config_missing when the file is unreadable', () => {
      // A folder named .env.local cannot be read as a file (works even as root).
      mkdirSync(join(root, '.env.local'));
      expectMissing();
    });
    it('config_missing when the file is over 65,536 bytes', () => {
      const pad = '#'.repeat(ENV_MAX_BYTES);
      writeEnv(`${pad}\nZONOS3_DIR=zonos\n`);
      expectMissing();
    });
    it('accepts a file of exactly 65,536 bytes', () => {
      const tail = 'ZONOS3_DIR=zonos\n';
      writeEnv(`${'#'.repeat(ENV_MAX_BYTES - tail.length - 1)}\n${tail}`);
      expect(readZonosDir(root).ok).toBe(true);
    });
    it('config_missing when the key is absent', () => {
      writeEnv('OTHER=1\n');
      expectMissing();
    });
    it('config_missing when the value is empty', () => {
      writeEnv('ZONOS3_DIR=\n');
      expectMissing();
    });
    it('config_missing when the value is not a folder', () => {
      writeFileSync(join(root, 'afile'), 'x');
      writeEnv('ZONOS3_DIR=afile\n');
      expectMissing();
      writeEnv('ZONOS3_DIR=does-not-exist\n');
      expectMissing();
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 4.4: build-audio on a temp copy of the fixtures, with the fake engine. The real repo files are never touched:
// the tool file is the real one, but it resolves every path from the working folder (the temp copy).
// The fake engine's very short clips (text under about 10 characters) fail the mastering step, so the lines used for
// successful renders have longer texts.
// ---------------------------------------------------------------------------------------------------------------------
const REPO = resolve(import.meta.dirname, '..');
const BUILD = join(REPO, 'tools/build-audio.ts');

interface Run { code: number | null; stdout: string; stderr: string }

/**
 * Copy of `env` without the editor's debugger auto-attach variables. Under an editor terminal they make every child
 * node process try to attach to the debugger, which can hang a test until its timeout.
 */
function withoutDebugEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const copy: Record<string, string | undefined> = { ...env };
  delete copy.NODE_OPTIONS;
  delete copy.VSCODE_INSPECTOR_OPTIONS;
  return copy;
}

function run(cwd: string, args: string[], env: Record<string, string> = {}, nodeArgs: string[] = []): Promise<Run> {
  return new Promise((done, fail) => {
    const childEnv: Record<string, string | undefined> = { ...withoutDebugEnv(process.env), ZONOS3_ACCESS_TOKEN: '', ZONOS3_URL: 'http://127.0.0.1:9', ...env };
    if (!('BUILD_AUDIO_FAIL_AT' in env)) delete childEnv.BUILD_AUDIO_FAIL_AT; // an empty value would count as step 0
    const child = spawn(process.execPath, [...nodeArgs, BUILD, ...args], {
      cwd,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString(); });
    child.on('error', fail);
    child.on('close', (code) => done({ code, stdout, stderr }));
  });
}
const lastJson = (r: Run): Record<string, unknown> => JSON.parse(r.stdout.trim().split('\n').pop()!) as Record<string, unknown>;

/** Path of `p` relative to `root`, with forward slashes on every platform. */
const relPosix = (root: string, p: string): string => relative(root, p).split(sep).join('/');

/** Relative path (forward slashes) -> sha1 of every file under `root`. Compares two states of the temp copy. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(relPosix(root, p), createHash('sha1').update(readFileSync(p)).digest('hex'));
    }
  };
  walk(root);
  return out;
}
const changedPaths = (a: Map<string, string>, b: Map<string, string>): string[] =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

const jsonText = (v: unknown, nl = true): string => JSON.stringify(v, null, 2) + (nl ? '\n' : '');
const readManifestFile = (root: string): ManifestEntry[] => JSON.parse(readFileSync(join(root, 'public/audio/manifest.json'), 'utf8')) as ManifestEntry[];

describe('voice-mcp build-audio (task 4.4)', { timeout: 30_000 }, () => {
  let root: string;
  let lines: Line[];
  const byId = (id: string): Line => lines.find((l) => l.id === id)!;
  // Long enough for the fake engine to pass mastering and the gate.
  const WORLD_LINE = 'station/bulletin_intro/en'; // shared by tower.json and booth.json
  const WORLD_LINE_2 = 'station/bulletin_intro/es';
  const SYS_LINE = 'sys/bulletin_stinger/es'; // its duration goes to story/system-lines.json
  const SHORT_LINE = 'sys/num/one/en'; // 4 characters: the fake engine's clip fails mastering

  const entryFor = (line: Line, over: Partial<ManifestEntry> = {}): ManifestEntry => {
    const host = hostVoice(readCast(root), line.lang)!;
    return { ref: line.id, file: clipFile(line.id), durationSec: 5, integratedLufs: -16, voiceId: host.voiceId, sha256: 'a'.repeat(64), renderKey: renderKey('zonos3', host, line.text), ...over };
  };
  /** Manifest, Cache_Index and dummy clips for every Line except `omit` (those are Pending_Lines). */
  function seed(omit: string[] = [], withKeys = true): void {
    const manifest: ManifestEntry[] = [];
    const cache: Record<string, string> = {};
    for (const l of lines) {
      if (omit.includes(l.id)) continue;
      const e = entryFor(l);
      if (!withKeys) delete e.renderKey;
      manifest.push(e);
      cache[l.id] = renderKey('zonos3', hostVoice(readCast(root), l.lang)!, l.text);
      const f = join(root, 'public', e.file);
      mkdirSync(dirname(f), { recursive: true });
      writeFileSync(f, `dummy ${l.id}`);
    }
    writeFileSync(join(root, 'public/audio/manifest.json'), jsonText(manifest));
    writeFileSync(join(root, 'audio-cache/index.json'), jsonText(cache, false));
  }
  const clipPath = (id: string): string => join(root, 'public', clipFile(id));

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'voice-mcp-build-'));
    mkdirSync(join(root, 'story/voices'), { recursive: true });
    mkdirSync(join(root, 'public/audio'), { recursive: true });
    mkdirSync(join(root, 'audio-cache'), { recursive: true });
    for (const f of ['tower', 'maze', 'booth', 'cast', 'system-lines']) copyFileSync(join(REPO, `story/${f}.json`), join(root, `story/${f}.json`));
    copyFileSync(join(REPO, 'THIRD_PARTY.md'), join(root, 'THIRD_PARTY.md'));
    for (const f of ['host_en', 'host_es']) writeFileSync(join(root, `story/voices/${f}.wav`), 'dummy reference');
    lines = catalog(root);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  describe('--line', () => {
    it('changes only that Line: other Manifest entries stay byte for byte', async () => {
      seed([], true);
      // Make the target's entry stale so the render replaces it in place.
      const m0 = readManifestFile(root);
      const at = m0.findIndex((e) => e.ref === SYS_LINE);
      m0[at] = { ...m0[at]!, sha256: '0'.repeat(64), renderKey: 'old' };
      writeFileSync(join(root, 'public/audio/manifest.json'), jsonText(m0));
      const cachePath = join(root, 'audio-cache/index.json');
      const cache0 = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, string>;
      writeFileSync(cachePath, jsonText({ ...cache0, [SYS_LINE]: 'old' }, false));
      const before = snapshot(root);

      const r = await run(root, ['--engine', 'fake', '--line', SYS_LINE]);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(r.stdout.trim().split('\n')).toHaveLength(1);
      const out = lastJson(r) as { ok: boolean; entry: ManifestEntry };
      expect(out.ok).toBe(true);
      expect(out.entry.ref).toBe(SYS_LINE);

      const after = snapshot(root);
      expect(changedPaths(before, after)).toEqual(
        ['audio-cache/index.json', 'public/audio/manifest.json', 'public/audio/sys/bulletin_stinger.es.mp3', 'story/system-lines.json'],
      );
      const m1 = readManifestFile(root);
      expect(m1).toHaveLength(m0.length);
      for (const [i, e] of m1.entries()) {
        if (i === at) expect(e).toEqual(out.entry);
        else expect(JSON.stringify(e)).toBe(JSON.stringify(m0[i]));
      }
      const cache = JSON.parse(readFileSync(join(root, 'audio-cache/index.json'), 'utf8')) as Record<string, string>;
      expect(cache[SYS_LINE]).toBe(out.entry.renderKey);
      const sys = JSON.parse(readFileSync(join(root, 'story/system-lines.json'), 'utf8')) as { durationSec: Record<string, number> };
      expect(sys.durationSec[SYS_LINE]).toBe(out.entry.durationSec);
    });

    it('appends a new entry at the end of the Manifest with its renderKey', async () => {
      seed([WORLD_LINE]);
      const m0 = readManifestFile(root);
      const r = await run(root, ['--engine', 'fake', '--line', WORLD_LINE]);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      const m1 = readManifestFile(root);
      expect(m1).toHaveLength(m0.length + 1);
      expect(m1.slice(0, -1).map((e) => JSON.stringify(e))).toEqual(m0.map((e) => JSON.stringify(e)));
      expect(m1.at(-1)!.ref).toBe(WORLD_LINE);
      expect(existsSync(clipPath(WORLD_LINE))).toBe(true);
      // The fake engine computes the ZONOS3 key, so the clip counts as up to date.
      expect(m1.at(-1)!.renderKey).toBe(renderKey('zonos3', hostVoice(readCast(root), 'en')!, byId(WORLD_LINE).text));
    });

    it('commit order: clip, manifest.json, duration file, Cache_Index', async () => {
      seed([SYS_LINE]);
      const hook = join(root, 'rename-log.mjs');
      const log = join(root, 'rename.log');
      // Preload that records every renameSync call of the child process.
      writeFileSync(hook, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const rename = fs.renameSync;
const append = fs.appendFileSync;
fs.renameSync = (a, b) => { append(${JSON.stringify(log)}, a + '>' + b + '\\n'); return rename(a, b); };
syncBuiltinESMExports();
`);
      // --import takes a URL: a bare Windows absolute path (C:\...) is read as scheme "c:".
      const r = await run(root, ['--engine', 'fake', '--line', SYS_LINE], {}, ['--import', pathToFileURL(hook).href]);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      const targets = readFileSync(log, 'utf8').trim().split('\n')
        .filter((l) => l.split('>')[0]!.endsWith('.tmp'))
        .map((l) => relPosix(root, l.split('>')[1]!));
      expect(targets).toEqual(['public/audio/sys/bulletin_stinger.es.mp3', 'public/audio/manifest.json', 'story/system-lines.json', 'audio-cache/index.json']);
    });

    // A forced failure before commit step N (0 clip, 1 manifest, 2 duration file, 3 Cache_Index) leaves every file as it was.
    for (const existing of [false, true]) {
      for (const step of [0, 1, 2, 3]) {
        it(`rolls back on a forced failure at commit step ${step} (${existing ? 'existing' : 'new'} Line)`, async () => {
          seed(existing ? [] : [SYS_LINE]);
          const before = snapshot(root);
          const r = await run(root, ['--engine', 'fake', '--line', SYS_LINE], { BUILD_AUDIO_FAIL_AT: String(step) });
          expect(r.code).toBe(1);
          const out = lastJson(r);
          expect(out.ok).toBe(false);
          expect(out.code).toBe('failed');
          expect(changedPaths(before, snapshot(root))).toEqual([]); // no changed file, no .tmp, no .prev left
        });
      }
    }

    it('a world clip shared by two worlds has five commit steps and rolls back at every one', async () => {
      seed([WORLD_LINE]);
      const before = snapshot(root);
      for (const step of [0, 1, 2, 3, 4]) {
        const r = await run(root, ['--engine', 'fake', '--line', WORLD_LINE], { BUILD_AUDIO_FAIL_AT: String(step) });
        expect(r.code).toBe(1);
        expect(changedPaths(before, snapshot(root))).toEqual([]);
      }
    });

    it('a gate failure leaves no file in public/audio', async () => {
      seed([WORLD_LINE]);
      // The duration read (ffprobe format=duration) reports 95 s, over the 90 s limit. A preload in the child replaces
      // only that call, so it works on every platform (a fake `ffprobe` shell script on PATH cannot run on Windows).
      const hook = join(root, 'ffprobe-95.mjs');
      writeFileSync(hook, `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const execFileSync = cp.execFileSync;
cp.execFileSync = (file, args, ...rest) =>
  file === 'ffprobe' && Array.isArray(args) && args.includes('format=duration') ? '95\\n' : execFileSync(file, args, ...rest);
syncBuiltinESMExports();
`);
      const before = snapshot(root);
      const r = await run(root, ['--engine', 'fake', '--line', WORLD_LINE], {}, ['--import', pathToFileURL(hook).href]);
      expect(r.code).toBe(1);
      const out = lastJson(r) as { ok: boolean; code: string; reasons: string[] };
      expect(out.ok).toBe(false);
      expect(out.code).toBe('gate_failed');
      expect(out.reasons.join(' ')).toContain('90');
      expect(existsSync(clipPath(WORLD_LINE))).toBe(false);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });
  });

  describe('catalog validation', () => {
    it('an invalid catalog exits 2, names the Line and changes no file', async () => {
      seed([SYS_LINE]);
      const sysPath = join(root, 'story/system-lines.json');
      const sys = JSON.parse(readFileSync(sysPath, 'utf8')) as { lines: { key: string; text: Record<string, string> }[] };
      sys.lines.find((l) => l.key === 'sys/bulletin_stinger')!.text.es = ''; // criterion 2: empty text
      writeFileSync(sysPath, jsonText(sys));
      const before = snapshot(root);

      const full = await run(root, ['--engine', 'fake']);
      expect(full.code).toBe(2);
      expect(full.stderr).toContain('catalog_invalid');
      expect(full.stderr).toContain(SYS_LINE);

      const one = await run(root, ['--engine', 'fake', '--line', WORLD_LINE]);
      expect(one.code).toBe(2);
      expect(lastJson(one)).toMatchObject({ ok: false, code: 'catalog_invalid' });
      expect(JSON.stringify(lastJson(one).reasons)).toContain(SYS_LINE);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });
  });

  describe('full run', () => {
    it('renders every Pending_Line and leaves up-to-date Lines alone', async () => {
      seed([WORLD_LINE, WORLD_LINE_2, SYS_LINE]);
      const before = snapshot(root);
      const m0 = readManifestFile(root);
      const r = await run(root, ['--engine', 'fake']);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain('3 pending, 3 rendered');
      const m1 = readManifestFile(root);
      expect(m1.map((e) => e.ref)).toEqual([...m0.map((e) => e.ref), WORLD_LINE, WORLD_LINE_2, SYS_LINE]);
      expect(m1.slice(0, m0.length).map((e) => JSON.stringify(e))).toEqual(m0.map((e) => JSON.stringify(e)));
      const clips = changedPaths(before, snapshot(root)).filter((p) => p.endsWith('.mp3'));
      expect(clips).toHaveLength(3);
    });

    it('continues after a failed Line, names it, exits 1 and keeps the other results', async () => {
      seed([SHORT_LINE, WORLD_LINE, SYS_LINE]);
      const r = await run(root, ['--engine', 'fake']);
      expect(r.code).toBe(1);
      expect(r.stdout).toContain('3 pending, 2 rendered');
      expect(r.stderr).toContain(SHORT_LINE);
      expect(r.stderr).not.toContain(WORLD_LINE);
      const refs = readManifestFile(root).map((e) => e.ref);
      expect(refs).toContain(WORLD_LINE);
      expect(refs).toContain(SYS_LINE);
      expect(refs).not.toContain(SHORT_LINE);
      expect(existsSync(clipPath(SHORT_LINE))).toBe(false);
      expect(existsSync(clipPath(WORLD_LINE))).toBe(true);
    });

    it('a forced commit failure on every Line is recorded per Line and leaves all files unchanged', async () => {
      seed([WORLD_LINE, SYS_LINE]);
      const before = snapshot(root);
      const r = await run(root, ['--engine', 'fake'], { BUILD_AUDIO_FAIL_AT: '2' });
      expect(r.code).toBe(1);
      expect(r.stderr).toContain(WORLD_LINE);
      expect(r.stderr).toContain(SYS_LINE);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });
  });

  describe('--backfill-keys', () => {
    it('sets renderKey from the Cache_Index without rendering', async () => {
      seed([], false);
      // One entry has no matching Cache_Index key: it must stay without a key.
      const cachePath = join(root, 'audio-cache/index.json');
      const cache = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, string>;
      cache[WORLD_LINE] = 'not-the-key';
      writeFileSync(cachePath, jsonText(cache, false));
      const before = snapshot(root);
      const r = await run(root, ['--backfill-keys']);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      expect(r.stdout).toContain(`${lines.length - 1} entries got a renderKey, 1 still without: ${WORLD_LINE}`);
      expect(changedPaths(before, snapshot(root))).toEqual(['public/audio/manifest.json']); // no clip, no cache, no world file
      for (const e of readManifestFile(root)) {
        if (e.ref === WORLD_LINE) expect(e.renderKey).toBeUndefined();
        else expect(e.renderKey).toBe(renderKey('zonos3', hostVoice(readCast(root), byId(e.ref).lang)!, byId(e.ref).text));
      }
    });
  });

  describe('authentication', () => {
    let server: Server | undefined;
    afterEach(() => {
      server?.close();
      server = undefined;
    });
    const listen = (handler: (url: string) => number): Promise<string> =>
      new Promise((ok) => {
        server = createServer((req, res) => {
          res.writeHead(handler(req.url ?? '')).end();
        }).listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(server!.address() as { port: number }).port}`));
      });

    it('a 401 on the health check gives code "auth" and changes no file', async () => {
      seed([WORLD_LINE]);
      const url = await listen(() => 401);
      const before = snapshot(root);
      const r = await run(root, ['--engine', 'zonos3', '--line', WORLD_LINE], { ZONOS3_URL: url });
      expect(r.code).toBe(1);
      expect(lastJson(r)).toMatchObject({ ok: false, code: 'auth' });
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });

    it('a 401 on synthesis gives code "auth", leaks no token and changes no file', async () => {
      seed([WORLD_LINE]);
      const url = await listen((u) => (u.includes('capabilities') ? 200 : 401));
      const before = snapshot(root);
      const r = await run(root, ['--engine', 'zonos3', '--line', WORLD_LINE], { ZONOS3_URL: url, ZONOS3_ACCESS_TOKEN: 'stale-test-token' });
      expect(r.code).toBe(1);
      expect(lastJson(r)).toMatchObject({ ok: false, code: 'auth' });
      expect(r.stdout + r.stderr).not.toContain('stale-test-token');
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 5.4: the Voice_MCP_Server core. Protocol examples run against a spawned `node tools/voice-mcp/server.ts`;
// list_lines and measure run in process on a temp copy of the fixtures (createServer({ root })). No GPU, no network.
// ---------------------------------------------------------------------------------------------------------------------
type Reply = { id: unknown; result?: Record<string, unknown>; error?: { code: number; message: string } };

const SERVER = join(REPO, 'tools/voice-mcp/server.ts');
const rpc = (id: number | string, method: string, params?: unknown): string => JSON.stringify({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
const callTool = (id: number, name: string, args: unknown): string => rpc(id, 'tools/call', { name, arguments: args });

/** Spawns the real server, writes `input`, closes stdin and returns every reply line once the server has answered all. */
function session(cwd: string, input: (string | Buffer)[], serverFile: string = SERVER): Promise<{ replies: Reply[]; stdout: string; ms: number }> {
  return new Promise((done, fail) => {
    const t0 = Date.now();
    const child = spawn(process.execPath, [serverFile], { cwd, env: withoutDebugEnv({ PATH: process.env.PATH ?? '' }), stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.on('data', (d: Buffer) => { stdout += d.toString(); });
    child.on('error', fail);
    child.on('close', () => {
      const replies = stdout.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Reply);
      done({ replies, stdout, ms: Date.now() - t0 });
    });
    child.stdin.on('error', () => {});
    for (const i of input) child.stdin.write(i);
    child.stdin.end();
  });
}
const byId = (replies: Reply[], id: unknown): Reply => replies.find((r) => r.id === id)!;
const toolBody = (r: Reply): Record<string, unknown> => r.result!.structuredContent as Record<string, unknown>;

describe('voice-mcp server (task 5.4)', { timeout: 30_000 }, () => {
  const temps: string[] = [];
  const tempDir = (name: string): string => {
    const d = mkdtempSync(join(tmpdir(), `voice-mcp-${name}-`));
    temps.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  describe('JSON-RPC', () => {
    it('echoes each supported protocol version and falls back to the newest for an unknown one', async () => {
      const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
      const input = [
        ...versions.map((v, i) => `${rpc(i + 1, 'initialize', { protocolVersion: v, capabilities: {}, clientInfo: { name: 't', version: '1' } })}\n`),
        `${rpc(10, 'initialize', { protocolVersion: '2099-01-01' })}\n`,
        `${rpc(11, 'initialize', {})}\n`,
      ];
      const { replies } = await session(REPO, input);
      versions.forEach((v, i) => {
        expect(byId(replies, i + 1).result!.protocolVersion).toBe(v);
      });
      expect(byId(replies, 10).result!.protocolVersion).toBe('2025-11-25');
      expect(byId(replies, 11).result!.protocolVersion).toBe('2025-11-25');
      expect(byId(replies, 1).result!.serverInfo).toEqual({ name: 'dead-air-voice', version: '0.1.0' });
    });

    it('sends no reply to notifications; errors and requests are answered, one JSON object per line', async () => {
      const input = [
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
        '{"jsonrpc":"2.0","method":"unknown/notification"}\n',
        '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":9}}\n',
        `${rpc(1, 'ping')}\n`,
      ];
      const { replies, stdout } = await session(REPO, input);
      expect(replies).toHaveLength(1);
      expect(replies[0]).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
      expect(stdout.endsWith('\n')).toBe(true);
    });

    it('answers -32700, -32600, -32601 and -32602 with the right ids', async () => {
      const input = [
        'this is not json\n',
        `${JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }])}\n`,
        `${rpc(2, 'no/such/method')}\n`,
        `${callTool(3, 'list_lines', { foo: 1 })}\n`,
        `${callTool(4, 'list_lines', { lang: 'fr' })}\n`,
        `${callTool(5, 'measure', { id: 'not a valid id', extra: true })}\n`, // unknown argument comes before the id check
        `${callTool(6, 'no_such_tool', {})}\n`,
        `${rpc(7, 'ping')}\n`,
      ];
      const { replies } = await session(REPO, input);
      const parse = replies.find((r) => r.error?.code === -32700)!;
      expect(parse.id).toBeNull();
      const batch = replies.find((r) => r.error?.code === -32600)!;
      expect(batch.id).toBeNull();
      expect(byId(replies, 2).error!.code).toBe(-32601);
      expect(byId(replies, 3).error!.code).toBe(-32602);
      expect(byId(replies, 3).error!.message).toContain('foo');
      expect(byId(replies, 4).error!.code).toBe(-32602);
      expect(byId(replies, 5).error!.code).toBe(-32602);
      expect(byId(replies, 5).error!.message).toContain('extra');
      expect(byId(replies, 6).error!.code).toBe(-32602);
      expect(byId(replies, 7).result).toEqual({});
      for (const r of replies) expect(r.error?.message.length ?? 0).toBeLessThanOrEqual(200);
    });

    it('rejects a line over 1 MiB with -32600, skips it and keeps serving', async () => {
      const big = Buffer.concat([Buffer.from('{"jsonrpc":"2.0","id":1,"method":"ping","params":"'), Buffer.alloc(1024 * 1024 + 16, 0x78), Buffer.from('"}\n')]);
      const { replies } = await session(REPO, [big, `${rpc(2, 'ping')}\n`]);
      expect(replies).toHaveLength(2);
      const over = replies.find((r) => r.error)!;
      expect(over.error!.code).toBe(-32600);
      expect(over.id).toBeNull();
      expect(byId(replies, 2).result).toEqual({});
      expect(replies.find((r) => r.id === 1)).toBeUndefined();
    });

    it('accepts a line of exactly 1 MiB', async () => {
      const head = '{"jsonrpc":"2.0","id":1,"method":"ping","params":{"pad":"';
      const tail = '"}}';
      const pad = 'x'.repeat(1024 * 1024 - head.length - tail.length);
      const { replies } = await session(REPO, [`${head}${pad}${tail}\n`]);
      expect(replies).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
    });

    it('lists exactly three tools with input schemas that refuse extra arguments', async () => {
      const { replies } = await session(REPO, [`${rpc(1, 'tools/list')}\n`]);
      const tools = byId(replies, 1).result!.tools as { name: string; inputSchema: { additionalProperties: boolean }; annotations: { readOnlyHint: boolean } }[];
      expect(tools.map((t) => t.name)).toEqual(['list_lines', 'measure', 'render_line']);
      expect(tools.map((t) => t.annotations.readOnlyHint)).toEqual([true, true, false]);
      for (const t of tools) expect(t.inputSchema.additionalProperties).toBe(false);
    });
  });

  describe('working folder and .env.local', () => {
    const listAll = async (cwd: string, file?: string): Promise<{ lines: unknown; ms: number; tools: string[] }> => {
      const { replies, ms } = await session(cwd, [`${rpc(1, 'tools/list')}\n`, `${callTool(2, 'list_lines', { lang: 'all' })}\n`], file);
      const tools = (byId(replies, 1).result!.tools as { name: string }[]).map((t) => t.name);
      return { lines: toolBody(byId(replies, 2)).lines, ms, tools };
    };

    it('from another folder with no .env.local: tools/list within 10 s and the same list_lines as from the Repository_Root', async () => {
      const other = tempDir('cwd');
      const here = await listAll(REPO);
      const there = await listAll(other, SERVER);
      expect(there.ms).toBeLessThan(10_000);
      expect(there.tools).toEqual(['list_lines', 'measure', 'render_line']);
      expect(there.lines).toEqual(here.lines);
      // Checked against the catalog itself, so it holds whether 0 or 130 system lines are rendered.
      const manifest = readManifest(REPO);
      const pending = catalog(REPO).filter((l) => pendingReason(l, manifest, hostVoice(readCast(REPO), l.lang), REPO) !== null);
      expect((here.lines as unknown[]).length).toBe(pending.length);
    });

    it('a repository copy gives the same list_lines with and without .env.local', async () => {
      const clone = tempDir('clone');
      cpSync(join(REPO, 'tools'), join(clone, 'tools'), {
        recursive: true,
        filter: (src) => !/[\\/](voices|spike|e2e|node_modules|\.venv[^\\/]*)([\\/]|$)/.test(relative(REPO, src)),
      });
      for (const d of ['src', 'story', 'public/audio']) cpSync(join(REPO, d), join(clone, d), { recursive: true });
      for (const f of ['package.json', 'THIRD_PARTY.md']) copyFileSync(join(REPO, f), join(clone, f));
      const cloneServer = join(clone, 'tools/voice-mcp/server.ts');
      const without = await listAll(tempDir('cwd2'), cloneServer);
      writeFileSync(join(clone, '.env.local'), `ZONOS3_DIR=${join(clone, 'story')}\n`);
      const withEnv = await listAll(tempDir('cwd3'), cloneServer);
      expect(withEnv.lines).toEqual(without.lines);
      expect(without.lines).toEqual((await listAll(REPO)).lines);
      expect(withEnv.ms).toBeLessThan(10_000);
    });
  });

  describe('redaction (proc.ts)', () => {
    it('replaces overlapping Secret_Values, longest first', () => {
      const secrets = { literals: ['/srv/zonos', '/srv/zonos/venv', '/srv'], words: [] };
      expect(redact('at /srv/zonos/venv/bin and /srv/zonos and /srv/x', secrets)).toBe('at ***/bin and *** and ***/x');
      expect(redact('ab abc', { literals: ['ab', 'abc'], words: [] })).toBe('*** ***');
      expect(redact('nothing here', secrets)).toBe('nothing here');
    });

    it('treats the user name as a whole word only', () => {
      const secrets = { literals: [], words: ['ana'] };
      expect(redact('ana, ana. banana ana_x xana ana9 /home/ana/x "ana"', secrets)).toBe('***, ***. banana ana_x xana ana9 /home/***/x "***"'); // hygiene-allow: fake user name "ana", a redaction fixture
    });

    it('keeps the last 2,000 characters after redaction', () => {
      const secrets = { literals: ['SECRET'], words: [] };
      const text = `${'a'.repeat(3000)}SECRET${'b'.repeat(1990)}`;
      const out = redactTail(text, secrets);
      expect(out).toHaveLength(2000);
      expect(out.endsWith('b'.repeat(1990))).toBe(true);
      expect(out).not.toContain('SECRET');
      expect(out).toContain('***');
      // A secret cut by the 2,000-character window never shows its second half.
      expect(redactTail(`SECRET${'c'.repeat(1997)}`, secrets)).toHaveLength(2000);
      expect(redactTail(`${'d'.repeat(10)}`, secrets)).toBe('d'.repeat(10));
    });

    it('redacts a secret split across two output chunks and keeps the 2,000-character tail', async () => {
      const dir = '/zz-secret-folder/dir-value-123';
      const script = `
        const s = ${JSON.stringify(dir)};
        process.stdout.write('before ' + s.slice(0, 14));
        setTimeout(() => { process.stdout.write(s.slice(14) + ' after\\n'); process.stderr.write('e'.repeat(5000)); }, 150);`;
      const r = await runChild(process.execPath, ['-e', script], { zonos3Dir: dir, timeoutMs: 10_000 });
      expect(r.code).toBe(0);
      expect(r.stdout).toContain(dir); // raw capture keeps it, the caller only ever sees `output`
      expect(r.output).not.toContain(dir);
      expect(r.output).not.toContain('secret-folder');
      expect(r.output).toHaveLength(2000);
      const r2 = await runChild(process.execPath, ['-e', script.replace("'e'.repeat(5000)", "'e'.repeat(10)")], { zonos3Dir: dir, timeoutMs: 10_000 });
      expect(r2.output).toBe('before *** after\n' + 'e'.repeat(10));
    });

    it('redacts the repository root, the home folder and the user name from child output', async () => {
      const r = await runChild(process.execPath, ['-e', `console.log(process.cwd()); console.log(${JSON.stringify(process.env.HOME ?? '/nonexistent-home')})`], { timeoutMs: 10_000 });
      expect(r.stdout).toContain(REPO_ROOT);
      expect(r.output).not.toContain(REPO_ROOT);
    });

    it('passes arguments with spaces, quotes, ;, $, a backtick and a newline as one argument each', async () => {
      const args = ['a b  c', `it's "quoted"`, 'x; echo hacked', '$HOME ${PATH} $(id)', 'back`tick`', 'line1\nline2', '*', '&& | > <'];
      const r = await runChild(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', ...args], { timeoutMs: 10_000 });
      expect(r.code).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual(args);
    });

    it('never gives a child ZONOS3_ACCESS_TOKEN or other names outside the allow-list', async () => {
      expect(ENV_ALLOW_LIST).not.toContain('ZONOS3_ACCESS_TOKEN');
      expect(ENV_ALLOW_LIST).not.toContain('ZONOS3_DIR');
      const base = { PATH: '/bin', XDG_RUNTIME_DIR: '/run/u', TMPDIR: '/tmp', ZONOS3_ACCESS_TOKEN: 'tok', ZONOS3_DIR: '/d', HOME: '/h', SECRET: 's' };
      expect(Object.keys(childEnv(base)).sort()).toEqual(['PATH', 'TMPDIR', 'XDG_RUNTIME_DIR']);
      expect(childEnv(base, '/zonos')).toMatchObject({ ZONOS3_DIR: '/zonos' });
      expect(childEnv(base, '/zonos')).not.toHaveProperty('ZONOS3_ACCESS_TOKEN');
      const r = await runChild(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(Object.keys(process.env)))'], {
        baseEnv: base, zonos3Dir: '/zonos', timeoutMs: 10_000,
      });
      const names = JSON.parse(r.stdout) as string[];
      expect(names).not.toContain('ZONOS3_ACCESS_TOKEN');
      expect(names).not.toContain('HOME');
      expect(names).not.toContain('SECRET');
      expect(names).toContain('ZONOS3_DIR');
    });
  });

  describe('list_lines and measure on a temp fixture', () => {
    let root: string;
    let handle: (line: string) => Promise<string | null>;
    const setup = (): void => {
      root = tempDir('fixture');
      mkdirSync(join(root, 'story'), { recursive: true });
      for (const f of ['tower', 'maze', 'booth', 'cast', 'system-lines']) copyFileSync(join(REPO, `story/${f}.json`), join(root, `story/${f}.json`));
      copyFileSync(join(REPO, 'THIRD_PARTY.md'), join(root, 'THIRD_PARTY.md'));
      cpSync(join(REPO, 'public/audio'), join(root, 'public/audio'), { recursive: true });
      handle = createMcpServer({ root }).handleLine;
    };
    beforeEach(setup);

    const call = async (name: string, args: unknown): Promise<Reply> => JSON.parse((await handle(callTool(1, name, args)))!) as Reply;
    type Listed = { id: string; kind: string; lang: string; text: string; reason: string };
    const list = async (lang?: string): Promise<Listed[]> => toolBody(await call('list_lines', lang === undefined ? {} : { lang })).lines as Listed[];
    const manifestPath = (): string => join(root, 'public/audio/manifest.json');
    const CLIP = 'station/bulletin_intro/en';

    it('lists system and stinger Lines first, then the rest, each group in catalog order', async () => {
      const cat = catalog(root);
      // Take one system clip and one world clip out so both groups are non-empty, whether or not task 10 has
      // rendered the system lines yet.
      rmSync(join(root, 'public', clipFile('sys/reask/en')), { force: true });
      rmSync(join(root, 'public', clipFile('tower/f6_landing/en')));
      rmSync(join(root, 'public', clipFile('maze/m1_entry/en')), { force: true });
      const after = await list('all');
      const sys = cat.filter((l) => l.kind !== 'world_clip' && after.some((a) => a.id === l.id));
      expect(sys.map((l) => l.id)).toContain('sys/reask/en');
      const worldIds = cat.filter((l) => l.kind === 'world_clip' && after.some((a) => a.id === l.id)).map((l) => l.id);
      expect(worldIds).toContain('tower/f6_landing/en');
      const firstWorld = after.findIndex((l) => l.kind === 'world_clip');
      expect(after.slice(0, firstWorld).every((l) => l.kind !== 'world_clip')).toBe(true);
      expect(after.slice(firstWorld).every((l) => l.kind === 'world_clip')).toBe(true);
      expect(after.map((l) => l.id)).toEqual([...sys.map((l) => l.id), ...worldIds]);
      for (const l of after) expect(Object.keys(l).sort()).toEqual(['id', 'kind', 'lang', 'reason', 'text']);
    });

    it('filters by lang: en is the default, es and all', async () => {
      // One pending clip per language on the fixture, so both lists are non-empty however many lines are rendered.
      rmSync(join(root, 'public', clipFile('sys/reask/en')), { force: true });
      rmSync(join(root, 'public', clipFile('sys/reask/es')), { force: true });
      const en = await list();
      const es = await list('es');
      const all = await list('all');
      expect(en.length).toBeGreaterThan(0);
      expect(en.every((l) => l.lang === 'en')).toBe(true);
      expect(es.every((l) => l.lang === 'es')).toBe(true);
      expect(all).toHaveLength(en.length + es.length);
      expect(await list('en')).toEqual(en);
    });

    it('is idempotent and writes nothing', async () => {
      const before = snapshot(root);
      const a = await list('all');
      const b = await list('all');
      expect(b).toEqual(a);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });

    it('removing one clip gives exactly one new missing_file', async () => {
      const before = await list('all');
      rmSync(join(root, 'public', clipFile(CLIP)));
      const after = await list('all');
      expect(after).toHaveLength(before.length + 1);
      const added = after.filter((l) => !before.some((b) => b.id === l.id));
      expect(added).toEqual([expect.objectContaining({ id: CLIP, kind: 'world_clip', lang: 'en', reason: 'missing_file' })]);
      expect(after.filter((l) => l.reason === 'missing_file')).toHaveLength(before.filter((l) => l.reason === 'missing_file').length + 1);
    });

    it('an unreadable Manifest counts as empty: clips that exist become missing_manifest_entry', async () => {
      rmSync(manifestPath());
      mkdirSync(manifestPath()); // a folder cannot be read as a file, even for root
      const res = await call('list_lines', { lang: 'all' });
      expect(res.error).toBeUndefined();
      const lines = toolBody(res).lines as Listed[];
      // Every Line is pending: a clip on disk without a Manifest entry, or no clip at all.
      const cat = catalog(root);
      expect(lines).toHaveLength(cat.length);
      for (const l of cat) {
        const want = existsSync(join(root, 'public', clipFile(l.id))) ? 'missing_manifest_entry' : 'missing_file';
        expect(lines.find((x) => x.id === l.id)?.reason, l.id).toBe(want);
      }
      expect(lines.filter((l) => l.reason === 'missing_manifest_entry').length).toBeGreaterThanOrEqual(170);
      // A broken JSON text gives the same answer.
      rmSync(manifestPath(), { recursive: true });
      writeFileSync(manifestPath(), '{ not json');
      expect(await list('all')).toEqual(lines);
    });

    it('non-finite numbers fail the gate', async () => {
      let text = readFileSync(manifestPath(), 'utf8');
      // 1e999 is valid JSON and parses to Infinity; null parses to null. Neither is a finite number.
      text = text.replace(/("ref": "station\/bulletin_intro\/en",[\s\S]*?"durationSec": )[\d.]+/, '$11e999');
      text = text.replace(/("ref": "station\/bulletin_intro\/es",[\s\S]*?"integratedLufs": )-?[\d.]+/, '$1null');
      writeFileSync(manifestPath(), text);
      const lines = await list('all');
      expect(lines.find((l) => l.id === 'station/bulletin_intro/en')?.reason).toBe('failed_gate');
      expect(lines.find((l) => l.id === 'station/bulletin_intro/es')?.reason).toBe('failed_gate');
    });

    it('never answers config_missing, even with no .env.local anywhere', async () => {
      const res = await call('list_lines', {});
      expect(res.error).toBeUndefined();
      expect(res.result!.isError).toBeUndefined();
    });

    it('rejects a bad lang and an unknown argument with -32602', async () => {
      expect((await call('list_lines', { lang: 'EN' })).error!.code).toBe(-32602);
      expect((await call('list_lines', { lang: 5 })).error!.code).toBe(-32602);
      expect((await call('list_lines', { lang: 'en', more: 1 })).error!.code).toBe(-32602);
    });

    describe('measure', () => {
      const SCENE = ['tower/f6_landing/en', 'tower/f6_landing/hint1/en', 'tower/f6_landing/hint2/en'];
      const measure = async (id: string): Promise<Record<string, unknown>> => toolBody(await call('measure', { id }));

      it('reports the gate fields and the scene sum for a real committed clip', async () => {
        const parts = await Promise.all(SCENE.map(measure));
        const m = parts[0]!;
        expect(m).toMatchObject({ id: SCENE[0], file: clipFile(SCENE[0]!), withinGate: true });
        expect(typeof m.durationSec).toBe('number');
        expect(typeof m.integratedLufs).toBe('number');
        expect(m.integratedLufs).toBeGreaterThanOrEqual(-19);
        expect(m.integratedLufs).toBeLessThanOrEqual(-15);
        expect(m).not.toHaveProperty('reasons');
        expect(m).not.toHaveProperty('sceneMissing');
        const sum = parts.reduce((s, p) => s + (p.durationSec as number), 0);
        expect(m.sceneSequenceSec).toBeCloseTo(sum, 1);
        expect(m.sceneWithinLimit).toBe(sum <= 90);
        // The hints belong to the same scene and give the same sum.
        expect(parts[1]!.sceneSequenceSec).toBe(m.sceneSequenceSec);
      });

      it('gives reasons when the clip is out of the gate', async () => {
        const out = join(root, 'public', clipFile(SCENE[0]!));
        const ff = await runChild('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-af', 'volume=0.01', out], { timeoutMs: 20_000 });
        expect(ff.code, ff.output).toBe(0);
        const m = await measure(SCENE[0]!);
        expect(m.withinGate).toBe(false);
        expect(Array.isArray(m.reasons)).toBe(true);
        expect((m.reasons as string[]).length).toBeGreaterThan(0);
        expect(m.integratedLufs).toBeLessThan(-19);
      });

      it('names the missing scene clips and sets the sum to null', async () => {
        rmSync(join(root, 'public', clipFile(SCENE[2]!)));
        const m = await measure(SCENE[0]!);
        expect(m.sceneMissing).toEqual([SCENE[2]]);
        expect(m.sceneSequenceSec).toBeNull();
        expect(m.sceneWithinLimit).toBeNull();
        expect(m.withinGate).toBe(true);
      });

      it('errors: no_audio for a missing or undecodable file, invalid_id and unknown_id for bad ids', async () => {
        rmSync(join(root, 'public', clipFile(SCENE[1]!)));
        expect(toolBody(await call('measure', { id: SCENE[1] })).code).toBe('no_audio');
        writeFileSync(join(root, 'public', clipFile(SCENE[1]!)), 'not audio at all');
        expect(toolBody(await call('measure', { id: SCENE[1] })).code).toBe('no_audio');
        const bad = await call('measure', { id: 'Tower/F6_Landing/en' });
        expect(toolBody(bad).code).toBe('invalid_id');
        expect(bad.result!.isError).toBe(true);
        expect(toolBody(await call('measure', { id: 'tower/nope/en' })).code).toBe('unknown_id');
        expect(toolBody(await call('measure', {})).code).toBe('invalid_id');
      });

      it('writes nothing', async () => {
        const before = snapshot(root);
        await measure(SCENE[0]!);
        expect(changedPaths(before, snapshot(root))).toEqual([]);
      });
    });
  });

  describe('imports in tools/voice-mcp', () => {
    it('every file imports only node: modules or repository files', () => {
      const dir = join(REPO, 'tools/voice-mcp');
      const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
      expect(files).toEqual(expect.arrayContaining(['env.ts', 'jsonrpc.ts', 'lifecycle.ts', 'proc.ts', 'server.ts']));
      for (const f of files) {
        const text = readFileSync(join(dir, f), 'utf8');
        const specs = [...text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"`;]*?from\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);
        specs.push(...[...text.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!));
        specs.push(...[...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!));
        specs.push(...[...text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]!));
        for (const s of specs) {
          if (s.startsWith('node:')) continue;
          expect(s.startsWith('./') || s.startsWith('../'), `${f} imports ${s}`).toBe(true);
          const target = resolve(dir, s);
          expect(relative(REPO, target).startsWith('..'), `${f} imports ${s} outside the repository`).toBe(false);
          expect(existsSync(target), `${f} imports ${s}`).toBe(true);
        }
      }
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Task 6.3: lifecycle and render_line examples. A Serve_Script stub, a build stub and a fake clock replace every real
// process and every real wait (R14.2). The 300 s and 30 s limits are reached by simulated time. The one block that
// runs a real child runs `build-audio --engine fake` on a temp copy of the fixtures.
// ---------------------------------------------------------------------------------------------------------------------
describe('voice-mcp lifecycle and render_line (task 6.3)', () => {
  // ---- fake clock: the renderer gets it through `timers`; `advance` fires due timers in order and drains microtasks.
  function fakeClock() {
    let now = 0;
    let seq = 0;
    const pending = new Map<number, { at: number; fn: () => void }>();
    const timers: TimerApi = {
      setTimeout(fn, ms) {
        const id = ++seq;
        pending.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimeout(h) {
        pending.delete(h as number);
      },
    };
    const flush = (): Promise<void> => new Promise((r) => setImmediate(r));
    async function advance(ms: number): Promise<void> {
      const target = now + ms;
      await flush();
      for (;;) {
        let next: [number, { at: number; fn: () => void }] | undefined;
        for (const e of pending) if (e[1].at <= target && (!next || e[1].at < next[1].at)) next = e;
        if (!next) break;
        pending.delete(next[0]);
        now = Math.max(now, next[1].at);
        next[1].fn();
        await flush();
      }
      now = target;
      await flush();
    }
    const sleep = (ms: number): Promise<void> => new Promise((r) => timers.setTimeout(r, ms));
    return { timers, advance, sleep };
  }
  type Clock = ReturnType<typeof fakeClock>;

  type ServeFn = (o: { signal: AbortSignal; zonos3Dir: string }) => Promise<ServeResult>;
  type BuildFn = (o: { signal: AbortSignal; zonos3Dir: string; tag?: string }) => Promise<BuildResult>;
  interface Script {
    status?: ServeFn;
    start?: ServeFn;
    stop?: ServeFn;
    build?: BuildFn;
    /** Is the ZONOS3_Server already running when the test begins? */
    running?: boolean;
    /** Simulated duration of the default `start` and `stop`. */
    startMs?: number;
    stopMs?: number;
  }
  /** A child that ends only when it is aborted, like `proc.run` after SIGTERM. */
  const hangServe: ServeFn = (o) => new Promise((res) => o.signal.addEventListener('abort', () => res({ code: null, output: '' }), { once: true }));
  const hangBuild: BuildFn = (o) => new Promise((res) => o.signal.addEventListener('abort', () => res({ ok: false, output: '' }), { once: true }));
  const failedStop: ServeFn = async () => ({ code: 1, output: 'stop failed' });

  /** The renderer with stubs. `calls` lists every Serve_Script command and every build, in order. The script is read on every call. */
  function rig(script: Script = {}, clock: Clock = fakeClock()) {
    const calls: string[] = [];
    const state = { running: script.running ?? false };
    const renderer = createRenderer({
      timers: clock.timers,
      async serve(cmd: ServeCommand, o) {
        calls.push(cmd);
        const custom = script[cmd];
        if (custom) return custom(o);
        if (cmd === 'status') return { code: 0, output: state.running ? 'running (pid 7)\n' : 'not running\n' };
        if (cmd === 'start') {
          if (script.startMs) await clock.sleep(script.startMs);
          state.running = true;
          return { code: 0, output: '' };
        }
        if (script.stopMs) await clock.sleep(script.stopMs);
        state.running = false;
        return { code: 0, output: '' };
      },
      async build(o) {
        calls.push('build');
        return script.build ? script.build(o) : { ok: true, output: '', payload: { ok: true } };
      },
    });
    return { clock, calls, state, script, renderer };
  }
  type Rig = ReturnType<typeof rig>;

  /** Starts one render. 'returned' goes into `calls` when the call returns, so order against `stop` is visible. */
  function begin(rg: Rig, tag = 'x'): { p: Promise<RenderOutcome>; box: { value?: RenderOutcome } } {
    const box: { value?: RenderOutcome } = {};
    const p = rg.renderer.render({ zonos3Dir: '/z', tag }).then((v) => {
      rg.calls.push('returned');
      box.value = v;
      return v;
    });
    return { p, box };
  }
  const count = (calls: string[], what: string): number => calls.filter((c) => c === what).length;

  // ---- R14.3: the four call orders
  describe('call orders (R14.3)', () => {
    // The renderer reads `status` a second time after `start` (R7.7: the server must be running when start ends).
    it('(a) not running, render succeeds: status, start, status, build, stop, then return', async () => {
      const rg = rig();
      const out = await begin(rg).p;
      expect(out.status).toBe('rendered');
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop', 'returned']);
      expect(rg.renderer.owned).toBe(false);
    });

    it('(b) not running, render fails: stop before return and render_failed', async () => {
      const rg = rig({ build: async () => { throw new Error('boom'); } });
      const out = await begin(rg).p;
      expect(out).toMatchObject({ status: 'error', code: 'render_failed' });
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop', 'returned']);
    });

    it('(c) not running, the render reaches 300 s of simulated time: stop before return and timeout', async () => {
      const rg = rig({ build: hangBuild });
      const { p, box } = begin(rg);
      await rg.clock.advance(299_999);
      expect(box.value).toBeUndefined();
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build']);
      await rg.clock.advance(1);
      expect(await p).toMatchObject({ status: 'error', code: 'timeout' });
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop', 'returned']);
    });

    it('(d) already running, render succeeds: status, build and nothing else', async () => {
      const rg = rig({ running: true });
      const out = await begin(rg).p;
      expect(out.status).toBe('rendered');
      expect(rg.calls).toEqual(['status', 'build', 'returned']);
      expect(rg.renderer.owned).toBe(false);
    });

    it('the 300 s include the server start: 200 s to start leave 100 s for the render', async () => {
      const rg = rig({ build: hangBuild, startMs: 200_000 });
      const { p, box } = begin(rg);
      await rg.clock.advance(200_000);
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build']);
      await rg.clock.advance(99_999);
      expect(box.value).toBeUndefined();
      await rg.clock.advance(1);
      expect(await p).toMatchObject({ status: 'error', code: 'timeout' });
      expect(count(rg.calls, 'stop')).toBe(1);
    });

    it('the 300 s exclude the stop: a 29 s stop after the timeout leaves the outcome as timeout, with no warning', async () => {
      const rg = rig({ build: hangBuild, stopMs: 29_000 });
      const { p } = begin(rg);
      await rg.clock.advance(300_000);
      await rg.clock.advance(29_000);
      const out = await p;
      expect(out).toMatchObject({ status: 'error', code: 'timeout' });
      expect(out).not.toHaveProperty('warning');
    });

    it('a build that ignores the abort is given up after the 10 s grace', async () => {
      const rg = rig({ build: () => new Promise<BuildResult>(() => {}) });
      const { p, box } = begin(rg);
      await rg.clock.advance(300_000);
      expect(box.value).toBeUndefined();
      await rg.clock.advance(10_000);
      expect(await p).toMatchObject({ status: 'error', code: 'timeout' });
      expect(count(rg.calls, 'stop')).toBe(1);
    });
  });

  // ---- R7.10: one example per failure point, stop exactly once when owned
  describe('failure points (R7.10)', () => {
    const build = (payload: unknown): BuildFn => async () => ({ ok: false, output: '', payload });
    const points: { name: string; script: Script; status: string; code?: string; drive?: (c: Clock) => Promise<void> }[] = [
      { name: 'during the start command (exit code 1)', script: { start: async () => ({ code: 1, output: 'hash mismatch' }) }, status: 'error', code: 'server_unavailable' },
      { name: 'during the start command (it throws)', script: { start: async () => { throw new Error('spawn'); } }, status: 'error', code: 'server_unavailable' },
      { name: 'when the server is not running after start', script: { start: async () => ({ code: 0, output: '' }) }, status: 'error', code: 'server_unavailable' },
      { name: 'during the Build_Audio_Step', script: { build: build({ ok: false, code: 'failed', reasons: ['engine error'] }) }, status: 'build_failed' },
      { name: 'during the Audio_Gate check', script: { build: build({ ok: false, code: 'gate_failed', reasons: ['too loud'] }) }, status: 'build_failed' },
      { name: 'during the Manifest write', script: { build: build({ ok: false, code: 'failed', reasons: ['manifest write failed'] }) }, status: 'build_failed' },
      { name: 'when the ZONOS3_Server ends by itself', script: { build: build({ ok: false, code: 'server_down' }) }, status: 'build_failed' },
      { name: 'when the ZONOS3_Server rejects the Session_Token', script: { build: build({ ok: false, code: 'auth' }) }, status: 'build_failed' },
      { name: 'at the 300 s timeout', script: { build: hangBuild }, status: 'error', code: 'timeout', drive: (c) => c.advance(300_000) },
      { name: 'on an unexpected internal error', script: { build: async () => { throw new Error('unexpected'); } }, status: 'error', code: 'render_failed' },
    ];
    for (const pt of points) {
      it(`${pt.name}: owned, so stop runs exactly once before the call returns`, async () => {
        const rg = rig(pt.script);
        const { p } = begin(rg);
        await pt.drive?.(rg.clock);
        const out = await p;
        expect(out.status).toBe(pt.status);
        if (pt.code) expect(out).toMatchObject({ code: pt.code });
        expect(count(rg.calls, 'start')).toBe(1);
        expect(count(rg.calls, 'stop')).toBe(1);
        expect(rg.calls.slice(-2)).toEqual(['stop', 'returned']);
        expect(rg.renderer.owned).toBe(false);
        expect(out).not.toHaveProperty('warning');
      });
    }

    it('a failure with a server this process did not start runs no stop (R7.3)', async () => {
      const rg = rig({ running: true, build: async () => { throw new Error('boom'); } });
      expect(await begin(rg).p).toMatchObject({ status: 'error', code: 'render_failed' });
      expect(count(rg.calls, 'start')).toBe(0);
      expect(count(rg.calls, 'stop')).toBe(0);
    });
  });

  describe('queue, status answers and stop failures', () => {
    it('a full queue (the 21st waiting call) returns render_failed and starts no process', async () => {
      const rg = rig({ running: true, build: hangBuild });
      const first = begin(rg, 'first');
      const waiting = Array.from({ length: 20 }, (_, i) => begin(rg, `w${i}`));
      await rg.clock.advance(0);
      expect(rg.renderer.waiting).toBe(20);
      const before = [...rg.calls];
      expect(before).toEqual(['status', 'build']);

      const extra = await rg.renderer.render({ zonos3Dir: '/z', tag: 'extra' });
      expect(extra).toMatchObject({ status: 'error', code: 'render_failed' });
      expect((extra as { message: string }).message).toContain('queue is full');
      expect(rg.calls).toEqual(before);
      expect(rg.renderer.waiting).toBe(20);

      // Clean up: shutdown ends the running render and wakes the waiting calls without starting anything.
      await rg.renderer.shutdown();
      const all = await Promise.all([first.p, ...waiting.map((w) => w.p)]);
      expect(all.every((o) => o.status === 'error')).toBe(true);
      expect(count(rg.calls, 'status')).toBe(1);
      expect(count(rg.calls, 'start')).toBe(0);
    });

    it('calls run one at a time, in order of arrival', async () => {
      const order: string[] = [];
      const rg = rig({ running: true, build: async (o) => { order.push(`${o.tag}:in`); await rg.clock.sleep(10); order.push(`${o.tag}:out`); return { ok: true, output: '' }; } });
      const all = ['a', 'b', 'c'].map((t) => begin(rg, t));
      await rg.clock.advance(100);
      await Promise.all(all.map((x) => x.p));
      expect(order).toEqual(['a:in', 'a:out', 'b:in', 'b:out', 'c:in', 'c:out']);
    });

    const unknownStatus: [string, ServeFn, number?][] = [
      ['answers neither running nor not running', async () => ({ code: 0, output: 'maybe\n' })],
      ['fails with an exit code', async () => ({ code: 1, output: 'running (pid 1)\n' })],
      ['throws', async () => { throw new Error('spawn'); }],
      ['does not end within 10 s', hangServe, 10_000],
    ];
    for (const [name, status, wait] of unknownStatus) {
      it(`a status that ${name} gives server_unavailable and runs neither start nor stop`, async () => {
        const rg = rig({ status });
        const { p } = begin(rg);
        if (wait) {
          await rg.clock.advance(wait - 1);
          expect(rg.calls).toEqual(['status']);
          await rg.clock.advance(1);
        }
        expect(await p).toMatchObject({ status: 'error', code: 'server_unavailable' });
        expect(rg.calls).toEqual(['status', 'returned']);
        expect(rg.renderer.owned).toBe(false);
      });
    }

    it('a failed stop adds the warning, keeps ownership and the next trigger runs stop again', async () => {
      const rg = rig({ stop: failedStop });
      const first = await begin(rg).p;
      expect(first.status).toBe('rendered');
      expect(first).toMatchObject({ warning: STOP_WARNING });
      expect(STOP_WARNING).toBe('ZONOS3 may still be running; stop it by hand');
      expect(rg.renderer.owned).toBe(true);
      expect(count(rg.calls, 'stop')).toBe(1);

      rg.script.stop = undefined; // the next stop works
      const second = await begin(rg).p;
      expect(second.status).toBe('rendered');
      expect(second).not.toHaveProperty('warning');
      // The server is still running and the record still says we started it: reuse it, no new start, stop again.
      expect(count(rg.calls, 'start')).toBe(1);
      expect(count(rg.calls, 'stop')).toBe(2);
      expect(rg.renderer.owned).toBe(false);
    });

    it('a stop that does not end within 30 s adds the warning and keeps the outcome', async () => {
      const rg = rig({ stop: hangServe, build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'failed' } }) });
      const { p, box } = begin(rg);
      await rg.clock.advance(29_999);
      expect(box.value).toBeUndefined();
      await rg.clock.advance(1);
      const out = await p;
      expect(out.status).toBe('build_failed');
      expect(out).toMatchObject({ warning: STOP_WARNING });
      expect(rg.renderer.owned).toBe(true);
    });
  });

  // ---- R7.6: shutdown
  describe('shutdown (R7.6)', () => {
    function fakeIo() {
      const handlers = new Map<string, () => void>();
      const exits: number[] = [];
      const io = {
        stdin: { on: (e: 'end' | 'close', f: () => void) => { handlers.set(`stdin:${e}`, f); } },
        proc: { on: (e: 'SIGINT' | 'SIGTERM', f: () => void) => { handlers.set(e, f); } },
        exit: (c: number) => { exits.push(c); },
      };
      return { io, exits, fire: (k: string) => handlers.get(k)!() };
    }

    it('stdin close ends a running render, stops the owned server once and exits 0 once', async () => {
      const rg = rig({ build: hangBuild });
      const x = fakeIo();
      installShutdown(rg.renderer, x.io);
      const { p } = begin(rg);
      await rg.clock.advance(0);
      expect(rg.renderer.owned).toBe(true);
      x.fire('stdin:end');
      x.fire('SIGINT'); // a second trigger changes nothing
      await rg.clock.advance(0);
      expect(await p).toMatchObject({ status: 'error', code: 'render_failed' });
      expect(count(rg.calls, 'stop')).toBe(1);
      expect(x.exits).toEqual([0]);
      expect(rg.renderer.owned).toBe(false);
    });

    for (const trigger of ['stdin:close', 'SIGINT', 'SIGTERM']) {
      it(`${trigger} stops a server that is still owned after a failed stop`, async () => {
        const rg = rig({ stop: failedStop });
        const x = fakeIo();
        installShutdown(rg.renderer, x.io);
        await begin(rg).p;
        expect(rg.renderer.owned).toBe(true);
        rg.script.stop = undefined;
        x.fire(trigger);
        await rg.clock.advance(0);
        expect(count(rg.calls, 'stop')).toBe(2);
        expect(x.exits).toEqual([0]);
        expect(rg.renderer.owned).toBe(false);
      });
    }

    it('with no owned server, shutdown runs no stop and exits', async () => {
      const rg = rig({ running: true });
      const x = fakeIo();
      installShutdown(rg.renderer, x.io);
      await begin(rg).p;
      x.fire('SIGTERM');
      await rg.clock.advance(0);
      expect(count(rg.calls, 'stop')).toBe(0);
      expect(x.exits).toEqual([0]);
    });

    it('exits after 30 s when stop does not end', async () => {
      const rg = rig({ stop: failedStop });
      const x = fakeIo();
      installShutdown(rg.renderer, x.io);
      await begin(rg).p;
      rg.script.stop = hangServe;
      x.fire('stdin:close');
      await rg.clock.advance(29_999);
      expect(x.exits).toEqual([]);
      await rg.clock.advance(1);
      expect(x.exits).toEqual([0]);
    });

    it('after shutdown a new render call returns render_failed and starts nothing', async () => {
      const rg = rig();
      await rg.renderer.shutdown();
      expect(await rg.renderer.render({ zonos3Dir: '/z' })).toMatchObject({ status: 'error', code: 'render_failed' });
      expect(rg.calls).toEqual([]);
    });
  });

  // ---- render_line through the server, on a temp copy of the fixtures
  describe('render_line tool (server with an injected renderer)', { timeout: 30_000 }, () => {
    const LINE = 'station/bulletin_intro/en'; // long text, shared by two worlds
    const temps: string[] = [];
    let root: string;
    afterEach(() => {
      for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    });
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'voice-mcp-render-'));
      temps.push(root);
      mkdirSync(join(root, 'story/voices'), { recursive: true });
      mkdirSync(join(root, 'audio-cache'), { recursive: true });
      mkdirSync(join(root, 'zonos'));
      for (const f of ['tower', 'maze', 'booth', 'cast', 'system-lines']) copyFileSync(join(REPO, `story/${f}.json`), join(root, `story/${f}.json`));
      copyFileSync(join(REPO, 'THIRD_PARTY.md'), join(root, 'THIRD_PARTY.md'));
      // audio-cache/ is local and ignored by git, so the fixture writes an empty Cache_Index. The render checks read the
      // Manifest only, and build-audio treats a missing or empty index as {}.
      writeFileSync(join(root, 'audio-cache/index.json'), '{}\n');
      for (const f of ['host_en', 'host_es']) writeFileSync(join(root, `story/voices/${f}.wav`), 'dummy reference');
      cpSync(join(REPO, 'public/audio'), join(root, 'public/audio'), { recursive: true });
    });

    const withEnv = (): void => writeFileSync(join(root, '.env.local'), 'ZONOS3_DIR=zonos\n');
    const removeClip = (id: string): void => rmSync(join(root, 'public', clipFile(id)));
    const open = (script: Script = {}) => {
      const rg = rig(script);
      const handle = createMcpServer({ root, renderer: rg.renderer }).handleLine;
      const call = async (name: string, args: unknown): Promise<Reply> => JSON.parse((await handle(callTool(1, name, args)))!) as Reply;
      return { rg, handle, call };
    };
    type Listed = { id: string; reason: string };
    const listAll = async (call: (n: string, a: unknown) => Promise<Reply>): Promise<Listed[]> => toolBody(await call('list_lines', { lang: 'all' })).lines as Listed[];

    describe('voice_not_cleared (R12.1), before the config check', () => {
      const editCast = (fn: (host: Record<string, unknown>) => void, voiceId = 'host-en'): void => {
        const p = join(root, 'story/cast.json');
        const cast = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>[];
        fn(cast.find((c) => c.voiceId === voiceId)!);
        writeFileSync(p, JSON.stringify(cast, null, 2));
      };
      const cases: [string, () => void][] = [
        ['(a) clonesRealPerson is true', () => editCast((h) => { h.clonesRealPerson = true; })],
        ['(a) clonesRealPerson is the string "false"', () => editCast((h) => { h.clonesRealPerson = 'false'; })],
        ['(a) clonesRealPerson is missing', () => editCast((h) => { delete h.clonesRealPerson; })],
        ['(b) the origin does not start with "Synthetic:"', () => editCast((h) => { h.referenceOrigin = 'synthetic: lower case'; })],
        ['(b) the reference clip file is missing', () => rmSync(join(root, 'story/voices/host_en.wav'))],
        ['(c) THIRD_PARTY.md has no row for the voice id', () => {
          const p = join(root, 'THIRD_PARTY.md');
          writeFileSync(p, readFileSync(p, 'utf8').replaceAll('host-en', 'host-xx'));
        }],
        ['(d) the license is not on the allowed list', () => {
          editCast((h) => { h.license = 'GPL-3.0'; });
          const p = join(root, 'THIRD_PARTY.md');
          writeFileSync(p, `${readFileSync(p, 'utf8')}\n| Test row | host-en | GPL-3.0 | x |\n`);
        }],
      ];
      for (const [name, mutate] of cases) {
        it(`${name}: voice_not_cleared, no process, no file changed, even with no .env.local`, async () => {
          removeClip(LINE);
          mutate();
          const { rg, call } = open();
          const before = snapshot(root);
          const res = await call('render_line', { id: LINE });
          expect(res.result!.isError).toBe(true);
          const body = toolBody(res);
          expect(body.code).toBe('voice_not_cleared');
          expect(String(body.message).length).toBeGreaterThan(0);
          expect(String(body.message)).not.toContain('ZONOS3_DIR');
          expect(rg.calls).toEqual([]);
          expect(changedPaths(before, snapshot(root))).toEqual([]);
        });
      }

      it('is per language: a broken Spanish voice leaves the English Line on to the config check', async () => {
        editCast((h) => { h.clonesRealPerson = true; }, 'host-es');
        const { rg, call } = open();
        expect(toolBody(await call('render_line', { id: 'station/bulletin_intro/es' })).code).toBe('voice_not_cleared');
        expect(toolBody(await call('render_line', { id: LINE })).code).toBe('config_missing');
        expect(rg.calls).toEqual([]);
      });

      it('an invalid or unknown id and an unknown argument come first', async () => {
        editCast((h) => { h.clonesRealPerson = true; });
        const { rg, call } = open();
        expect(toolBody(await call('render_line', { id: 'Not Valid' })).code).toBe('invalid_id');
        expect(toolBody(await call('render_line', { id: 'tower/nope/en' })).code).toBe('unknown_id');
        expect((await call('render_line', { id: 'Not Valid', extra: 1 })).error!.code).toBe(-32602);
        expect(rg.calls).toEqual([]);
      });
    });

    it('config_missing within 1,000 ms, with no process, for a pending Line and for an up-to-date one', async () => {
      const { rg, call } = open();
      const pendingIds = new Set((await listAll(call)).map((l) => l.id));
      const upToDate = catalog(root).find((l) => l.kind === 'world_clip' && l.lang === 'en' && !pendingIds.has(l.id));
      removeClip(LINE);
      const before = snapshot(root);
      const t0 = Date.now();
      const res = await call('render_line', { id: LINE });
      expect(Date.now() - t0).toBeLessThan(1000);
      expect(res.result!.isError).toBe(true);
      expect(toolBody(res).code).toBe('config_missing');
      expect(String(toolBody(res).message)).not.toContain(root);
      if (upToDate) expect(toolBody(await call('render_line', { id: upToDate.id })).code).toBe('config_missing'); // before the up_to_date decision
      expect(rg.calls).toEqual([]);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });

    it('up_to_date runs no build and no Serve_Script command and writes nothing', async () => {
      withEnv();
      const { rg, call } = open();
      const pending = new Set((await listAll(call)).map((l) => l.id));
      const line = catalog(root).find((l) => l.kind === 'world_clip' && l.lang === 'en' && !pending.has(l.id));
      expect(line, 'the fixture needs at least one up-to-date Line').toBeDefined();
      const before = snapshot(root);
      const res = await call('render_line', { id: line!.id });
      expect(res.result!.isError).toBeUndefined();
      expect(toolBody(res)).toMatchObject({ id: line!.id, status: 'up_to_date', file: clipFile(line!.id), humanListen: 'needed' });
      expect(rg.calls).toEqual([]);
      expect(changedPaths(before, snapshot(root))).toEqual([]);
    });

    it('tools/list holds exactly three tools with the right hints', async () => {
      const { handle } = open();
      const reply = JSON.parse((await handle(rpc(1, 'tools/list')))!) as Reply;
      const tools = reply.result!.tools as { name: string; annotations: Record<string, unknown>; inputSchema: { additionalProperties: boolean } }[];
      expect(tools.map((t) => [t.name, t.annotations.readOnlyHint])).toEqual([['list_lines', true], ['measure', true], ['render_line', false]]);
      for (const t of tools) expect(t.inputSchema.additionalProperties).toBe(false);
    });

    describe('results of a render through the tool', () => {
      const cases: { name: string; build: BuildFn; code: string; message?: string }[] = [
        { name: 'gate_failed with the reasons', build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'gate_failed', reasons: ['loudness out of range'] } }), code: 'gate_failed', message: 'loudness out of range' },
        { name: 'auth gives render_failed "authentication failed"', build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'auth' } }), code: 'render_failed', message: 'authentication failed' },
        { name: 'server_down gives server_unavailable', build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'server_down' } }), code: 'server_unavailable' },
        { name: 'a failed Manifest write gives render_failed', build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'failed', reasons: ['manifest write failed'] } }), code: 'render_failed', message: 'manifest write failed' },
        { name: 'an unexpected build error gives render_failed', build: async () => { throw new Error('boom'); }, code: 'render_failed' },
      ];
      for (const c of cases) {
        it(`${c.name}; stop runs once and no file changes`, async () => {
          withEnv();
          removeClip(LINE);
          const { rg, call } = open({ build: c.build });
          const before = snapshot(root);
          const res = await call('render_line', { id: LINE });
          expect(res.result!.isError).toBe(true);
          expect(toolBody(res).code).toBe(c.code);
          if (c.message) expect(String(toolBody(res).message)).toContain(c.message);
          expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop']);
          expect(changedPaths(before, snapshot(root))).toEqual([]);
        });
      }

      it('a timeout at 300 s of simulated time gives timeout and one stop', async () => {
        withEnv();
        removeClip(LINE);
        const { rg, call } = open({ build: hangBuild });
        const p = call('render_line', { id: LINE });
        await rg.clock.advance(300_000);
        const res = await p;
        expect(res.result!.isError).toBe(true);
        expect(toolBody(res).code).toBe('timeout');
        expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop']);
      });

      it('a failed stop puts the warning in the tool result', async () => {
        withEnv();
        removeClip(LINE);
        const { call } = open({ stop: failedStop, build: async () => ({ ok: false, output: '', payload: { ok: false, code: 'server_down' } }) });
        const body = toolBody(await call('render_line', { id: LINE }));
        expect(body.code).toBe('server_unavailable');
        expect(body.warning).toBe(STOP_WARNING);
      });
    });

    it('after a rendered result, list_lines returns the earlier list minus that Line', async () => {
      withEnv();
      removeClip(LINE);
      const buildFake: BuildFn = async ({ tag }) => {
        const r = await run(root, ['--engine', 'fake', '--line', tag!]);
        const payload = lastJson(r);
        return { ok: r.code === 0 && payload.ok === true, output: r.stdout, payload };
      };
      const { rg, call } = open({ build: buildFake });
      const earlier = await listAll(call);
      expect(earlier.find((l) => l.id === LINE)?.reason).toBe('missing_file');

      const res = await call('render_line', { id: LINE });
      expect(res.result!.isError, JSON.stringify(res)).toBeUndefined();
      expect(toolBody(res)).toMatchObject({ id: LINE, status: 'rendered', file: clipFile(LINE), engine: 'zonos3', humanListen: 'needed' });
      expect(rg.calls).toEqual(['status', 'start', 'status', 'build', 'stop']);
      expect(existsSync(join(root, 'public', clipFile(LINE)))).toBe(true);

      const later = await listAll(call);
      expect(later).toEqual(earlier.filter((l) => l.id !== LINE));
    });
  });
});
