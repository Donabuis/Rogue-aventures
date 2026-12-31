import { BLOCK_BY_ID } from '../../../content/blocks';

/** Blocks above the player's feet before a ceiling counts as a roof over a cave. */
const COVER_DEPTH = 4;

/** Crowns and timber: a player under a tree or in a wooden house does not look into caves. */
const isGrown = (id: number): boolean => {
  const tags = BLOCK_BY_ID[id]?.tags;
  return !!tags && (tags.includes('leaves') || tags.includes('wood'));
};

/**
 * True when the player stands under rock, as in a cave, given the y of the top solid block of the
 * column. The terrain then draws the unlit faces of a much larger area, so a forest must not count.
 */
export function underRock(x: number, y: number, z: number, top: number, solidAt: (x: number, y: number, z: number) => number): boolean {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  for (let by = top; by - y > COVER_DEPTH; by--) {
    const id = solidAt(bx, by, bz);
    if (id !== 0 && !isGrown(id)) return true;
  }
  return false;
}
