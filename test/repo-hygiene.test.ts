import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { clipFile } from '../src/engine/assets.ts';
import type { CastEntry } from '../src/engine/types.ts';
import { renderKey } from '../tools/audio-measure.ts';
import { catalog, hostVoice, readCast } from '../tools/line-catalog.ts';
import { ignoredPaths, makeSampleRepo, mcpConfigViolations, pinProblems, prohibitedData, removeDir } from './hygiene-helpers.ts';

describe('repo hygiene (hackathon rule)', () => {
  it('.kiro exists at the repo root', () => {
    expect(existsSync('.kiro')).toBe(true);
  });
  it('.gitignore never ignores .kiro', () => {
    const lines = readFileSync('.gitignore', 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    const bad = lines.filter((l) => /^\/?\.kiro(\/|\*)?$/.test(l) || l === '.*');
    expect(bad).toEqual([]);
  });
});

const userName = userInfo().username;
const samples: string[] = [];
afterAll(() => samples.forEach(removeDir));
const sample = (files: Record<string, string>): string => { const d = makeSampleRepo(files); samples.push(d); return d; };

describe('voice-mcp R14.4 (a): .gitignore ignores .env.local', () => {
  it('holds on the real repository', () => {
    expect(ignoredPaths('.', ['.env.local'])).toEqual(['.env.local']);
    expect(ignoredPaths('.', ['.env.local.example'])).toEqual([]);
  });
  it('fails on a sample that does not ignore it', () => {
    expect(ignoredPaths(sample({ '.gitignore': 'node_modules/\n' }), ['.env.local'])).toEqual([]);
    expect(ignoredPaths(sample({ '.gitignore': '.env.local\n' }), ['.env.local'])).toEqual(['.env.local']);
  });
});

describe('voice-mcp R14.4 (b): no rule ignores .kiro or a path inside it', () => {
  const inside = ['.kiro', '.kiro/settings/mcp.json', '.kiro/steering/tech.md', '.kiro/specs/voice-mcp/tasks.md', '.kiro/hooks/x.json'];
  it('holds on the real repository', () => {
    expect(ignoredPaths('.', inside)).toEqual([]);
  });
  it.each(['.kiro/', '.kiro', '/.kiro/', '.*', '.kiro/settings/', 'mcp.json', '**/settings/'])('fails on the sample rule %s', (rule) => {
    expect(ignoredPaths(sample({ '.gitignore': `${rule}\n` }), inside).length).toBeGreaterThan(0);
  });
  it('fails on a nested .gitignore that ignores a path inside .kiro', () => {
    const d = sample({ '.gitignore': '', '.kiro/.gitignore': 'settings/\n' });
    expect(ignoredPaths(d, inside)).toContain('.kiro/settings/mcp.json');
  });
});

describe('voice-mcp R14.4 (c): .kiro/settings/mcp.json', () => {
  it('holds on the real file', () => {
    expect(existsSync('.kiro/settings/mcp.json')).toBe(true);
    const config: unknown = JSON.parse(readFileSync('.kiro/settings/mcp.json', 'utf8'));
    expect(mcpConfigViolations(config, userName)).toEqual([]);
  });
  const good = { mcpServers: { 'dead-air-voice': { command: 'node', args: ['tools/voice-mcp/server.ts'], autoApprove: ['list_lines'] } } };
  it('accepts a clean sample', () => {
    expect(mcpConfigViolations(good, 'someone')).toEqual([]);
  });
  const bad: [string, unknown][] = [
    ['env key', { mcpServers: { a: { command: 'node', env: {} } } }],
    ['nested env key', { mcpServers: { a: { x: { y: { env: { A: 'b' } } } } } }],
    ['absolute path (slash)', { mcpServers: { a: { command: 'node', args: ['/opt/x.ts'] } } }],
    ['absolute path (backslash)', { mcpServers: { a: { command: 'node', args: ['\\srv\\x.ts'] } } }],
    ['absolute path (tilde)', { mcpServers: { a: { command: '~/bin/node' } } }],
    ['absolute path (drive)', { mcpServers: { a: { command: 'C:\\node.exe' } } }],
    ['user name as a whole word', { mcpServers: { a: { command: 'node', args: ['run as someone now'] } } }],
    ['token in a value', { mcpServers: { a: { command: 'node', args: ['--Token'] } } }],
    ['token in a key', { mcpServers: { a: { command: 'node', sessionTOKEN: 'x' } } }],
  ];
  it.each(bad)('fails on a sample with %s', (_name, config) => {
    expect(mcpConfigViolations(config, 'someone').length).toBeGreaterThan(0);
  });
  it('matches the user name only as a whole word', () => {
    expect(mcpConfigViolations({ a: 'someones' }, 'someone')).toEqual([]);
    expect(mcpConfigViolations({ a: 'some_one someone_x' }, 'someone')).toEqual([]);
  });
});

describe('voice-mcp R14.13: Node engine', () => {
  it('package.json declares >=22.18 and tech.md states 22.18', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { engines?: { node?: string } };
    expect(pkg.engines?.node).toBe('>=22.18');
    expect(readFileSync('.kiro/steering/tech.md', 'utf8')).toMatch(/Node 22\.18\+?/);
  });
});

