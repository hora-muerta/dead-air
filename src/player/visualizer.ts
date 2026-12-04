// Sound radar Visualizer for the Radio_UI (haunted-radio-ui R5.1 to R5.3, R5.7, R5.8, R5.10, R7.4).
// Pure core (blipMarks, fadeMarks) plus a thin painter (paintRadar) typed against a minimal 2D-context interface,
// so the module imports in Node. No DOM lookups, no clock, no randomness. The frame loop lives in main.ts.
// The First_Person_View pure functions (radio-visual-polish Requirement 19, D11, D12) follow the radar painter.
import type { RadarBlip } from '../engine/radar.ts';
import type { Node, Vec3, World } from '../engine/types.ts';
import { exitDirection, type ExitDir, type KnownExits } from './exits.ts';
import { clampLevel } from './intensity.ts';
import { kindSpec, type PropKind } from './props.ts';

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
  /** Path methods used by paintView only. Optional so the existing paintRadar fakes typed RadarContext still compile;
   *  paintView requires them through ViewContext. */
  moveTo?(x: number, y: number): void;
  lineTo?(x: number, y: number): void;
  closePath?(): void;
}

/** The context paintView needs: RadarContext with its path methods present. A real CanvasRenderingContext2D
 *  satisfies it. */
export type ViewContext = Required<RadarContext>;

/** Fixed, warm and dim colours (style.css --line and --amber). Nothing here changes over time. */
export const RING_COLOUR = '#3a2f22';
export const MARK_COLOUR = '#e8a33d';
/** The Game_Surface background. Only the Prop box fill (20.36) uses it; it is not a palette entry. */
export const BACKGROUND_COLOUR = '#000000';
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

// ---------------------------------------------------------------------------------------------------------------
// First_Person_View (radio-visual-polish Requirement 19; design D11, D12, "First_Person_View" and Data Models).
// Pure functions only: no DOM, no clock (time is an argument), no randomness; they never throw. Listener_Space is
// the frame of soundRadar: +x right, +y up, −z ahead, origin at the player's ear.
// ---------------------------------------------------------------------------------------------------------------

/** Horizontal field of view of the pinhole View_Projection. */
export const FOV_DEG = 110;
/** A point closer than this in front of the camera (or behind it) is not projected (19.10). */
export const NEAR_M = 0.1;
/** Screen height share of the Horizon_Line. */
export const HORIZON = 0.52;
/** The floor plane is y = −EYE_HEIGHT_M. */
export const EYE_HEIGHT_M = 1.6;
/** Floor_Grid cell size; a Walk_Motion shifts the grid by one cell. */
export const GRID_M = 1;
/** Depth at which the Floor_Grid alpha reaches 0. */
export const GRID_FAR_M = MAX_DISTANCE_M;
/** Plane of the ahead Doorway_Frames, and distance of the side walls. */
export const DOOR_AHEAD_M = 5;
export const WALL_M = 1.8;
/** Motion timings (19.12 to 19.14). */
export const PAN_MS = 400;
export const WALK_MS = 600;
export const SWAY_PERIOD_MS = 6000;
export const SWAY_PX = 3;
export const FLICKER_DEPTH = 0.12;
export const FLICKER_MIN_PERIOD_MS = 1500;
/** Sound_Light core radius in metres at its depth, and its cap as a share of min(width, height). */
export const LIGHT_RADIUS_M = 0.15;
export const LIGHT_MAX = 0.08;
/** Trail (19.11, D8 adapted). */
export const TRAIL_MS = 700;
export const TRAIL_SPACING_MS = 80;
export const TRAIL_SHARE = 0.45;
export const TRAIL_DOT = 0.7;
export const STILL_TRAIL_SAMPLES = 8;

/** Doorway geometry from the design table, in metres. */
const DOOR_SPACING_M = 1.6;
const DOOR_WIDTH_M = 1.2;
const DOOR_TOP_M = 0.5;
const SIDE_NEAR_M = 2.4;
const SIDE_FAR_M = 3.6;
/** Smallest Sound_Light core radius in pixels. */
const LIGHT_MIN_PX = 1.5;
/** Share of the Sound_Light alpha a far light loses at MAX_DISTANCE_M. */
const LIGHT_DISTANCE_DIM = 0.6;

const DEG = Math.PI / 180;

function finite(...vs: unknown[]): boolean {
  return vs.every((v) => typeof v === 'number' && Number.isFinite(v));
}

