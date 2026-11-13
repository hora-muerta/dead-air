// Pure helpers for test/repo-hygiene.test.ts (voice-mcp R14.4, R14.13, R14.5, R2.8). Each one is run against the real
// repository and against a bad sample, so a check that can never fail is caught.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** True when `text` holds `word` as a whole word: not preceded or followed by a letter, a digit or `_`. */
export function hasWholeWord(text: string, word: string): boolean {
  if (word === '') return false;
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, 'iu').test(text);
}

/** Paths (among `paths`) that the `.gitignore` rules of the repository at `root` ignore, tracked or not (R14.4 a, b). */
export function ignoredPaths(root: string, paths: string[]): string[] {
  try {
    const out = execFileSync('git', ['check-ignore', '--no-index', '--', ...paths], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter((l) => l !== '');
  } catch {
    return []; // exit 1: none of the paths is ignored
  }
}

/** Makes a throw-away Git repository holding the given files, for a failing sample. Caller removes it. */
export function makeSampleRepo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'hygiene-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

const ABSOLUTE = /^(?:[/\\~]|[A-Za-z]:)/;

/** Offences of R14.4 (c) in a parsed `.kiro/settings/mcp.json`. Empty list means clean. */
export function mcpConfigViolations(config: unknown, userName: string): string[] {
  const bad: string[] = [];
  const visit = (v: unknown, path: string): void => {
    if (typeof v === 'string') {
      if (ABSOLUTE.test(v)) bad.push(`${path}: absolute path`);
      if (hasWholeWord(v, userName)) bad.push(`${path}: user name`);
      if (/token/i.test(v)) bad.push(`${path}: token text`);
    } else if (Array.isArray(v)) {
      v.forEach((x, i) => visit(x, `${path}[${i}]`));
    } else if (typeof v === 'object' && v !== null) {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'env') bad.push(`${path}.${k}: env key`);
        if (/token/i.test(k)) bad.push(`${path}.${k}: token text in key`);
        if (hasWholeWord(k, userName)) bad.push(`${path}.${k}: user name in key`);
        visit(x, `${path}.${k}`);
      }
    }
  };
  visit(config, '$');
  return bad;
}

interface PackageJson { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
interface LockFile { packages?: Record<string, { version?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }> }

/** Dependencies (deps and devDeps) that are not an exact MAJOR.MINOR.PATCH pin equal to the lock file version (R14.5). */
export function pinProblems(pkg: PackageJson, lock: LockFile): string[] {
  const bad: string[] = [];
  const root = lock.packages?.[''];
  for (const [kind, deps] of [['dependencies', pkg.dependencies ?? {}], ['devDependencies', pkg.devDependencies ?? {}]] as const) {
    for (const [name, range] of Object.entries(deps)) {
      if (!/^\d+\.\d+\.\d+$/.test(range)) bad.push(`${name}: "${range}" is not an exact pin`);
      const locked = lock.packages?.[`node_modules/${name}`]?.version;
      if (locked !== range) bad.push(`${name}: package.json ${range} but lock has ${locked ?? 'nothing'}`);
      if (root?.[kind]?.[name] !== range) bad.push(`${name}: lock root entry is ${root?.[kind]?.[name] ?? 'missing'}`);
    }
  }
  return bad;
}

export interface Finding { rule: string; line: number; sample: string }

const MARK = 'hygiene-allow';
const PLACEHOLDER_USER = '(?:user|you|name|me|example|username|your[-_]?name|<[^>]*>|\\$\\{?\\w+\\}?|~)';

/**
 * Prohibited_Data in a text (requirements glossary): credential values, non-loopback IPs, home or machine paths,
 * e-mail addresses other than noreply, and the given machine-specific strings (user name, home folder, repo root).
 * A line that carries the marker `hygiene-allow` is a clearly fake fixture and is skipped.
 */
export function prohibitedData(text: string, machine: { userName?: string; home?: string; repoRoot?: string } = {}): Finding[] {
  const found: Finding[] = [];
  const rules: [string, RegExp][] = [
    ['api key', /\bsk-[A-Za-z0-9]{20,}/],
    ['aws key', /\bAKIA[0-9A-Z]{16}\b/],
    ['private key', /BEGIN (?:[A-Z]+ )?PRIVATE KEY/],
    ['secret assignment', /\b(?:token|secret|password|passwd|api[_-]?key)\b["']?\s*[:=]\s*["']?[A-Za-z0-9+/_-]{16,}/i],
    ['long hex string', /\b[0-9a-f]{64}\b/i],
    ['non-loopback ip', /\b(?!127\.\d+\.\d+\.\d+\b)(?!0\.0\.0\.0\b)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/],
    ['home path', new RegExp(`(?:/home|/Users)/(?!${PLACEHOLDER_USER}(?:[/\\s"'\`)]|$))[A-Za-z_][\\w.-]*`)],
    ['machine path', /(?:^|[\s"'`=(])(?:\/media|\/mnt|\/run\/media|\/root)\/[A-Za-z_][\w.-]*|[A-Za-z]:\\Users\\/],
    ['email', /\b[\w.+-]+@(?!users\.noreply\.github\.com\b)[\w-]+(?:\.[\w-]+)+/i],
  ];
  const strings: [string, (l: string) => boolean][] = [];
  if (machine.userName && machine.userName.length >= 3) strings.push(['user name', (l) => hasWholeWord(l, machine.userName!)]);
  if (machine.home && machine.home.length > 1) strings.push(['home folder', (l) => l.includes(machine.home!)]);
  if (machine.repoRoot && machine.repoRoot.length > 1) strings.push(['repository root', (l) => l.includes(machine.repoRoot!)]);
  text.split('\n').forEach((raw, i) => {
    if (raw.includes(MARK)) return;
    for (const [rule, re] of rules) if (re.test(raw)) found.push({ rule, line: i + 1, sample: raw.trim().slice(0, 80) });
    for (const [rule, test] of strings) if (test(raw)) found.push({ rule, line: i + 1, sample: raw.trim().slice(0, 80) });
  });
  return found;
}

/** The text of `function speakLiveName` (the `live:name` path), up to the closing brace at column 0. Empty when absent. */
function liveNameBody(text: string): { start: number; end: number } {
  const start = text.indexOf('function speakLiveName');
  if (start === -1) return { start: -1, end: -1 };
  const close = text.indexOf('\n}', start);
  return { start, end: close === -1 ? text.length : close };
}

/**
 * Where a source file speaks with the Browser_Voice outside the `live:name` path (R13.3): every `speechSynthesis.speak(`
 * and `new SpeechSynthesisUtterance(` must sit inside `speakLiveName`, and each may appear once. Empty list means clean.
 */
export function speechOutsideLiveName(files: Record<string, string>): string[] {
  const bad: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const body = liveNameBody(text);
    for (const needle of ['speechSynthesis.speak(', 'new SpeechSynthesisUtterance(']) {
      const at: number[] = [];
      for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1)) at.push(i);
      for (const i of at) if (i < body.start || i > body.end || body.start === -1) bad.push(`${name}: ${needle} outside speakLiveName`);
      if (at.length > 1) bad.push(`${name}: ${needle} appears ${at.length} times`);
    }
  }
  return bad;
}
