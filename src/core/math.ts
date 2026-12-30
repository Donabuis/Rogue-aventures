/**
 * Minimal math helpers for the simulation. The simulation never imports three.js;
 * vectors are plain objects so entity state stays JSON-serializable.
 *
 * COORDINATES: +X east, +Y up, +Z south. One block = one unit = one metre.
 * YAW: rotation about +Y in radians. yaw = 0 faces -Z (north). Increasing yaw turns
 * counter-clockwise seen from above (towards -X / west), matching three.js rotation.y.
 * Model space: a model's front is -Z, its right hand is +X.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const v3copy = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });
export const v3set = (out: Vec3, x: number, y: number, z: number): Vec3 => {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
};
export const v3assign = (out: Vec3, a: Vec3): Vec3 => {
  out.x = a.x;
  out.y = a.y;
  out.z = a.z;
  return out;
};
export const v3add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const v3sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const v3scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const v3dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const v3len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const v3lenSq = (a: Vec3): number => a.x * a.x + a.y * a.y + a.z * a.z;
export const v3dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const v3distSq = (a: Vec3, b: Vec3): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
};
/** Horizontal (XZ) distance. */
export const distXZ = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);
export const distXZSq = (a: Vec3, b: Vec3): number => {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
};
export const v3normalize = (a: Vec3): Vec3 => {
  const l = Math.hypot(a.x, a.y, a.z);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
};
export const v3lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (a === b ? 0 : (v - a) / (b - a));
export const remap = (v: number, a: number, b: number, c: number, d: number): number =>
  c + (d - c) * clamp01(invLerp(a, b, v));
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
/** Move `current` toward `target` by at most `maxDelta`. */
export const approach = (current: number, target: number, maxDelta: number): number =>
  Math.abs(target - current) <= maxDelta ? target : current + Math.sign(target - current) * maxDelta;
/** Frame-rate independent exponential smoothing factor: lerp(a, b, damp(rate, dt)). */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export const TAU = Math.PI * 2;
/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
/** Signed shortest difference b - a, in (-PI, PI]. */
export const angleDiff = (a: number, b: number): number => wrapAngle(b - a);
export const lerpAngle = (a: number, b: number, t: number): number => a + angleDiff(a, b) * t;
export const approachAngle = (current: number, target: number, maxDelta: number): number => {
  const d = angleDiff(current, target);
  return Math.abs(d) <= maxDelta ? target : current + Math.sign(d) * maxDelta;
};

/** Unit forward vector on the XZ plane for a yaw (yaw 0 = -Z). */
export const forwardFromYaw = (yaw: number): Vec3 => ({ x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) });
/** Unit right vector on the XZ plane for a yaw (yaw 0 = +X). */
export const rightFromYaw = (yaw: number): Vec3 => ({ x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) });
/** Yaw that faces along direction (dx, dz). Inverse of forwardFromYaw. */
export const yawFromDir = (dx: number, dz: number): number => Math.atan2(-dx, -dz);
/** Full 3D look direction from yaw and pitch (pitch > 0 looks up). */
export const dirFromYawPitch = (yaw: number, pitch: number): Vec3 => {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
};

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export const aabbIntersects = (a: AABB, b: AABB): boolean =>
  a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY && a.minZ < b.maxZ && a.maxZ > b.minZ;

/** AABB of an upright body: `pos` is the feet centre. */
export const bodyAABB = (pos: Vec3, radius: number, height: number): AABB => ({
  minX: pos.x - radius,
  minY: pos.y,
  minZ: pos.z - radius,
  maxX: pos.x + radius,
  maxY: pos.y + height,
  maxZ: pos.z + radius,
});

export const floorDiv = (a: number, b: number): number => Math.floor(a / b);
export const mod = (a: number, b: number): number => ((a % b) + b) % b;
