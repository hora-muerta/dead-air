// Lit_Scenery (radio-visual-polish Requirement 21): filled, lit surfaces behind the vector lines of paintView. Canvas 2D
// paths and gradients only, in blends of the Cabinet palette plus two scenery accents. No clock, no randomness, no DOM:
// time is an argument and every value comes from a hash, so the same input paints the same pixels.
import type { Vec3 } from '../engine/types.ts';
import {
  BACK_WALL_M, CEIL_M, coneFactor, DANGER_ACCENT, doorwayQuad, EYE_HEIGHT_M, fog, HIGHLIGHT_COLOUR, HORIZON, MARK_COLOUR,
  projectPoint, RING_COLOUR, CONE_DEG, CONE_SOFT_DEG, SHADOW_MAX_SCALE, SHADOW_NECK_Y, SHADOW_WALL_INSET_M, shadowBlocked, WALL_M,
  type Doorway, type ShadowPlacement, type ViewParams,
} from './visualizer.ts';

/** Scenery accents (Requirement 21.7): drawn detail only, never a surface or a light. */
export const BONE = '#cfc4ae';
export const NIGHT = '#1c2633';

export type SceneryStation = 'tower' | 'maze' | 'booth';

/** One light that tints the surfaces: a point in the true-facing Listener_Space, red when `danger`. */
export interface SceneryLamp { p: Vec3; danger: boolean; gain: number }

export interface SceneryInput {
  view: ViewParams;
  doorways: readonly Doorway[];
  fogPow: number;
  station: SceneryStation | null;
  lamps: readonly SceneryLamp[];
  coarse: boolean;
  /** Canvas pixels per CSS pixel; the 26 px split limit and the 0.8 px seam stroke are in CSS pixels. Default 1. */
  dpr?: number;
  /** The floor number painted on the Tower back wall, when the node id gives one; otherwise none. */
  floor?: number | null;
  /** True when a carousel Prop is placed: the Maze mirror panels then show a dim reflection of its bulbs. */
  carousel?: boolean;
  /** The Shadow_Figure placement paintView shows (intensity 3, motion on); its lower body is drawn here. */
  shadow?: ShadowPlacement | null;
}

const FLOOR_Y = -EYE_HEIGHT_M;
const CEIL_Y = FLOOR_Y + CEIL_M;
const NEAR_WALL_M = 0.1;
const CELL_M = 0.2;
const CELL_COARSE_M = 0.4;
const SPLIT_PX = 26;
const MAX_SPLIT = 2;
const OFF_PAD_PX = 48;
const DOOR_TOP_M = 0.5;
const OPEN_RAD = 0.45;

const clamp01 = (v: number): number => (v > 1 ? 1 : v > 0 ? v : 0);
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Deterministic hash of two integers into [0, 1). */
export function hash2(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

type Rgb = readonly [number, number, number];
function hexRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const K: Rgb = [0, 0, 0];
const C_RING = hexRgb(RING_COLOUR);
const C_MARK = hexRgb(MARK_COLOUR);
const C_HI = hexRgb(HIGHLIGHT_COLOUR);
const C_DANGER = hexRgb(DANGER_ACCENT);
const mix = (p: Rgb, q: Rgb, t: number): Rgb => {
  const c = clamp01(t);
  return [p[0] + (q[0] - p[0]) * c, p[1] + (q[1] - p[1]) * c, p[2] + (q[2] - p[2]) * c];
};

/** Light ramp (21.4): black → RING over [0, 0.3], → MARK over [0.3, 1.1], → HIGHLIGHT over [1.1, 1.7], then the red. */
export function rampColour(a: number, red: number): string {
  const c = a < 0.3 ? mix(K, C_RING, a / 0.3) : a < 1.1 ? mix(C_RING, C_MARK, (a - 0.3) / 0.8) : mix(C_MARK, C_HI, (a - 1.1) / 0.6);
  const r = clamp01(red) * 1.6;
  return `rgb(${[0, 1, 2].map((i) => Math.round(Math.min(255, (c[i] as number) + (C_DANGER[i] as number) * r))).join(',')})`;
}

/** Rectangle of a Doorway_Opening in the (u, v) plane of the wall it cuts. */
interface Hole { u0: number; u1: number; v0: number; v1: number }

function holesOf(doors: readonly Doorway[]): { back: Hole[]; left: Hole[]; right: Hole[] } {
  const out = { back: [] as Hole[], left: [] as Hole[], right: [] as Hole[] };
  for (const d of Array.isArray(doors) ? doors : []) {
    if (typeof d !== 'object' || d === null) continue;
    const q = doorwayQuad(d);
    if (!q) continue;
    const ys = q.map((c) => c.y);
    const v0 = Math.min(...ys);
    const v1 = Math.max(...ys);
    if (d.dir === 'ahead') {
      const xs = q.map((c) => c.x);
      out.back.push({ u0: Math.min(...xs), u1: Math.max(...xs), v0, v1 });
    } else {
      const zs = q.map((c) => c.z);
      (d.dir === 'left' ? out.left : out.right).push({ u0: Math.min(...zs), u1: Math.max(...zs), v0, v1 });
    }
  }
  return out;
}

interface Ctx {
  g: CanvasRenderingContext2D;
  view: ViewParams;
  fogPow: number;
  lamps: readonly SceneryLamp[];
  stepM: number;
  split: boolean;
  dpr: number;
  w: number;
  h: number;
}

type At = (u: number, v: number) => Vec3;

function lightAt(c: Ctx, p: Vec3, n: Vec3, sx: number, sy: number, depth: number): { a: number; red: number } {
  let a = 0.02 + 0.44 * fog(depth, c.fogPow) * coneFactor(sx, sy, c.view) ** 1.6;
  let red = 0;
  for (const l of c.lamps) {
    const dx = l.p.x - p.x;
    const dy = l.p.y - p.y;
    const dz = l.p.z - p.z;
    const dist = Math.hypot(dx, dy, dz) || 1e-3;
    const lam = Math.max(0, (n.x * dx + n.y * dy + n.z * dz) / dist);
    const v = (l.gain * (0.25 + 0.75 * lam)) / (1 + (dist / 1.6) ** 2);
    if (l.danger) red += v; else a += v;
  }
  return { a, red };
}

function stain(u: number, v: number, seed: number, grime: boolean): number {
  const s = Math.sin(1.7 * u + seed) * Math.sin(2.3 * v + 0.7 * seed) + 0.5 * Math.sin(4.1 * u - 3.3 * v + 1.3 * seed);
  const gr = grime ? 0.06 * hash2(Math.floor(5 * u) + seed * 997, Math.floor(5 * v)) : 0;
  return 0.84 + 0.22 * Math.tanh(s) - gr;
}

function fillCell(c: Ctx, pts: readonly { x: number; y: number }[], colour: string): void {
  const g = c.g;
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  g.closePath();
  g.fillStyle = colour;
  g.strokeStyle = colour;
  g.fill();
  g.stroke();
}

function cell(c: Ctx, at: At, n: Vec3, ua: number, ub: number, va: number, vb: number, base: number, seed: number, grime: boolean, lvl: number): void {
  const pts = [at(ua, va), at(ub, va), at(ub, vb), at(ua, vb)].map((p) => projectPoint(p, c.view));
  if (pts.some((p) => p === null)) return;
  const q = pts as { x: number; y: number; depth: number }[];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of q) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  if (x1 < -OFF_PAD_PX || x0 > c.w + OFF_PAD_PX || y1 < -OFF_PAD_PX || y0 > c.h + OFF_PAD_PX) return;
  const um = (ua + ub) / 2;
  const vm = (va + vb) / 2;
  if (c.split && lvl < MAX_SPLIT && Math.max(x1 - x0, y1 - y0) > SPLIT_PX * c.dpr) {
    for (const [a, b, d, e] of [[ua, um, va, vm], [um, ub, va, vm], [ua, um, vm, vb], [um, ub, vm, vb]] as const) {
      cell(c, at, n, a, b, d, e, base, seed, grime, lvl + 1);
    }
    return;
  }
  const cp = at(um, vm);
  const pr = projectPoint(cp, c.view);
  if (!pr) return;
  const l = lightAt(c, cp, n, pr.x, pr.y, pr.depth);
  const k = base * stain(um, vm, seed, grime);
  fillCell(c, q, rampColour(l.a * k, l.red * k));
}

