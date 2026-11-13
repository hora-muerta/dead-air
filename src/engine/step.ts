// Pure engine: (world, state, intent) -> state. No I/O, no clock, no randomness.
// Effects are returned as data in state.events (only those of the last step).
import { availableExits, usableTarget } from './graph.ts';
import { containsAnswer } from '../intent/answer.ts';
import type { Asset, EngineEvent, Exit, GameState, Heading, Intent, Lang, Level, Lock, Node, SysSay, World } from './types.ts';

const MAX_CALMER_HOPS = 8;

function nodeOf(world: World, id: string): Node {
  const n = world.nodes[id];
  if (!n) throw new Error(`unknown node "${id}" in world "${world.id}"`);
  return n;
}

function norm360(deg: number): Heading {
  const d = ((deg % 360) + 360) % 360;
  return d as Heading;
}

function angleDiff(a: number, b: number): number {
  const d = Math.abs(norm360(a) - norm360(b));
  return Math.min(d, 360 - d);
}

function exitLabel(exit: Exit, lang: Lang): string {
  return exit.phrases[lang][0] ?? exit.id;
}

/** Events emitted on entering a node, and the resulting state fields. */
function enter(world: World, base: GameState, nodeId: string, events: EngineEvent[]): GameState {
  const node = nodeOf(world, nodeId);
  const visited = base.visited.includes(nodeId) ? base.visited : [...base.visited, nodeId];
  events.push({ kind: 'set_scene', nodeId });
  events.push({ kind: 'play_narration', ref: node.narration[base.lang].audio });
  events.push({ kind: 'announce', text: node.narration[base.lang].transcript });
  if (node.bulletin && world.bulletin) events.push({ kind: 'bulletin' });
  let ended = base.ended;
  if (node.ending) {
    ended = { endingId: node.ending.id, escaped: node.ending.escaped };
    events.push({ kind: 'ending', endingId: node.ending.id, escaped: node.ending.escaped });
  }
  return { ...base, nodeId, visited, hintsGiven: 0, idleSec: 0, unmatchedCount: 0, ended };
}

export function initialState(world: World, lang: Lang, playerName: string | null = null): GameState {
  const base: GameState = {
    worldId: world.id,
    nodeId: world.startNodeId,
    facingDeg: 0,
    lang,
    intensity: 1,
    visited: [],
    idleSec: 0,
    hintsGiven: 0,
    unmatchedCount: 0,
    ended: null,
    unlocked: [],
    playerName,
    events: [],
  };
  const events: EngineEvent[] = [];
  if (world.bulletinAtStart && world.bulletin) events.push({ kind: 'bulletin' });
  const s = enter(world, base, world.startNodeId, events);
  return { ...s, events };
}

function say(events: EngineEvent[], a: Asset): void {
  events.push({ kind: 'play_narration', ref: a.audio });
  events.push({ kind: 'announce', text: a.transcript });
}

/** The lock at this node if it is still closed. */
export function activeLock(world: World, state: GameState): Lock | undefined {
  const lock = world.nodes[state.nodeId]?.lock;
  return lock && !state.unlocked.includes(lock.id) ? lock : undefined;
}

/** Engine-side check (rule 1): only the authored answers, or the player's own name where allowed, open a lock. */
export function solvesLock(lock: Lock, lang: Lang, text: string, playerName: string | null): boolean {
  const answers = [...lock.answers.en, ...lock.answers.es];
  if (lock.acceptPlayerName && playerName) answers.push(playerName);
  return answers.some((a) => containsAnswer(text, a));
}

