import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseWorld } from '../src/engine/serialize.ts';
import { validateWorld } from '../src/engine/validate.ts';
import { initialState, resolveUtterance, step } from '../src/engine/step.ts';
import { matchUtterance } from '../src/intent/matcher.ts';
import { checkText } from '../tools/content-check.ts';
import type { GameState, Lang, World } from '../src/engine/types.ts';
import { arbIntentSequence } from './arbitraries.ts';

const load = (id: string) => parseWorld(readFileSync(`story/${id}.json`, 'utf8'));
const WORLDS: World[] = ['tower', 'maze', 'booth'].map(load);
const say = (w: World, s: GameState, t: string) => {
  const i = resolveUtterance(w, s, t, matchUtterance);
  expect(i.type, `"${t}" at ${s.nodeId}`).not.toBe('none');
  return step(w, s, i);
};

describe('all stations', () => {
  it('three distinct dial frequencies in order 88.3, 94.7, 101.1', () => {
    expect(WORLDS.map((w) => w.dial)).toEqual([88.3, 94.7, 101.1]);
  });
  for (const w of WORLDS) {
    it(`${w.id}: validator clean, content check clean, one escape at least`, () => {
      expect(validateWorld(w)).toEqual([]);
      expect(Object.values(w.nodes).some((n) => n.ending?.escaped)).toBe(true);
      for (const n of Object.values(w.nodes)) for (const l of ['en', 'es'] as Lang[]) expect(checkText(n.id, n.narration[l].transcript)).toEqual([]);
    });
    it(`${w.id}: random play keeps the invariants`, () => {
      fc.assert(
        fc.property(fc.constantFrom<Lang>('en', 'es'), arbIntentSequence, (lang, seq) => {
          let s = initialState(w, lang, 'Ana');
          for (const i of seq) {
            s = step(w, s, i);
            expect(w.nodes[s.nodeId]).toBeDefined();
            if (s.ended?.escaped) for (const n of Object.values(w.nodes)) if (n.lock && n.exits.some((e) => e.requiresLock && e.routes.some((r) => r.target === s.nodeId))) expect(s.unlocked).toContain(n.lock.id);
          }
        }),
        { numRuns: 300 },
      );
    });
  }
});

describe('Mirror Maze (94.7)', () => {
  const maze = WORLDS[1]!;
  it('escapes in English: follow the music, count four bells', () => {
    let s = initialState(maze, 'en');
    for (const t of ['go in', 'the right path', 'follow the music', 'the gate', 'open the gate']) s = say(maze, s, t);
    expect(s.nodeId).toBe('m_gate');
    s = say(maze, s, 'there are four');
    expect(s.ended).toEqual({ endingId: 'gate', escaped: true });
  });
  it('escapes in Spanish', () => {
    let s = initialState(maze, 'es');
    for (const t of ['entra', 'el camino de la derecha', 'sigue la música', 'la reja']) s = say(maze, s, t);
    s = say(maze, s, 'Cuatro.');
    expect(s.ended?.escaped).toBe(true);
  });
  it('turning gives an echo cue: long toward an opening, dead toward glass', () => {
    let s = initialState(maze, 'en');
    s = step(maze, s, { type: 'turn', deltaDeg: 90 });
    expect(s.events).toContainEqual({ kind: 'play_cue', cue: 'echo_wall' });
    s = step(maze, s, { type: 'turn', deltaDeg: -90 });
    expect(s.events).toContainEqual({ kind: 'play_cue', cue: 'echo_open' });
  });
  it('the bells orbit (a real moving source)', () => {
    expect(maze.nodes.m_carousel!.sources.find((x) => x.id === 'bells')!.orbit).toBeDefined();
  });
});

describe('The Booth (101.1)', () => {
  const booth = WORLDS[2]!;
  const toBooth = (lang: Lang, name: string | null) => {
    let s = initialState(booth, lang, name);
    for (const t of lang === 'en' ? ['the hallway', 'the booth'] : ['el pasillo', 'la cabina']) s = say(booth, s, t);
    return s;
  };
  it('saying your own name signs off (the twist)', () => {
    let s = toBooth('en', 'Valentina');
    s = say(booth, s, 'my name is Valentina');
    expect(s.ended).toEqual({ endingId: 'dawn', escaped: true });
  });
  it('without a name, "I am the missing one" works; in Spanish "soy quien falta"', () => {
    expect(say(booth, toBooth('en', null), 'I am the missing one').ended?.escaped).toBe(true);
    expect(say(booth, toBooth('es', null), 'soy quien falta').ended?.escaped).toBe(true);
  });
  it("someone else's name does not open it", () => {
    const s = say(booth, toBooth('en', 'Valentina'), 'Roberto');
    expect(s.ended).toBeNull();
    expect(s.unlocked).toEqual([]);
  });
  it('the phone and the tape replay the bulletin', () => {
    let s = initialState(booth, 'en', 'Ana');
    s = say(booth, s, 'answer the phone');
    expect(s.events).toContainEqual({ kind: 'bulletin' });
  });
  it('narration sits behind the head on this station', () => {
    expect(booth.narrationStyle).toBe('behind');
  });
});

describe('Tower bulletin', () => {
  it('plays when the radio is switched on', () => {
    expect(initialState(WORLDS[0]!, 'en').events[0]).toEqual({ kind: 'bulletin' });
  });
});
