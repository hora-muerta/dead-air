// Dial logic for the Radio_UI (haunted-radio-ui R2, R1.5, R1.7, R4.2, R4.5, R10.2).
// Pure and browser-safe: no DOM, no storage, no Mixer. main.ts interprets the results.
import { initialState } from '../engine/step.ts';
import type { GameState, Lang, World } from '../engine/types.ts';

export type StationId = World['id'];
export interface StationInfo { id: StationId; dial: number; title: Record<Lang, string> }

/** Stations sorted by ascending frequency. Pure; input order does not matter. */
export function stationOrder(worlds: readonly StationInfo[]): StationInfo[] {
  return [...worlds].sort((a, b) => a.dial - b.dial);
}

/** Next (+1) or previous (-1) Station in frequency order, wrapping at both ends (R2.3, R2.4, R2.11). */
export function stepStation(order: readonly StationInfo[], current: StationId, dir: 1 | -1): StationId {
  const n = order.length;
  if (n === 0) return current;
  const i = order.findIndex((st) => st.id === current);
  // An unknown current Station enters the list at its first (+1) or last (-1) entry.
  if (i < 0) return (dir === 1 ? order[0] : order[n - 1])!.id;
  return order[(i + dir + n) % n]!.id;
}

/** "88.3 · The Tower": frequency with one decimal plus the title in `lang` (R2.1, R2.9, R2.11). */
export function stationLabel(st: StationInfo, lang: Lang): string {
  return `${st.dial.toFixed(1)} · ${st.title[lang]}`;
}

/** What a Dial selection should do (R2.5 to R2.8). */
export function tunePlan(current: StationId, next: StationId, clipPlaying: boolean, hasSave: boolean):
  | { kind: 'noop' }
  | { kind: 'switch'; stopNarrationFirst: boolean; sendRepeat: boolean } {
  if (current === next) return { kind: 'noop' };
  return { kind: 'switch', stopNarrationFirst: clipPlaying, sendRepeat: hasSave };
}

/** The starting state of a game (R1.5, R1.7): the saved state with lang and playerName replaced and events
 *  emptied (intensity kept), or initialState when there is no valid save. Never copies the knob level. */
export function startState(world: World, saved: GameState | null, lang: Lang, playerName: string | null): GameState {
  if (saved) return { ...saved, lang, playerName, events: [] };
  return initialState(world, lang, playerName);
}

/** world.contentNotice[lang], or the English text when that one is blank (R10.2). */
export function noticeText(world: Pick<World, 'contentNotice'>, lang: Lang): string {
  const text = world.contentNotice[lang];
  return text.trim() === '' ? world.contentNotice.en : text;
}
