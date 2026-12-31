import { CHUNK_AREA, CHUNK_SIZE, WORLD_HEIGHT } from '../../../../core/constants';
import { hash3, hash32 } from '../../../../core/rng';
import { B, BLOCK_DEFS } from '../../../../content/blocks';

export const TAU = Math.PI * 2;

/** The eight horizontal neighbours: four orthogonal first, then the diagonals. */
export const DIR_X = [1, -1, 0, 0, 1, 1, -1, -1];
export const DIR_Z = [0, 0, 1, -1, 1, -1, 1, -1];

/** Blocks that growth may push through: air, foliage and small plants, but never terrain or liquid. */
export const SOFT = new Uint8Array(256);
/** Full cubes: what a small plant may stand on and a hanging shape may hang from. */
const CUBE = new Uint8Array(256);
const LIQUID = new Uint8Array(256);
SOFT[B.AIR] = 1;
for (const d of BLOCK_DEFS) {
  if (d.shape === 'cross' || d.tags.includes('leaves')) SOFT[d.id] = 1;
  if (d.shape === 'cube') CUBE[d.id] = 1;
  if (d.liquid) LIQUID[d.id] = 1;
}

/** Small hash-driven random stream for shaping one tree or rock. Reseeded per object; never allocates. */
export class Dice {
  private s = 0;

  seed(v: number): void {
    this.s = v >>> 0;
  }

  next(): number {
    this.s = hash32(this.s + 0x9e3779b9);
    return this.s / 4294967296;
  }

  /** Uniform integer in [lo, hi]. */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  range(lo: number, hi: number): number {
    return lo + (hi - lo) * this.next();
  }

  chance(p: number): boolean {
    return this.next() < p;
  }
}

/**
 * Writes shapes into the chunk being generated, in world coordinates and clipped to the chunk.
 * Every write looks at most up and down its own column, so the part of a shape that falls into
 * the neighbouring chunk comes out the same when that chunk is generated.
 */
export class Canvas {
  private blocks: Uint8Array = new Uint8Array(0);
  private x0 = 0;
  private z0 = 0;
  /** Seeds the ragged edges of the shape being drawn. */
  seed = 0;

  /** Per column (x | z << 5): nothing is drawn below this y. Keeps growth off roads and building plots while crowns may still arch over them. */
  readonly lowest = new Int16Array(CHUNK_AREA);

  begin(blocks: Uint8Array, x0: number, z0: number): void {
    this.blocks = blocks;
    this.x0 = x0;
    this.z0 = z0;
  }

  /** Whether a square of half-width `reach` around a column touches the chunk at all. */
  touches(x: number, z: number, reach: number): boolean {
    const lx = x - this.x0;
    const lz = z - this.z0;
    return lx + reach >= 0 && lx - reach < CHUNK_SIZE && lz + reach >= 0 && lz - reach < CHUNK_SIZE;
  }

