// Render lifecycle for the Voice_MCP_Server (R7.1 to R7.13).
// One FIFO queue, one render at a time, a record of who started the ZONOS3_Server, and a `stop`
// that runs exactly once per call when the server is owned. `serve` and `build` are injected, so tests
// use stubs and fake timers. No imports and no stdout writes: stdout belongs to the protocol (R1.4).

export const STATUS_LIMIT_MS = 10_000;
export const STOP_LIMIT_MS = 30_000;
export const RENDER_LIMIT_MS = 300_000;
/** Grace between the abort (SIGTERM in `proc.run`) and giving up on a step. Pass the same value as `killGraceMs`. */
export const KILL_GRACE_MS = 10_000;
export const MAX_WAITING = 20;
export const STOP_WARNING = 'ZONOS3 may still be running; stop it by hand';

export type ServeCommand = 'status' | 'start' | 'stop';

export interface ServeResult {
  /** Exit code, or null when the child ended by signal or never started. */
  code: number | null;
  /** Redacted output of the Serve_Script. */
  output: string;
}

export interface BuildResult {
  /** True only when the Build_Audio_Step committed the clip. */
  ok: boolean;
  /** Redacted output tail, or the parsed result line; the caller maps it (task 6.2). */
  output: string;
  /** Anything the caller wants to carry through, for example the parsed JSON line of `--line`. */
  payload?: unknown;
}

export interface TimerApi {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RendererDeps {
  /** Runs `serve.sh <cmd>`. Must end its child process when `opts.signal` aborts. */
  serve(cmd: ServeCommand, opts: { signal: AbortSignal; zonos3Dir: string }): Promise<ServeResult>;
  /** Runs the Build_Audio_Step for one Line. Must end its child process when `opts.signal` aborts. */
  build(opts: { signal: AbortSignal; zonos3Dir: string; tag?: string }): Promise<BuildResult>;
  timers?: TimerApi;
  /** Defaults to 10 000 ms. */
  killGraceMs?: number;
}

export interface RenderRequest {
  /** Validated folder (R3.5). Goes to the Serve_Script environment only (R3.4). */
  zonos3Dir: string;
  /** Called after dequeue. When it returns false the call ends as `up_to_date` and starts nothing (R9.5). */
  isPending?: () => boolean | Promise<boolean>;
  /** Opaque label handed to `build` (the Line_Id), so one shared renderer serves many Lines. */
  tag?: string;
}

export type RenderErrorCode = 'server_unavailable' | 'render_failed' | 'timeout';

export type RenderOutcome =
  | { status: 'rendered'; build: BuildResult; warning?: string }
  | { status: 'build_failed'; build: BuildResult; warning?: string }
  | { status: 'up_to_date' }
  | { status: 'error'; code: RenderErrorCode; message: string; warning?: string };

export interface Renderer {
  render(req: RenderRequest): Promise<RenderOutcome>;
  /** Ends a running render, stops an owned server, resolves when `stop` ends or after 30 s (R7.6). */
  shutdown(): Promise<void>;
  /** True while this process holds the record that it started the ZONOS3_Server. */
  readonly owned: boolean;
  readonly waiting: number;
}

const realTimers: TimerApi = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
};

type Limited<T> =
  | { kind: 'done'; value: T }
  | { kind: 'timeout' }
  | { kind: 'aborted' }
  | { kind: 'error' };

/**
 * Runs one step with an optional own time limit and an optional parent signal. On limit or abort the
 * step's signal aborts (the child gets SIGTERM, then SIGKILL after the grace) and the result comes back
 * when the step settles or when the grace ends, whichever is first.
 */
