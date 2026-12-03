// Exit_Buttons logic (radio-visual-polish Requirement 7; design "Exit_Buttons", D6, D12). Pure: no DOM, no storage,
// no clock. Every function returns a safe value on bad input and never throws.
import type { EngineEvent, GameState, Node } from '../engine/types.ts';

export type ExitDir = 'ahead' | 'right' | 'behind' | 'left';

/** Quarter index (0, 1, 2, 3) to direction, clockwise from ahead. */
const QUARTERS: readonly ExitDir[] = ['ahead', 'right', 'behind', 'left'];
/** Display order of the compass: ahead, left, right, behind (7.5, design D2). */
const DIR_ORDER: Record<ExitDir, number> = { ahead: 0, left: 1, right: 2, behind: 3 };

/** (headingDeg − facingDeg + 360) mod 360 → ahead 0, right 90, behind 180, left 270; any other angle to the nearest
 *  quarter; a non-finite input → 'ahead'. Agrees with main.ts's back rule (headingDeg === (facingDeg + 180) % 360). */
export function exitDirection(headingDeg: number, facingDeg: number): ExitDir {
  if (typeof headingDeg !== 'number' || typeof facingDeg !== 'number') return 'ahead';
  const d = headingDeg - facingDeg;
  if (!Number.isFinite(d)) return 'ahead';
  const rel = ((d % 360) + 360) % 360;
  return QUARTERS[Math.round(rel / 90) % 4] ?? 'ahead';
}

/** The Known_Exit set of one node: which node it belongs to and the exit ids named so far, in first-named order. */
export interface KnownExits { worldId: string; nodeId: string; ids: readonly string[] }

/** An empty set for a node (beginGame, restart, and the reset inside knownExitsStep). */
export function noKnownExits(worldId: string, nodeId: string): KnownExits {
  return { worldId, nodeId, ids: [] };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** The exit ids one event names, or an empty list for any other or malformed event (D6, 7.1). */
function namedIds(ev: unknown): string[] {
  if (!isObject(ev)) return [];
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  if (ev.kind === 'offer_options') return list(ev.exitIds);
  if (ev.kind === 'announce' && isObject(ev.sys)) {
    const sys = ev.sys;
    if (sys.kind === 'exit') return typeof sys.exitId === 'string' ? [sys.exitId] : [];
    if (sys.kind === 'options') return list(sys.exitIds);
  }
  return [];
}

/** Folds one step's events into the set (D6, 7.1, 7.3). A set_scene to a different node (or a different worldId)
 *  starts a fresh empty set at that node before reading the rest of the events; a set_scene to the same node keeps
 *  the set. offer_options adds each exitId; announce {sys:{kind:'exit',exitId}} adds that id; announce
 *  {sys:{kind:'options',exitIds}} adds each id. Ids are de-duplicated, first-named order kept. Any other event or
 *  malformed value changes nothing. If the final node is not `nodeId`, an empty set at `nodeId` is returned (safety). */
export function knownExitsStep(
  prev: KnownExits,
  worldId: string,
  nodeId: string,
  events: readonly EngineEvent[],
): KnownExits {
  const prevOk =
    isObject(prev) && prev.worldId === worldId && typeof prev.nodeId === 'string' && Array.isArray(prev.ids);
  let curNode = prevOk ? prev.nodeId : nodeId;
  let ids: string[] = prevOk ? prev.ids.filter((x) => typeof x === 'string') : [];
  const evs: readonly unknown[] = Array.isArray(events) ? events : [];
  for (const ev of evs) {
    if (isObject(ev) && ev.kind === 'set_scene') {
      if (typeof ev.nodeId === 'string' && ev.nodeId !== curNode) {
        curNode = ev.nodeId;
        ids = [];
      }
      continue;
    }
    for (const id of namedIds(ev)) if (!ids.includes(id)) ids.push(id);
  }
  if (curNode !== nodeId) return noKnownExits(worldId, nodeId);
  return { worldId, nodeId, ids };
}

export interface ExitButton { exitId: string; direction: ExitDir; label: string; locked: boolean }

/** The buttons to show (7.2, 7.5, 7.6, 7.8): one per Known_Exit id that is an exit of `node`, only while
 *  known.nodeId === node.id; direction = exitDirection(exit.headingDeg, state.facingDeg); label =
 *  exit.phrases[state.lang][0] ?? exit.id; locked = requiresLock set and not in state.unlocked. Sorted by direction
 *  (ahead, left, right, behind) then Known_Exit order. */
export function exitButtons(
  node: Node,
  known: KnownExits,
  state: Pick<GameState, 'facingDeg' | 'lang' | 'unlocked'>,
): ExitButton[] {
  if (!isObject(node) || !isObject(known) || !isObject(state)) return [];
  if (known.nodeId !== node.id || !Array.isArray(known.ids) || !Array.isArray(node.exits)) return [];
  const unlocked: readonly unknown[] = Array.isArray(state.unlocked) ? state.unlocked : [];
  const out: { b: ExitButton; order: number }[] = [];
  known.ids.forEach((id, order) => {
    const exit = node.exits.find((e) => isObject(e) && e.id === id);
    if (!exit) return;
    const phrase: unknown = exit.phrases?.[state.lang]?.[0];
    const label = typeof phrase === 'string' ? phrase : exit.id;
    const locked = typeof exit.requiresLock === 'string' && !unlocked.includes(exit.requiresLock);
    out.push({ b: { exitId: exit.id, direction: exitDirection(exit.headingDeg, state.facingDeg), label, locked }, order });
  });
  out.sort((a, z) => DIR_ORDER[a.b.direction] - DIR_ORDER[z.b.direction] || a.order - z.order);
  return out.map((x) => x.b);
}