  /** The block at a world position, or -1 outside the chunk. */
  get(x: number, y: number, z: number): number {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 0 || y >= WORLD_HEIGHT) return -1;
    return this.blocks[lx | (lz << 5) | (y << 10)];
  }

  /** Foliage: fills air only. */
  leaf(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 1 || y >= WORLD_HEIGHT) return;
    const col = lx | (lz << 5);
    if (y < this.lowest[col]) return;
    const i = col | (y << 10);
    if (this.blocks[i] === B.AIR) this.blocks[i] = id;
  }

  /** Wood, rock and other solid growth: pushes through foliage and plants, and never rests on liquid. */
  solid(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 2 || y >= WORLD_HEIGHT) return;
    const col = lx | (lz << 5);
    if (y < this.lowest[col]) return;
    const i = col | (y << 10);
    if (SOFT[this.blocks[i]] && !LIQUID[this.blocks[i - 1024]]) this.blocks[i] = id;
  }

  /** A small plant: only in air, standing on a full block. */
  plant(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 2 || y >= WORLD_HEIGHT) return;
    const col = lx | (lz << 5);
    if (y < this.lowest[col]) return;
    const i = col | (y << 10);
    if (this.blocks[i] === B.AIR && CUBE[this.blocks[i - 1024]]) this.blocks[i] = id;
  }

  /** A hanging shape (moss, icicle): only in air, directly under a full block. */
  hang(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 1 || y >= WORLD_HEIGHT - 1) return;
    const col = lx | (lz << 5);
    if (y < this.lowest[col]) return;
    const i = col | (y << 10);
    if (this.blocks[i] === B.AIR && CUBE[this.blocks[i + 1024]]) this.blocks[i] = id;
  }

  /**
   * The y of the block a ground-hugging shape would rest on in a column: the first block that is
   * not air or growth, looking down from `y + 2` to `y - 2`. -1 when there is none in that range
   * (a cliff, or the column is outside the chunk) or when it is liquid.
   */
  floor(x: number, y: number, z: number): number {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 8 || y >= WORLD_HEIGHT - 4) return -1;
    const col = lx | (lz << 5);
    const blocks = this.blocks;
    if (!SOFT[blocks[col | ((y + 3) << 10)]]) return -1;
    for (let yy = y + 2; yy >= y - 2; yy--) {
      const id = blocks[col | (yy << 10)];
      if (!SOFT[id]) return LIQUID[id] ? -1 : yy;
    }
    return -1;
  }

  column(x: number, y: number, z: number, height: number, id: number): void {
    for (let i = 0; i < height; i++) this.solid(x, y + i, z, id);
  }

  /**
   * A root or buttress: a solid column from `yTop` down to the ground of its own column, so it
   * follows a slope. Skipped where it would hang in the air or stand in liquid.
   */
  root(x: number, yTop: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || yTop < 8 || yTop >= WORLD_HEIGHT) return;
    const col = lx | (lz << 5);
    const blocks = this.blocks;
    if (!SOFT[blocks[col | (yTop << 10)]] || yTop < this.lowest[col]) return;
    let y = yTop;
    while (y > yTop - 6 && SOFT[blocks[col | ((y - 1) << 10)]]) y--;
    const under = blocks[col | ((y - 1) << 10)];
    if (SOFT[under] || LIQUID[under]) return;
    for (; y <= yTop; y++) blocks[col | (y << 10)] = id;
  }

  /** Straight run of solid blocks between two points (a branch or a leaning trunk). */
  line(xa: number, ya: number, za: number, xb: number, yb: number, zb: number, id: number): void {
    const n = Math.max(Math.abs(xb - xa), Math.abs(yb - ya), Math.abs(zb - za));
    if (n === 0) {
      this.solid(xa, ya, za, id);
      return;
    }
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      this.solid(Math.round(xa + (xb - xa) * t), Math.round(ya + (yb - ya) * t), Math.round(za + (zb - za) * t), id);
    }
  }

  /** Ragged ellipsoid centred on (cx, cy, cz); layers below cy + cut are left out. `solid` picks rock rules over leaf rules. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, cut: number, id: number, solid = false): void {
    const xa = Math.max(Math.ceil(cx - rx), this.x0);
    const xb = Math.min(Math.floor(cx + rx), this.x0 + CHUNK_SIZE - 1);
    const za = Math.max(Math.ceil(cz - rx), this.z0);
    const zb = Math.min(Math.floor(cz + rx), this.z0 + CHUNK_SIZE - 1);
    if (xa > xb || za > zb) return;
    const seed = this.seed;
    const irx = 1 / (rx * rx);
    const iry = 1 / (ry * ry);
    for (let y = Math.ceil(cy + cut); y <= cy + ry; y++) {
      const qy = (y - cy) * (y - cy) * iry;
      if (qy > 1) continue;
      for (let z = za; z <= zb; z++) {
        for (let x = xa; x <= xb; x++) {
          const q = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) * irx + qy;
          if (q > 1) continue;
          if (q > 0.62 && (hash3(seed, x, y, z) & 255) < (q - 0.62) * 520) continue;
          if (solid) this.solid(x, y, z, id);
          else this.leaf(x, y, z, id);
        }
      }
    }
  }

  /**
   * Horizontal ring (or disc when `inner` is 0). `solid` uses wood rules, otherwise leaf rules;
   * `ragged` drops that fraction of the outermost cells so wide discs do not read as perfect circles.
   */
  ring(cx: number, y: number, cz: number, inner: number, outer: number, id: number, solid: boolean, ragged = 0): void {
    const xa = Math.max(Math.ceil(cx - outer), this.x0);
    const xb = Math.min(Math.floor(cx + outer), this.x0 + CHUNK_SIZE - 1);
    const za = Math.max(Math.ceil(cz - outer), this.z0);
    const zb = Math.min(Math.floor(cz + outer), this.z0 + CHUNK_SIZE - 1);
    if (xa > xb || za > zb) return;
    const o2 = outer * outer;
    const i2 = inner * inner;
    const rim = outer > 1 ? (outer - 1) * (outer - 1) : 0;
    const drop = ragged * 256;
    for (let z = za; z <= zb; z++) {
      for (let x = xa; x <= xb; x++) {
        const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
        if (d2 > o2 || d2 < i2) continue;
        if (drop > 0 && d2 > rim && (hash3(this.seed, x, y, z) & 255) < drop) continue;
        if (solid) this.solid(x, y, z, id);
        else this.leaf(x, y, z, id);
      }
    }
  }

  /** A climbing plant hanging down from (x, y, z) until it reaches `length` or meets anything. */
  drape(x: number, y: number, z: number, length: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0) return;
    const col = lx | (lz << 5);
    for (let i = 0; i < length; i++) {
      const yy = y - i;
      if (yy < Math.max(1, this.lowest[col]) || yy >= WORLD_HEIGHT || this.blocks[col | (yy << 10)] !== B.AIR) return;
      this.blocks[col | (yy << 10)] = id;
    }
  }
}