function limited<T>(
  start: (signal: AbortSignal) => Promise<T>,
  o: { ms?: number; parent?: AbortSignal; timers: TimerApi; graceMs: number },
): Promise<Limited<T>> {
  const ctl = new AbortController();
  return new Promise<Limited<T>>((resolve) => {
    let finished = false;
    let reason: 'timeout' | 'aborted' | undefined;
    let limitTimer: unknown;
    let graceTimer: unknown;
    const onParent = (): void => cancel('aborted');
    const finish = (r: Limited<T>): void => {
      if (finished) return;
      finished = true;
      if (limitTimer !== undefined) o.timers.clearTimeout(limitTimer);
      if (graceTimer !== undefined) o.timers.clearTimeout(graceTimer);
      o.parent?.removeEventListener('abort', onParent);
      resolve(r);
    };
    function cancel(why: 'timeout' | 'aborted'): void {
      if (finished || reason) return;
      reason = why;
      ctl.abort();
      graceTimer = o.timers.setTimeout(() => finish({ kind: why }), o.graceMs);
    }

    let p: Promise<T>;
    try {
      p = start(ctl.signal);
    } catch {
      finish({ kind: 'error' });
      return;
    }
    p.then(
      (value) => finish(reason ? { kind: reason } : { kind: 'done', value }),
      () => finish(reason ? { kind: reason } : { kind: 'error' }),
    );
    if (o.ms !== undefined) limitTimer = o.timers.setTimeout(() => cancel('timeout'), o.ms);
    if (o.parent) {
      if (o.parent.aborted) cancel('aborted');
      else o.parent.addEventListener('abort', onParent, { once: true });
    }
  });
}

/** Reads the answer of `serve.sh status`: "running (pid N)" or "not running". Anything else is unknown (R7.11). */
export function parseStatus(output: string): 'running' | 'not_running' | 'unknown' {
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^not running\b/.test(line)) return 'not_running';
    if (/^running\b/.test(line)) return 'running';
  }
  return 'unknown';
}

