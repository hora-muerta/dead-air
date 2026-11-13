// Voice_MCP_Server: stdio MCP server for Dead Air voice lines. Run as `node tools/voice-mcp/server.ts`.
// Only `node:` imports and repository files. Stdout carries protocol messages only (R1.4); logs go to stderr, redacted.
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipFile } from '../../src/engine/assets.ts';
import { checkClip } from '../../src/engine/clip-checks.ts';
import type { CastEntry, Lang, Line } from '../../src/engine/types.ts';
import { ROOT, catalog, checkId, hostVoice, pendingReason, readCast, readManifest, voiceCleared } from '../line-catalog.ts';
import { readZonosDir } from './env.ts';
import { INVALID_PARAMS, RpcError, createRpc, runStdio } from './jsonrpc.ts';
import type { ToolDef, ToolOutcome } from './jsonrpc.ts';
import { KILL_GRACE_MS, createRenderer, installShutdown } from './lifecycle.ts';
import type { BuildResult, Renderer, ServeCommand, ServeResult } from './lifecycle.ts';
import { REPO_ROOT, redact, run, secretValues } from './proc.ts';

export const SERVER_INFO = { name: 'dead-air-voice', version: '0.1.0' } as const;
export const MEASURE_TIMEOUT_MS = 30_000;

