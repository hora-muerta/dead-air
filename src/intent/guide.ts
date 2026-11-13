// Guide: authored layer (KeywordMapper) always; optional live layer is validated here.
import type { Intent, Lang, Node } from '../engine/types.ts';
import { intentFromAllowed, intentKey, matchUtterance } from './matcher.ts';

export interface GuideMapper {
  map(utterance: string, node: Node, lang: Lang, signal: AbortSignal): Promise<Intent>; // never rejects
}

/** Allowed intent ids at a node: what a live model may answer with. */
export function allowedIds(node: Node): string[] {
  const ids = new Set(node.intents.map((a) => intentKey(a)));
  for (const e of node.exits) ids.add(`go:${e.id}`);
  return [...ids].sort();
}

/** Turns any raw model output into an allowed intent of this node or 'none' (Req 15.1, 15.3). */
export function validateGuideOutput(raw: unknown, node: Node): Intent {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return { type: 'none' };
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { type: 'none' };
  const keys = Object.keys(value);
  if (keys.length !== 1 || keys[0] !== 'intent') return { type: 'none' };
  const id = (value as { intent: unknown }).intent;
  if (typeof id !== 'string' || id === 'none') return { type: 'none' };
  const allowed = node.intents.find((a) => intentKey(a) === id);
  if (allowed) {
    if (allowed.intent === 'go' && !node.exits.some((e) => e.id === allowed.exitId)) return { type: 'none' };
    return intentFromAllowed(allowed);
  }
  if (id.startsWith('go:')) {
    const exitId = id.slice(3);
    if (node.exits.some((e) => e.id === exitId)) return { type: 'go', exitId };
  }
  return { type: 'none' };
}

export class KeywordMapper implements GuideMapper {
  async map(utterance: string, node: Node, lang: Lang): Promise<Intent> {
    try {
      return matchUtterance(node, lang, utterance);
    } catch {
      return { type: 'none' };
    }
  }
}
