// Property tests for the pure functions of radio-visual-polish (Requirement 2.10; design "Correctness Properties").
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { fmPosition } from '../src/player/dial.ts';
import {
  exitButtons,
  exitDirection,
  knownExitsStep,
  noKnownExits,
  type ExitDir,
  type KnownExits,
} from '../src/player/exits.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import type { EngineEvent, Heading, Lang, World } from '../src/engine/types.ts';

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
// Feature: radio-visual-polish, Property 3: Exit_Buttons show every Known_Exit of the node and nothing more
// **Validates: Requirements 7.2, 7.4, 7.8**
describe('Property 3: Exit_Buttons show every Known_Exit of the node and nothing more', () => {
  const DIR_RANK: Record<ExitDir, number> = { ahead: 0, left: 1, right: 2, behind: 3 };
  // GameState.facingDeg is a Heading; off-grid angles are covered by Property 2.
  const facing = fc.constantFrom<Heading>(0, 90, 180, 270);
  /** A world, one of its nodes, a folded Known_Exit set (ids of this node, of other nodes and unknown ids, no
   *  duplicate, owned by this node or by another), a facing, an unlocked list and a language. */
  const scenario = fc.constantFrom(...WORLDS).chain((w) => {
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
  it('gives one button per Known_Exit of the node, with locked and direction by definition, sorted by direction then set order', () => {
    fc.assert(
      fc.property(scenario, ({ node, known, facingDeg, unlocked, lang }) => {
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
      fc.property(scenario, ({ w, node, known, facingDeg, unlocked, lang }) => {
        const other = Object.keys(w.nodes).find((id) => id !== node.id);
        if (other === undefined) return;
        expect(exitButtons(node, { ...known, nodeId: other }, { facingDeg, unlocked, lang })).toEqual([]);
      }),
      RUNS,
    );
  });
});