export interface ServerOptions {
  /** Repository_Root. Defaults to the folder resolved from this file (R1.7). Tests pass a temp copy. */
  root?: string;
  /** Shared render lifecycle. Defaults to a real one wired to serve.sh and build-audio. Tests pass stubs. */
  renderer?: Renderer;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const fail = (code: string, message: string): ToolOutcome => ({ ok: false, code, message });

function idError(id: unknown, lines: Line[]): ToolOutcome | Line {
  const c = checkId(id, lines);
  if (c.ok) return c.line;
  return fail(c.code, c.code === 'invalid_id' ? 'id is missing or is not a valid Line_Id' : 'id is not in the Line_Catalog');
}

// ---------------------------------------------------------------- list_lines

const LIST_LANGS = ['en', 'es', 'all'] as const;

function listLines(root: string, args: Record<string, unknown>): ToolOutcome {
  const lang = args.lang === undefined ? 'en' : args.lang;
  if (typeof lang !== 'string' || !(LIST_LANGS as readonly string[]).includes(lang)) {
    throw new RpcError(INVALID_PARAMS, 'lang must be one of: en, es, all');
  }
  const lines = catalog(root);
  const manifest = readManifest(root);
  let cast: CastEntry[] = [];
  try {
    cast = readCast(root);
  } catch {
    // No readable cast: no render key can match, so clips with a good file stay stale. Never an error here (R3.6).
  }
  const hosts: Record<Lang, CastEntry | undefined> = { en: hostVoice(cast, 'en'), es: hostVoice(cast, 'es') };
  const pending: { id: string; kind: string; lang: Lang; text: string; reason: string; world: boolean }[] = [];
  for (const l of lines) {
    if (lang !== 'all' && l.lang !== lang) continue;
    const reason = pendingReason(l, manifest, hosts[l.lang], root);
    if (reason) pending.push({ id: l.id, kind: l.kind, lang: l.lang, text: l.text, reason, world: l.kind === 'world_clip' });
  }
  // System and stinger Lines first, each group in catalog order (the sort is stable).
  const ordered = [...pending.filter((p) => !p.world), ...pending.filter((p) => p.world)];
  return { ok: true, data: { lines: ordered.map(({ id, kind, lang: lg, text, reason }) => ({ id, kind, lang: lg, text, reason })) } };
}

// ---------------------------------------------------------------- measure

async function measure(root: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  const lines = catalog(root);
  const found = idError(args.id, lines);
  if (!('id' in found)) return found;
  const line = found;
  const file = join(root, 'public', clipFile(line.id));
  const rel = clipFile(line.id);
  if (!existsSync(file)) return fail('no_audio', 'the clip file does not exist');

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), MEASURE_TIMEOUT_MS);
  const opt = { signal: ctl.signal, killGraceMs: 1000 } as const;
  type Probe = { kind: 'ok'; sec: number } | { kind: 'no_audio' } | { kind: 'tool_missing'; tool: string } | { kind: 'timeout' };

  const probe = async (f: string): Promise<Probe> => {
    const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], opt);
    if (r.aborted || r.timedOut) return { kind: 'timeout' };
    if (r.spawnError === 'ENOENT') return { kind: 'tool_missing', tool: 'ffprobe' };
    const sec = Number(r.stdout.trim());
    if (r.code !== 0 || r.stdout.trim() === '' || !Number.isFinite(sec) || sec < 0) return { kind: 'no_audio' };
    return { kind: 'ok', sec: round2(sec) };
  };
  const loudness = async (): Promise<{ kind: 'ok'; lufs: number } | Exclude<Probe, { kind: 'ok' }>> => {
    const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], opt);
    if (r.aborted || r.timedOut) return { kind: 'timeout' };
    if (r.spawnError === 'ENOENT') return { kind: 'tool_missing', tool: 'ffmpeg' };
    const m = [...r.stderr.matchAll(/I:\s+(-?\d+(?:\.\d+)?) LUFS/g)].pop();
    if (r.code !== 0 || !m) return { kind: 'no_audio' };
    return { kind: 'ok', lufs: Number(m[1]) };
  };

  try {
    const sceneMates = line.scene && line.kind === 'world_clip'
      ? lines.filter((l) => l.scene === line.scene && l.lang === line.lang && l.id !== line.id)
      : [];
    const [dur, lou, mates] = await Promise.all([
      probe(file),
      loudness(),
      Promise.all(sceneMates.map(async (m) => {
        const f = join(root, 'public', clipFile(m.id));
        const res: Probe = existsSync(f) ? await probe(f) : { kind: 'no_audio' };
        return { line: m, res };
      })),
    ]);
    const all: Probe[] = [dur, lou.kind === 'ok' ? { kind: 'ok', sec: 0 } : lou, ...mates.map((m) => m.res)];
    if (ctl.signal.aborted || all.some((p) => p.kind === 'timeout')) return fail('timeout', 'measure took longer than 30 seconds');
    const missing = all.find((p) => p.kind === 'tool_missing');
    if (missing && missing.kind === 'tool_missing') return fail('tool_missing', `${missing.tool} is not installed`);
    if (dur.kind !== 'ok' || lou.kind !== 'ok') return fail('no_audio', 'the clip cannot be decoded as audio');

    const durationSec = dur.sec;
    const integratedLufs = lou.lufs;
    const gate = checkClip({ durationSec, lufs: integratedLufs });
    const data: Record<string, unknown> = { id: line.id, file: rel, durationSec, integratedLufs, withinGate: gate.ok };
    if (!gate.ok) data.reasons = gate.reasons;
    if (line.scene && line.kind === 'world_clip') {
      const missingIds = mates.filter((m) => m.res.kind !== 'ok').map((m) => m.line.id);
      if (missingIds.length > 0) {
        data.sceneSequenceSec = null;
        data.sceneWithinLimit = null;
        data.sceneMissing = missingIds;
      } else {
        const total = round2(durationSec + mates.reduce((s, m) => s + (m.res.kind === 'ok' ? m.res.sec : 0), 0));
        data.sceneSequenceSec = total;
        data.sceneWithinLimit = total <= 90;
      }
    }
    return { ok: true, data };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- render_line

const SERVE_SCRIPT = join(REPO_ROOT, 'tools', 'zonos3', 'serve.sh');

/** The real lifecycle: `serve` and `build` run child processes through proc.run (R1.5, R1.6, R3.4). */
export function createRealRenderer(): Renderer {
  return createRenderer({
    killGraceMs: KILL_GRACE_MS,
    async serve(cmd: ServeCommand, o): Promise<ServeResult> {
      // ZONOS3_DIR goes into the child environment only, never into args (R3.4).
      const r = await run(SERVE_SCRIPT, [cmd], { signal: o.signal, killGraceMs: KILL_GRACE_MS, zonos3Dir: o.zonos3Dir });
      return { code: r.code, output: r.output };
    },
    async build(o): Promise<BuildResult> {
      const r = await run(
        process.execPath,
        ['tools/build-audio.ts', '--engine', 'zonos3', '--line', o.tag ?? ''],
        { signal: o.signal, killGraceMs: KILL_GRACE_MS, secrets: [o.zonos3Dir] },
      );
      let payload: unknown;
      const last = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '').pop();
      if (last) {
        try {
          payload = JSON.parse(last);
        } catch {
          payload = undefined;
        }
      }
      const ok = r.code === 0 && typeof payload === 'object' && payload !== null && (payload as { ok?: unknown }).ok === true;
      return { ok, output: r.output, payload };
    },
  });
}

function isPendingNow(root: string, line: Line): boolean {
  let cast: CastEntry[] = [];
  try {
    cast = readCast(root);
  } catch {
    // unreadable cast: the Line counts as pending
  }
  return pendingReason(line, readManifest(root), hostVoice(cast, line.lang), root) !== null;
}

function upToDateOutcome(root: string, line: Line): ToolOutcome {
  const e = readManifest(root).find((m) => m.ref === line.id);
  return {
    ok: true,
    data: {
      id: line.id, status: 'up_to_date', file: clipFile(line.id),
      durationSec: e?.durationSec ?? null, integratedLufs: e?.integratedLufs ?? null, voiceId: e?.voiceId ?? `host-${line.lang}`,
      humanListen: 'needed',
    },
  };
}

