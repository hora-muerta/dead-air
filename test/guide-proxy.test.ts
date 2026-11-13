import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LiveLlmMapper, GUIDE_TIMEOUT_MS } from '../src/adapters/live-llm-mapper.ts';
import { Limiter } from '../proxy/server.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { checkText } from '../tools/content-check.ts';

const tower = parseWorld(readFileSync('story/tower.json', 'utf8'));
const start = tower.nodes[tower.startNodeId]!;
const never: typeof fetch = () => new Promise(() => {});
const respond = (status: number, body: unknown): typeof fetch => async () => new Response(JSON.stringify(body), { status });

describe('LiveLlmMapper (Req 15.1, 15.3)', () => {
  it('uses the authored matcher first and makes no call when it matches', async () => {
    let calls = 0;
    const m = new LiveLlmMapper('https://x.test/guide', async () => { calls++; return new Response('{}'); });
    expect(await m.map('go down', start, 'en', new AbortController().signal)).toEqual({ type: 'go', exitId: 'stairs_down' });
    expect(calls).toBe(0);
  });
  it('accepts a valid id from the model', async () => {
    const m = new LiveLlmMapper('https://x.test/guide', respond(200, { intent: 'go:door_6b' }));
    expect(await m.map('I want to see who is watching TV', start, 'en', new AbortController().signal)).toEqual({ type: 'go', exitId: 'door_6b' });
  });
  it('rejects invented ids', async () => {
    const m = new LiveLlmMapper('https://x.test/guide', respond(200, { intent: 'go:secret_exit' }));
    expect(await m.map('teleport me', start, 'en', new AbortController().signal)).toEqual({ type: 'none' });
  });
  it('falls back after the timeout', async () => {
    const m = new LiveLlmMapper('https://x.test/guide', never);
    const t = Date.now();
    expect(await m.map('mumble', start, 'en', new AbortController().signal)).toEqual({ type: 'none' });
    expect(Date.now() - t).toBeGreaterThanOrEqual(GUIDE_TIMEOUT_MS - 50);
  }, 6000);
  it('turns itself off after a 429 (cap reached)', async () => {
    let calls = 0;
    const m = new LiveLlmMapper('https://x.test/guide', async () => { calls++; return new Response('{}', { status: 429 }); });
    await m.map('mumble', start, 'en', new AbortController().signal);
    await m.map('mumble', start, 'en', new AbortController().signal);
    expect(calls).toBe(1);
  });
});

describe('proxy limiter (Req 8.3, 15.4)', () => {
  it('per-IP limit within a minute, then recovers', () => {
    const l = new Limiter(3, 100);
    const t = Date.UTC(2026, 10, 12, 12);
    expect([1, 2, 3, 4].map((i) => l.allow('a', t + i))).toEqual(['ok', 'ok', 'ok', 'ip']);
    expect(l.allow('b', t + 5)).toBe('ok');
    expect(l.allow('a', t + 61_000)).toBe('ok');
  });
  it('global daily cap, reset the next day', () => {
    const l = new Limiter(100, 2);
    const t = Date.UTC(2026, 10, 12, 12);
    expect([l.allow('a', t), l.allow('b', t), l.allow('c', t)]).toEqual(['ok', 'ok', 'daily']);
    expect(l.allow('c', t + 86_400_000)).toBe('ok');
  });
});

describe('content check (Req 7.3)', () => {
  it('flags banned words in both languages, not false friends', () => {
    expect(checkText('x', 'There was blood on the wall').map((f) => f.category)).toEqual(['gore']);
    expect(checkText('x', 'Había sangre en la pared').map((f) => f.category)).toEqual(['gore']);
    expect(checkText('x', 'Estás en el sexto piso')).toEqual([]);
  });
  it('the Tower has no findings', () => {
    for (const n of Object.values(tower.nodes)) for (const l of ['en', 'es'] as const) expect(checkText(n.id, n.narration[l].transcript)).toEqual([]);
  });
});
