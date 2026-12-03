// Unit tests for the pure functions of radio-visual-polish (Requirement 2.10).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fmPosition, fmTicks } from '../src/player/dial.ts';
import { exitButtons, exitDirection, knownExitsStep, noKnownExits } from '../src/player/exits.ts';
import type { ExitDir, KnownExits } from '../src/player/exits.ts';
import { knownSoundRefs, propFor } from '../src/player/props.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { initialState, step } from '../src/engine/step.ts';
import type { EngineEvent, GameState, Heading, Intent, Node, Vec3, World } from '../src/engine/types.ts';
import type { RadarBlip } from '../src/engine/radar.ts';
import {
  ARROW_ALPHA,
  BURST_MS,
  CEIL_ALPHA,
  CEIL_M,
  CONE_AMBIENT,
  CONE_DEG,
  CONE_SOFT_DEG,
  DANGER_ACCENT,
  EYE_HEIGHT_M,
  GRAIN_FRAME_MS,
  HORIZON_ALPHA,
  HORIZON_PIECES,
  RING_COLOUR,
  SHAKE_ATTACK_MS,
  SHAKE_MS,
  SHAKE_PX,
  STATIC_COLS,
  WALL_ALPHA,
  WALL_M,
  cameraShake,
  coneFactor,
  fearDim,
  fearParams,
  fog,
  grainFrame,
  shadowBlocked,
  shadowFigure,
  shadowStates,
  staticBurst,
  FLICKER_DEPTH,
  FLICKER_MIN_PERIOD_MS,
  HIGHLIGHT_COLOUR,
  HORIZON,
  MARK_COLOUR,
  SWAY_PERIOD_MS,
  TRAIL_MS,
  TRAIL_SHARE,
  TRAIL_SPACING_MS,
  doorwayQuad,
  doorways,
  fadeLights,
  flicker,
  idleSway,
  movingIds,
  paintView,
  panDoorFade,
  panStep,
  PAN_MS,
  projectPoint,
  shortestDelta,
  stillTrail,
  trailStep,
  walkStep,
} from '../src/player/visualizer.ts';
import type {
  Doorway,
  FearParams,
  Light,
  ShadowPlacement,
  TrailPoint,
  ViewContext,
  ViewParams,
  ViewScene,
} from '../src/player/visualizer.ts';

/** fmPosition as a track percentage with two decimals, the form the Needle rules use. */
const pct = (mhz: number): string => (fmPosition(mhz) * 100).toFixed(2);

describe('fmPosition: quarter-sine FM_Scale law (R4.1, R4.3; design D1)', () => {
  it.each([
    [88, '0.00'],
    [88.3, '2.36'],
    [94.7, '50.23'],
    [101.1, '85.67'],
    [108, '100.00'],
  ])('%s MHz sits at %s percent of the track', (mhz, expected) => {
    expect(pct(mhz)).toBe(expected);
  });

  it('gives exactly 0 at 88 MHz and exactly 1 at 108 MHz', () => {
    expect(fmPosition(88)).toBe(0);
    expect(fmPosition(108)).toBe(1);
  });

  it('gives 0 for NaN', () => {
    expect(fmPosition(Number.NaN)).toBe(0);
  });

  it('clamps frequencies below 88 MHz to 0', () => {
    for (const mhz of [87.9, 80, 0, -50, Number.NEGATIVE_INFINITY]) expect(fmPosition(mhz)).toBe(0);
  });

  it('clamps frequencies above 108 MHz to 1', () => {
    for (const mhz of [108.1, 120, 1000, Number.POSITIVE_INFINITY]) expect(fmPosition(mhz)).toBe(1);
  });
});

describe('fmTicks: the FM_Scale tick table (R4.1)', () => {
  const ticks = fmTicks();

  it('holds every 1 MHz from 88 to 100, then 102, 104 and 108, in that order', () => {
    expect(ticks.map((t) => t.mhz)).toEqual([88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 102, 104, 108]);
  });

  it('labels exactly the five major ticks 88, 92, 96, 100 and 108 with their numeral', () => {
    const major = ticks.filter((t) => t.major);
    expect(major.map((t) => t.mhz)).toEqual([88, 92, 96, 100, 108]);
    expect(major.map((t) => t.label)).toEqual(['88', '92', '96', '100', '108']);
  });

  it('gives every other tick major: false and label: null', () => {
    const minor = ticks.filter((t) => !t.major);
    expect(minor).toHaveLength(11);
    for (const t of minor) expect(t.label).toBeNull();
  });
});

// ---- exits.ts (R7.3, R7.4, R7.5, R7.8; design "Exit_Buttons", "Maze rule") ----
const loadWorld = (id: string): World => parseWorld(readFileSync(`story/${id}.json`, 'utf8'));

describe('exitDirection: relative heading table (R7.5)', () => {
  // Row = exit headingDeg, column = facingDeg 0, 90, 180, 270.
  const TABLE: [Heading, ExitDir[]][] = [
    [0, ['ahead', 'left', 'behind', 'right']],
    [90, ['right', 'ahead', 'left', 'behind']],
    [180, ['behind', 'right', 'ahead', 'left']],
    [270, ['left', 'behind', 'right', 'ahead']],
  ];
  const FACINGS: Heading[] = [0, 90, 180, 270];
  const cases = TABLE.flatMap(([h, row]) => FACINGS.map((f, i) => [h, f, row[i]] as const));
  it('has all 16 Heading pairs', () => {
    expect(cases).toHaveLength(16);
  });
  it.each(cases)('exit at %s, facing %s is %s', (h, f, dir) => {
    expect(exitDirection(h, f)).toBe(dir);
  });
  it('gives ahead for NaN on either side', () => {
    expect(exitDirection(Number.NaN, 0)).toBe('ahead');
    expect(exitDirection(90, Number.NaN)).toBe('ahead');
  });
});

describe('knownExitsStep: the Known_Exit fold (R7.3)', () => {
  const at = (nodeId: string, ids: string[]): KnownExits => ({ worldId: 'tower', nodeId, ids });
  it('keeps the set on a set_scene to the same node (the listen and act case)', () => {
    const events: EngineEvent[] = [{ kind: 'set_scene', nodeId: 'f1_lobby' }];
    expect(knownExitsStep(at('f1_lobby', ['front_door']), 'tower', 'f1_lobby', events).ids).toEqual(['front_door']);
  });
  it('empties the set on a set_scene to a different node', () => {
    const events: EngineEvent[] = [{ kind: 'set_scene', nodeId: 'f2_landing' }];
    const next = knownExitsStep(at('f1_lobby', ['front_door', 'elevator']), 'tower', 'f2_landing', events);
    expect(next).toEqual({ worldId: 'tower', nodeId: 'f2_landing', ids: [] });
  });
  it('keeps first-named order and drops a duplicate id', () => {
    const events: EngineEvent[] = [
      { kind: 'announce', text: 'the elevator', sys: { kind: 'exit', exitId: 'elevator' } },
      { kind: 'offer_options', exitIds: ['front_door', 'elevator'] },
      { kind: 'announce', text: 'Options.', sys: { kind: 'options', exitIds: ['elevator', 'front_door'] } },
    ];
    expect(knownExitsStep(at('f1_lobby', []), 'tower', 'f1_lobby', events).ids).toEqual(['elevator', 'front_door']);
  });
  it('keeps the set through a real listen and a real act at the same node', () => {
    const maze = loadWorld('maze');
    let s = initialState(maze, 'en');
    let known = knownExitsStep(noKnownExits(maze.id, maze.startNodeId), maze.id, s.nodeId, s.events);
    for (const intent of [{ type: 'listen' }, { type: 'act' }] as Intent[]) {
      s = step(maze, s, intent);
      expect(s.events).toContainEqual({ kind: 'set_scene', nodeId: 'm_entrance' });
      known = knownExitsStep(known, maze.id, s.nodeId, s.events);
      expect(known.nodeId).toBe('m_entrance');
      expect(known.ids).toEqual(['in']);
    }
  });
});

