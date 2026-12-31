import { B, BLOCK_LIQUID } from '../../../content/blocks';

/** Tallest stand of water plants that is searched for the water above it. */
const PLANT_STACK = 24;

const growsInWater = (id: number): boolean => id === B.SEAWEED || id === B.CORAL_FAN;

/**
 * The liquid that fills a block cell, or 0. A cell that holds a water plant counts as water when
 * there is water above its stand or beside it, just as the terrain draws it.
 */
export function liquidAt(x: number, y: number, z: number, blockAt: (x: number, y: number, z: number) => number): number {
  const id = blockAt(x, y, z);
  if (BLOCK_LIQUID[id] === 1) return id;
  if (!growsInWater(id)) return 0;
  let top = y + 1;
  while (top - y < PLANT_STACK && growsInWater(blockAt(x, top, z))) top++;
  const above = blockAt(x, top, z);
  if (BLOCK_LIQUID[above] === 1) return above;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const beside = blockAt(x + dx, y, z + dz);
    if (BLOCK_LIQUID[beside] === 1) return beside;
  }
  return 0;
}
