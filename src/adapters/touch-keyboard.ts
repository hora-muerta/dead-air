// Layer 0 input: keyboard and touch map straight to actions. Needs no microphone (Req 3.2, 3.3).
export type Action =
  | { kind: 'turn_left' }
  | { kind: 'turn_right' }
  | { kind: 'forward' }
  | { kind: 'back' }
  | { kind: 'act' }
  | { kind: 'help' }
  | { kind: 'repeat' }
  | { kind: 'toggle_lang' }
  | { kind: 'menu' }
  | { kind: 'listen' }
  | { kind: 'option'; n: number }
  | { kind: 'talk_start' }
  | { kind: 'talk_end' };

/** Keydown -> action. Space is push-to-talk (hold). */
export function keyToAction(key: string, repeat = false): Action | null {
  if (repeat) return null;
  switch (key) {
    case 'ArrowLeft': return { kind: 'turn_left' };
    case 'ArrowRight': return { kind: 'turn_right' };
    case 'ArrowUp': return { kind: 'forward' };
    case 'ArrowDown': return { kind: 'back' };
    case 'Enter': return { kind: 'act' };
    case 'h': case 'H': case '?': return { kind: 'help' };
    case 'r': case 'R': return { kind: 'repeat' };
    case 'l': case 'L': return { kind: 'toggle_lang' };
    case 'Escape': return { kind: 'menu' };
    case 'e': case 'E': return { kind: 'listen' };
    case ' ': return { kind: 'talk_start' };
    default:
      if (/^[1-9]$/.test(key)) return { kind: 'option', n: Number(key) };
      return null;
  }
}

export interface Stroke {
  pointers: number; // max simultaneous touches
  dx: number;
  dy: number;
  durationMs: number;
}

export const SWIPE_PX = 50;
export const LONG_PRESS_MS = 550;
export const TAP_MAX_MOVE = 18;

/**
 * One finished stroke -> a gesture. Taps are counted by the caller (multi-tap window) and passed as tapCount.
 * Swipe left/right turn, swipe up forward, swipe down back, two-finger swipe left = menu,
 * two-finger tap = help, three-finger tap = language, long press = talk.
 */
export type Gesture = Action | { kind: 'tap' } | null;

export function classifyStroke(s: Stroke): Gesture {
  const dist = Math.hypot(s.dx, s.dy);
  if (dist >= SWIPE_PX) {
    const horizontal = Math.abs(s.dx) >= Math.abs(s.dy);
    if (s.pointers >= 2) return horizontal && s.dx < 0 ? { kind: 'menu' } : null;
    if (horizontal) return s.dx < 0 ? { kind: 'turn_left' } : { kind: 'turn_right' };
    return s.dy < 0 ? { kind: 'forward' } : { kind: 'back' };
  }
  if (dist <= TAP_MAX_MOVE) {
    if (s.pointers === 2) return { kind: 'help' };
    if (s.pointers >= 3) return { kind: 'toggle_lang' };
    if (s.durationMs >= LONG_PRESS_MS) return { kind: 'talk_end' };
    return { kind: 'tap' };
  }
  return null;
}

/** Single-finger taps grouped in a window: 1 = listen, 2 = act, 3+ = repeat. */
export function tapsToAction(count: number): Action | null {
  if (count <= 0) return null;
  if (count === 1) return { kind: 'listen' };
  if (count === 2) return { kind: 'act' };
  return { kind: 'repeat' };
}
