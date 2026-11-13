// Reader and writer for the untracked `.env.local` file (voice-mcp, R3).
// No console output here: the MCP server owns stdout and redacts stderr.
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ENV_MAX_BYTES = 65_536;
const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** Repository_Root, resolved from this file and never from the working directory (R1.7). */
export const REPO_ROOT: string = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function trimSpTab(s: string): string {
  return s.replace(/^[ \t]+|[ \t]+$/g, '');
}

/**
 * Parse env text. Lines end with LF or CRLF. `KEY=VALUE` lines become entries; every
 * other line is skipped without error. The last entry of a key wins. One matching pair
 * of outer quotes is removed from VALUE (R3.7, R3.8, R3.11, R3.12).
 */
export function parseEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (const rawLine of body.split('\n')) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = trimSpTab(line.slice(0, eq));
    if (!KEY_RE.test(key)) continue;
    let value = trimSpTab(line.slice(eq + 1));
    if (value.length >= 2) {
      const first = value[0];
      if ((first === '"' || first === "'") && value[value.length - 1] === first) {
        value = value.slice(1, -1);
      }
    }
    out.set(key, value);
  }
  return out;
}

/**
 * Format a map as `KEY=VALUE` lines, each ended by one LF. The value is always wrapped in
 * double quotes, because trimming and quote removal would make a raw value lossy (R3.9).
 * An empty map gives empty text.
 */
export function printEnv(entries: ReadonlyMap<string, string>): string {
  let out = '';
  for (const [key, value] of entries) out += `${key}="${value}"\n`;
  return out;
}

export type ZonosDirResult =
  | { ok: true; dir: string }
  | { ok: false; code: 'config_missing'; message: string };

const MISSING: ZonosDirResult = {
  ok: false,
  code: 'config_missing',
  message: 'ZONOS3_DIR is missing or invalid in .env.local. See .env.local.example.',
};

function readLimited(file: string): Buffer | null {
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(ENV_MAX_BYTES + 1);
    let total = 0;
    while (total < buf.length) {
      const n = readSync(fd, buf, total, buf.length - total, null);
      if (n === 0) break;
      total += n;
    }
    return total > ENV_MAX_BYTES ? null : buf.subarray(0, total);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/**
 * Read `ZONOS3_DIR` from `<root>/.env.local` as the file is right now (R3.1). A relative
 * value is resolved against the Repository_Root. Any failure gives `config_missing` with
 * a message that names the key and carries no path (R3.5).
 */
export function readZonosDir(root: string = REPO_ROOT): ZonosDirResult {
  const buf = readLimited(resolve(root, '.env.local'));
  if (buf === null) return MISSING;
  const value = parseEnv(new TextDecoder('utf-8').decode(buf)).get('ZONOS3_DIR');
  if (value === undefined || value === '') return MISSING;
  const dir = resolve(root, value);
  try {
    if (!statSync(dir).isDirectory()) return MISSING;
  } catch {
    return MISSING;
  }
  return { ok: true, dir };
}