function move(world: World, state: GameState, exit: Exit | undefined, events: EngineEvent[]): GameState {
  if (state.ended) {
    events.push({ kind: 'play_cue', cue: 'bump' });
    return state;
  }
  const target = exit ? usableTarget(world, exit, state.intensity) : undefined;
  if (exit && target !== undefined && exit.requiresLock && !state.unlocked.includes(exit.requiresLock)) {
    const lock = world.nodes[state.nodeId]?.lock;
    events.push({ kind: 'play_cue', cue: 'locked' });
    if (lock) say(events, lock.prompt[state.lang]);
    return state;
  }
  if (!exit || target === undefined) {
    events.push({ kind: 'play_cue', cue: 'bump' });
    events.push({ kind: 'announce', text: state.lang === 'es' ? 'No hay paso por aquí.' : 'There is no way through here.', sys: { kind: 'no_way' } });
    return state;
  }
  return enter(world, state, target, events);
}

function exitAhead(node: Node, facing: number): Exit | undefined {
  return node.exits.find((e) => angleDiff(e.headingDeg, facing) < 45);
}

function describeExits(world: World, state: GameState, node: Node): { text: string; sys: SysSay } {
  const exits = availableExits(world, node, state.intensity);
  if (exits.length === 0) return { text: state.lang === 'es' ? 'No hay salidas.' : 'There are no exits.', sys: { kind: 'no_exits' } };
  const list = exits.map((e, i) => `${i + 1}: ${exitLabel(e, state.lang)}`).join('. ');
  return { text: (state.lang === 'es' ? 'Opciones. ' : 'Options. ') + list, sys: { kind: 'options', exitIds: exits.map((e) => e.id) } };
}

