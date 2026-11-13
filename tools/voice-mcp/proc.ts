// Child processes and redaction for the Voice_MCP_Server (R1.5, R1.6, R1.10, R1.11, R3.4, R8.1, R11).
// Only `node:` imports. No console.log and no stdout writes: stdout belongs to the protocol (R1.4).
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository_Root, resolved from this file and never from the working directory (R1.7). */
export const REPO_ROOT: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Names a child may inherit (R1.6). Each one is read by serve.sh, build-audio or ffmpeg.
 * ZONOS3_ACCESS_TOKEN is deliberately absent (R8.1). ZONOS3_DIR is not here either:
 * it is added only through `opts.zonos3Dir` for the Serve_Script (R3.4).
 */
export const ENV_ALLOW_LIST: readonly string[] = ['PATH', 'XDG_RUNTIME_DIR', 'TMPDIR'];

export const OUTPUT_TAIL_CHARS = 2000;
const MAX_STREAM_BYTES = 4 * 1024 * 1024;
const STREAM_DRAIN_MS = 500;

export interface RunOptions {
  /** Kill the child (SIGTERM, then SIGKILL after `killGraceMs`) when this many ms pass. */
  timeoutMs?: number;
  /** Kill the child when this signal aborts. */
  signal?: AbortSignal;
  /** Grace between SIGTERM and SIGKILL. Default 10 000 ms. */
  killGraceMs?: number;
  /** Value for ZONOS3_DIR. Only the Serve_Script call passes it. Never put in an argument (R3.4). */
  zonos3Dir?: string;
  /** Environment to filter. Defaults to process.env. */
  baseEnv?: NodeJS.ProcessEnv;
  /** Extra values to redact from `output` (for example the ZONOS3_DIR value). */
  secrets?: readonly string[];
}

export interface RunResult {
  /** Exit code, or null when the child ended by signal or never started. */
  code: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  aborted: boolean;
  /** Set when the process could not start (for example ENOENT). */
  spawnError?: string;
  /** Raw captured streams. Callers must pass them through redact() before they leave the process. */
  stdout: string;
  stderr: string;
  /** stdout then stderr, joined, redacted, then cut to the last 2 000 characters (R11.3, R11.6). */
  output: string;
}

/** Builds the child environment from the allow-list only (R1.6). */
export function childEnv(base: NodeJS.ProcessEnv = process.env, zonos3Dir?: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of ENV_ALLOW_LIST) {
    const v = base[name];
    if (typeof v === 'string' && v !== '') env[name] = v;
  }
  if (zonos3Dir !== undefined && zonos3Dir !== '') env.ZONOS3_DIR = zonos3Dir;
  return env;
}

function currentUserName(): string {
  try {
    const n = os.userInfo().username;
    if (n) return n;
  } catch {
    // fall through to the environment
  }
  return process.env.USER ?? process.env.LOGNAME ?? '';
}

export interface SecretValues {
  /** Exact, case-sensitive strings to replace. */
  literals: string[];
  /** Matched only as a whole word (not touching a letter, a digit or `_`). */
  words: string[];
}

/**
 * Secret_Values that exist and are not empty (R11.1): ZONOS3_DIR, the Repository_Root, the home
 * folder, the Serve_Script runtime folder and the user name (whole word). The Session_Token is not
 * read here: the server never touches it (R8.1), and children never receive it.
 */
