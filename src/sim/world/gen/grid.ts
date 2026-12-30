import { CHUNK_SIZE } from '../../../core/constants';

/** Columns sampled beyond each chunk edge, for slopes and for keeping caves away from nearby water. */
export const GRID_MARGIN = 2;
export const GRID_SIZE = CHUNK_SIZE + GRID_MARGIN * 2;
const GRID_AREA = GRID_SIZE * GRID_SIZE;

export const COL_WET = 1;
export const COL_LAVA = 2;
export const COL_FROZEN = 4;

/** Per-column terrain facts for the chunk being generated plus a small margin. Reused between chunks. */
export class ChunkGrid {
  x0 = 0;
  z0 = 0;
  readonly ground = new Int16Array(GRID_AREA);
  readonly surf = new Uint8Array(GRID_AREA);
  readonly flags = new Uint8Array(GRID_AREA);
  readonly townDist = new Float32Array(GRID_AREA);
  readonly temperature = new Float32Array(GRID_AREA);
  readonly mid = new Float32Array(GRID_AREA);
  readonly hi = new Float32Array(GRID_AREA);
  readonly shift = new Int16Array(GRID_AREA);
  /** 1 where a structure footprint or road covers the column. */
  readonly built = new Uint8Array(GRID_AREA);

  /** Index of a world column, or -1 when it lies outside the grid. */
  indexOf(x: number, z: number): number {
    const gx = x - this.x0 + GRID_MARGIN;
    const gz = z - this.z0 + GRID_MARGIN;
    return gx >= 0 && gx < GRID_SIZE && gz >= 0 && gz < GRID_SIZE ? gx + gz * GRID_SIZE : -1;
  }
}