export function step(world: World, state: GameState, intent: Intent): GameState {
  const events: EngineEvent[] = [];
  const node = nodeOf(world, state.nodeId);

  if (intent.type === 'tick') {
    const dt = Number.isFinite(intent.dtSec) && intent.dtSec > 0 ? intent.dtSec : 0;
    const idleSec = state.idleSec + dt;
    let hintsGiven = state.hintsGiven;
    while (hintsGiven < node.hints.length) {
      const h = node.hints[hintsGiven];
      if (!h || h.afterIdleSec > idleSec) break;
      events.push({ kind: 'play_hint', ref: h.audio[state.lang] });
      events.push({ kind: 'announce', text: h.text[state.lang] });
      hintsGiven += 1;
    }
    return { ...state, idleSec, hintsGiven, events };
  }

  // Every non-tick intent resets idle time; every intent other than 'none' resets the unmatched count.
  let s: GameState = { ...state, idleSec: 0, unmatchedCount: intent.type === 'none' ? state.unmatchedCount : 0 };

  switch (intent.type) {
    case 'turn': {
      const facingDeg = norm360(s.facingDeg + intent.deltaDeg);
      events.push({ kind: 'set_listener', facingDeg });
      events.push({ kind: 'play_cue', cue: 'turn' });
      const ahead = exitAhead(node, facingDeg);
      if (world.echo) events.push({ kind: 'play_cue', cue: ahead && usableTarget(world, ahead, s.intensity) !== undefined ? 'echo_open' : 'echo_wall' });
      if (ahead && usableTarget(world, ahead, s.intensity) !== undefined) {
        events.push({ kind: 'announce', text: exitLabel(ahead, s.lang), sys: { kind: 'exit', exitId: ahead.id } });
      }
      s = { ...s, facingDeg };
      break;
    }
    case 'advance':
      s = move(world, s, exitAhead(node, s.facingDeg), events);
      break;
    case 'go':
      s = move(world, s, node.exits.find((e) => e.id === intent.exitId), events);
      break;
    case 'act': {
      const ahead = exitAhead(node, s.facingDeg);
      if (ahead && (ahead.verb === 'open' || ahead.verb === 'press')) {
        s = move(world, s, ahead, events);
      } else {
        events.push({ kind: 'set_scene', nodeId: s.nodeId });
        events.push({ kind: 'announce', ...describeExits(world, s, node) });
      }
      break;
    }
    case 'listen':
      events.push({ kind: 'set_scene', nodeId: s.nodeId });
      events.push({ kind: 'announce', ...describeExits(world, s, node) });
      break;
    case 'repeat':
      events.push({ kind: 'play_narration', ref: node.narration[s.lang].audio });
      events.push({ kind: 'announce', text: node.narration[s.lang].transcript });
      break;
    case 'menu':
      events.push({ kind: 'show_menu' });
      break;
    case 'help': {
      // Help gives the next step of the hint ladder (the last one repeats), so asking is never worse than waiting.
      const i = Math.min(s.hintsGiven, node.hints.length - 1);
      const h = node.hints[i];
      if (h) {
        events.push({ kind: 'play_hint', ref: h.audio[s.lang] });
        events.push({ kind: 'announce', text: h.text[s.lang] });
        s = { ...s, hintsGiven: Math.min(node.hints.length, s.hintsGiven + 1) };
      }
      events.push({ kind: 'announce', ...describeExits(world, s, node) });
      break;
    }
    case 'set_lang':
      s = { ...s, lang: intent.lang };
      events.push({ kind: 'play_narration', ref: node.narration[intent.lang].audio });
      events.push({ kind: 'announce', text: node.narration[intent.lang].transcript });
      break;
    case 'set_intensity': {
      s = { ...s, intensity: intent.level };
      let cur = node;
      let hops = 0;
      while (cur.intensity > intent.level && cur.calmerNodeId && hops < MAX_CALMER_HOPS) {
        cur = nodeOf(world, cur.calmerNodeId);
        hops += 1;
      }
      if (cur.intensity > intent.level) {
        // Invalid data (validator forbids it): fall back to the start node rather than break the invariant.
        cur = nodeOf(world, world.startNodeId);
      }
      if (cur.id !== s.nodeId) s = enter(world, s, cur.id, events);
      events.push({ kind: 'announce', text: (s.lang === 'es' ? 'Intensidad ' : 'Intensity ') + String(intent.level), sys: { kind: 'intensity', level: intent.level } });
      break;
    }
    case 'ambiguous':
      events.push({ kind: 'clarify', candidates: [...intent.candidates] });
      break;
    case 'answer': {
      const lock = activeLock(world, s);
      if (!lock || s.ended) {
        s = { ...s, unmatchedCount: state.unmatchedCount + 1 };
        events.push({ kind: 'reask' });
        break;
      }
      if (solvesLock(lock, s.lang, intent.text, s.playerName)) {
        s = { ...s, unlocked: [...s.unlocked, lock.id] };
        events.push({ kind: 'play_cue', cue: 'unlock' });
        events.push({ kind: 'lock_open', lockId: lock.id });
        say(events, lock.solved[s.lang]);
        s = move(world, s, node.exits.find((e) => e.id === lock.opensExitId), events);
      } else {
        events.push({ kind: 'play_cue', cue: 'gesture_fail' });
        say(events, lock.wrong[s.lang]);
      }
      break;
    }
    case 'none': {
      const unmatchedCount = s.unmatchedCount + 1;
      s = { ...s, unmatchedCount };
      if (unmatchedCount === 1) {
        events.push({ kind: 'reask' });
      } else {
        const exitIds = availableExits(world, node, s.intensity).map((e) => e.id);
        events.push({ kind: 'offer_options', exitIds });
        events.push({ kind: 'announce', ...describeExits(world, s, node) });
      }
      break;
    }
  }
  return { ...s, events };
}

export type { Level };

/**
 * Speech or typed text -> intent, as the shell must do it: authored phrases first; if nothing matches and a lock is
 * waiting here, the text is an answer attempt. A live model never sees this path's answers.
 */
export function resolveUtterance(world: World, state: GameState, text: string, match: (node: Node, lang: Lang, text: string) => Intent): Intent {
  const node = world.nodes[state.nodeId];
  if (!node) return { type: 'none' };
  const intent = match(node, state.lang, text);
  if (intent.type === 'none' && activeLock(world, state)) return { type: 'answer', text };
  return intent;
}
