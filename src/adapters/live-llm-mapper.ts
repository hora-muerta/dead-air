// Optional live guide layer: a model maps messy speech to ONE allowed intent id. Off in Replay Mode.
// The model never sees the world and cannot create exits or state: output goes through validateGuideOutput.
import type { Intent, Lang, Node } from '../engine/types.ts';
import { allowedIds, KeywordMapper, validateGuideOutput, type GuideMapper } from '../intent/guide.ts';

export const GUIDE_TIMEOUT_MS = 2500;

export class LiveLlmMapper implements GuideMapper {
  private readonly fallback = new KeywordMapper();
  private disabled = false;
  private readonly url: string;
  private readonly fetchFn: typeof fetch;
  constructor(url: string, fetchFn: typeof fetch = fetch) {
    this.url = url;
    this.fetchFn = fetchFn;
  }

  async map(utterance: string, node: Node, lang: Lang, signal: AbortSignal): Promise<Intent> {
    const local = await this.fallback.map(utterance, node, lang);
    if (local.type !== 'none' || this.disabled) return local;
    const ctl = new AbortController();
    signal.addEventListener('abort', () => ctl.abort(), { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Race against our own timer: a fetch (or body stream) that ignores the abort signal can never hang the game.
    const timeout = new Promise<Intent>((resolve) => {
      timer = setTimeout(() => { ctl.abort(); resolve(local); }, GUIDE_TIMEOUT_MS);
    });
    const call = (async (): Promise<Intent> => {
      try {
        const res = await this.fetchFn(this.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ utterance: utterance.slice(0, 200), lang, allowedIntents: allowedIds(node) }),
          signal: ctl.signal,
        });
        if (res.status === 429 || res.status === 503) { this.disabled = true; return local; } // cap reached: off for the session
        if (!res.ok) return local;
        return validateGuideOutput(await res.json(), node);
      } catch {
        return local; // network error, abort, bad JSON: authored layer wins
      }
    })();
    try {
      return await Promise.race([call, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Replay Mode (default): no URL configured at build time -> no live layer, no network calls. */
export function liveGuideUrl(): string | null {
  const url = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GUIDE_URL;
  return url && /^https:\/\//.test(url) ? url : null;
}
