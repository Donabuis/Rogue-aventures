import type { Vec3 } from '../../../core/math';

/** The one world query the camera needs. `World` satisfies it; tests can supply their own. */
export interface RayWorld {
  raycast(origin: Vec3, dir: Vec3, maxDist: number, mode?: 'solid'): { dist: number } | null;
}

/** Half-width of the sweep: wider than the near plane of the view, so its corners never reach into a block. */
export const CAMERA_RADIUS = 0.28;
/** Distance the camera keeps from whatever it ran into. */
export const CAMERA_PAD = 0.22;

const origin = { x: 0, y: 0, z: 0 };
const ray = { x: 0, y: 0, z: 0 };

/** Passes of the fan: each pass re-aims it at the distance the previous one found. */
const SWEEP_PASSES = 4;

/**
 * How far a small sphere can travel from `from` along the unit direction (dx, dy, dz) before solid blocks stop
 * it, at most `maxDist`. Five rays fan out from the start to the centre and the four sides of the sphere at its
 * far position: starting them all at one point that is known to be free means none can begin inside a block.
 * When something is hit the fan is cast again to the shortened distance, so it has its full width where the
 * sphere actually ends up. The result stops short of the obstacle by CAMERA_PAD.
 */
export function sweep(world: RayWorld, from: Vec3, dx: number, dy: number, dz: number, maxDist: number, radius = CAMERA_RADIUS): number {
  if (!(maxDist > 1e-4)) return 0;
  // Two axes perpendicular to the direction: `u` horizontal (or along X when looking straight up or down), `w` the other.
  let ux = -dz;
  let uz = dx;
  const ul = Math.hypot(ux, uz);
  if (ul < 1e-4) {
    ux = 1;
    uz = 0;
  } else {
    ux /= ul;
    uz /= ul;
  }
  // w = u x d  (u has no y component)
  const wx = -uz * dy;
  const wy = uz * dx - ux * dz;
  const wz = ux * dy;

  origin.x = from.x;
  origin.y = from.y;
  origin.z = from.z;
  let reach = maxDist;
  let blocked = false;
  for (let pass = 0; pass < SWEEP_PASSES; pass++) {
    let free = reach;
    for (let i = 0; i < 5; i++) {
      const su = i === 1 ? radius : i === 2 ? -radius : 0;
      const sw = i === 3 ? radius : i === 4 ? -radius : 0;
      ray.x = dx * reach + ux * su + wx * sw;
      ray.y = dy * reach + wy * sw;
      ray.z = dz * reach + uz * su + wz * sw;
      const len = Math.hypot(ray.x, ray.y, ray.z);
      const hit = world.raycast(origin, ray, len, 'solid');
      if (!hit) continue;
      const along = (hit.dist / len) * reach;
      if (along < free) free = along;
    }
    if (free >= reach) break;
    blocked = true;
    reach = free;
    if (reach <= CAMERA_PAD) break;
  }
  return blocked ? Math.max(0, reach - CAMERA_PAD) : maxDist;
}

/** True when a point is inside a solid block. */
export function insideSolid(world: RayWorld, x: number, y: number, z: number): boolean {
  origin.x = x;
  origin.y = y;
  origin.z = z;
  ray.x = 0;
  ray.y = 1;
  ray.z = 0;
  const hit = world.raycast(origin, ray, 0.01, 'solid');
  return hit !== null && hit.dist === 0;
}

/** Follow a limit that can only be exceeded gradually: drop to it at once, rise back to it at `rate` per second. */
export function easeOut(current: number, limit: number, rate: number, dt: number): number {
  if (limit <= current) return limit;
  return current + (limit - current) * (1 - Math.exp(-rate * dt));
}
