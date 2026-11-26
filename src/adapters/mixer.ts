import type { Acoustics, Lang, SourceSpec, Vec3 } from '../engine/types.ts';

/** Swappable spatial audio engine. Any implementation must pass test/mixer.contract.test.ts. */
export interface SpatialMixer {
  readonly capabilities: { hrtf: boolean; reverb: boolean };
  init(acoustics: Acoustics): Promise<void>;
  setListener(pos: Vec3, yawDeg: number): void; // fixed sources must stay fixed (Req 11.2)
  setSources(sources: SourceSpec[]): void; // replaces the active set with cross-fade
  /** Centered; resolves when done. 'missing' = no clip to play (the caller shows the text). onStart fires when sound starts. */
  playNarration(ref: string, lang: Lang, text: string, onStart?: () => void): Promise<'played' | 'missing'>;
  stopNarration(): void;
  playCue(cue: string): void;
  setMode(mode: 'binaural' | 'stereo'): void; // headphone fallback (Req 11.3)
  /** 'radio': band-limited 300-3400 Hz with static (the host inside the radio); 'behind': the voice sits behind your head. */
  setNarrationStyle(style: 'radio' | 'behind'): void;
  suspend(): void;
  /** Undoes suspend(); playback continues from where it stopped (Req 13.11). */
  resume(): void;
  /** Pauses the Browser_Voice (the live name line) only if it is speaking or pending and not already paused; returns
   *  whether it paused. False where the browser has no voice (R13.9, R13.11). */
  pauseVoice(): boolean;
  /** Resumes the Browser_Voice; a no-op where the browser has no voice (R13.11). */
  resumeVoice(): void;
  dispose(): void;
}
