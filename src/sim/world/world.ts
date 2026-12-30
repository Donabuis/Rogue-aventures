import { CHUNK_MASK, CHUNK_SHIFT, CHUNK_SIZE, WORLD_HEIGHT } from '../../core/constants';
import type { EventBus } from '../../core/events';
import type { Vec3 } from '../../core/math';
import { B, BLOCK_LIQUID, BLOCK_SOLID } from '../../content/blocks';
import { Chunk, blockIndex, chunkKey } from './chunk';
import type { RaycastHit, RaycastMode, WorldGenerator } from './types';

export interface SetBlockOptions {
  /** Entity id responsible for the change, if any. */
  by?: number;
  /** Do not record the change as a persistent edit (used for transient effects). */
  transient?: boolean;
}

/**
 * The voxel world: loaded chunks, block access, persistent edits and ray casting.
 *
 * Loading policy lives outside this class. In the browser a streamer generates chunks in workers
 * and calls `addChunk`; headless code calls `ensureChunk` / `ensureArea` to generate synchronously.
 */
export class World {
  readonly chunks = new Map<number, Chunk>();
  /** Player edits per chunk key: block index -> block id. Re-applied whenever the chunk is (re)loaded. */
  readonly edits = new Map<number, Map<number, number>>();

  constructor(
    readonly seed: number,
    readonly generator: WorldGenerator,
    private readonly events?: EventBus,
  ) {}

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(chunkKey(cx, cz));
  }

  /** True when the chunk containing world column (x, z) is loaded. */
  isLoaded(x: number, z: number): boolean {
    return this.chunks.has(chunkKey(Math.floor(x) >> CHUNK_SHIFT, Math.floor(z) >> CHUNK_SHIFT));
  }

  /** Insert generated block data for a chunk, apply stored edits, and announce it. Replaces an existing chunk. */
  addChunk(cx: number, cz: number, blocks: Uint8Array): Chunk {
    const key = chunkKey(cx, cz);
    const edits = this.edits.get(key);
    if (edits) for (const [index, id] of edits) blocks[index] = id;
    const chunk = new Chunk(cx, cz, blocks);
    this.chunks.set(key, chunk);
    this.events?.emit('world:chunkLoaded', { cx, cz });
    return chunk;
  }

  removeChunk(cx: number, cz: number): void {
    if (this.chunks.delete(chunkKey(cx, cz))) this.events?.emit('world:chunkUnloaded', { cx, cz });
  }

  /** Return the chunk, generating it synchronously if it is not loaded. */
  ensureChunk(cx: number, cz: number): Chunk {
    return this.getChunk(cx, cz) ?? this.addChunk(cx, cz, this.generator.generateChunk(cx, cz));
  }

  /** Synchronously load every chunk within `radius` blocks of (x, z). For tests and headless simulation. */
  ensureArea(x: number, z: number, radius: number): void {
    const c0x = Math.floor(x - radius) >> CHUNK_SHIFT;
    const c1x = Math.floor(x + radius) >> CHUNK_SHIFT;
    const c0z = Math.floor(z - radius) >> CHUNK_SHIFT;
    const c1z = Math.floor(z + radius) >> CHUNK_SHIFT;
    for (let cz = c0z; cz <= c1z; cz++) for (let cx = c0x; cx <= c1x; cx++) this.ensureChunk(cx, cz);
  }

  /**
   * Block id at integer world coordinates. Below the world is BEDROCK, above it is AIR, and an
   * unloaded chunk reads as BARRIER (solid, invisible) so nothing falls out of the loaded area.
   */
  getBlock(x: number, y: number, z: number): number {
    if (y < 0) return B.BEDROCK;
    if (y >= WORLD_HEIGHT) return B.AIR;
    const chunk = this.chunks.get(chunkKey(x >> CHUNK_SHIFT, z >> CHUNK_SHIFT));
    if (!chunk) return B.BARRIER;
    return chunk.blocks[(x & CHUNK_MASK) | ((z & CHUNK_MASK) << CHUNK_SHIFT) | (y << (CHUNK_SHIFT * 2))];
  }

  /** Block id at a continuous position. */
  getBlockAt(p: Vec3): number {
    return this.getBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z));
  }

  isSolid(x: number, y: number, z: number): boolean {
    return BLOCK_SOLID[this.getBlock(x, y, z)] === 1;
  }

  isLiquid(x: number, y: number, z: number): boolean {
    return BLOCK_LIQUID[this.getBlock(x, y, z)] === 1;
  }

  /**
   * Change a block at integer world coordinates. Records a persistent edit and emits
   * 'world:blockChanged'. Returns false when out of range, unloaded, or unchanged.
   */
  setBlock(x: number, y: number, z: number, id: number, opts?: SetBlockOptions): boolean {
    if (y < 1 || y >= WORLD_HEIGHT) return false;
    const cx = x >> CHUNK_SHIFT;
    const cz = z >> CHUNK_SHIFT;
    const key = chunkKey(cx, cz);
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    const lx = x & CHUNK_MASK;
    const lz = z & CHUNK_MASK;
    const prev = chunk.set(lx, y, lz, id);
    if (prev === id) return false;
    if (!opts?.transient) {
      let edits = this.edits.get(key);
      if (!edits) this.edits.set(key, (edits = new Map()));
      edits.set(blockIndex(lx, y, lz), id);
    }
    this.events?.emit('world:blockChanged', { x, y, z, oldId: prev, newId: id, by: opts?.by });
    return true;
  }

  /** y of the highest solid block in a loaded column, or -1 when the chunk is not loaded. */
  topSolidY(x: number, z: number): number {
    const fx = Math.floor(x);
    const fz = Math.floor(z);
    const chunk = this.chunks.get(chunkKey(fx >> CHUNK_SHIFT, fz >> CHUNK_SHIFT));
    if (!chunk) return -1;
    return chunk.heightmap[(fx & CHUNK_MASK) | ((fz & CHUNK_MASK) << CHUNK_SHIFT)];
  }

  /** The y to stand at on top of a column (top solid block + 1). Falls back to the generator when unloaded. */
  surfaceY(x: number, z: number): number {
    const top = this.topSolidY(x, z);
    return (top >= 0 ? top : this.generator.surfaceHeight(Math.floor(x), Math.floor(z))) + 1;
  }

  /**
   * Cast a ray through the voxel grid (Amanatides-Woo). `dir` need not be normalized.
   * Returns the first block matching `mode`, or null if none within `maxDist`.
   */
  raycast(origin: Vec3, dir: Vec3, maxDist: number, mode: RaycastMode = 'solid'): RaycastHit | null {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-9) return null;
    const dx = dir.x / len;
    const dy = dir.y / len;
    const dz = dir.z / len;
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity;
    let tMaxX = dx !== 0 ? (dx > 0 ? x + 1 - origin.x : origin.x - x) * tDeltaX : Infinity;
    let tMaxY = dy !== 0 ? (dy > 0 ? y + 1 - origin.y : origin.y - y) * tDeltaY : Infinity;
    let tMaxZ = dz !== 0 ? (dz > 0 ? z + 1 - origin.z : origin.z - z) * tDeltaZ : Infinity;
    let t = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let guard = 0; guard < 4096; guard++) {
      const id = this.getBlock(x, y, z);
      if (id !== B.AIR) {
        const hit = mode === 'solid' ? BLOCK_SOLID[id] === 1 : mode === 'any' ? BLOCK_LIQUID[id] === 0 : true;
        if (hit && id !== B.BARRIER) {
          return { x, y, z, id, nx, ny, nz, dist: t, px: origin.x + dx * t, py: origin.y + dy * t, pz: origin.z + dz * t };
        }
        if (id === B.BARRIER) return null;
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        x += stepX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        t = tMaxY;
        tMaxY += tDeltaY;
        y += stepY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        z += stepZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
      if (t > maxDist) return null;
    }
    return null;
  }

  /** True when no solid block lies on the segment a -> b. */
  lineOfSight(a: Vec3, b: Vec3): boolean {
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const dist = Math.hypot(d.x, d.y, d.z);
    if (dist < 1e-6) return true;
    return this.raycast(a, d, dist, 'solid') === null;
  }

  /** Serializable copy of all edits: [chunkKey, [index, id, index, id, ...]] pairs. */
  serializeEdits(): Array<[number, number[]]> {
    const out: Array<[number, number[]]> = [];
    for (const [key, edits] of this.edits) {
      const flat: number[] = [];
      for (const [index, id] of edits) flat.push(index, id);
      out.push([key, flat]);
    }
    return out;
  }

  /** Restore edits produced by `serializeEdits`. Call before chunks are loaded. */
  loadEdits(data: Array<[number, number[]]>): void {
    this.edits.clear();
    for (const [key, flat] of data) {
      const m = new Map<number, number>();
      for (let i = 0; i + 1 < flat.length; i += 2) m.set(flat[i] as number, flat[i + 1] as number);
      this.edits.set(key, m);
    }
  }
}

export { CHUNK_SIZE };
