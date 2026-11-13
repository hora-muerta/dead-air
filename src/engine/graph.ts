import type { Exit, Level, Node, Route, World } from './types.ts';

/** First route of an exit valid at level L (first match wins). */
export function routeAt(exit: Exit, level: Level): Route | undefined {
  return exit.routes.find((r) => r.minIntensity <= level && level <= r.maxIntensity);
}

/** Target of an exit at level L if the route exists, the target exists and is allowed at L. */
export function usableTarget(world: World, exit: Exit, level: Level): string | undefined {
  const r = routeAt(exit, level);
  if (!r) return undefined;
  const t = world.nodes[r.target];
  if (!t || t.intensity > level) return undefined;
  return r.target;
}

/** Exits of a node usable at level L. */
export function availableExits(world: World, node: Node, level: Level): Exit[] {
  return node.exits.filter((e) => usableTarget(world, e, level) !== undefined);
}

export function isTurnable(deg: number): boolean {
  return deg === 0 || deg === 90 || deg === 180 || deg === 270;
}
