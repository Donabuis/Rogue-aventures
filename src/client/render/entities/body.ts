/**
 * Measurements of the humanoid body shared by the outfit and the armour builders, in voxels of
 * 1/16 block: feet at 0, front towards -Z, left side at -X.
 */
import type { ModelBuilder } from './voxel';

export interface BodyDims {
  /** Torso width. */
  W: number;
  /** Arm width and the x of the arm's centre line. */
  aw: number;
  ax: number;
  /** Leg width and the x of the leg's centre line. */
  lw: number;
  lx: number;
}

export const KNEE = 5.3;
export const HIP = 10;
export const ELBOW = 12.6;
export const SHOULDER = 17;
export const CHIN = 18.4;

/** Both sides of the body as (sign, part name suffix). */
export const SIDES: ReadonlyArray<readonly [number, 'L' | 'R']> = [[-1, 'L'], [1, 'R']];

/** The hanging front or back panel, a part of its own so it swings clear of the legs. Created when first asked for. */
export const skirt = (m: ModelBuilder, side: 'F' | 'B'): ModelBuilder => m.part(`skirt${side}`, 'torso', 0, 10.6, side === 'F' ? -2.5 : 2.5);
