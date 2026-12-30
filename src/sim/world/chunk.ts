import { CHUNK_AREA, CHUNK_SHIFT, CHUNK_SIZE, CHUNK_VOLUME, WORLD_HEIGHT } from '../../core/constants';
import { BLOCK_SOLID } from '../../content/blocks';

/** Index into a chunk's block array for local coordinates (x, z in 0..31, y in 0..WORLD_HEIGHT-1). */
export const blockIndex = (x: number, y: number, z: number): number => x | (z << CHUNK_SHIFT) | (y << (CHUNK_SHIFT * 2));

const KEY_OFFSET = 32768;
/** Pack chunk coordinates into one number. Valid for |cx|, |cz| < 32768 (about a million blocks each way). */
export const chunkKey = (cx: number, cz: number): number => (cx + KEY_OFFSET) * 65536 + (cz + KEY_OFFSET);
export const chunkKeyX = (key: number): number => Math.floor(key / 65536) - KEY_OFFSET;
export const chunkKeyZ = (key: number): number => (key % 65536) - KEY_OFFSET;
/** Chunk coordinate containing a world block coordinate. */
export const toChunk = (v: number): number => Math.floor(v) >> CHUNK_SHIFT;

/**
 * A full-height column of blocks, CHUNK_SIZE x WORLD_HEIGHT x CHUNK_SIZE, one byte per block.
 * Layout is y-major: index = x | z << 5 | y << 10 (see `blockIndex`).
 */
export class Chunk {
  readonly blocks: Uint8Array;
  /** Per column (x | z << 5): y of the highest solid block, or 0 when the column has none. */
  readonly heightmap: Uint8Array;
  /** Increments on every block change. The client compares it to decide when to rebuild the mesh. */
  revision = 0;

  constructor(
    readonly cx: number,
    readonly cz: number,
    blocks?: Uint8Array,
  ) {
    if (blocks && blocks.length !== CHUNK_VOLUME) throw new Error(`chunk data has ${blocks.length} blocks, expected ${CHUNK_VOLUME}`);
    this.blocks = blocks ?? new Uint8Array(CHUNK_VOLUME);
    this.heightmap = new Uint8Array(CHUNK_AREA);
    if (blocks) this.recomputeHeightmap();
  }

  get(x: number, y: number, z: number): number {
    return this.blocks[x | (z << CHUNK_SHIFT) | (y << (CHUNK_SHIFT * 2))];
  }

  /** Set a block by local coordinates. Returns the previous id. Does not record an edit or emit events. */
  set(x: number, y: number, z: number, id: number): number {
    const i = x | (z << CHUNK_SHIFT) | (y << (CHUNK_SHIFT * 2));
    const prev = this.blocks[i];
    if (prev === id) return prev;
    this.blocks[i] = id;
    this.revision++;
    const col = x | (z << CHUNK_SHIFT);
    const top = this.heightmap[col];
    if (BLOCK_SOLID[id]) {
      if (y > top) this.heightmap[col] = y;
    } else if (y === top) {
      this.updateColumn(x, z);
    }
    return prev;
  }

  recomputeHeightmap(): void {
    for (let z = 0; z < CHUNK_SIZE; z++) for (let x = 0; x < CHUNK_SIZE; x++) this.updateColumn(x, z);
  }

  private updateColumn(x: number, z: number): void {
    const col = x | (z << CHUNK_SHIFT);
    let y = WORLD_HEIGHT - 1;
    while (y > 0 && !BLOCK_SOLID[this.blocks[col | (y << (CHUNK_SHIFT * 2))]]) y--;
    this.heightmap[col] = y;
  }
}
