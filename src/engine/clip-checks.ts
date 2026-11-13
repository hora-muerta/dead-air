export const MAX_CLIP_SEC = 90;
export const MIN_LUFS = -19;
export const MAX_LUFS = -15;

export interface ClipCheck { ok: boolean; reasons: string[] }

/** Accepts duration <= 90 s and integrated loudness in [-19, -15] LUFS, inclusive (Req 6.2, 6.3). */
export function checkClip(clip: { durationSec: number; lufs: number }): ClipCheck {
  const reasons: string[] = [];
  if (!Number.isFinite(clip.durationSec) || clip.durationSec < 0) reasons.push('duration is not a valid number');
  else if (clip.durationSec > MAX_CLIP_SEC) reasons.push(`duration ${clip.durationSec}s is over ${MAX_CLIP_SEC}s`);
  if (!Number.isFinite(clip.lufs)) reasons.push('loudness is not a valid number');
  else if (clip.lufs < MIN_LUFS || clip.lufs > MAX_LUFS) reasons.push(`loudness ${clip.lufs} LUFS is outside ${MIN_LUFS}..${MAX_LUFS}`);
  return { ok: reasons.length === 0, reasons };
}
