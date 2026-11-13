// World validator. Errors name the node id and the rule (Req 1, 4.4, 11.1, 12.2, 14.3, 16).
import { routeAt, usableTarget } from './graph.ts';
import { GLOBAL_COMMANDS, normalize, intentKey } from '../intent/matcher.ts';
import { LANGS, LEVELS, type Level, type Node, type World } from './types.ts';

export type Rule =
  | 'start'
  | 'dangling_target'
  | 'unreachable'
  | 'dead_end'
  | 'no_escape'
  | 'incomplete'
  | 'non_finite_position'
  | 'return_exit'
  | 'phrase_collision'
  | 'calmer'
  | 'intent_shape'
  | 'lock';

export const STRUCTURAL_RULES: readonly Rule[] = ['start', 'dangling_target', 'unreachable', 'dead_end'];

export interface ValidationError { nodeId: string; rule: Rule; message: string }

const finite = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n);

/** Nodes reachable from start at level L, using only usable routes. */
export function reachableAt(world: World, level: Level): Set<string> {
  const seen = new Set<string>();
  const start = world.nodes[world.startNodeId];
  if (!start || start.intensity > level) return seen;
  const queue = [world.startNodeId];
  seen.add(world.startNodeId);
  while (queue.length) {
    const id = queue.shift()!;
    const node = world.nodes[id];
    if (!node) continue;
    for (const e of node.exits) {
      const t = usableTarget(world, e, level);
      if (t !== undefined && !seen.has(t)) {
        seen.add(t);
        queue.push(t);
      }
    }
  }
  return seen;
}

/** Nodes that can reach an escaped ending at level L (reverse search). */
function canEscapeAt(world: World, level: Level): Set<string> {
  const good = new Set<string>();
  for (const n of Object.values(world.nodes)) if (n.ending?.escaped && n.intensity <= level) good.add(n.id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of Object.values(world.nodes)) {
      if (good.has(n.id) || n.intensity > level || n.ending) continue;
      if (n.exits.some((e) => { const t = usableTarget(world, e, level); return t !== undefined && good.has(t); })) {
        good.add(n.id);
        changed = true;
      }
    }
  }
  return good;
}

function checkLanguages(node: Node, err: (rule: Rule, msg: string) => void): void {
  for (const lang of LANGS) {
    const a = node.narration?.[lang];
    if (!a || !a.audio || !a.transcript?.trim()) err('incomplete', `narration missing audio or transcript in "${lang}"`);
    else if (!finite(a.durationSec) || a.durationSec < 0 || a.durationSec > 90) err('incomplete', `narration duration invalid in "${lang}"`);
    node.hints.forEach((h, i) => {
      if (!h.text?.[lang]?.trim() || !h.audio?.[lang]) err('incomplete', `hint ${i} missing text or audio in "${lang}"`);
    });
    for (const e of node.exits) if (!e.phrases?.[lang]?.length) err('incomplete', `exit "${e.id}" has no phrases in "${lang}"`);
    for (const a2 of node.intents) if (!a2.phrases?.[lang]?.length) err('incomplete', `intent "${intentKey(a2)}" has no phrases in "${lang}"`);
  }
}