function surface(c: Ctx, at: At, n: Vec3, u0: number, u1: number, v0: number, v1: number, holes: readonly Hole[], base: number, seed: number, grime: boolean): void {
  const s = c.stepM;
  for (let u = u0; u < u1 - 1e-9; u += s) {
    for (let v = v0; v < v1 - 1e-9; v += s) {
      const ua = u;
      const ub = Math.min(u1, u + s);
      const va = v;
      const vb = Math.min(v1, v + s);
      const um = (ua + ub) / 2;
      const vm = (va + vb) / 2;
      if (holes.some((h) => um > h.u0 && um < h.u1 && vm > h.v0 && vm < h.v1)) continue;
      cell(c, at, n, ua, ub, va, vb, base, seed, grime, 0);
    }
  }
}

/** Paints the lit room (Requirement 21.2 to 21.5): black, then the floor, ceiling, back wall and side walls as opaque
 *  cells lit by the Flashlight_Cone, Depth_Fog and the lamps, then each Doorway_Opening in pure black. */
export function paintScenery(g: CanvasRenderingContext2D, width: number, height: number, input: SceneryInput): void {
  if (!(num(width, 0) > 0 && num(height, 0) > 0)) return;
  const dpr = num(input.dpr, 1) > 0 ? num(input.dpr, 1) : 1;
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000000';
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.restore();
  g.globalAlpha = 1;
  g.lineWidth = 0.8 * dpr;
  g.lineJoin = 'round';
  const c: Ctx = {
    g, view: input.view, fogPow: num(input.fogPow, 1.4), lamps: input.lamps,
    stepM: input.coarse ? CELL_COARSE_M : CELL_M, split: !input.coarse, dpr, w: width, h: height,
  };
  const holes = holesOf(input.doorways);
  surface(c, (x, z) => ({ x, y: FLOOR_Y, z }), { x: 0, y: 1, z: 0 }, -WALL_M, WALL_M, -BACK_WALL_M, -NEAR_WALL_M, [], 1, 1, true);
  surface(c, (x, z) => ({ x, y: CEIL_Y, z }), { x: 0, y: -1, z: 0 }, -WALL_M, WALL_M, -BACK_WALL_M, -NEAR_WALL_M, [], 0.32, 2, false);
  surface(c, (x, y) => ({ x, y, z: -BACK_WALL_M }), { x: 0, y: 0, z: 1 }, -WALL_M, WALL_M, FLOOR_Y, CEIL_Y, holes.back, 0.9, 3, true);
  surface(c, (z, y) => ({ x: -WALL_M, y, z }), { x: 1, y: 0, z: 0 }, -BACK_WALL_M, -NEAR_WALL_M, FLOOR_Y, CEIL_Y, holes.left, 0.9, 4, true);
  surface(c, (z, y) => ({ x: WALL_M, y, z }), { x: -1, y: 0, z: 0 }, -BACK_WALL_M, -NEAR_WALL_M, FLOOR_Y, CEIL_Y, holes.right, 0.9, 5, true);
  dressing(c, input, holes);
  shadowBody(c, input);
  // Doorway_Openings: pure black (21.5).
  g.fillStyle = '#000000';
  for (const d of Array.isArray(input.doorways) ? input.doorways : []) {
    if (typeof d !== 'object' || d === null) continue;
    const q = doorwayQuad(d);
    if (!q) continue;
    const p = q.map((v) => projectPoint(v, input.view));
    if (p.some((v) => v === null)) continue;
    g.globalAlpha = 1;
    g.beginPath();
    g.moveTo(p[0]!.x, p[0]!.y);
    for (let i = 1; i < 4; i++) g.lineTo(p[i]!.x, p[i]!.y);
    g.closePath();
    g.fill();
  }
  doorFrames(c, input);
  doorDetail(c, input);
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Station_Dressing (Requirement 21.18 to 21.22): the wall motifs of each Station, drawn on the wall planes over the lit
// cells. Decor only: it carries no meaning a player needs. Anything that overlaps a Doorway_Opening is skipped.
// ---------------------------------------------------------------------------------------------------------------

const BLACK = '#000000';
const TOP_Y = CEIL_Y;
const NORMAL_L: Vec3 = { x: 1, y: 0, z: 0 };
const NORMAL_R: Vec3 = { x: -1, y: 0, z: 0 };

/** Fills a Listener_Space polygon at `alpha`; false when a corner does not project. */
function quad3(c: Ctx, pts: readonly Vec3[], fill: string, alpha: number): boolean {
  const p = pts.map((v) => projectPoint(v, c.view));
  if (p.some((v) => v === null) || !(alpha > 0)) return false;
  const g = c.g;
  g.globalAlpha = clamp01(alpha);
  g.beginPath();
  g.moveTo(p[0]!.x, p[0]!.y);
  for (let i = 1; i < p.length; i++) g.lineTo(p[i]!.x, p[i]!.y);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  return true;
}
const sideRect = (x: number, z0: number, z1: number, y0: number, y1: number): Vec3[] =>
  [{ x, y: y0, z: z0 }, { x, y: y0, z: z1 }, { x, y: y1, z: z1 }, { x, y: y1, z: z0 }];

function litAt(c: Ctx, p: Vec3, n: Vec3): { a: number; red: number } {
  const q = projectPoint(p, c.view);
  return q ? lightAt(c, p, n, q.x, q.y, q.depth) : { a: 0, red: 0 };
}

/** A thick line between two Listener_Space points. */
function line3(c: Ctx, p: Vec3, q: Vec3, w: number, stroke: string, alpha: number): void {
  const a = projectPoint(p, c.view);
  const b = projectPoint(q, c.view);
  if (!a || !b) return;
  c.g.globalAlpha = clamp01(alpha);
  line(c.g, a.x, a.y, b.x, b.y, w * c.dpr, stroke);
}

function dressing(c: Ctx, input: SceneryInput, holes: { back: Hole[]; left: Hole[]; right: Hole[] }): void {
  const g = c.g;
  const sides: { x: number; n: Vec3; holes: readonly Hole[]; sgn: number }[] = [
    { x: -WALL_M + 0.005, n: NORMAL_L, holes: holes.left, sgn: -1 },
    { x: WALL_M - 0.005, n: NORMAL_R, holes: holes.right, sgn: 1 },
  ];
  const hit = (hs: readonly Hole[], z0: number, z1: number): boolean => hs.some((h) => z1 > h.u0 - 0.1 && z0 < h.u1 + 0.1);
  const lo = Math.min;
  // Every Station: a black skirting board, the lower third of the side walls in NIGHT under an amber wainscot rail.
  for (const sd of sides) {
    for (let z = -BACK_WALL_M; z < -0.2; z += 0.5) {
      const z0 = z;
      const z1 = lo(z + 0.5, -NEAR_WALL_M);
      if (hit(sd.holes, z0, z1)) continue;
      const L = litAt(c, { x: sd.x, y: FLOOR_Y + 0.4, z: (z0 + z1) / 2 }, sd.n);
      quad3(c, sideRect(sd.x, z0, z1, FLOOR_Y + 0.14, FLOOR_Y + CEIL_M / 3), rgba(C_NIGHT, 1), 0.3 + 0.2 * clamp01(L.a));
      quad3(c, sideRect(sd.x, z0, z1, FLOOR_Y, FLOOR_Y + 0.14), BLACK, 0.8);
      quad3(c, sideRect(sd.x, z0, z1, FLOOR_Y + CEIL_M / 3, FLOOR_Y + CEIL_M / 3 + 0.04), rgba(C_MARK, 1), 0.6 * clamp01(L.a));
    }
  }
  const station = input.station;
  if (station === 'tower') {
    // Checkered floor: every other 0.4 m tile 25 % darker.
    for (let i = 0; i < 9; i++) {
      for (let j = 0; j < 13; j++) {
        if ((i + j) % 2) continue;
        const x0 = -WALL_M + i * 0.4;
        const z0 = -BACK_WALL_M + j * 0.4;
        if (z0 > -NEAR_WALL_M) continue;
        quad3(c, [{ x: x0, y: FLOOR_Y, z: z0 }, { x: x0 + 0.4, y: FLOOR_Y, z: z0 }, { x: x0 + 0.4, y: FLOOR_Y, z: lo(z0 + 0.4, -NEAR_WALL_M) }, { x: x0, y: FLOOR_Y, z: lo(z0 + 0.4, -NEAR_WALL_M) }], BLACK, 0.25);
      }
    }
    // About 14 thin black drips from the ceiling line on the side walls.
    for (let i = 0; i < 14; i++) {
      const sd = sides[i % 2]!;
      const z = -0.6 - hash2(i, 7) * 4.2;
      const len = 0.3 + hash2(i, 9) * 1.3;
      const w = 0.03 + hash2(i, 3) * 0.06;
      if (hit(sd.holes, z - w, z)) continue;
      for (let j = 0; j < 4; j++) quad3(c, sideRect(sd.x, z - w * (1 - j * 0.2), z, TOP_Y - (len * (j + 1)) / 4, TOP_Y - (len * j) / 4), BLACK, 0.5 - j * 0.1);
    }
    // A RING_COLOUR pipe along the right ceiling edge.
    quad3(c, [{ x: WALL_M - 0.02, y: TOP_Y - 0.12, z: -0.2 }, { x: WALL_M - 0.02, y: TOP_Y - 0.12, z: -BACK_WALL_M }, { x: WALL_M - 0.02, y: TOP_Y - 0.2, z: -BACK_WALL_M }, { x: WALL_M - 0.02, y: TOP_Y - 0.2, z: -0.2 }], rgba(C_RING, 1), 0.95);
    // The floor number and a down arrow, painted on the back wall.
    const fl = input.floor;
    const cx = -1.15;
    if (typeof fl === 'number' && Number.isFinite(fl) && !hit(holes.back.map((h) => ({ u0: h.u0, u1: h.u1, v0: h.v0, v1: h.v1 })), cx - 0.5, cx + 0.5)) {
      const pr = projectPoint({ x: cx, y: -0.05, z: -BACK_WALL_M + 0.01 }, c.view);
      if (pr && pr.size > 8) {
        const L = litAt(c, { x: cx, y: -0.05, z: -BACK_WALL_M }, { x: 0, y: 0, z: 1 });
        g.globalAlpha = clamp01(0.3 + 0.4 * clamp01(L.a));
        g.fillStyle = rgba(C_BONE, 1);
        g.font = `bold ${Math.round(0.55 * pr.size)}px sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(Math.round(fl)), pr.x, pr.y);
        const ay = pr.y + 0.45 * pr.size;
        const aw = 0.12 * pr.size;
        poly(g, [[pr.x - aw, ay], [pr.x + aw, ay], [pr.x, ay + 0.2 * pr.size]], rgba(C_BONE, 1));
      }
    }
    // A thin cobweb in the back-left upper corner.
    const cw = { x: -WALL_M + 0.01, y: TOP_Y - 0.01, z: -BACK_WALL_M + 0.01 };
    const web = rgba(C_BONE, 1);
    for (const f of [0.15, 0.4, 0.7, 1]) {
      line3(c, cw, { x: cw.x + 0.9 * f, y: TOP_Y - 0.9 * (1 - f) * 0.9, z: cw.z }, 0.7, web, 0.28);
      line3(c, cw, { x: cw.x, y: TOP_Y - 0.9 * (1 - f) * 0.9, z: cw.z + 0.9 * f }, 0.7, web, 0.28);
    }
    for (const r of [0.3, 0.6, 0.9]) {
      line3(c, { x: cw.x + r, y: TOP_Y - 0.01, z: cw.z }, { x: cw.x + r * 0.7, y: TOP_Y - r * 0.7, z: cw.z }, 0.7, web, 0.22);
      line3(c, { x: cw.x, y: TOP_Y - 0.01, z: cw.z + r }, { x: cw.x, y: TOP_Y - r * 0.7, z: cw.z + r * 0.7 }, 0.7, web, 0.22);
    }
  }
  if (station === 'maze') {
    // Tent stripes on the ceiling, running toward the back wall.
    const n = 8;
    for (let i = 0; i < n; i++) {
      const x0 = -WALL_M + (i * 2 * WALL_M) / n;
      const x1 = -WALL_M + ((i + 1) * 2 * WALL_M) / n;
      for (let z = -BACK_WALL_M; z < -NEAR_WALL_M - 1e-9; z += 1) {
        const z1 = lo(z + 1, -NEAR_WALL_M);
        const L = litAt(c, { x: (x0 + x1) / 2, y: TOP_Y, z: (z + z1) / 2 }, { x: 0, y: -1, z: 0 });
        const poly3 = [{ x: x0, y: TOP_Y - 0.005, z }, { x: x1, y: TOP_Y - 0.005, z }, { x: x1, y: TOP_Y - 0.005, z: z1 }, { x: x0, y: TOP_Y - 0.005, z: z1 }];
        if (i % 2) quad3(c, poly3, rgba(C_BONE, 1), 0.12 + 0.3 * clamp01(L.a));
        else quad3(c, poly3, rgba(C_RING, 1), 0.55);
      }
    }
    // Four tall mirror panels per side wall.
    for (const sd of sides) {
      for (let k = 0; k < 4; k++) {
        const z1 = -0.4 - k * 1.15;
        const z0 = z1 - 0.95;
        if (hit(sd.holes, z0, z1)) continue;
        const L = litAt(c, { x: sd.x, y: 0, z: (z0 + z1) / 2 }, sd.n);
        const yb = FLOOR_Y + 0.16;
        const yt = TOP_Y - 0.22;
        quad3(c, sideRect(sd.x, z0 - 0.04, z1 + 0.04, FLOOR_Y + 0.1, TOP_Y - 0.15), rgba(C_MARK, 1), 0.15 + 0.4 * clamp01(L.a));
        quad3(c, sideRect(sd.x, z0, z1, yb, yt), rgba(C_NIGHT, 1), 0.95);
        const s0 = z0 + 0.25;
        quad3(c, [{ x: sd.x, y: yt - 0.08, z: s0 + 0.2 }, { x: sd.x, y: yt - 0.08, z: s0 + 0.32 }, { x: sd.x, y: yb + 0.14, z: s0 + 0.12 }, { x: sd.x, y: yb + 0.14, z: s0 }], rgba(C_HI, 1), 0.05 + 0.14 * clamp01(L.a));
        if (input.carousel) {
          for (let b = 0; b < 5; b++) {
            const q = projectPoint({ x: sd.x, y: -0.2 + 0.04 * Math.sin(b * 1.7), z: z0 + 0.15 + (b * (z1 - z0 - 0.3)) / 4 }, c.view);
            if (q) {
              g.globalAlpha = clamp01(0.2 + 0.3 * clamp01(L.a));
              ellipse(g, q.x, q.y, Math.max(0.8, 0.02 * q.size), Math.max(0.8, 0.02 * q.size), rgba(C_MARK, 1));
            }
          }
        }
      }
    }
  }
  if (station === 'booth') {
    // A ceiling tile grid.
    g.lineCap = 'butt';
    for (let x = -WALL_M; x <= WALL_M + 1e-9; x += 0.6) line3(c, { x, y: TOP_Y - 0.005, z: -BACK_WALL_M }, { x, y: TOP_Y - 0.005, z: -NEAR_WALL_M }, 1, BLACK, 0.55);
    for (let z = -BACK_WALL_M; z <= -NEAR_WALL_M + 1e-9; z += 0.6) line3(c, { x: -WALL_M, y: TOP_Y - 0.005, z }, { x: WALL_M, y: TOP_Y - 0.005, z }, 1, BLACK, 0.55);
    // Five framed photographs per side wall at eye height.
    for (const sd of sides) {
      for (let k = 0; k < 5; k++) {
        const z1 = -0.7 - k * 0.85;
        const z0 = z1 - 0.5;
        if (hit(sd.holes, z0, z1)) continue;
        const zc = (z0 + z1) / 2;
        const L = litAt(c, { x: sd.x, y: 0, z: zc }, sd.n);
        quad3(c, sideRect(sd.x, z0 - 0.04, z1 + 0.04, -0.42, 0.33), rgba(C_MARK, 1), 0.12 + 0.6 * clamp01(L.a));
        quad3(c, sideRect(sd.x, z0, z1, -0.36, 0.27), BLACK, 0.95);
        const oval = (cy: number, ry: number, rz: number, y0: number): Vec3[] => {
          const o: Vec3[] = [];
          for (let t = 0; t < 16; t++) {
            const an = (t / 16) * Math.PI * 2;
            const yy = cy + ry * Math.sin(an);
            if (yy >= y0) o.push({ x: sd.x, y: yy, z: zc + rz * Math.cos(an) });
          }
          return o;
        };
        quad3(c, oval(-0.36, 0.2, 0.17, -0.36), rgba(C_RING, 1), 0.7);
        quad3(c, oval(0.06, 0.1, 0.075, -1), rgba(C_BONE, 1), 0.2 + 0.5 * clamp01(L.a));
        for (const dz of [-0.03, 0.03]) quad3(c, oval(0.07, 0.012, 0.012, -1).map((q) => ({ ...q, z: q.z + dz })), BLACK, 0.85);
      }
    }
    // A dim carpet runner toward the ahead door, and a strip of red light under that door.
    const door = holes.back[0];
    if (door) {
      const dxm = (door.u0 + door.u1) / 2;
      quad3(c, [{ x: -0.3, y: FLOOR_Y + 0.003, z: -NEAR_WALL_M }, { x: 0.3, y: FLOOR_Y + 0.003, z: -NEAR_WALL_M }, { x: dxm + 0.3, y: FLOOR_Y + 0.003, z: -BACK_WALL_M }, { x: dxm - 0.3, y: FLOOR_Y + 0.003, z: -BACK_WALL_M }], rgba(C_DANGER, 1), 0.4);
    }
  }
}

/** The Shadow_Figure's body (21.23): one solid black standing person (head, neck, shoulders, torso, coat to the floor)
 *  at the place drawShadowFigure uses, under paintView's bust, and only when paintView shows the figure. */
function shadowBody(c: Ctx, input: SceneryInput): void {
  const p = input.shadow;
  if (typeof p !== 'object' || p === null || (p.side !== 'left' && p.side !== 'right') || !Number.isFinite(p.xFrac)) return;
  if (shadowBlocked(p, input.doorways)) return;
  const angle = ((CONE_DEG / 2 + clamp01(p.xFrac) * (CONE_SOFT_DEG / 2)) * Math.PI) / 180;
  const xw = WALL_M - SHADOW_WALL_INSET_M;
  const sign = p.side === 'left' ? -1 : 1;
  const z = -xw / Math.tan(angle);
  const pr = projectPoint({ x: sign * xw, y: SHADOW_NECK_Y, z }, c.view);
  const fl = projectPoint({ x: sign * xw, y: FLOOR_Y, z }, c.view);
  if (!pr || !fl) return;
  const a = clamp01(fog(pr.depth, c.fogPow) * coneFactor(pr.x, pr.y, c.view));
  const k = Math.min(SHADOW_MAX_SCALE * Math.min(c.view.width, c.view.height), pr.size);
  if (!(a > 0) || !(k > 0)) return;
  const chest = pr.y + 0.62 * k;
  if (!(fl.y > chest)) return;
  const g = c.g;
  // A dim backlight behind the figure (21.23): a soft amber glow centred on the figure's own screen position at chest
  // height, wide enough to rim the head and shoulders, and a pool on the floor at its feet. Peak alpha 0.2 of
  // MARK_COLOUR added to the dark wall at the cone edge stays below the lit back wall. Static per state.
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 1;
  g.translate(pr.x, pr.y + 0.2 * k);
  g.scale(1, 1.6);
  const back = g.createRadialGradient(0, 0, 0, 0, 0, 0.75 * k);
  back.addColorStop(0, rgba(C_MARK, 0.2));
  back.addColorStop(0.6, rgba(C_MARK, 0.1));
  back.addColorStop(1, rgba(C_MARK, 0));
  g.fillStyle = back;
  g.fillRect(-0.75 * k, -0.75 * k, 1.5 * k, 1.5 * k);
  g.restore();
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.translate(fl.x, fl.y);
  g.scale(1, 0.22);
  const pool = g.createRadialGradient(0, 0, 0, 0, 0, 0.9 * k);
  pool.addColorStop(0, rgba(C_MARK, 0.16));
  pool.addColorStop(1, rgba(C_MARK, 0));
  g.fillStyle = pool;
  g.fillRect(-0.9 * k, -0.9 * k, 1.8 * k, 1.8 * k);
  g.restore();
  // One solid black standing person. Above the chest line the shape is in drawShadowFigure's own units (metres × k
  // from the neck point), so paintView's bust lands on its head and shoulders; below it, `s` runs from the chest line
  // (0) to the floor (1) in screen pixels. Smooth sides through the midpoints, no flat top.
  const bustY = (v: number): number => pr.y + v * k;
  const lowY = (t: number): number => chest + t * (fl.y - chest);
  const half: [number, number][] = [
    [0.045, bustY(-0.03)], // neck
    [0.06, bustY(0.02)],
    [0.18, bustY(0.06)], // shoulder slope
    [0.27, bustY(0.13)], // shoulder
    [0.26, bustY(0.35)], // upper arm
    [0.235, lowY(0)], // chest
    [0.195, lowY(0.22)], // waist
    [0.21, lowY(0.4)], // hips
    [0.2, lowY(0.75)], // coat
    [0.15, lowY(0.97)], // hem
    [0.13, fl.y], // foot
    [0.035, fl.y],
    [0.02, lowY(0.86)], // between the feet
  ];
  const pts: [number, number][] = [
    ...half.map(([u, y]): [number, number] => [pr.x + u * k, y]),
    ...[...half].reverse().map(([u, y]): [number, number] => [pr.x - u * k, y]),
  ];
  g.globalAlpha = Math.max(a, 0.85);
  g.fillStyle = BLACK;
  g.beginPath();
  const mid = (i: number): [number, number] => {
    const p0 = pts[i % pts.length]!;
    const p1 = pts[(i + 1) % pts.length]!;
    return [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  };
  const m0 = mid(0);
  g.moveTo(m0[0], m0[1]);
  for (let i = 1; i <= pts.length; i++) {
    const p1 = pts[i % pts.length]!;
    const m = mid(i);
    g.quadraticCurveTo(p1[0], p1[1], m[0], m[1]);
  }
  g.closePath();
  g.fill();
  g.beginPath();
  g.ellipse(pr.x, pr.y - 0.13 * k, 0.09 * k, 0.115 * k, 0, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;
}

const FRAME_T_M = 0.14;
const FRAME_LIFT = 1.5;

/** Solid door frame around each Doorway_Opening (21.29): filled jambs and a lintel in the wall plane, lit like the wall
 *  and lifted a little above it, so an exit reads without an outline. Drawn after the black opening, around it. */
function doorFrames(c: Ctx, input: SceneryInput): void {
  for (const d of Array.isArray(input.doorways) ? input.doorways : []) {
    if (typeof d !== 'object' || d === null) continue;
    const q = doorwayQuad(d);
    if (!q) continue;
    const top = DOOR_TOP_M;
    const t = FRAME_T_M;
    const side = d.dir === 'left' || d.dir === 'right';
    const n: Vec3 = d.dir === 'left' ? { x: 1, y: 0, z: 0 } : d.dir === 'right' ? { x: -1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
    const u0 = side ? Math.min(q[0].z, q[2].z) : Math.min(q[0].x, q[2].x);
    const u1 = side ? Math.max(q[0].z, q[2].z) : Math.max(q[0].x, q[2].x);
    const plane = side ? q[0].x : q[0].z;
    const at = (ua: number, ub: number, y0: number, y1: number): Vec3[] =>
      side ? sideRect(plane, ua, ub, y0, y1)
        : [{ x: ua, y: y0, z: plane }, { x: ub, y: y0, z: plane }, { x: ub, y: y1, z: plane }, { x: ua, y: y1, z: plane }];
    const pieces: [number, number, number, number][] = [
      [u0 - t, u0, FLOOR_Y, top + t],
      [u1, u1 + t, FLOOR_Y, top + t],
      [u0, u1, top, top + t],
    ];
    for (const [ua, ub, y0, y1] of pieces) {
      const mid: Vec3 = side ? { x: plane, y: (y0 + y1) / 2, z: (ua + ub) / 2 } : { x: (ua + ub) / 2, y: (y0 + y1) / 2, z: plane };
      const L = litAt(c, mid, n);
      quad3(c, at(ua, ub, y0, y1), rampColour(L.a * FRAME_LIFT * 0.9 + 0.05, L.red * FRAME_LIFT * 0.9), 1);
    }
  }
  c.g.globalAlpha = 1;
}

/** Side Doorway_Openings get a door leaf swung into the room; the Booth ahead door gets its light line. */
function doorDetail(c: Ctx, input: SceneryInput): void {
  const g = c.g;
  for (const d of Array.isArray(input.doorways) ? input.doorways : []) {
    if (typeof d !== 'object' || d === null) continue;
    const q = doorwayQuad(d);
    if (!q) continue;
    if (d.dir === 'left' || d.dir === 'right') {
      const sgn = d.dir === 'left' ? -1 : 1;
      const near = q[0].z;
      const far = q[2].z;
      const len = Math.abs(far - near);
      const hx = q[0].x - sgn * Math.sin(OPEN_RAD) * len;
      const hz = near - Math.cos(OPEN_RAD) * len;
      const top = FLOOR_Y + (DOOR_TOP_M - FLOOR_Y);
      const leaf: Vec3[] = [{ x: q[0].x, y: FLOOR_Y, z: near }, { x: q[0].x, y: top, z: near }, { x: hx, y: top, z: hz }, { x: hx, y: FLOOR_Y, z: hz }];
      const L = litAt(c, { x: (q[0].x + hx) / 2, y: -0.5, z: (near + hz) / 2 }, { x: -sgn, y: 0, z: 0 });
      quad3(c, leaf, rgba(C_RING, 1), 1);
      quad3(c, leaf, rgba(C_MARK, 1), clamp01(L.a * 0.18));
      const a = projectPoint(leaf[2]!, c.view);
      const b = projectPoint(leaf[3]!, c.view);
      if (a && b) {
        g.globalAlpha = 0.9;
        line(g, a.x, a.y, b.x, b.y, 1.5 * c.dpr, rgba(C_HI, 1));
      }
    } else if (d.dir === 'ahead' && input.station === 'booth') {
      const a = projectPoint(q[0], c.view);
      const b = projectPoint(q[3], c.view);
      if (a && b) {
        g.globalAlpha = 0.9;
        rect(g, a.x, a.y - 3 * c.dpr, b.x - a.x, 3 * c.dpr, rgba(C_DANGER, 1));
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.6;
        rect(g, a.x + 2, a.y - 1.5 * c.dpr, b.x - a.x - 4, 1.5 * c.dpr, rgba(C_DANGER, 1));
        g.restore();
      }
    }
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Prop solids (Requirement 21.10 to 21.12): the solid body of each Prop, drawn in place of the black box of 20.36 and
// under the Prop's own amber strokes. Everything stays inside the Prop's box (propBox), in drawProp's own coordinates
// (x, centre y, k pixels per metre), at the placement's shown alpha.
// ---------------------------------------------------------------------------------------------------------------

const C_BONE = hexRgb(BONE);
const C_NIGHT = hexRgb(NIGHT);
const rgba = (c: Rgb, a: number): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${clamp01(a).toFixed(3)})`;
type Pt = readonly [number, number];

function poly(g: CanvasRenderingContext2D, pts: readonly Pt[], fill: string | CanvasGradient): void {
  g.beginPath();
  g.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]![0], pts[i]![1]);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}
function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  g.fillStyle = fill;
  g.fillRect(x, y, w, h);
}
function ellipse(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, fill: string | CanvasGradient): void {
  g.beginPath();
  g.ellipse(cx, cy, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, stroke: string): void {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineWidth = Math.max(1, w);
  g.strokeStyle = stroke;
  g.stroke();
}
function radial(g: CanvasRenderingContext2D, x: number, y: number, r: number, c: Rgb, a: number): void {
  const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(0.5, r));
  gr.addColorStop(0, rgba(c, a));
  gr.addColorStop(1, rgba(c, 0));
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
/** A pale glow: `lighter` composite, restored by the caller's save/restore. */
function additive(g: CanvasRenderingContext2D): void { g.globalCompositeOperation = 'lighter'; }

/** A carousel horse silhouette facing right, centred on (x, y), s pixels long (the same outline drawProp uses). */
const HORSE: readonly Pt[] = [
  [-0.5, -0.05], [0.3, -0.05], [0.5, -0.4], [0.7, -0.35], [0.5, 0.05], [0.4, 0.2], [0.35, 0.45], [0.28, 0.45],
  [0.25, 0.2], [-0.3, 0.2], [-0.35, 0.45], [-0.42, 0.45], [-0.45, 0.2], [-0.6, 0.1],
];
const horsePts = (x: number, y: number, s: number): Pt[] => HORSE.map(([u, v]) => [x + u * s, y + v * s] as const);

/** Slow 0..1 triangle-free wave of period `ms`; 0.5 when the time is null (Reduced_Motion: still). */
const slow = (tMs: number | null, ms: number, phase = 0): number => (tMs === null || !Number.isFinite(tMs) ? 0.5 : 0.5 + 0.5 * Math.sin(2 * Math.PI * (tMs / ms + phase)));

export interface PropUnderPlacement {
  kind: string; x: number; centreY: number; k: number; below: boolean; alpha: number;
  box: { hw: number; up: number; down: number };
}

export function paintPropUnderlay(g: CanvasRenderingContext2D, pl: PropUnderPlacement, tMs: number | null, onAirText: string): void {
  const k = pl.k;
  const x = pl.x;
  const y = pl.centreY;
  const a = clamp01(num(pl.alpha, 0));
  if (!(a > 0) || !(k > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const { hw, up, down } = pl.box;
  g.save();
  g.lineCap = 'round';
  g.globalAlpha = a;
  // The opaque base of 20.36 stays: the Floor_Grid and the Doorway_Frame lines must not show through a Prop.
  rect(g, x - hw * k, y - up * k, 2 * hw * k, (up + down) * k, '#000000');
  const kind = pl.below ? 'stairs' : pl.kind;
  switch (kind) {
    case 'lampBuzz': {
      g.save();
      additive(g);
      const cone = g.createLinearGradient(0, y, 0, y + 0.8 * k);
      cone.addColorStop(0, rgba(C_HI, 0.5));
      cone.addColorStop(1, rgba(C_MARK, 0));
      poly(g, [[x - 0.15 * k, y], [x + 0.15 * k, y], [x + 0.5 * k, y + 0.8 * k], [x - 0.5 * k, y + 0.8 * k]], cone);
      const pool = g.createRadialGradient(x, y + 0.75 * k, 0, x, y + 0.75 * k, 0.5 * k);
      pool.addColorStop(0, rgba(C_MARK, 0.35));
      pool.addColorStop(1, rgba(C_MARK, 0));
      g.save();
      g.translate(0, y + 0.75 * k);
      g.scale(1, 0.2);
      g.translate(0, -(y + 0.75 * k));
      ellipse(g, x, y + 0.75 * k, 0.5 * k, 0.5 * k, pool);
      g.restore();
      radial(g, x, y, 0.4 * k, C_HI, 0.35);
      g.restore();
      line(g, x, y - 0.6 * k, x, y - 0.15 * k, 0.02 * k, rgba(C_RING, 1));
      poly(g, [[x - 0.08 * k, y - 0.15 * k], [x + 0.08 * k, y - 0.15 * k], [x + 0.2 * k, y], [x - 0.2 * k, y]], rgba(C_RING, 1));
      for (const f of [-0.1, 0, 0.1]) line(g, x + f * k, y - 0.14 * k, x + f * 1.9 * k, y, 0.012 * k, 'rgba(0,0,0,0.7)');
      break;
    }
    case 'stairs': {
      const top = y - 0.2 * k;
      const n = 6;
      poly(g, [[x - 0.6 * k, top], [x + 0.6 * k, top], [x + 0.6 * k * 0.4, top + 0.85 * k], [x - 0.6 * k * 0.4, top + 0.85 * k]], '#000000');
      for (let i = 0; i < n; i++) {
        const w0 = 0.6 * k * (1 - i * 0.12);
        const w1 = 0.6 * k * (1 - (i + 1) * 0.12);
        const yy = top + i * 0.13 * k;
        const t = 1 - i / n;
        poly(g, [[x - w0, yy], [x + w0, yy], [x + w1, yy + 0.06 * k], [x - w1, yy + 0.06 * k]], rgba(C_MARK, 0.5 * t * t));
        rect(g, x - w0, yy, 2 * w0, Math.max(1, 0.012 * k), rgba(C_HI, 0.55 * t * t));
      }
      const deep = g.createLinearGradient(0, top + 0.3 * k, 0, top + 0.67 * k + (y - top));
      deep.addColorStop(0, 'rgba(0,0,0,0)');
      deep.addColorStop(1, 'rgba(0,0,0,1)');
      g.fillStyle = deep;
      g.fillRect(x - 0.6 * k, top + 0.3 * k, 1.2 * k, 0.55 * k);
      for (let i = 0; i < n; i++) {
        const w0 = 0.6 * k * (1 - i * 0.12);
        const yy = top + i * 0.13 * k;
        line(g, x - w0, yy, x - w0, yy - 0.18 * k * (1 - i / n), 0.02 * k, rgba(C_RING, 1));
      }
      line(g, x - 0.6 * k, top - 0.18 * k, x - 0.6 * k * (1 - (n - 1) * 0.12), top + (n - 1) * 0.13 * k - 0.1 * k, 0.025 * k, rgba(C_RING, 1));
      break;
    }
    case 'door': {
      const w = 0.45 * k;
      rect(g, x - w, y - k, 2 * w, 2 * k, rgba(C_RING, 1));
      rect(g, x - w * 0.7, y - k * 0.85, w * 1.4, k * 0.7, 'rgba(0,0,0,0.4)');
      rect(g, x - w * 0.7, y + k * 0.1, w * 1.4, k * 0.7, 'rgba(0,0,0,0.4)');
      rect(g, x - 0.08 * k, y - 0.62 * k, 0.16 * k, 0.09 * k, rgba(C_BONE, 0.8));
      rect(g, x - 0.05 * k, y - 0.595 * k, 0.1 * k, 0.04 * k, 'rgba(0,0,0,0.55)');
      ellipse(g, x + w * 0.75, y + 0.05 * k, 0.03 * k, 0.03 * k, rgba(C_HI, 0.8));
      g.save();
      additive(g);
      rect(g, x - w * 0.9, y + 0.965 * k, 1.8 * w, 0.02 * k, rgba(C_HI, 0.55));
      g.restore();
      break;
    }
    case 'carousel': {
      const rx = k;
      const ry = 0.22 * k;
      const plat = y + 0.4 * k;
      const apex = y - 0.95 * k;
      const eave = y - 0.5 * k;
      ellipse(g, x, plat + 0.05 * k, rx * 1.05, ry * 1.1, 'rgba(0,0,0,0.9)');
      ellipse(g, x, plat, rx, ry, rgba(C_RING, 1));
      ellipse(g, x, plat - 0.02 * k, rx * 0.98, ry * 0.8, rgba(C_MARK, 0.12));
      for (let i = 0; i < 6; i++) {
        const x0 = x - rx + (i * 2 * rx) / 6;
        const x1 = x - rx + ((i + 1) * 2 * rx) / 6;
        poly(g, [[x, apex], [x1, eave], [x0, eave]], i % 2 ? rgba(C_RING, 1) : rgba(C_BONE, 0.55));
      }
      rect(g, x - rx, eave, 2 * rx, 0.1 * k, rgba(C_RING, 1));
      for (let i = 0; i < 8; i++) ellipse(g, x - rx + ((i + 0.5) * 2 * rx) / 8, eave + 0.1 * k, rx / 8, 0.05 * k, rgba(C_BONE, 0.4));
      rect(g, x - 0.1 * k, eave + 0.1 * k, 0.2 * k, plat - eave - 0.1 * k, rgba(C_RING, 1));
      rect(g, x - 0.1 * k, eave + 0.1 * k, 0.06 * k, plat - eave - 0.1 * k, rgba(C_MARK, 0.3));
      const base = tMs === null || !Number.isFinite(tMs) ? 0.13 : 0.13 + tMs / 12000;
      for (let i = 0; i < 4; i++) {
        const th = 2 * Math.PI * (base + i / 4);
        const front = 0.5 + 0.5 * Math.cos(th);
        const hx = x + rx * 0.85 * Math.sin(th);
        const hy = plat + ry * 0.85 * Math.cos(th) - 0.3 * k;
        const s = 0.28 * k * (0.8 + 0.2 * front);
        line(g, hx, eave + 0.1 * k, hx, hy + 0.2 * s, 0.02 * k, rgba(C_RING, 1));
        poly(g, horsePts(hx, hy, s), rgba(C_BONE, 0.55 + 0.4 * front));
        poly(g, [[hx - 0.3 * s, hy - 0.05 * s], [hx + 0.2 * s, hy - 0.05 * s], [hx + 0.2 * s, hy + 0.04 * s], [hx - 0.3 * s, hy + 0.04 * s]], 'rgba(0,0,0,0.65)');
        poly(g, horsePts(hx, hy - 0.04 * s, s * 0.96).slice(0, 4), rgba(C_MARK, 0.3 * front));
      }
      g.save();
      additive(g);
      for (let i = 0; i <= 8; i++) {
        const bx = x - rx + (i * 2 * rx) / 8;
        radial(g, bx, eave + 0.02 * k, 0.07 * k, C_HI, i % 3 === 1 ? 0.15 : 0.6);
      }
      g.restore();
      break;
    }
    case 'mirror': {
      const pw = 0.55 * k;
      const hh = 0.9 * k;
      const gap = 0.1 * k;
      let n = 0;
      for (const x0 of [x - gap / 2 - pw, x + gap / 2]) {
        rect(g, x0 - 0.02 * k, y - hh - 0.02 * k, pw + 0.04 * k, 2 * hh + 0.04 * k, rgba(C_MARK, 0.35));
        rect(g, x0, y - hh, pw, 2 * hh, rgba(C_NIGHT, 1));
        poly(g, [[x0 + 0.15 * pw, y - 0.9 * hh], [x0 + 0.3 * pw, y - 0.9 * hh], [x0 + 0.6 * pw, y - 0.3 * hh], [x0 + 0.45 * pw, y - 0.3 * hh]], rgba(C_HI, 0.12));
        if (n === 1) {
          const cx = x0 + pw / 2;
          ellipse(g, cx, y + 0.45 * hh, 0.34 * pw, 0.3 * hh, 'rgba(0,0,0,0.85)');
          ellipse(g, cx, y - 0.05 * hh, 0.17 * pw, 0.2 * hh, 'rgba(0,0,0,0.9)');
          g.beginPath();
          g.arc(cx, y + 0.02 * hh, 0.1 * pw, 0.15 * Math.PI, 0.85 * Math.PI);
          g.lineWidth = Math.max(1, 0.012 * k);
          g.strokeStyle = rgba(C_BONE, 0.35);
          g.stroke();
          ellipse(g, cx - 0.06 * pw, y - 0.1 * hh, Math.max(0.8, 0.01 * k), Math.max(0.8, 0.008 * k), rgba(C_BONE, 0.8));
          ellipse(g, cx + 0.06 * pw, y - 0.1 * hh, Math.max(0.8, 0.01 * k), Math.max(0.8, 0.008 * k), rgba(C_BONE, 0.8));
          g.beginPath();
          g.ellipse(cx, y - 0.05 * hh, 0.17 * pw, 0.2 * hh, 0, 1.1 * Math.PI, 1.9 * Math.PI);
          g.strokeStyle = rgba(C_HI, 0.3);
          g.stroke();
        }
        n++;
      }
      break;
    }
    case 'gate': {
      const w = 0.8 * k;
      const h = k;
      const bar = Math.max(2, 0.05 * k);
      line(g, x - w, y - h, x + w, y - h, bar, rgba(C_RING, 1));
      line(g, x - w, y + h, x + w, y + h, bar, rgba(C_RING, 1));
      line(g, x - w, y - 0.3 * k, x + w, y - 0.3 * k, bar * 0.6, rgba(C_RING, 1));
      for (let i = 0; i <= 6; i++) {
        const bx = x - w + (i * 2 * w) / 6;
        line(g, bx, y - h - 0.08 * k, bx, y + h, bar, rgba(C_RING, 1));
        line(g, bx - bar * 0.25, y - h, bx - bar * 0.25, y + h, bar * 0.25, rgba(C_MARK, 0.18));
      }
      g.beginPath();
      g.arc(x, y - 0.1 * k, 0.22 * k, 0.15 * Math.PI, 0.85 * Math.PI);
      g.lineWidth = Math.max(1.5, 0.03 * k);
      g.strokeStyle = rgba(C_RING, 1);
      g.stroke();
      rect(g, x - 0.06 * k, y + 0.11 * k, 0.12 * k, 0.12 * k, '#000000');
      rect(g, x - 0.06 * k, y + 0.11 * k, 0.12 * k, Math.max(1, 0.015 * k), rgba(C_MARK, 0.5));
      break;
    }
    case 'phone': {
      rect(g, x - 0.19 * k, y + 0.045 * k, 0.38 * k, 0.035 * k, rgba(C_RING, 1));
      poly(g, [[x - 0.16 * k, y + 0.045 * k], [x + 0.16 * k, y + 0.045 * k], [x + 0.12 * k, y - 0.04 * k], [x - 0.12 * k, y - 0.04 * k]], '#000000');
      line(g, x - 0.12 * k, y - 0.04 * k, x + 0.12 * k, y - 0.04 * k, 0.012 * k, rgba(C_MARK, 0.7));
      poly(g, [[x - 0.17 * k, y - 0.06 * k], [x - 0.14 * k, y - 0.12 * k], [x + 0.14 * k, y - 0.12 * k], [x + 0.17 * k, y - 0.06 * k], [x + 0.13 * k, y - 0.07 * k], [x - 0.13 * k, y - 0.07 * k]], '#000000');
      line(g, x - 0.14 * k, y - 0.12 * k, x + 0.14 * k, y - 0.12 * k, 0.012 * k, rgba(C_HI, 0.7));
      g.beginPath();
      g.arc(x, y + 0.01 * k, 0.04 * k, 0, Math.PI * 2);
      g.lineWidth = Math.max(1, 0.01 * k);
      g.strokeStyle = rgba(C_RING, 1);
      g.stroke();
      for (let i = 0; i < 8; i++) {
        const th = (i / 8) * 2 * Math.PI;
        ellipse(g, x + 0.028 * k * Math.cos(th), y + 0.01 * k + 0.028 * k * Math.sin(th), Math.max(0.6, 0.004 * k), Math.max(0.6, 0.004 * k), rgba(C_MARK, 0.5));
      }
      g.save();
      additive(g);
      radial(g, x, y - 0.02 * k, 0.17 * k, C_MARK, 0.18);
      g.restore();
      break;
    }
    case 'tv': {
      const r = 0.12 * k;
      const l = x - 0.9 * k;
      const t = y - 0.4 * k;
      const wd = 1.8 * k;
      const ht = 0.6 * k;
      g.beginPath();
      g.roundRect(l, t, wd, ht, r);
      g.fillStyle = rgba(C_RING, 1);
      g.fill();
      const glow = 0.35 + 0.3 * slow(tMs, 6000);
      const sg = g.createLinearGradient(0, t, 0, t + ht);
      sg.addColorStop(0, rgba(C_NIGHT, 1));
      sg.addColorStop(1, rgba(mix(C_NIGHT, C_BONE, glow), 1));
      g.beginPath();
      g.roundRect(l + 0.08 * k, t + 0.07 * k, wd - 0.16 * k, ht - 0.14 * k, r * 0.6);
      g.fillStyle = sg;
      g.fill();
      rect(g, x - 0.65 * k, y + 0.2 * k, 0.1 * k, 0.2 * k, rgba(C_RING, 1));
      rect(g, x + 0.55 * k, y + 0.2 * k, 0.1 * k, 0.2 * k, rgba(C_RING, 1));
      g.save();
      additive(g);
      radial(g, x, y - 0.1 * k, 0.8 * k, C_BONE, 0.07 * (0.5 + glow));
      g.restore();
      break;
    }
    case 'elevator': {
      const w = 0.6 * k;
      const h = 1.05 * k;
      const gap = 0.04 * k;
      rect(g, x - w - 0.08 * k, y - h - 0.08 * k, 2 * w + 0.16 * k, 2 * h + 0.08 * k, rgba(C_RING, 0.9));
      rect(g, x - w, y - h, w - gap, 2 * h, rgba(C_RING, 1));
      rect(g, x + gap, y - h, w - gap, 2 * h, rgba(C_RING, 1));
      rect(g, x - w, y - h, w - gap, 2 * h, 'rgba(0,0,0,0.35)');
      rect(g, x + gap, y - h, w - gap, 2 * h, 'rgba(0,0,0,0.35)');
      g.save();
      additive(g);
      const slit = g.createLinearGradient(x - 3 * gap, 0, x + 3 * gap, 0);
      slit.addColorStop(0, rgba(C_MARK, 0));
      slit.addColorStop(0.5, rgba(C_HI, 0.8));
      slit.addColorStop(1, rgba(C_MARK, 0));
      g.fillStyle = slit;
      g.fillRect(x - 3 * gap, y - h, 6 * gap, 2 * h);
      g.restore();
      break;
    }
    case 'onAir': {
      const b = 0.75 + 0.25 * slow(tMs, 6000);
      g.save();
      additive(g);
      radial(g, x, y, 1.6 * k * 0.42 + 0.3 * k, C_DANGER, 0.55 * b);
      g.restore();
      rect(g, x - 0.42 * k, y - 0.2 * k, 0.84 * k, 0.4 * k, '#000000');
      g.save();
      additive(g);
      g.shadowColor = rgba(C_DANGER, 1);
      g.shadowBlur = 0.18 * k;
      rect(g, x - 0.3 * k, y - 0.1 * k, 0.6 * k, 0.2 * k, rgba(C_DANGER, 0.95 * b));
      g.restore();
      g.font = `bold ${Math.max(6, Math.round(0.15 * k))}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = rgba(C_HI, 0.85 * b);
      g.fillText(String(onAirText), x, y + 0.005 * k, 0.56 * k);
      break;
    }
    default:
      rect(g, x - hw * k, y - up * k, 2 * hw * k, (up + down) * k, rgba(C_RING, 1));
  }
  g.restore();
}

// ---------------------------------------------------------------------------------------------------------------
// Atmosphere (Requirement 21.15 to 21.17): a light layer over the finished picture. Additive glow, fog bands and dust
// drift over 40 s or more; the lamp glows follow the fear dim factor (2 Hz at most). With a null time everything is
// still (t = 0).
// ---------------------------------------------------------------------------------------------------------------

export const DRIFT_MS = 40000;
export const DUST_COUNT = 70;
const FOG_BAND_DEPTHS_M = [2.5, 4.1, 5.7] as const;

export interface AtmosphereLamp { kind: string; x: number; centreY: number; k: number; alpha: number }

export interface AtmosphereInput {
  view: ViewParams;
  fogPow: number;
  lamps: readonly AtmosphereLamp[];
  dim: number;
  tMs: number | null;
}

export function paintAtmosphere(g: CanvasRenderingContext2D, width: number, height: number, input: AtmosphereInput): void {
  if (!(num(width, 0) > 0 && num(height, 0) > 0)) return;
  const t = input.tMs === null || !Number.isFinite(input.tMs) ? 0 : input.tMs;
  const dim = clamp01(num(input.dim, 1));
  const view = input.view;
  const hy = height * HORIZON + view.swayY;
  g.save();
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'lighter';
  // Warm bloom below the horizon.
  const bloom = g.createRadialGradient(width / 2 + view.swayX, hy + 0.25 * height, 0, width / 2 + view.swayX, hy + 0.25 * height, 0.65 * width);
  bloom.addColorStop(0, rgba(C_MARK, 0.06));
  bloom.addColorStop(1, rgba(C_MARK, 0));
  g.fillStyle = bloom;
  g.fillRect(0, 0, width, height);
  // Fog bands lying on the floor, drifting sideways.
  FOG_BAND_DEPTHS_M.forEach((depth, i) => {
    const pr = projectPoint({ x: 0, y: FLOOR_Y, z: -depth }, view);
    if (!pr) return;
    const dx = Math.sin(2 * Math.PI * (t / DRIFT_MS + i * 0.37)) * 0.15 * width;
    const f = fog(depth, input.fogPow);
    g.save();
    g.translate(pr.x + dx, pr.y);
    g.scale(1, 0.12);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 2.2 * pr.size);
    gr.addColorStop(0, rgba(C_MARK, 0.07 * f + 0.015));
    gr.addColorStop(1, rgba(C_MARK, 0));
    g.fillStyle = gr;
    g.fillRect(-2.2 * pr.size, -2.2 * pr.size, 4.4 * pr.size, 4.4 * pr.size);
    g.restore();
  });
  // Dust motes inside the cone: hashed positions, falling one canvas height per DRIFT_MS.
  const r = Math.max(1, Math.min(width, height) / 400);
  for (let i = 0; i < DUST_COUNT; i++) {
    const x0 = hash2(i, 11) * width;
    const y0 = hash2(i, 29) * height;
    const fall = ((t / DRIFT_MS) * (0.6 + 0.8 * hash2(i, 5)) * height) % height;
    const y = (y0 + fall) % height;
    const c = coneFactor(x0, y, view);
    if (!(c > 0.5)) continue;
    g.fillStyle = rgba(C_HI, 0.22 * c * (0.5 + 0.5 * hash2(i, 41)));
    g.beginPath();
    g.arc(x0, y, r * (0.6 + hash2(i, 53)), 0, Math.PI * 2);
    g.fill();
  }
  // Glows on the lamp bulb and on ON AIR, scaled by the fear dim factor.
  for (const l of input.lamps) {
    if (l.kind !== 'lampBuzz' && l.kind !== 'onAir') continue;
    const a = clamp01(num(l.alpha, 0)) * dim;
    if (!(a > 0) || !(l.k > 0)) continue;
    const red = l.kind === 'onAir';
    const c = red ? C_DANGER : C_HI;
    radial(g, l.x, l.centreY, (red ? 1.3 : 0.9) * l.k, c, 0.28 * a);
    g.shadowColor = rgba(c, 1);
    g.shadowBlur = 0.22 * l.k;
    g.fillStyle = rgba(c, 0.9 * a);
    g.beginPath();
    g.arc(l.x, l.centreY + (red ? 0 : 0.02 * l.k), Math.max(1.5, 0.05 * l.k), 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
  }
  // Dark vignette at the edges.
  g.globalCompositeOperation = 'source-over';
  const vg = g.createRadialGradient(width / 2, height / 2, 0.35 * Math.min(width, height), width / 2, height / 2, 0.8 * Math.hypot(width, height) / 2 * 1.2);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = vg;
  g.fillRect(0, 0, width, height);
  g.restore();
}