describe('voice-mcp R14.5: exact dependency pins', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Parameters<typeof pinProblems>[0];
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as Parameters<typeof pinProblems>[1];
  it('every dependency and devDependency is an exact pin equal to package-lock.json', () => {
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length).toBeGreaterThan(0);
    expect(pinProblems(pkg, lock)).toEqual([]);
  });
  const lockOf = (v: string) => ({ packages: { '': { devDependencies: { a: v } }, 'node_modules/a': { version: v } } });
  it.each(['^1.2.3', '~1.2.3', '>=1.2.3', '1.2', '1.x', '*', 'latest', '1.2.3-beta.1'])('fails on the range %s', (range) => {
    expect(pinProblems({ devDependencies: { a: range } }, lockOf(range)).length).toBeGreaterThan(0);
  });
  it('fails when the lock file has another version, or none', () => {
    expect(pinProblems({ devDependencies: { a: '1.2.3' } }, lockOf('1.2.4')).length).toBeGreaterThan(0);
    expect(pinProblems({ devDependencies: { a: '1.2.3' } }, { packages: { '': { devDependencies: { a: '1.2.3' } } } }).length).toBeGreaterThan(0);
    expect(pinProblems({ dependencies: { a: '1.2.3' } }, lockOf('1.2.3')).length).toBeGreaterThan(0); // lock root lists it as a devDependency
  });
  it('accepts an exact pin that matches', () => {
    expect(pinProblems({ devDependencies: { a: '1.2.3' } }, lockOf('1.2.3'))).toEqual([]);
  });
});