async function renderLine(root: string, renderer: Renderer, args: Record<string, unknown>): Promise<ToolOutcome> {
  const lines = catalog(root);
  const found = idError(args.id, lines);
  if (!('id' in found)) return found;
  const line = found;

  const v = voiceCleared(line.lang, root);
  if (!v.ok) return fail('voice_not_cleared', v.message);

  const cfg = readZonosDir(root); // read now, no process started on failure (R3.1, R3.5)
  if (!cfg.ok) return fail(cfg.code, cfg.message);

  if (!isPendingNow(root, line)) return upToDateOutcome(root, line);

  const out = await renderer.render({ zonos3Dir: cfg.dir, tag: line.id, isPending: () => isPendingNow(root, line) });
  const warn = 'warning' in out && out.warning ? { warning: out.warning } : {};

  switch (out.status) {
    case 'up_to_date':
      return upToDateOutcome(root, line);
    case 'rendered': {
      const p = out.build.payload as { entry?: { file?: unknown; durationSec?: unknown; integratedLufs?: unknown; voiceId?: unknown } } | undefined;
      const e = p?.entry ?? {};
      return {
        ok: true,
        data: {
          id: line.id, status: 'rendered', file: clipFile(line.id),
          durationSec: e.durationSec ?? null, integratedLufs: e.integratedLufs ?? null,
          engine: 'zonos3', voiceId: e.voiceId ?? v.voice.voiceId, humanListen: 'needed', ...warn,
        },
      };
    }
    case 'build_failed': {
      const p = out.build.payload as { ok?: unknown; code?: unknown; reasons?: unknown } | undefined;
      const reasons = Array.isArray(p?.reasons) ? p.reasons.filter((r): r is string => typeof r === 'string') : [];
      switch (p?.code) {
        case 'server_down':
          return { ok: false, code: 'server_unavailable', message: 'the ZONOS3 server is not answering', ...warn };
        case 'auth':
          return { ok: false, code: 'render_failed', message: 'authentication failed', ...warn };
        case 'gate_failed':
          return { ok: false, code: 'gate_failed', message: `the clip failed the audio gate: ${reasons.join('; ')}`, ...warn };
        default:
          return { ok: false, code: 'render_failed', message: reasons.length ? reasons.join('; ') : 'the render step failed', output: out.build.output, ...warn };
      }
    }
    case 'error':
      return { ok: false, code: out.code, message: out.message, ...warn };
  }
}

// ---------------------------------------------------------------- tools and server

const ID_PROPERTY = { type: 'string', description: 'A Line_Id from the Line_Catalog, for example "tower/f1_lobby/en".' } as const;

/** The three tools this server lists. */
export function buildTools(opts: ServerOptions = {}): ToolDef[] {
  const root = opts.root ?? ROOT;
  const renderer = opts.renderer ?? createRealRenderer();
  return [
    {
      name: 'list_lines',
      description: 'List the catalog lines that still need audio, system phrases and the stinger first. Reads files only.',
      inputSchema: {
        type: 'object',
        properties: { lang: { type: 'string', enum: ['en', 'es', 'all'], default: 'en', description: 'Language to list. Default en.' } },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      handler: async (args) => listLines(root, args),
    },
    {
      name: 'measure',
      description: 'Measure duration and integrated loudness of one clip on disk against the audio gate. Writes nothing.',
      inputSchema: { type: 'object', properties: { id: ID_PROPERTY }, required: ['id'], additionalProperties: false },
      annotations: { readOnlyHint: true },
      handler: (args) => measure(root, args),
    },
    {
      name: 'render_line',
      description: 'Render one catalog line with ZONOS3 through build-audio. Starts the ZONOS3 server only for the render. Needs approval. Every result needs a human listen.',
      inputSchema: { type: 'object', properties: { id: ID_PROPERTY }, required: ['id'], additionalProperties: false },
      annotations: { readOnlyHint: false },
      handler: (args) => renderLine(root, renderer, args),
    },
  ];
}

export function createServer(opts: ServerOptions = {}) {
  const secrets = secretValues();
  const sanitize = (s: string): string => redact(s, secrets);
  const log = (s: string): void => console.error(sanitize(s));
  return createRpc({ tools: buildTools(opts), serverInfo: SERVER_INFO, sanitize, log });
}

function isMain(): boolean {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  const renderer = createRealRenderer();
  const rpc = createServer({ renderer });
  process.stdin.resume();
  const done = runStdio(rpc, process.stdin, process.stdout);
  // Abort a running render, stop an owned ZONOS3 server, then exit (R7.6).
  installShutdown(renderer, { stdin: process.stdin, proc: process, exit: (c) => process.exit(c) });
  void done;
}
