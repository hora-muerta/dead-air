// Every spoken clip a world needs, in one list: node narration, hints, lock lines and the bulletin.
// The audio pipeline renders exactly this list; the validator and the smoke test check the manifest covers it.
import type { Asset, Lang, World } from './types.ts';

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