describe('voice-mcp R2.8: this feature adds no Prohibited_Data', () => {
  const machine = { userName, home: homedir(), repoRoot: resolve('.') };
  const files = [
    'tools/voice-mcp/env.ts', 'tools/voice-mcp/jsonrpc.ts', 'tools/voice-mcp/lifecycle.ts', 'tools/voice-mcp/proc.ts', 'tools/voice-mcp/server.ts',
    'tools/line-catalog.ts', 'tools/check-coverage.ts', 'story/system-lines.json', 'src/adapters/local-voice.ts', 'src/player/segments.ts',
    'src/player/sentence.ts', '.env.local.example', 'test/voice-mcp.test.ts', 'test/voice-mcp.properties.test.ts', 'test/voice-lines.test.ts',
    'test/local-voice.test.ts', 'test/segments.test.ts', 'test/hygiene-helpers.ts',
  ];
  it.each(files)('%s holds none', (f) => {
    expect(existsSync(f), `${f} exists`).toBe(true);
    expect(prohibitedData(readFileSync(f, 'utf8'), machine)).toEqual([]);
  });
  it('the scan finds each kind of Prohibited_Data in a bad sample', () => {
    const rule = (text: string) => prohibitedData(text, { userName: 'someone', home: '/h/x', repoRoot: '/r/y' }).map((f) => f.rule);
    expect(rule(`key = ${'sk-'}${'a'.repeat(24)}`)).toContain('api key');
    expect(rule(`${'AK' + 'IA'}${'A'.repeat(16)}`)).toContain('aws key');
    expect(rule(`-----${'BEGIN'} PRIVATE KEY-----`)).toContain('private key');
    expect(rule(`token=${'a1'.repeat(12)}`)).toContain('secret assignment');
    expect(rule('c'.repeat(64))).toContain('long hex string');
    expect(rule('connect to 192.168.1.20 now')).toContain('non-loopback ip');
    expect(rule('open /home/maria/project')).toContain('home path');
    expect(rule('open /Users/maria/project')).toContain('home path');
    expect(rule('disk /mnt/data1/x')).toContain('machine path');
    expect(rule('disk C:\\Users\\maria')).toContain('machine path');
    expect(rule('write to ana@example.org')).toContain('email');
    expect(rule('run as someone today')).toContain('user name');
    expect(rule('see /h/x/y')).toContain('home folder');
    expect(rule('see /r/y/z')).toContain('repository root');
  });
  it('the scan lets clean text, loopback, placeholders, noreply and marked fake fixtures pass', () => {
    const rule = (text: string) => prohibitedData(text, { userName: 'someone' });
    expect(rule('127.0.0.1:1919 and 0.0.0.0 and /tmp/deadair-zonos3 and /home/user/x and ~/proj')).toEqual([]);
    expect(rule('1234+bot@users.noreply.github.com')).toEqual([]);
    expect(rule(`token=${'a1'.repeat(12)} // hygiene-allow fake fixture`)).toEqual([]);
    expect(rule('someones and some_one')).toEqual([]);
  });
});

describe('voice-mcp R14.12: check-coverage on a temp fixture', () => {
  const root = mkdtempSync(join(tmpdir(), 'coverage-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const run = () => spawnSync(process.execPath, [resolve('tools/check-coverage.ts'), root], { encoding: 'utf8', timeout: 60_000 });

  it('exits 0 when every Line has a clip, then non-zero and names the Line when one clip is missing', () => {
    cpSync('story', join(root, 'story'), { recursive: true });
    const lines = catalog(root);
    const cast: CastEntry[] = readCast(root);
    const entries = lines.map((l) => {
      const file = clipFile(l.id);
      mkdirSync(join(root, 'public', file, '..'), { recursive: true });
      writeFileSync(join(root, 'public', file), 'x');
      const host = hostVoice(cast, l.lang)!;
      return { ref: l.id, file, durationSec: 5, integratedLufs: -16.5, voiceId: host.voiceId, sha256: '0', renderKey: renderKey('zonos3', host, l.text) };
    });
    writeFileSync(join(root, 'public/audio/manifest.json'), JSON.stringify(entries));
    const ok = run();
    expect(ok.stderr).toBe('');
    expect(ok.status).toBe(0);

    const victim = lines[Math.floor(lines.length / 2)]!;
    rmSync(join(root, 'public', clipFile(victim.id)));
    const failed = run();
    expect(failed.status).not.toBe(0);
    expect(failed.stderr).toContain(victim.id);
    expect(failed.stderr).toContain('missing_file');
    expect(failed.stderr).toContain('1 of');
  });
  it('is not run against the real repository by this test', () => {
    // Sanity: the fixture root is outside the repository, so the real tree is untouched.
    expect(resolve(root).startsWith(resolve('.'))).toBe(false);
    expect(execFileSync('git', ['status', '--porcelain', '--', 'public/audio/manifest.json'], { encoding: 'utf8' }).includes('??')).toBe(false);
  });
});