describe('Maze rule: no Exit_Button before the Engine names it (R7.4)', () => {
  const maze = loadWorld('maze');
  const fold = (known: KnownExits, s: GameState): KnownExits => knownExitsStep(known, maze.id, s.nodeId, s.events);
  it('is empty at m_entrance facing 0, then holds in after turning away and back, with one ahead button', () => {
    let s = initialState(maze, 'en');
    expect(s.nodeId).toBe('m_entrance');
    expect(s.facingDeg).toBe(0);
    let known = fold(noKnownExits(maze.id, maze.startNodeId), s);
    const node = maze.nodes['m_entrance'];
    if (!node) throw new Error('m_entrance missing from story/maze.json');
    expect(known.ids).toEqual([]);
    expect(exitButtons(node, known, s)).toEqual([]);
    s = step(maze, s, { type: 'turn', deltaDeg: 90 });
    known = fold(known, s);
    expect(known.ids).toEqual([]);
    s = step(maze, s, { type: 'turn', deltaDeg: -90 });
    known = fold(known, s);
    expect(s.facingDeg).toBe(0);
    expect(known.ids).toEqual(['in']);
    const buttons = exitButtons(node, known, s);
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toMatchObject({ exitId: 'in', direction: 'ahead', locked: false });
  });
});

describe('exitButtons: the Tower front_door lock (R7.8)', () => {
  const tower = loadWorld('tower');
  const lobby = Object.values(tower.nodes).find((n) => n.exits.some((e) => e.id === 'front_door'));
  if (!lobby) throw new Error('no Tower node holds front_door');
  const known: KnownExits = { worldId: tower.id, nodeId: lobby.id, ids: ['front_door', 'not_an_exit'] };
  const front = (unlocked: string[]) =>
    exitButtons(lobby, known, { facingDeg: 0, lang: 'en', unlocked }).find((b) => b.exitId === 'front_door');
  it('holds front_door behind the keypad lock', () => {
    expect(lobby.exits.find((e) => e.id === 'front_door')?.requiresLock).toBe('keypad');
  });
  it('is locked until keypad is unlocked, then unlocked', () => {
    expect(front([])?.locked).toBe(true);
    expect(front(['other'])?.locked).toBe(true);
    expect(front(['keypad'])?.locked).toBe(false);
  });
  it('gives no button for an id that is not an exit of the node', () => {
    const ids = exitButtons(lobby, known, { facingDeg: 0, lang: 'en', unlocked: [] }).map((b) => b.exitId);
    expect(ids).toEqual(['front_door']);
  });
});
// ---- visualizer.ts First_Person_View (R19.5 to R19.7, R19.10, R19.12 to R19.14, R19.20, R19.24; design D11, D12) ----
const towerWorld = loadWorld('tower');
const towerLobby: Node = (() => {
  const n = towerWorld.nodes['f1_lobby'];
  if (!n) throw new Error('f1_lobby missing from story/tower.json');
  return n;
})();
const lobbyExit = (() => {
  const e = towerLobby.exits[0];
  if (!e) throw new Error('f1_lobby has no exit');
  return e;
})();
/** A fake node: the real Tower lobby with its exits replaced by the given ids and headings. */
const fakeNode = (exits: [string, Heading][]): Node => ({
  ...towerLobby,
  id: 'fake',
  exits: exits.map(([id, headingDeg]) => ({ ...lobbyExit, id, headingDeg, requiresLock: undefined })),
});
const knownAt = (nodeId: string, ids: string[]): KnownExits => ({ worldId: 'tower', nodeId, ids });
describe('doorways: Doorway_Frames from the Known_Exits (R19.5 to R19.7; D12)', () => {
  // Row = exit headingDeg, column = facingDeg 0, 90, 180, 270 (the same table as exitDirection).
  const TABLE: [Heading, ExitDir[]][] = [
    [0, ['ahead', 'left', 'behind', 'right']],
    [90, ['right', 'ahead', 'left', 'behind']],
    [180, ['behind', 'right', 'ahead', 'left']],
    [270, ['left', 'behind', 'right', 'ahead']],
  ];
  const FACINGS: Heading[] = [0, 90, 180, 270];
  const cases = TABLE.flatMap(([h, row]) => FACINGS.map((f, i) => [h, f, row[i]] as const));
  it('has all 16 Heading pairs', () => {
    expect(cases).toHaveLength(16);
  });
  it.each(cases)('one exit at %s, facing %s gives one %s doorway', (h, f, dir) => {
    expect(doorways(fakeNode([['x', h]]), knownAt('fake', ['x']), f)).toEqual([{ exitId: 'x', dir, slot: 0, of: 1 }]);
  });
  it('gives slots 0 and 1 to two exits in one direction, in Known_Exit order', () => {
    const node = fakeNode([['a', 90], ['b', 90], ['c', 0]]);
    expect(doorways(node, knownAt('fake', ['b', 'a', 'c']), 0)).toEqual([
      { exitId: 'c', dir: 'ahead', slot: 0, of: 1 },
      { exitId: 'b', dir: 'right', slot: 0, of: 2 },
      { exitId: 'a', dir: 'right', slot: 1, of: 2 },
    ]);
  });
  it('gives no doorway for an id that is not a Known_Exit, nor for a Known_Exit id that is not an exit of the node', () => {
    const node = fakeNode([['a', 0], ['b', 90]]);
    expect(doorways(node, knownAt('fake', ['a', 'elsewhere']), 0)).toEqual([{ exitId: 'a', dir: 'ahead', slot: 0, of: 1 }]);
    expect(doorways(node, knownAt('fake', []), 0)).toEqual([]);
  });
  it('gives a doorway only while known.nodeId === node.id', () => {
    const node = fakeNode([['a', 0]]);
    expect(doorways(node, knownAt('fake', ['a']), 0)).toHaveLength(1);
    expect(doorways(node, knownAt('f1_lobby', ['a']), 0)).toEqual([]);
  });
  it('gives a locked exit the same doorway as an unlocked one (Tower front_door behind keypad)', () => {
    expect(lobbyExit.id).toBe('front_door');
    expect(lobbyExit.requiresLock).toBe('keypad');
    const unlockedLobby: Node = { ...towerLobby, exits: towerLobby.exits.map((e) => ({ ...e, requiresLock: undefined })) };
    const known = knownAt('f1_lobby', ['front_door', 'elevator']);
    for (const f of FACINGS) {
      const locked = doorways(towerLobby, known, f);
      expect(locked).toHaveLength(2);
      expect(locked).toEqual(doorways(unlockedLobby, known, f));
    }
  });
  it('doorwayQuad is null for behind and four corners for ahead, left and right', () => {
    expect(doorwayQuad({ exitId: 'x', dir: 'behind', slot: 0, of: 1 })).toBeNull();
    for (const dir of ['ahead', 'left', 'right'] as const) {
      expect(doorwayQuad({ exitId: 'x', dir, slot: 0, of: 1 })).toHaveLength(4);
    }
  });
});
const VIEW: ViewParams = { width: 800, height: 600, fovDeg: 90, yawOffsetDeg: 0, swayX: 0, swayY: 0 };
describe('projectPoint: the View_Projection (R19.10, R19.12)', () => {
  it('puts (0, 0, −5) on the centre line at the horizon', () => {
    const p = projectPoint({ x: 0, y: 0, z: -5 }, VIEW);
    expect(p?.x).toBeCloseTo(400, 9);
    expect(p?.y).toBeCloseTo(600 * HORIZON, 9);
    expect(p?.depth).toBeCloseTo(5, 9);
  });
  it('puts (−1, 0, −5) left and (1, 0, −5) right of the centre line', () => {
    expect(projectPoint({ x: -1, y: 0, z: -5 }, VIEW)?.x).toBeLessThan(400);
    expect(projectPoint({ x: 1, y: 0, z: -5 }, VIEW)?.x).toBeGreaterThan(400);
  });
  it('gives null behind the listener and closer than the near plane', () => {
    expect(projectPoint({ x: 0, y: 0, z: 1 }, VIEW)).toBeNull();
    expect(projectPoint({ x: 0, y: 0, z: -0.05 }, VIEW)).toBeNull();
  });
  it('moves (0, 0, −5) left of the centre line when the view is turned right by 30 degrees', () => {
    const p = projectPoint({ x: 0, y: 0, z: -5 }, { ...VIEW, yawOffsetDeg: 30 });
    expect(p).not.toBeNull();
    expect(p?.x).toBeLessThan(400);
  });
});
describe('Pan, Walk_Motion, Idle_Sway and Light_Flicker examples (R19.12 to R19.14)', () => {
  it.each([
    ['+90 turn', 0, 90, [0, 45, 90]],
    ['−90 turn', 90, 0, [90, 45, 0]],
    ['350 to 10 across 0', 350, 10, [350, 360, 10]],
  ] as const)('panStep for a %s at 0, 200 and 400 ms', (_name, fromDeg, toDeg, want) => {
    const got = [0, 200, 400].map((ms) => panStep({ fromDeg, toDeg }, ms));
    got.forEach((g, i) => expect(g).toBeCloseTo(want[i] ?? Number.NaN, 9));
    expect(got[2]).toBe(toDeg);
  });
  it('walkStep at 0, 300 and 600 ms', () => {
    expect(walkStep({ startT: 0 }, 0)).toEqual({ t: 0, gridShiftM: 0, placeAlpha: 0 });
    const mid = walkStep({ startT: 0 }, 300);
    expect(mid.t).toBeCloseTo(0.5, 9);
    expect(mid.gridShiftM).toBeCloseTo(0.5, 9);
    expect(mid.placeAlpha).toBeCloseTo(0.5, 9);
    expect(walkStep({ startT: 0 }, 600)).toEqual({ t: 1, gridShiftM: 1, placeAlpha: 1 });
  });
  it('walkStep with a startT of 0.5 continues from the middle and ends 300 ms sooner', () => {
    expect(walkStep({ startT: 0.5 }, 0).t).toBeCloseTo(0.5, 9);
    expect(walkStep({ startT: 0.5 }, 300)).toEqual({ t: 1, gridShiftM: 1, placeAlpha: 1 });
  });
  it('idleSway is still at 0 and at its full x offset a quarter period later', () => {
    expect(idleSway(0, 3)).toEqual({ dx: 0, dy: 0 });
    const q = idleSway(SWAY_PERIOD_MS / 4, 3);
    expect(q.dx).toBeCloseTo(3, 9);
    expect(q.dy).toBeCloseTo(0, 9);
  });
  it('flicker is 1 at 0 and at its lowest, 1 − FLICKER_DEPTH, at half its period', () => {
    // Independent FNV-1a 32-bit oracle for the per-id period of the design (1500 + hash mod 1500 ms).
    const fnv = (s: string): number => {
      let h = 0x811c9dc5;
      for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
      return h;
    };
    for (const id of ['radio', 'steps', 'whisper']) {
      const period = FLICKER_MIN_PERIOD_MS + (fnv(id) % FLICKER_MIN_PERIOD_MS);
      expect(flicker(id, 0)).toBe(1);
      expect(flicker(id, period / 2)).toBeCloseTo(1 - FLICKER_DEPTH, 9);
    }
  });
  it('shortestDelta of two huge finite angles is finite (regression for the 24.6 overflow)', () => {
    const d = shortestDelta(-2.8939684488253437e293, 1.797693134862313e308);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThan(-180);
    expect(d).toBeLessThanOrEqual(180);
  });
});
const lightAt = (id: string, p: Vec3, alpha: number, moving = true): Light => ({ id, p, distance: 5, alpha, moving });
describe('Trail and Sound_Light fade examples (R19.11, R19.15)', () => {
  const P: Vec3 = { x: 1, y: 0, z: -4 };
  it('trailStep adds a point for a moving light, ages it, adds the next one 80 ms on, and drops it at 700 ms', () => {
    const lights = [lightAt('a', P, 0.8), lightAt('b', P, 0.8, false)];
    const moving = new Set(['a']);
    let trail = trailStep([], lights, moving, 16);
    expect(trail).toEqual([{ id: 'a', p: P, ageMs: 0, alpha0: 0.8 * TRAIL_SHARE }]);
    trail = trailStep(trail, lights, moving, 50);
    expect(trail.map((q) => q.ageMs)).toEqual([50]);
    trail = trailStep(trail, lights, moving, TRAIL_SPACING_MS - 50);
    expect(trail.map((q) => q.ageMs)).toEqual([TRAIL_SPACING_MS, 0]);
    expect(trailStep(trail, [], moving, TRAIL_MS - TRAIL_SPACING_MS).map((q) => q.ageMs)).toEqual([TRAIL_MS - TRAIL_SPACING_MS]);
    expect(trailStep(trail, [], moving, TRAIL_MS)).toEqual([]);
  });
  it('stillTrail ages points by sample index and skips samples at 700 ms or older', () => {
    const sample = [lightAt('a', P, 1), lightAt('b', P, 1, false)];
    const samples = Array.from({ length: 9 }, () => sample);
    const trail: TrailPoint[] = stillTrail(samples, new Set(['a']));
    expect(trail.map((q) => q.ageMs)).toEqual([80, 160, 240, 320, 400, 480, 560, 640]);
    for (const q of trail) expect(q).toMatchObject({ id: 'a', alpha0: TRAIL_SHARE });
  });
  it('movingIds picks the moving Blips', () => {
    const blip = (id: string, moving: boolean): RadarBlip => ({
      id,
      soundRef: 's',
      azimuthDeg: 0,
      elevationDeg: 0,
      distance: 3,
      gain: 1,
      moving,
    });
    expect([...movingIds([blip('a', true), blip('b', false), blip('c', true)])]).toEqual(['a', 'c']);
    expect(movingIds([]).size).toBe(0);
  });
  it('fadeLights keeps the last point of a vanished light while it fades, then drops it', () => {
    const prev = [lightAt('a', P, 0.8)];
    const fading = fadeLights(prev, [], 100, false);
    expect(fading).toHaveLength(1);
    expect(fading[0]?.p).toEqual(P);
    expect(fading[0]?.alpha).toBeCloseTo(0.55, 9);
    expect(fadeLights(fading, [], 1000, false)).toEqual([]);
  });
});
describe('paintView on a recording fake context (R19.2 to R19.6, R19.9, R19.20)', () => {
  type Call = [string, ...unknown[]];
  class RecordingContext implements ViewContext {
    readonly calls: Call[] = [];
    #fill: ViewContext['fillStyle'] = '#000000';
    #stroke: ViewContext['strokeStyle'] = '#000000';
    #lineWidth = 1;
    #alpha = 1;
    get fillStyle(): ViewContext['fillStyle'] { return this.#fill; }
    set fillStyle(v: ViewContext['fillStyle']) { this.calls.push(['fillStyle', v]); this.#fill = v; }
    get strokeStyle(): ViewContext['strokeStyle'] { return this.#stroke; }
    set strokeStyle(v: ViewContext['strokeStyle']) { this.calls.push(['strokeStyle', v]); this.#stroke = v; }
    get lineWidth(): number { return this.#lineWidth; }
    set lineWidth(v: number) { this.calls.push(['lineWidth', v]); this.#lineWidth = v; }
    get globalAlpha(): number { return this.#alpha; }
    set globalAlpha(v: number) { this.calls.push(['globalAlpha', v]); this.#alpha = v; }
    clearRect(x: number, y: number, w: number, h: number): void { this.calls.push(['clearRect', x, y, w, h]); }
    beginPath(): void { this.calls.push(['beginPath']); }
    arc(x: number, y: number, r: number, a0: number, a1: number): void { this.calls.push(['arc', x, y, r, a0, a1]); }
    fill(): void { this.calls.push(['fill']); }
    stroke(): void { this.calls.push(['stroke']); }
    moveTo(x: number, y: number): void { this.calls.push(['moveTo', x, y]); }
    lineTo(x: number, y: number): void { this.calls.push(['lineTo', x, y]); }
    closePath(): void { this.calls.push(['closePath']); }
  }
  interface Path { alpha: number; fillStyle: unknown; ops: Call[]; end: 'stroke' | 'fill' }
  /** Splits the calls into paths (beginPath … stroke or fill), each with the alpha and fill colour it was drawn at. */
  const paths = (g: RecordingContext): Path[] => {
    const out: Path[] = [];
    let alpha = 1;
    let fillStyle: unknown = null;
    let ops: Call[] | null = null;
    for (const c of g.calls) {
      if (c[0] === 'globalAlpha') alpha = c[1] as number;
      else if (c[0] === 'fillStyle') fillStyle = c[1];
      else if (c[0] === 'beginPath') ops = [];
      else if ((c[0] === 'stroke' || c[0] === 'fill') && ops) {
        out.push({ alpha, fillStyle, ops, end: c[0] });
        ops = null;
      } else if (ops) ops.push(c);
    }
    return out;
  };
  const W = 800;
  const H = 600;
  const isHorizon = (p: Path): boolean => {
    const [m, l] = p.ops;
    return p.ops.length === 2 && m?.[0] === 'moveTo' && m[1] === 0 && l?.[0] === 'lineTo' && l[1] === W && m[2] === l[2];
  };
  const isArrow = (p: Path): boolean =>
    p.end === 'stroke' && p.ops.length === 3 && p.ops[0]?.[0] === 'moveTo' && p.ops.every((o, i) => i === 0 || o[0] === 'lineTo');
  const isFrame = (p: Path): boolean => p.ops.some((o) => o[0] === 'closePath');
  const empty: ViewScene = { view: VIEW, gridShiftM: 0, placeAlpha: 1, doorways: [], lights: [], trail: [], flickerAt: null };
  const paint = (scene: ViewScene, w = W, h = H): RecordingContext => {
    const g = new RecordingContext();
    paintView(g, w, h, scene);
    return g;
  };
  it('draws grid lines and one Horizon_Line on an empty scene, with no arc and no error', () => {
    const g = paint(empty);
    expect(g.calls[0]).toEqual(['clearRect', 0, 0, W, H]);
    const ps = paths(g);
    const horizons = ps.filter(isHorizon);
    expect(horizons).toHaveLength(1);
    expect(horizons[0]?.ops[0]?.[2]).toBeCloseTo(H * HORIZON, 9);
    const grid = ps.filter((p) => !isHorizon(p) && p.end === 'stroke' && p.ops.length === 2);
    expect(grid.length).toBeGreaterThan(10);
    expect(g.calls.some((c) => c[0] === 'arc' || c[0] === 'closePath')).toBe(false);
    expect(g.globalAlpha).toBe(1);
  });
  it('draws one Behind_Arrow for behind doorways, and frames only for the others', () => {
    const scene: ViewScene = {
      ...empty,
      doorways: [
        { exitId: 'a', dir: 'ahead', slot: 0, of: 1 },
        { exitId: 'b', dir: 'behind', slot: 0, of: 2 },
        { exitId: 'c', dir: 'behind', slot: 1, of: 2 },
      ],
    };
    const ps = paths(paint(scene));
    const arrows = ps.filter((p) => isArrow(p) && p.alpha === ARROW_ALPHA);
    expect(arrows).toHaveLength(1);
    // The ahead doorway draws a glow line and a frame; the behind ones draw no frame.
    expect(ps.filter(isFrame)).toHaveLength(2);
    expect(paths(paint(empty)).filter((p) => p.alpha === ARROW_ALPHA && isArrow(p))).toHaveLength(0);
  });
  it('draws a glow and then a core per light, and ends with globalAlpha 1', () => {
    const scene: ViewScene = {
      ...empty,
      lights: [lightAt('a', { x: -1, y: 0, z: -4 }, 0.9), lightAt('b', { x: 1, y: 0.5, z: -6 }, 0.6)],
      flickerAt: 0,
    };
    const g = paint(scene);
    const fills = paths(g).filter((p) => p.end === 'fill');
    expect(fills.map((p) => p.fillStyle)).toEqual([MARK_COLOUR, HIGHLIGHT_COLOUR, MARK_COLOUR, HIGHLIGHT_COLOUR]);
    for (let i = 0; i < fills.length; i += 2) {
      const glow = fills[i]?.ops[0];
      const core = fills[i + 1]?.ops[0];
      expect(glow?.[0]).toBe('arc');
      expect(core?.[0]).toBe('arc');
      expect(glow?.[1]).toBe(core?.[1]);
      expect(glow?.[2]).toBe(core?.[2]);
      expect(glow?.[3] as number).toBeGreaterThan(core?.[3] as number);
    }
    expect(g.calls.at(-1)).toEqual(['globalAlpha', 1]);
  });
  it('the first frame of a 90 degree turn still draws doorway frames and as many grid segments as at rest (D14)', () => {
    // Before the turn the exit is on the right wall; after a right turn (+90) it is ahead. At the first frame the view
    // still shows the old facing: yaw offset −90 for the new set, 0 for the old set, which is drawn at full alpha.
    const before: Doorway[] = [{ exitId: 'e', dir: 'right', slot: 0, of: 1 }];
    const after: Doorway[] = [{ exitId: 'e', dir: 'ahead', slot: 0, of: 1 }];
    const gridCount = (g: RecordingContext): number => paths(g).filter((p) => !isHorizon(p) && p.end === 'stroke' && p.ops.length === 2).length;
    const rest = paint({ ...empty, doorways: before });
    const f0 = panDoorFade(0);
    const first = paint({
      ...empty,
      view: { ...VIEW, yawOffsetDeg: -90 },
      doorways: after,
      doorFade: f0.newAlpha,
      oldDoorways: { doorways: before, yawOffsetDeg: 0, fade: f0.oldAlpha },
    });
    expect(paths(rest).filter(isFrame)).toHaveLength(2);
    expect(paths(first).filter(isFrame)).toHaveLength(2); // the old right-wall frame, unchanged
    expect(gridCount(rest)).toBeGreaterThan(10);
    expect(gridCount(first)).toBe(gridCount(rest)); // the grid maps onto itself under a quarter turn
    const framesAt = (g: RecordingContext): Path[] => paths(g).filter(isFrame);
    expect(framesAt(first).map((p) => p.ops)).toEqual(framesAt(rest).map((p) => p.ops));
  });
  it('with Fear_Params, dims a Sound_Light off the cone axis by coneFactor and keeps a centred one at fog only (R20.7)', () => {
    const fear = fearParams(2);
    const centre = lightAt('c', { x: 0, y: 0, z: -4 }, 0.9);
    const side = lightAt('s', { x: 3.9, y: 0, z: -4 }, 0.9);
    const cores = paths(paint({ ...empty, lights: [centre, side], fear })).filter((p) => p.fillStyle === HIGHLIGHT_COLOUR);
    expect(cores).toHaveLength(2);
    const sp = projectPoint(side.p, VIEW);
    if (!sp) throw new Error('side light must project');
    const k = coneFactor(sp.x, sp.y, VIEW);
    expect(k).toBeLessThan(1);
    expect(k).toBeGreaterThanOrEqual(CONE_AMBIENT);
    const f = fog(4, fear.fogPow);
    expect(cores[0]?.alpha).toBeCloseTo(0.9 * f, 12);
    expect(cores[1]?.alpha).toBeCloseTo(0.9 * f * k, 12);
  });
  it('with Fear_Params, cuts the Horizon_Line into pieces lit by the cone, never below the ambient floor (R20.7)', () => {
    const hy = H * HORIZON;
    const onHorizon = (p: Path): boolean =>
      p.ops.length === 2 && p.ops[0]?.[0] === 'moveTo' && p.ops[1]?.[0] === 'lineTo' && p.ops[0][2] === hy && p.ops[1][2] === hy;
    const pieces = paths(paint({ ...empty, fear: fearParams(1) })).filter(onHorizon);
    expect(pieces).toHaveLength(HORIZON_PIECES);
    expect(pieces[0]?.ops[0]?.[1]).toBe(0);
    expect(pieces.at(-1)?.ops[1]?.[1]).toBe(W);
    const alphas = pieces.map((p) => p.alpha);
    expect(Math.max(...alphas)).toBe(HORIZON_ALPHA);
    for (const a of alphas) expect(a).toBeGreaterThanOrEqual(HORIZON_ALPHA * CONE_AMBIENT - 1e-12);
    expect(alphas[0]).toBeLessThan(HORIZON_ALPHA); // the edges sit outside the cone
  });
  it('only clears a zero-size canvas', () => {
    for (const [w, h] of [[0, 0], [0, H], [W, 0]] as const) {
      const g = paint({ ...empty, lights: [lightAt('a', { x: 0, y: 0, z: -4 }, 1)] }, w, h);
      expect(g.calls.filter((c) => c[0] !== 'globalAlpha')).toEqual([['clearRect', 0, 0, w, h]]);
      expect(g.globalAlpha).toBe(1);
    }
  });
  describe('with the Haunted_Scenery fields (R20.1, R20.4, R20.6, R20.11, R20.13, R20.21; design D15 to D18)', () => {
    /** The Cabinet palette of the view, plus the one Danger_Accent. */
    const PALETTE: ReadonlySet<unknown> = new Set([MARK_COLOUR, HIGHLIGHT_COLOUR, RING_COLOUR, DANGER_ACCENT]);
    interface Inked { colour: unknown; end: 'stroke' | 'fill'; ops: Call[] }
    /** Like `paths`, with the colour each path was drawn in: the fillStyle for a fill, the strokeStyle for a stroke.
     *  Both start at the fake's '#000000', so a path drawn before any style is set shows as a non-palette colour. */
    const inked = (g: RecordingContext): Inked[] => {
      const out: Inked[] = [];
      let fill: unknown = '#000000';
      let stroke: unknown = '#000000';
      let ops: Call[] | null = null;
      for (const c of g.calls) {
        if (c[0] === 'fillStyle') fill = c[1];
        else if (c[0] === 'strokeStyle') stroke = c[1];
        else if (c[0] === 'beginPath') ops = [];
        else if ((c[0] === 'stroke' || c[0] === 'fill') && ops) {
          out.push({ colour: c[0] === 'fill' ? fill : stroke, end: c[0], ops });
          ops = null;
        } else if (ops) ops.push(c);
      }
      return out;
    };
    /** The stroked two-point paths joining the projections of a and b (either way round). */
    const segsAt = (g: RecordingContext, a: Vec3, b: Vec3): Path[] => {
      const pa = projectPoint(a, VIEW);
      const pb = projectPoint(b, VIEW);
      if (!pa || !pb) throw new Error('segment ends must project');
      const at = (o: Call | undefined, p: { x: number; y: number }): boolean =>
        Math.abs((o?.[1] as number) - p.x) < 1e-9 && Math.abs((o?.[2] as number) - p.y) < 1e-9;
      return paths(g).filter(
        (p) => p.end === 'stroke' && p.ops.length === 2 && ((at(p.ops[0], pa) && at(p.ops[1], pb)) || (at(p.ops[0], pb) && at(p.ops[1], pa))),
      );
    };
    const segCount = (g: RecordingContext): number => paths(g).filter((p) => p.end === 'stroke' && p.ops.length === 2).length;
    const FLOOR = -EYE_HEIGHT_M;
    const CEIL = FLOOR + CEIL_M;
    /** A wall cell line 2 m above the floor (y = 0.4): it lies on no floor, ceiling or Horizon_Line path. */
    const MID = FLOOR + 2;
    const AHEAD: Doorway = { exitId: 'a', dir: 'ahead', slot: 0, of: 1 };
    const LEFT: Doorway = { exitId: 'l', dir: 'left', slot: 0, of: 1 };
    const RIGHT: Doorway = { exitId: 'r', dir: 'right', slot: 0, of: 1 };
    const SHADOW: ShadowPlacement = { side: 'left', xFrac: 0.5 };

    it('strokes the back wall, both side walls and the ceiling only with Fear_Params, at most at their base alpha', () => {
      const fear = fearParams(1);
      const shell: [string, Vec3, Vec3, number][] = [
        ['back wall', { x: -1, y: MID, z: -5 }, { x: 0, y: MID, z: -5 }, WALL_ALPHA],
        ['left wall', { x: -WALL_M, y: MID, z: -2 }, { x: -WALL_M, y: MID, z: -1 }, WALL_ALPHA],
        ['right wall', { x: WALL_M, y: MID, z: -2 }, { x: WALL_M, y: MID, z: -1 }, WALL_ALPHA],
        ['ceiling', { x: 0, y: CEIL, z: -3 }, { x: 1, y: CEIL, z: -3 }, CEIL_ALPHA],
      ];
      const haunted = paint({ ...empty, fear });
      const plain = paint(empty);
      for (const [name, a, b, base] of shell) {
        const got = segsAt(haunted, a, b);
        expect(got, name).toHaveLength(1);
        expect(got[0]?.alpha, name).toBeGreaterThan(0);
        expect(got[0]?.alpha, name).toBeLessThanOrEqual(base);
        expect(segsAt(plain, a, b), name).toHaveLength(0);
      }
    });
    it('cuts the wall lines at a Doorway_Opening: fewer wall segments than a closed wall, none inside the opening', () => {
      const fear = fearParams(1);
      const closed = paint({ ...empty, fear });
      const ahead = paint({ ...empty, fear, doorways: [AHEAD] });
      const left = paint({ ...empty, fear, doorways: [LEFT] });
      expect(segCount(ahead)).toBeLessThan(segCount(closed));
      expect(segCount(left)).toBeLessThan(segCount(closed));
      // The ahead opening spans x −0.6..0.6 and y −1.6..0.5 on the back wall: the vertical cell line at x = 0 from the
      // floor to y = −0.6 is gone, and the line y = −0.6 from x = −1 to 0 stops at the opening edge x = −0.6.
      const backIn: [Vec3, Vec3] = [{ x: 0, y: FLOOR, z: -5 }, { x: 0, y: FLOOR + 1, z: -5 }];
      expect(segsAt(closed, ...backIn)).toHaveLength(1);
      expect(segsAt(ahead, ...backIn)).toHaveLength(0);
      expect(segsAt(closed, { x: -1, y: FLOOR + 1, z: -5 }, { x: 0, y: FLOOR + 1, z: -5 })).toHaveLength(1);
      expect(segsAt(ahead, { x: -1, y: FLOOR + 1, z: -5 }, { x: 0, y: FLOOR + 1, z: -5 })).toHaveLength(0);
      expect(segsAt(ahead, { x: -1, y: FLOOR + 1, z: -5 }, { x: -0.6, y: FLOOR + 1, z: -5 })).toHaveLength(1);
      // The left opening spans z −3.6..−2.4 on the left wall: its line at z = −3 is gone, the right wall keeps its own.
      const leftIn: [Vec3, Vec3] = [{ x: -WALL_M, y: FLOOR, z: -3 }, { x: -WALL_M, y: FLOOR + 1, z: -3 }];
      expect(segsAt(closed, ...leftIn)).toHaveLength(1);
      expect(segsAt(left, ...leftIn)).toHaveLength(0);
      expect(segsAt(left, { x: WALL_M, y: FLOOR, z: -3 }, { x: WALL_M, y: FLOOR + 1, z: -3 })).toHaveLength(1);
      // The opening edge is still stroked: a glow line and a frame (the static and grain cells are closed fills).
      expect(paths(ahead).filter((p) => isFrame(p) && p.end === 'stroke')).toHaveLength(2);
      expect(paths(closed).filter((p) => isFrame(p) && p.end === 'stroke')).toHaveLength(0);
    });
    it('draws a light named in the props map as its Prop shape, and a fallback or unnamed light as the Sound_Light', () => {
      const fear = fearParams(1);
      const knock = lightAt('knock', { x: 0, y: 0, z: -4 }, 0.9);
      const pr = projectPoint(knock.p, VIEW);
      if (!pr) throw new Error('the light must project');
      const arcFills = (ps: Path[]): Path[] => ps.filter((p) => p.end === 'fill' && p.ops[0]?.[0] === 'arc');
      const asLight = paths(paint({ ...empty, fear, lights: [knock] }));
      expect(arcFills(asLight).map((p) => p.fillStyle)).toEqual([MARK_COLOUR, HIGHLIGHT_COLOUR]);
      // door: the panel and its two inset panels (closed four-corner strokes centred on the light), and one knob disc.
      const asDoor = paths(paint({ ...empty, fear, lights: [knock], props: new Map([['knock', 'door']]) }));
      const panels = asDoor.filter((p) => p.end === 'stroke' && p.ops.length === 5 && p.ops[4]?.[0] === 'closePath');
      expect(panels).toHaveLength(3);
      for (const p of panels) {
        const xs = p.ops.slice(0, 4).map((o) => o[1] as number);
        expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(pr.x, 6);
      }
      expect(arcFills(asDoor).map((p) => p.fillStyle)).toEqual([MARK_COLOUR]);
      expect(asDoor.some((p) => p.fillStyle === HIGHLIGHT_COLOUR)).toBe(false);
      // A fallback kind, or a map with no entry for the light, draws the 19.8 Sound_Light exactly.
      expect(paths(paint({ ...empty, fear, lights: [knock], props: new Map([['knock', 'fallback']]) }))).toEqual(asLight);
      expect(paths(paint({ ...empty, fear, lights: [knock], props: new Map([['other', 'door']]) }))).toEqual(asLight);
    });
    it('uses DANGER_ACCENT only for the ON AIR Prop, the Static_Burst and the Shadow_Figure rim, and only palette colours', () => {
      const air = lightAt('air', { x: 0.5, y: 0, z: -4 }, 0.9);
      const knock = lightAt('knock', { x: -0.5, y: 0, z: -4 }, 0.9);
      const base: ViewScene = {
        ...empty,
        doorways: [AHEAD],
        lights: [air, knock],
        props: new Map([['knock', 'door']]),
        fear: fearParams(3),
        grainFrameIndex: 3,
      };
      const withAir = new Map([['knock', 'door'], ['air', 'onAir']] as const);
      const danger = (s: ViewScene): Inked[] => inked(paint(s)).filter((p) => p.colour === DANGER_ACCENT);
      const rows = Math.ceil(H / (W / STATIC_COLS));
      expect(danger(base)).toEqual([]);
      expect(danger({ ...base, props: withAir }).map((p) => p.end)).toEqual(['fill', 'stroke', 'fill']);
      const burst = danger({ ...base, staticBurstStrength: 1 });
      expect(burst).toHaveLength(STATIC_COLS * rows);
      for (const p of burst) expect(p.end).toBe('fill');
      expect(danger({ ...base, shadow: SHADOW }).map((p) => p.end)).toEqual(['stroke', 'stroke']);
      // All of them at once: the same three sources and nothing else in the accent, every other path in the palette.
      const g = paint({ ...base, props: withAir, staticBurstStrength: 1, shadow: SHADOW });
      const all = inked(g);
      expect(all.filter((p) => p.colour === DANGER_ACCENT)).toHaveLength(3 + STATIC_COLS * rows + 2);
      expect(all.filter((p) => p.colour === RING_COLOUR).map((p) => p.end)).toEqual(['fill', 'fill']); // the silhouette
      for (const p of all) expect(PALETTE.has(p.colour)).toBe(true);
      for (const c of g.calls) if (c[0] === 'fillStyle' || c[0] === 'strokeStyle') expect(PALETTE.has(c[1])).toBe(true);
      expect(g.calls.at(-1)).toEqual(['globalAlpha', 1]);
      expect(g.globalAlpha).toBe(1);
    });
    it('draws no Shadow_Figure on a side that holds a Doorway_Opening, and no burst or figure without Fear_Params', () => {
      const s: ViewScene = { ...empty, fear: fearParams(3), shadow: SHADOW };
      const rim = (sc: ViewScene): number => inked(paint(sc)).filter((p) => p.colour === DANGER_ACCENT).length;
      expect(rim(s)).toBe(2);
      expect(rim({ ...s, doorways: [LEFT] })).toBe(0);
      expect(rim({ ...s, doorways: [RIGHT] })).toBe(2);
      expect(rim({ ...s, doorways: [AHEAD] })).toBe(2);
      expect(rim({ ...s, shadow: null })).toBe(0);
      expect(rim({ ...empty, shadow: SHADOW, staticBurstStrength: 1 })).toBe(0);
    });
    it('only clears a zero-size canvas with every Haunted_Scenery field set', () => {
      const scene: ViewScene = {
        ...empty,
        doorways: [AHEAD],
        lights: [lightAt('air', { x: 0, y: 0, z: -4 }, 1)],
        props: new Map([['air', 'onAir']]),
        fear: fearParams(3),
        grainFrameIndex: 5,
        staticBurstStrength: 1,
        shadow: SHADOW,
      };
      for (const [w, h] of [[0, 0], [0, H], [W, 0]] as const) {
        const g = paint(scene, w, h);
        expect(g.calls.filter((c) => c[0] !== 'globalAlpha')).toEqual([['clearRect', 0, 0, w, h]]);
        expect(g.globalAlpha).toBe(1);
      }
    });
  });
});
describe('panDoorFade: the doorway cross-fade during a Pan (R19.12, R19.15; D14)', () => {
  it('keeps the old set for the first half, then fades monotonically to the new set, alphas in [0, 1]', () => {
    expect(panDoorFade(0)).toEqual({ oldAlpha: 1, newAlpha: 0 });
    expect(panDoorFade(PAN_MS / 2)).toEqual({ oldAlpha: 1, newAlpha: 0 });
    expect(panDoorFade(PAN_MS * 0.75).newAlpha).toBeCloseTo(0.5, 9);
    expect(panDoorFade(PAN_MS)).toEqual({ oldAlpha: 0, newAlpha: 1 });
    expect(panDoorFade(-50)).toEqual({ oldAlpha: 1, newAlpha: 0 });
    expect(panDoorFade(Number.NaN)).toEqual({ oldAlpha: 0, newAlpha: 1 });
    expect(panDoorFade(Infinity)).toEqual({ oldAlpha: 0, newAlpha: 1 });
    let prev = panDoorFade(0);
    for (let t = 10; t <= PAN_MS + 50; t += 10) {
      const f = panDoorFade(t);
      for (const a of [f.oldAlpha, f.newAlpha]) {
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThanOrEqual(1);
      }
      expect(f.oldAlpha).toBeLessThanOrEqual(prev.oldAlpha);
      expect(f.newAlpha).toBeGreaterThanOrEqual(prev.newAlpha);
      expect(f.oldAlpha + f.newAlpha).toBeCloseTo(1, 12);
      prev = f;
    }
  });
});
/** Every `soundRef` string value anywhere in a story file, read from the raw JSON so no ref can hide in a new field. */
function storySoundRefs(id: string): string[] {
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
    } else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (k === 'soundRef' && typeof x === 'string') out.push(x);
        else walk(x);
      }
    }
  };
  walk(JSON.parse(readFileSync(`story/${id}.json`, 'utf8')));
  return out;
}
describe('Prop_Table coverage over story/*.json (R2.10, R20.4; design D16)', () => {
  const STORIES = ['tower', 'maze', 'booth'] as const;
  it.each(STORIES)('every soundRef of story/%s.json has a Prop, never fallback', (id) => {
    const refs = storySoundRefs(id);
    expect(refs.length).toBeGreaterThan(0);
    const missing = [...new Set(refs)].filter((r) => propFor(r).kind === 'fallback');
    expect(missing).toEqual([]);
  });
  it('an invented or non-string soundRef gives the fallback spec', () => {
    for (const r of ['sfx/not_a_real_sound', '', 'amb/', '__proto__', 'toString', 'SFX/DRIP']) {
      expect(propFor(r)).toEqual({ kind: 'fallback', structural: false, danger: false });
    }
    expect(propFor(undefined as unknown as string).kind).toBe('fallback');
  });
  it('knownSoundRefs holds no duplicate and none of them is fallback', () => {
    const known = knownSoundRefs();
    expect(new Set(known).size).toBe(known.length);
    for (const r of known) expect(propFor(r).kind).not.toBe('fallback');
  });
  it('only onAir has danger true', () => {
    const kinds = knownSoundRefs().map((r) => propFor(r));
    expect(kinds.some((p) => p.kind === 'onAir')).toBe(true);
    for (const p of kinds) expect(p.danger).toBe(p.kind === 'onAir');
    expect(propFor('sfx/not_a_real_sound').danger).toBe(false);
  });
  it('amb/* refs are environment effects, except amb/stairwell_breath, which maps to stairs', () => {
    expect(propFor('amb/stairwell_breath')).toEqual({ kind: 'stairs', structural: true, danger: false });
    const amb = knownSoundRefs().filter((r) => r.startsWith('amb/') && r !== 'amb/stairwell_breath');
    expect(amb.length).toBeGreaterThan(0);
    for (const r of amb) expect(propFor(r).structural).toBe(false);
  });
});
describe('coneFactor: the Flashlight_Cone (R20.7; design Haunted_Scenery)', () => {
  const centreY = VIEW.height * HORIZON;
  /** The screen x at `deg` from the cone axis on the horizon of VIEW (f = (width / 2) / tan(fov / 2)). */
  const xAt = (deg: number, view: ViewParams = VIEW): number => {
    const f = view.width / 2 / Math.tan((view.fovDeg * Math.PI) / 360);
    return view.width / 2 + view.swayX + f * Math.tan((deg * Math.PI) / 180);
  };
  it('is 1 on the axis and inside the half-angle, and the ambient floor past the soft edge', () => {
    expect(coneFactor(VIEW.width / 2, centreY, VIEW)).toBe(1);
    expect(coneFactor(xAt(CONE_DEG / 2 - 1), centreY, VIEW)).toBe(1);
    expect(coneFactor(xAt(CONE_DEG / 2 + CONE_SOFT_DEG + 1), centreY, VIEW)).toBe(CONE_AMBIENT);
    const mid = coneFactor(xAt(CONE_DEG / 2 + CONE_SOFT_DEG / 2), centreY, VIEW);
    expect(mid).toBeGreaterThan(CONE_AMBIENT);
    expect(mid).toBeLessThan(1);
  });
  it('never rises with the angle and stays in [CONE_AMBIENT, 1] across the canvas', () => {
    let prev = 1;
    for (let deg = 0; deg < 89; deg += 0.5) {
      const k = coneFactor(xAt(deg), centreY, VIEW);
      expect(k).toBeGreaterThanOrEqual(CONE_AMBIENT);
      expect(k).toBeLessThanOrEqual(prev);
      prev = k;
    }
    for (const [x, y] of [[0, 0], [VIEW.width, VIEW.height], [0, VIEW.height], [VIEW.width, 0]] as const) {
      const k = coneFactor(x, y, VIEW);
      expect(k).toBeGreaterThanOrEqual(CONE_AMBIENT);
      expect(k).toBeLessThanOrEqual(1);
    }
  });
  it('follows the Idle_Sway: the axis moves with swayX and swayY', () => {
    const swayed: ViewParams = { ...VIEW, swayX: 40, swayY: -20 };
    expect(coneFactor(VIEW.width / 2 + 40, centreY - 20, swayed)).toBe(1);
    expect(coneFactor(xAt(40, swayed), centreY - 20, swayed)).toBeCloseTo(coneFactor(xAt(40), centreY, VIEW), 12);
  });
  it('returns the ambient floor for a non-finite input or a view with no positive size', () => {
    expect(coneFactor(Number.NaN, 0, VIEW)).toBe(CONE_AMBIENT);
    expect(coneFactor(0, Infinity, VIEW)).toBe(CONE_AMBIENT);
    expect(coneFactor(400, 300, { ...VIEW, swayX: Number.NaN })).toBe(CONE_AMBIENT);
    expect(coneFactor(400, 300, { ...VIEW, width: 0 })).toBe(CONE_AMBIENT);
    expect(coneFactor(400, 300, null as unknown as ViewParams)).toBe(CONE_AMBIENT);
  });
});
describe('fearParams: the fear table of D17 (R20.8 to R20.10)', () => {
  const TABLE: [number, FearParams][] = [
    [1, { fogPow: 1.4, flickerDepth: 0, flickerHz: 0, grainStrength: 0.04, staticStrength: 0.03, swayPeriodMs: 6000, shadowChance: 0 }],
    [2, { fogPow: 1.8, flickerDepth: 0.08, flickerHz: 1, grainStrength: 0.09, staticStrength: 0.07, swayPeriodMs: 7000, shadowChance: 0 }],
    [3, { fogPow: 2.4, flickerDepth: 0.16, flickerHz: 2, grainStrength: 0.16, staticStrength: 0.12, swayPeriodMs: 8000, shadowChance: 0.14 }],
  ];
  it.each(TABLE)('level %s gives its row of the fear table', (level, row) => {
    expect(fearParams(level)).toEqual(row);
  });
  it.each([
    [1.4, 1], [1.5, 2], [2.49, 2], [2.5, 3],
    [0, 1], [-7, 1], [4, 3], [99, 3], [Infinity, 3], [-Infinity, 1],
    [Number.NaN, 1],
  ])('a bad level %s clamps to %s as clampLevel does', (raw, level) => {
    expect(fearParams(raw)).toBe(fearParams(level));
  });
  it('returns a frozen record that cannot be changed', () => {
    for (const level of [1, 2, 3, 2.7, Number.NaN]) {
      const fp = fearParams(level);
      expect(Object.isFrozen(fp)).toBe(true);
      expect(() => {
        (fp as FearParams).fogPow = 9;
      }).toThrow(TypeError);
    }
    expect(fearParams(1).fogPow).toBe(1.4);
  });
});
describe('staticBurst, cameraShake and grainFrame examples (R20.13, R20.15, R20.16; design D18)', () => {
  it('staticBurst is one rise-and-fall over BURST_MS, peak 1 at the middle, 0 outside and for a non-finite input', () => {
    expect(staticBurst(0)).toBe(0);
    expect(staticBurst(BURST_MS / 4)).toBeCloseTo(0.5, 12);
    expect(staticBurst(BURST_MS / 2)).toBeCloseTo(1, 12);
    expect(staticBurst((3 * BURST_MS) / 4)).toBeCloseTo(0.5, 12);
    expect(staticBurst(BURST_MS)).toBe(0);
    for (const e of [-50, BURST_MS + 1, 10_000, Number.NaN, Infinity, -Infinity]) expect(staticBurst(e)).toBe(0);
  });
  it('cameraShake is a bounded one-shot: 0 at 0, at and past SHAKE_MS and for a non-finite input', () => {
    const rest = { dx: 0, dy: 0 };
    expect(cameraShake(0, SHAKE_PX)).toEqual(rest);
    expect(cameraShake(SHAKE_MS, SHAKE_PX)).toEqual(rest);
    expect(cameraShake(SHAKE_MS + 100, SHAKE_PX)).toEqual(rest);
    expect(cameraShake(-10, SHAKE_PX)).toEqual(rest);
    expect(cameraShake(Number.NaN, SHAKE_PX)).toEqual(rest);
    expect(cameraShake(60, Number.NaN)).toEqual(rest);
    expect(cameraShake(60, Infinity)).toEqual(rest);
    expect(cameraShake(60, -SHAKE_PX)).toEqual(rest);
    // At the end of the attack the magnitude is amp × (1 − SHAKE_ATTACK_MS / SHAKE_MS)².
    const peak = cameraShake(SHAKE_ATTACK_MS, SHAKE_PX);
    expect(Math.hypot(peak.dx, peak.dy)).toBeCloseTo(SHAKE_PX * (1 - SHAKE_ATTACK_MS / SHAKE_MS) ** 2, 9);
    for (let e = 0; e <= SHAKE_MS; e += 5) {
      const { dx, dy } = cameraShake(e, SHAKE_PX);
      expect(Math.abs(dx)).toBeLessThanOrEqual(SHAKE_PX);
      expect(Math.abs(dy)).toBeLessThanOrEqual(SHAKE_PX);
    }
  });
  it('grainFrame advances by one at each GRAIN_FRAME_MS and gives the still frame 0 for a non-finite time', () => {
    expect([0, GRAIN_FRAME_MS - 1, GRAIN_FRAME_MS, 2 * GRAIN_FRAME_MS - 1, 2 * GRAIN_FRAME_MS].map(grainFrame)).toEqual([0, 0, 1, 1, 2]);
    for (const t of [Number.NaN, Infinity, -Infinity]) expect(grainFrame(t)).toBe(0);
    let last = grainFrame(0);
    let lastChange = 0;
    for (let t = 1; t <= 5000; t++) {
      const f = grainFrame(t);
      if (f !== last) {
        expect(f).toBe(last + 1);
        expect(t - lastChange).toBeGreaterThanOrEqual(GRAIN_FRAME_MS);
        last = f;
        lastChange = t;
      }
    }
  });
  it('fearDim is 1 at level 1, dips to 1 − flickerDepth at half a cycle, and is 1 for a non-finite input', () => {
    for (const t of [0, 123, 250, 999]) expect(fearDim(fearParams(1), t)).toBe(1);
    const l3 = fearParams(3); // flickerHz 2: one cycle every 500 ms
    expect(fearDim(l3, 0)).toBeCloseTo(1, 12);
    expect(fearDim(l3, 250)).toBeCloseTo(1 - l3.flickerDepth, 12);
    expect(fearDim(l3, 500)).toBeCloseTo(1, 12);
    const l2 = fearParams(2); // flickerHz 1
    expect(fearDim(l2, 500)).toBeCloseTo(1 - l2.flickerDepth, 12);
    for (const t of [Number.NaN, Infinity, -Infinity]) expect(fearDim(l3, t)).toBe(1);
    expect(fearDim({ ...l3, flickerHz: Number.NaN }, 250)).toBe(1);
    expect(fearDim({ ...l3, flickerDepth: 2 }, 250)).toBe(1);
    expect(fearDim(null as unknown as FearParams, 250)).toBe(1);
  });
});
describe('shadowFigure and shadowStates (R20.11, R20.12; design D18)', () => {
  /** Independent FNV-1a 32-bit oracle for the state hash of the design. */
  const fnv = (s: string): number => {
    let h = 0x811c9dc5;
    for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    return h;
  };
  const FACINGS = [0, 90, 180, 270] as const;
  it('is null at levels 1 and 2 and with motion off, for every Tower state', () => {
    const ids = Object.keys(towerWorld.nodes);
    for (const id of ids) {
      for (let visited = 1; visited <= 6; visited++) {
        for (const f of FACINGS) {
          expect(shadowFigure(id, visited, f, 1, true)).toBeNull();
          expect(shadowFigure(id, visited, f, 2, true)).toBeNull();
          expect(shadowFigure(id, visited, f, 3, false)).toBeNull();
        }
      }
    }
  });
  it('gives the known level-3 state f6_landing, 3 visited, facing 270, a left placement, the same on a repeat', () => {
    const want: ShadowPlacement = { side: 'left', xFrac: 129 / 255 };
    expect(fnv('f6_landing|3|270') % 7).toBe(0);
    expect(shadowFigure('f6_landing', 3, 270, 3, true)).toEqual(want);
    expect(shadowFigure('f6_landing', 3, 270, 3, true)).toEqual(want);
    expect(shadowFigure('f6_landing', 3, 270 + 360, 3, true)).toEqual(want);
    expect(shadowFigure('f6_landing', 3, 270, 2, true)).toBeNull();
    expect(shadowFigure('f6_landing', 3, 270, 3, false)).toBeNull();
  });
  it('shows a placement exactly for the states the hash picks, and null for the others', () => {
    let picked = 0;
    let skipped = 0;
    for (const id of Object.keys(towerWorld.nodes)) {
      for (let visited = 1; visited <= 3; visited++) {
        for (const f of FACINGS) {
          const h = fnv(`${id}|${visited}|${f}`);
          const p = shadowFigure(id, visited, f, 3, true);
          if (h % 7 === 0) {
            picked++;
            expect(p).toEqual({ side: (h >>> 16) & 1 ? 'right' : 'left', xFrac: ((h >>> 8) & 0xff) / 255 });
          } else {
            skipped++;
            expect(p).toBeNull();
          }
        }
      }
    }
    expect(picked).toBeGreaterThan(0);
    expect(skipped).toBeGreaterThan(picked);
  });
  it('shadowStates lists Tower states at level 3, each showing the figure on a side with no Doorway_Opening', () => {
    const states = shadowStates(towerWorld);
    expect(states.length).toBeGreaterThan(0);
    expect(states).toContainEqual({ nodeId: 'f6_landing', facingDeg: 270, visitedCount: 3 });
    for (const s of states) {
      const node = towerWorld.nodes[s.nodeId];
      if (!node) throw new Error(`${s.nodeId} is not a Tower node`);
      const p = shadowFigure(s.nodeId, s.visitedCount, s.facingDeg, 3, true);
      if (!p) throw new Error(`${s.nodeId} facing ${s.facingDeg} shows no figure`);
      const all = knownAt(node.id, node.exits.map((e) => e.id));
      expect(shadowBlocked(p, doorways(node, all, s.facingDeg))).toBe(false);
    }
    expect(shadowStates(null as unknown as World)).toEqual([]);
  });
});
