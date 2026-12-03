// Property tests for the pure functions of radio-visual-polish (Requirement 2.10; design "Correctness Properties").
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { fmPosition } from '../src/player/dial.ts';
import { clampLevel } from '../src/player/intensity.ts';
import {
  exitButtons,
  exitDirection,
  knownExitsStep,
  noKnownExits,
  type ExitDir,
  type KnownExits,
} from '../src/player/exits.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { initialState } from '../src/engine/step.ts';
import { soundRadar } from '../src/engine/radar.ts';
import type { RadarBlip } from '../src/engine/radar.ts';
import type { EngineEvent, GameState, Heading, Lang, Node, Vec3, World } from '../src/engine/types.ts';
import {
  BURST_COOLDOWN_MS,
  BURST_MS,
  DOOR_ALPHA,
  EDGE_BEHIND_EPS_M,
  EDGE_FRAC,
  EDGE_W_FRAC,
  FLICKER_DEPTH,
  FLICKER_MIN_PERIOD_MS,
  FOV_DEG,
  GRAIN_FRAME_MS,
  GRID_M,
  HIGHLIGHT_COLOUR,
  MARK_COLOUR,
  NEAR_M,
  PAN_MS,
  SHAKE_ATTACK_MS,
  SHAKE_MS,
  SHAKE_PX,
  SELF_M,
  SHADOW_MOD,
  STILL_TRAIL_SAMPLES,
  SWAY_PERIOD_MS,
  SWAY_PX,
  TRAIL_MS,
  TRAIL_SHARE,
  TRAIL_SPACING_MS,
  WALK_MS,
  blipToListenerPoint,
  cameraShake,
  doorwayQuad,
  doorways,
  fearDim,
  fearParams,
  flicker,
  grainFrame,
  idleSway,
  lightAlpha,
  lightRadius,
  movingIds,
  paintView,
  panDoorFade,
  panStep,
  projectPoint,
  propAnchors,
  propBox,
  propFogDepth,
  propPlacements,
  propScale,
  propShownAlpha,
  shadowFigure,
  shortestDelta,
  staticBurst,
  stillTrail,
  trailAlpha,
  trailStep,
  walkStep,
  type Doorway,
  type FearParams,
  type Light,
  type PropAnchor,
  type TrailPoint,
  type ViewContext,
  type ViewParams,
  type ViewScene,
} from '../src/player/visualizer.ts';
import { propFor } from '../src/player/props.ts';
import type { PropKind } from '../src/player/props.ts';

/** The three real worlds, parsed from story/*.json (shared by Properties 1 and 3). */
const WORLDS: World[] = ['tower', 'maze', 'booth'].map((id) => parseWorld(readFileSync(`story/${id}.json`, 'utf8')));

const RUNS = { numRuns: 200 };

// Feature: radio-visual-polish, Property 4: FM_Scale position is monotone and bounded
// **Validates: Requirements 4.3**
describe('Property 4: FM_Scale position is monotone and bounded', () => {
  // fc.double emits NaN unless noNaN is set, and fmPosition(NaN) is 0 by design (D1), which is outside "frequencies
  // in [88, 108]". NaN is covered by the unit tests in test/radio-visual.units.test.ts.
  const mhz = fc.double({ min: 88, max: 108, noNaN: true });
  const sortedPair = fc.tuple(mhz, mhz).map(([a, b]): [number, number] => (a <= b ? [a, b] : [b, a]));

  // Strict increase is checked on pairs at least MIN_GAP_MHZ apart. In doubles the quarter sine is flat next to 108:
  // inputs a few ulps apart there give the same value (a 2 million ulp walk down from 108 gives no change at all), so
  // a strict oracle on raw pairs would fail on rounding, not on the dial law. The flattest place for a 1e-6 MHz gap
  // is [108 − 1e-6, 108], where the true rise is about 1.23 × (1e-6 / 20)² ≈ 3.1e-15, 28 ulps of 1, far above the
  // rounding of one sine. Every pair, however close, must still never go down (the non-decreasing check below).
  const MIN_GAP_MHZ = 1e-6;
  const separatedPair = sortedPair.filter(([lo, hi]) => hi - lo >= MIN_GAP_MHZ);

  it('stays in [0, 1] for every frequency in [88, 108]', () => {
    fc.assert(
      fc.property(mhz, (f) => {
        const p = fmPosition(f);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
      }),
      RUNS,
    );
  });

  it('gives exactly 0 at 88 MHz and exactly 1 at 108 MHz', () => {
    expect(fmPosition(88)).toBe(0);
    expect(fmPosition(108)).toBe(1);
  });

  it('is strictly increasing for two frequencies at least 1e-6 MHz apart', () => {
    fc.assert(
      fc.property(separatedPair, ([lo, hi]) => {
        expect(fmPosition(lo)).toBeLessThan(fmPosition(hi));
      }),
      RUNS,
    );
  });

  it('never decreases for any two frequencies, even a few ulps apart', () => {
    fc.assert(
      fc.property(sortedPair, ([lo, hi]) => {
        expect(fmPosition(lo)).toBeLessThanOrEqual(fmPosition(hi));
      }),
      RUNS,
    );
  });

  it('puts 88.3, 94.7 and 101.1 at increasing, distinct positions, 94.7 above the midpoint, 101.1 in the upper part', () => {
    const [tower, maze, booth] = [88.3, 94.7, 101.1].map(fmPosition) as [number, number, number];
    expect(tower).toBeLessThan(maze);
    expect(maze).toBeLessThan(booth);
    expect(new Set([tower, maze, booth]).size).toBe(3);
    expect(maze).toBeGreaterThan(0.5);
    // "Upper part" is read as the top quarter of the track (Requirement 4.3: "near the high end").
    expect(booth).toBeGreaterThanOrEqual(0.75);
  });
});

// Feature: radio-visual-polish, Property 2: Exit_Direction is the relative heading
// **Validates: Requirements 7.5**
describe('Property 2: Exit_Direction is the relative heading', () => {
  const heading = fc.constantFrom<Heading>(0, 90, 180, 270);
  const BY_REL: Record<number, ExitDir> = { 0: 'ahead', 90: 'right', 180: 'behind', 270: 'left' };
  const QUARTER: readonly ExitDir[] = ['ahead', 'right', 'behind', 'left'];
  const rel = (h: number, f: number): number => (((h - f) % 360) + 360) % 360;

  it('maps (headingDeg − facingDeg + 360) mod 360 to ahead, right, behind, left for every Heading pair', () => {
    fc.assert(
      fc.property(heading, heading, (h, f) => {
        expect(exitDirection(h, f)).toBe(BY_REL[(h - f + 360) % 360]);
      }),
      RUNS,
    );
  });

  it("is 'behind' exactly when headingDeg === (facingDeg + 180) % 360, as main.ts's back rule", () => {
    fc.assert(
      fc.property(heading, heading, (h, f) => {
        expect(exitDirection(h, f) === 'behind').toBe(h === (f + 180) % 360);
      }),
      RUNS,
    );
  });

  // Not a Heading: snaps to the nearest quarter; an exact halfway angle goes clockwise (45° → right).
  const offGrid = fc.constantFrom(45, 30, -90, 450, 135.5, 359, 0.5, -45, 225, 720);
  const angle = fc.oneof(heading, offGrid);

  it('snaps any finite angle pair to the nearest quarter, halfway clockwise', () => {
    fc.assert(
      fc.property(angle, angle, (h, f) => {
        expect(exitDirection(h, f)).toBe(QUARTER[Math.floor((rel(h, f) + 45) / 90) % 4]);
      }),
      RUNS,
    );
  });

  it("gives 'ahead' when either angle is not finite, and never throws", () => {
    const nonFinite = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    fc.assert(
      fc.property(fc.oneof(nonFinite, angle), nonFinite, fc.boolean(), (a, bad, badFirst) => {
        const [h, f] = badFirst ? [bad, a] : [a, bad];
        expect(exitDirection(h, f)).toBe('ahead');
      }),
      RUNS,
    );
  });
});
// Feature: radio-visual-polish, Property 1: The Known_Exit set never exceeds what the Engine named, and resets on a node change
// **Validates: Requirements 7.1, 7.3, 7.4**
describe('Property 1: The Known_Exit set never exceeds what the Engine named, and resets on a node change', () => {

  /** Every exit id and node id of one world, plus the events that can be built from them. */
  const eventArb = (w: World): fc.Arbitrary<EngineEvent> => {
    const nodeIds = Object.keys(w.nodes);
    const exitIds = [...new Set(Object.values(w.nodes).flatMap((n) => n.exits.map((e) => e.id)))];
    const exitId = fc.constantFrom(...exitIds);
    const nodeId = fc.constantFrom(...nodeIds);
    const idList = fc.array(exitId, { maxLength: 5 });
    const named: fc.Arbitrary<EngineEvent>[] = [
      idList.map((ids) => ({ kind: 'offer_options', exitIds: ids })),
      exitId.map((id) => ({ kind: 'announce', text: 'x', sys: { kind: 'exit', exitId: id } })),
      idList.map((ids) => ({ kind: 'announce', text: 'x', sys: { kind: 'options', exitIds: ids } })),
    ];
    // Noise: real event kinds that name no exit, including the ones that carry ids of other sorts.
    const noise: fc.Arbitrary<EngineEvent>[] = [
      fc.constant({ kind: 'reask' }),
      fc.constant({ kind: 'show_menu' }),
      fc.constant({ kind: 'bulletin' }),
      fc.constant({ kind: 'announce', text: 'x' }),
      fc.constant({ kind: 'announce', text: 'x', sys: { kind: 'no_way' } }),
      fc.constant({ kind: 'announce', text: 'x', sys: { kind: 'no_exits' } }),
      fc.constantFrom<Heading>(0, 90, 180, 270).map((d) => ({ kind: 'set_listener', facingDeg: d })),
      fc.constantFrom<1 | 2 | 3>(1, 2, 3).map((level) => ({ kind: 'announce', text: 'x', sys: { kind: 'intensity', level } })),
      fc.constantFrom('bump', 'turn', 'locked', 'unlock').map((cue) => ({ kind: 'play_cue', cue })),
      exitId.map((ref) => ({ kind: 'play_narration', ref })),
      idList.map((candidates) => ({ kind: 'clarify', candidates })),
      exitId.map((lockId) => ({ kind: 'lock_open', lockId })),
    ];
    return fc.oneof(
      { weight: 4, arbitrary: fc.oneof(...named) },
      { weight: 2, arbitrary: nodeId.map((id): EngineEvent => ({ kind: 'set_scene', nodeId: id })) },
      { weight: 2, arbitrary: fc.oneof(...noise) },
    );
  };

  /** Oracle model: the ids named since the last set_scene to a different node, in first-named order. */
  const namedBy = (ev: EngineEvent): string[] => {
    if (ev.kind === 'offer_options') return ev.exitIds;
    if (ev.kind === 'announce' && ev.sys?.kind === 'exit') return [ev.sys.exitId];
    if (ev.kind === 'announce' && ev.sys?.kind === 'options') return ev.sys.exitIds;
    return [];
  };

  const scenario = fc
    .constantFrom(...WORLDS)
    .chain((w) => fc.tuple(fc.constant(w), fc.array(fc.array(eventArb(w), { maxLength: 6 }), { minLength: 1, maxLength: 12 })));

  it('folds to ids named since the last node change, no duplicate, first-named order, owned by the current node', () => {
    fc.assert(
      fc.property(scenario, ([w, steps]) => {
        let known: KnownExits = noKnownExits(w.id, w.startNodeId);
        let node = w.startNodeId;
        let since: string[] = []; // every id named since the last differing set_scene, repeats kept
        for (const events of steps) {
          for (const ev of events) {
            if (ev.kind === 'set_scene') {
              if (ev.nodeId !== node) { node = ev.nodeId; since = []; }
            } else since.push(...namedBy(ev));
          }
          // The player passes the Engine's current node, which is the last set_scene target (or unchanged).
          known = knownExitsStep(known, w.id, node, events);
          expect(known.worldId).toBe(w.id);
          expect(known.nodeId).toBe(node);
          expect(new Set(known.ids).size).toBe(known.ids.length);
          for (const id of known.ids) expect(since).toContain(id);
          expect(known.ids).toEqual([...new Set(since)]);
        }
      }),
      RUNS,
    );
  });

  it('starts from an empty set at the current node when the folded node is not it', () => {
    fc.assert(
      fc.property(scenario, ([w, steps]) => {
        const nodeIds = Object.keys(w.nodes);
        const events = steps.flat();
        let node = w.startNodeId;
        for (const ev of events) if (ev.kind === 'set_scene') node = ev.nodeId;
        const other = nodeIds.find((id) => id !== node);
        if (other === undefined) return;
        const known = knownExitsStep(noKnownExits(w.id, w.startNodeId), w.id, other, events);
        expect(known).toEqual({ worldId: w.id, nodeId: other, ids: [] });
      }),
      RUNS,
    );
  });
});
// GameState.facingDeg is a Heading; off-grid angles are covered by Property 2.
const facing = fc.constantFrom<Heading>(0, 90, 180, 270);
/** Shared by Properties 3 and 12. A world, one of its nodes, a folded Known_Exit set (ids of this node, of other nodes
 *  and unknown ids, no duplicate, owned by this node or by another), a facing, an unlocked list and a language. */
