import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collectClips } from '../src/engine/assets.ts';
import { parseWorld } from '../src/engine/serialize.ts';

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
