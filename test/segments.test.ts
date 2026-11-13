// segmentsFor (voice-mcp 7.2, R13.1, R13.5, R13.9): every Segment ref is a catalog Line_Id (or live:name).
import { describe, it, expect } from 'vitest';
import { catalog, ROOT } from '../tools/line-catalog.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { segmentsFor } from '../src/player/segments.ts';
import { GLOBAL_COMMANDS, normalize } from '../src/intent/matcher.ts';
import type { EngineEvent, Lang, World } from '../src/engine/types.ts';

const worlds: World[] = readdirSync(join(ROOT, 'story'))
  .filter((f) => /^(tower|maze|booth|cemetery)\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(ROOT, 'story', f), 'utf8')) as World);
const texts = new Map(catalog().map((l) => [l.id, l.text]));
const LANGS: Lang[] = ['en', 'es'];

function eventsFor(w: World, nodeId: string, lang: Lang): EngineEvent[] {
  const n = w.nodes[nodeId]!;
  const ids = n.exits.map((e) => e.id);
  const cands = [
    ...ids.map((i) => `go:${i}`), 'turn:90', 'turn:-90', 'advance', 'act', 'listen',
    ...Object.keys(GLOBAL_COMMANDS[lang]).map((p) => `global:${normalize(p)}`),
  ];
  return [
    { kind: 'announce', text: 'x', sys: { kind: 'no_way' } },
    { kind: 'announce', text: 'x', sys: { kind: 'no_exits' } },
    { kind: 'announce', text: 'x', sys: { kind: 'options', exitIds: ids } },
    ...ids.map((i): EngineEvent => ({ kind: 'announce', text: 'x', sys: { kind: 'exit', exitId: i } })),
    ...([1, 2, 3] as const).map((level): EngineEvent => ({ kind: 'announce', text: 'x', sys: { kind: 'intensity', level } })),
    { kind: 'reask' },
    { kind: 'clarify', candidates: cands },
    { kind: 'bulletin' },
  ];
}

describe('segmentsFor', () => {
  it('every segment of every reachable event is a catalog line with text', () => {
    for (const w of worlds) for (const n of Object.values(w.nodes)) for (const lang of LANGS) {
      const ctx = { world: w, node: n, lang, texts, liveName: 'Ana, from Lima.' };
      const evs: Parameters<typeof segmentsFor>[0][] = [
        ...eventsFor(w, n.id, lang),
        { kind: 'play_narration', ref: n.narration[lang].audio },
        ...n.hints.map((h): EngineEvent => ({ kind: 'play_hint', ref: h.audio[lang] })),
        { kind: 'touch_choices' },
      ];
      for (const e of evs) for (const s of segmentsFor(e, ctx)) {
        if (s.ref === 'live:name') continue;
        expect(texts.has(s.ref), `${w.id}/${n.id} ${e.kind}: ${s.ref}`).toBe(true);
        expect(s.ref.endsWith(`/${lang}`)).toBe(true);
        expect(s.text.length).toBeGreaterThan(0);
      }
    }
  });

  it('announce without sys is silent; reask and touch choices map to one clip', () => {
    const w = worlds[0]!; const n = w.nodes[w.startNodeId]!;
    const ctx = { world: w, node: n, lang: 'en' as Lang, texts };
    expect(segmentsFor({ kind: 'announce', text: 'x' }, ctx)).toEqual([]);
    expect(segmentsFor({ kind: 'reask' }, ctx).map((s) => s.ref)).toEqual(['sys/reask/en']);
    expect(segmentsFor({ kind: 'touch_choices' }, ctx).map((s) => s.ref)).toEqual(['sys/touch_choices/en']);
  });

  it('options: header, then number and label per exit', () => {
    const w = worlds.find((x) => Object.values(x.nodes).some((n) => n.exits.length >= 2))!;
    const n = Object.values(w.nodes).find((x) => x.exits.length >= 2)!;
    const ids = n.exits.slice(0, 2).map((e) => e.id);
    const refs = segmentsFor({ kind: 'announce', text: 'x', sys: { kind: 'options', exitIds: ids } }, { world: w, node: n, lang: 'es', texts }).map((s) => s.ref);
    expect(refs).toEqual([
      'sys/options/es', 'sys/num/one/es', `sys/${w.id}/${n.id}/${ids[0]}/es`, 'sys/num/two/es', `sys/${w.id}/${n.id}/${ids[1]}/es`,
    ]);
  });

  it('clarify joins labels with sys/or and removes duplicates', () => {
    const w = worlds[0]!; const n = w.nodes[w.startNodeId]!;
    const refs = segmentsFor({ kind: 'clarify', candidates: ['advance', 'act', 'advance', 'global:repeat'] }, { world: w, node: n, lang: 'en', texts }).map((s) => s.ref);
    expect(refs).toEqual(['sys/clarify/en', 'sys/cmd/advance/en', 'sys/or/en', 'sys/cmd/act/en', 'sys/or/en', 'sys/cmd/repeat/en']);
  });

  it('bulletin keeps world clips and live:name; no name gives the noName clip', () => {
    const w = worlds.find((x) => x.bulletin)!; const n = w.nodes[w.startNodeId]!;
    const ctx = { world: w, node: n, lang: 'en' as Lang, texts };
    expect(segmentsFor({ kind: 'bulletin' }, { ...ctx, liveName: 'Ana.' }).map((s) => s.ref))
      .toEqual([w.bulletin!.intro.en.audio, 'live:name', w.bulletin!.outro.en.audio]);
    expect(segmentsFor({ kind: 'bulletin' }, ctx).map((s) => s.ref)).toEqual([w.bulletin!.noName.en.audio]);
  });
});
