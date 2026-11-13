import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseWorld } from '../src/engine/serialize.ts';
import { validateWorld, reachableAt } from '../src/engine/validate.ts';
import { initialState, resolveUtterance, step } from '../src/engine/step.ts';
import { matchUtterance } from '../src/intent/matcher.ts';
import { availableExits } from '../src/engine/graph.ts';
import type { GameState, Intent, Lang, Level } from '../src/engine/types.ts';
import { arbIntentSequence } from './arbitraries.ts';

const tower = parseWorld(readFileSync('story/tower.json', 'utf8'));
const LEVELS: Level[] = [1, 2, 3];

describe('Tower data', () => {
  it('passes the validator', () => {
    expect(validateWorld(tower)).toEqual([]);
  });
  it('has 13 nodes, starts on floor 6, has exactly one escape ending', () => {
    expect(Object.keys(tower.nodes)).toHaveLength(13);
    expect(tower.nodes[tower.startNodeId]!.position.y).toBe(15);
    expect(Object.values(tower.nodes).filter((n) => n.ending?.escaped)).toHaveLength(1);
  });
  it('end_door is only reachable at intensity 3; f4_door only at 2 and 3', () => {
    expect(reachableAt(tower, 1).has('end_door')).toBe(false);
    expect(reachableAt(tower, 2).has('end_door')).toBe(false);
    expect(reachableAt(tower, 3).has('end_door')).toBe(true);
    expect(reachableAt(tower, 1).has('f4_door')).toBe(false);
    expect(reachableAt(tower, 2).has('f4_door')).toBe(true);
  });
  it('narration fits the 90 s budget at a slow radio pace (~2.3 words/s)', () => {
    for (const n of Object.values(tower.nodes)) {
      for (const lang of ['en', 'es'] as Lang[]) {
        const words = n.narration[lang].transcript.split(/\s+/).length;
        expect(words / 2.3, `${n.id}/${lang}`).toBeLessThan(90);
      }
    }
  });
  it('random play never leaves the graph and never breaks the intensity invariant', () => {
    fc.assert(
      fc.property(fc.constantFrom<Lang>('en', 'es'), arbIntentSequence, (lang, seq) => {
        let s = initialState(tower, lang);
        for (const i of seq) {
          s = step(tower, s, i);
          expect(tower.nodes[s.nodeId]!.intensity).toBeLessThanOrEqual(s.intensity);
        }
      }),
      { numRuns: 500 },
    );
  });
});

function say(s: GameState, lang: Lang, text: string): GameState {
  const intent: Intent = resolveUtterance(tower, s, text, matchUtterance);
  expect(intent.type, `"${text}" at ${s.nodeId}`).not.toBe('none');
  return step(tower, s, intent);
}

describe('Tower keypad lock', () => {
  const atLobby = () => { let s = initialState(tower, 'en'); for (let i = 0; i < 5; i++) s = step(tower, s, { type: 'advance' }); return s; };
  it('wrong codes never open it; help reveals the code by the last hint', () => {
    let s = atLobby();
    for (const t of ['one two', '37', 'seven', 'three seven', 'open sesame']) {
      s = step(tower, s, { type: 'answer', text: t });
      expect(s.unlocked).toEqual([]);
      expect(s.nodeId).toBe('f1_lobby');
    }
    let text = '';
    for (let i = 0; i < 3; i++) { s = step(tower, s, { type: 'help' }); text += s.events.map((e) => (e.kind === 'announce' ? e.text : '')).join(' '); }
    expect(text).toMatch(/seven three/i);
  });
});

describe('Tower playthrough (Req 12.4)', () => {
  for (const level of LEVELS) {
    it(`escapes by voice in English at intensity ${level}`, () => {
      let s = step(tower, initialState(tower, 'en'), { type: 'set_intensity', level });
      for (const line of ['go down', 'take the stairs down', 'go down', 'go down', 'go down', 'try the door']) s = say(s, 'en', line);
      expect(s.nodeId).toBe('f1_lobby'); // the keypad stops you
      s = say(s, 'en', 'the code is seven three');
      expect(s.ended).toEqual({ endingId: 'escape', escaped: true });
    });
    it(`escapes by voice in Spanish at intensity ${level}`, () => {
      let s = step(tower, initialState(tower, 'es'), { type: 'set_intensity', level });
      for (const line of ['Baja.', 'baja las escaleras', 'BAJA', 'escaleras abajo', 'baja', 'intenta la puerta']) s = say(s, 'es', line);
      expect(s.nodeId).toBe('f1_lobby');
      s = say(s, 'es', 'Siete, tres.');
      expect(s.ended).toEqual({ endingId: 'escape', escaped: true });
    });
  }
  it('escapes with keyboard/touch only (advance = swipe up), no microphone', () => {
    let s = initialState(tower, 'en');
    for (let i = 0; i < 6; i++) s = step(tower, s, { type: 'advance' });
    expect(s.nodeId).toBe('f1_lobby');
    expect(s.events).toContainEqual({ kind: 'play_cue', cue: 'locked' });
    s = step(tower, s, { type: 'answer', text: '73' }); // typed in the answer field
    expect(s.ended?.escaped).toBe(true);
  });
  it('the elevator that lies ends badly', () => {
    let s = initialState(tower, 'en');
    s = say(s, 'en', 'go down');
    s = say(s, 'en', 'take the elevator');
    s = say(s, 'en', 'press the button');
    expect(s.ended).toEqual({ endingId: 'elevator', escaped: false });
  });
  it('opening 4C at intensity 3 ends badly, lowering intensity there moves to the calm door', () => {
    let s = step(tower, initialState(tower, 'en'), { type: 'set_intensity', level: 3 });
    s = say(s, 'en', 'go down');
    s = say(s, 'en', 'go down');
    s = say(s, 'en', 'go to 4c');
    expect(s.nodeId).toBe('f4_door');
    const calm = step(tower, s, { type: 'set_intensity', level: 1 });
    expect(calm.nodeId).toBe('f4_door_calm');
    s = say(s, 'en', 'let it in');
    expect(s.ended).toEqual({ endingId: 'door', escaped: false });
  });
  it('two unmatched answers offer numbered options at the start', () => {
    let s = initialState(tower, 'en');
    s = step(tower, s, matchUtterance(tower.nodes[s.nodeId]!, 'en', 'banana'));
    s = step(tower, s, matchUtterance(tower.nodes[s.nodeId]!, 'en', 'potato'));
    const ev = s.events.find((e) => e.kind === 'offer_options');
    expect(ev).toEqual({ kind: 'offer_options', exitIds: availableExits(tower, tower.nodes.f6_landing!, 1).map((e) => e.id) });
  });
});
