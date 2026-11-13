// Swappable speech input. Layer 0 (touch and keyboard) needs none of this; the game is fully playable without it.
import type { Lang } from '../engine/types.ts';

export interface RecognizerHints { lang: Lang; phrases: string[] }
export type RecognizeResult =
  | { ok: true; transcript: string; alternatives: string[] }
  | { ok: false; reason: 'no-speech' | 'not-allowed' | 'unsupported' | 'network' | 'error' | 'aborted' };

export interface IntentRecognizer {
  readonly id: string;
  readonly available: boolean;
  listen(hints: RecognizerHints, signal: AbortSignal): Promise<RecognizeResult>;
}
