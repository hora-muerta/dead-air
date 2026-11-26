import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectClips } from '../src/engine/assets.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { speechOutsideLiveName } from './hygiene-helpers.ts';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
}
const SECRET = /(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN (RSA|OPENSSH) PRIVATE KEY|GUIDE_API_KEY=)/;

describe('Replay Mode smoke (Req 8.1, 8.2)', () => {
  it('source and story hold no secrets', () => {
    for (const f of [...walk('src'), ...walk('story'), 'index.html']) expect(SECRET.test(readFileSync(f, 'utf8')), f).toBe(false);
  });
  it('the built bundle (if present) holds no secrets and no live guide URL', () => {
    if (!existsSync('dist')) return;
    for (const f of walk('dist').filter((p) => /\.(js|html|css|json)$/.test(p))) {
      const t = readFileSync(f, 'utf8');
      expect(SECRET.test(t), f).toBe(false);
    }
  });
  it('every manifest file exists and every narration ref is in the manifest', () => {
    const manifest = JSON.parse(readFileSync('public/audio/manifest.json', 'utf8')) as { ref: string; file: string }[];
    if (manifest.length === 0) return; // draft mode before the first audio build
    for (const m of manifest) expect(existsSync(join('public', m.file)), m.file).toBe(true);
    const refs = new Set(manifest.map((m) => m.ref));
    for (const w of ['tower', 'maze', 'booth']) {
      for (const c of collectClips(parseWorld(readFileSync(`story/${w}.json`, 'utf8')))) expect(refs.has(c.ref), c.ref).toBe(true);
    }
  });
  it('proxy example env holds no real key', () => {
    expect(readFileSync('proxy/.env.example', 'utf8')).toMatch(/GUIDE_API_KEY=replace-me/);
  });
});

/** Offences of voice-mcp R1.9 in a list of bundle files: server or SDK files, and the tool names. */
function bundleOffences(files: { path: string; text: string }[]): string[] {
  const bad: string[] = [];
  for (const f of files) {
    if (/voice-mcp|modelcontextprotocol|jsonrpc/i.test(f.path)) bad.push(`${f.path}: server or SDK file`);
    if (/list_lines|render_line/.test(f.text)) bad.push(`${f.path}: tool name`);
    if (/@modelcontextprotocol|Voice_MCP_Server/.test(f.text)) bad.push(`${f.path}: server or SDK text`);
  }
  return bad;
}

describe('Replay_Bundle and Browser_Voice (voice-mcp R1.9, R13.3)', () => {
  it('the bundle check fails on bad samples', () => {
    expect(bundleOffences([{ path: 'assets/voice-mcp-server.js', text: '' }])).toHaveLength(1);
    expect(bundleOffences([{ path: 'node_modules/@modelcontextprotocol/sdk/x.js', text: '' }]).length).toBeGreaterThan(0);
    expect(bundleOffences([{ path: 'assets/a.js', text: 'x;list_lines' }])).toHaveLength(1);
    expect(bundleOffences([{ path: 'assets/a.js', text: 'render_line()' }])).toHaveLength(1);
    expect(bundleOffences([{ path: 'assets/a.js', text: 'ok' }])).toEqual([]);
  });
  it('dist (if present) has no Voice_MCP_Server file, no SDK file and no tool names', () => {
    if (!existsSync('dist')) return;
    const files = walk('dist').map((path) => ({ path, text: /\.(js|html|css|json|map|txt)$/.test(path) ? readFileSync(path, 'utf8') : '' }));
    expect(files.length).toBeGreaterThan(0);
    expect(bundleOffences(files)).toEqual([]);
  });
  it('the speech check fails on bad samples', () => {
    const inside = 'export function speakLiveName() {\n  const u = new SpeechSynthesisUtterance(t);\n  speechSynthesis.speak(u);\n}\n';
    expect(speechOutsideLiveName({ a: inside })).toEqual([]);
    expect(speechOutsideLiveName({ a: `${inside}function other() { speechSynthesis.speak(u); }\n` }).length).toBeGreaterThan(0);
    expect(speechOutsideLiveName({ a: 'function other() { new SpeechSynthesisUtterance(t); }\n' }).length).toBeGreaterThan(0);
    expect(speechOutsideLiveName({ a: `${inside}${inside}` }).length).toBeGreaterThan(0);
  });
  it('in source, speak and the utterance exist only inside speakLiveName, and nowhere else in src', () => {
    const files = Object.fromEntries(walk('src').filter((p) => /\.(ts|js)$/.test(p)).map((p) => [p, readFileSync(p, 'utf8')]));
    expect(speechOutsideLiveName(files)).toEqual([]);
    const using = Object.keys(files).filter((p) => /speechSynthesis|SpeechSynthesisUtterance/.test(files[p]!));
    expect(using).toEqual([join('src', 'adapters', 'web-audio-mixer.ts')]);
    expect(files[using[0]!]!.match(/speechSynthesis\.speak\(/g)).toHaveLength(1);
    // The other uses read or control speech already started (cancel, pause, resume and the state flags); they send nothing anywhere.
    const allowed = ['cancel', 'getVoices', 'pause', 'resume', 'speaking', 'pending', 'paused'].map((w) => `speechSynthesis.${w}`);
    const others = (files[using[0]!]!.match(/speechSynthesis\.(?!speak\()\w+/g) ?? []).filter((m) => !allowed.includes(m));
    expect(others).toEqual([]);
  });
  it('in dist (if present), the bundle speaks with the Browser_Voice from one call site', () => {
    if (!existsSync('dist')) return;
    const js = walk('dist').filter((p) => p.endsWith('.js')).map((p) => readFileSync(p, 'utf8')).join('\n');
    expect(js.match(/speechSynthesis\.speak\(/g) ?? []).toHaveLength(1);
    expect(js.match(/new SpeechSynthesisUtterance\(/g) ?? []).toHaveLength(1);
  });
});
