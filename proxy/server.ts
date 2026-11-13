// Capped guide proxy (Req 8.2, 8.3, 15.4). Node 20+, no dependencies. Run: node proxy/server.ts
// The model key lives only here (env). The client never holds a secret. No utterance is logged; only counters.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

export interface ProxyConfig {
  port: number;
  allowedOrigin: string; // CORS: the game's origin only
  apiUrl: string; // OpenAI-compatible chat completions endpoint
  apiKey: string;
  model: string;
  perIpPerMinute: number;
  dailyCap: number;
  timeoutMs: number;
  disabled: boolean; // kill switch: GUIDE_DISABLED=1 answers 503 and the client turns the live layer off
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): ProxyConfig {
  const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`missing env ${k}`); return v; };
  return {
    port: Number(env.PORT ?? 8797),
    allowedOrigin: need('GUIDE_ALLOWED_ORIGIN'),
    apiUrl: need('GUIDE_API_URL'),
    apiKey: need('GUIDE_API_KEY'),
    model: need('GUIDE_MODEL'),
    perIpPerMinute: Number(env.GUIDE_PER_IP_PER_MINUTE ?? 12),
    dailyCap: Number(env.GUIDE_DAILY_CAP ?? 2000),
    timeoutMs: Number(env.GUIDE_TIMEOUT_MS ?? 2200),
    disabled: env.GUIDE_DISABLED === '1',
  };
}

/**
 * Client IP for rate limiting. X-Forwarded-For is attacker-controlled (its first entry is whatever the client sent), so it
 * is never used. Only X-Real-IP set by our own reverse proxy (Caddy: header_up X-Real-IP {remote_host}) is trusted, and
 * only when the TCP peer is loopback, i.e. the request really came through Caddy on the same host.
 */
export function clientIp(headers: Record<string, string | string[] | undefined>, peer: string | undefined): string {
  const p = peer ?? '';
  const loopback = p === '127.0.0.1' || p === '::1' || p === '::ffff:127.0.0.1';
  const real = headers['x-real-ip'];
  if (loopback && typeof real === 'string' && /^[0-9a-fA-F:.]{2,45}$/.test(real)) return real;
  return p;
}

/** Sliding one-minute window per IP plus a global daily counter. Pure enough to unit test with a fake clock. */
export class Limiter {
  static readonly MAX_TRACKED = 10_000; // bounded memory even under an IP flood
  private hits = new Map<string, number[]>();
  private day = '';
  private dayCount = 0;
  private readonly perIp: number;
  private readonly daily: number;
  constructor(perIp: number, daily: number) { this.perIp = perIp; this.daily = daily; }
  allow(ip: string, now: number): 'ok' | 'ip' | 'daily' {
    const d = new Date(now).toISOString().slice(0, 10);
    if (d !== this.day) { this.day = d; this.dayCount = 0; }
    if (this.dayCount >= this.daily) return 'daily';
    if (this.hits.size >= Limiter.MAX_TRACKED && !this.hits.has(ip)) {
      for (const [k, v] of this.hits) if (!v.some((t) => now - t < 60_000)) this.hits.delete(k);
      if (this.hits.size >= Limiter.MAX_TRACKED) return 'ip'; // still full: refuse new IPs until the window frees
    }
    const list = (this.hits.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (list.length >= this.perIp) { this.hits.set(ip, list); return 'ip'; }
    list.push(now);
    this.hits.set(ip, list);
    this.dayCount++;
    return 'ok';
  }
  get count(): number { return this.dayCount; }
  get tracked(): number { return this.hits.size; }
}

const SYSTEM = 'You map a player utterance in a horror audio game to exactly one intent id from the provided list. ' +
  'Reply with JSON {"intent": "<id>"} using an id from the list, or {"intent": "none"} if nothing fits. Never invent ids.';

function send(res: ServerResponse, status: number, body: unknown, origin: string): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, max = 4096): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > max) throw new Error('too large');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function makeHandler(cfg: ProxyConfig, limiter: Limiter, fetchFn: typeof fetch = fetch, now = () => Date.now()) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const o = cfg.allowedOrigin;
    if (req.method === 'OPTIONS') return send(res, 204, {}, o);
    if (req.method !== 'POST' || req.url !== '/guide') return send(res, 404, { error: 'not found' }, o);
    if (cfg.disabled) return send(res, 503, { error: 'disabled' }, o);
    if (req.headers.origin && req.headers.origin !== o) return send(res, 403, { error: 'origin' }, o);
    const ip = clientIp(req.headers, req.socket.remoteAddress);
    const gate = limiter.allow(ip, now());
    if (gate !== 'ok') return send(res, 429, { error: gate === 'daily' ? 'daily cap' : 'rate limit' }, o);
    let input: { utterance?: unknown; lang?: unknown; allowedIntents?: unknown };
    try { input = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'bad request' }, o); }
    const utterance = typeof input.utterance === 'string' ? input.utterance.slice(0, 200) : '';
    const ids = Array.isArray(input.allowedIntents) ? input.allowedIntents.filter((x): x is string => typeof x === 'string' && x.length < 64).slice(0, 40) : [];
    if (!utterance || ids.length === 0) return send(res, 400, { error: 'bad request' }, o);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs);
    try {
      const r = await fetchFn(cfg.apiUrl, {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0,
          max_tokens: 20,
          response_format: { type: 'json_schema', json_schema: { name: 'intent', strict: true, schema: { type: 'object', additionalProperties: false, required: ['intent'], properties: { intent: { type: 'string', enum: [...ids, 'none'] } } } } },
          messages: [
            { role: 'system', content: SYSTEM },
            { role: 'user', content: JSON.stringify({ lang: input.lang === 'es' ? 'es' : 'en', allowed: ids, utterance }) },
          ],
        }),
      });
      if (!r.ok) return send(res, 502, { intent: 'none' }, o);
      const data = (await r.json()) as { choices?: { message?: { content?: string } }[] };
      let intent = 'none';
      try { const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '{}') as { intent?: unknown }; if (typeof parsed.intent === 'string' && ids.includes(parsed.intent)) intent = parsed.intent; } catch { /* none */ }
      return send(res, 200, { intent }, o); // server-side enum check; the client validates again
    } catch {
      return send(res, 504, { intent: 'none' }, o);
    } finally {
      clearTimeout(timer);
    }
  };
}

if (import.meta.main) {
  const cfg = configFromEnv();
  const limiter = new Limiter(cfg.perIpPerMinute, cfg.dailyCap);
  createServer(makeHandler(cfg, limiter)).listen(cfg.port, '127.0.0.1', () => console.log(`guide proxy on 127.0.0.1:${cfg.port}`));
  setInterval(() => console.log(`requests today: ${limiter.count}`), 3_600_000).unref();
}
