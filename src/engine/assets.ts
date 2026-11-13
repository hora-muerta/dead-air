// Every spoken clip a world needs, in one list: node narration, hints, lock lines and the bulletin.
// The audio pipeline renders exactly this list; the validator and the smoke test check the manifest covers it.
import { LANGS } from './types.ts';
import type { Asset, Lang, Line, SystemLinesFile, World } from './types.ts';

export interface ClipJob { ref: string; text: string; lang: Lang; asset?: Asset }

export function collectClips(world: World): ClipJob[] {
  const out: ClipJob[] = [];
  const seen = new Set<string>();
  const add = (ref: string, text: string, lang: Lang, asset?: Asset) => {
    if (seen.has(ref)) return;
    seen.add(ref);
    out.push({ ref, text, lang, asset });
  };
  const pairOf = (p: Record<Lang, Asset> | undefined) => {
    if (p) for (const lang of ['en', 'es'] as Lang[]) add(p[lang].audio, p[lang].transcript, lang, p[lang]);
  };
  if (world.bulletin) { pairOf(world.bulletin.intro); pairOf(world.bulletin.outro); pairOf(world.bulletin.noName); }
  for (const n of Object.values(world.nodes)) {
    pairOf(n.narration);
    for (const lang of ['en', 'es'] as Lang[]) n.hints.forEach((h) => add(h.audio[lang], h.text[lang], lang));
    if (n.lock) { pairOf(n.lock.prompt); pairOf(n.lock.solved); pairOf(n.lock.wrong); }
  }
  return out;
}

/** 'tower/f6_landing/en' -> 'audio/tower/f6_landing.en.mp3'; 'tower/f1_lobby/hint2/en' -> 'audio/tower/f1_lobby.hint2.en.mp3' */
export function clipFile(ref: string): string {
  const parts = ref.split('/');
  const lang = parts.pop()!;
  const [world, ...rest] = parts;
  return `audio/${world}/${rest.join('.')}.${lang}.mp3`;
}

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] as const;
/** 'sys/num/<word>' key of the spoken option number n (1-based). */
export const optionNumberKey = (n: number): string => `sys/num/${NUMBER_WORDS[n - 1] ?? `n${n}`}`;
/** 'sys/<world>/<node>/<exit>': the spoken label of one exit (Line_Id = key + '/' + lang). */
export const exitLabelKey = (worldId: string, nodeId: string, exitId: string): string => `sys/${worldId}/${nodeId}/${exitId}`;
/** Most exits any node offers: how many spoken option numbers the catalog needs. */
export function maxExitCount(worlds: World[]): number {
  let max = 0;
  for (const w of worlds) for (const n of Object.values(w.nodes)) max = Math.max(max, n.exits.length);
  return max;
}

/**
 * Every Line the game speaks: world clips (collectClips of each world, first ref wins), the system phrases and
 * the bulletin stinger of system-lines.json, and one spoken label per exit (first phrase, per language).
 * Pure and browser-safe. World clips come first; consumers that need system lines first group by kind.
 */
export function lineCatalog(worlds: World[], systemLines: SystemLinesFile): Line[] {
  const out: Line[] = [];
  const seen = new Set<string>();
  for (const w of worlds) {
    const scenes = new Map<string, string>();
    for (const n of Object.values(w.nodes)) {
      for (const lang of LANGS) {
        scenes.set(n.narration[lang].audio, `${w.id}/${n.id}`);
        for (const h of n.hints) scenes.set(h.audio[lang], `${w.id}/${n.id}`);
      }
    }
    for (const j of collectClips(w)) {
      if (seen.has(j.ref)) continue;
      seen.add(j.ref);
      const line: Line = { id: j.ref, lang: j.lang, kind: 'world_clip', text: j.text };
      const scene = scenes.get(j.ref);
      if (scene) line.scene = scene;
      if (j.asset) line.asset = j.asset;
      out.push(line);
    }
  }
  for (const l of systemLines.lines) {
    for (const lang of LANGS) out.push({ id: `${l.key}/${lang}`, lang, kind: l.kind, text: l.text[lang] });
  }
  for (const w of worlds) {
    for (const n of Object.values(w.nodes)) {
      for (const e of n.exits) {
        for (const lang of LANGS) {
          out.push({ id: `${exitLabelKey(w.id, n.id, e.id)}/${lang}`, lang, kind: 'system_phrase', text: e.phrases[lang][0] ?? '' });
        }
      }
    }
  }
  return out;
}
