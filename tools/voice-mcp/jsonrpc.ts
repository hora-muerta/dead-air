// Hand-written JSON-RPC 2.0 / MCP loop over stdio (R1.1 to R1.4, R1.8, R1.12, R6.6).
// Only `node:` imports. No console.log and no direct stdout writes except complete protocol messages (R1.4).

/** Newest first. `initialize` echoes the client's version when it is in this list, else answers the first one. */
export const SUPPORTED_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
export const MAX_LINE_BYTES = 1024 * 1024;

export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;

/** A JSON-RPC error. Thrown by tool handlers (for example an unknown `lang`) and turned into an error response. */
export class RpcError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

export type ToolOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; code: string; message: string; output?: string; warning?: string };

export interface ToolSchema {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
  additionalProperties: false;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: ToolSchema;
  annotations: { readOnlyHint: boolean };
  handler: (args: Record<string, unknown>) => Promise<ToolOutcome>;
}

export interface RpcOptions {
  tools: readonly ToolDef[];
  serverInfo: { name: string; version: string };
  /** Applied to every string value of every outgoing message (R11.1). */
  sanitize?: (s: string) => string;
  /** Diagnostic text. Must go to standard error (R1.4). */
  log?: (s: string) => void;
}

type Id = string | number | null;
type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string | number => typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));

function mapStrings(v: unknown, f: (s: string) => string): unknown {
  if (typeof v === 'string') return f(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, f));
  if (isObject(v)) {
    const out: Json = {};
    for (const [k, x] of Object.entries(v)) out[k] = mapStrings(x, f);
    return out;
  }
  return v;
}

/** The text of an error message, cut to 200 characters (R11.5). */
export function shortMessage(s: string): string {
  return s.length > 200 ? s.slice(0, 199) + '…' : s;
}

export function toolResult(out: ToolOutcome): Json {
  const body: Json = out.ok
    ? out.data
    : { code: out.code, message: shortMessage(out.message), ...(out.output ? { output: out.output } : {}), ...(out.warning ? { warning: out.warning } : {}) };
  return { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body, ...(out.ok ? {} : { isError: true }) };
}

export interface Rpc {
  /** Handles one framed line. Resolves to the serialized reply, or null when no reply is due. */
  handleLine(line: string): Promise<string | null>;
  /** Reply for a line over the size limit. */
  oversize(): string;
}

