import type { Vec3 } from '../engine/types.ts';

/**
 * World position -> listener space (x right, y up, -z forward).
 * Right-handed, +y up; heading 0 faces -z; positive yaw turns right (clockwise seen from above).
 * The core of Req 11.2: sources keep world positions, only the listener moves.
 */
export function toListenerSpace(source: Vec3, listener: Vec3, yawDeg: number): Vec3 {
  const t = (yawDeg * Math.PI) / 180;
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  const dz = source.z - listener.z;
  const fx = Math.sin(t);
  const fz = -Math.cos(t);
  const rx = Math.cos(t);
  const rz = Math.sin(t);
  return { x: dx * rx + dz * rz, y: dy, z: -(dx * fx + dz * fz) };
}

/** Forward vector of the listener for a given yaw (for AudioListener). */
export function forwardOf(yawDeg: number): Vec3 {
  const t = (yawDeg * Math.PI) / 180;
  return { x: Math.sin(t), y: 0, z: -Math.cos(t) };
}
