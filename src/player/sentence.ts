// Plays the Segments of one Spoken_Sentence in order (voice-mcp R13.1, R13.5, R13.7). Injectable, so it runs without a DOM.
import type { Lang } from '../engine/types.ts';
import type { Segment } from './segments.ts';
/** What playSentence needs from the page and the mixer. */
export interface SentenceDeps {
  /** Plays one Segment; `onStart` fires when its sound starts. 'missing' means there was no clip to play. */
  playNarration(ref: string, lang: Lang, text: string, onStart: () => void): Promise<'played' | 'missing'>;
  /** The #caption element. Only `textContent` is written (never innerHTML). */
  caption: { textContent: string | null };
  /** False once a newer sentence has started, so this one stops. */
  isCurrent(): boolean;
  /** Called for each missing clip. The caller announces once and shows Retry. */
  onMissing(): void;
  /** Waits `ms` (or until a newer sentence starts), so a caption without audio can be read. */
  pause(ms: number): Promise<void>;
}
/** Plays the Segments one after another. Each caption is set when its clip starts. Returns false when cut short. */
export async function playSentence(segments: readonly Segment[], lang: Lang, deps: SentenceDeps): Promise<boolean> {
  for (const seg of segments) {
    if (!deps.isCurrent()) return false;
    const result = await deps.playNarration(seg.ref, lang, seg.text, () => {
      if (deps.isCurrent()) deps.caption.textContent = seg.text;
    });
    if (!deps.isCurrent()) return false;
    if (result === 'missing') {
      deps.caption.textContent = seg.text;
      deps.onMissing();
      await deps.pause(Math.min(4000, 600 + seg.text.length * 45));
    }
  }
  return true;
}
/**
 * The failure path of R13.7: the first missing clip since the last reset announces once and shows Retry.
 * Later missing clips change nothing until `reset` (Retry) is called.
 */
export function createFailureNotice(o: { announce(text: string): void; message(): string; retry: { hidden: boolean | string } }): { onMissing(): void; reset(): void } {
  let shown = false;
  return {
    onMissing() {
      if (shown) return;
      shown = true;
      o.announce(o.message());
      o.retry.hidden = false;
    },
    reset() {
      shown = false;
      o.retry.hidden = true;
    },
  };
}
