// Maps an engine event to the clips the Player speaks, in order (voice-mcp R13.1, R13.5, R13.9).
// Pure and browser-safe: no I/O, no DOM, no node imports. The caller passes the catalog text map.
import { exitLabelKey, optionNumberKey } from '../engine/assets.ts';
import { GLOBAL_COMMANDS, normalize } from '../intent/matcher.ts';
import type { EngineEvent, Lang, Node, World } from '../engine/types.ts';

/** One clip to play. `ref` is a Line_Id ending in /en or /es, or 'live:name' (spoken live, never a clip). */
export interface Segment { ref: string; text: string }

/** Everything an event can need. `texts` maps Line_Id -> text (world clips, system lines, exit labels). */
export interface SegmentCtx {
  world: World;
  node: Node;
  lang: Lang;
  texts: ReadonlyMap<string, string>;
  /** Bulletin only: the live line ("Name, from City.") or null/empty when the player gave no name. */
  liveName?: string | null;
}

/** The engine events plus the touch-choices notice, which the Player raises itself. */
export type SegmentEvent = EngineEvent | { kind: 'touch_choices' };

const INTENSITY_WORDS = ['one', 'two', 'three'] as const;

export function segmentsFor(event: SegmentEvent, ctx: SegmentCtx): Segment[] {
  const { world, node, lang, texts } = ctx;
  const seg = (key: string): Segment => {
    const ref = `${key}/${lang}`;
    return { ref, text: texts.get(ref) ?? '' };
  };
  const clip = (ref: string): Segment => ({ ref, text: texts.get(ref) ?? '' });
  const exitLabel = (exitId: string): Segment => seg(exitLabelKey(world.id, node.id, exitId));

  switch (event.kind) {
    case 'play_narration':
    case 'play_hint':
      return [clip(event.ref)];
    case 'announce': {
      const sys = event.sys;
      if (!sys) return [];
      switch (sys.kind) {
        case 'no_way': return [seg('sys/no_way')];
        case 'no_exits': return [seg('sys/no_exits')];
        case 'options': {
          const out = [seg('sys/options')];
          sys.exitIds.forEach((id, i) => out.push(seg(optionNumberKey(i + 1)), exitLabel(id)));
          return out;
        }
        case 'exit': return [exitLabel(sys.exitId)];
        case 'intensity': return [seg(`sys/intensity/${INTENSITY_WORDS[sys.level - 1]}`)];
      }
      return [];
    }
    case 'reask': return [seg('sys/reask')];
    case 'clarify': {
      const keys: string[] = [];
      for (const c of event.candidates) {
        const k = candidateKey(c, world.id, node.id, lang);
        if (k && !keys.includes(k)) keys.push(k);
      }
      const out = [seg('sys/clarify')];
      keys.forEach((k, i) => {
        if (i > 0) out.push(seg('sys/or'));
        out.push(seg(k));
      });
      return out;
    }
    case 'touch_choices': return [seg('sys/touch_choices')];
    case 'bulletin': {
      const b = world.bulletin;
      if (!b) return [];
      const asset = (a: { audio: string; transcript: string }): Segment => ({ ref: a.audio, text: a.transcript });
      if (!ctx.liveName) return [asset(b.noName[lang])];
      return [asset(b.intro[lang]), { ref: 'live:name', text: ctx.liveName }, asset(b.outro[lang])];
    }
    default:
      return [];
  }
}

/** Catalog key (without language) that speaks one clarify candidate; null when there is none. */
function candidateKey(c: string, worldId: string, nodeId: string, lang: Lang): string | null {
  if (c.startsWith('go:')) return exitLabelKey(worldId, nodeId, c.slice(3));
  if (c === 'turn:-90') return 'sys/cmd/turn_left';
  if (c === 'turn:90') return 'sys/cmd/turn_right';
  if (c === 'advance' || c === 'act' || c === 'listen') return `sys/cmd/${c}`;
  if (c.startsWith('global:')) {
    const phrase = c.slice(7);
    const find = (l: Lang) => Object.entries(GLOBAL_COMMANDS[l]).find(([p]) => normalize(p) === phrase)?.[1];
    const intent = find(lang) ?? find(lang === 'en' ? 'es' : 'en');
    if (!intent) return null;
    switch (intent.type) {
      case 'repeat': case 'menu': case 'help': return `sys/cmd/${intent.type}`;
      case 'set_lang': return intent.lang === 'en' ? 'sys/cmd/english' : 'sys/cmd/spanish';
      default: return null;
    }
  }
  return null;
}
