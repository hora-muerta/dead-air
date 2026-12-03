// Sound radar Visualizer for the Radio_UI (haunted-radio-ui R5.1 to R5.3, R5.7, R5.8, R5.10, R7.4).
// Pure core (blipMarks, fadeMarks) plus a thin painter (paintRadar) typed against a minimal 2D-context interface,
// so the module imports in Node. No DOM lookups, no clock, no randomness. The frame loop lives in main.ts.
// The First_Person_View pure functions (radio-visual-polish Requirement 19, D11, D12) follow the radar painter.
import type { RadarBlip } from '../engine/radar.ts';
import type { Node, Vec3 } from '../engine/types.ts';
import { exitDirection, type ExitDir, type KnownExits } from './exits.ts';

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

/** Strokes one floor segment from (x0, z0) to (x1, z1) at an alpha that falls with its mean depth. */
function gridSegment(g: ViewContext, view: ViewParams, x0: number, z0: number, x1: number, z1: number): void {
  const a = projectPoint({ x: x0, y: -EYE_HEIGHT_M, z: z0 }, view);
  const b = projectPoint({ x: x1, y: -EYE_HEIGHT_M, z: z1 }, view);
  if (!a || !b) return;
  const alpha = clamp01(GRID_ALPHA * (1 - (a.depth + b.depth) / 2 / GRID_FAR_M));
  if (alpha === 0) return;
  g.globalAlpha = alpha;
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(b.x, b.y);
  g.stroke();
}

/** Strokes one doorway set (a faint wide glow line, then the frame) at `alpha`; a frame with a corner that does not
 *  project is skipped for this frame. Returns true when the set has a behind exit (for the Behind_Arrow). */
function drawDoorSet(g: ViewContext, doors: readonly Doorway[], view: ViewParams, alpha: number, lw: number): boolean {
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
    for (const [w, a] of [[DOOR_GLOW_WIDTH, clamp01(alpha * DOOR_GLOW_SHARE)], [DOOR_WIDTH, alpha]] as const) {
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

/** Draws the First_Person_View: Floor_Grid, Horizon_Line, Doorway_Frames and one Behind_Arrow, Trail dots, then
 *  Sound_Lights (glow, then core); resets globalAlpha to 1. The canvas size passed here wins over scene.view's
 *  width and height. A canvas with no positive finite size is only cleared. A locked exit draws like any other. */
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

  // Floor_Grid (19.3, D14): the same in every direction, so a Pan shows no jump. Cross lines (constant z) move toward
  // the player by gridShiftM during a Walk_Motion; segments that do not project are skipped, and alpha falls with depth.
  g.strokeStyle = MARK_COLOUR;
  g.lineWidth = GRID_WIDTH * lw;
  for (let k = -GRID_HALF_M; k <= GRID_HALF_M; k += GRID_M) {
    const z = k + shift;
    for (let x = -GRID_HALF_M; x < GRID_HALF_M; x += GRID_M) gridSegment(g, view, x, z, x + GRID_M, z);
  }
  for (let x = -GRID_HALF_M; x <= GRID_HALF_M; x += GRID_M) {
    for (let z = -GRID_HALF_M; z < GRID_HALF_M; z += GRID_M) gridSegment(g, view, x, z, x, z + GRID_M);
  }

  // Horizon_Line (19.4): the full width, at the horizon level plus the vertical sway.
  const hy = height * HORIZON + view.swayY;
  g.globalAlpha = HORIZON_ALPHA;
  g.lineWidth = HORIZON_WIDTH * lw;
  g.beginPath();
  g.moveTo(0, hy);
  g.lineTo(width, hy);
  g.stroke();

  // Doorway_Frames (19.5, D14): during a Pan the old set (rotated with the view by its own yaw offset) and the new set
  // cross-fade; at rest only the new set is drawn, at full alpha. The Behind_Arrow takes the share of the sets that
  // have a behind exit, at most 1, so it stays steady when both sets have one.
  const newFade = finite(s.doorFade) ? clamp01(s.doorFade as number) : 1;
  let behindShare = drawDoorSet(g, doors, view, clamp01(DOOR_ALPHA * place * newFade), lw) ? newFade : 0;
  const old = s.oldDoorways;
  if (typeof old === 'object' && old !== null && Array.isArray(old.doorways) && finite(old.yawOffsetDeg, old.fade)) {
    const oldFade = clamp01(old.fade);
    const oldView: ViewParams = { ...view, yawOffsetDeg: old.yawOffsetDeg };
    if (drawDoorSet(g, old.doorways, oldView, clamp01(DOOR_ALPHA * place * oldFade), lw)) behindShare += oldFade;
  }
  const behind = behindShare > 0;

  // Behind_Arrow (19.6): one faint chevron pointing down at the bottom centre, for all behind exits together.
  const arrowAlpha = clamp01(ARROW_ALPHA * place * Math.min(1, behindShare));
  if (behind && arrowAlpha > 0) {
    const h = ARROW_SCALE * side;
    const cx = width / 2 + view.swayX;
    const tip = height - h + view.swayY;
    g.globalAlpha = arrowAlpha;
    g.lineWidth = ARROW_WIDTH * lw;
    g.beginPath();
    g.moveTo(cx - h, tip - h);
    g.lineTo(cx, tip);
    g.lineTo(cx + h, tip - h);
    g.stroke();
  }

  // Trail dots (19.11): no glow, radius TRAIL_DOT × the light radius at that depth.
  g.fillStyle = MARK_COLOUR;
  for (const q of trail) {
    if (typeof q !== 'object' || q === null || !validPoint(q.p)) continue;
    const a = clamp01(trailAlpha(q) * place);
    const pr = a > 0 ? projectPoint(q.p, view) : null;
    if (!pr) continue;
    g.globalAlpha = a;
    g.beginPath();
    g.arc(pr.x, pr.y, TRAIL_DOT * lightRadius(pr.size, width, height), 0, FULL);
    g.fill();
  }

  // Sound_Lights (19.8, 19.9): glow at GLOW_SCALE × r in amber, then the core in the highlight colour.
  for (const l of lights) {
    if (typeof l !== 'object' || l === null || !validPoint(l.p)) continue;
    const fl = flickerAt === null ? 1 : flicker(l.id, flickerAt);
    const a = clamp01((typeof l.alpha === 'number' ? clamp01(l.alpha) : 0) * fl * place);
    const pr = a > 0 ? projectPoint(l.p, view) : null;
    if (!pr) continue;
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
  g.globalAlpha = 1;
}
