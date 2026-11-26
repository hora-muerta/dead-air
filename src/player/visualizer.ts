// Sound radar Visualizer for the Radio_UI (haunted-radio-ui R5.1 to R5.3, R5.7, R5.8, R5.10, R7.4).
// Pure core (blipMarks, fadeMarks) plus a thin painter (paintRadar) typed against a minimal 2D-context interface,
// so the module imports in Node. No DOM lookups, no clock, no randomness. The frame loop lives in main.ts.
import type { RadarBlip } from '../engine/radar.ts';

/** One drawn mark on the unit radar: centre (0,0), radius 1, +x right, +y down (screen axes). */
export interface Mark { id: string; x: number; y: number; alpha: number }

/** Distance in metres drawn at the rim; farther Blips sit on the rim. */
export const MAX_DISTANCE_M = 12;
/** Time in ms for a mark to go from 0 to full brightness or back. */
export const FADE_MS = 400;

const MIN_ALPHA = 0.25;
const ALPHA_SPAN = 0.6;

function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** One mark per Blip: angle from azimuthDeg (0 = top, +90 = right, 180 = bottom), radius non-decreasing in
 *  distance, target brightness non-decreasing in gain (R5.1 to R5.3). elevationDeg is not drawn. */
export function blipMarks(blips: readonly RadarBlip[]): Mark[] {
  return blips.map((b) => {
    const r = clamp01(b.distance / MAX_DISTANCE_M);
    const az = (b.azimuthDeg * Math.PI) / 180;
    return { id: b.id, x: r * Math.sin(az), y: -r * Math.cos(az), alpha: MIN_ALPHA + ALPHA_SPAN * clamp01(b.gain) };
  });
}

function approach(from: number, to: number, maxStep: number): number {
  if (Math.abs(to - from) <= maxStep) return to;
  return from + Math.sign(to - from) * maxStep;
}

/** Moves each mark's alpha toward its target by at most dtMs / FADE_MS; marks absent from `target` fade out and
 *  are dropped at 0 (R5.10, R7.4). With reducedMotion, returns `target` as is (no animation).
 *  A mark new in `target` starts from alpha 0. Positions follow `target` at once; a fading mark keeps its last
 *  position. Output order: `target` order, then fading marks in `prev` order. */
export function fadeMarks(prev: readonly Mark[], target: readonly Mark[], dtMs: number, reducedMotion: boolean): Mark[] {
  if (reducedMotion) return target.map((m) => ({ ...m }));
  const maxStep = Number.isFinite(dtMs) && dtMs > 0 ? dtMs / FADE_MS : 0;
  const before = new Map(prev.map((m) => [m.id, clamp01(m.alpha)]));
  const out: Mark[] = target.map((t) => ({ ...t, alpha: approach(before.get(t.id) ?? 0, clamp01(t.alpha), maxStep) }));
  const kept = new Set(target.map((t) => t.id));
  for (const p of prev) {
    if (kept.has(p.id)) continue;
    const alpha = approach(clamp01(p.alpha), 0, maxStep);
    if (alpha > 0) out.push({ ...p, alpha });
  }
  return out;
}

/** The part of CanvasRenderingContext2D the painter uses. A real 2D context satisfies it. */
export interface RadarContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  globalAlpha: number;
  clearRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
  stroke(): void;
}

/** Fixed, warm and dim colours (style.css --line and --amber). Nothing here changes over time. */
export const RING_COLOUR = '#3a2f22';
export const MARK_COLOUR = '#e8a33d';
const RING_ALPHA = 0.6;
const RING_WIDTH = 1;
/** Tube glow: a soft halo around each mark, at a fixed fraction of that mark's alpha. */
const GLOW_SHARE = 0.25;
const PAD = 0.08;
const DOT_SCALE = 0.035;
const GLOW_SCALE = 3;
const FULL = Math.PI * 2;

/** Draws one frame: a faint ring, then for each mark its tube glow and its dot at the mark's alpha. An empty list
 *  draws only the ring (R5.8). Brightness depends only on the marks' alpha, which `fadeMarks` limits (R5.7, R7.4). */
export function paintRadar(g: RadarContext, width: number, height: number, marks: readonly Mark[]): void {
  g.clearRect(0, 0, width, height);
  const radius = (Math.min(width, height) / 2) * (1 - PAD);
  if (!(radius > 0)) return;
  const cx = width / 2;
  const cy = height / 2;

  g.globalAlpha = RING_ALPHA;
  g.strokeStyle = RING_COLOUR;
  g.lineWidth = RING_WIDTH;
  g.beginPath();
  g.arc(cx, cy, radius, 0, FULL);
  g.stroke();

  const dot = Math.max(1, radius * DOT_SCALE);
  g.fillStyle = MARK_COLOUR;
  for (const m of marks) {
    if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
    const a = clamp01(m.alpha);
    if (a === 0) continue;
    const x = cx + m.x * radius;
    const y = cy + m.y * radius;
    g.globalAlpha = a * GLOW_SHARE;
    g.beginPath();
    g.arc(x, y, dot * GLOW_SCALE, 0, FULL);
    g.fill();
    g.globalAlpha = a;
    g.beginPath();
    g.arc(x, y, dot, 0, FULL);
    g.fill();
  }
  g.globalAlpha = 1;
}
