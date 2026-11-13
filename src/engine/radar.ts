// Pure helpers shared by the mixer (where to put each sound) and the front end (the sound radar Luis designs).
import { toListenerSpace } from '../adapters/spatial-math.ts';
import type { GameState, SourceSpec, Vec3, World } from './types.ts';

/** World position of a source at time t. Orbiting sources circle their `position` (counter-clockwise from above). */
export function sourcePositionAt(spec: SourceSpec, tSec: number): Vec3 {
  if (!spec.orbit) return { ...spec.position };
  const a = (2 * Math.PI * tSec) / spec.orbit.periodSec;
  return { x: spec.position.x + spec.orbit.radius * Math.cos(a), y: spec.position.y, z: spec.position.z + spec.orbit.radius * Math.sin(a) };
}

export interface RadarBlip {
  id: string;
  soundRef: string;
  azimuthDeg: number; // 0 = ahead, +90 = right, -90 = left, 180 = behind
  elevationDeg: number; // + above, - below
  distance: number; // metres
  gain: number; // authored gain, 0..1 (the front end may scale blip size with it)
  moving: boolean;
}

/** Every sound around the listener, in listener terms. Drives the visualizer; never needed to play the game. */
export function soundRadar(world: World, state: GameState, tSec: number): RadarBlip[] {
  const node = world.nodes[state.nodeId];
  if (!node) return [];
  return node.sources.map((s) => {
    const rel = toListenerSpace(sourcePositionAt(s, tSec), node.position, state.facingDeg);
    const horiz = Math.hypot(rel.x, rel.z);
    let az = (Math.atan2(rel.x, -rel.z) * 180) / Math.PI;
    if (az <= -180 + 1e-9) az = 180; // one value for "right behind": (-180, 180]
    return {
      id: s.id,
      soundRef: s.soundRef,
      azimuthDeg: az,
      elevationDeg: (Math.atan2(rel.y, horiz) * 180) / Math.PI,
      distance: Math.hypot(rel.x, rel.y, rel.z),
      gain: s.gain,
      moving: !!s.orbit,
    };
  });
}