export function validateWorld(world: World): ValidationError[] {
  const errors: ValidationError[] = [];
  const add = (nodeId: string, rule: Rule, message: string) => errors.push({ nodeId, rule, message });
  const nodes = Object.values(world.nodes);
  if (world.bulletin) {
    for (const lang of LANGS) for (const k of ['intro', 'outro', 'noName'] as const) {
      const a = world.bulletin[k]?.[lang];
      if (!a?.audio || !a.transcript?.trim()) add('(world)', 'incomplete', `bulletin ${k} missing in "${lang}"`);
    }
  }

  if (!world.nodes[world.startNodeId]) add(world.startNodeId, 'start', 'startNodeId does not name a node');
  else if (world.nodes[world.startNodeId]!.intensity !== 1) add(world.startNodeId, 'start', 'start node must be level 1');

  for (const n of nodes) {
    if (n.id !== Object.keys(world.nodes).find((k) => world.nodes[k] === n)) add(n.id, 'intent_shape', 'node id does not match its key');
    for (const e of n.exits) {
      for (const r of e.routes) if (!world.nodes[r.target]) add(n.id, 'dangling_target', `exit "${e.id}" routes to missing node "${r.target}"`);
    }
  }

  const reach = new Map<Level, Set<string>>(LEVELS.map((L) => [L, reachableAt(world, L)]));
  const escape = new Map<Level, Set<string>>(LEVELS.map((L) => [L, canEscapeAt(world, L)]));

  for (const n of nodes) {
    const err = (rule: Rule, msg: string) => add(n.id, rule, msg);
    const levelsReached = LEVELS.filter((L) => reach.get(L)!.has(n.id));
    if (world.nodes[world.startNodeId] && levelsReached.length === 0) err('unreachable', 'not reachable from start at any level');

    if (!n.ending) {
      if (n.exits.length === 0) err('dead_end', 'non-ending node has no exits');
      for (const L of levelsReached) {
        if (!n.exits.some((e) => usableTarget(world, e, L) !== undefined)) err('dead_end', `no usable exit at level ${L}`);
        if (!escape.get(L)!.has(n.id)) err('no_escape', `no escape ending reachable at level ${L}`);
      }
    }

    checkLanguages(n, err);
    if (![n.position.x, n.position.y, n.position.z].every(finite)) err('non_finite_position', 'node position not finite');
    for (const s of n.sources) {
      if (![s.position?.x, s.position?.y, s.position?.z].every(finite)) err('non_finite_position', `source "${s.id}" position not finite`);
    }

    // Reversible exits: at every level where this node is reachable, the return exit at the target leads back.
    for (const e of n.exits) {
      if (e.oneWay) continue;
      if (!e.returnExitId) { err('return_exit', `exit "${e.id}" is not oneWay and has no returnExitId`); continue; }
      for (const L of levelsReached) {
        const t = usableTarget(world, e, L);
        if (t === undefined) continue;
        const back = world.nodes[t]!.exits.find((x) => x.id === e.returnExitId);
        const r = back ? routeAt(back, L) : undefined;
        if (!back || !r || r.target !== n.id) err('return_exit', `exit "${e.id}" at level ${L}: "${t}.${e.returnExitId}" does not lead back`);
      }
    }

    // No phrase shared by two different intents in one language (globals included).
    for (const lang of LANGS) {
      const owner = new Map<string, string>();
      for (const g of Object.keys(GLOBAL_COMMANDS[lang])) owner.set(normalize(g), `global:${normalize(g)}`);
      const claim = (p: string, key: string) => {
        const k = normalize(p);
        if (!k) return;
        const o = owner.get(k);
        if (o && o !== key) err('phrase_collision', `phrase "${p}" (${lang}) used by ${o} and ${key}`);
        else owner.set(k, key);
      };
      for (const a of n.intents) for (const p of a.phrases?.[lang] ?? []) claim(p, intentKey(a));
      for (const e of n.exits) for (const p of e.phrases?.[lang] ?? []) claim(p, `go:${e.id}`);
    }

    for (const a of n.intents) {
      if (a.intent === 'go' && !n.exits.some((e) => e.id === a.exitId)) err('intent_shape', `intent go names missing exit "${a.exitId}"`);
      if (a.intent === 'turn' && a.deltaDeg !== 90 && a.deltaDeg !== -90) err('intent_shape', 'turn intent needs deltaDeg 90 or -90');
    }

    // Locks: the exit and the lock belong to the same node, both languages complete, and the player is never stuck:
    // a lock node needs a hint ladder (its last step must give the answer; authors check the text).
    const lockedExits = n.exits.filter((e) => e.requiresLock);
    for (const e of lockedExits) if (!n.lock || n.lock.id !== e.requiresLock) err('lock', `exit "${e.id}" requires lock "${e.requiresLock}" that is not on this node`);
    if (n.lock) {
      const l = n.lock;
      const opened = n.exits.find((e) => e.id === l.opensExitId);
      if (!opened) err('lock', `lock "${l.id}" opens missing exit "${l.opensExitId}"`);
      else if (opened.requiresLock !== l.id) err('lock', `exit "${l.opensExitId}" is not marked requiresLock "${l.id}"`);
      for (const lang of LANGS) {
        if (!l.answers?.[lang]?.some((a) => normalize(a).length > 0)) err('lock', `lock "${l.id}" has no answer in "${lang}"`);
        for (const k of ['prompt', 'solved', 'wrong'] as const) {
          const a = l[k]?.[lang];
          if (!a?.audio || !a.transcript?.trim()) err('incomplete', `lock "${l.id}" ${k} missing in "${lang}"`);
        }
      }
      if (n.hints.length < 2) err('lock', `lock node needs at least 2 hints so no player is stuck`);
    }
    if (n.bulletin && !world.bulletin) err('incomplete', 'node replays the bulletin but the world has none');

    if (n.intensity > 1) {
      const c = n.calmerNodeId ? world.nodes[n.calmerNodeId] : undefined;
      if (!c) err('calmer', 'intensity > 1 needs an existing calmerNodeId');
      else if (c.intensity >= n.intensity) err('calmer', `calmerNodeId "${c.id}" is not calmer`);
    }
  }
  return errors;
}

export function formatErrors(errors: ValidationError[]): string {
  return errors.map((e) => `[${e.rule}] ${e.nodeId}: ${e.message}`).join('\n');
}
