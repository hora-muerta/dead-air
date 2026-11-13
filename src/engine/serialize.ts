import { LANGS, LEVELS, type GameState, type World } from './types.ts';

export class SchemaError extends Error {}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function serializeWorld(world: World): string {
  return JSON.stringify(world, null, 2);
}

export function parseWorld(text: string): World {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    throw new SchemaError(`world is not valid JSON: ${(e as Error).message}`);
  }
  if (!isObj(v)) throw new SchemaError('world must be an object');
  if (v.schemaVersion !== 1) throw new SchemaError(`unsupported schemaVersion ${String(v.schemaVersion)} (expected 1)`);
  if (typeof v.id !== 'string' || typeof v.startNodeId !== 'string') throw new SchemaError('world needs id and startNodeId');
  if (!isObj(v.nodes)) throw new SchemaError('world.nodes must be an object');
  if (typeof v.dial !== 'number' || (v.narrationStyle !== 'radio' && v.narrationStyle !== 'behind')) throw new SchemaError('world needs dial and narrationStyle');
  for (const [k, n] of Object.entries(v.nodes)) {
    if (!isObj(n) || n.id !== k) throw new SchemaError(`node "${k}" is malformed or its id does not match`);
    if (!Array.isArray(n.exits) || !Array.isArray(n.sources) || !Array.isArray(n.hints) || !Array.isArray(n.intents)) {
      throw new SchemaError(`node "${k}" needs exits, sources, hints and intents arrays`);
    }
    if (!isObj(n.narration)) throw new SchemaError(`node "${k}" needs narration`);
  }
  return v as unknown as World;
}

const SAVE_VERSION = 1;

export function serializeState(state: GameState): string {
  return JSON.stringify({ schemaVersion: SAVE_VERSION, state });
}

export function parseState(text: string): GameState {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new SchemaError('save is not valid JSON');
  }
  if (!isObj(v) || v.schemaVersion !== SAVE_VERSION || !isObj(v.state)) throw new SchemaError('unsupported save format');
  const s = v.state;
  const ok =
    typeof s.worldId === 'string' &&
    typeof s.nodeId === 'string' &&
    [0, 90, 180, 270].includes(s.facingDeg as number) &&
    LANGS.includes(s.lang as never) &&
    LEVELS.includes(s.intensity as never) &&
    Array.isArray(s.visited) &&
    typeof s.idleSec === 'number' &&
    typeof s.hintsGiven === 'number' &&
    typeof s.unmatchedCount === 'number' &&
    (s.ended === null || isObj(s.ended)) &&
    Array.isArray(s.unlocked) &&
    (s.playerName === null || typeof s.playerName === 'string') &&
    Array.isArray(s.events);
  if (!ok) throw new SchemaError('save state is malformed');
  return s as unknown as GameState;
}

/** Loader: a corrupt or old save is discarded; returns null so the caller restarts at startNodeId. */
export function loadSave(text: string | null, world: World): GameState | null {
  if (!text) return null;
  try {
    const s = parseState(text);
    if (s.worldId !== world.id || !world.nodes[s.nodeId]) return null;
    if (world.nodes[s.nodeId]!.intensity > s.intensity) return null;
    return s;
  } catch {
    return null;
  }
}
