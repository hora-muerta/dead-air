// Lit_Scenery (radio-visual-polish Requirement 21): filled, lit surfaces behind the vector lines of paintView. Canvas 2D
// paths and gradients only, in blends of the Cabinet palette plus two scenery accents. No clock, no randomness, no DOM:
// time is an argument and every value comes from a hash, so the same input paints the same pixels.
import type { Vec3 } from '../engine/types.ts';
import {
  BACK_WALL_M, CEIL_M, coneFactor, DANGER_ACCENT, doorwayQuad, EYE_HEIGHT_M, fog, HIGHLIGHT_COLOUR, MARK_COLOUR,
  projectPoint, RING_COLOUR, WALL_M, type Doorway, type ViewParams,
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
}

const FLOOR_Y = -EYE_HEIGHT_M;
const CEIL_Y = FLOOR_Y + CEIL_M;
const NEAR_WALL_M = 0.1;
const CELL_M = 0.2;
const CELL_COARSE_M = 0.4;
const SPLIT_PX = 26;
const MAX_SPLIT = 2;
const OFF_PAD_PX = 48;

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
  g.globalAlpha = 1;
}