const exitScenario = fc.constantFrom(...WORLDS).chain((w) => {
  const nodes = Object.values(w.nodes);
  const allExitIds = [...new Set(nodes.flatMap((n) => n.exits.map((e) => e.id)))];
  const lockIds = [...new Set(nodes.flatMap((n) => n.exits.flatMap((e) => (e.requiresLock ? [e.requiresLock] : []))))];
  return fc.constantFrom(...nodes).chain((node) => {
    const own = node.exits.map((e) => e.id);
    const idPool = fc.oneof(
      { weight: 4, arbitrary: own.length > 0 ? fc.constantFrom(...own) : fc.constantFrom(...allExitIds) },
      { weight: 2, arbitrary: fc.constantFrom(...allExitIds) }, // stale ids from other nodes
      { weight: 1, arbitrary: fc.string({ maxLength: 6 }) }, // ids no node has
    );
    const others = Object.keys(w.nodes).filter((id) => id !== node.id);
    const owner = others.length > 0
      ? fc.oneof({ weight: 5, arbitrary: fc.constant(node.id) }, { weight: 1, arbitrary: fc.constantFrom(...others) })
      : fc.constant(node.id);
    const unlockedPool = fc.oneof(
      lockIds.length > 0 ? fc.constantFrom(...lockIds) : fc.string({ maxLength: 4 }),
      fc.string({ maxLength: 4 }),
    );
    return fc.record({
      w: fc.constant(w),
      node: fc.constant(node),
      known: fc
        .tuple(owner, fc.uniqueArray(idPool, { maxLength: 8 }))
        .map(([nodeId, ids]): KnownExits => ({ worldId: w.id, nodeId, ids })),
      facingDeg: facing,
      unlocked: fc.uniqueArray(unlockedPool, { maxLength: 4 }),
      lang: fc.constantFrom<Lang>('en', 'es'),
    });
  });
});
// Feature: radio-visual-polish, Property 3: Exit_Buttons show every Known_Exit of the node and nothing more
// **Validates: Requirements 7.2, 7.4, 7.8**
describe('Property 3: Exit_Buttons show every Known_Exit of the node and nothing more', () => {
  const DIR_RANK: Record<ExitDir, number> = { ahead: 0, left: 1, right: 2, behind: 3 };
  it('gives one button per Known_Exit of the node, with locked and direction by definition, sorted by direction then set order', () => {
    fc.assert(
      fc.property(exitScenario, ({ node, known, facingDeg, unlocked, lang }) => {
        const buttons = exitButtons(node, known, { facingDeg, unlocked, lang });
        if (known.nodeId !== node.id) {
          expect(buttons).toEqual([]);
          return;
        }
        const exitIds = new Set(node.exits.map((e) => e.id));
        const expected = known.ids.filter((id) => exitIds.has(id));
        const got = buttons.map((b) => b.exitId);
        expect(new Set(got).size).toBe(got.length);
        expect([...got].sort()).toEqual([...expected].sort());
        for (const b of buttons) {
          const exit = node.exits.find((e) => e.id === b.exitId);
          expect(exit).toBeDefined();
          if (!exit) return;
          expect(b.locked).toBe(typeof exit.requiresLock === 'string' && !unlocked.includes(exit.requiresLock));
          expect(b.direction).toBe(exitDirection(exit.headingDeg, facingDeg));
        }
        for (let i = 1; i < buttons.length; i++) {
          const a = buttons[i - 1]!;
          const z = buttons[i]!;
          const ra = DIR_RANK[a.direction];
          const rz = DIR_RANK[z.direction];
          expect(ra).toBeLessThanOrEqual(rz);
          if (ra === rz) expect(known.ids.indexOf(a.exitId)).toBeLessThan(known.ids.indexOf(z.exitId));
        }
      }),
      RUNS,
    );
  });
  it('gives no button when the set belongs to another node of the same world', () => {
    fc.assert(
      fc.property(exitScenario, ({ w, node, known, facingDeg, unlocked, lang }) => {
        const other = Object.keys(w.nodes).find((id) => id !== node.id);
        if (other === undefined) return;
        expect(exitButtons(node, { ...known, nodeId: other }, { facingDeg, unlocked, lang })).toEqual([]);
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 10: The View_Projection keeps left, right, ahead and depth
// **Validates: Requirements 19.8, 19.9, 19.10, 19.12**
describe('Property 10: The View_Projection keeps left, right, ahead and depth', () => {
  // Axes are bounded to ±1e4 m (well past MAX_DISTANCE_M) so the pinhole sums stay finite; unbounded doubles overflow
  // to Infinity, which projectPoint maps to null by design (covered by the unit tests, task 24.9).
  const SPAN_M = 1e4;
  const axis = fc.double({ min: -SPAN_M, max: SPAN_M, noNaN: true });
  const point = fc.record({ x: axis, y: axis, z: axis });
  // Sway stays inside the Idle_Sway amplitude, so a screen offset from x is not lost to rounding against it.
  const sway = fc.double({ min: -3, max: 3, noNaN: true });
  const view = fc
    .record({ width: fc.integer({ min: 1, max: 4000 }), height: fc.integer({ min: 1, max: 4000 }), swayX: sway, swayY: sway })
    .map((v): ViewParams => ({ ...v, fovDeg: FOV_DEG, yawOffsetDeg: 0 }));
  // A point in front of the camera: depth −z in [NEAR_M, SPAN_M].
  const ahead = fc.double({ min: NEAR_M, max: SPAN_M, noNaN: true }).map((depth) => -depth);
  // |x| ≥ 1e-3 m keeps the screen offset f·x/depth ≥ 0.5 · 1e-7 px, far above one ulp of a 4000 px coordinate.
  const side = fc.double({ min: 1e-3, max: SPAN_M, noNaN: true });

  it('returns null exactly when −z < NEAR_M (yawOffsetDeg 0)', () => {
    const z = fc.oneof(axis, fc.constantFrom(-NEAR_M, -0.0999999, -0.1000001, 0, -0));
    fc.assert(
      fc.property(fc.record({ x: axis, y: axis, z }), view, (p, v) => {
        const r = projectPoint(p, v);
        expect(r === null).toBe(-p.z < NEAR_M);
      }),
      RUNS,
    );
  });

  it('puts x = 0 on the centre line, x < 0 left of it and x > 0 right of it', () => {
    fc.assert(
      fc.property(side, axis, ahead, view, fc.constantFrom(-1, 0, 1), (ax, y, z, v, sign) => {
        const r = projectPoint({ x: sign * ax, y, z }, v);
        expect(r).not.toBeNull();
        const centre = v.width / 2 + v.swayX;
        if (sign === 0) expect(r!.x).toBe(centre);
        else if (sign < 0) expect(r!.x).toBeLessThan(centre);
        else expect(r!.x).toBeGreaterThan(centre);
      }),
      RUNS,
    );
  });

  it('gives a strictly smaller size to the farther of two points on the same ray', () => {
    // Directions with depth in [NEAR_M, 100] and a factor in [1.001, 100] keep the farther point inside SPAN_M.
    const near = fc.record({
      x: fc.double({ min: -100, max: 100, noNaN: true }),
      y: fc.double({ min: -100, max: 100, noNaN: true }),
      z: fc.double({ min: NEAR_M, max: 100, noNaN: true }).map((d) => -d),
    });
    const factor = fc.double({ min: 1.001, max: 100, noNaN: true });
    fc.assert(
      fc.property(near, factor, view, (p, k, v) => {
        const a = projectPoint(p, v);
        const b = projectPoint({ x: p.x * k, y: p.y * k, z: p.z * k }, v);
        expect(a).not.toBeNull();
        expect(b).not.toBeNull();
        expect(b!.size).toBeLessThan(a!.size);
      }),
      RUNS,
    );
  });

  it('for any yawOffsetDeg, equals pre-rotating the point and projecting with offset 0 (within 1e-9)', () => {
    const yaw = fc.double({ min: -720, max: 720, noNaN: true });
    fc.assert(
      fc.property(point, view, yaw, (p, v, yawOffsetDeg) => {
        const d = (yawOffsetDeg * Math.PI) / 180;
        const rotated: Vec3 = { x: p.x * Math.cos(d) + p.z * Math.sin(d), y: p.y, z: -p.x * Math.sin(d) + p.z * Math.cos(d) };
        const got = projectPoint(p, { ...v, yawOffsetDeg });
        const want = projectPoint(rotated, v);
        expect(got === null).toBe(want === null);
        if (got !== null && want !== null) {
          for (const key of ['x', 'y', 'size', 'depth'] as const) {
            expect(Math.abs(got[key] - want[key])).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(want[key])));
          }
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 11: A Blip's Listener_Space point round-trips to its azimuth, elevation and distance
/** **Validates: Requirements 19.8** */
describe("Property 11: A Blip's Listener_Space point round-trips to its azimuth, elevation and distance", () => {
  const RAD = 180 / Math.PI;
  /** Signed difference of two angles in degrees, folded into [-180, 180), so 180 and -180 compare equal. */
  const angleDiff = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;
  // Poles (elevation ±90) and the origin (distance 0) are excluded: azimuth is undefined there.
  const blip = fc.record({
    azimuthDeg: fc.double({ min: -180, max: 180, minExcluded: true, noNaN: true }),
    elevationDeg: fc.double({ min: -89, max: 89, minExcluded: true, maxExcluded: true, noNaN: true }),
    distance: fc.double({ min: 0.01, max: 50, minExcluded: true, noNaN: true }),
  });

  it('atan2(x, -z), atan2(y, hypot(x, z)) and hypot(x, y, z) give back the inputs within 1e-9', () => {
    fc.assert(
      fc.property(blip, (b) => {
        const p = blipToListenerPoint(b);
        expect(p).not.toBeNull();
        if (p === null) return;
        const az = Math.atan2(p.x, -p.z) * RAD;
        const el = Math.atan2(p.y, Math.hypot(p.x, p.z)) * RAD;
        const dist = Math.hypot(p.x, p.y, p.z);
        expect(Math.abs(angleDiff(az, b.azimuthDeg))).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(el - b.elevationDeg)).toBeLessThanOrEqual(1e-9);
        expect(Math.abs(dist - b.distance)).toBeLessThanOrEqual(1e-9);
      }),
      RUNS,
    );
  });
});
// Feature: radio-visual-polish, Property 12: Doorway_Frames follow the Known_Exits and Exit_Direction
// **Validates: Requirements 19.5, 19.6, 19.7, 7.2, 7.5**
describe('Property 12: Doorway_Frames follow the Known_Exits and Exit_Direction', () => {
  const DIR_RANK: Record<ExitDir, number> = { ahead: 0, left: 1, right: 2, behind: 3 };
  // Integer view sizes with offset 0 and no sway, so the centre line is exactly width / 2.
  const view = fc
    .record({ width: fc.integer({ min: 1, max: 4000 }), height: fc.integer({ min: 1, max: 4000 }) })
    .map((v): ViewParams => ({ ...v, fovDeg: FOV_DEG, yawOffsetDeg: 0, swayX: 0, swayY: 0 }));
  /** The same node with every exit's lock flipped: a locked exit loses requiresLock, an open one gains one. */
  const flipLocks = (node: Node): Node => ({
    ...node,
    exits: node.exits.map((e) => {
      if (e.requiresLock === undefined) return { ...e, requiresLock: 'made-up-lock' };
      const open = { ...e };
      delete open.requiresLock;
      return open;
    }),
  });
  /** Screen x of the centre of a Doorway_Frame (mean of its four corners), or null for no quad. */
  const centreX = (d: Doorway, v: ViewParams): number | null => {
    const q = doorwayQuad(d);
    if (q === null) return null;
    const c: Vec3 = {
      x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4,
      y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4,
      z: (q[0].z + q[1].z + q[2].z + q[3].z) / 4,
    };
    const p = projectPoint(c, v);
    return p === null ? null : p.x;
  };
  it('gives one doorway per Known_Exit of the node (none for another node), dir by Exit_Direction, slots 0..of−1', () => {
    fc.assert(
      fc.property(exitScenario, ({ node, known, facingDeg }) => {
        const doors = doorways(node, known, facingDeg);
        if (known.nodeId !== node.id) {
          expect(doors).toEqual([]);
          return;
        }
        const exitIds = new Set(node.exits.map((e) => e.id));
        const expected = known.ids.filter((id) => exitIds.has(id));
        const got = doors.map((d) => d.exitId);
        expect(new Set(got).size).toBe(got.length);
        expect([...got].sort()).toEqual([...expected].sort());
        for (const d of doors) {
          // No lock-dependent field: a Doorway carries exactly exitId, dir, slot and of.
          expect(Object.keys(d).sort()).toEqual(['dir', 'exitId', 'of', 'slot']);
          const exit = node.exits.find((e) => e.id === d.exitId);
          expect(exit).toBeDefined();
          if (!exit) return;
          expect(d.dir).toBe(exitDirection(exit.headingDeg, facingDeg));
        }
        for (const dir of ['ahead', 'left', 'right', 'behind'] as const) {
          const same = doors.filter((d) => d.dir === dir);
          same.forEach((d, i) => {
            expect(d.slot).toBe(i);
            expect(d.of).toBe(same.length);
          });
        }
        for (let i = 1; i < doors.length; i++) {
          const a = doors[i - 1]!;
          const z = doors[i]!;
          expect(DIR_RANK[a.dir]).toBeLessThanOrEqual(DIR_RANK[z.dir]);
          if (a.dir === z.dir) expect(known.ids.indexOf(a.exitId)).toBeLessThan(known.ids.indexOf(z.exitId));
        }
        // The behind marker comes from the doorways: it shows exactly when a Known_Exit of the node is behind.
        const behindIds = expected.filter((id) => {
          const e = node.exits.find((x) => x.id === id);
          return e !== undefined && exitDirection(e.headingDeg, facingDeg) === 'behind';
        });
        expect(doors.some((d) => d.dir === 'behind')).toBe(behindIds.length > 0);
      }),
      RUNS,
    );
  });
  it('gives the same doorways whether an exit is locked or not', () => {
    fc.assert(
      fc.property(exitScenario, ({ node, known, facingDeg }) => {
        expect(doorways(flipLocks(node), known, facingDeg)).toEqual(doorways(node, known, facingDeg));
      }),
      RUNS,
    );
  });
  it('gives no doorway and no behind marker when the set belongs to another node of the same world', () => {
    fc.assert(
      fc.property(exitScenario, ({ w, node, known, facingDeg }) => {
        const other = Object.keys(w.nodes).find((id) => id !== node.id);
        if (other === undefined) return;
        expect(doorways(node, { ...known, nodeId: other }, facingDeg)).toEqual([]);
      }),
      RUNS,
    );
  });
  it('with offset 0 puts left frames left, right frames right, one ahead on the centre line, several in slot order and symmetric', () => {
    fc.assert(
      fc.property(exitScenario, view, ({ node, known, facingDeg }, v) => {
        const doors = doorways(node, known, facingDeg);
        const mid = v.width / 2;
        for (const d of doors) {
          const x = centreX(d, v);
          if (d.dir === 'behind') {
            expect(doorwayQuad(d)).toBeNull();
            continue;
          }
          expect(x).not.toBeNull();
          if (x === null) return;
          if (d.dir === 'left') expect(x).toBeLessThan(mid);
          if (d.dir === 'right') expect(x).toBeGreaterThan(mid);
          if (d.dir === 'ahead' && d.of === 1) expect(x).toBe(mid);
        }
        const ahead = doors.filter((d) => d.dir === 'ahead');
        const xs = ahead.map((d) => centreX(d, v) ?? Number.NaN);
        for (let i = 1; i < xs.length; i++) expect(xs[i - 1]!).toBeLessThan(xs[i]!);
        for (let i = 0; i < xs.length; i++) {
          expect(Math.abs(xs[i]! - mid + (xs[xs.length - 1 - i]! - mid))).toBeLessThanOrEqual(1e-9 * Math.max(1, v.width));
        }
      }),
      RUNS,
    );
  });
  // On the real Stations every node has at most one exit per direction (checked 2 Dec 2026), so the several-ahead
  // and deeper-slot geometry is also checked on Doorway models with of in 1..6.
  it('for any slot count, ahead frames run left to right in slot order, symmetric, and side frames keep their side', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 6 }), view, (of, v) => {
        const mid = v.width / 2;
        const xs = Array.from({ length: of }, (_, slot) => centreX({ exitId: 'a', dir: 'ahead', slot, of }, v));
        for (const x of xs) expect(x).not.toBeNull();
        for (let i = 1; i < of; i++) expect(xs[i - 1]!).toBeLessThan(xs[i]!);
        for (let i = 0; i < of; i++) {
          expect(Math.abs(xs[i]! - mid + (xs[of - 1 - i]! - mid))).toBeLessThanOrEqual(1e-9 * Math.max(1, v.width));
        }
        for (let slot = 0; slot < of; slot++) {
          expect(centreX({ exitId: 'l', dir: 'left', slot, of }, v)!).toBeLessThan(mid);
          expect(centreX({ exitId: 'r', dir: 'right', slot, of }, v)!).toBeGreaterThan(mid);
          expect(doorwayQuad({ exitId: 'b', dir: 'behind', slot, of })).toBeNull();
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 13: Pan, Walk_Motion, Idle_Sway and Light_Flicker are bounded and slower than the Flash limit
/** Signs of the non-zero steps of a sampled curve (equal neighbours are skipped, so a flat top is one extremum). */
function stepSigns(vs: number[]): number[] {
  const signs: number[] = [];
  for (let i = 1; i < vs.length; i++) {
    const d = (vs[i] as number) - (vs[i - 1] as number);
    if (d !== 0) signs.push(Math.sign(d));
  }
  return signs;
}
/** Number of direction changes (local extrema) of a sampled curve. */
function extrema(vs: number[]): number {
  const s = stepSigns(vs);
  let n = 0;
  for (let i = 1; i < s.length; i++) if (s[i] !== s[i - 1]) n++;
  return n;
}
/** Number of local minima (a fall followed by a rise) of a sampled curve. */
function minima(vs: number[]): number {
  const s = stepSigns(vs);
  let n = 0;
  for (let i = 1; i < s.length; i++) if ((s[i - 1] as number) < 0 && (s[i] as number) > 0) n++;
  return n;
}
/** Samples every 10 ms from t0 for `spanMs` (both ends included). */
function sampleTimes(t0: number, spanMs: number): number[] {
  return Array.from({ length: spanMs / 10 + 1 }, (_, i) => t0 + i * 10);
}

/** **Validates: Requirements 19.12, 19.13, 19.14, 19.15** */
describe('Property 13: Pan, Walk_Motion, Idle_Sway and Light_Flicker are bounded and slower than the Flash limit', () => {
  const anyDouble = fc.double(); // includes negative, ±0, NaN and ±Infinity
  const angle = fc.double({ min: -1e6, max: 1e6, noNaN: true });
  const elapsed = fc.double({ min: -1000, max: 2000, noNaN: true });
  const EPS = 1e-6;

  it('shortestDelta is in (−180, 180] for every input, and 0 for a non-finite one', () => {
    fc.assert(
      fc.property(anyDouble, anyDouble, (a, b) => {
        const d = shortestDelta(a, b);
        expect(d).toBeGreaterThan(-180);
        expect(d).toBeLessThanOrEqual(180);
        if (!Number.isFinite(a) || !Number.isFinite(b)) expect(d).toBe(0);
      }),
      RUNS,
    );
  });

  it('a Pan stays on the short arc, moves monotonically, has no jump, and ends in 400 ± 50 ms', () => {
    expect(Math.abs(PAN_MS - 400)).toBeLessThanOrEqual(50);
    fc.assert(
      fc.property(angle, angle, elapsed, elapsed, (fromDeg, toDeg, e1, e2) => {
        const pan = { fromDeg, toDeg };
        const delta = shortestDelta(fromDeg, toDeg);
        expect(Math.abs(delta)).toBeLessThanOrEqual(180);
        const [lo, hi] = e1 <= e2 ? [e1, e2] : [e2, e1];
        const v1 = panStep(pan, lo);
        const v2 = panStep(pan, hi);
        // Short arc: during the Pan the offset from fromDeg lies between 0 and delta.
        for (const [e, v] of [[lo, v1], [hi, v2]] as const) {
          if (e < PAN_MS) {
            const off = (v - fromDeg) * Math.sign(delta || 1);
            expect(off).toBeGreaterThanOrEqual(-EPS);
            expect(off).toBeLessThanOrEqual(Math.abs(delta) + EPS);
          } else {
            expect(v).toBe(toDeg); // ended exactly on the target from PAN_MS on
          }
        }
        // Monotone toward the target while the Pan runs.
        if (hi < PAN_MS) expect((v2 - v1) * Math.sign(delta || 1)).toBeGreaterThanOrEqual(-EPS);
        // Monotone toward the target across the end too, compared modulo 360.
        const remaining = (v: number): number => Math.abs(shortestDelta(v, toDeg));
        expect(remaining(v2)).toBeLessThanOrEqual(remaining(v1) + EPS);
        // Ends within 400 ± 50 ms: on target at 450 ms, still moving at 350 ms when the turn is at least 1°.
        expect(remaining(panStep(pan, PAN_MS + 50))).toBeLessThanOrEqual(EPS);
        if (Math.abs(delta) >= 1) expect(remaining(panStep(pan, PAN_MS - 50))).toBeGreaterThan(0);
        // No jump: 1 ms apart, anywhere (the end included), the shown angle moves at most 0.7° (max slope 0.675°/ms).
        expect(Math.abs(shortestDelta(panStep(pan, lo), panStep(pan, lo + 1)))).toBeLessThanOrEqual(0.7);
        expect(Math.abs(shortestDelta(panStep(pan, PAN_MS - 0.5), panStep(pan, PAN_MS)))).toBeLessThanOrEqual(0.7);
      }),
      RUNS,
    );
  });

  it('panStep rests on toDeg for a non-finite elapsed or fromDeg, and starts on fromDeg for a negative elapsed', () => {
    const bad = fc.constantFrom(Number.NaN, Infinity, -Infinity);
    fc.assert(
      fc.property(angle, angle, bad, fc.double({ min: -1e9, max: 0, noNaN: true }), (fromDeg, toDeg, b, neg) => {
        expect(panStep({ fromDeg, toDeg }, b)).toBe(toDeg);
        expect(panStep({ fromDeg: b, toDeg }, 100)).toBe(toDeg);
        expect(panStep({ fromDeg, toDeg: b }, 100)).toBe(fromDeg);
        expect(panStep({ fromDeg, toDeg }, neg)).toBeCloseTo(fromDeg, 9);
      }),
      RUNS,
    );
  });

  it('a Walk_Motion is bounded, never fades back, continues from startT and completes in 600 ± 50 ms', () => {
    expect(Math.abs(WALK_MS - 600)).toBeLessThanOrEqual(50);
    fc.assert(
      fc.property(anyDouble, anyDouble, anyDouble, (startT, a, b) => {
        const walk = { startT };
        for (const e of [a, b]) {
          const w = walkStep(walk, e);
          expect(w.gridShiftM).toBeGreaterThanOrEqual(0);
          expect(w.gridShiftM).toBeLessThanOrEqual(GRID_M);
          expect(w.placeAlpha).toBeGreaterThanOrEqual(0);
          expect(w.placeAlpha).toBeLessThanOrEqual(1);
          if (!Number.isFinite(e)) expect(w).toEqual({ t: 1, gridShiftM: GRID_M, placeAlpha: 1 });
        }
        const at0 = walkStep(walk, 0);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          const w1 = walkStep(walk, lo);
          const w2 = walkStep(walk, hi);
          expect(w2.placeAlpha).toBeGreaterThanOrEqual(w1.placeAlpha);
          expect(w2.gridShiftM).toBeGreaterThanOrEqual(w1.gridShiftM);
          expect(w1.placeAlpha).toBeGreaterThanOrEqual(at0.placeAlpha);
          expect(w1.gridShiftM).toBeGreaterThanOrEqual(at0.gridShiftM);
        }
        // From any start the walk is complete by WALK_MS; from a standing start it is not complete at 550 ms.
        expect(walkStep(walk, WALK_MS).placeAlpha).toBe(1);
        expect(walkStep(walk, WALK_MS + 50)).toEqual({ t: 1, gridShiftM: GRID_M, placeAlpha: 1 });
      }),
      RUNS,
    );
    expect(walkStep({ startT: 0 }, WALK_MS - 50).placeAlpha).toBeLessThan(1);
    expect(walkStep({ startT: 0 }, 0).placeAlpha).toBe(0);
  });

  it('a Walk_Motion fade sampled every 10 ms is monotone non-decreasing (one one-way fade, no Flash)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: -500, max: 1000, noNaN: true }), (startT, t0) => {
        const fades = sampleTimes(t0, 1000).map((e) => walkStep({ startT }, e).placeAlpha);
        for (let i = 1; i < fades.length; i++) expect(fades[i]).toBeGreaterThanOrEqual(fades[i - 1] as number);
      }),
      RUNS,
    );
  });

  it('Idle_Sway stays within the amplitude (≤ 4 px at SWAY_PX), repeats every SWAY_PERIOD_MS, and is slower than 3 s', () => {
    expect(SWAY_PX).toBeLessThanOrEqual(4);
    expect(SWAY_PERIOD_MS).toBeGreaterThanOrEqual(3000);
    const amp = fc.double({ min: 0, max: 8, noNaN: true });
    fc.assert(
      fc.property(anyDouble, amp, fc.double({ min: -1e9, max: 1e9, noNaN: true }), (t, a, tw) => {
        const s = idleSway(t, a);
        expect(Number.isFinite(s.dx) && Number.isFinite(s.dy)).toBe(true);
        expect(Math.abs(s.dx)).toBeLessThanOrEqual(a);
        expect(Math.abs(s.dy)).toBeLessThanOrEqual(a);
        const p = idleSway(t, SWAY_PX);
        expect(Math.abs(p.dx)).toBeLessThanOrEqual(4);
        expect(Math.abs(p.dy)).toBeLessThanOrEqual(4);
        if (!Number.isFinite(t)) expect(s).toEqual({ dx: 0, dy: 0 });
        // Periodic with SWAY_PERIOD_MS.
        const q = idleSway(tw + SWAY_PERIOD_MS, a);
        const r = idleSway(tw, a);
        expect(Math.abs(q.dx - r.dx)).toBeLessThanOrEqual(1e-6);
        expect(Math.abs(q.dy - r.dy)).toBeLessThanOrEqual(1e-6);
        // Period at least 3 s per axis: inside any 1490 ms window each axis turns at most once (half-period ≥ 1.49 s).
        const sw = sampleTimes(tw, 1490).map((x) => idleSway(x, SWAY_PX));
        expect(extrema(sw.map((v) => v.dx))).toBeLessThanOrEqual(1);
        expect(extrema(sw.map((v) => v.dy))).toBeLessThanOrEqual(1);
      }),
      RUNS,
    );
    fc.assert(
      fc.property(anyDouble, fc.double({ max: 0, noNaN: true }), fc.constantFrom(Number.NaN, Infinity, -Infinity), (t, neg, bad) => {
        expect(Math.abs(idleSway(t, neg).dx) + Math.abs(idleSway(t, neg).dy)).toBe(0);
        expect(idleSway(t, bad)).toEqual({ dx: 0, dy: 0 });
      }),
      RUNS,
    );
  });

  it('Light_Flicker stays in [1 − 0.15, 1] and over any 1 s window has at most one minimum and two turns', () => {
    expect(FLICKER_DEPTH).toBeLessThanOrEqual(0.15);
    expect(FLICKER_MIN_PERIOD_MS).toBeGreaterThanOrEqual(1500);
    fc.assert(
      fc.property(fc.string(), anyDouble, anyDouble, (id, t, t0) => {
        const f = flicker(id, t);
        expect(f).toBeGreaterThanOrEqual(1 - FLICKER_DEPTH);
        expect(f).toBeGreaterThanOrEqual(1 - 0.15);
        expect(f).toBeLessThanOrEqual(1);
        if (!Number.isFinite(t)) expect(f).toBe(1);
        const window = sampleTimes(t0, 1000).map((x) => flicker(id, x));
        expect(minima(window)).toBeLessThanOrEqual(1);
        expect(extrema(window)).toBeLessThanOrEqual(2); // under 3 direction changes per second
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 8: The Trail only fades and never flashes
// **Validates: Requirements 19.11, 19.15, 9.8**
describe('Property 8: The Trail only fades and never flashes', () => {
  const TRAIL_IDS = ['s1', 's2', 's3', 's4'] as const;
  const coord = fc.double({ min: -20, max: 20, noNaN: true });
  const point: fc.Arbitrary<Vec3> = fc.record({ x: coord, y: coord, z: coord });
  const unitAlpha = fc.double({ min: 0, max: 1, noNaN: true });
  /** Frame intervals: mostly 1..100 ms, sometimes negative (−0 included) or non-finite. */
  const dtMs = fc.oneof(
    { weight: 8, arbitrary: fc.integer({ min: 1, max: 100 }) },
    { weight: 1, arbitrary: fc.double({ max: 0, noNaN: true }) },
    { weight: 1, arbitrary: fc.constantFrom(Number.NaN, Infinity, -Infinity) },
  );
  /** One frame: Blips with a moving flag; `lit` says whether the Blip also has a Sound_Light this frame, so some
   *  moving ids have no light and some lights are not moving. */
  const frame = fc.uniqueArray(
    fc.record({ id: fc.constantFrom(...TRAIL_IDS), moving: fc.boolean(), lit: fc.boolean(), alpha: unitAlpha, p: point }),
    { selector: (b) => b.id, maxLength: TRAIL_IDS.length },
  );
  const toBlip = (b: { id: string; moving: boolean }): RadarBlip =>
    ({ id: b.id, soundRef: 'x', azimuthDeg: 0, elevationDeg: 0, distance: 1, gain: 1, moving: b.moving });
  const toLight = (b: { id: string; moving: boolean; alpha: number; p: Vec3 }): Light =>
    ({ id: b.id, p: b.p, distance: Math.hypot(b.p.x, b.p.y, b.p.z), alpha: b.alpha, moving: b.moving });

  it('over any frame sequence: alpha in [0,1] and non-increasing with age, no point at TRAIL_MS, no dropped point returns, births dimmer than their moving light', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ blips: frame, dt: dtMs }), { minLength: 1, maxLength: 40 }), (steps) => {
        let trail: TrailPoint[] = [];
        let keys: string[] = []; // id@birth-step, parallel to trail
        const dropped = new Set<string>();
        steps.forEach(({ blips, dt }, s) => {
          const moving = movingIds(blips.map(toBlip));
          for (const id of moving) expect(blips.some((b) => b.id === id && b.moving)).toBe(true);
          const lights = blips.filter((b) => b.lit).map(toLight);
          const next = trailStep(trail, lights, moving, dt);
          const dtEff = Number.isFinite(dt) && dt > 0 ? dt : 0;

          // Survivors: exactly the previous points younger than TRAIL_MS after ageing, in their order, unchanged
          // except for the age, and never brighter than a frame before.
          const kept = trail.map((_, i) => i).filter((i) => (trail[i] as TrailPoint).ageMs + dtEff < TRAIL_MS);
          expect(next.length).toBeGreaterThanOrEqual(kept.length);
          const nextKeys: string[] = [];
          kept.forEach((i, j) => {
            const was = trail[i] as TrailPoint;
            const now = next[j] as TrailPoint;
            expect(now.id).toBe(was.id);
            expect(now.p).toEqual(was.p);
            expect(now.alpha0).toBe(was.alpha0);
            expect(now.ageMs).toBe(was.ageMs + dtEff);
            expect(trailAlpha(now)).toBeLessThanOrEqual(trailAlpha(was));
            nextKeys.push(keys[i] as string);
          });
          trail.forEach((_, i) => { if (!kept.includes(i)) dropped.add(keys[i] as string); });

          // Births: age 0, only for a lit id in `moving` with no surviving point younger than TRAIL_SPACING_MS,
          // at the light's point, born at TRAIL_SHARE of its alpha (so dimmer than the light whenever it is lit).
          const youngest = new Map<string, number>();
          for (const j of kept.keys()) {
            const q = next[j] as TrailPoint;
            youngest.set(q.id, Math.min(youngest.get(q.id) ?? Infinity, q.ageMs));
          }
          const born = next.slice(kept.length);
          expect(new Set(born.map((q) => q.id)).size).toBe(born.length);
          for (const q of born) {
            expect(q.ageMs).toBe(0);
            expect(moving.has(q.id)).toBe(true);
            const light = lights.find((l) => l.id === q.id) as Light;
            expect(light).toBeDefined();
            expect(q.p).toEqual(light.p);
            expect(q.alpha0).toBe(light.alpha * TRAIL_SHARE);
            expect(q.alpha0).toBeLessThanOrEqual(light.alpha);
            if (light.alpha > 0) expect(q.alpha0).toBeLessThan(light.alpha);
            expect((youngest.get(q.id) ?? Infinity) >= TRAIL_SPACING_MS).toBe(true);
            nextKeys.push(`${q.id}@${s}`);
          }
          // Every lit moving light with no young point does get one (the Trail keeps up with it).
          for (const l of lights) {
            if (moving.has(l.id) && (youngest.get(l.id) ?? Infinity) >= TRAIL_SPACING_MS) {
              expect(born.some((q) => q.id === l.id)).toBe(true);
            }
          }

          for (const q of next) {
            expect(q.ageMs).toBeGreaterThanOrEqual(0);
            expect(q.ageMs).toBeLessThan(TRAIL_MS);
            const a = trailAlpha(q);
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(1);
          }
          for (const k of nextKeys) expect(dropped.has(k)).toBe(false);
          trail = next;
          keys = nextKeys;
        });
      }),
      RUNS,
    );
  });

  it('trailAlpha is in [0,1], non-increasing in age, 0 from TRAIL_MS and for a non-finite age; trailStep drops a non-finite age', () => {
    const anyNum = fc.double();
    fc.assert(
      fc.property(fc.string(), point, anyNum, anyNum, anyNum, dtMs, (id, p, age, age2, alpha0, dt) => {
        const q: TrailPoint = { id, p, ageMs: age, alpha0 };
        const a = trailAlpha(q);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThanOrEqual(1);
        if (!Number.isFinite(age) || age >= TRAIL_MS) expect(a).toBe(0);
        if (Number.isFinite(age) && Number.isFinite(age2)) {
          const [lo, hi] = age <= age2 ? [age, age2] : [age2, age];
          expect(trailAlpha({ ...q, ageMs: hi })).toBeLessThanOrEqual(trailAlpha({ ...q, ageMs: lo }));
        }
        const out = trailStep([q], [], new Set(), dt);
        const dtEff = Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (!Number.isFinite(age) || Math.max(0, age) + dtEff >= TRAIL_MS) {
          expect(out).toEqual([]);
        } else {
          expect(out).toHaveLength(1);
          expect((out[0] as TrailPoint).ageMs).toBe(Math.max(0, age) + dtEff);
          expect(trailAlpha(out[0] as TrailPoint)).toBeLessThanOrEqual(1);
        }
      }),
      RUNS,
    );
  });

  it('stillTrail gives only moving ids, at sample ages below TRAIL_MS, born dimmer than their light', () => {
    const sample = fc.uniqueArray(
      fc.record({ id: fc.constantFrom(...TRAIL_IDS), moving: fc.boolean(), alpha: unitAlpha, p: point }),
      { selector: (b) => b.id, maxLength: TRAIL_IDS.length },
    );
    fc.assert(
      fc.property(fc.array(sample, { maxLength: STILL_TRAIL_SAMPLES + 4 }), fc.subarray([...TRAIL_IDS]), (raw, movingList) => {
        const samples = raw.map((s) => s.map(toLight));
        const moving = new Set<string>(movingList);
        const out = stillTrail(samples, moving);
        let expected = 0;
        samples.forEach((s, k) => {
          if ((k + 1) * TRAIL_SPACING_MS < TRAIL_MS) expected += s.filter((l) => moving.has(l.id)).length;
        });
        expect(out).toHaveLength(expected);
        for (const q of out) {
          expect(moving.has(q.id)).toBe(true);
          expect(q.ageMs).toBeLessThan(TRAIL_MS);
          expect(q.ageMs % TRAIL_SPACING_MS).toBe(0);
          const k = q.ageMs / TRAIL_SPACING_MS - 1;
          const light = (samples[k] as Light[]).find((l) => l.id === q.id) as Light;
          expect(q.p).toEqual(light.p);
          expect(q.alpha0).toBeLessThanOrEqual(light.alpha);
          if (light.alpha > 0) expect(q.alpha0).toBeLessThan(light.alpha);
          const a = trailAlpha(q);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(a).toBeLessThanOrEqual(1);
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 14: Sound_Lights grow and brighten with nearness and gain, and the painter stays bounded
// **Validates: Requirements 19.9, 19.15, 9.8**
describe('Property 14: Sound_Lights grow and brighten with nearness and gain, and the painter stays bounded', () => {
  type Call = [string, ...unknown[]];
  /** A recording fake of every member of ViewContext: property writes and method calls go into `calls`, in order. */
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
  const paint = (w: number, h: number, scene: ViewScene): RecordingContext => {
    const g = new RecordingContext();
    paintView(g, w, h, scene);
    return g;
  };

  const anyDouble = fc.double();
  const unit = fc.double({ min: 0, max: 1, noNaN: true });
  const coord = fc.oneof(
    { weight: 9, arbitrary: fc.double({ min: -20, max: 20, noNaN: true }) },
    { weight: 1, arbitrary: anyDouble },
  );
  const point: fc.Arbitrary<Vec3> = fc.record({ x: coord, y: coord, z: coord });
  const side = fc.integer({ min: 1, max: 2000 });
  const view: fc.Arbitrary<ViewParams> = fc.record({
    width: side,
    height: side,
    fovDeg: fc.oneof(fc.double({ min: 1, max: 179, noNaN: true }), anyDouble),
    yawOffsetDeg: fc.oneof(fc.double({ min: -180, max: 180, noNaN: true }), anyDouble),
    swayX: fc.oneof(fc.double({ min: -SWAY_PX, max: SWAY_PX, noNaN: true }), anyDouble),
    swayY: fc.oneof(fc.double({ min: -SWAY_PX, max: SWAY_PX, noNaN: true }), anyDouble),
  });
  const doorway: fc.Arbitrary<Doorway> = fc.record({
    exitId: fc.string({ maxLength: 6 }),
    dir: fc.constantFrom<ExitDir>('ahead', 'left', 'right', 'behind'),
    slot: fc.integer({ min: 0, max: 5 }),
    of: fc.integer({ min: 1, max: 6 }),
  });
  const light: fc.Arbitrary<Light> = fc.record({
    id: fc.string({ maxLength: 6 }),
    p: point,
    distance: anyDouble,
    alpha: fc.oneof({ weight: 4, arbitrary: unit }, { weight: 1, arbitrary: anyDouble }),
    moving: fc.boolean(),
  });
  const trailPoint: fc.Arbitrary<TrailPoint> = fc.record({
    id: fc.string({ maxLength: 6 }),
    p: point,
    ageMs: fc.oneof({ weight: 4, arbitrary: fc.double({ min: 0, max: TRAIL_MS * 1.2, noNaN: true }) }, { weight: 1, arbitrary: anyDouble }),
    alpha0: fc.oneof({ weight: 4, arbitrary: unit }, { weight: 1, arbitrary: anyDouble }),
  });
  const scene: fc.Arbitrary<ViewScene> = fc.record({
    view,
    gridShiftM: fc.oneof(fc.double({ min: 0, max: GRID_M, noNaN: true }), anyDouble),
    placeAlpha: fc.oneof({ weight: 4, arbitrary: unit }, { weight: 1, arbitrary: anyDouble }),
    doorways: fc.array(doorway, { maxLength: 6 }),
    lights: fc.array(light, { maxLength: 8 }),
    trail: fc.array(trailPoint, { maxLength: 8 }),
    flickerAt: fc.option(anyDouble, { nil: null }),
  }).chain((sc) =>
    // The Pan cross-fade fields (design D14) are optional: sometimes absent, sometimes any value.
    fc.record({
      doorFade: fc.option(fc.oneof(unit, anyDouble), { nil: undefined }),
      old: fc.option(
        fc.record({
          doorways: fc.array(doorway, { maxLength: 6 }),
          yawOffsetDeg: fc.oneof(fc.double({ min: -180, max: 180, noNaN: true }), anyDouble),
          fade: fc.oneof(unit, anyDouble),
        }),
        { nil: undefined },
      ),
    }).map(({ doorFade, old }): ViewScene => ({
      ...sc,
      ...(doorFade === undefined ? {} : { doorFade }),
      ...(old === undefined ? {} : { oldDoorways: old }),
    })),
  );
  /** Canvas sizes: mostly real, sometimes zero, negative or non-finite. */
  const canvasSide = fc.oneof(
    { weight: 6, arbitrary: side },
    { weight: 1, arbitrary: fc.constantFrom(0, -0, -5, Number.NaN, Infinity, -Infinity) },
  );
  const sizeOk = (w: number, h: number): boolean => Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0;

  it('along one direction, lightRadius of the projected size and lightAlpha do not grow with distance', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.array(fc.double({ min: 0.01, max: 50, noNaN: true }), { minLength: 2, maxLength: 8 }),
        anyDouble,
        side,
        side,
        (azimuthDeg, elevationDeg, raw, gain, width, height) => {
          const distances = [...raw].sort((a, b) => a - b);
          const v: ViewParams = { width, height, fovDeg: FOV_DEG, yawOffsetDeg: 0, swayX: 0, swayY: 0 };
          let prevRadius = Infinity;
          let prevAlpha = Infinity;
          for (const distance of distances) {
            const a = lightAlpha(gain, distance);
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(1);
            expect(a).toBeLessThanOrEqual(prevAlpha);
            prevAlpha = a;
            const p = blipToListenerPoint({ azimuthDeg, elevationDeg, distance });
            const pr = p ? projectPoint(p, v) : null;
            if (!pr) continue; // nearer than NEAR_M in depth: not in front, nothing drawn
            expect(pr.depth).toBeGreaterThanOrEqual(NEAR_M);
            const r = lightRadius(pr.size, width, height);
            expect(r).toBeGreaterThan(0);
            expect(r).toBeLessThanOrEqual(prevRadius);
            prevRadius = r;
          }
        },
      ),
      RUNS,
    );
  });

  it('lightAlpha does not fall as gain grows, a NaN gain counts as 0, and every value is in [0, 1]', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), fc.double({ noNaN: true }), anyDouble, (g1, g2, distance) => {
        const [lo, hi] = g1 <= g2 ? [g1, g2] : [g2, g1];
        const aLo = lightAlpha(lo, distance);
        const aHi = lightAlpha(hi, distance);
        expect(aLo).toBeLessThanOrEqual(aHi);
        for (const a of [aLo, aHi]) {
          expect(a).toBeGreaterThanOrEqual(0);
          expect(a).toBeLessThanOrEqual(1);
        }
        expect(lightAlpha(Number.NaN, distance)).toBe(lightAlpha(0, distance));
      }),
      RUNS,
    );
  });

  it('paintView: every alpha in [0, 1], ends at 1, palette colours only, the same calls on a repeat, a bad canvas only clears', () => {
    fc.assert(
      fc.property(canvasSide, canvasSide, scene, (w, h, s) => {
        const g = paint(w, h, s);
        const again = paint(w, h, s);
        expect(again.calls).toEqual(g.calls);
        expect(g.calls[0]).toEqual(['clearRect', 0, 0, w, h]);
        expect(g.globalAlpha).toBe(1);
        const alphas = g.calls.filter((c) => c[0] === 'globalAlpha').map((c) => c[1] as number);
        expect(alphas.at(-1)).toBe(1);
        for (const a of alphas) {
          expect(Number.isFinite(a)).toBe(true);
          expect(a).toBeGreaterThanOrEqual(0);
          expect(a).toBeLessThanOrEqual(1);
        }
        for (const c of g.calls) {
          if (c[0] === 'fillStyle' || c[0] === 'strokeStyle') expect([MARK_COLOUR, HIGHLIGHT_COLOUR]).toContain(c[1]);
          if (c[0] === 'arc') {
            const r = c[3] as number;
            expect(Number.isFinite(r)).toBe(true);
            expect(r).toBeGreaterThanOrEqual(0);
          }
        }
        if (!sizeOk(w, h)) expect(g.calls).toEqual([['clearRect', 0, 0, w, h], ['globalAlpha', 1]]);
      }),
      RUNS,
    );
  });

  it('paintView with no lights, doorways or trail draws the grid and horizon only, without throwing', () => {
    fc.assert(
      fc.property(side, side, scene, (w, h, s) => {
        const empty: ViewScene = { ...s, doorways: [], lights: [], trail: [] };
        delete empty.oldDoorways; // no old doorway set either (design D14)
        let g = new RecordingContext();
        expect(() => { g = paint(w, h, empty); }).not.toThrow();
        expect(g.calls.some((c) => c[0] === 'arc' || c[0] === 'fill' || c[0] === 'closePath')).toBe(false);
        expect(g.calls.filter((c) => c[0] === 'stroke').length).toBeGreaterThanOrEqual(1); // the Horizon_Line
        expect(g.globalAlpha).toBe(1);
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 15: Doorways cross-fade once during a Pan, and the Floor_Grid maps onto itself under a quarter turn
// **Validates: Requirements 19.3, 19.5, 19.12, 19.15**
describe('Property 15: Doorways cross-fade once during a Pan, and the Floor_Grid maps onto itself under a quarter turn', () => {
  type Call = [string, ...unknown[]];
  /** Records path calls with the globalAlpha in force; enough of ViewContext for paintView. */
  class Rec implements ViewContext {
    readonly calls: Call[] = [];
    fillStyle: ViewContext['fillStyle'] = '#000000';
    strokeStyle: ViewContext['strokeStyle'] = '#000000';
    lineWidth = 1;
    #alpha = 1;
    get globalAlpha(): number { return this.#alpha; }
    set globalAlpha(v: number) { this.calls.push(['globalAlpha', v]); this.#alpha = v; }
    clearRect(): void { this.calls.push(['clearRect']); }
    beginPath(): void { this.calls.push(['beginPath']); }
    arc(): void { this.calls.push(['arc']); }
    fill(): void { this.calls.push(['fill']); }
    stroke(): void { this.calls.push(['stroke']); }
    moveTo(x: number, y: number): void { this.calls.push(['moveTo', x, y]); }
    lineTo(x: number, y: number): void { this.calls.push(['lineTo', x, y]); }
    closePath(): void { this.calls.push(['closePath']); }
  }
  interface Path { alpha: number; ops: Call[] }
  const paths = (g: Rec): Path[] => {
    const out: Path[] = [];
    let alpha = 1;
    let ops: Call[] | null = null;
    for (const c of g.calls) {
      if (c[0] === 'globalAlpha') alpha = c[1] as number;
      else if (c[0] === 'beginPath') ops = [];
      else if ((c[0] === 'stroke' || c[0] === 'fill') && ops) { out.push({ alpha, ops }); ops = null; }
      else if (ops) ops.push(c);
    }
    return out;
  };
  const paint = (w: number, h: number, scene: ViewScene): Rec => {
    const g = new Rec();
    paintView(g, w, h, scene);
    return g;
  };
  const side = fc.integer({ min: 50, max: 2000 });
  const doorway: fc.Arbitrary<Doorway> = fc.record({
    exitId: fc.string({ maxLength: 4 }),
    dir: fc.constantFrom<ExitDir>('ahead', 'left', 'right', 'behind'),
    slot: fc.integer({ min: 0, max: 3 }),
    of: fc.integer({ min: 1, max: 4 }),
  });
  const elapsed = fc.oneof(
    { weight: 8, arbitrary: fc.double({ min: -100, max: PAN_MS + 100, noNaN: true }) },
    { weight: 1, arbitrary: fc.double() },
  );

  it('for any Pan elapsed time, panDoorFade and every drawn doorway alpha are in [0, 1], and old + new = 1', () => {
    fc.assert(
      fc.property(
        side, side, elapsed, fc.constantFrom(-90, 90), fc.double({ min: 0, max: 1, noNaN: true }),
        fc.array(doorway, { maxLength: 4 }), fc.array(doorway, { maxLength: 4 }),
        (w, h, t, turn, place, before, after) => {
          const f = panDoorFade(t);
          for (const a of [f.oldAlpha, f.newAlpha]) {
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(1);
          }
          expect(f.oldAlpha + f.newAlpha).toBeCloseTo(1, 12);
          // Shown_Facing moves from the old facing (offset −turn for the new set) to the new one (offset 0).
          const shownMinusOld = panStep({ fromDeg: 0, toDeg: turn }, t);
          const scene: ViewScene = {
            view: { width: w, height: h, fovDeg: FOV_DEG, yawOffsetDeg: shownMinusOld - turn, swayX: 0, swayY: 0 },
            gridShiftM: 0, placeAlpha: place, doorways: after, lights: [], trail: [], flickerAt: null,
            doorFade: f.newAlpha, oldDoorways: { doorways: before, yawOffsetDeg: shownMinusOld, fade: f.oldAlpha },
          };
          for (const p of paths(paint(w, h, scene))) {
            expect(p.alpha).toBeGreaterThanOrEqual(0);
            expect(p.alpha).toBeLessThanOrEqual(1);
          }
          // A doorway frame (a closed path) is never brighter than DOOR_ALPHA at full fade.
          for (const p of paths(paint(w, h, scene)).filter((q) => q.ops.some((o) => o[0] === 'closePath'))) {
            expect(p.alpha).toBeLessThanOrEqual(DOOR_ALPHA + 1e-12);
          }
        },
      ),
      RUNS,
    );
  });

  it('the old and new doorway alphas each change direction at most once over a Pan (no Flash)', () => {
    fc.assert(
      fc.property(fc.array(elapsed, { minLength: 2, maxLength: 40 }), (raw) => {
        // Non-finite inputs (NaN, ±Infinity) map to the rest state (0, 1), not onto the fade curve, so they
        // are asserted separately and left out of the ordered check (NaN would also break the sort).
        for (const bad of [Number.NaN, Infinity, -Infinity, ...raw.filter((t) => !Number.isFinite(t))]) {
          expect(panDoorFade(bad)).toEqual({ oldAlpha: 0, newAlpha: 1 });
        }
        const ts = raw.filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
        if (ts.length < 2) return;
        for (const pick of [(t: number) => panDoorFade(t).oldAlpha, (t: number) => panDoorFade(t).newAlpha]) {
          let turns = 0;
          let dir = 0;
          let prev = pick(ts[0] as number);
          for (const t of ts.slice(1)) {
            const a = pick(t);
            const d = Math.sign(a - prev);
            if (d !== 0 && dir !== 0 && d !== dir) turns++;
            if (d !== 0) dir = d;
            prev = a;
          }
          expect(turns).toBeLessThanOrEqual(1);
        }
        // Within [0, ∞) the old alpha never rises and the new alpha never falls.
        const fin = ts.filter((t) => Number.isFinite(t));
        for (let i = 1; i < fin.length; i++) {
          expect(panDoorFade(fin[i] as number).oldAlpha).toBeLessThanOrEqual(panDoorFade(fin[i - 1] as number).oldAlpha);
          expect(panDoorFade(fin[i] as number).newAlpha).toBeGreaterThanOrEqual(panDoorFade(fin[i - 1] as number).newAlpha);
        }
      }),
      RUNS,
    );
  });

  it('the Floor_Grid drawn at yaw d and at d ± 90 is the same set of segments with the same alphas', () => {
    type Seg = { ax: number; ay: number; bx: number; by: number; alpha: number };
    const gridOf = (w: number, h: number, yaw: number, sx: number, sy: number): Seg[] =>
      paths(paint(w, h, {
        view: { width: w, height: h, fovDeg: FOV_DEG, yawOffsetDeg: yaw, swayX: sx, swayY: sy },
        gridShiftM: 0, placeAlpha: 1, doorways: [], lights: [], trail: [], flickerAt: null,
      }))
        .filter((p) => p.ops.length === 2 && p.ops[0]?.[0] === 'moveTo' && p.ops[1]?.[0] === 'lineTo' && p.alpha > 1e-9)
        .map((p) => ({ ax: p.ops[0]?.[1] as number, ay: p.ops[0]?.[2] as number, bx: p.ops[1]?.[1] as number, by: p.ops[1]?.[2] as number, alpha: p.alpha }));
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
    const same = (u: Seg, v: Seg): boolean =>
      Math.abs(u.alpha - v.alpha) <= 1e-9 &&
      ((near(u.ax, v.ax) && near(u.ay, v.ay) && near(u.bx, v.bx) && near(u.by, v.by)) ||
        (near(u.ax, v.bx) && near(u.ay, v.by) && near(u.bx, v.ax) && near(u.by, v.ay)));
    /** Every segment of `a` has a match in `b`, ignoring the faintest segments (alpha < 1e-6), whose presence can
     *  flip on rounding at the far edge of the grid. */
    const covered = (a: Seg[], b: Seg[]): boolean => a.every((u) => u.alpha < 1e-6 || b.some((v) => same(u, v)));
    fc.assert(
      fc.property(
        side, side, fc.double({ min: -180, max: 180, noNaN: true }), fc.constantFrom(-90, 90),
        fc.double({ min: -SWAY_PX, max: SWAY_PX, noNaN: true }), fc.double({ min: -SWAY_PX, max: SWAY_PX, noNaN: true }),
        (w, h, d, q, sx, sy) => {
          const a = gridOf(w, h, d, sx, sy);
          const b = gridOf(w, h, d + q, sx, sy);
          expect(a.length).toBeGreaterThan(0);
          expect(covered(a, b)).toBe(true);
          expect(covered(b, a)).toBe(true);
        },
      ),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 16: Fear_Params are bounded and monotone in the Fear_Level
// **Validates: Requirements 20.8, 20.9, 20.10**
describe('Property 16: Fear_Params are bounded and monotone in the Fear_Level', () => {
  /** The fixed bound of every field (FearParams doc comment and the design D17 fear table). */
  const BOUNDS: Readonly<Record<keyof FearParams, readonly [number, number]>> = {
    fogPow: [1, 3],
    flickerDepth: [0, 0.2],
    flickerHz: [0, 2],
    grainStrength: [0, 0.2],
    staticStrength: [0, 0.2],
    swayPeriodMs: [6000, 8000],
    shadowChance: [0, 0.2],
  };
  const FIELDS = Object.keys(BOUNDS) as (keyof FearParams)[];
  /** Any double: fractions, out of range, NaN and ±Infinity. */
  const anyLevel = fc.oneof(fc.double(), fc.constantFrom(Number.NaN, Infinity, -Infinity, 0.5, 1.5, 2.5, 3.5, -0));
  const inBounds = (p: Readonly<FearParams>): void => {
    expect(Object.keys(p).sort()).toEqual([...FIELDS].sort());
    for (const f of FIELDS) {
      const [lo, hi] = BOUNDS[f];
      expect(Number.isFinite(p[f])).toBe(true);
      expect(p[f]).toBeGreaterThanOrEqual(lo);
      expect(p[f]).toBeLessThanOrEqual(hi);
    }
    expect(p.flickerHz).toBeLessThanOrEqual(2);
  };
  /** No field falls from `a` to `b` (swayPeriodMs included: a slower breathing). */
  const noFall = (a: Readonly<FearParams>, b: Readonly<FearParams>): void => {
    for (const f of FIELDS) expect(b[f]).toBeGreaterThanOrEqual(a[f]);
    expect(b.swayPeriodMs).toBeGreaterThanOrEqual(a.swayPeriodMs);
  };

  it('any level is clamped as clampLevel does, and every field is finite, frozen and within its bound', () => {
    fc.assert(
      fc.property(anyLevel, (x) => {
        const p = fearParams(x);
        const lvl = clampLevel(x);
        expect([1, 2, 3]).toContain(lvl);
        expect(p).toEqual(fearParams(lvl));
        expect(Object.isFrozen(p)).toBe(true);
        inBounds(p);
      }),
      RUNS,
    );
  });

  it('for the pairs (1,2), (1,3), (2,3) no field falls as the level rises', () => {
    fc.assert(
      fc.property(fc.constantFrom<[number, number]>([1, 2], [1, 3], [2, 3]), ([a, b]) => {
        noFall(fearParams(a), fearParams(b));
      }),
      RUNS,
    );
  });

  it('for any two levels x <= y (finite or ±Infinity) no field falls from fearParams(x) to fearParams(y)', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), fc.double({ noNaN: true }), (u, v) => {
        const [x, y] = u <= v ? [u, v] : [v, u];
        noFall(fearParams(x), fearParams(y));
      }),
      RUNS,
    );
  });
});
// Feature: radio-visual-polish, Property 17: The fear flicker and the Film_Grain never flash
// **Validates: Requirements 20.16**
describe('Property 17: The fear flicker and the Film_Grain never flash', () => {
  /** One 1 s window sampled every 10 ms, both ends included (101 samples). */
  const WINDOW_MS = 1000;
  const STEP_MS = 10;
  const samplesFrom = (t0: number): number[] =>
    Array.from({ length: WINDOW_MS / STEP_MS + 1 }, (_, k) => t0 + k * STEP_MS);
  /** Window starts: bounded and NaN-free, so `t0 + k × 10` keeps sub-microsecond precision (ulp at 1e7 ≈ 2e-9 ms). */
  const windowStart = fc.double({ min: 0, max: 1e7, noNaN: true });
  /** Direction changes of a sampled curve: sign flips between consecutive non-zero steps (flat steps are ignored). */
  const turns = (values: number[]): number => {
    let count = 0;
    let prev = 0;
    for (let k = 1; k < values.length; k++) {
      const sign = Math.sign(values[k]! - values[k - 1]!);
      if (sign === 0) continue;
      if (prev !== 0 && sign !== prev) count++;
      prev = sign;
    }
    return count;
  };
  it('fearDim, sampled every 10 ms over any 1 s window, changes direction at most 2 × flickerHz times (design row 17)', () => {
    fc.assert(
      fc.property(fc.constantFrom(1, 2, 3), windowStart, (level, t0) => {
        const fp = fearParams(level);
        const dims = samplesFrom(t0).map((t) => fearDim(fp, t));
        expect(turns(dims), `level ${level}, window start ${t0}`).toBeLessThanOrEqual(2 * fp.flickerHz);
        for (const d of dims) {
          expect(d).toBeGreaterThanOrEqual(1 - fp.flickerDepth);
          expect(d).toBeLessThanOrEqual(1);
        }
      }),
      RUNS,
    );
  });
  it('grainFrame takes at most three distinct values in any 1 s window (design row 17)', () => {
    fc.assert(
      fc.property(windowStart, (t0) => {
        const frames = new Set(samplesFrom(t0).map(grainFrame));
        expect(frames.size, `GRAIN_FRAME_MS ${GRAIN_FRAME_MS}, window start ${t0}`).toBeLessThanOrEqual(3);
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 18: The Static_Burst rises and falls once and respects the cooldown
// **Validates: Requirements 20.13, 20.14, 20.16**
describe('Property 18: The Static_Burst rises and falls once and respects the cooldown', () => {
  /** Signs of the non-zero steps between consecutive samples (flat steps are ignored). */
  const stepSigns = (values: number[]): number[] => {
    const signs: number[] = [];
    for (let k = 1; k < values.length; k++) {
      const d = values[k]! - values[k - 1]!;
      if (d !== 0) signs.push(Math.sign(d));
    }
    return signs;
  };
  /** How many times the sampled values change direction (rise to fall or fall to rise), flat steps ignored. */
  const directionChanges = (values: number[]): number => {
    const signs = stepSigns(values);
    let changes = 0;
    for (let k = 1; k < signs.length; k++) if (signs[k] !== signs[k - 1]) changes++;
    return changes;
  };
  /** Any double, plus the edge values a clock or a subtraction can produce. */
  const anyElapsed = fc.oneof(
    fc.double(),
    fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, -0, BURST_MS, BURST_MS / 2),
  );

  it('staticBurst is in [0, 1] for every elapsed time and 0 outside (0, BURST_MS)', () => {
    fc.assert(
      fc.property(anyElapsed, (e) => {
        const v = staticBurst(e);
        expect(Number.isFinite(v), `elapsed ${e}`).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        if (!Number.isFinite(e) || e <= 0 || e >= BURST_MS) expect(v, `elapsed ${e}`).toBe(0);
      }),
      RUNS,
    );
  });

  it('sampled across its span, one burst rises to a single peak and falls back to 0', () => {
    // Samples from 50 ms before the start to 50 ms after the end, at a random step and phase.
    const step = fc.double({ min: 0.5, max: 10, noNaN: true });
    const phase = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(step, phase, (dt, ph) => {
        const times: number[] = [];
        for (let e = -50 + ph * dt; e <= BURST_MS + 50; e += dt) times.push(e);
        const values = times.map(staticBurst);
        const signs = stepSigns(values);
        // One rise then one fall: all rising steps come before all falling steps, and both exist.
        expect(signs[0], `step ${dt}`).toBe(1);
        expect(signs[signs.length - 1], `step ${dt}`).toBe(-1);
        expect(directionChanges(values), `step ${dt}, phase ${ph}`).toBe(1);
        expect(values[0]).toBe(0);
        expect(values[values.length - 1]).toBe(0);
      }),
      RUNS,
    );
  });

  it('bursts started at least BURST_COOLDOWN_MS apart change direction at most twice in any 1 s window', () => {
    /** Start times: a first start, then gaps of at least the cooldown (the exact cooldown is the worst case). */
    const starts = fc
      .tuple(
        fc.double({ min: 0, max: 1e6, noNaN: true }),
        fc.array(
          fc.oneof(
            fc.constant(BURST_COOLDOWN_MS),
            fc.double({ min: BURST_COOLDOWN_MS, max: BURST_COOLDOWN_MS + 2000, noNaN: true }),
          ),
          { minLength: 1, maxLength: 6 },
        ),
      )
      .map(([first, gaps]) => gaps.reduce((acc, g) => [...acc, acc[acc.length - 1]! + g], [first]));
    /** The window sits around one burst: from 1 s before its start to its end, so it can straddle two bursts. */
    const placement = fc.tuple(fc.nat(), fc.double({ min: -1000, max: BURST_MS, noNaN: true }));
    const WINDOW_MS = 1000;
    const STEP_MS = 1;
    fc.assert(
      fc.property(starts, placement, (ss, [pick, offset]) => {
        const w = ss[pick % ss.length]! + offset;
        // Closed window [w, w + 1000], sampled every 1 ms (1001 samples): stricter than a half-open one.
        const values = Array.from({ length: WINDOW_MS / STEP_MS + 1 }, (_, k) => {
          const t = w + k * STEP_MS;
          return ss.reduce((sum, s) => sum + staticBurst(t - s), 0);
        });
        expect(directionChanges(values), `starts ${ss.join(', ')}; window start ${w}`).toBeLessThanOrEqual(2);
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 19: The Shadow_Figure appears only at level 3, is deterministic, and clears on a turn or step
// **Validates: Requirements 20.11, 20.12**
describe('Property 19: The Shadow_Figure appears only at level 3, is deterministic, and clears on a turn or step', () => {
  /** Reference FNV-1a (32 bit) over UTF-16 code units, written from the design (D18), not imported. */
  const fnv1a = (s: string): number => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h >>> 0;
  };
  /** The reference selection: a finite state whose hash of "nodeId|visitedCount|facing mod 360" is 0 mod SHADOW_MOD.
   *  360 and 0 (and −0) are the same facing, so they are the same state. */
  const facingKey = (f: number): number => (((f % 360) + 360) % 360) + 0;
  const selected = (nodeId: string, visitedCount: number, facingDeg: number): boolean =>
    Number.isFinite(visitedCount) &&
    Number.isFinite(facingDeg) &&
    fnv1a(`${nodeId}|${visitedCount + 0}|${facingKey(facingDeg)}`) % SHADOW_MOD === 0;

  /** Every node id of the three Stations, so real states are drawn as well as arbitrary strings. */
  const REAL_IDS = WORLDS.flatMap((w) => Object.keys(w.nodes));
  const anyNodeId = fc.oneof(fc.string(), fc.constantFrom(...REAL_IDS));
  const anyVisited = fc.nat();
  const anyFacing = fc.oneof(fc.constantFrom(0, 90, 180, 270), fc.double());
  /** Level 3 weighted up so the eligible branch is well sampled; also 1, 2, fractions, NaN and ±Infinity. */
  const anyLevel = fc.oneof(
    { arbitrary: fc.constant(3), weight: 3 },
    { arbitrary: fc.constantFrom(1, 2, 2.5, 3.5, 4, 0, -3, Number.NaN, Infinity, -Infinity), weight: 1 },
    { arbitrary: fc.double(), weight: 1 },
  );
  const isValidPlacement = (p: unknown): boolean => {
    const { side, xFrac } = p as { side: unknown; xFrac: unknown };
    return (
      (side === 'left' || side === 'right') &&
      typeof xFrac === 'number' &&
      Number.isFinite(xFrac) &&
      xFrac >= 0 &&
      xFrac <= 1
    );
  };

  it('null unless level 3 and motion on; otherwise a valid placement exactly for the hash-selected states, the same every call, without Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      fc.assert(
        fc.property(anyNodeId, anyVisited, anyFacing, anyLevel, fc.boolean(), (id, n, f, lvl, motion) => {
          const at = `node ${JSON.stringify(id)}, visited ${n}, facing ${f}, level ${lvl}, motion ${motion}`;
          const p = shadowFigure(id, n, f, lvl, motion);
          expect(shadowFigure(id, n, f, lvl, motion), at).toEqual(p);
          if (lvl !== 3 || !motion) {
            expect(p, at).toBeNull();
            return;
          }
          if (selected(id, n, f)) expect(isValidPlacement(p), at).toBe(true);
          else expect(p, at).toBeNull();
        }),
        RUNS,
      );
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it('a shown figure clears on a turn or a step to any state the hash does not also select', () => {
    /** From a drawn state, the first visitedCount at or above it that shows the figure (about 7 tries on average). */
    const shownState = fc
      .tuple(anyNodeId, anyVisited, fc.constantFrom(0, 90, 180, 270))
      .map(([id, n, f]) => {
        let v = n;
        while (!selected(id, v, f)) v++;
        return { id, v, f };
      });
    fc.assert(
      fc.property(shownState, anyFacing, anyNodeId, anyVisited, ({ id, v, f }, turnTo, stepTo, stepVisited) => {
        expect(shadowFigure(id, v, f, 3, true), `node ${JSON.stringify(id)}, visited ${v}, facing ${f}`).not.toBeNull();
        // A turn: same node, another facing (0 and 360 are the same facing, so not a turn).
        if (!Number.isFinite(turnTo) || facingKey(turnTo) !== facingKey(f)) {
          const at = `turn ${f} -> ${turnTo} at node ${JSON.stringify(id)}, visited ${v}`;
          expect(shadowFigure(id, v, turnTo, 3, true) === null, at).toBe(!selected(id, v, turnTo));
        }
        // A step: another node (the step also changes visitedCount and may change the facing).
        if (stepTo !== id) {
          for (const n of [v, stepVisited]) {
            const at = `step ${JSON.stringify(id)} -> ${JSON.stringify(stepTo)}, visited ${n}, facing ${f}`;
            expect(shadowFigure(stepTo, n, f, 3, true) === null, at).toBe(!selected(stepTo, n, f));
          }
        }
      }),
      RUNS,
    );
  });

  it('the share of eligible states that show the figure is at most fearParams(3).shadowChance within tolerance', () => {
    const { shadowChance } = fearParams(3);
    // 1 / SHADOW_MOD = 1/7 ≈ 0.1429 sits 0.003 above shadowChance (0.14); a sample of 7000 states has a standard
    // deviation of about 0.004, so 0.03 is several deviations of margin and still catches a mod 5 or a mod 6 rule.
    const TOLERANCE = 0.03;
    const NODES = 1750;
    const FACINGS = [0, 90, 180, 270];
    fc.assert(
      fc.property(fc.string(), anyVisited, (prefix, n) => {
        let shown = 0;
        for (let i = 0; i < NODES; i++) {
          for (const f of FACINGS) if (shadowFigure(`${prefix}${i}`, n, f, 3, true) !== null) shown++;
        }
        const share = shown / (NODES * FACINGS.length);
        const at = `prefix ${JSON.stringify(prefix)}, visited ${n}, share ${share}`;
        expect(share, at).toBeGreaterThan(0);
        expect(share, at).toBeLessThanOrEqual(shadowChance + TOLERANCE);
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 20: The Camera_Shake is bounded and settles
// **Validates: Requirements 20.15**
describe('Property 20: The Camera_Shake is bounded and settles', () => {
  /** Any double, plus the edge values a clock or a subtraction can produce. */
  const anyElapsed = fc.oneof(
    fc.double(),
    fc.constantFrom(Number.NaN, Infinity, -Infinity, 0, -0, SHAKE_ATTACK_MS, SHAKE_MS, SHAKE_MS - 1e-9),
  );
  /** Amplitudes in [0, 12] CSS px: twice SHAKE_PX, so the bound is checked beyond the value the view uses. */
  const anyAmp = fc.oneof(fc.double({ min: 0, max: 12, noNaN: true }), fc.constantFrom(0, SHAKE_PX, 12));
  const magnitude = (o: { dx: number; dy: number }): number => Math.hypot(o.dx, o.dy);

  it('the shake constants are a small, fixed bound that settles within 300 ms', () => {
    expect(SHAKE_MS).toBeLessThanOrEqual(300);
    expect(SHAKE_PX).toBeGreaterThan(0);
    expect(SHAKE_PX).toBeLessThanOrEqual(12);
    // "The first frames": the attack lasts at most about two 60 Hz frames.
    expect(SHAKE_ATTACK_MS).toBeGreaterThan(0);
    expect(SHAKE_ATTACK_MS).toBeLessThanOrEqual(34);
  });

  it('|dx| and |dy| are at most the amplitude, and the offset is 0 at or past SHAKE_MS and for a non-finite time', () => {
    fc.assert(
      fc.property(anyElapsed, anyAmp, (e, amp) => {
        const o = cameraShake(e, amp);
        expect(Number.isFinite(o.dx) && Number.isFinite(o.dy), `elapsed ${e}, amp ${amp}`).toBe(true);
        expect(Math.abs(o.dx), `elapsed ${e}, amp ${amp}`).toBeLessThanOrEqual(amp);
        expect(Math.abs(o.dy), `elapsed ${e}, amp ${amp}`).toBeLessThanOrEqual(amp);
        if (!Number.isFinite(e) || e >= SHAKE_MS) {
          expect(Math.abs(o.dx), `elapsed ${e}, amp ${amp}`).toBe(0);
          expect(Math.abs(o.dy), `elapsed ${e}, amp ${amp}`).toBe(0);
        }
      }),
      RUNS,
    );
  });

  it('past the first frames the magnitude never grows with elapsed time', () => {
    // Two times from the end of the attack to past the settle time; the direction turns, the size only shrinks.
    const lateTime = fc.double({ min: SHAKE_ATTACK_MS, max: SHAKE_MS + 50, noNaN: true });
    fc.assert(
      fc.property(lateTime, lateTime, anyAmp, (a, b, amp) => {
        const [early, late] = a <= b ? [a, b] : [b, a];
        const mEarly = magnitude(cameraShake(early, amp));
        const mLate = magnitude(cameraShake(late, amp));
        // Tolerance for the rounding of cos/sin and hypot only, far below one device pixel.
        expect(mLate, `times ${early} -> ${late}, amp ${amp}`).toBeLessThanOrEqual(mEarly + 1e-9);
      }),
      RUNS,
    );
  });
});

// Prop placement inputs, shared by Properties 21 and 22 (design "Testing Strategy", rows 21 and 22).
/** Every Prop_Kind, including 'fallback' (props.ts exports the type only). */
const ALL_KINDS: readonly PropKind[] = [
  'drip', 'tv', 'elevator', 'chime', 'speaker', 'voice', 'door', 'lampBuzz', 'breath', 'stairs', 'footsteps', 'rain',
  'carousel', 'mirror', 'gate', 'wind', 'phone', 'onAir', 'tape', 'heartbeat', 'dawn', 'fallback',
];
type Drawn = Exclude<PropKind, 'fallback'>;
const isDrawn = (k: PropKind | undefined): k is Drawn => k !== undefined && k !== 'fallback';
const finitePoint = (p: Vec3): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
/** Pixel tolerance for the box-inside-canvas checks: rounding only, far below one device pixel. */
const EPS_PX = 1e-6;

/** One axis in [−15, 15] m, sometimes NaN. */
const axis = fc.oneof(
  { weight: 9, arbitrary: fc.double({ min: -15, max: 15, noNaN: true }) },
  { weight: 1, arbitrary: fc.constant(Number.NaN) },
);
const alpha01 = fc.double({ min: 0, max: 1, noNaN: true });
/** A light and its entry in the Prop_Kind map (undefined: the id is not in the map). */
const lightSpec = fc.record({
  x: axis,
  y: axis,
  z: axis,
  alpha: alpha01,
  moving: fc.boolean(),
  kind: fc.option(fc.constantFrom(...ALL_KINDS), { nil: undefined }),
});
/** Sometimes a carousel light with h < SELF_M (h ≤ 0.35·√2 ≈ 0.49 m), inserted at a random place in the list. */
const selfCarousel = fc.option(
  fc.record({
    x: fc.double({ min: -0.35, max: 0.35, noNaN: true }),
    y: fc.double({ min: -15, max: 15, noNaN: true }),
    z: fc.double({ min: -0.35, max: 0.35, noNaN: true }),
    alpha: alpha01,
    moving: fc.boolean(),
    at: fc.nat(8),
  }),
  { nil: undefined },
);
type LightSpec = { x: number; y: number; z: number; alpha: number; moving: boolean; kind: PropKind | undefined };
/** Lights with unique ids `s0, s1, …` and the Prop_Kind map, plus a map entry for an id that has no light; the
 *  optional carousel light goes in at its `at` place. Shared by the `frame` generators of rows 21 to 23. */
const buildFrame = ([specs, self]: [readonly LightSpec[], (Omit<LightSpec, 'kind'> & { at: number }) | undefined]) => {
  const all: LightSpec[] = [...specs];
  if (self) all.splice(Math.min(self.at, all.length), 0, { ...self, kind: 'carousel' });
  const props = new Map<string, PropKind>([['ghost', 'door']]);
  const lights: Light[] = all.map((s, i) => {
    const id = `s${i}`;
    if (s.kind !== undefined) props.set(id, s.kind);
    const p = { x: s.x, y: s.y, z: s.z };
    return { id, p, distance: Math.hypot(p.x, p.y, p.z), alpha: s.alpha, moving: s.moving };
  });
  return { lights, props };
};
/** 0 to 8 lights with unique ids and the Prop_Kind map, plus a map entry for an id that has no light. */
const frame = fc.tuple(fc.array(lightSpec, { maxLength: 7 }), selfCarousel).map(buildFrame);
/** facingDeg and Arrival_Facing: the four headings, plus any double (NaN and ±Infinity included). */
const angle = fc.oneof(fc.constantFrom(0, 90, 180, 270), fc.double());
const side = fc.double({ min: 50, max: 2000, noNaN: true });
const sway = fc.double({ min: -SWAY_PX, max: SWAY_PX, noNaN: true });
const view = fc.record({
  width: side,
  height: side,
  fovDeg: fc.constant(FOV_DEG),
  yawOffsetDeg: fc.double({ min: -180, max: 180, noNaN: true }),
  swayX: sway,
  swayY: sway,
});
const fogPow = fc.double({ min: 0.5, max: 3, noNaN: true });

// Feature: radio-visual-polish, Property 21: Every Prop is placed on screen or as an Edge_Silhouette on its source's side
// **Validates: Requirements 20.5, 20.22, 20.23, 20.28, 20.34**
describe("Property 21: Every Prop is placed on screen or as an Edge_Silhouette on its source's side", () => {
  it('one placement per drawn-kind finite light (one for a room carousel), on screen or at the edge of its side', () => {
    fc.assert(
      fc.property(frame, angle, angle, view, fogPow, alpha01, ({ lights, props }, facing, arrival, v, pow, placeAlpha) => {
        const anchors = propAnchors(lights, props, facing, arrival);
        const placements = propPlacements(anchors, v, pow, placeAlpha);

        // Count and ids (20.5, 20.22): every drawn-kind light with a finite point, none for fallback or unmapped,
        // and the carousel-kind lights of a frame with a carousel Self_Source give one placement together.
        const drawn = lights.filter((l) => finitePoint(l.p) && isDrawn(props.get(l.id)));
        const carousels = drawn.filter((l) => props.get(l.id) === 'carousel');
        const room = carousels.some((l) => Math.hypot(l.p.x, l.p.z) < SELF_M);
        const expectedIds = drawn.filter((l) => !(room && props.get(l.id) === 'carousel')).map((l) => l.id);
        if (room && carousels[0]) expectedIds.push(carousels[0].id);
        const ids = placements.map((p) => p.id);
        // One anchor per expected id; a source straight behind (does not project, rotated |x| < 0.05) has no placement.
        expect([...anchors.map((a) => a.id)].sort()).toEqual([...expectedIds].sort());
        const straightBehind = (a: PropAnchor): boolean => {
          const dd = a.fixedYaw ? 0 : v.yawOffsetDeg;
          if (projectPoint(a.p, { ...v, yawOffsetDeg: dd }) !== null) return false;
          const rr = (dd * Math.PI) / 180;
          // The room carousel is a fixture of the room and keeps its Edge_Silhouette.
          return a.rule !== 'room' && !(Math.abs(a.p.x * Math.cos(rr) + a.p.z * Math.sin(rr)) >= EDGE_BEHIND_EPS_M);
        };
        const placedIds = anchors.filter((a) => !straightBehind(a)).map((a) => a.id);
        expect([...ids].sort()).toEqual([...placedIds].sort());
        expect(ids).not.toContain('ghost');
        if (room && placements.some((p) => p.kind === 'carousel')) expect(placements.filter((p) => p.kind === 'carousel')).toHaveLength(1);

        const byId = new Map<string, PropAnchor>(anchors.map((a) => [a.id, a]));
        for (const pl of placements) {
          const a = byId.get(pl.id);
          expect(a, pl.id).toBeDefined();
          if (!a) continue;
          expect(pl.kind).toBe(a.kind);
          const d = a.fixedYaw ? 0 : v.yawOffsetDeg;
          const pr = projectPoint(a.p, { ...v, yawOffsetDeg: d });
          const onScreen = pr !== null && pr.x >= 0 && pr.x <= v.width;
          const { hw, up, down } = pl.box;
          const k = pl.k;
          expect(Number.isFinite(k) && k > 0, `${pl.id} k ${k}`).toBe(true);
          const top = pl.centreY - up * k;
          const bottom = pl.centreY + down * k;
          // The whole box inside [0, height] in both modes (20.23, 20.28).
          expect(top, `${pl.id} top`).toBeGreaterThanOrEqual(-EPS_PX);
          expect(bottom, `${pl.id} bottom`).toBeLessThanOrEqual(v.height + EPS_PX);

          if (onScreen && pr) {
            expect(pl.mode, pl.id).toBe('screen');
            expect(pl.side).toBeNull();
            expect(pl.x).toBe(pr.x);
            expect(pl.box).toEqual(propBox(a.kind, a.below));
          } else {
            // Edge_Silhouette (20.22, 20.23): side by the sign of the rotated x (0 → right), the Prop's own box,
            // EDGE_FRAC × height tall unless that would be wider than EDGE_W_FRAC × width, inside the canvas.
            expect(pl.mode, pl.id).toBe('edge');
            const r = (d * Math.PI) / 180;
            const xr = a.p.x * Math.cos(r) + a.p.z * Math.sin(r);
            // A non-room source behind the player has |xr| ≥ 0.05, so 'right' means xr > 0 (20.22 amended).
            if (pr === null && a.rule !== 'room') expect(Math.abs(xr), `${pl.id} straight behind`).toBeGreaterThanOrEqual(EDGE_BEHIND_EPS_M);
            expect(pl.side, `${pl.id} xr ${xr}`).toBe(xr < 0 ? 'left' : 'right');
            if (pl.side === 'right' && pr === null && a.rule !== 'room') expect(xr).toBeGreaterThan(0);
            expect(pl.box).toEqual(propBox(a.kind, false));
            const boxH = (up + down) * k;
            const fullH = EDGE_FRAC * v.height;
            expect(boxH).toBeLessThanOrEqual(fullH + 1e-9);
            if (2 * hw * (fullH / (up + down)) <= EDGE_W_FRAC * v.width) expect(Math.abs(boxH - fullH)).toBeLessThanOrEqual(1e-9);
            expect(pl.x - hw * k, `${pl.id} left`).toBeGreaterThanOrEqual(-EPS_PX);
            expect(pl.x + hw * k, `${pl.id} right`).toBeLessThanOrEqual(v.width + EPS_PX);
          }
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 22: The fog depth is clamped and Structural_Props and the ON AIR lamp keep the alpha floor
// **Validates: Requirements 20.2, 20.25, 20.26**
describe('Property 22: The fog depth is clamped and Structural_Props and the ON AIR lamp keep the alpha floor', () => {
  /** The oracle's own list (design D19 and Requirement 20.26): the Structural_Props plus the ON AIR lamp. */
  const FLOORED: ReadonlySet<PropKind> = new Set<PropKind>([
    'carousel', 'phone', 'tv', 'elevator', 'door', 'mirror', 'gate', 'tape', 'stairs', 'onAir', 'lampBuzz',
  ]);
  const DRAWN_KINDS = ALL_KINDS.filter(isDrawn);
  /** Requirement 20.25 and 20.26 in plain numbers, so the oracle does not read the module's constants. */
  const FOG_MAX = 8;
  const FLOOR = 0.35;
  const depth = fc.oneof(fc.double({ min: 0, max: 100, noNaN: true }), fc.constantFrom(0, 7.999, 8, 8.001, 100));
  const level = fc.integer({ min: 1, max: 3 });

  it('propFogDepth(d) = min(d, 8), at most 8, and does not fall as d grows', () => {
    fc.assert(
      fc.property(depth, depth, (a, b) => {
        const [near, far] = a <= b ? [a, b] : [b, a];
        expect(propFogDepth(near), `d ${near}`).toBe(Math.min(near, FOG_MAX));
        expect(propFogDepth(far), `d ${far}`).toBe(Math.min(far, FOG_MAX));
        expect(propFogDepth(far)).toBeLessThanOrEqual(FOG_MAX);
        expect(propFogDepth(near), `d ${near} -> ${far}`).toBeLessThanOrEqual(propFogDepth(far));
      }),
      RUNS,
    );
  });

  it('propShownAlpha is in [0, 1], keeps the floor when floored, and does not rise when the fog factor falls', () => {
    fc.assert(
      fc.property(alpha01, alpha01, alpha01, alpha01, fc.boolean(), alpha01, (a0, f1, f2, cone, floored, placeAlpha) => {
        const [lowF, highF] = f1 <= f2 ? [f1, f2] : [f2, f1];
        const low = propShownAlpha(a0, lowF, cone, floored, placeAlpha);
        const high = propShownAlpha(a0, highF, cone, floored, placeAlpha);
        for (const v of [low, high]) {
          expect(v >= 0 && v <= 1, `alpha ${v}`).toBe(true);
          if (floored) expect(v).toBeGreaterThanOrEqual(FLOOR * placeAlpha);
        }
        expect(low, `fog ${highF} -> ${lowF}`).toBeLessThanOrEqual(high);
      }),
      RUNS,
    );
  });

  it('every placement alpha is in [0, 1], floored kinds keep 0.35 × placeAlpha, and the fog depth is clamped to 8 m', () => {
    fc.assert(
      fc.property(frame, angle, angle, view, level, alpha01, ({ lights, props }, facing, arrival, v, lvl, placeAlpha) => {
        const anchors = propAnchors(lights, props, facing, arrival);
        const placements = propPlacements(anchors, v, fearParams(lvl).fogPow, placeAlpha);
        const byId = new Map<string, PropAnchor>(anchors.map((a) => [a.id, a]));
        for (const pl of placements) {
          expect(Number.isFinite(pl.alpha) && pl.alpha >= 0 && pl.alpha <= 1, `${pl.id} alpha ${pl.alpha}`).toBe(true);
          if (FLOORED.has(pl.kind)) expect(pl.alpha, `${pl.id} ${pl.kind}`).toBeGreaterThanOrEqual(FLOOR * placeAlpha);
          // 20.25: the projected depth on screen, the horizontal distance at the edge, clamped to at most 8 m.
          const a = byId.get(pl.id);
          expect(a, pl.id).toBeDefined();
          if (!a) continue;
          const pr = projectPoint(a.p, { ...v, yawOffsetDeg: a.fixedYaw ? 0 : v.yawOffsetDeg });
          const raw = pl.mode === 'screen' && pr ? pr.depth : Math.hypot(a.p.x, a.p.z);
          expect(pl.fogDepthM, `${pl.id} ${pl.mode}`).toBe(Math.min(raw, FOG_MAX));
        }
      }),
      RUNS,
    );
  });

  it('one Prop moved along one ray in front of the player never gets brighter as its depth grows', () => {
    // The ray is built in the view frame (inside the field of view, so the Prop stays on screen) and rotated back to
    // Listener_Space; the Prop_Anchor itself moves along it, so only the depth changes, not the projected point.
    const ray = fc.record({
      kind: fc.constantFrom(...DRAWN_KINDS),
      azDeg: fc.double({ min: -50, max: 50, noNaN: true }),
      elDeg: fc.double({ min: -40, max: 40, noNaN: true }),
      ts: fc.uniqueArray(fc.double({ min: 0.5, max: 60, noNaN: true }), { minLength: 2, maxLength: 6 }),
      a0: alpha01,
      base: fc.boolean(),
      below: fc.boolean(),
      fixedYaw: fc.boolean(),
    });
    fc.assert(
      fc.property(ray, view, level, alpha01, (r, v, lvl, placeAlpha) => {
        const d = ((r.fixedYaw ? 0 : v.yawOffsetDeg) * Math.PI) / 180;
        const az = (r.azDeg * Math.PI) / 180;
        const el = (r.elDeg * Math.PI) / 180;
        const xr = Math.sin(az) * Math.cos(el);
        const zr = -Math.cos(az) * Math.cos(el);
        const dir = { x: xr * Math.cos(d) - zr * Math.sin(d), y: Math.sin(el), z: xr * Math.sin(d) + zr * Math.cos(d) };
        const ts = [...r.ts].sort((p, q) => p - q);
        const rule = r.below ? 'below' : r.base ? 'floor' : 'source';
        const alphas = ts.map((t) => {
          const anchor: PropAnchor = {
            id: 'p', kind: r.kind, p: { x: t * dir.x, y: t * dir.y, z: t * dir.z }, rule,
            base: r.base || r.below, below: r.below, fixedYaw: r.fixedYaw, alpha: r.a0,
          };
          const [pl, ...rest] = propPlacements([anchor], v, fearParams(lvl).fogPow, placeAlpha);
          expect(rest).toHaveLength(0);
          expect(pl?.mode, `t ${t}`).toBe('screen');
          return pl?.alpha ?? Number.NaN;
        });
        for (let i = 1; i < alphas.length; i++) {
          // Tolerance for the rounding of t × dir in the projection only.
          expect(alphas[i], `${r.kind} t ${ts[i - 1]} -> ${ts[i]}: ${alphas[i - 1]} -> ${alphas[i]}`).toBeLessThanOrEqual(alphas[i - 1]! + 1e-9);
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 23: Floor-standing Props have their base on the floor plane
// **Validates: Requirements 20.24, 20.29, 20.33**
describe('Property 23: Floor-standing Props have their base on the floor plane', () => {
  /** The oracle's own lists and numbers (design D19, Requirement 20.24, 20.29, 20.33), not the module's. */
  const STRUCTURAL: ReadonlySet<PropKind> = new Set<PropKind>([
    'carousel', 'phone', 'tv', 'elevator', 'door', 'mirror', 'gate', 'tape', 'stairs',
  ]);
  const FLOOR_Y = -1.6; // −EYE_HEIGHT_M
  const SELF_H = 0.5; // SELF_M
  const SELF_AHEAD = 1.5; // SELF_AHEAD_M

  // Design row 23: the lights of row 21 with y in [−6, 4], so some are below the floor plane; plus y exactly on the
  // floor (not below) and some NaN. One light in five is near the player (h ≤ 0.35·√2 < SELF_M), so every Prop_Kind
  // also shows up as a Self_Source, not only the carousel of `selfCarousel`.
  const height = fc.oneof(
    { weight: 8, arbitrary: fc.double({ min: -6, max: 4, noNaN: true }) },
    { weight: 1, arbitrary: fc.constant(FLOOR_Y) },
    { weight: 1, arbitrary: fc.constant(Number.NaN) },
  );
  const near = fc.double({ min: -0.35, max: 0.35, noNaN: true });
  const rest = { alpha: alpha01, moving: fc.boolean(), kind: fc.option(fc.constantFrom(...ALL_KINDS), { nil: undefined }) };
  const floorLight = fc.oneof(
    { weight: 4, arbitrary: fc.record({ x: axis, y: height, z: axis, ...rest }) },
    { weight: 1, arbitrary: fc.record({ x: near, y: height, z: near, ...rest }) },
  );
  const floorFrame = fc.tuple(fc.array(floorLight, { maxLength: 7 }), selfCarousel).map(buildFrame);

  it('floor anchors stand on y = −1.6 with base, keep x and z, self is (0, −1.6, −1.5), the rest keep their point', () => {
    fc.assert(
      fc.property(floorFrame, angle, angle, ({ lights, props }, facing, arrival) => {
        const anchors = propAnchors(lights, props, facing, arrival);
        const byId = new Map<string, PropAnchor>(anchors.map((a) => [a.id, a]));

        // Rules room, self, below and floor: the base on the floor plane (20.24, 20.29, 20.33); `below` only there.
        for (const a of anchors) {
          if (a.rule !== 'source') {
            expect(a.p.y, `${a.id} ${a.rule}`).toBe(FLOOR_Y);
            expect(a.base, `${a.id} ${a.rule}`).toBe(true);
          }
          expect(a.below, `${a.id} ${a.rule}`).toBe(a.rule === 'below');
        }

        const drawn = lights.filter((l) => finitePoint(l.p) && isDrawn(props.get(l.id)));
        const isCarousel = (l: Light): boolean => props.get(l.id) === 'carousel';
        const room = drawn.some((l) => isCarousel(l) && Math.hypot(l.p.x, l.p.z) < SELF_H);
        const firstCarousel = drawn.find(isCarousel);
        for (const l of drawn) {
          const kind = props.get(l.id);
          const a = byId.get(l.id);
          const tag = `${l.id} ${kind} (${l.p.x}, ${l.p.y}, ${l.p.z}) -> ${a?.rule}`;
          if (room && isCarousel(l)) {
            // Part of a room carousel: one 'room' anchor for the first carousel light, none for the others.
            if (l === firstCarousel) expect(a?.rule, tag).toBe('room');
            else expect(a, tag).toBeUndefined();
            continue;
          }
          expect(a, tag).toBeDefined();
          if (!a || kind === undefined) continue;
          const self = Math.hypot(l.p.x, l.p.z) < SELF_H;
          const belowFloor = l.p.y < FLOOR_Y;
          // `below` exactly for a light below the floor that is not a Self_Source and not part of a room carousel.
          expect(a.below, tag).toBe(belowFloor && !self);
          if (self) {
            expect(a.rule, tag).toBe('self');
            expect(a.p, tag).toEqual({ x: 0, y: FLOOR_Y, z: -SELF_AHEAD });
            expect(a.fixedYaw, tag).toBe(true);
          } else if (belowFloor || STRUCTURAL.has(kind)) {
            expect(a.rule, tag).toBe(belowFloor ? 'below' : 'floor');
            expect(a.p.x, tag).toBe(l.p.x);
            expect(a.p.z, tag).toBe(l.p.z);
          } else {
            expect(a.rule, tag).toBe('source');
            expect(a.base, tag).toBe(false);
            expect(a.p, tag).toEqual(l.p);
          }
          // Every Structural_Prop stands somewhere other than its raw source point.
          if (STRUCTURAL.has(kind)) expect(a.rule, tag).not.toBe('source');
        }
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 24: A near Prop is at least 14 % of the canvas height, and no Prop grows as it moves away
// **Validates: Requirements 20.27**
describe('Property 24: A near Prop is at least 14 % of the canvas height, and no Prop grows as it moves away', () => {
  /** Requirement 20.27 in plain numbers, so the oracle does not read the module's constants. */
  const MIN_FRAC = 0.14;
  const REF_DEPTH = 3;
  const MAX_FRAC = 0.6;
  const DRAWN_KINDS = ALL_KINDS.filter(isDrawn);
  /** Pixel tolerance relative to the canvas height: rounding of k × (up + down) only. */
  const tol = (height: number): number => 1e-9 * height;

  // Design row 24: every drawn Prop_Kind, `below` true and false, widths and heights in [50, 2000] (the shared `side`),
  // depths in [NEAR_M, 30] plus the edges NEAR_M, 3 and 30, with the projected size f / depth of the pinhole.
  const depth = fc.oneof(
    { weight: 9, arbitrary: fc.double({ min: NEAR_M, max: 30, noNaN: true }) },
    { weight: 1, arbitrary: fc.constantFrom(NEAR_M, REF_DEPTH, 30) },
  );
  const prop = fc.record({ kind: fc.constantFrom(...DRAWN_KINDS), below: fc.boolean(), width: side, height: side });
  /** The box height in pixels at one depth, with size = f / depth and f = (width / 2) / tan(FOV_DEG / 2). */
  const boxPx = (p: { kind: Drawn; below: boolean; width: number; height: number }, d: number): number => {
    const f = p.width / 2 / Math.tan((FOV_DEG * Math.PI) / 360);
    const { up, down } = propBox(p.kind, p.below);
    return propScale(p.kind, p.below, f / d, d, p.width, p.height) * (up + down);
  };

  it('is at least 0.14 × height at a depth of 3 m or less, and at most 0.6 × height at every depth', () => {
    fc.assert(
      fc.property(prop, depth, (p, d) => {
        const px = boxPx(p, d);
        const tag = `${p.kind} below ${p.below} ${p.width}x${p.height} depth ${d}: ${px} px`;
        expect(Number.isFinite(px) && px > 0, tag).toBe(true);
        expect(px, tag).toBeLessThanOrEqual(MAX_FRAC * p.height + tol(p.height));
        if (d <= REF_DEPTH) expect(px, tag).toBeGreaterThanOrEqual(MIN_FRAC * p.height - tol(p.height));
        // The ON AIR lamp keeps 0.10 × height at every depth up to 12 m (20.27).
        if (p.kind === 'onAir' && d <= 12) expect(px, tag).toBeGreaterThanOrEqual(0.1 * p.height - tol(p.height));
      }),
      RUNS,
    );
  });

  it('does not grow as the depth grows', () => {
    fc.assert(
      fc.property(prop, depth, depth, (p, a, b) => {
        const [near, far] = a <= b ? [a, b] : [b, a];
        const pxNear = boxPx(p, near);
        const pxFar = boxPx(p, far);
        expect(pxFar, `${p.kind} below ${p.below} ${p.width}x${p.height} depth ${near} -> ${far}: ${pxNear} -> ${pxFar}`)
          .toBeLessThanOrEqual(pxNear + tol(p.height));
      }),
      RUNS,
    );
  });
});

// Feature: radio-visual-polish, Property 25: The carousel stands still in the room
// **Validates: Requirements 20.30, 20.32**
describe('Property 25: The carousel stands still in the room', () => {
  /** Requirement 20.30 in plain numbers, so the oracle does not read the module's constants. */
  const AHEAD = 4; // CAROUSEL_AHEAD_M
  const FLOOR_Y = -1.6; // −EYE_HEIGHT_M
  const TOL = 1e-9;
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  /** The oracle anchor in Listener_Space: (4·sin(a − f), −1.6, −4·cos(a − f)). */
  const oracle = (arrival: number, facingDeg: number): Vec3 => {
    const r = rad(arrival - facingDeg);
    return { x: AHEAD * Math.sin(r), y: FLOOR_Y, z: -AHEAD * Math.cos(r) };
  };
  /** A Listener_Space point at facing `facingDeg` turned back to the room frame (inverse of toListenerSpace). */
  const toRoom = (p: Vec3, facingDeg: number): Vec3 => {
    const t = rad(facingDeg);
    return { x: p.x * Math.cos(t) - p.z * Math.sin(t), y: p.y, z: p.x * Math.sin(t) + p.z * Math.cos(t) };
  };
  const expectClose = (p: Vec3, want: Vec3, tag: string): void => {
    expect(Math.abs(p.x - want.x), `${tag} x ${p.x} vs ${want.x}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(p.y - want.y), `${tag} y ${p.y} vs ${want.y}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(p.z - want.z), `${tag} z ${p.z} vs ${want.z}`).toBeLessThanOrEqual(TOL);
  };
  const carouselAnchors = (anchors: readonly PropAnchor[]): PropAnchor[] => anchors.filter((a) => a.kind === 'carousel');

  // Design row 25: one carousel light with h < SELF_M (the shared `selfCarousel`, always present here), 0 to 3 more
  // carousel lights on a circle of radius [0, 6] at orbit phases from fc.double (the bells at any orbit phase), and
  // the shared `lightSpec` lights around them (any kind, carousel included, some NaN points).
  const self = selfCarousel.filter((s): s is NonNullable<typeof s> => s !== undefined);
  const orbitLight = fc
    .record({ phase: fc.double(), radius: fc.double({ min: 0, max: 6, noNaN: true }), y: axis, alpha: alpha01 })
    .map(({ phase, radius, y, alpha }): LightSpec => ({
      x: radius * Math.sin(phase), y, z: -radius * Math.cos(phase), alpha, moving: true, kind: 'carousel',
    }));
  const orbits = fc.array(orbitLight, { maxLength: 3 });
  const others = fc.array(lightSpec, { maxLength: 4 });
  /** Finite angles for the exact oracle: the four headings plus any double in ±1e6 degrees, so a − f stays exact
   *  enough for 1e-9 m. Non-finite angles are checked by the invariant test below. */
  const finiteAngle = fc.oneof(fc.constantFrom(0, 90, 180, 270), fc.double({ min: -1e6, max: 1e6, noNaN: true }));

  it('gives exactly one carousel anchor at (4·sin(a − f), −1.6, −4·cos(a − f)), whatever the other carousel points', () => {
    fc.assert(
      fc.property(others, orbits, orbits, self, finiteAngle, finiteAngle, (rest, orbitsA, orbitsB, s, facingDeg, arrival) => {
        const want = oracle(arrival, facingDeg);
        const points = [orbitsA, orbitsB].map((o) => {
          const { lights, props } = buildFrame([[...rest, ...o], s]);
          const cs = carouselAnchors(propAnchors(lights, props, facingDeg, arrival));
          expect(cs, `facing ${facingDeg} arrival ${arrival}`).toHaveLength(1);
          const [c] = cs;
          if (!c) throw new Error('no carousel anchor');
          expect(c.rule).toBe('room');
          expect(c.base).toBe(true);
          expect(c.fixedYaw).toBe(false);
          expectClose(c.p, want, `facing ${facingDeg} arrival ${arrival}`);
          return c.p;
        });
        // The bells' orbit positions do not move it at all (20.30).
        expect(points[1]).toEqual(points[0]);
      }),
      RUNS,
    );
  });

  it('turned back by facingDeg, the carousel is at the same room point for every facingDeg (20.32)', () => {
    fc.assert(
      fc.property(others, orbits, self, finiteAngle, finiteAngle, finiteAngle, (rest, o, s, arrival, f1, f2) => {
        const { lights, props } = buildFrame([[...rest, ...o], s]);
        const room = { x: AHEAD * Math.sin(rad(arrival)), y: FLOOR_Y, z: -AHEAD * Math.cos(rad(arrival)) };
        for (const f of [f1, f2]) {
          const [c, ...more] = carouselAnchors(propAnchors(lights, props, f, arrival));
          expect(more).toHaveLength(0);
          if (!c) throw new Error('no carousel anchor');
          expectClose(toRoom(c.p, f), room, `arrival ${arrival} facing ${f}`);
        }
      }),
      RUNS,
    );
  });

  it('for any double facings (NaN and ±Infinity too) there is one carousel anchor on the floor, 4 m away', () => {
    fc.assert(
      fc.property(others, orbits, self, angle, angle, (rest, o, s, facingDeg, arrival) => {
        const { lights, props } = buildFrame([[...rest, ...o], s]);
        const cs = carouselAnchors(propAnchors(lights, props, facingDeg, arrival));
        expect(cs).toHaveLength(1);
        const [c] = cs;
        if (!c) throw new Error('no carousel anchor');
        const tag = `facing ${facingDeg} arrival ${arrival}: (${c.p.x}, ${c.p.y}, ${c.p.z})`;
        expect(c.p.y, tag).toBe(FLOOR_Y);
        expect(Math.abs(Math.hypot(c.p.x, c.p.z) - AHEAD), tag).toBeLessThanOrEqual(TOL);
      }),
      RUNS,
    );
  });

  it('at the real m_carousel node, the bells at any time leave the carousel at the same room point', () => {
    // story/maze.json (read only, parsed into WORLDS): the bells orbit and the waltz is a Self_Source.
    const maze = WORLDS.find((w) => w.id === 'maze');
    if (!maze?.nodes['m_carousel']) throw new Error('m_carousel missing from story/maze.json');
    const frameAt = (s: GameState, t: number): { lights: Light[]; props: Map<string, PropKind> } => {
      const blips = soundRadar(maze, s, t);
      const props = new Map<string, PropKind>(blips.map((b) => [b.id, propFor(b.soundRef).kind]));
      const lights: Light[] = [];
      for (const b of blips) {
        const p = blipToListenerPoint(b);
        if (p) lights.push({ id: b.id, p, distance: b.distance, alpha: lightAlpha(b.gain, b.distance), moving: b.moving });
      }
      return { lights, props };
    };
    const time = fc.double({ min: 0, max: 3600, noNaN: true });
    fc.assert(
      fc.property(facing, finiteAngle, time, time, (facingDeg, arrival, t1, t2) => {
        const s: GameState = { ...initialState(maze, 'en'), nodeId: 'm_carousel', facingDeg };
        const want = oracle(arrival, facingDeg);
        const room = { x: AHEAD * Math.sin(rad(arrival)), y: FLOOR_Y, z: -AHEAD * Math.cos(rad(arrival)) };
        const at = [t1, t2].map((t) => {
          const { lights, props } = frameAt(s, t);
          const cs = carouselAnchors(propAnchors(lights, props, facingDeg, arrival));
          expect(cs, `t ${t}`).toHaveLength(1);
          const [c] = cs;
          if (!c) throw new Error('no carousel anchor');
          expect(c.rule, `t ${t}`).toBe('room');
          expectClose(c.p, want, `facing ${facingDeg} arrival ${arrival} t ${t}`);
          expectClose(toRoom(c.p, facingDeg), room, `room, facing ${facingDeg} t ${t}`);
          return c.p;
        });
        expect(at[1], `t ${t1} -> ${t2}`).toEqual(at[0]);
      }),
      RUNS,
    );
  });
});
