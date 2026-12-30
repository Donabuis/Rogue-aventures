import { BLOCK_SOLID } from '../../content/blocks';
import type { World } from '../world/world';

/**
 * Voxel collision primitives for upright boxes (feet centre `x, y, z`, half-width `r`, height `h`).
 *
 * A box may rest exactly on a block face. Tests on the axes perpendicular to a move shrink the box by
 * COLLIDE_EPS, so a face that is merely touched never counts as an overlap, while the sweep along the
 * move axis visits every block layer between the old and the new leading face. A single sweep therefore
 * cannot tunnel, whatever its length.
 */
export const COLLIDE_EPS = 1e-5;

/** True when the box overlaps no solid block. */
export function boxFree(world: World, x: number, y: number, z: number, r: number, h: number): boolean {
  const x0 = Math.floor(x - r + COLLIDE_EPS);
  const x1 = Math.floor(x + r - COLLIDE_EPS);
  const y0 = Math.floor(y + COLLIDE_EPS);
  const y1 = Math.floor(y + h - COLLIDE_EPS);
  const z0 = Math.floor(z - r + COLLIDE_EPS);
  const z1 = Math.floor(z + r - COLLIDE_EPS);
  for (let by = y0; by <= y1; by++) {
    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return false;
    }
  }
  return true;
}

/** Distance the box can travel along X before touching a solid block: `d` when nothing is in the way. */
export function sweepX(world: World, x: number, y: number, z: number, r: number, h: number, d: number): number {
  const y0 = Math.floor(y + COLLIDE_EPS);
  const y1 = Math.floor(y + h - COLLIDE_EPS);
  const z0 = Math.floor(z - r + COLLIDE_EPS);
  const z1 = Math.floor(z + r - COLLIDE_EPS);
  if (d > 0) {
    const lead = x + r;
    const last = Math.floor(lead + d - COLLIDE_EPS);
    for (let bx = Math.floor(lead - COLLIDE_EPS) + 1; bx <= last; bx++) {
      for (let by = y0; by <= y1; by++) {
        for (let bz = z0; bz <= z1; bz++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.max(0, bx - lead);
      }
    }
  } else if (d < 0) {
    const lead = x - r;
    const last = Math.floor(lead + d + COLLIDE_EPS);
    for (let bx = Math.floor(lead + COLLIDE_EPS) - 1; bx >= last; bx--) {
      for (let by = y0; by <= y1; by++) {
        for (let bz = z0; bz <= z1; bz++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.min(0, bx + 1 - lead);
      }
    }
  }
  return d;
}

/** Distance the box can travel along Z before touching a solid block. */
export function sweepZ(world: World, x: number, y: number, z: number, r: number, h: number, d: number): number {
  const y0 = Math.floor(y + COLLIDE_EPS);
  const y1 = Math.floor(y + h - COLLIDE_EPS);
  const x0 = Math.floor(x - r + COLLIDE_EPS);
  const x1 = Math.floor(x + r - COLLIDE_EPS);
  if (d > 0) {
    const lead = z + r;
    const last = Math.floor(lead + d - COLLIDE_EPS);
    for (let bz = Math.floor(lead - COLLIDE_EPS) + 1; bz <= last; bz++) {
      for (let by = y0; by <= y1; by++) {
        for (let bx = x0; bx <= x1; bx++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.max(0, bz - lead);
      }
    }
  } else if (d < 0) {
    const lead = z - r;
    const last = Math.floor(lead + d + COLLIDE_EPS);
    for (let bz = Math.floor(lead + COLLIDE_EPS) - 1; bz >= last; bz--) {
      for (let by = y0; by <= y1; by++) {
        for (let bx = x0; bx <= x1; bx++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.min(0, bz + 1 - lead);
      }
    }
  }
  return d;
}

/** Distance the box can travel along Y before touching a solid block. */
export function sweepY(world: World, x: number, y: number, z: number, r: number, h: number, d: number): number {
  const x0 = Math.floor(x - r + COLLIDE_EPS);
  const x1 = Math.floor(x + r - COLLIDE_EPS);
  const z0 = Math.floor(z - r + COLLIDE_EPS);
  const z1 = Math.floor(z + r - COLLIDE_EPS);
  if (d > 0) {
    const lead = y + h;
    const last = Math.floor(lead + d - COLLIDE_EPS);
    for (let by = Math.floor(lead - COLLIDE_EPS) + 1; by <= last; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.max(0, by - lead);
      }
    }
  } else if (d < 0) {
    const last = Math.floor(y + d + COLLIDE_EPS);
    for (let by = Math.floor(y + COLLIDE_EPS) - 1; by >= last; by--) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) if (BLOCK_SOLID[world.getBlock(bx, by, bz)] === 1) return Math.min(0, by + 1 - y);
      }
    }
  }
  return d;
}
