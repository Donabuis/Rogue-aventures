/**
 * Layout of the distant landscape: nested square levels of block columns ("cells") around the
 * player, each level twice as coarse as the one inside it.
 *
 * ALIGNMENT. A cell of size s covers [cx*s, (cx+1)*s) on a grid fixed to the world origin, so the
 * same cell always shows the same column wherever the levels are centred. A level's origin is a
 * multiple of twice its cell size and its half-extent an even number of cells: its outer edge
 * therefore lies on a grid line of the next coarser level, and the two join without cracks.
 *
 * NESTING. A coarser level is built with a hole a few cells smaller than the finer level's extent
 * and is cut off in the shader exactly at the finer level's edge. The overlap lets every level
 * recentre on its own schedule: `holeFits`, the condition that must hold between two shown levels, is
 * true wherever both are within RECENTRE_CELLS of the player.
 */
export interface LevelSpec {
  /** Cell size in blocks. */
  readonly cell: number;
  /** Half-extent in cells: the level covers origin +/- half * cell on both axes. */
  readonly half: number;
  /** Half-extent in cells of the unbuilt middle, which the next finer level covers. 0 for the finest level. */
  readonly hole: number;
}

export interface FarLayout {
  /** Finest first. */
  readonly levels: readonly LevelSpec[];
  /** Radius in blocks at which the landscape ends; cells beyond it are not built. */
  readonly range: number;
}

/** Cells of overlap between a coarser level's hole and the finer level's edge (in coarse cells). */
export const HOLE_MARGIN = 3;

function nested(cells: readonly number[], halves: readonly number[]): FarLayout {
  const levels: LevelSpec[] = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] as number;
    const half = halves[i] as number;
    if (half % 2 !== 0) throw new Error('far layout: a level half-extent must be an even number of cells');
    let hole = 0;
    if (i > 0) {
      const inner = (halves[i - 1] as number) * (cells[i - 1] as number);
      if (cell !== (cells[i - 1] as number) * 2) throw new Error('far layout: each level must double the cell size');
      hole = inner / cell - HOLE_MARGIN;
    }
    levels.push({ cell, half, hole });
  }
  const last = levels[levels.length - 1] as LevelSpec;
  return { levels, range: last.half * last.cell };
}

/** Full range: 4, 8, 16 and 32 block cells out to 1408 blocks. */
export const LAYOUT_HIGH = nested([4, 8, 16, 32], [64, 64, 64, 44]);
/** Reduced range: 8, 16 and 32 block cells out to 832 blocks, about a fifth of the geometry. */
export const LAYOUT_MEDIUM = nested([8, 16, 32], [32, 32, 26]);

/** The layout for a quality setting, or null when the distant landscape is off. */
export function layoutFor(quality: 'low' | 'medium' | 'high', enabled: boolean): FarLayout | null {
  if (!enabled || quality === 'low') return null;
  return quality === 'medium' ? LAYOUT_MEDIUM : LAYOUT_HIGH;
}

/** The level origin nearest to a player coordinate: a multiple of twice the cell size. */
export function snapOrigin(p: number, cell: number): number {
  const step = cell * 2;
  // `+ 0` turns a negative zero into a plain zero.
  return Math.round(p / step) * step + 0;
}

/**
 * The incremental update decision: a level is rebuilt once the player is more than this many cells
 * from its origin on either axis. That is half a cell past the point where the next origin becomes
 * the nearest one, so walking back and forth across a grid line rebuilds nothing.
 */
export const RECENTRE_CELLS = 1.5;

/** Distance of a level's origin from the player in cells, along the axis where it is larger. */
export function offCentre(originX: number, originZ: number, px: number, pz: number, cell: number): number {
  return Math.max(Math.abs(px - originX), Math.abs(pz - originZ)) / cell;
}

/**
 * A shown level the player has left behind (a teleport): it is hidden at
 * once instead of waiting for its replacement. One that merely lags behind a fast flight stays: it still fits its neighbours best.
 */
export function isStale(spec: LevelSpec, originX: number, originZ: number, px: number, pz: number): boolean {
  const limit = spec.half * spec.cell * 0.75;
  return Math.abs(px - originX) > limit || Math.abs(pz - originZ) > limit;
}

/** True when the hole of a coarser level centred on (cx, cz) lies inside the finer level centred on (fx, fz). */
export function holeFits(coarse: LevelSpec, cx: number, cz: number, fine: LevelSpec, fx: number, fz: number): boolean {
  const hole = coarse.hole * coarse.cell;
  const box = fine.half * fine.cell;
  return cx - hole >= fx - box && cx + hole <= fx + box && cz - hole >= fz - box && cz + hole <= fz + box;
}

/** Upper bound on the cells a level builds (its square minus its hole), for sizing buffers. */
export function maxCells(spec: LevelSpec): number {
  return 4 * (spec.half * spec.half - spec.hole * spec.hole);
}
