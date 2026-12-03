// Unit tests for the pure functions of radio-visual-polish (Requirement 2.10).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fmPosition, fmTicks } from '../src/player/dial.ts';
import { exitButtons, exitDirection, knownExitsStep, noKnownExits } from '../src/player/exits.ts';
import type { ExitDir, KnownExits } from '../src/player/exits.ts';
import { parseWorld } from '../src/engine/serialize.ts';
import { initialState, step } from '../src/engine/step.ts';
import type { EngineEvent, GameState, Heading, Intent, World } from '../src/engine/types.ts';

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