export function createRpc(opts: RpcOptions): Rpc {
  const sanitize = opts.sanitize ?? ((s: string) => s);
  const log = opts.log ?? ((): void => {});
  const toolByName = new Map(opts.tools.map((t) => [t.name, t]));

  const serialize = (msg: Json): string => JSON.stringify(mapStrings(msg, sanitize));
  const ok = (id: Id, result: unknown): string => serialize({ jsonrpc: '2.0', id, result });
  const fail = (id: Id, code: number, message: string): string => serialize({ jsonrpc: '2.0', id, error: { code, message: shortMessage(message) } });

  async function callTool(id: Id, params: unknown): Promise<string> {
    if (!isObject(params) || typeof params.name !== 'string') return fail(id, INVALID_PARAMS, 'tools/call needs a string "name"');
    const tool = toolByName.get(params.name);
    if (!tool) return fail(id, INVALID_PARAMS, `Unknown tool: ${params.name.slice(0, 40)}`);
    const args = params.arguments === undefined ? {} : params.arguments;
    if (!isObject(args)) return fail(id, INVALID_PARAMS, '"arguments" must be an object');
    // R6.6: an unknown key is refused before anything else looks at the arguments.
    const allowed = Object.keys(tool.inputSchema.properties);
    const extra = Object.keys(args).find((k) => !allowed.includes(k));
    if (extra !== undefined) return fail(id, INVALID_PARAMS, `Unexpected argument "${extra.slice(0, 40)}". Allowed: ${allowed.join(', ') || 'none'}`);
    try {
      return ok(id, toolResult(await tool.handler(args)));
    } catch (e) {
      if (e instanceof RpcError) return fail(id, e.code, e.message);
      log(`tool ${tool.name} failed: ${(e as Error).message}`);
      return fail(id, INTERNAL_ERROR, 'internal error');
    }
  }

  async function handleLine(line: string): Promise<string | null> {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return fail(null, PARSE_ERROR, 'Parse error');
    }
    if (Array.isArray(msg)) return fail(null, INVALID_REQUEST, 'Batches are not supported');
    if (!isObject(msg)) return fail(null, INVALID_REQUEST, 'Invalid request');
    const hasId = 'id' in msg;
    if (hasId && !isId(msg.id)) return fail(null, INVALID_REQUEST, 'Invalid request id');
    const id: Id = hasId ? (msg.id as string | number) : null;
    // A response sent by the client (no method): nothing to do.
    if (!('method' in msg) && hasId && ('result' in msg || 'error' in msg)) return null;
    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return hasId ? fail(id, INVALID_REQUEST, 'Invalid request') : null;
    if (!hasId) return null; // notification: never a reply

    switch (msg.method) {
      case 'initialize': {
        const v = isObject(msg.params) ? msg.params.protocolVersion : undefined;
        const protocolVersion = typeof v === 'string' && SUPPORTED_VERSIONS.includes(v) ? v : SUPPORTED_VERSIONS[0]!;
        return ok(id, { protocolVersion, capabilities: { tools: {} }, serverInfo: opts.serverInfo });
      }
      case 'ping':
        return ok(id, {});
      case 'tools/list':
        return ok(id, {
          tools: opts.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })),
        });
      case 'tools/call':
        return callTool(id, msg.params);
      default:
        return fail(id, METHOD_NOT_FOUND, `Method not found: ${msg.method.slice(0, 40)}`);
    }
  }

  return { handleLine, oversize: () => fail(null, INVALID_REQUEST, 'Line is over 1 MiB') };
}

/**
 * Splits a byte stream into lines. A line over `max` bytes is dropped, `onOversize` is called once for it,
 * and the rest of that line is skipped up to its newline (R1: 1 MiB limit).
 */
export function createLineSplitter(onLine: (line: string) => void, onOversize: () => void, max: number = MAX_LINE_BYTES) {
  let parts: Buffer[] = [];
  let size = 0;
  let discarding = false;
  const emit = (tail: Buffer): void => {
    const text = Buffer.concat([...parts, tail]).toString('utf8').replace(/\r$/, '');
    parts = [];
    size = 0;
    if (text.trim() !== '') onLine(text);
  };
  return {
    push(chunk: Buffer): void {
      let pos = 0;
      while (pos < chunk.length) {
        const nl = chunk.indexOf(10, pos);
        const end = nl === -1 ? chunk.length : nl;
        const seg = chunk.subarray(pos, end);
        if (!discarding) {
          if (size + seg.length > max) {
            onOversize();
            parts = [];
            size = 0;
            discarding = nl === -1;
          } else if (nl === -1) {
            parts.push(seg);
            size += seg.length;
          } else {
            emit(seg);
          }
        } else if (nl !== -1) {
          discarding = false;
        }
        pos = nl === -1 ? chunk.length : nl + 1;
      }
    },
    end(): void {
      if (!discarding && size > 0) emit(Buffer.alloc(0));
    },
  };
}

/** Runs the loop on a readable and a writable. Resolves when the input ends and every request is answered. */
export function runStdio(rpc: Rpc, input: NodeJS.ReadableStream, output: { write(s: string): unknown }): Promise<void> {
  const pending = new Set<Promise<void>>();
  const send = (s: string | null): void => {
    if (s !== null) output.write(s + '\n');
  };
  const splitter = createLineSplitter(
    (line) => {
      const p: Promise<void> = rpc.handleLine(line).then(send, () => {});
      pending.add(p);
      void p.then(() => pending.delete(p));
    },
    () => send(rpc.oversize()),
  );
  return new Promise<void>((resolve) => {
    input.on('data', (c: Buffer | string) => splitter.push(typeof c === 'string' ? Buffer.from(c) : c));
    input.on('end', () => {
      splitter.end();
      void Promise.all([...pending]).then(() => resolve());
    });
  });
}
