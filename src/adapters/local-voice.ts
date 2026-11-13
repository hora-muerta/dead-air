// Browser voices that run on the device. Remote voices send the text to a server, so they are never used.

export interface VoiceLike {
  readonly localService: boolean;
  readonly lang: string;
}

/**
 * First voice with `localService === true` whose lang starts with the active language.
 * Returns null when none matches, including while getVoices() is still empty.
 * Never falls back to the default voice (R13.13).
 */
export function pickLocalVoice<T extends VoiceLike>(voices: readonly T[], lang: string): T | null {
  const prefix = lang.toLowerCase();
  for (const v of voices) {
    if (v.localService === true && v.lang.toLowerCase().startsWith(prefix)) return v;
  }
  return null;
}