export function secretValues(extra: readonly string[] = [], base: NodeJS.ProcessEnv = process.env): SecretValues {
  const runtime = path.join(base.XDG_RUNTIME_DIR || '/tmp', 'deadair-zonos3');
  const candidates = [...extra, REPO_ROOT, os.homedir(), runtime];
  const literals = [...new Set(candidates.filter((v) => typeof v === 'string' && v !== ''))];
  const user = currentUserName();
  const words = user ? [user] : [];
  return { literals, words };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Replaces every Secret_Value in `text` with `***`, longest first (R11.1, R11.2). */
export function redact(text: string, secrets: SecretValues = secretValues()): string {
  const items: { value: string; word: boolean }[] = [
    ...secrets.literals.filter((v) => v !== '').map((value) => ({ value, word: false })),
    ...secrets.words.filter((v) => v !== '').map((value) => ({ value, word: true })),
  ];
  items.sort((a, b) => b.value.length - a.value.length);
  let out = text;
  for (const it of items) {
    if (it.word) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(it.value)}(?![\\p{L}\\p{N}_])`, 'gu');
      out = out.replace(re, '***');
    } else {
      out = out.split(it.value).join('***');
    }
  }
  return out;
}

/** Redacts the joined text, then keeps its last 2 000 characters (R11.3). */
export function redactTail(text: string, secrets: SecretValues = secretValues()): string {
  const r = redact(text, secrets);
  return r.length > OUTPUT_TAIL_CHARS ? r.slice(r.length - OUTPUT_TAIL_CHARS) : r;
}

function collect(chunks: Buffer[], size: { n: number }, chunk: Buffer): void {
  chunks.push(chunk);
  size.n += chunk.length;
  while (size.n > MAX_STREAM_BYTES && chunks.length > 1) {
    size.n -= chunks.shift()!.length;
  }
}

/**
 * Runs one child process: no shell, stdin ignored, stdout and stderr captured, cwd = Repository_Root,
 * environment from the allow-list. Every argument is one array element, so values with spaces, quotes,
 * `;`, `$`, a backtick or a newline reach the child unchanged (R1.11). Never rejects.
 */
export function run(file: string, args: readonly string[], opts: RunOptions = {}): Promise<RunResult> {
  const secrets = secretValues(opts.secrets ?? (opts.zonos3Dir ? [opts.zonos3Dir] : []));
  const emptyResult = (spawnError: string): RunResult => ({
    code: null, signal: null, timedOut: false, aborted: false, spawnError,
    stdout: '', stderr: '', output: redactTail(spawnError, secrets),
  });
  if (opts.signal?.aborted) {
    return Promise.resolve({ ...emptyResult(''), aborted: true, output: '' });
  }

  return new Promise<RunResult>((resolve) => {
    let child;
    try {
      child = spawn(file, [...args], {
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd: REPO_ROOT,
        env: childEnv(opts.baseEnv ?? process.env, opts.zonos3Dir),
        windowsHide: true,
      });
    } catch (e) {
      resolve(emptyResult(String((e as NodeJS.ErrnoException).code ?? 'spawn_failed')));
      return;
    }

    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const outSize = { n: 0 };
    const errSize = { n: 0 };
    child.stdout.on('data', (c: Buffer) => collect(out, outSize, c));
    child.stderr.on('data', (c: Buffer) => collect(err, errSize, c));

    let timedOut = false;
    let aborted = false;
    let settled = false;
    let killTimer: NodeJS.Timeout | undefined;
    let timeoutTimer: NodeJS.Timeout | undefined;
    let spawnError: string | undefined;

    const kill = (): void => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      }, opts.killGraceMs ?? 10_000);
      killTimer.unref();
    };
    const onAbort = (): void => {
      aborted = true;
      kill();
    };

    if (opts.timeoutMs !== undefined) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        kill();
      }, opts.timeoutMs);
    }
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      opts.signal?.removeEventListener('abort', onAbort);
      // Decode once, after all chunks, so a multibyte character or a secret split across chunks stays whole (R11.6).
      const stdout = Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8');
      const result: RunResult = {
        code, signal, timedOut, aborted, stdout, stderr,
        output: redactTail(stdout + (stdout && stderr && !stdout.endsWith('\n') ? '\n' : '') + stderr, secrets),
      };
      if (spawnError) {
        result.spawnError = spawnError;
        result.output = redactTail(spawnError + (result.output ? '\n' + result.output : ''), secrets);
      }
      resolve(result);
    };

    child.on('error', (e: NodeJS.ErrnoException) => {
      spawnError = String(e.code ?? 'spawn_failed');
      finish(null, null);
    });
    // A daemon started by `serve.sh start` can keep the pipes open after the script exits.
    // Settle on `exit`, then give the streams a short moment to drain and release them.
    child.on('exit', (code, signal) => {
      const t = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(code, signal);
      }, STREAM_DRAIN_MS);
      t.unref();
      child.on('close', () => {
        clearTimeout(t);
        finish(code, signal);
      });
    });
  });
}
