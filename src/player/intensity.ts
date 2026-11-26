// Intensity knob logic for the Radio_UI (haunted-radio-ui R4.1, R4.3, R4.4, R4.6, R4.10, R4.12).
// Pure and browser-safe: no DOM, no storage, no Mixer. main.ts interprets the results.
import type { GameState, Intent, Lang, Level } from '../engine/types.ts';
import { UI } from './i18n.ts';

export const INTENSITY_CEILING = 3 as const;

/** Any number (NaN, fractions, out of range) to a Level in 1..INTENSITY_CEILING (R4.1, R4.4). NaN -> 1. */
export function clampLevel(raw: number): Level {
  if (Number.isNaN(raw)) return 1;
  const nearest = Math.round(raw);
  return Math.min(INTENSITY_CEILING, Math.max(1, nearest)) as Level;
}

/** The Intent to send for a knob change, or null (R4.3, R4.10). */
export function intensityIntent(knobRaw: number, state: Pick<GameState, 'intensity'> | null): Intent | null {
  if (!state) return null;
  const level = clampLevel(knobRaw);
  if (level === state.intensity) return null;
  return { type: 'set_intensity', level };
}

/** aria-valuetext for the knob: the intensityText entry for the level in `lang` (R4.6, R4.12). */
export function knobText(level: Level, lang: Lang): string {
  return UI[lang].intensityText[level - 1]!;
}
