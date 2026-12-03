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

// FM_Scale geometry (radio-visual-polish R4.1, R4.3; design D1). Pure math and a constant table; main.ts draws it.
const FM_LOW_MHZ = 88;
const FM_SPAN_MHZ = 20;
const FM_TICK_MHZ: readonly number[] = [88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 102, 104, 108];
const FM_MAJOR_MHZ: ReadonlySet<number> = new Set([88, 92, 96, 100, 108]);

/** Fraction along the FM_Scale track for a frequency, quarter-sine dial law (D1):
 *  sin(π/2 × clamp((mhz − 88) / 20, 0, 1)). Always in [0, 1]; strictly increasing on [88, 108]; NaN → 0. */
export function fmPosition(mhz: number): number {
  if (Number.isNaN(mhz)) return 0;
  const t = Math.min(Math.max((mhz - FM_LOW_MHZ) / FM_SPAN_MHZ, 0), 1);
  return Math.sin((Math.PI / 2) * t);
}

export interface FmTick { mhz: number; major: boolean; label: string | null }

/** The ticks to draw: every 1 MHz from 88 to 100, then 102, 104, 108; major (with a numeral) at 88, 92, 96, 100, 108.
 *  A pure constant table, independent of the Stations. Returns a fresh array on every call. */
export function fmTicks(): FmTick[] {
  return FM_TICK_MHZ.map((mhz) => {
    const major = FM_MAJOR_MHZ.has(mhz);
    return { mhz, major, label: major ? String(mhz) : null };
  });
}