/** Smoothstep 3t² − 2t³ on [0, 1]: monotone, flat at both ends. */
function ease(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export interface ViewParams { width: number; height: number; fovDeg: number; yawOffsetDeg: number; swayX: number; swayY: number }
/** A projected point: screen x, y in canvas pixels; size = pixels per metre at that depth; depth in metres. */
export interface Projected { x: number; y: number; size: number; depth: number }

/** Listener_Space point of a Blip, the inverse of soundRadar's azimuth, elevation and distance (19.8):
 *  h = distance·cos(el); x = h·sin(az), y = distance·sin(el), z = −h·cos(az). null if any value is not finite. */
export function blipToListenerPoint(b: Pick<RadarBlip, 'azimuthDeg' | 'elevationDeg' | 'distance'>): Vec3 | null {
  if (typeof b !== 'object' || b === null) return null;
  const { azimuthDeg, elevationDeg, distance } = b;
  if (!finite(azimuthDeg, elevationDeg, distance)) return null;
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  const h = distance * Math.cos(el);
  return { x: h * Math.sin(az), y: distance * Math.sin(el), z: -h * Math.cos(az) };
}

/** View_Projection (19.8, 19.10, 19.12): rotates the point by yawOffsetDeg (Shown_Facing − facingDeg), then a pinhole
 *  projection with f = (width / 2) / tan(fovDeg / 2). null when depth < NEAR_M, when any value is not finite, or
 *  when the view has no positive size. A fovDeg outside (0, 180) falls back to FOV_DEG. */
export function projectPoint(p: Vec3, view: ViewParams): Projected | null {
  if (typeof p !== 'object' || p === null || typeof view !== 'object' || view === null) return null;
  const { width, height, yawOffsetDeg, swayX, swayY } = view;
  if (!finite(p.x, p.y, p.z, width, height, yawOffsetDeg, swayX, swayY)) return null;
  if (!(width > 0 && height > 0)) return null;
  const fov = finite(view.fovDeg) && view.fovDeg > 0 && view.fovDeg < 180 ? view.fovDeg : FOV_DEG;
  const d = yawOffsetDeg * DEG;
  const xr = p.x * Math.cos(d) + p.z * Math.sin(d);
  const zr = -p.x * Math.sin(d) + p.z * Math.cos(d);
  const depth = -zr;
  if (!(depth >= NEAR_M)) return null;
  const f = width / 2 / Math.tan((fov * DEG) / 2);
  const x = width / 2 + (f * xr) / depth + swayX;
  const y = height * HORIZON - (f * p.y) / depth + swayY;
  const size = f / depth;
  if (!finite(x, y, size)) return null;
  return { x, y, size, depth };
}

export interface Doorway { exitId: string; dir: ExitDir; slot: number; of: number }

const DOOR_ORDER: Record<ExitDir, number> = { ahead: 0, left: 1, right: 2, behind: 3 };

/** One model per Known_Exit id that is an exit of `node`, only while known.nodeId === node.id (19.5 to 19.7, D12);
 *  dir = exitDirection(exit.headingDeg, facingDeg); sorted ahead, left, right, behind, then Known_Exit order; slot
 *  and of count the exits of the same dir. A locked exit is a doorway like any other. Bad input → []. */
export function doorways(node: Node, known: KnownExits, facingDeg: number): Doorway[] {
  if (typeof node !== 'object' || node === null || typeof known !== 'object' || known === null) return [];
  if (known.nodeId !== node.id || !Array.isArray(known.ids) || !Array.isArray(node.exits)) return [];
  const seen = new Set<string>();
  const found: { exitId: string; dir: ExitDir; order: number }[] = [];
  known.ids.forEach((id, order) => {
    if (typeof id !== 'string' || seen.has(id)) return;
    const exit = node.exits.find((e) => typeof e === 'object' && e !== null && e.id === id);
    if (!exit) return;
    seen.add(id);
    found.push({ exitId: id, dir: exitDirection(exit.headingDeg, facingDeg), order });
  });
  found.sort((a, z) => DOOR_ORDER[a.dir] - DOOR_ORDER[z.dir] || a.order - z.order);
  const count: Record<ExitDir, number> = { ahead: 0, left: 0, right: 0, behind: 0 };
  for (const f of found) count[f.dir] += 1;
  const next: Record<ExitDir, number> = { ahead: 0, left: 0, right: 0, behind: 0 };
  return found.map((f) => ({ exitId: f.exitId, dir: f.dir, slot: next[f.dir]++, of: count[f.dir] }));
}

/** The four Listener_Space corners of a Doorway_Frame (design table), in drawing order bottom-near (or bottom-left),
 *  top-near, top-far, bottom-far. null for dir 'behind', an unknown dir, or a slot that is not a finite number. */
export function doorwayQuad(d: Doorway): [Vec3, Vec3, Vec3, Vec3] | null {
  if (typeof d !== 'object' || d === null || !finite(d.slot, d.of)) return null;
  const floor = -EYE_HEIGHT_M;
  const top = DOOR_TOP_M;
  if (d.dir === 'ahead') {
    const n = Math.max(1, d.of);
    const cx = (d.slot - (n - 1) / 2) * DOOR_SPACING_M;
    const l = cx - DOOR_WIDTH_M / 2;
    const r = cx + DOOR_WIDTH_M / 2;
    const z = -DOOR_AHEAD_M;
    return [{ x: l, y: floor, z }, { x: l, y: top, z }, { x: r, y: top, z }, { x: r, y: floor, z }];
  }
  if (d.dir === 'left' || d.dir === 'right') {
    const x = d.dir === 'left' ? -WALL_M : WALL_M;
    const near = -(SIDE_NEAR_M + DOOR_SPACING_M * d.slot);
    const far = -(SIDE_FAR_M + DOOR_SPACING_M * d.slot);
    return [{ x, y: floor, z: near }, { x, y: top, z: near }, { x, y: top, z: far }, { x, y: floor, z: far }];
  }
  return null;
}

/** Shortest signed turn from `fromDeg` to `toDeg`, in (−180, 180]; ±180 is +180 (to the right). Non-finite → 0.
 *  Each angle is reduced mod 360 (exact) before the subtraction, so two huge finite angles cannot overflow. */
export function shortestDelta(fromDeg: number, toDeg: number): number {
  if (!finite(fromDeg, toDeg)) return 0;
  const d = ((((toDeg % 360) - (fromDeg % 360)) % 360 + 540) % 360) - 180;
  return d === -180 ? 180 : d;
}

export interface Pan { fromDeg: number; toDeg: number }

/** The Shown_Facing during a Pan (19.12): fromDeg + shortestDelta × ease(elapsed / PAN_MS). Returns exactly toDeg
 *  from PAN_MS on (toDeg and fromDeg + delta are the same angle mod 360). A negative elapsed gives fromDeg; a
 *  non-finite elapsed or fromDeg gives toDeg (rest); a non-finite toDeg gives fromDeg, or 0 if both are bad. */
export function panStep(pan: Pan, elapsedMs: number): number {
  if (typeof pan !== 'object' || pan === null) return 0;
  const { fromDeg, toDeg } = pan;
  if (!finite(toDeg)) return finite(fromDeg) ? fromDeg : 0;
  if (!finite(fromDeg, elapsedMs)) return toDeg;
  const k = clamp01(elapsedMs / PAN_MS);
  if (k >= 1) return toDeg;
  return fromDeg + shortestDelta(fromDeg, toDeg) * ease(k);
}

/** Doorway cross-fade during a Pan (design D14, 19.12, 19.15). The OLD doorway set (the one shown before the turn)
 *  stays at full alpha for the first half of the Pan, then the old set fades out and the NEW set fades in over the
 *  second half: u = clamp01((elapsed − PAN_MS/2) / (PAN_MS/2)), newAlpha = ease(u), oldAlpha = 1 − newAlpha. Both are
 *  in [0, 1], monotone in elapsed time (one one-way fade each) and sum to 1. A negative elapsed gives (1, 0); a
 *  non-finite elapsed gives the rest state (0, 1), as panStep gives toDeg. */
export function panDoorFade(elapsedMs: number): { oldAlpha: number; newAlpha: number } {
  if (!finite(elapsedMs)) return { oldAlpha: 0, newAlpha: 1 };
  const half = PAN_MS / 2;
  const e = ease((elapsedMs - half) / half);
  return { oldAlpha: 1 - e, newAlpha: e };
}

export interface Walk { startT: number }

/** Walk_Motion (19.13): t = clamp01(startT + elapsed / WALK_MS); gridShiftM = ease(t) × GRID_M; placeAlpha = ease(t).
 *  A walk that starts during a walk passes the current t as startT, so the fade continues. A negative elapsed counts
 *  as 0; a non-finite startT counts as 0; a non-finite elapsed gives the rest state (t = 1, fully faded in). */
export function walkStep(walk: Walk, elapsedMs: number): { t: number; gridShiftM: number; placeAlpha: number } {
  const start = typeof walk === 'object' && walk !== null && finite(walk.startT) ? clamp01(walk.startT) : 0;
  const t = finite(elapsedMs) ? clamp01(start + Math.max(0, elapsedMs) / WALK_MS) : 1;
  const e = ease(t);
  return { t, gridShiftM: e * GRID_M, placeAlpha: e };
}

/** Idle_Sway (19.14): dx = amp·sin(2πt / SWAY_PERIOD_MS), dy = 0.5·amp·sin(4πt / SWAY_PERIOD_MS); |dx|, |dy| ≤ amp,
 *  slowest cycle 3 s. A negative amplitude counts as 0; a non-finite input gives no offset. */
export function idleSway(tMs: number, amplitudePx: number): { dx: number; dy: number } {
  if (!finite(tMs, amplitudePx)) return { dx: 0, dy: 0 };
  const amp = Math.max(0, amplitudePx);
  const w = (2 * Math.PI * (tMs % SWAY_PERIOD_MS)) / SWAY_PERIOD_MS;
  return { dx: amp * Math.sin(w), dy: 0.5 * amp * Math.sin(2 * w) };
}

/** FNV-1a 32-bit hash of a string: a fixed, deterministic per-light phase source (no randomness). */
function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Light_Flicker (19.14): 1 − FLICKER_DEPTH × (0.5 − 0.5·cos(2πt / period(id))), period(id) = 1500 + hash(id) mod 1500
 *  ms. In [1 − FLICKER_DEPTH, 1], at most one cycle per 1.5 s. A non-finite time gives 1 (rest). */
export function flicker(id: string, tMs: number): number {
  if (!finite(tMs)) return 1;
  const period = FLICKER_MIN_PERIOD_MS + (hashId(typeof id === 'string' ? id : '') % FLICKER_MIN_PERIOD_MS);
  const phase = (2 * Math.PI * (tMs % period)) / period;
  return 1 - FLICKER_DEPTH * (0.5 - 0.5 * Math.cos(phase));
}

/** Target Sound_Light alpha (19.9): (MIN_ALPHA + ALPHA_SPAN·clamp01(gain)) × (1 − 0.6·clamp01(distance / 12 m)).
 *  Non-decreasing in gain, non-increasing in distance, in [0, 1]. A NaN gain counts as 0, a NaN distance as far. */
export function lightAlpha(gain: number, distance: number): number {
  const g = typeof gain === 'number' ? clamp01(gain) : 0;
  const dist = typeof distance === 'number' && !Number.isNaN(distance) ? clamp01(distance / MAX_DISTANCE_M) : 1;
  return clamp01((MIN_ALPHA + ALPHA_SPAN * g) * (1 - LIGHT_DISTANCE_DIM * dist));
}

/** Sound_Light core radius in pixels (19.9): min(LIGHT_MAX·min(w, h), max(1.5, LIGHT_RADIUS_M·size)). Non-decreasing
 *  in size. A non-finite or negative size counts as 0 (+∞ as the cap); a canvas with no positive size gives 0. */
export function lightRadius(size: number, width: number, height: number): number {
  const side = finite(width, height) ? Math.min(width, height) : 0;
  if (!(side > 0)) return 0;
  const s = typeof size === 'number' && !Number.isNaN(size) ? Math.max(0, size) : 0;
  return Math.min(LIGHT_MAX * side, Math.max(LIGHT_MIN_PX, LIGHT_RADIUS_M * s));
}

/** One Sound_Light in Listener_Space. `alpha` is the faded alpha (lightAlpha × fade); the painter multiplies it by
 *  flicker and placeAlpha. */
export interface Light { id: string; p: Vec3; distance: number; alpha: number; moving: boolean }

/** Per-light alpha fade (19.15): reuses fadeMarks for the alpha (at most dtMs / FADE_MS per call, new lights start at
 *  0, vanished lights fade out at their last point and are dropped at 0; reducedMotion returns `target`). Each output
 *  light carries p, distance and moving by id: from `target` when present, else from `prev`. Order as fadeMarks. */
export function fadeLights(prev: readonly Light[], target: readonly Light[], dtMs: number, reducedMotion: boolean): Light[] {
  const ok = (l: unknown): l is Light => typeof l === 'object' && l !== null && typeof (l as Light).id === 'string';
  const prevL = Array.isArray(prev) ? prev.filter(ok) : [];
  const targetL = Array.isArray(target) ? target.filter(ok) : [];
  const byId = new Map<string, Light>();
  for (const l of prevL) byId.set(l.id, l);
  for (const l of targetL) byId.set(l.id, l); // target wins
  const toMark = (l: Light): Mark => ({ id: l.id, x: 0, y: 0, alpha: typeof l.alpha === 'number' ? l.alpha : 0 });
  const marks = fadeMarks(prevL.map(toMark), targetL.map(toMark), dtMs, reducedMotion === true);
  const out: Light[] = [];
  for (const m of marks) {
    const src = byId.get(m.id);
    if (!src) continue;
    out.push({ id: src.id, p: { ...src.p }, distance: src.distance, alpha: clamp01(m.alpha), moving: src.moving });
  }
  return out;
}

/** One Trail point in Listener_Space. */
export interface TrailPoint { id: string; p: Vec3; ageMs: number; alpha0: number }

function validPoint(p: unknown): p is Vec3 {
  return typeof p === 'object' && p !== null && finite((p as Vec3).x, (p as Vec3).y, (p as Vec3).z);
}

/** Ages points by dtMs (negative or non-finite → 0), drops those at TRAIL_MS or older, then adds a point at each
 *  moving light's current p when that id's newest point is missing or at least TRAIL_SPACING_MS old (19.11). New
 *  points have age 0 and alpha0 = clamp01(light.alpha) × TRAIL_SHARE. Order: surviving points, then new points. */
export function trailStep(
  prev: readonly TrailPoint[],
  lights: readonly Light[],
  moving: ReadonlySet<string>,
  dtMs: number,
): TrailPoint[] {
  const dt = finite(dtMs) && dtMs > 0 ? dtMs : 0;
  const out: TrailPoint[] = [];
  const newest = new Map<string, number>();
  for (const q of Array.isArray(prev) ? prev : []) {
    if (typeof q !== 'object' || q === null || typeof q.id !== 'string' || !validPoint(q.p)) continue;
    const age = (finite(q.ageMs) ? Math.max(0, q.ageMs) : TRAIL_MS) + dt;
    if (!(age < TRAIL_MS)) continue;
    out.push({ id: q.id, p: { ...q.p }, ageMs: age, alpha0: clamp01(q.alpha0) });
    const n = newest.get(q.id);
    if (n === undefined || age < n) newest.set(q.id, age);
  }
  const isMoving = (id: string): boolean => moving instanceof Set && moving.has(id);
  for (const l of Array.isArray(lights) ? lights : []) {
    if (typeof l !== 'object' || l === null || typeof l.id !== 'string' || !isMoving(l.id) || !validPoint(l.p)) continue;
    const n = newest.get(l.id);
    if (n !== undefined && n < TRAIL_SPACING_MS) continue;
    out.push({ id: l.id, p: { ...l.p }, ageMs: 0, alpha0: clamp01(l.alpha) * TRAIL_SHARE });
    newest.set(l.id, 0);
  }
  return out;
}

/** p.alpha0 × (1 − p.ageMs / TRAIL_MS), clamped to [0, 1]; non-increasing in ageMs. A non-finite age gives 0. */
export function trailAlpha(p: TrailPoint): number {
  if (typeof p !== 'object' || p === null || !finite(p.ageMs)) return 0;
  return clamp01(clamp01(p.alpha0) * (1 - Math.max(0, p.ageMs) / TRAIL_MS));
}

/** The still tail for Reduced_Motion (19.16, D8): samples[k] are the lights TRAIL_SPACING_MS·(k+1) before the
 *  snapshot; one point per light whose id is in `moving`, aged (k+1)·TRAIL_SPACING_MS, alpha0 = clamp01(alpha) ×
 *  TRAIL_SHARE. Samples that would be TRAIL_MS or older are skipped. Built once per snapshot, never per frame. */
export function stillTrail(samples: readonly (readonly Light[])[], moving: ReadonlySet<string>): TrailPoint[] {
  const out: TrailPoint[] = [];
  if (!Array.isArray(samples)) return out;
  samples.forEach((sample, k) => {
    const age = (k + 1) * TRAIL_SPACING_MS;
    if (age >= TRAIL_MS || !Array.isArray(sample)) return;
    for (const l of sample as readonly Light[]) {
      if (typeof l !== 'object' || l === null || typeof l.id !== 'string' || !validPoint(l.p)) continue;
      if (!(moving instanceof Set && moving.has(l.id))) continue;
      out.push({ id: l.id, p: { ...l.p }, ageMs: age, alpha0: clamp01(l.alpha) * TRAIL_SHARE });
    }
  });
  return out;
}

/** The ids of the Blips whose `moving` is true. */
export function movingIds(blips: readonly RadarBlip[]): Set<string> {
  const out = new Set<string>();
  for (const b of Array.isArray(blips) ? blips : []) {
    if (typeof b === 'object' && b !== null && b.moving === true && typeof b.id === 'string') out.add(b.id);
  }
  return out;
}

/** Everything paintView (task 24.2) needs for one frame. flickerAt is null under Reduced_Motion (flicker = 1). */
export interface ViewScene {
  view: ViewParams;
  gridShiftM: number;
  placeAlpha: number;
  doorways: readonly Doorway[];
  lights: readonly Light[];
  trail: readonly TrailPoint[];
  flickerAt: number | null;
  /** Multiplies every stroke width, so lines keep their CSS-pixel width on a canvas sized in device pixels
   *  (main.ts passes devicePixelRatio). Optional; a missing, non-finite or non-positive value counts as 1. */
  lineScale?: number;
  /** Alpha share of `doorways` during a Pan (panDoorFade's newAlpha, design D14). Optional; missing or non-finite
   *  counts as 1, and the value is clamped to [0, 1]. */
  doorFade?: number;
  /** The doorway set shown before the current Pan, drawn with its own yaw offset (Shown_Facing − the old true
   *  facing) at `fade` (panDoorFade's oldAlpha), so nothing vanishes at the first frame of a turn (design D14).
   *  Optional; missing means no old set. */
  oldDoorways?: { doorways: readonly Doorway[]; yawOffsetDeg: number; fade: number };
  /** The Fear_Params of the Fear_Level (Requirement 20.8, design D17). When present, the painter draws the Room_Shell
   *  with its Doorway_Openings, multiplies every depth-placed alpha by fog(meanDepth, fear.fogPow) (20.1, 20.2) and
   *  every element's alpha by the Flashlight_Cone factor at its screen position (20.7).
   *  Optional; omitted (or not an object) → the empty Requirement 19 room, drawn exactly as before. */
  fear?: Readonly<FearParams>;
  /** Light id (Blip id) → Prop_Kind, built in main.ts from propFor(blip.soundRef).kind (Requirement 20.3, D16). A
   *  light whose id maps to a drawn kind is painted as that Prop at its projected point, animated at `flickerAt`
   *  (null → the still Reduced_Motion form). Optional; omitted, a missing id or 'fallback' → the 19.8 Sound_Light. */
  props?: ReadonlyMap<string, PropKind>;
  /** Prop placement (Requirement 20.22 to 20.33, design D19): the true facing and the Arrival_Facing of the current
   *  node. With it (and `props`), the Props are drawn from propPlacements(propAnchors(…)): on-screen Props far to
   *  near, then the Edge_Silhouettes. Optional; omitted (or not an object) → the Props draw exactly as task 25.7 did. */
  placement?: { facingDeg: number; arrivalFacingDeg: number };
  /** Film_Grain frame index, from grainFrame(now) (20.16, D18). Drawn only with `fear`. Optional; omitted or
   *  non-finite (Reduced_Motion) → the still frame 0. */
  grainFrameIndex?: number;
  /** Extra Radio_Static strength from staticBurst(now − burstStartMs), in [0, 1] (20.13). Drawn only with `fear`, as a
   *  DANGER_ACCENT tint over the steady static. Optional; omitted or non-finite → 0, clamped to [0, 1]. */
  staticBurstStrength?: number;
  /** The Shadow_Figure placement from shadowFigure(…) (20.11, D18). Drawn only with `fear`, after the Radio_Static and
   *  Film_Grain, and not at all when its side holds a Doorway_Opening of `doorways` or `oldDoorways` (shadowBlocked).
   *  Optional; omitted, null or not a valid placement → no figure. */
  shadow?: ShadowPlacement | null;
  /** Lit_Scenery (Requirement 21.8): multiplies the base alpha of the walls, the ceiling, the Floor_Grid and the
   *  Horizon_Line, so the lines read as seams over the filled scenery. Optional; missing or non-finite counts as 1,
   *  and the value is clamped to [0, 1]. */
  shellScale?: number;
  /** Lit_Scenery (Requirement 21.9, 20.36): called with each Prop placement, before the Prop's strokes, instead of the
   *  opaque black box fill. Optional; missing or not a function keeps the black fill. */
  propUnder?: (pl: PropPlacement) => void;
  /** Lit_Scenery (Requirement 21.31): multiplies the alpha of the Doorway_Frame strokes. Missing or non-finite is 1;
   *  clamped to [0, 1]. */
  frameScale?: number;
}

// ---------------------------------------------------------------------------------------------------------------
// paintView: the First_Person_View painter (19.1 to 19.6, 19.9, 19.20; design "Painter"). Canvas 2D paths and arcs
// only, Cabinet palette only, every alpha clamped to [0, 1]. No clock and no randomness: the same scene always
// issues the same calls.
// ---------------------------------------------------------------------------------------------------------------

/** Cabinet highlight (the logo's tube dot): the hot centre of each Sound_Light. */
export const HIGHLIGHT_COLOUR = '#ffb347';
/** Floor_Grid alpha at depth 0; it falls linearly to 0 at GRID_FAR_M (19.3). */
export const GRID_ALPHA = 0.75;
export const HORIZON_ALPHA = 0.6;
export const DOOR_ALPHA = 0.8;
export const ARROW_ALPHA = 0.35;
/** Behind_Arrow height as a share of min(width, height) (19.6). */
export const ARROW_SCALE = 0.04;
/** Floor_Grid extent (design D14): lines at x = −GRID_HALF_M … GRID_HALF_M and z = −GRID_HALF_M … GRID_HALF_M, cut
 *  into GRID_M segments, the same in every direction, so a quarter turn maps the grid onto itself (19.12, no jump). */
export const GRID_HALF_M = 12;
const GRID_WIDTH = 1.25;
const HORIZON_WIDTH = 1;
const DOOR_WIDTH = 1.5;
/** The faint glow line under each Doorway_Frame: wider, at DOOR_GLOW_SHARE of the frame alpha. */
const DOOR_GLOW_WIDTH = 4;
const DOOR_GLOW_SHARE = 0.25;
const ARROW_WIDTH = 1.5;

/** Strokes one Listener_Space segment from p to q at base × fog(meanDepth, fogPow), clamped to [0, 1]. A segment with
 *  an end that does not project (behind the player or closer than NEAR_M) is skipped, and so is a zero alpha. With
 *  fogPow 1 this is the linear Floor_Grid falloff of 19.3: base × (1 − meanDepth / GRID_FAR_M). With `lit` (the
 *  Haunted_Scenery) the alpha is also multiplied by the Flashlight_Cone factor at the segment's screen midpoint. */
function fogSegment(g: ViewContext, view: ViewParams, p: Vec3, q: Vec3, base: number, fogPow: number, lit = false): void {
  if (!(base > 0)) return;
  const a = projectPoint(p, view);
  const b = projectPoint(q, view);
  if (!a || !b) return;
  const cone = lit ? coneFactor((a.x + b.x) / 2, (a.y + b.y) / 2, view) : 1;
  const alpha = clamp01(base * fog((a.depth + b.depth) / 2, fogPow) * cone);
  if (alpha === 0) return;
  g.globalAlpha = alpha;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
}

/** Room_Shell alphas at depth 0 (20.1): the walls a little below the Floor_Grid, so the floor stays the main
 *  reference, and the ceiling fainter still (design "Room_Shell geometry"). Depth_Fog and the Pan share multiply them. */
export const WALL_ALPHA = 0.55;
export const CEIL_ALPHA = 0.3;

/** A rectangle in a wall's own (u, v) plane coordinates; a Doorway_Opening cut. */
interface WallRect { u0: number; u1: number; v0: number; v1: number }

/** The cut positions of [a, b] in GRID_M cells counted from a: a, a + 1, … (strictly below b), then b. */
function cellCuts(a: number, b: number): number[] {
  const out = [a];
  for (let k = 1; a + k * GRID_M < b - 1e-9; k++) out.push(a + k * GRID_M);
  out.push(b);
  return out;
}

/** The cut positions of [a, b] at every whole multiple of GRID_M strictly inside, plus both ends (symmetric cells). */
function gridCuts(a: number, b: number): number[] {
  const out = [a];
  for (let k = Math.floor(a / GRID_M) + 1; k * GRID_M < b - 1e-9; k++) if (k * GRID_M > a + 1e-9) out.push(k * GRID_M);
  out.push(b);
  return out;
}

/** The parts of [u0, u1] on the line v = `at` that lie outside every opening whose v span holds `at` (edges
 *  included, so the frame stroke replaces the wall line on an opening edge). */
function outsideOpenings(u0: number, u1: number, at: number, holes: readonly WallRect[], across: boolean): [number, number][] {
  let parts: [number, number][] = [[u0, u1]];
  for (const h of holes) {
    const [lo, hi, vlo, vhi] = across ? [h.v0, h.v1, h.u0, h.u1] : [h.u0, h.u1, h.v0, h.v1];
    if (!(at >= vlo && at <= vhi)) continue;
    const next: [number, number][] = [];
    for (const [a, b] of parts) {
      if (b <= lo || a >= hi) {
        next.push([a, b]);
        continue;
      }
      if (lo > a) next.push([a, lo]);
      if (hi < b) next.push([hi, b]);
    }
    parts = next;
  }
  return parts;
}

/** Strokes one flat wall as lines cut into cells: lines of constant v (along u) and lines of constant u (along v),
 *  each piece projected end to end with its own Depth_Fog; the parts inside a Doorway_Opening are skipped. */
function drawWall(
  g: ViewContext, view: ViewParams, at: (u: number, v: number) => Vec3,
  us: readonly number[], vs: readonly number[], holes: readonly WallRect[], base: number, fogPow: number,
): void {
  for (const v of vs) {
    for (let i = 0; i + 1 < us.length; i++) {
      for (const [a, b] of outsideOpenings(us[i] as number, us[i + 1] as number, v, holes, false)) {
        fogSegment(g, view, at(a, v), at(b, v), base, fogPow, true);
      }
    }
  }
  for (const u of us) {
    for (let i = 0; i + 1 < vs.length; i++) {
      for (const [a, b] of outsideOpenings(vs[i] as number, vs[i + 1] as number, u, holes, true)) {
        fogSegment(g, view, at(u, a), at(u, b), base, fogPow, true);
      }
    }
  }
}

/** The back wall and the two side walls of the Room_Shell (20.1, D15) for one doorway set: the back wall at
 *  z = −BACK_WALL_M between x = ±WALL_M, the side walls at x = ±WALL_M from z = 0 to z = −BACK_WALL_M, all from the
 *  floor plane up to CEIL_M. An ahead Doorway_Frame cuts the back wall, a left or right one the matching side wall
 *  (the opening is the frame's rectangle in that wall's plane, clipped to the wall). */
function drawWalls(g: ViewContext, view: ViewParams, doors: readonly Doorway[], base: number, fogPow: number): void {
  if (!(base > 0)) return;
  const floor = -EYE_HEIGHT_M;
  const ceil = floor + CEIL_M;
  const back: WallRect[] = [];
  const left: WallRect[] = [];
  const right: WallRect[] = [];
  for (const d of doors) {
    if (typeof d !== 'object' || d === null) continue;
    const quad = doorwayQuad(d);
    if (!quad) continue;
    const ys = quad.map((c) => c.y);
    const v0 = Math.min(...ys);
    const v1 = Math.max(...ys);
    if (d.dir === 'ahead') {
      const xs = quad.map((c) => c.x);
      back.push({ u0: Math.max(-WALL_M, Math.min(...xs)), u1: Math.min(WALL_M, Math.max(...xs)), v0, v1 });
    } else {
      const zs = quad.map((c) => c.z);
      const rect = { u0: Math.max(-BACK_WALL_M, Math.min(...zs)), u1: Math.min(0, Math.max(...zs)), v0, v1 };
      (d.dir === 'left' ? left : right).push(rect);
    }
  }
  const heights = cellCuts(floor, ceil);
  drawWall(g, view, (x, y) => ({ x, y, z: -BACK_WALL_M }), gridCuts(-WALL_M, WALL_M), heights, back.filter((h) => h.u1 > h.u0), base, fogPow);
  const depths = gridCuts(-BACK_WALL_M, 0);
  drawWall(g, view, (z, y) => ({ x: -WALL_M, y, z }), depths, heights, left.filter((h) => h.u1 > h.u0), base, fogPow);
  drawWall(g, view, (z, y) => ({ x: WALL_M, y, z }), depths, heights, right.filter((h) => h.u1 > h.u0), base, fogPow);
}

/** Strokes one doorway set (a faint wide glow line, then the frame) at `alpha`; a frame with a corner that does not
 *  project is skipped for this frame. With a fogPow (the Haunted_Scenery), each frame's alpha is also multiplied by
 *  fog(mean depth of its four corners, fogPow). Returns true when the set has a behind exit (for the Behind_Arrow). */
function drawDoorSet(g: ViewContext, doors: readonly Doorway[], view: ViewParams, alpha: number, lw: number, fogPow: number | null = null): boolean {
  let behind = false;
  for (const d of doors) {
    if (typeof d !== 'object' || d === null) continue;
    if (d.dir === 'behind') {
      behind = true;
      continue;
    }
    const quad = doorwayQuad(d);
    if (!quad || alpha === 0) continue;
    const p0 = projectPoint(quad[0], view);
    const p1 = projectPoint(quad[1], view);
    const p2 = projectPoint(quad[2], view);
    const p3 = projectPoint(quad[3], view);
    if (!p0 || !p1 || !p2 || !p3) continue;
    // With the Haunted_Scenery the frame alpha also passes through Depth_Fog (mean corner depth) and the
    // Flashlight_Cone (at the centroid of the four projected corners).
    const fa = fogPow === null
      ? alpha
      : clamp01(
        alpha
          * fog((p0.depth + p1.depth + p2.depth + p3.depth) / 4, fogPow)
          * coneFactor((p0.x + p1.x + p2.x + p3.x) / 4, (p0.y + p1.y + p2.y + p3.y) / 4, view),
      );
    if (fa === 0) continue;
    for (const [w, a] of [[DOOR_GLOW_WIDTH, clamp01(fa * DOOR_GLOW_SHARE)], [DOOR_WIDTH, fa]] as const) {
      g.globalAlpha = a;
      g.lineWidth = w * lw;
      g.beginPath();
      g.moveTo(p0.x, p0.y);
      g.lineTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.lineTo(p3.x, p3.y);
      g.closePath();
      g.stroke();
    }
  }
  return behind;
}

/** Draws the First_Person_View: with scene.fear, the Room_Shell back wall and side walls (Doorway_Openings cut) and
 *  the ceiling; then the Floor_Grid, Horizon_Line, Doorway_Frames and one Behind_Arrow, Trail dots, then Sound_Lights
 *  (glow, then core); resets globalAlpha to 1. With scene.fear every depth-placed alpha is multiplied by
 *  fog(meanDepth, fear.fogPow) (20.2), and every element's alpha by coneFactor at its screen position (the
 *  Flashlight_Cone, 20.7); without it the output is the Requirement 19 room. The canvas size passed here
 *  wins over scene.view's width and height. A canvas with no positive finite size is only cleared. A locked exit
 *  draws like any other. */
export function paintView(g: ViewContext, width: number, height: number, scene: ViewScene): void {
  g.clearRect(0, 0, width, height);
  if (!(finite(width, height) && width > 0 && height > 0)) {
    g.globalAlpha = 1;
    return;
  }
  const sv: Partial<ViewParams> = typeof scene === 'object' && scene !== null && typeof scene.view === 'object' && scene.view !== null ? scene.view : {};
  const view: ViewParams = {
    width,
    height,
    fovDeg: finite(sv.fovDeg) ? (sv.fovDeg as number) : FOV_DEG,
    yawOffsetDeg: finite(sv.yawOffsetDeg) ? (sv.yawOffsetDeg as number) : 0,
    swayX: finite(sv.swayX) ? (sv.swayX as number) : 0,
    swayY: finite(sv.swayY) ? (sv.swayY as number) : 0,
  };
  const s: Partial<ViewScene> = typeof scene === 'object' && scene !== null ? scene : {};
  const shift = finite(s.gridShiftM) ? Math.min(GRID_M, Math.max(0, s.gridShiftM as number)) : 0;
  const place = typeof s.placeAlpha === 'number' ? clamp01(s.placeAlpha) : 1;
  const doors = Array.isArray(s.doorways) ? s.doorways : [];
  const lights = Array.isArray(s.lights) ? s.lights : [];
  const trail = Array.isArray(s.trail) ? s.trail : [];
  const flickerAt = finite(s.flickerAt) ? (s.flickerAt as number) : null;
  const side = Math.min(width, height);
  const lw = finite(s.lineScale) && (s.lineScale as number) > 0 ? (s.lineScale as number) : 1;
  // Haunted_Scenery (20.1, 20.2, D15): with Fear_Params the Room_Shell is drawn and every depth-placed alpha passes
  // through Depth_Fog at fear.fogPow. Without them `fogPow` is null and the Requirement 19 room is drawn unchanged
  // (the Floor_Grid keeps its linear falloff, fog power 1).
  const fear = typeof s.fear === 'object' && s.fear !== null ? s.fear : null;
  const fogPow = fear === null ? null : fear.fogPow;
  const gridPow = fogPow === null ? 1 : fogPow;
  // Flashlight_Cone (20.7): with Fear_Params every element's alpha is also multiplied by coneFactor at its screen
  // position; without them `cone` is 1 everywhere, so the Requirement 19 room is unchanged.
  const lit = fogPow !== null;
  const cone = (x: number, y: number): number => (lit ? coneFactor(x, y, view) : 1);
  const shell = finite(s.shellScale) ? clamp01(s.shellScale as number) : 1;
  const frame = finite(s.frameScale) ? clamp01(s.frameScale as number) : 1;
  const newFade = finite(s.doorFade) ? clamp01(s.doorFade as number) : 1;
  const old = s.oldDoorways;
  const hasOld = typeof old === 'object' && old !== null && Array.isArray(old.doorways) && finite(old.yawOffsetDeg, old.fade);

  g.strokeStyle = MARK_COLOUR;
  g.lineWidth = GRID_WIDTH * lw;

  // Room_Shell back wall and side walls (20.1, D15), with the Doorway_Openings cut. The walls sit at the true facing,
  // like the doorways, so during a Pan they cross-fade with the doorway sets (D14): the old shell (old openings, old
  // yaw offset) at the old share, the new shell at the new share; at rest only the new shell, at full alpha.
  if (fogPow !== null) {
    drawWalls(g, view, doors, WALL_ALPHA * shell * (hasOld ? newFade : 1), fogPow);
    if (hasOld && old) drawWalls(g, { ...view, yawOffsetDeg: old.yawOffsetDeg }, old.doorways, WALL_ALPHA * shell * clamp01(old.fade), fogPow);
  }

  // Ceiling (20.1, D15): the mirror of the Floor_Grid at CEIL_M above the floor plane, fainter, the same in every
  // direction (so a Pan shows no jump) and shifted with the Walk_Motion like the floor.
  if (fogPow !== null) {
    const cy = -EYE_HEIGHT_M + CEIL_M;
    for (let k = -GRID_HALF_M; k <= GRID_HALF_M; k += GRID_M) {
      const z = k + shift;
      for (let x = -GRID_HALF_M; x < GRID_HALF_M; x += GRID_M) fogSegment(g, view, { x, y: cy, z }, { x: x + GRID_M, y: cy, z }, CEIL_ALPHA * shell, fogPow, true);
    }
    for (let x = -GRID_HALF_M; x <= GRID_HALF_M; x += GRID_M) {
      for (let z = -GRID_HALF_M; z < GRID_HALF_M; z += GRID_M) fogSegment(g, view, { x, y: cy, z }, { x, y: cy, z: z + GRID_M }, CEIL_ALPHA * shell, fogPow, true);
    }
  }

  // Floor_Grid (19.3, D14), the floor of the Room_Shell: the same in every direction, so a Pan shows no jump. Cross
  // lines (constant z) move toward the player by gridShiftM during a Walk_Motion; segments that do not project are
  // skipped, and alpha falls with depth (Depth_Fog at the fear fog power, or linearly without Fear_Params).
  const fy = -EYE_HEIGHT_M;
  for (let k = -GRID_HALF_M; k <= GRID_HALF_M; k += GRID_M) {
    const z = k + shift;
    for (let x = -GRID_HALF_M; x < GRID_HALF_M; x += GRID_M) fogSegment(g, view, { x, y: fy, z }, { x: x + GRID_M, y: fy, z }, GRID_ALPHA * shell, gridPow, lit);
  }
  for (let x = -GRID_HALF_M; x <= GRID_HALF_M; x += GRID_M) {
    for (let z = -GRID_HALF_M; z < GRID_HALF_M; z += GRID_M) fogSegment(g, view, { x, y: fy, z }, { x, y: fy, z: z + GRID_M }, GRID_ALPHA * shell, gridPow, lit);
  }

  // Horizon_Line (19.4): the full width, at the horizon level plus the vertical sway. With the Haunted_Scenery it is
  // cut into HORIZON_PIECES equal pieces, each at HORIZON_ALPHA × the Flashlight_Cone factor of its midpoint, so it
  // fades toward the edges with the rest of the room; without it, one stroke as before.
  const hy = height * HORIZON + view.swayY;
  g.lineWidth = HORIZON_WIDTH * lw;
  const pieces = lit ? HORIZON_PIECES : 1;
  for (let i = 0; i < pieces; i++) {
    const x0 = (width * i) / pieces;
    const x1 = (width * (i + 1)) / pieces;
    g.globalAlpha = lit ? clamp01(HORIZON_ALPHA * shell * coneFactor((x0 + x1) / 2, hy, view)) : HORIZON_ALPHA * shell;
    g.beginPath();
    g.moveTo(x0, hy);
    g.lineTo(x1, hy);
    g.stroke();
  }

  // Doorway_Frames (19.5, D14): during a Pan the old set (rotated with the view by its own yaw offset) and the new set
  // cross-fade; at rest only the new set is drawn, at full alpha. The Behind_Arrow takes the share of the sets that
  // have a behind exit, at most 1, so it stays steady when both sets have one.
  // With Fear_Params each frame is a Doorway_Opening edge and its alpha also passes through Depth_Fog.
  let behindShare = drawDoorSet(g, doors, view, clamp01(DOOR_ALPHA * place * newFade * frame), lw, fogPow) ? newFade : 0;
  if (hasOld && old) {
    const oldFade = clamp01(old.fade);
    const oldView: ViewParams = { ...view, yawOffsetDeg: old.yawOffsetDeg };
    if (drawDoorSet(g, old.doorways, oldView, clamp01(DOOR_ALPHA * place * oldFade * frame), lw, fogPow)) behindShare += oldFade;
  }
  const behind = behindShare > 0;

  // Behind_Arrow (19.6): one faint chevron pointing down at the bottom centre, for all behind exits together.
  const h = ARROW_SCALE * side;
  const arrowX = width / 2 + view.swayX;
  const tip = height - h + view.swayY;
  const arrowAlpha = clamp01(ARROW_ALPHA * place * Math.min(1, behindShare) * cone(arrowX, tip - h / 2));
  if (behind && arrowAlpha > 0) {
    const cx = arrowX;
    g.globalAlpha = arrowAlpha;
    g.lineWidth = ARROW_WIDTH * lw;
    g.beginPath();
    g.moveTo(cx - h, tip - h);
    g.lineTo(cx, tip);
    g.lineTo(cx + h, tip - h);
    g.stroke();
  }

  // The shown alpha and projected point of one Sound_Light (19.8, 19.9): its faded alpha × Light_Flicker × placeAlpha,
  // and with Fear_Params × Depth_Fog × Flashlight_Cone (20.2, 20.7). null when it does not project (behind the player
  // or closer than NEAR_M, 19.10, 20.5) or its alpha is 0, so it draws nothing.
  const shown = (l: Light): { pr: Projected; a: number } | null => {
    const fl = flickerAt === null ? 1 : flicker(l.id, flickerAt);
    const a0 = clamp01((typeof l.alpha === 'number' ? clamp01(l.alpha) : 0) * fl * place);
    const pr = a0 > 0 ? projectPoint(l.p, view) : null;
    if (!pr) return null;
    const a = fogPow === null ? a0 : clamp01(a0 * fog(pr.depth, fogPow) * cone(pr.x, pr.y));
    return a > 0 ? { pr, a } : null;
  };

  // Props (20.3 to 20.6, D16): a light whose id the scene `props` map names with a drawn Prop_Kind is painted as that
  // Prop at its projected point, far to near, instead of the Sound_Light; its alpha is the light's shown alpha (Depth_Fog
  // and Flashlight_Cone included). A Prop light that does not project draws nothing. Animated at flickerAt; under
  // Reduced_Motion (flickerAt null) every Prop takes its still form.
  const propMap = typeof s.props === 'object' && s.props !== null && typeof s.props.get === 'function' ? s.props : null;
  const asProp = new Set<Light>();
  const placement = typeof s.placement === 'object' && s.placement !== null ? s.placement : null;
  if (propMap !== null && placement !== null) {
    // Prop placement (20.22 to 20.33, D19 Step 3). The anchors take each light's shown alpha before fog (faded alpha
    // × Light_Flicker × placeAlpha, as `shown` computes it); propPlacements adds the fog at the clamped fog depth, the
    // Flashlight_Cone on screen (none at the edge) and the alpha floor. Order: on-screen far to near, then the
    // Edge_Silhouettes, which sit fixed to the canvas edge (no sway, no shake, no cone factor).
    const anchorLights: Light[] = [];
    for (const l of lights) {
      if (typeof l !== 'object' || l === null || typeof l.id !== 'string' || !validPoint(l.p)) continue;
      if (!isDrawnKind(propMap.get(l.id))) continue;
      asProp.add(l);
      const fl = flickerAt === null ? 1 : flicker(l.id, flickerAt);
      anchorLights.push({ ...l, alpha: clamp01((typeof l.alpha === 'number' ? clamp01(l.alpha) : 0) * fl * place) });
    }
    const anchors = propAnchors(anchorLights, propMap, placement.facingDeg, placement.arrivalFacingDeg);
    for (const pl of propPlacements(anchors, view, fogPow === null ? 1 : fogPow, place)) {
      const a = clamp01(pl.alpha);
      // Opaque black over the Prop's box at its shown alpha, before its strokes (20.36): the Floor_Grid and the
      // Doorway_Frame lines do not show through an outline-only Prop. Black is the background, not a palette entry.
      g.fillStyle = BACKGROUND_COLOUR;
      if (typeof s.propUnder === 'function') s.propUnder(pl);
      else pRect(g, pl.x - pl.box.hw * pl.k, pl.centreY - pl.box.up * pl.k, 2 * pl.box.hw * pl.k, (pl.box.up + pl.box.down) * pl.k, a, 'fill');
      if (pl.below) {
        // The descending steps, top step on the floor line at the base, then the kind's own shape at their foot.
        drawProp(g, 'stairs', pl.id, pl.x, pl.centreY, pl.k, a, lw, flickerAt);
        if (pl.kind !== 'stairs') {
          const own = propBox(pl.kind, false);
          drawProp(g, pl.kind, pl.id, pl.x, pl.centreY + belowFootOffsetM(own) * pl.k, pl.k * BELOW_FOOT_SCALE, a, lw, flickerAt);
        }
      } else {
        drawProp(g, pl.kind, pl.id, pl.x, pl.centreY, pl.k, a, lw, flickerAt);
      }
    }
    g.strokeStyle = MARK_COLOUR;
  } else if (propMap !== null) {
    const drawn: { kind: DrawnKind; id: string; pr: Projected; a: number }[] = [];
    for (const l of lights) {
      if (typeof l !== 'object' || l === null || typeof l.id !== 'string' || !validPoint(l.p)) continue;
      const kind = propMap.get(l.id);
      if (!isDrawnKind(kind)) continue;
      asProp.add(l);
      const sh = shown(l);
      if (sh) drawn.push({ kind, id: l.id, pr: sh.pr, a: sh.a });
    }
    drawn.sort((p, q) => q.pr.depth - p.pr.depth);
    for (const d of drawn) drawProp(g, d.kind, d.id, d.pr.x, d.pr.y, legacyPropScale(d.pr.size, width, height), d.a, lw, flickerAt);
    g.strokeStyle = MARK_COLOUR;
  }

  // Trail dots (19.11): no glow, radius TRAIL_DOT × the light radius at that depth.
  g.fillStyle = MARK_COLOUR;
  for (const q of trail) {
    if (typeof q !== 'object' || q === null || !validPoint(q.p)) continue;
    const a0 = clamp01(trailAlpha(q) * place);
    const pr = a0 > 0 ? projectPoint(q.p, view) : null;
    if (!pr) continue;
    const a = fogPow === null ? a0 : clamp01(a0 * fog(pr.depth, fogPow) * cone(pr.x, pr.y));
    if (a === 0) continue;
    g.globalAlpha = a;
    g.beginPath();
    g.arc(pr.x, pr.y, TRAIL_DOT * lightRadius(pr.size, width, height), 0, FULL);
    g.fill();
  }

  // Sound_Lights (19.8, 19.9): glow at GLOW_SCALE × r in amber, then the core in the highlight colour.
  // A light drawn as a Prop above is skipped here; every other light (no map, no entry, 'fallback') is the
  // Fallback_Prop of 20.4, the 19.8 Sound_Light.
  for (const l of lights) {
    if (typeof l !== 'object' || l === null || !validPoint(l.p) || asProp.has(l)) continue;
    const sh = shown(l);
    if (!sh) continue;
    const { pr, a } = sh;
    const r = lightRadius(pr.size, width, height);
    g.fillStyle = MARK_COLOUR;
    g.globalAlpha = clamp01(a * GLOW_SHARE);
    g.beginPath();
    g.arc(pr.x, pr.y, r * GLOW_SCALE, 0, FULL);
    g.fill();
    g.fillStyle = HIGHLIGHT_COLOUR;
    g.globalAlpha = a;
    g.beginPath();
    g.arc(pr.x, pr.y, r, 0, FULL);
    g.fill();
  }

  // Radio_Static (steady, plus any Static_Burst in DANGER_ACCENT) and Film_Grain (20.13, 20.16, D18), over the whole
  // view and through the Flashlight_Cone veil. Haunted_Scenery only: without Fear_Params the Requirement 19 room is
  // unchanged.
  if (fear !== null) {
    const burst = finite(s.staticBurstStrength) ? clamp01(s.staticBurstStrength as number) : 0;
    drawRadioStatic(g, view, fear.staticStrength, burst);
    drawFilmGrain(g, view, finite(s.grainFrameIndex) ? (s.grainFrameIndex as number) : 0, fear.grainStrength, lw);
    // Shadow_Figure (20.11, 20.12, D18): at the cone edge, last, and never on a side that holds a Doorway_Opening of
    // the current set or of the set still fading out during a Pan.
    const shade = s.shadow;
    if (isPlacement(shade) && !shadowBlocked(shade, doors) && !(hasOld && old && shadowBlocked(shade, old.doorways))) {
      drawShadowFigure(g, view, shade, place, fear.fogPow, lw);
    }
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Haunted_Scenery (radio-visual-polish Requirement 20; design D15, D17, D18): constants, the Fear_Params and the
// Depth_Fog. Pure: no DOM, no clock, no randomness; level and depth are arguments and nothing throws.
// ---------------------------------------------------------------------------------------------------------------

/** Room_Shell ceiling height above the floor plane, in metres (D15): y = −EYE_HEIGHT_M + CEIL_M = 0.8 m above the ear. */
export const CEIL_M = 2.4;
/** Room_Shell back wall at z = −BACK_WALL_M (D15), the same plane as an ahead Doorway_Frame. */
export const BACK_WALL_M = DOOR_AHEAD_M;
/** Flashlight_Cone full angle in degrees and the ambient floor outside it (20.7). */
export const CONE_DEG = 70;
export const CONE_AMBIENT = 0.08;
/** Film_Grain frame swap interval: at most 3 distinct frames in any closed 1 s window, so at most 2 changes a
 *  second, below the Flash limit of 3 (20.16). */
export const GRAIN_FRAME_MS = 500;
/** Static_Burst length and the minimum gap between two bursts (20.13, 20.14). */
export const BURST_MS = 300;
export const BURST_COOLDOWN_MS = 1000;
/** Camera_Shake settle time and amplitude cap in CSS px (20.15). */
export const SHAKE_MS = 300;
export const SHAKE_PX = 6;
/** The one dark red, for danger only: the ON AIR lamp Prop, the Static_Burst tint and the Shadow_Figure edge (20.6). */
export const DANGER_ACCENT = '#7a1f14';

/** The scenery parameters for one Fear_Level (20.8). Bounds: fogPow in [1, 3], flickerDepth in [0, 0.2],
 *  flickerHz in [0, 2], grainStrength and staticStrength in [0, 0.2], swayPeriodMs in [6000, 8000],
 *  shadowChance in [0, 0.2]. */
export interface FearParams {
  fogPow: number;
  flickerDepth: number;
  flickerHz: number;
  grainStrength: number;
  staticStrength: number;
  swayPeriodMs: number;
  shadowChance: number;
}

/** The fear table of design D17, one frozen row per level 1, 2, 3. Every field is non-decreasing in the level
 *  (swayPeriodMs too: a slower breathing), and flickerHz stays at most 2, a margin below the Flash limit. */
const FEAR_TABLE: readonly Readonly<FearParams>[] = Object.freeze([
  Object.freeze({ fogPow: 1.4, flickerDepth: 0, flickerHz: 0, grainStrength: 0.04, staticStrength: 0.03, swayPeriodMs: 6000, shadowChance: 0 }),
  Object.freeze({ fogPow: 1.8, flickerDepth: 0.08, flickerHz: 1, grainStrength: 0.09, staticStrength: 0.07, swayPeriodMs: 7000, shadowChance: 0 }),
  Object.freeze({ fogPow: 2.4, flickerDepth: 0.16, flickerHz: 2, grainStrength: 0.16, staticStrength: 0.12, swayPeriodMs: 8000, shadowChance: 0.14 }),
]);

/** Fear_Params of a Fear_Level (20.8 to 20.10): the level is clamped with clampLevel (NaN → 1, fractions round,
 *  out of range to 1 or 3), then the frozen row of the fear table is returned. */
export function fearParams(level: number): Readonly<FearParams> {
  return FEAR_TABLE[clampLevel(typeof level === 'number' ? level : Number.NaN) - 1]!;
}

/** The fear flicker (20.8, 20.16, D17): the shared dimming factor main.ts applies to every drawn Sound_Light and Prop,
 *  1 − flickerDepth × (0.5 − 0.5·cos(2π·flickerHz·t)), in [1 − flickerDepth, 1]. One smooth cosine cycle per
 *  1 / flickerHz s, so with flickerHz ≤ 2 it turns at most 2 × flickerHz times in any 1 s window, below the Flash
 *  limit of 3 cycles. 1 (no dimming) when flickerHz is not positive (level 1), for a non-finite time, a non-finite
 *  flickerHz or a flickerDepth outside [0, 1]. Pure: time is an argument. */
export function fearDim(fp: Readonly<FearParams>, tMs: number): number {
  if (typeof fp !== 'object' || fp === null) return 1;
  const { flickerHz, flickerDepth } = fp;
  if (!finite(tMs, flickerHz, flickerDepth) || !(flickerHz > 0) || !(flickerDepth >= 0 && flickerDepth <= 1)) return 1;
  const periodMs = 1000 / flickerHz;
  return 1 - flickerDepth * (0.5 - 0.5 * Math.cos((2 * Math.PI * (tMs % periodMs)) / periodMs));
}

/** Width in degrees of the Flashlight_Cone's soft edge: from the half-angle CONE_DEG / 2 the factor eases from 1 down
 *  to CONE_AMBIENT over this many degrees, so the cone has no hard rim (20.7; a tuning value, Open Question 12). */
export const CONE_SOFT_DEG = 15;
/** The Horizon_Line is cut into this many pieces under the Haunted_Scenery, each with its own cone factor. */
export const HORIZON_PIECES = 24;

/** Flashlight_Cone multiplier (20.7, D17) for the screen point (sx, sy): the cone axis is the view centre
 *  (width / 2 + swayX, height × HORIZON + swayY), so the cone sways with the Idle_Sway, and the room is drawn at the
 *  Shown_Facing, so a Pan sweeps the lit part across it. The point's angle from the axis is atan(r / f), with r its
 *  pixel distance from the centre and f the focal length of projectPoint. Up to CONE_DEG / 2 the factor is 1; over
 *  the next CONE_SOFT_DEG it eases (smoothstep) down to CONE_AMBIENT, and stays there beyond. In [CONE_AMBIENT, 1],
 *  non-increasing in the angle, no clock. A non-finite input or a view with no positive size gives CONE_AMBIENT. */
export function coneFactor(sx: number, sy: number, view: ViewParams): number {
  if (typeof view !== 'object' || view === null) return CONE_AMBIENT;
  const { width, height, swayX, swayY } = view;
  if (!finite(sx, sy, width, height, swayX, swayY) || !(width > 0 && height > 0)) return CONE_AMBIENT;
  const fov = finite(view.fovDeg) && view.fovDeg > 0 && view.fovDeg < 180 ? view.fovDeg : FOV_DEG;
  const f = width / 2 / Math.tan((fov * DEG) / 2);
  const r = Math.hypot(sx - (width / 2 + swayX), sy - (height * HORIZON + swayY));
  const angleDeg = Math.atan(r / f) / DEG;
  if (Number.isNaN(angleDeg)) return CONE_AMBIENT;
  const t = (angleDeg - CONE_DEG / 2) / CONE_SOFT_DEG;
  return Math.min(1, Math.max(CONE_AMBIENT, 1 - (1 - CONE_AMBIENT) * ease(t)));
}

/** Depth_Fog multiplier in [0, 1] (20.2, D15): clamp01(1 − depth / GRID_FAR_M) ** fogPow. Never rises with depth.
 *  A depth at or before the eye gives 1, at or past GRID_FAR_M gives 0, NaN gives 0 (nothing drawn). A non-finite
 *  or negative fogPow counts as 1, the linear falloff of the Requirement 19 Floor_Grid. */
export function fog(depthM: number, fogPow: number): number {
  if (typeof depthM !== 'number' || Number.isNaN(depthM)) return 0;
  const pow = typeof fogPow === 'number' && Number.isFinite(fogPow) && fogPow >= 0 ? fogPow : 1;
  const base = clamp01(1 - depthM / GRID_FAR_M);
  return clamp01(base ** pow);
}

// ---------------------------------------------------------------------------------------------------------------
// Prop placement, Step 1 and Alpha (radio-visual-polish Requirement 20.24 to 20.26, 20.29, 20.30, 20.32, 20.33;
// design "Prop placement and visibility", D19). Pure: no clock, no DOM, no randomness; bad input gives a safe value
// and nothing throws. propPlacements (Step 2) and the paintView wiring (Step 3) build on these.
// ---------------------------------------------------------------------------------------------------------------

/** A source closer than SELF_M to the player in the horizontal plane is a Self_Source (20.24). */
export const SELF_M = 0.5;
/** A Self_Source Prop stands this far straight ahead, on the floor (20.24). */
export const SELF_AHEAD_M = 1.5;
/** The room carousel stands this far ahead along the Arrival_Facing, on the floor (20.30). */
export const CAROUSEL_AHEAD_M = 4;
/** The Depth_Fog of a Prop uses its depth clamped to at most this (20.25). GRID_FAR_M does not change. */
export const PROP_FOG_MAX_M = 8;
/** Structural_Props and the ON AIR lamp never go below this alpha × placeAlpha (20.26). */
export const PROP_ALPHA_FLOOR = 0.35;

/** Which Step 1 rule gave a Prop_Anchor: the room carousel, a Self_Source, a source below the floor, a
 *  Structural_Prop on the floor, or the source point itself. */
export type PropRule = 'room' | 'self' | 'below' | 'floor' | 'source';

/** Where the First_Person_View stands one Prop (the Prop_Anchor), in Listener_Space at the true facing. */
export interface PropAnchor {
  id: string; kind: DrawnKind;
  /** Listener_Space at the true facing. */
  p: Vec3;
  rule: PropRule;
  /** true: p is the bottom of the Prop's box (rules room, self, below, floor). */
  base: boolean;
  /** true only for rule 'below': steps going down from the floor line. */
  below: boolean;
  /** true only for rule 'self': projected at yaw offset 0, so it stays ahead during a Pan. */
  fixedYaw: boolean;
  /** The light's shown alpha before fog (a0), in [0, 1]. */
  alpha: number;
}

function anchorAlpha(a: unknown): number {
  return typeof a === 'number' && Number.isFinite(a) ? clamp01(a) : 0;
}

/** Prop_Anchors for one frame (20.24, 20.29, 20.30, 20.33): one per light whose id `props` maps to a drawn kind and
 *  whose point is finite, by the first matching rule of design Step 1: (1) all carousel-kind lights of a frame with a
 *  carousel Self_Source give one 'room' anchor at (4·sin(a − f), −EYE_HEIGHT_M, −4·cos(a − f)), with the first such
 *  light's id and the largest of their alphas; (2) a Self_Source (h < SELF_M) stands at (0, −EYE_HEIGHT_M,
 *  −SELF_AHEAD_M) with a fixed yaw; (3) a point below the floor moves to the floor with steps going down; (4) a
 *  Structural_Prop moves to the floor at its x and z; (5) any other Prop keeps its source point. A non-finite
 *  facingDeg or arrivalFacingDeg counts as a relative angle of 0. A light with a non-finite point, or a fallback or
 *  unmapped kind, is skipped (it stays the 19.8 Sound_Light). Output in `lights` order. Pure; no clock. */
export function propAnchors(
  lights: readonly Light[],
  props: ReadonlyMap<string, PropKind>,
  facingDeg: number,
  arrivalFacingDeg: number,
): PropAnchor[] {
  if (!Array.isArray(lights)) return [];
  if (typeof props !== 'object' || props === null || typeof props.get !== 'function') return [];
  const F = -EYE_HEIGHT_M;

  // The lights that get an anchor: a drawn kind and a finite point.
  const placed: { l: Light; kind: DrawnKind; h: number }[] = [];
  for (const l of lights) {
    if (typeof l !== 'object' || l === null || typeof l.id !== 'string' || !validPoint(l.p)) continue;
    const kind = props.get(l.id);
    if (!isDrawnKind(kind)) continue;
    const h = Math.hypot(l.p.x, l.p.z);
    if (!Number.isFinite(h)) continue;
    placed.push({ l, kind, h });
  }

  // Rule 1: the room carousel, when any carousel-kind light is a Self_Source.
  const carousels = placed.filter((e) => e.kind === 'carousel');
  const first = carousels[0];
  const room = carousels.some((e) => e.h < SELF_M);
  let roomAnchor: PropAnchor | null = null;
  if (room && first) {
    let rel = arrivalFacingDeg - facingDeg;
    if (!finite(facingDeg, arrivalFacingDeg) || !Number.isFinite(rel)) rel = 0;
    const r = (rel % 360) * DEG;
    roomAnchor = {
      id: first.l.id,
      kind: 'carousel',
      p: { x: CAROUSEL_AHEAD_M * Math.sin(r), y: F, z: -CAROUSEL_AHEAD_M * Math.cos(r) },
      rule: 'room',
      base: true,
      below: false,
      fixedYaw: false,
      alpha: Math.max(...carousels.map((e) => anchorAlpha(e.l.alpha))),
    };
  }

  const out: PropAnchor[] = [];
  for (const { l, kind, h } of placed) {
    if (room && kind === 'carousel') {
      if (roomAnchor && l.id === roomAnchor.id) {
        out.push(roomAnchor);
        roomAnchor = null; // one room anchor per frame, at the first carousel light's place in `lights` order
      }
      continue;
    }
    const alpha = anchorAlpha(l.alpha);
    const { x, y, z } = l.p;
    if (h < SELF_M) {
      out.push({ id: l.id, kind, p: { x: 0, y: F, z: -SELF_AHEAD_M }, rule: 'self', base: true, below: false, fixedYaw: true, alpha });
    } else if (y < F) {
      out.push({ id: l.id, kind, p: { x, y: F, z }, rule: 'below', base: true, below: true, fixedYaw: false, alpha });
    } else if (kindSpec(kind).structural) {
      out.push({ id: l.id, kind, p: { x, y: F, z }, rule: 'floor', base: true, below: false, fixedYaw: false, alpha });
    } else {
      out.push({ id: l.id, kind, p: { x, y, z }, rule: 'source', base: false, below: false, fixedYaw: false, alpha });
    }
  }
  return out;
}

/** The depth a Prop's Depth_Fog uses (20.25): min(depth, PROP_FOG_MAX_M) for a depth ≥ 0; a negative depth gives 0;
 *  NaN or a non-number gives PROP_FOG_MAX_M. Non-decreasing in depth. */
export function propFogDepth(depthM: number): number {
  if (typeof depthM !== 'number' || Number.isNaN(depthM)) return PROP_FOG_MAX_M;
  return Math.min(PROP_FOG_MAX_M, Math.max(0, depthM));
}

/** A Prop's shown alpha (20.26): clamp01(max(floored ? PROP_ALPHA_FLOOR × placeAlpha : 0, a0 × fogF × coneF)).
 *  Each number is first taken into [0, 1] (a non-finite one counts as 0), so the result is in [0, 1] and never
 *  rises when fogF or coneF falls. `floored` is true for a Structural_Prop or the ON AIR lamp. */
export function propShownAlpha(a0: number, fogF: number, coneF: number, floored: boolean, placeAlpha: number): number {
  const a = anchorAlpha(a0);
  const fo = anchorAlpha(fogF);
  const co = anchorAlpha(coneF);
  const pl = anchorAlpha(placeAlpha);
  return clamp01(Math.max(floored === true ? PROP_ALPHA_FLOOR * pl : 0, a * fo * co));
}

// ---------------------------------------------------------------------------------------------------------------
// Prop placement, Step 2 and Scale (radio-visual-polish Requirement 20.5, 20.22, 20.23, 20.25 to 20.28; design
// "Prop placement and visibility", D19). Pure: no clock, no DOM, no randomness; bad input gives a safe value and
// nothing throws. paintView draws from these placements in task 25.25.
// ---------------------------------------------------------------------------------------------------------------

/** An on-screen Prop at a depth of PROP_REF_DEPTH_M or less is at least this share of the canvas height (20.27). */
export const PROP_MIN_FRAC = 0.14;
export const PROP_REF_DEPTH_M = 3;
/** The ON AIR lamp is at least this share of the canvas height at every depth (20.27). */
export const ONAIR_MIN_FRAC = 0.12;
/** No Prop box is taller than this share of the canvas height (20.27). */
export const PROP_MAX_FRAC = 0.6;
/** An Edge_Silhouette box is this share of the canvas height tall (20.23)… */
export const EDGE_FRAC = 0.2;
/** …unless that makes it wider than this share of the canvas width. */
export const EDGE_W_FRAC = 0.25;
/** The base of an Edge_Silhouette sits at this share of the canvas height. */
export const EDGE_BASE = 0.8;
/** An Edge_Silhouette box keeps this share of the canvas width from its edge. */
export const EDGE_INSET_FRAC = 0.02;
/** Each further Edge_Silhouette on one side moves inward by this share of the canvas width. */
export const EDGE_STEP_FRAC = 0.08;
/** Slots past this one share it, so every Edge_Silhouette box stays inside the canvas. */
export const EDGE_MAX_SLOT = 5;
/** A source that does not project and whose rotated |x| is below this (metres) is straight behind: no Edge_Silhouette (20.22). */
export const EDGE_BEHIND_EPS_M = 0.05;
/** A `below` placement draws its own shape at this scale at the foot of the steps (20.33). */
export const BELOW_FOOT_SCALE = 0.5;

/** A Prop's box in metres around its draw centre: half width, extent above and extent below. */
export interface PropBox { hw: number; up: number; down: number }

function box(hw: number, up: number, down: number): Readonly<PropBox> {
  return Object.freeze({ hw, up, down });
}

/** The box of each drawProp shape, measured from its drawing code (metres around the draw centre). Animated parts
 *  are measured at their widest (door edge shiver, phone wobble, carousel horses, wind drift, breath swell). */
const PROP_BOX: Readonly<Record<DrawnKind, Readonly<PropBox>>> = Object.freeze({
  drip: box(0.35, 0.8, 0.6), // line from −0.8; ripple ellipse rx 0.35, ry 0.1 at +0.5
  tv: box(0.9, 0.4, 0.4), // squat screen ±0.9 × −0.4..+0.2; legs and floor line to +0.4
  elevator: box(0.68, 1.13, 1.05), // frame ±0.68, from −1.13 to +1.05
  chime: box(0.125, 0.15, 0.15), // plate ±0.08 × ±0.15; halo r 0.125
  speaker: box(0.22, 0.16, 0.16),
  voice: box(0.09, 1, 1), // line ±1; glow rx 0.09
  door: box(0.47, 1, 1), // panel ±0.45 × ±1, free edge shiver +0.012
  lampBuzz: box(0.5, 0.6, 0.8), // cord from −0.6; light rays to ±0.5 at +0.8
  breath: box(0.9, 0.25, 0.25),
  stairs: box(0.6, 0.2, 0.67), // top step −0.2, ±0.6; haze ellipse ry 0.12 at +0.55
  footsteps: box(0.5, 0.075, 0.075),
  rain: box(1.5, 1, 1), // 3 m × 2 m patch
  carousel: box(1.05, 0.95, 0.62), // apex −0.95; platform ry 0.22 at +0.4; horses reach about ±1.03
  mirror: box(0.6, 0.9, 0.9),
  gate: box(0.8, 1.08, 1), // bars from −1.08
  wind: box(2, 0.42, 0.42), // haze rx 1.6 plus drift 0.4
  phone: box(0.19, 0.12, 0.08), // body ±0.17, wobble up to about +0.015
  onAir: box(0.42, 0.2, 0.2), // outline ±0.42 × ±0.2 (the whole box), inner bar ±0.3 × ±0.1
  tape: box(0.43, 0.18, 0.18), // reels at ±0.25, r 0.18
  heartbeat: box(0.21, 0.21, 0.21), // halo r 3 × 0.07
  dawn: box(2.2, 0.2, 0.2),
});
const FALLBACK_BOX = box(0.5, 0.5, 0.5);

/** In the stairs shape, the lowest step line is this far below the draw centre (top step −0.2, 5 × 0.13 lower). */
const STAIRS_FOOT_M = 0.45;

/** For a `below` placement of a kind that is not `stairs`: the offset in metres from the draw centre (the stairs
 *  centre) down to the centre of the kind's own shape (box `own`), drawn at BELOW_FOOT_SCALE with its top on the
 *  lowest step. paintView uses the same offset when it draws a `below` placement (task 25.25). */
function belowFootOffsetM(own: PropBox): number {
  return STAIRS_FOOT_M + BELOW_FOOT_SCALE * own.up;
}

/** The box of a kind's drawProp shape (metres around its draw centre); with `below`, the descending steps (the stairs
 *  shape, top step on the floor line) plus, for a kind that is not `stairs`, its own box at BELOW_FOOT_SCALE with its
 *  top on the lowest step. Every value positive and finite; an unknown kind gives a 1 m box. Pure; never throws. */
export function propBox(kind: Exclude<PropKind, 'fallback'>, below: boolean): PropBox {
  const own = isDrawnKind(kind) ? PROP_BOX[kind] : FALLBACK_BOX;
  if (below !== true) return own;
  const steps = PROP_BOX.stairs;
  if (kind === 'stairs') return steps;
  const footCentre = belowFootOffsetM(own);
  return box(
    Math.max(steps.hw, BELOW_FOOT_SCALE * own.hw),
    steps.up,
    Math.max(steps.down, footCentre + BELOW_FOOT_SCALE * own.down),
  );
}

/** Pixels per metre for an on-screen Prop (20.27): with hM = up + down of propBox(kind, below),
 *  minPx = height × min(PROP_MAX_FRAC, PROP_MIN_FRAC × PROP_REF_DEPTH_M / max(depth, NEAR_M)), raised to at least
 *  ONAIR_MIN_FRAC × height for kind `onAir` only,
 *  px = min(PROP_MAX_FRAC × height, max(hM × size, minPx, PROP_MIN_SCALE_PX × hM)), k = px / hM. So the box is at
 *  least PROP_MIN_FRAC × height at a depth ≤ PROP_REF_DEPTH_M, at most PROP_MAX_FRAC × height always, and
 *  non-increasing in depth when size = f / depth. A non-finite size or depth counts as the far limit (size 0, depth
 *  ∞). A canvas with no positive size gives 0. Pure; never throws. */
export function propScale(kind: Exclude<PropKind, 'fallback'>, below: boolean, size: number, depth: number, width: number, height: number): number {
  if (!finite(width, height) || !(width > 0 && height > 0)) return 0;
  const b = propBox(kind, below);
  const hM = b.up + b.down;
  const s = finite(size) ? Math.max(0, size) : 0;
  const d = finite(depth) ? Math.max(depth, NEAR_M) : Infinity;
  let minPx = height * Math.min(PROP_MAX_FRAC, (PROP_MIN_FRAC * PROP_REF_DEPTH_M) / d);
  if (kind === 'onAir') minPx = Math.max(minPx, ONAIR_MIN_FRAC * height);
  const px = Math.min(PROP_MAX_FRAC * height, Math.max(hM * s, minPx, PROP_MIN_SCALE_PX * hM));
  return px / hM;
}

/** Where and how one Prop is drawn this frame (20.22, 20.23, 20.27, 20.28). */
export interface PropPlacement {
  id: string; kind: DrawnKind;
  mode: 'screen' | 'edge';
  /** The Edge_Silhouette side; null on screen. */
  side: 'left' | 'right' | null;
  /** Draw centre in canvas pixels and pixels per metre; the box spans centreY − up·k to centreY + down·k. */
  x: number; centreY: number; k: number;
  box: PropBox;
  /** true: draw the descending steps with the top step at centreY − up·k (on screen only; an edge one is false). */
  below: boolean;
  /** propFogDepth of the projected depth (screen) or of the anchor's horizontal distance (edge). */
  fogDepthM: number;
  /** propShownAlpha: fog, the Flashlight_Cone on screen (none at the edge) and the alpha floor. */
  alpha: number;
}

function validAnchor(a: unknown): a is PropAnchor {
  if (typeof a !== 'object' || a === null) return false;
  const r = a as Partial<PropAnchor>;
  return typeof r.id === 'string' && isDrawnKind(r.kind) && validPoint(r.p);
}

/** Screen or Edge_Silhouette placement of every anchor (design Step 2). With d = fixedYaw ? 0 : yawOffsetDeg, an
 *  anchor is on screen when projectPoint(p, { ...view, yawOffsetDeg: d }) is not null and its x is in [0, width]:
 *  k = propScale(…), a `base` anchor puts the box bottom at the projected y (a `below` one the top of its steps),
 *  a `source` anchor the box centre, then the box moves vertically by the smallest amount that puts it inside the
 *  canvas (20.28); its fog depth is propFogDepth(depth) and its alpha takes the Flashlight_Cone at the projected
 *  point. Otherwise it is an Edge_Silhouette (20.22, 20.23) on the side of the rotated x = p.x·cos d + p.z·sin d
 *  ('left' when negative, else 'right'), its own shape (no steps) at k = min(EDGE_FRAC × height / (up + down),
 *  EDGE_W_FRAC × width / (2 × hw)), base at EDGE_BASE × height, in a side slot (nearest by horizontal distance, then
 *  id, at the edge; slots past EDGE_MAX_SLOT share it), with no Idle_Sway, Camera_Shake or Flashlight_Cone factor and
 *  the fog of propFogDepth(h). A non-projecting anchor with rotated |x| < EDGE_BEHIND_EPS_M (straight behind) gets
 *  no placement, except a `room` carousel, which stays at the right edge. Every alpha goes through propShownAlpha,
 *  floored for a Structural_Prop, the ON AIR lamp or the `lampBuzz` lamp. Output: on-screen far to near, then the edge ones in anchor order. A non-finite yaw offset or sway counts
 *  as 0; an invalid anchor is skipped; a view with no positive size gives []. Pure; never throws. */
export function propPlacements(anchors: readonly PropAnchor[], view: ViewParams, fogPow: number, placeAlpha: number): PropPlacement[] {
  if (!Array.isArray(anchors) || typeof view !== 'object' || view === null) return [];
  const { width, height } = view;
  if (!finite(width, height) || !(width > 0 && height > 0)) return [];
  const yaw = finite(view.yawOffsetDeg) ? view.yawOffsetDeg : 0;
  const base: ViewParams = {
    width,
    height,
    fovDeg: view.fovDeg,
    yawOffsetDeg: yaw,
    swayX: finite(view.swayX) ? view.swayX : 0,
    swayY: finite(view.swayY) ? view.swayY : 0,
  };

  const screen: { pl: PropPlacement; depth: number }[] = [];
  const edge: { pl: PropPlacement; a: PropAnchor; h: number }[] = [];
  for (const a of anchors) {
    if (!validAnchor(a)) continue;
    const spec = kindSpec(a.kind);
    // The alpha floor: a Structural_Prop, the ON AIR lamp, or the `lampBuzz` lamp (the f3_landing Prop, 20.34).
    const floored = spec.structural || spec.danger || a.kind === 'lampBuzz';
    const d = a.fixedYaw === true ? 0 : yaw;
    const v: ViewParams = { ...base, yawOffsetDeg: d };
    const pr = projectPoint(a.p, v);
    const below = a.below === true;

    if (pr !== null && pr.x >= 0 && pr.x <= width) {
      const b = propBox(a.kind, below);
      const k = propScale(a.kind, below, pr.size, pr.depth, width, height);
      let cy = below ? pr.y + b.up * k : a.base === true ? pr.y - b.down * k : pr.y;
      const top = cy - b.up * k;
      const bottom = cy + b.down * k;
      if (top < 0) cy -= top;
      else if (bottom > height) cy -= bottom - height;
      const fd = propFogDepth(pr.depth);
      const alpha = propShownAlpha(a.alpha, fog(fd, fogPow), coneFactor(pr.x, pr.y, v), floored, placeAlpha);
      screen.push({ pl: { id: a.id, kind: a.kind, mode: 'screen', side: null, x: pr.x, centreY: cy, k, box: b, below, fogDepthM: fd, alpha }, depth: pr.depth });
      continue;
    }

    const r = d * DEG;
    const xr = a.p.x * Math.cos(r) + a.p.z * Math.sin(r);
    // A source straight behind (no projection, rotated |x| below EDGE_BEHIND_EPS_M) has no side: no Edge_Silhouette,
    // so it reads as no false exit. The room carousel is a fixture of the room, so it keeps its right-edge one.
    if (pr === null && a.rule !== 'room' && !(Math.abs(xr) >= EDGE_BEHIND_EPS_M)) continue;
    const side: 'left' | 'right' = xr < 0 ? 'left' : 'right';
    const b = propBox(a.kind, false);
    const k = Math.min((EDGE_FRAC * height) / (b.up + b.down), (EDGE_W_FRAC * width) / (2 * b.hw));
    const h = Math.hypot(a.p.x, a.p.z);
    const fd = propFogDepth(h);
    const alpha = propShownAlpha(a.alpha, fog(fd, fogPow), 1, floored, placeAlpha);
    edge.push({
      pl: { id: a.id, kind: a.kind, mode: 'edge', side, x: 0, centreY: EDGE_BASE * height - b.down * k, k, box: b, below: false, fogDepthM: fd, alpha },
      a,
      h,
    });
  }

  // Side slots: nearest (by h, then id) at the edge; past EDGE_MAX_SLOT they share the last slot.
  for (const s of ['left', 'right'] as const) {
    const row = edge.filter((e) => e.pl.side === s).sort((p, q) => p.h - q.h || (p.a.id < q.a.id ? -1 : p.a.id > q.a.id ? 1 : 0));
    row.forEach((e, i) => {
      const off = width * (EDGE_INSET_FRAC + Math.min(i, EDGE_MAX_SLOT) * EDGE_STEP_FRAC) + e.pl.box.hw * e.pl.k;
      e.pl.x = s === 'left' ? off : width - off;
    });
  }

  screen.sort((p, q) => q.depth - p.depth);
  return [...screen.map((e) => e.pl), ...edge.map((e) => e.pl)];
}

// ---------------------------------------------------------------------------------------------------------------
// Film_Grain, Radio_Static, Static_Burst and Camera_Shake (radio-visual-polish Requirement 20.13 to 20.16; design
// "Haunted_Scenery", D18). Pure: time is an argument, no clock, no Math.random; a non-finite input gives the rest
// value and nothing throws. main.ts gates the burst with BURST_COOLDOWN_MS and turns all of it off under
// Reduced_Motion (task 25.15).
// ---------------------------------------------------------------------------------------------------------------

/** Film_Grain frame index for a time (20.16): floor(tMs / GRAIN_FRAME_MS). It advances at most once per
 *  GRAIN_FRAME_MS (500 ms), so it takes at most 3 distinct values in any closed 1 s window and the drawn grain
 *  changes at most 2 times a second, below the Flash limit. A non-finite time gives the still frame 0. */
export function grainFrame(tMs: number): number {
  if (!finite(tMs)) return 0;
  return Math.floor(tMs / GRAIN_FRAME_MS) || 0;
}

/** Static_Burst extra strength in [0, 1] (20.13): one smooth rise-and-fall, 0.5 − 0.5·cos(2π·e / BURST_MS), 0 at the
 *  start, peak 1 at BURST_MS / 2, back to 0 at BURST_MS. 0 before 0, after BURST_MS and for a non-finite input. */
export function staticBurst(elapsedMs: number): number {
  if (!finite(elapsedMs) || elapsedMs <= 0 || elapsedMs >= BURST_MS) return 0;
  return clamp01(0.5 - 0.5 * Math.cos((2 * Math.PI * elapsedMs) / BURST_MS));
}

/** Camera_Shake attack: the offset grows from 0 over this many ms (about two frames), then only decays (20.15). */
export const SHAKE_ATTACK_MS = 30;
/** One turn of the Camera_Shake direction, in ms: two slow swings over SHAKE_MS. */
const SHAKE_TURN_MS = 150;

/** Camera_Shake offset (20.15): a one-shot whose magnitude is amp × min(1, e / SHAKE_ATTACK_MS) × (1 − e / SHAKE_MS)²
 *  along a direction turning once per SHAKE_TURN_MS, so hypot(dx, dy) ≤ amp, |dx|, |dy| ≤ amp, the magnitude never
 *  grows after SHAKE_ATTACK_MS, and the offset is 0 at and past SHAKE_MS. A negative amplitude counts as 0; a
 *  negative or non-finite elapsed time, or a non-finite amplitude, gives the rest offset { dx: 0, dy: 0 }. */
export function cameraShake(elapsedMs: number, amplitudePx: number): { dx: number; dy: number } {
  if (!finite(elapsedMs, amplitudePx) || elapsedMs < 0 || elapsedMs >= SHAKE_MS) return { dx: 0, dy: 0 };
  const amp = Math.max(0, amplitudePx);
  const decay = 1 - elapsedMs / SHAKE_MS;
  const m = amp * Math.min(1, elapsedMs / SHAKE_ATTACK_MS) * decay * decay;
  const turn = (2 * Math.PI * elapsedMs) / SHAKE_TURN_MS;
  const bound = (v: number): number => Math.min(amp, Math.max(-amp, v)) || 0;
  return { dx: bound(m * Math.cos(turn)), dy: bound(m * Math.sin(turn)) };
}

/** Radio_Static: a flat tint in STATIC_COLS columns of square cells over the whole view (20.16). Its strength changes
 *  only with the Fear_Level and the Static_Burst, never per frame. 48 columns (about 13 CSS px cells in the 615 px
 *  view) keep the veil steps between neighbouring cells too small to read as a mosaic; 12 showed hard 50 px tiles at
 *  Fear_Level 3 (checkpoint 26). */
export const STATIC_COLS = 48;
/** Static_Burst tint alpha at the burst peak, drawn in DANGER_ACCENT over the steady static (20.6, 20.13). */
export const BURST_ALPHA = 0.18;
/** Film_Grain speckles per frame; their places come from a hash of (frame index, speckle index). */
export const GRAIN_SPECKS = 160;
/** Film_Grain speckle side as a share of min(width, height), at least 1 CSS px. */
const GRAIN_SPECK_SCALE = 0.004;
/** The Flashlight_Cone veil on the grain and static: their alpha share in the lit centre (1 at the dark edges), so the
 *  lit centre stays legible (design "Film_Grain and Radio_Static"). */
export const VEIL_CENTRE = 0.4;

/** Grain and static alpha share at a screen point: VEIL_CENTRE inside the Flashlight_Cone, rising to 1 where the cone
 *  falls to CONE_AMBIENT. In [VEIL_CENTRE, 1]. */
function veil(x: number, y: number, view: ViewParams): number {
  const lit = (coneFactor(x, y, view) - CONE_AMBIENT) / (1 - CONE_AMBIENT);
  return 1 - (1 - VEIL_CENTRE) * clamp01(lit);
}

/** A 32-bit integer hash of two integers (a murmur3-style finaliser): the deterministic Film_Grain speckle source. */
function hash2(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca77)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** Paints the Radio_Static over the whole view (20.13, 20.16): per cell, the steady amber tint at
 *  staticStrength × veil, then, during a Static_Burst, the DANGER_ACCENT tint at BURST_ALPHA × burst × veil. */
function drawRadioStatic(g: ViewContext, view: ViewParams, staticStrength: number, burst: number): void {
  const base = finite(staticStrength) ? clamp01(staticStrength) : 0;
  const extra = clamp01(BURST_ALPHA * burst);
  if (base === 0 && extra === 0) return;
  const cell = view.width / STATIC_COLS;
  if (!(cell > 0)) return;
  const rows = Math.ceil(view.height / cell);
  for (const [colour, strength] of [[MARK_COLOUR, base], [DANGER_ACCENT, extra]] as const) {
    if (strength === 0) continue;
    ink(g, colour);
    for (let r = 0; r < rows; r++) {
      const y = r * cell;
      const h = Math.min(cell, view.height - y);
      for (let c = 0; c < STATIC_COLS; c++) {
        const x = c * cell;
        pRect(g, x, y, cell, h, strength * veil(x + cell / 2, y + h / 2, view), 'fill');
      }
    }
  }
  ink(g, MARK_COLOUR);
}

/** Paints one Film_Grain frame (20.16): GRAIN_SPECKS small amber squares placed by hash2(frame, …), each at
 *  grainStrength × veil. The same frame index always draws the same speckles, so the grain changes only when
 *  grainFrame changes, at most once per GRAIN_FRAME_MS. */
function drawFilmGrain(g: ViewContext, view: ViewParams, frame: number, grainStrength: number, lw: number): void {
  const strength = finite(grainStrength) ? clamp01(grainStrength) : 0;
  if (strength === 0) return;
  const f = Math.trunc(frame);
  const speck = Math.max(lw, GRAIN_SPECK_SCALE * Math.min(view.width, view.height));
  ink(g, MARK_COLOUR);
  for (let i = 0; i < GRAIN_SPECKS; i++) {
    const x = (hash2(f, 2 * i) / 0x100000000) * view.width;
    const y = (hash2(f, 2 * i + 1) / 0x100000000) * view.height;
    pRect(g, x, y, speck, speck, strength * veil(x, y, view), 'fill');
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Props (radio-visual-polish Requirement 20.3 to 20.6, 20.16; design "Haunted_Scenery" Prop_Table, D16). paintView
// draws one Prop per light whose id the scene `props` map names with a drawn Prop_Kind, centred on that light's
// projected point and sized in metres at its depth. Canvas 2D paths and arcs only; amber palette, and DANGER_ACCENT
// for the ON AIR lamp only. No clock and no randomness: time is an argument, and the same arguments issue the same calls.
// ---------------------------------------------------------------------------------------------------------------

/** The Prop_Kinds with a drawn shape; 'fallback' draws the 19.8 Sound_Light instead. */
type DrawnKind = Exclude<PropKind, 'fallback'>;

const DRAWN_KINDS: ReadonlySet<string> = new Set<DrawnKind>([
  'drip', 'tv', 'elevator', 'chime', 'speaker', 'voice', 'door', 'lampBuzz', 'breath', 'stairs', 'footsteps', 'rain',
  'carousel', 'mirror', 'gate', 'wind', 'phone', 'onAir', 'tape', 'heartbeat', 'dawn',
]);

function isDrawnKind(k: unknown): k is DrawnKind {
  return typeof k === 'string' && DRAWN_KINDS.has(k);
}

/** Shortest Prop animation cycle (20.16; visual-design steering: a breathing cycle lasts 2 s or longer). */
export const PROP_MIN_CYCLE_MS = 2000;
/** Animation cycle of each animated Prop_Kind, in ms (20.16). Every value is at least PROP_MIN_CYCLE_MS. Within one
 *  cycle a brightness change has one smooth rise and fall (the heartbeat two), and a moving part passes a given pixel
 *  once (carousel: 4 horses in 12 s; tape: 3 spokes in 4.5 s; rain: one streak spacing per cycle), so no Prop changes
 *  luminance more than about once a second, under the Flash limit of 3. lampBuzz has no cycle of its own: it takes
 *  the Light_Flicker only. */
export const PROP_CYCLE_MS: Readonly<Record<Exclude<DrawnKind, 'lampBuzz'>, number>> = Object.freeze({
  drip: 2000, tv: 2500, elevator: 3000, chime: 2000, speaker: 2500, voice: 3000, door: 2200, breath: 4000,
  stairs: 4000, footsteps: 3000, rain: 2000, carousel: 12000, mirror: 6000, gate: 3000, wind: 9000, phone: 2400,
  onAir: 3000, tape: 4500, heartbeat: 2000, dawn: 10000,
});
const CYCLE: ReadonlyMap<string, number> = new Map(Object.entries(PROP_CYCLE_MS));

/** Prop pixels per metre: the projected size, at least PROP_MIN_SCALE_PX and at most PROP_MAX_SCALE × min(w, h), so a
 *  near Prop never fills the view and a far one stays a mark. */
export const PROP_MAX_SCALE = 0.25;
export const PROP_MIN_SCALE_PX = 4;
const PROP_LINE_WIDTH = 1.25;

/** The task 25.7 Prop scale, still used by paintView when the scene has no `placement` (D19 replaces it with the
 *  exported propScale when `placement` is present). */
function legacyPropScale(size: number, width: number, height: number): number {
  const s = finite(size) ? Math.max(0, size) : 0;
  return Math.min(PROP_MAX_SCALE * Math.min(width, height), Math.max(PROP_MIN_SCALE_PX, s));
}

/** Phase in [0, 1) of a Prop's animation at time tMs (20.16): the kind's PROP_CYCLE_MS period, offset per light id by
 *  an FNV-1a hash so two Props do not pulse in step. null (the still Reduced_Motion form) for a null or non-finite
 *  time, a kind with no cycle (lampBuzz, fallback) or an unknown kind. Pure; never throws. */
export function propPhase(kind: PropKind, id: string, tMs: number | null): number | null {
  if (typeof tMs !== 'number' || !Number.isFinite(tMs)) return null;
  const period = CYCLE.get(kind);
  if (period === undefined) return null;
  const t = (((tMs + (hashId(typeof id === 'string' ? id : '') % period)) % period) + period) % period;
  return t / period;
}

/** Smooth 0 → 1 → 0 over one phase cycle (0 at phase 0); the still form (null) sits at 0.5. */
function wave(phase: number | null): number {
  return phase === null ? 0.5 : 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
}

type Pt = readonly [number, number];

function pPoly(g: ViewContext, pts: readonly Pt[], alpha: number, mode: 'stroke' | 'fill', close = true): void {
  const a = clamp01(alpha);
  if (a === 0 || pts.length < 2 || !pts.every(([x, y]) => finite(x, y))) return;
  g.globalAlpha = a;
  g.beginPath();
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]![0], pts[i]![1]);
  if (close) g.closePath();
  if (mode === 'fill') g.fill();
  else g.stroke();
}

function pSeg(g: ViewContext, x0: number, y0: number, x1: number, y1: number, alpha: number): void {
  pPoly(g, [[x0, y0], [x1, y1]], alpha, 'stroke', false);
}

function pRect(g: ViewContext, x: number, y: number, w: number, h: number, alpha: number, mode: 'stroke' | 'fill'): void {
  pPoly(g, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], alpha, mode);
}

/** An axis-aligned ellipse as a 24-sided polygon (the context has no ellipse method). */
function pEllipse(g: ViewContext, cx: number, cy: number, rx: number, ry: number, alpha: number, mode: 'stroke' | 'fill'): void {
  if (!(rx > 0 && ry > 0)) return;
  const pts: Pt[] = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * FULL;
    pts.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  pPoly(g, pts, alpha, mode);
}

function pArc(g: ViewContext, x: number, y: number, r: number, a0: number, a1: number, alpha: number, mode: 'stroke' | 'fill'): void {
  const a = clamp01(alpha);
  if (a === 0 || !(r > 0) || !finite(x, y, r)) return;
  g.globalAlpha = a;
  g.beginPath();
  g.arc(x, y, r, a0, a1);
  if (mode === 'fill') g.fill();
  else g.stroke();
}

function pDisc(g: ViewContext, x: number, y: number, r: number, alpha: number): void {
  pArc(g, x, y, r, 0, FULL, alpha, 'fill');
}

function ink(g: ViewContext, colour: string): void {
  g.strokeStyle = colour;
  g.fillStyle = colour;
}

/** A smooth bell of half-width w around c on the phase circle, in [0, 1]; 0 away from it. */
function bell(phase: number, c: number, w: number): number {
  const d = Math.abs(phase - c);
  return d < w ? 0.5 + 0.5 * Math.cos((Math.PI * d) / w) : 0;
}

/** A carousel horse silhouette facing right, centred on (x, y), s pixels long. */
function horse(g: ViewContext, x: number, y: number, s: number, alpha: number): void {
  const shape: Pt[] = [
    [-0.5, -0.05], [0.3, -0.05], [0.5, -0.4], [0.7, -0.35], [0.5, 0.05], [0.4, 0.2], [0.35, 0.45], [0.28, 0.45],
    [0.25, 0.2], [-0.3, 0.2], [-0.35, 0.45], [-0.42, 0.45], [-0.45, 0.2], [-0.6, 0.1],
  ];
  pPoly(g, shape.map(([u, v]) => [x + u * s, y + v * s] as const), alpha, 'fill');
}

/** Draws one Prop of the design Prop_Table (20.3) centred on (x, y), k pixels per metre, at alpha a (already through
 *  Depth_Fog and the Flashlight_Cone), lines lw × PROP_LINE_WIDTH wide, animated at tMs (null → still form). */
function drawProp(g: ViewContext, kind: DrawnKind, id: string, x: number, y: number, k: number, a: number, lw: number, tMs: number | null): void {
  if (!(a > 0) || !finite(x, y, k) || !(k > 0)) return;
  const p = propPhase(kind, id, tMs);
  const w = wave(p);
  g.lineWidth = PROP_LINE_WIDTH * lw;
  ink(g, MARK_COLOUR);
  switch (kind) {
    case 'drip': {
      // A thin line, a drop that falls (first 60 % of the cycle) and a ripple ring that grows and fades on the floor.
      const lip = y - 0.5 * k;
      const floor = y + 0.5 * k;
      pSeg(g, x, y - 0.8 * k, x, lip, a * 0.6);
      const fall = p === null ? 0.5 : Math.min(1, p / 0.6);
      const rip = p === null ? 0.5 : Math.max(0, (p - 0.6) / 0.4);
      if (p === null || fall < 1) {
        ink(g, HIGHLIGHT_COLOUR);
        pDisc(g, x, lip + (floor - lip) * fall * fall, Math.max(1, 0.03 * k), a);
        ink(g, MARK_COLOUR);
      }
      if (rip > 0) pEllipse(g, x, floor, 0.35 * k * rip, 0.1 * k * rip, a * (1 - rip), 'stroke');
      return;
    }
    case 'tv': {
      // A squat TV screen (1.8 m wide, 0.6 m tall, task 25.33): rounded outline, a cold glow ellipse that breathes, and
      // two short legs on a floor line. No door-height frame, no handle.
      const b = 1 - 0.35 * w;
      const r = 0.12;
      const l = -0.9, rt = 0.9, top = -0.4, bot = 0.2;
      const corners: Pt[] = [
        [l + r, top], [rt - r, top], [rt, top + r], [rt, bot - r], [rt - r, bot], [l + r, bot], [l, bot - r], [l, top + r],
      ];
      pPoly(g, corners.map(([u, v]) => [x + u * k, y + v * k] as const), a * 0.7, 'stroke');
      pEllipse(g, x, y - 0.1 * k, 0.7 * k, 0.2 * k, a * 0.3 * b, 'fill');
      pSeg(g, x - 0.6 * k, y + 0.2 * k, x - 0.6 * k, y + 0.4 * k, a * 0.6);
      pSeg(g, x + 0.6 * k, y + 0.2 * k, x + 0.6 * k, y + 0.4 * k, a * 0.6);
      ink(g, HIGHLIGHT_COLOUR);
      pSeg(g, x - 0.75 * k, y + 0.4 * k, x + 0.75 * k, y + 0.4 * k, a * b);
      return;
    }
    case 'elevator': {
      // Two half-open sliding doors with a thin bright gap that breathes.
      const hw = 0.6 * k;
      const hh = 1.05 * k;
      const gap = 0.04 * k;
      const b = 1 - 0.4 * w;
      pRect(g, x - hw - 0.08 * k, y - hh - 0.08 * k, 2 * hw + 0.16 * k, 2 * hh + 0.08 * k, a * 0.5, 'stroke');
      pRect(g, x - hw, y - hh, hw - gap, 2 * hh, a * 0.75, 'stroke');
      pRect(g, x + gap, y - hh, hw - gap, 2 * hh, a * 0.75, 'stroke');
      pRect(g, x - 2 * gap, y - hh, 4 * gap, 2 * hh, a * 0.25 * b, 'fill');
      ink(g, HIGHLIGHT_COLOUR);
      pSeg(g, x, y - hh, x, y + hh, a * b);
      return;
    }
    case 'chime': {
      // A small call-button plate with a round indicator light that pulses slowly.
      const r = Math.max(1.5, 0.05 * k);
      const b = 1 - 0.5 * w;
      pRect(g, x - 0.08 * k, y - 0.15 * k, 0.16 * k, 0.3 * k, a * 0.5, 'stroke');
      pDisc(g, x, y, r * 2.5, a * 0.2 * b);
      ink(g, HIGHLIGHT_COLOUR);
      pDisc(g, x, y, r, a * b);
      return;
    }
    case 'speaker': {
      // A lit speaker grille of short horizontal lines; the brightness breathes.
      const hw = 0.22 * k;
      const hh = 0.16 * k;
      const b = 1 - 0.3 * w;
      pRect(g, x - hw, y - hh, 2 * hw, 2 * hh, a * 0.7 * b, 'stroke');
      for (let i = 1; i <= 5; i++) {
        const yy = y - hh + (i * 2 * hh) / 6;
        pSeg(g, x - hw * 0.8, yy, x + hw * 0.8, yy, a * b);
      }
      return;
    }
    case 'voice': {
      // A soft vertical mouth-shaped glow at a door gap; it breathes.
      const b = 1 - 0.4 * w;
      pSeg(g, x, y - k, x, y + k, a * 0.35);
      pEllipse(g, x, y, 0.09 * k, 0.26 * k, a * 0.3 * b, 'fill');
      ink(g, HIGHLIGHT_COLOUR);
      pEllipse(g, x, y, 0.035 * k, 0.15 * k, a * 0.6 * b, 'fill');
      return;
    }
    case 'door': {
      // A closed door panel whose free edge shivers faintly (±1.2 cm, one smooth cycle per 2.2 s).
      const hw = 0.45 * k;
      const hh = k;
      const dx = p === null ? 0 : 0.012 * k * Math.sin(2 * Math.PI * p);
      pPoly(g, [[x - hw, y - hh], [x + hw + dx, y - hh], [x + hw + dx, y + hh], [x - hw, y + hh]], a * 0.8, 'stroke');
      pRect(g, x - hw * 0.7, y - hh * 0.85, hw * 1.4, hh * 0.7, a * 0.4, 'stroke');
      pRect(g, x - hw * 0.7, y + hh * 0.1, hw * 1.4, hh * 0.7, a * 0.4, 'stroke');
      pDisc(g, x + hw * 0.75, y + 0.05 * k, Math.max(1, 0.03 * k), a * 0.7);
      return;
    }
    case 'lampBuzz': {
      // A small ceiling lamp; its only motion is the Light_Flicker already in `a`.
      pSeg(g, x, y - 0.6 * k, x, y - 0.15 * k, a * 0.5);
      pPoly(g, [[x - 0.08 * k, y - 0.15 * k], [x + 0.08 * k, y - 0.15 * k], [x + 0.2 * k, y], [x - 0.2 * k, y]], a * 0.8, 'stroke');
      pSeg(g, x - 0.2 * k, y, x - 0.5 * k, y + 0.8 * k, a * 0.15);
      pSeg(g, x + 0.2 * k, y, x + 0.5 * k, y + 0.8 * k, a * 0.15);
      ink(g, HIGHLIGHT_COLOUR);
      pDisc(g, x, y + 0.02 * k, Math.max(1.5, 0.05 * k), a);
      return;
    }
    case 'breath': {
      // A low, wide dim haze with no solid body; it swells and shrinks slowly.
      const s = 0.85 + 0.15 * w;
      for (const f of [1, 0.7, 0.45]) pEllipse(g, x, y, 0.9 * k * s * f, 0.25 * k * s * f, a * (0.06 + 0.05 * w), 'fill');
      return;
    }
    case 'stairs': {
      // A descending stairwell: receding step lines going down into black, with a faint breath haze below.
      const n = 6;
      const top = y - 0.2 * k;
      for (let i = 0; i < n; i++) {
        const hw = 0.6 * k * (1 - i * 0.12);
        const yy = top + i * 0.13 * k;
        pSeg(g, x - hw, yy, x + hw, yy, a * 0.8 * (1 - i / n));
      }
      const lowHw = 0.6 * k * (1 - (n - 1) * 0.12);
      const lowY = top + (n - 1) * 0.13 * k;
      pSeg(g, x - 0.6 * k, top, x - lowHw, lowY, a * 0.4);
      pSeg(g, x + 0.6 * k, top, x + lowHw, lowY, a * 0.4);
      pEllipse(g, x, y + 0.55 * k, 0.4 * k, 0.12 * k, a * (0.06 + 0.06 * w), 'fill');
      return;
    }
    case 'footsteps': {
      // A short line of faint footfall marks that fade in and out in sequence (each mark one cycle per 3 s).
      const n = 4;
      for (let i = 0; i < n; i++) {
        const m = p === null ? 0.5 : wave((((p - i / n) % 1) + 1) % 1);
        pEllipse(g, x + (-0.45 + 0.3 * i) * k, y + (i % 2 === 0 ? -0.05 : 0.05) * k, 0.05 * k, 0.025 * k, a * 0.7 * m, 'fill');
      }
      return;
    }
    case 'rain': {
      // Thin diagonal streaks in a 3 m × 2 m patch that fall one streak spacing per cycle (each pixel sees one streak
      // pass every 2 s); a streak that would cross the patch bottom waits for its wrap.
      const pw = 3 * k;
      const ph = 2 * k;
      const spacing = 0.5 * k;
      const len = 0.25 * k;
      const off = (p ?? 0) * spacing;
      const cols = 10;
      for (let j = 0; j < cols; j++) {
        const cx = x - pw / 2 + ((j + 0.5) * pw) / cols;
        const stagger = (j % 2) * (spacing / 2);
        for (let m = 0; m < 4; m++) {
          const y0 = y - ph / 2 + ((m * spacing + off + stagger) % ph);
          if (y0 + len > y + ph / 2) continue;
          pSeg(g, cx, y0, cx - 0.06 * k, y0 + len, a * 0.35);
        }
      }
      return;
    }
    case 'carousel': {
      // A ring platform, a striped canopy and four horse silhouettes that turn slowly around it (one orbit in 12 s).
      const rx = k;
      const ry = 0.22 * k;
      const plat = y + 0.4 * k;
      const apex = y - 0.95 * k;
      const eave = y - 0.5 * k;
      pEllipse(g, x, plat, rx, ry, a * 0.7, 'stroke');
      pPoly(g, [[x - rx, eave], [x, apex], [x + rx, eave]], a * 0.7, 'stroke');
      for (let i = 1; i <= 5; i++) pSeg(g, x, apex, x - rx + (i * 2 * rx) / 6, eave, a * 0.35);
      pSeg(g, x, apex, x, plat, a * 0.5);
      const base = p ?? 0;
      for (let i = 0; i < 4; i++) {
        const th = 2 * Math.PI * (base + i / 4);
        const front = 0.5 + 0.5 * Math.cos(th);
        const hx = x + rx * 0.85 * Math.sin(th);
        const hy = plat + ry * 0.85 * Math.cos(th) - 0.3 * k;
        pSeg(g, hx, eave, hx, hy, a * 0.3 * (0.4 + 0.6 * front));
        horse(g, hx, hy, 0.28 * k * (0.8 + 0.2 * front), a * (0.35 + 0.5 * front));
      }
      return;
    }
    case 'mirror': {
      // Two tall mirror panels with a faint second light that drifts slowly inside the right one.
      const pw = 0.55 * k;
      const hh = 0.9 * k;
      const gap = 0.1 * k;
      for (const x0 of [x - gap / 2 - pw, x + gap / 2]) {
        pRect(g, x0, y - hh, pw, 2 * hh, a * 0.65, 'stroke');
        pSeg(g, x0 + 0.2 * pw, y - 0.5 * hh, x0 + 0.6 * pw, y - 0.9 * hh, a * 0.2);
      }
      const lx = x + gap / 2 + pw / 2 + 0.15 * k * Math.sin(2 * Math.PI * (p ?? 0));
      pDisc(g, lx, y - 0.1 * k, 0.12 * k, a * 0.15);
      ink(g, HIGHLIGHT_COLOUR);
      pDisc(g, lx, y - 0.1 * k, Math.max(1, 0.035 * k), a * 0.4);
      return;
    }
    case 'gate': {
      // A gate of vertical bars with a hanging chain loop and padlock that sway slightly.
      const hw = 0.8 * k;
      const hh = k;
      pSeg(g, x - hw, y - hh, x + hw, y - hh, a * 0.7);
      pSeg(g, x - hw, y + hh, x + hw, y + hh, a * 0.7);
      for (let i = 0; i <= 6; i++) {
        const bx = x - hw + (i * 2 * hw) / 6;
        pSeg(g, bx, y - hh - 0.08 * k, bx, y + hh, a * 0.75);
      }
      const sway = p === null ? 0 : 0.04 * k * Math.sin(2 * Math.PI * p);
      pArc(g, x + sway, y - 0.1 * k, 0.22 * k, 0.15 * Math.PI, 0.85 * Math.PI, a * 0.8, 'stroke');
      pArc(g, x + sway, y - 0.1 * k, 0.24 * k, 0.15 * Math.PI, 0.85 * Math.PI, a * 0.4, 'stroke');
      pRect(g, x + sway - 0.05 * k, y + 0.12 * k, 0.1 * k, 0.1 * k, a * 0.7, 'stroke');
      return;
    }
    case 'wind': {
      // A slow drifting haze across the view (one smooth back-and-forth in 9 s).
      const drift = p === null ? 0 : 0.4 * k * Math.sin(2 * Math.PI * p);
      for (let i = 0; i < 3; i++) {
        pEllipse(g, x + drift * (1 - i * 0.3), y - 0.3 * k + i * 0.3 * k, 1.6 * k * (1 - i * 0.15), 0.12 * k, a * 0.07, 'fill');
      }
      return;
    }
    case 'phone': {
      // A desk phone that gives one decaying wobble (±2 cm) in the first half of each 2.4 s cycle, then rests.
      const u = p === null ? 1 : p / 0.5;
      const cx = x + (u < 1 ? 0.02 * k * Math.sin(2 * Math.PI * u) * (1 - u) : 0);
      pPoly(g, [[cx - 0.16 * k, y + 0.08 * k], [cx + 0.16 * k, y + 0.08 * k], [cx + 0.12 * k, y - 0.04 * k], [cx - 0.12 * k, y - 0.04 * k]], a * 0.8, 'stroke');
      pPoly(g, [[cx - 0.17 * k, y - 0.06 * k], [cx - 0.14 * k, y - 0.12 * k], [cx + 0.14 * k, y - 0.12 * k], [cx + 0.17 * k, y - 0.06 * k]], a * 0.9, 'stroke', false);
      pArc(g, cx, y + 0.02 * k, 0.04 * k, 0, FULL, a * 0.6, 'stroke');
      return;
    }
    case 'onAir': {
      // The red ON AIR lamp (20.6: the one Prop in the Danger_Accent): a boxed bar whose brightness breathes, no flash.
      const b = 1 - 0.3 * w;
      ink(g, DANGER_ACCENT);
      pRect(g, x - 0.42 * k, y - 0.2 * k, 0.84 * k, 0.4 * k, a * 0.15 * b, 'fill');
      // The outline fills the whole box (0.84k × 0.4k, task 25.32); the inner bar is 0.6k × 0.2k.
      // Task 25.34: a thicker, fully opaque outline (alpha a × b, b ≥ 0.7) so the lamp reads at 12 m.
      g.lineWidth = PROP_LINE_WIDTH * lw * 2;
      pRect(g, x - 0.42 * k, y - 0.2 * k, 0.84 * k, 0.4 * k, Math.min(1, a * (0.4 + b)), 'stroke');
      g.lineWidth = PROP_LINE_WIDTH * lw;
      pRect(g, x - 0.3 * k, y - 0.1 * k, 0.6 * k, 0.2 * k, a * 0.7 * b, 'fill');
      return;
    }
    case 'tape': {
      // Two tape reels whose three spokes turn slowly (one revolution in 4.5 s).
      const turn = 2 * Math.PI * (p ?? 0);
      for (const side of [-1, 1]) {
        const rx = x + side * 0.25 * k;
        pArc(g, rx, y, 0.18 * k, 0, FULL, a * 0.8, 'stroke');
        pDisc(g, rx, y, Math.max(1, 0.03 * k), a * 0.7);
        for (let j = 0; j < 3; j++) {
          const th = turn + (j * 2 * Math.PI) / 3;
          pSeg(g, rx + 0.04 * k * Math.cos(th), y + 0.04 * k * Math.sin(th), rx + 0.16 * k * Math.cos(th), y + 0.16 * k * Math.sin(th), a * 0.6);
        }
      }
      pSeg(g, x - 0.25 * k, y + 0.18 * k, x + 0.25 * k, y + 0.18 * k, a * 0.5);
      return;
    }
    case 'heartbeat': {
      // A soft round light with a slow double pulse (two smooth bells per 2 s cycle).
      const pulse = p === null ? 0.6 : Math.max(bell(p, 0.1, 0.08), 0.7 * bell(p, 0.3, 0.08));
      const amp = 0.5 + 0.5 * pulse;
      const r = Math.max(1.5, 0.07 * k);
      pDisc(g, x, y, r * 3, a * 0.25 * amp);
      ink(g, HIGHLIGHT_COLOUR);
      pDisc(g, x, y, r, a * amp);
      return;
    }
    case 'dawn': {
      // A pale horizontal dawn band low on the back wall, breathing very slowly (10 s).
      const b = 1 - 0.15 * w;
      pRect(g, x - 2.2 * k, y - 0.2 * k, 4.4 * k, 0.4 * k, a * 0.08 * b, 'fill');
      pSeg(g, x - 2 * k, y - 0.075 * k, x + 2 * k, y - 0.075 * k, a * 0.4 * b);
      ink(g, HIGHLIGHT_COLOUR);
      pRect(g, x - 2 * k, y - 0.075 * k, 4 * k, 0.15 * k, a * 0.25 * b, 'fill');
      return;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Shadow_Figure (radio-visual-polish Requirement 20.11, 20.12, 20.6; design "Haunted_Scenery" Shadow_Figure, D18).
// A rare, decorative silhouette at the edge of the Flashlight_Cone, only at Fear_Level 3 with motion on. Decided by an
// FNV-1a hash of the state (nodeId, visitedCount, facingDeg), never Math.random, so the same state always gives the
// same answer and a turn or a step clears it. Never over a Doorway_Opening: the painter suppresses a placement whose
// side holds one (shadowBlocked). Pure; nothing throws.
// ---------------------------------------------------------------------------------------------------------------

/** Where the Shadow_Figure stands: on the left or right edge of the Flashlight_Cone; xFrac in [0, 1] places it across
 *  the inner half of the cone's soft edge, from the half-angle CONE_DEG / 2 (0) to CONE_DEG / 2 + CONE_SOFT_DEG / 2 (1). */
export interface ShadowPlacement { side: 'left' | 'right'; xFrac: number }

/** One state that shows the Shadow_Figure at level 3 (from shadowStates). */
export interface ShadowState { nodeId: string; facingDeg: number; visitedCount: number }

/** A state shows the figure when its hash mod SHADOW_MOD is 0: about 1 in 7 (≈ 14 %, fearParams(3).shadowChance). */
export const SHADOW_MOD = 7;
/** The figure stands this far in front of the side wall, in metres. */
export const SHADOW_WALL_INSET_M = 0.3;
/** Its neck height relative to the ear (Listener_Space y), in metres: a figure about 1.75 m tall. */
export const SHADOW_NECK_Y = -0.1;
/** Base alphas before placeAlpha, Depth_Fog and the Flashlight_Cone: the dark body fill and the Danger_Accent rim. */
export const SHADOW_FILL_ALPHA = 0.85;
export const SHADOW_RIM_ALPHA = 0.6;
/** Largest figure scale in pixels per metre, as a share of min(width, height), so a near figure never fills the view. */
export const SHADOW_MAX_SCALE = 0.3;
const SHADOW_RIM_WIDTH = 1;
const QUARTER_FACINGS = [0, 90, 180, 270] as const;

/** The Shadow_Figure placement or null (20.11). null unless `level === 3` and `motionOn === true`, and for a
 *  non-string nodeId or a non-finite visitedCount or facingDeg. Otherwise h = FNV-1a of "nodeId|visitedCount|facing"
 *  (facing reduced mod 360, so 360 and 0 are the same facing) shows the figure when h mod SHADOW_MOD is 0, on the side
 *  bit 16 of h picks, at xFrac = bits 8 to 15 of h / 255. It depends on nothing else, so it stays put within a node and
 *  facing and is gone (or moves) on the next facingDeg or nodeId change. Deterministic: no Math.random, no clock. */
export function shadowFigure(nodeId: string, visitedCount: number, facingDeg: number, level: number, motionOn: boolean): ShadowPlacement | null {
  if (level !== 3 || motionOn !== true) return null;
  if (typeof nodeId !== 'string' || !finite(visitedCount, facingDeg)) return null;
  const facing = (((facingDeg % 360) + 360) % 360) + 0; // + 0 turns −0 into 0
  const h = hashId(`${nodeId}|${visitedCount + 0}|${facing}`);
  if (h % SHADOW_MOD !== 0) return null;
  return { side: (h >>> 16) & 1 ? 'right' : 'left', xFrac: ((h >>> 8) & 0xff) / 255 };
}

function isPlacement(p: unknown): p is ShadowPlacement {
  if (typeof p !== 'object' || p === null) return false;
  const { side, xFrac } = p as ShadowPlacement;
  return (side === 'left' || side === 'right') && finite(xFrac);
}

/** True when the placement's side holds a Doorway_Opening of `doors` (a left or right doorway on that side wall), so the
 *  figure is suppressed for that state (20.11, design Error Handling). An invalid placement counts as blocked. */
export function shadowBlocked(p: ShadowPlacement, doors: readonly Doorway[]): boolean {
  if (!isPlacement(p)) return true;
  if (!Array.isArray(doors)) return false;
  return doors.some((d) => typeof d === 'object' && d !== null && d.dir === p.side);
}

/** Test helper (checkpoint 26): every (nodeId, facingDeg, visitedCount) of `world`, for the four quarter facings and
 *  visitedCount 1 to the node count, that shows the Shadow_Figure at level 3 with motion on. A state is listed only
 *  when no exit of the node, all of them treated as known, opens on the figure's side, so a listed state shows the
 *  figure whatever the Known_Exit set holds. Order: world node order, then visitedCount, then facing. Pure; bad input → []. */
export function shadowStates(world: World): ShadowState[] {
  if (typeof world !== 'object' || world === null || typeof world.nodes !== 'object' || world.nodes === null) return [];
  const nodes = Object.values(world.nodes).filter(
    (n): n is Node => typeof n === 'object' && n !== null && typeof n.id === 'string' && Array.isArray(n.exits),
  );
  const out: ShadowState[] = [];
  for (const node of nodes) {
    const ids = node.exits.filter((e) => typeof e === 'object' && e !== null && typeof e.id === 'string').map((e) => e.id);
    const known: KnownExits = { worldId: typeof world.id === 'string' ? world.id : '', nodeId: node.id, ids };
    for (let visitedCount = 1; visitedCount <= nodes.length; visitedCount++) {
      for (const facingDeg of QUARTER_FACINGS) {
        const p = shadowFigure(node.id, visitedCount, facingDeg, 3, true);
        if (p && !shadowBlocked(p, doorways(node, known, facingDeg))) out.push({ nodeId: node.id, facingDeg, visitedCount });
      }
    }
  }
  return out;
}

/** Draws the Shadow_Figure (20.12, 20.6): a plain head-and-shoulders silhouette standing SHADOW_WALL_INSET_M in front
 *  of the side wall at the cone-edge angle of its placement, projected like the room (so it sits at the true facing and
 *  sways with the view). The body is filled in the dark --line colour, then a thin DANGER_ACCENT rim is stroked round
 *  the head and shoulders (not the cut-off bottom). Both alphas are base × placeAlpha × Depth_Fog × Flashlight_Cone.
 *  A figure that does not project, or has zero alpha, draws nothing. No gore, no real person, no game information. */
function drawShadowFigure(g: ViewContext, view: ViewParams, p: ShadowPlacement, place: number, fogPow: number, lw: number): void {
  const angle = (CONE_DEG / 2 + clamp01(p.xFrac) * (CONE_SOFT_DEG / 2)) * DEG;
  const xw = WALL_M - SHADOW_WALL_INSET_M;
  const sign = p.side === 'left' ? -1 : 1;
  const pr = projectPoint({ x: sign * xw, y: SHADOW_NECK_Y, z: -xw / Math.tan(angle) }, view);
  if (!pr) return;
  const a = clamp01(place * fog(pr.depth, fogPow) * coneFactor(pr.x, pr.y, view));
  if (!(a > 0)) return;
  const k = Math.min(SHADOW_MAX_SCALE * Math.min(view.width, view.height), pr.size);
  if (!(k > 0)) return;
  const at = (u: number, v: number): Pt => [pr.x + u * k, pr.y + v * k];
  // Head (an ellipse above the neck) and shoulders (a bust cut off at the chest), in metres, +v down.
  const head = { cx: pr.x, cy: pr.y - 0.13 * k, rx: 0.085 * k, ry: 0.11 * k };
  const outline: Pt[] = [
    at(-0.26, 0.62), at(-0.25, 0.14), at(-0.22, 0.07), at(-0.09, 0.03), at(-0.05, -0.02),
    at(0.05, -0.02), at(0.09, 0.03), at(0.22, 0.07), at(0.25, 0.14), at(0.26, 0.62),
  ];
  ink(g, RING_COLOUR);
  pPoly(g, outline, a * SHADOW_FILL_ALPHA, 'fill');
  pEllipse(g, head.cx, head.cy, head.rx, head.ry, a * SHADOW_FILL_ALPHA, 'fill');
  ink(g, DANGER_ACCENT);
  g.lineWidth = SHADOW_RIM_WIDTH * lw;
  pPoly(g, outline, a * SHADOW_RIM_ALPHA, 'stroke', false);
  pEllipse(g, head.cx, head.cy, head.rx, head.ry, a * SHADOW_RIM_ALPHA, 'stroke');
  ink(g, MARK_COLOUR);
}
