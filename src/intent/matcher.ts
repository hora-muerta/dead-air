// Deterministic EN/ES keyword matcher. No free dictation: every transcript ends here.
import type { AllowedIntent, Intent, Lang, Node } from '../engine/types.ts';

/** Lower-case, strip accents, drop punctuation, collapse spaces. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** 'es', 'es-MX', 'ES_mx' -> 'es'; anything else (including garbage) -> 'en'. */
export function pickLang(browserLang: string): Lang {
  const primary = String(browserLang ?? '').trim().split(/[-_]/)[0]?.toLowerCase();
  return primary === 'es' ? 'es' : 'en';
}

/** Commands available at every node, in each language (Req 2.5, 14.2). */
export const GLOBAL_COMMANDS: Record<Lang, Record<string, Intent>> = {
  en: {
    repeat: { type: 'repeat' },
    'say again': { type: 'repeat' },
    menu: { type: 'menu' },
    help: { type: 'help' },
    english: { type: 'set_lang', lang: 'en' },
    spanish: { type: 'set_lang', lang: 'es' },
    espanol: { type: 'set_lang', lang: 'es' },
  },
  es: {
    repite: { type: 'repeat' },
    repetir: { type: 'repeat' },
    menu: { type: 'menu' },
    ayuda: { type: 'help' },
    english: { type: 'set_lang', lang: 'en' },
    ingles: { type: 'set_lang', lang: 'en' },
    espanol: { type: 'set_lang', lang: 'es' },
  },
};

/** Stable key for an allowed intent, used as candidate id and by the guide. */
export function intentKey(a: Pick<AllowedIntent, 'intent' | 'exitId' | 'deltaDeg'>): string {
  if (a.intent === 'go') return `go:${a.exitId ?? ''}`;
  if (a.intent === 'turn') return `turn:${a.deltaDeg ?? 90}`;
  return a.intent;
}

export function intentFromAllowed(a: AllowedIntent): Intent {
  switch (a.intent) {
    case 'go':
      return { type: 'go', exitId: a.exitId ?? '' };
    case 'turn':
      return { type: 'turn', deltaDeg: a.deltaDeg ?? 90 };
    case 'advance':
      return { type: 'advance' };
    case 'act':
      return { type: 'act' };
    case 'listen':
      return { type: 'listen' };
  }
}

export interface PhraseEntry { key: string; phrase: string; intent: Intent }

/** All phrases usable at a node in one language: allowed intents, exit phrases (as 'go') and globals. */
export function phraseTable(node: Node, lang: Lang): PhraseEntry[] {
  const out: PhraseEntry[] = [];
  for (const a of node.intents) {
    for (const p of a.phrases[lang]) out.push({ key: intentKey(a), phrase: normalize(p), intent: intentFromAllowed(a) });
  }
  for (const e of node.exits) {
    for (const p of e.phrases[lang]) out.push({ key: `go:${e.id}`, phrase: normalize(p), intent: { type: 'go', exitId: e.id } });
  }
  for (const [p, intent] of Object.entries(GLOBAL_COMMANDS[lang])) {
    out.push({ key: `global:${normalize(p)}`, phrase: normalize(p), intent });
  }
  return out.filter((e) => e.phrase.length > 0);
}

function containsWords(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

export function matchUtterance(node: Node, lang: Lang, text: string): Intent {
  const said = normalize(text);
  if (!said) return { type: 'none' };
  const hits = phraseTable(node, lang).filter((e) => containsWords(said, e.phrase));
  // Drop a hit whose phrase is contained in a longer hit of another key ("help me up" beats "help").
  const kept = hits.filter((h) => !hits.some((o) => o.key !== h.key && o.phrase.length > h.phrase.length && containsWords(o.phrase, h.phrase)));
  const keys = [...new Set(kept.map((h) => h.key))];
  if (keys.length === 0) return { type: 'none' };
  if (keys.length === 1) return kept[0]!.intent;
  return { type: 'ambiguous', candidates: keys.sort() };
}
