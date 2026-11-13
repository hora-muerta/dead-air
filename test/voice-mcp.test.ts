// Example tests for the voice-mcp feature.
// Later tasks (4.4, 5.4, 6.3) append their own top-level describe blocks below.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clipFile } from '../src/engine/assets.ts';
import type { Line, ManifestEntry } from '../src/engine/types.ts';
import { renderKey } from '../tools/audio-measure.ts';
import { catalog, hostVoice, readCast } from '../tools/line-catalog.ts';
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

function run(cwd: string, args: string[], env: Record<string, string> = {}, nodeArgs: string[] = []): Promise<Run> {
  return new Promise((done, fail) => {
    const childEnv: Record<string, string | undefined> = { ...process.env, ZONOS3_ACCESS_TOKEN: '', ZONOS3_URL: 'http://127.0.0.1:9', ...env };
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

/** Relative path -> sha1 of every file under `root`. Compares two states of the temp copy. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.set(relative(root, p), createHash('sha1').update(readFileSync(p)).digest('hex'));
    }
  };
  walk(root);
  return out;
}
const changedPaths = (a: Map<string, string>, b: Map<string, string>): string[] =>
  [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).sort();

const jsonText = (v: unknown, nl = true): string => JSON.stringify(v, null, 2) + (nl ? '\n' : '');
const readManifestFile = (root: string): ManifestEntry[] => JSON.parse(readFileSync(join(root, 'public/audio/manifest.json'), 'utf8')) as ManifestEntry[];

describe('voice-mcp build-audio (task 4.4)', () => {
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
    rmSync(root, { recursive: true, force: true });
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
      const r = await run(root, ['--engine', 'fake', '--line', SYS_LINE], {}, ['--import', hook]);
      expect(r.code, r.stdout + r.stderr).toBe(0);
      const targets = readFileSync(log, 'utf8').trim().split('\n')
        .filter((l) => l.split('>')[0]!.endsWith('.tmp'))
        .map((l) => relative(root, l.split('>')[1]!));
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
      const bin = join(root, 'bin');
      mkdirSync(bin);
      // ffprobe is used only to read the duration: report 95 s, over the 90 s limit.
      writeFileSync(join(bin, 'ffprobe'), '#!/bin/sh\necho 95\n');
      chmodSync(join(bin, 'ffprobe'), 0o755);
      const before = snapshot(root);
      const r = await run(root, ['--engine', 'fake', '--line', WORLD_LINE], { PATH: `${bin}:${process.env.PATH}` });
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
    const child = spawn(process.execPath, [serverFile], { cwd, env: { PATH: process.env.PATH ?? '' }, stdio: ['pipe', 'pipe', 'ignore'] });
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

describe('voice-mcp server (task 5.4)', () => {
  const temps: string[] = [];
  const tempDir = (name: string): string => {
    const d = mkdtempSync(join(tmpdir(), `voice-mcp-${name}-`));
    temps.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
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
      expect((here.lines as unknown[]).length).toBeGreaterThan(0);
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
      expect(redact('ana, ana. banana ana_x xana ana9 /home/ana/x "ana"', secrets)).toBe('***, ***. banana ana_x xana ana9 /home/***/x "***"');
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