export function createRenderer(deps: RendererDeps): Renderer {
  const timers = deps.timers ?? realTimers;
  const graceMs = deps.killGraceMs ?? KILL_GRACE_MS;

  let owned = false;
  let running = false;
  let closing = false;
  let lastDir = '';
  let activeAbort: AbortController | undefined;
  let activeRun: Promise<unknown> | undefined;
  let shutdownPromise: Promise<void> | undefined;
  const waiting: Array<() => void> = [];

  const error = (code: RenderErrorCode, message: string): RenderOutcome => ({ status: 'error', code, message });

  /** One `stop` with the 30 s limit. Clears the record only when it worked (R7.12). */
  async function stopServer(zonos3Dir: string): Promise<boolean> {
    const r = await limited((signal) => deps.serve('stop', { signal, zonos3Dir }), {
      ms: STOP_LIMIT_MS, timers, graceMs,
    });
    if (r.kind === 'done' && r.value.code === 0) {
      owned = false;
      return true;
    }
    return false;
  }

  async function runOne(req: RenderRequest): Promise<RenderOutcome> {
    const dir = req.zonos3Dir;
    lastDir = dir;
    if (closing) return error('render_failed', 'server is shutting down');
    try {
      if (req.isPending && !(await req.isPending())) return { status: 'up_to_date' };
    } catch {
      return error('render_failed', 'internal error');
    }

    const ctl = new AbortController();
    activeAbort = ctl;
    let timedOut = false;
    const renderTimer = timers.setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, RENDER_LIMIT_MS);
    let skipStop = false;
    let outcome: RenderOutcome = error('render_failed', 'internal error');
    let warning: string | undefined;

    const interrupted = (): RenderOutcome =>
      timedOut ? error('timeout', 'render took longer than 300 seconds') : error('render_failed', 'server is shutting down');

    const readStatus = async (): Promise<'running' | 'not_running' | RenderOutcome> => {
      const r = await limited((signal) => deps.serve('status', { signal, zonos3Dir: dir }), {
        ms: STATUS_LIMIT_MS, parent: ctl.signal, timers, graceMs,
      });
      if (r.kind === 'aborted') return interrupted();
      if (r.kind === 'done') {
        const s = r.value.code === 0 ? parseStatus(r.value.output) : 'unknown';
        if (s !== 'unknown') return s;
      }
      return error('server_unavailable', 'could not read the ZONOS3 server status');
    };

    try {
      outcome = await (async (): Promise<RenderOutcome> => {
        const first = await readStatus();
        if (typeof first === 'object') {
          // R7.11: an unknown or failed first status runs neither start nor stop.
          if (first.status === 'error' && first.code === 'server_unavailable') skipStop = true;
          return first;
        }
        if (first === 'not_running') {
          owned = true; // R7.2: record first, then start.
          const s = await limited((signal) => deps.serve('start', { signal, zonos3Dir: dir }), {
            parent: ctl.signal, timers, graceMs,
          });
          if (s.kind === 'aborted') return interrupted();
          if (s.kind !== 'done' || s.value.code !== 0) {
            return error('server_unavailable', 'the ZONOS3 server did not start');
          }
          const second = await readStatus();
          if (typeof second === 'object') return second;
          if (second !== 'running') return error('server_unavailable', 'the ZONOS3 server is not running after start');
        }
        // 'running' with no record: reuse it and leave `owned` as it is (R7.3).
        const b = await limited((signal) => deps.build({ signal, zonos3Dir: dir, tag: req.tag }), {
          parent: ctl.signal, timers, graceMs,
        });
        if (b.kind === 'aborted') return interrupted();
        if (b.kind === 'error') return error('render_failed', 'the render step failed');
        if (b.kind === 'timeout') return error('timeout', 'render took longer than 300 seconds');
        return b.value.ok ? { status: 'rendered', build: b.value } : { status: 'build_failed', build: b.value };
      })();
    } catch {
      outcome = error('render_failed', 'internal error');
    } finally {
      timers.clearTimeout(renderTimer);
      activeAbort = undefined;
      // R7.4, R7.5, R7.10: stop exactly once when owned. A success keeps the server only while others wait.
      const keep = outcome.status === 'rendered' && waiting.length > 0 && !closing;
      if (owned && !skipStop && !keep) {
        if (!(await stopServer(dir))) warning = STOP_WARNING;
      }
    }
    return warning && outcome.status !== 'up_to_date' ? { ...outcome, warning } : outcome;
  }

  async function render(req: RenderRequest): Promise<RenderOutcome> {
    if (closing) return error('render_failed', 'server is shutting down');
    if (running) {
      if (waiting.length >= MAX_WAITING) return error('render_failed', 'render queue is full');
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      running = true;
    }
    const run = runOne(req);
    activeRun = run;
    try {
      return await run;
    } finally {
      activeRun = undefined;
      const next = waiting.shift();
      if (next) next();
      else running = false;
    }
  }

  function shutdown(): Promise<void> {
    if (shutdownPromise) return shutdownPromise;
    closing = true;
    activeAbort?.abort();
    for (const wake of waiting.splice(0)) wake(); // waiting calls see `closing` and end at once
    shutdownPromise = new Promise<void>((resolve) => {
      const cap = timers.setTimeout(resolve, STOP_LIMIT_MS);
      void (async () => {
        try {
          await activeRun?.catch(() => undefined); // its own `finally` already stops an owned server
          if (owned) await stopServer(lastDir);
        } catch {
          // shutdown never throws
        }
      })().then(() => {
        timers.clearTimeout(cap);
        resolve();
      });
    });
    return shutdownPromise;
  }

  return {
    render,
    shutdown,
    get owned() { return owned; },
    get waiting() { return waiting.length; },
  };
}

export interface ShutdownIo {
  stdin: { on(event: 'end' | 'close', fn: () => void): unknown };
  proc: { on(event: 'SIGINT' | 'SIGTERM', fn: () => void): unknown };
  exit(code: number): void;
}

/** Shutdown on stdin close, SIGINT or SIGTERM (R7.6). Runs once, then exits. */
export function installShutdown(renderer: Renderer, io: ShutdownIo): void {
  let started = false;
  const go = (): void => {
    if (started) return;
    started = true;
    void renderer.shutdown().then(() => io.exit(0));
  };
  io.stdin.on('end', go);
  io.stdin.on('close', go);
  io.proc.on('SIGINT', go);
  io.proc.on('SIGTERM', go);
}
