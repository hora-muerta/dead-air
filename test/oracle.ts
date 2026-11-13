// Brute-force graph oracle, independent of src/engine/validate.ts. Only for level-1 graphs with 1..3 routes.
import type { World } from '../src/engine/types.ts';

function targets(world: World, id: string): string[] {
  const n = world.nodes[id];
  if (!n) return [];
  return n.exits.flatMap((e) => e.routes.map((r) => r.target)).filter((t) => t in world.nodes);
}

export function oracleReach(world: World): Set<string> {
  const seen = new Set<string>();
  if (!(world.startNodeId in world.nodes)) return seen;
  const stack = [world.startNodeId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...targets(world, id));
  }
  return seen;
}

export function oracleStructuralError(world: World): boolean {
  if (!(world.startNodeId in world.nodes)) return true;
  const reach = oracleReach(world);
  for (const n of Object.values(world.nodes)) {
    if (!reach.has(n.id)) return true;
    if (n.exits.some((e) => e.routes.some((r) => !(r.target in world.nodes)))) return true;
    if (!n.ending && targets(world, n.id).length === 0) return true;
  }
  return false;
}

/** True if some reachable non-ending node cannot reach an escaped ending (DFS per node). */
export function oracleNoEscape(world: World): boolean {
  const canEscape = (from: string): boolean => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const n = world.nodes[id];
      if (!n) continue;
      if (n.ending) { if (n.ending.escaped) return true; continue; }
      stack.push(...targets(world, id));
    }
    return false;
  };
  for (const id of oracleReach(world)) {
    const n = world.nodes[id]!;
    if (!n.ending && !canEscape(id)) return true;
  }
  return false;
}
