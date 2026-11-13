// Example tests for the voice-mcp feature.
// Later tasks (4.4, 5.4, 6.3) append their own top-level describe blocks below.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clipFile } from '../src/engine/assets.ts';
import type { Line, ManifestEntry } from '../src/engine/types.ts';
import { renderKey } from '../tools/audio-measure.ts';
import { catalog, hostVoice, readCast } from '../tools/line-catalog.ts';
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
