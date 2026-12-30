import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { Noise } from '../../../core/noise';
import { hash2, hash3, hash32 } from '../../../core/rng';
import { B, BLOCK_DEFS } from '../../../content/blocks';
import { Bi } from '../biomes';
import { COL_FROZEN, COL_LAVA, COL_WET, GRID_MARGIN, GRID_SIZE, type ChunkGrid } from './grid';
import type { Terrain } from './terrain';

const SL = SEA_LEVEL;
/** Trees are placed one candidate per cell of this size, at a hashed position inside the cell. */
const CELL = 5;
/** No tree reaches further than this from its trunk, so candidates this far outside a chunk can be ignored. */
const MARGIN = 8;
const MAX_DENSITY = 0.9;
/** Trees thin out to nothing around each zone centre, leaving a clearing for the town site. */
const CLEARING_INNER = 26;
const CLEARING_OUTER = 46;
const TAU = Math.PI * 2;

/** Blocks a trunk or cap may grow through: air, foliage and small plants, but never terrain or liquid. */
const SOFT = new Uint8Array(256);
SOFT[B.AIR] = 1;
for (const d of BLOCK_DEFS) if (d.shape === 'cross' || d.tags.includes('leaves')) SOFT[d.id] = 1;

const K_OAK = 1;
const K_BIG_OAK = 2;
const K_BIRCH = 3;
const K_PINE = 4;
const K_PALM = 5;
const K_GIANT = 6;
const K_JUNGLE = 7;
const K_BUSH = 8;
const K_SAVANNA = 9;
const K_DEAD = 10;
const K_WILLOW = 11;
const K_SHROOM_RED = 12;
const K_SHROOM_BLUE = 13;
const K_SHROOM_SMALL = 14;
const K_SPIRE = 15;
const K_CACTUS = 16;

const DIR_X = [1, -1, 0, 0, 1, 1, -1, -1];
const DIR_Z = [0, 0, 1, -1, 1, -1, 1, -1];

/** A weighted list of blocks to pick from. */
interface Mix {
  ids: Uint8Array;
  cdf: Float32Array;
}

function mix(entries: Array<[number, number]>): Mix {
  const ids = new Uint8Array(entries.length);
  const cdf = new Float32Array(entries.length);
  let total = 0;
  for (const e of entries) total += e[1];
  let acc = 0;
  entries.forEach((e, i) => {
    acc += e[1] / total;
    ids[i] = e[0];
    cdf[i] = acc;
  });
  if (entries.length > 0) cdf[entries.length - 1] = 1;
  return { ids, cdf };
}

function pickFrom(m: Mix, pick: number): number {
  const cdf = m.cdf;
  let i = 0;
  while (pick >= cdf[i]) i++;
  return m.ids[i];
}

/**
 * Ground cover of one kind of soil, in three layers:
 *  - `fill` (grass, ferns) grows in patches: up to `fillDensity` of the columns inside a patch and a
 *    small fraction of that between patches, so bare ground shows;
 *  - `accent` (flowers) grows in occasional drifts, mostly of one kind per drift, up to `accentDensity` inside one;
 *  - `rare` (herbs, bushes, mushrooms) is scattered evenly and thinly: a find, not a carpet.
 */
interface Cover {
  fillDensity: number;
  fill: Mix;
  accentDensity: number;
  accent: Mix;
  rareDensity: number;
  rare: Mix;
}

function cover(
  fillDensity: number, fill: Array<[number, number]>, accentDensity = 0, accent: Array<[number, number]> = [], rareDensity = 0,
  rare: Array<[number, number]> = [],
): Cover {
  return { fillDensity, fill: mix(fill), accentDensity, accent: mix(accent), rareDensity, rare: mix(rare) };
}

const C_MEADOW = cover(
  0.34, [[B.TALL_GRASS, 1]],
  0.2, [[B.FLOWER_RED, 6], [B.FLOWER_YELLOW, 8], [B.FLOWER_BLUE, 5], [B.FLOWER_WHITE, 5]],
  0.005, [[B.SUNLEAF, 1.6], [B.FLAX, 1.6], [B.WHEAT, 1.6], [B.BERRY_BUSH, 1], [B.PUMPKIN, 0.25]],
);
const C_FOREST = cover(
  0.3, [[B.TALL_GRASS, 40], [B.FERN, 32]],
  0.1, [[B.FLOWER_WHITE, 3], [B.FLOWER_BLUE, 2]],
  0.011, [[B.MUSHROOM_RED, 3], [B.BERRY_BUSH, 3], [B.MOONPETAL, 0.3], [B.PUMPKIN, 0.3], [B.THORNBUSH, 0.6]],
);
const C_BLOSSOM = cover(
  0.3, [[B.TALL_GRASS, 30], [B.FERN, 10]],
  0.34, [[B.FLOWER_WHITE, 20], [B.FLOWER_RED, 12], [B.FLOWER_BLUE, 8]],
  0.003, [[B.MOONPETAL, 1]],
);
const C_PINEWOOD = cover(
  0.24, [[B.TALL_GRASS, 30], [B.FERN, 38]],
  0.06, [[B.FLOWER_BLUE, 1]],
  0.011, [[B.MUSHROOM_RED, 4], [B.BERRY_BUSH, 3], [B.THORNBUSH, 1.5]],
);
const C_FROST = cover(0.2, [[B.SNOW_TUFT, 40], [B.TALL_GRASS, 25], [B.FERN, 10]], 0.08, [[B.FLOWER_WHITE, 1]], 0.0025, [[B.FROSTCAP, 1]]);
const C_SNOW = cover(0.1, [[B.SNOW_TUFT, 1]], 0, [], 0.005, [[B.FROSTCAP, 5], [B.DEAD_BUSH, 5]]);
const C_ALPINE = cover(
  0.3, [[B.TALL_GRASS, 55], [B.FERN, 8]], 0.16, [[B.FLOWER_WHITE, 10], [B.FLOWER_BLUE, 10]], 0.004, [[B.BERRY_BUSH, 1]],
);
const C_DESERT = cover(0.04, [[B.DEAD_BUSH, 45], [B.DRY_TUFT, 45]], 0, [], 0.002, [[B.THORNBUSH, 1]]);
const C_OASIS = cover(
  0.42, [[B.TALL_GRASS, 60], [B.REEDS, 15]], 0.1, [[B.FLOWER_YELLOW, 1]], 0.03, [[B.FLAX, 4], [B.WHEAT, 4], [B.BERRY_BUSH, 3]],
);
const C_SAVANNA = cover(
  0.34, [[B.DRY_TUFT, 74], [B.TALL_GRASS, 8]],
  0.06, [[B.FLOWER_YELLOW, 1]],
  0.009, [[B.THORNBUSH, 4], [B.DEAD_BUSH, 4], [B.WHEAT, 3], [B.PUMPKIN, 0.4]],
);
const C_JUNGLE = cover(
  0.56, [[B.BROADLEAF, 40], [B.FERN, 28], [B.TALL_GRASS, 20]],
  0.1, [[B.FLOWER_RED, 3], [B.FLOWER_YELLOW, 1.5]],
  0.012, [[B.BERRY_BUSH, 2], [B.PUMPKIN, 0.8]],
);
const C_BOG = cover(
  0.4, [[B.REEDS, 34], [B.TALL_GRASS, 28], [B.FERN, 12]],
  0, [],
  0.03, [[B.MUSHROOM_RED, 7], [B.FLAX, 3], [B.THORNBUSH, 2.5], [B.DEAD_BUSH, 3]],
);
const C_ASH = cover(0.022, [[B.DEAD_BUSH, 1]], 0, [], 0.007, [[B.FIREBLOOM, 28], [B.THORNBUSH, 12]]);
const C_SPORE = cover(
  0.3, [[B.FERN, 22], [B.TALL_GRASS, 18], [B.MUSHROOM_RED, 14]], 0.3, [[B.GLOWSHROOM, 22], [B.MUSHROOM_RED, 6]], 0.006, [[B.SPORE_BLOOM, 1]],
);
const C_SHARD = cover(0.035, [[B.DRY_TUFT, 40], [B.DEAD_BUSH, 30]], 0, [], 0.004, [[B.GLOWSHROOM, 1]]);
const C_BEACH = cover(0.04, [[B.DRY_TUFT, 70], [B.DEAD_BUSH, 30]]);

/** Fill between patches, and accents outside drifts, as a fraction of the density inside. */
const FILL_FLOOR = 0.1;
const ACCENT_FLOOR = 0.02;

/** Small hash-driven random stream for shaping one tree. Reseeded per tree; never allocates. */
class Dice {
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
}

const ss = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/**
 * Trees, giant mushrooms, crystal spires, cacti and ground cover. Every tree is a pure function
 * of the hash of its cell and of the terrain at its base, so the part of a tree that falls into
 * a neighbouring chunk is generated identically there.
 */
export class Flora {
  private readonly nPatch: Noise;
  private readonly nGrove: Noise;
  private readonly treeSeed: number;
  private readonly plantSeed: number;
  private readonly dice = new Dice();
  private blocks: Uint8Array = new Uint8Array(0);
  private x0 = 0;
  private z0 = 0;
  private grid!: ChunkGrid;

  /** Column facts loaded by `look`. */
  private cGround = 0;
  private cSurf = 0;
  private cWet = false;
  private cTownDist = 0;
  private cTemp = 0;
  private cBuilt = false;

  /** The tree planned by `plan`. */
  private kind = 0;
  private tx = 0;
  private tz = 0;
  private base = 0;
  private logB = 0;
  private leafB = 0;
  private tseed = 0;
  private large = false;

  constructor(
    seed: number,
    private readonly terrain: Terrain,
  ) {
    this.nPatch = new Noise(hash32(seed ^ 0xf10ea001));
    this.nGrove = new Noise(hash32(seed ^ 0xf10ea002));
    this.treeSeed = hash32(seed ^ 0xf10ea003);
    this.plantSeed = hash32(seed ^ 0xf10ea004);
  }

  private look(x: number, z: number): void {
    const g = this.grid;
    const i = g.indexOf(x, z);
    if (i >= 0) {
      this.cGround = g.ground[i];
      this.cSurf = g.surf[i];
      this.cWet = (g.flags[i] & COL_WET) !== 0;
      this.cTownDist = g.townDist[i];
      this.cTemp = g.temperature[i];
      this.cBuilt = g.built[i] === 1;
    } else {
      const t = this.terrain;
      t.sample(x, z);
      this.cGround = t.ground;
      this.cSurf = t.surf;
      this.cWet = t.wet;
      this.cTownDist = t.townDist;
      this.cTemp = t.site.temperature;
      this.cBuilt = t.built;
    }
  }

  private groundAt(x: number, z: number): number {
    const i = this.grid.indexOf(x, z);
    if (i >= 0) return this.grid.ground[i];
    this.terrain.sample(x, z);
    return this.terrain.ground;
  }

  /** Decide whether the tree cell holds a tree and which one. Fills the `kind`, `tx`, `tz`, ... fields. */
  private plan(cellX: number, cellZ: number): boolean {
    const hc = hash2(this.treeSeed, cellX, cellZ);
    const roll = ((hc >>> 8) & 0xffff) / 65536;
    if (roll >= MAX_DENSITY) return false;
    const tx = cellX * CELL + (hc % CELL);
    const tz = cellZ * CELL + ((hc >>> 3) % CELL);
    this.look(tx, tz);
    const ground = this.cGround;
    const surf = this.cSurf;
    if (this.cWet || ground < SL - 1 || this.cTownDist < CLEARING_INNER || this.cBuilt) return false;
    const patch = this.nPatch.noise2(tx / 75, tz / 75);
    const pick = (hash32(hc ^ 0x68bc21eb) & 0xffff) / 65536;
    const warm = this.cTemp > 0.6;
    const shore = ground <= SL + 1;

    let density = 0;
    let kind = 0;
    let log: number = B.OAK_LOG;
    let leaf: number = B.OAK_LEAVES;
    let maxSlope = 2;
    switch (surf) {
      case Bi.MEADOW:
        density = patch > 0.42 ? 0.3 : 0.012;
        kind = pick < 0.25 ? K_BUSH : pick < 0.7 ? K_OAK : pick < 0.9 ? K_BIRCH : K_BIG_OAK;
        break;
      case Bi.FOREST: {
        density = 0.52 + 0.3 * patch;
        kind = pick < 0.5 ? K_OAK : pick < 0.8 ? K_BIRCH : pick < 0.92 ? K_BIG_OAK : K_BUSH;
        const grove = this.nGrove.noise2(tx / 170, tz / 170);
        if (grove > 0.6) leaf = B.BLOSSOM_LEAVES;
        else if (grove < -0.62) leaf = B.AUTUMN_LEAVES;
        break;
      }
      case Bi.PINEWOOD:
        density = (0.45 + 0.3 * patch) * (1 - 0.7 * ss(112, 124, ground));
        kind = pick < 0.07 ? K_DEAD : K_PINE;
        break;
      case Bi.TUNDRA:
        density = patch > 0.25 ? 0.22 : 0.03;
        kind = pick < 0.15 ? K_DEAD : K_PINE;
        break;
      case Bi.ALPINE:
        density = 0.3 * (1 - ss(100, 122, ground)) * (0.6 + 0.4 * patch);
        kind = K_PINE;
        break;
      case Bi.DESERT:
        if (ground <= SL + 2) {
          density = 0.5;
          kind = K_PALM;
        } else {
          density = 0.034;
          kind = pick < 0.1 ? K_DEAD : K_CACTUS;
          maxSlope = 3;
        }
        break;
      case Bi.SAVANNA:
        density = patch > 0.5 ? 0.16 : 0.06;
        kind = pick < 0.05 ? K_DEAD : pick < 0.15 ? K_BUSH : K_SAVANNA;
        break;
      case Bi.JUNGLE:
        density = 0.85;
        kind = pick < 0.1 ? K_GIANT : pick < 0.58 ? K_JUNGLE : K_BUSH;
        log = B.JUNGLE_LOG;
        leaf = B.JUNGLE_LEAVES;
        break;
      case Bi.BOG:
        density = 0.16 + 0.1 * patch;
        kind = pick < 0.45 ? K_DEAD : K_WILLOW;
        break;
      case Bi.ASHLANDS:
        density = 0.05;
        kind = K_DEAD;
        log = B.ASHEN_LOG;
        maxSlope = 3;
        break;
      case Bi.SPOREWOOD:
        density = 0.4 + 0.2 * patch;
        kind = pick < 0.5 ? K_SHROOM_RED : pick < 0.8 ? K_SHROOM_BLUE : K_SHROOM_SMALL;
        break;
      case Bi.SHARDLANDS:
        density = patch > 0.3 ? 0.25 : 0.1;
        kind = K_SPIRE;
        maxSlope = 4;
        break;
      default:
        density = 0.3;
        kind = ground <= SL + 2 ? K_PALM : K_OAK;
        break;
    }
    if (shore && warm && (surf === Bi.MEADOW || surf === Bi.FOREST || surf === Bi.SAVANNA || surf === Bi.JUNGLE)) {
      density = 0.25;
      kind = K_PALM;
    } else if (ground < SL && surf !== Bi.BOG) {
      return false;
    }
    density *= ss(CLEARING_INNER, CLEARING_OUTER, this.cTownDist);
    if (roll >= density) return false;

    const sx = Math.abs(this.groundAt(tx + 2, tz) - ground);
    const sz = Math.abs(this.groundAt(tx, tz + 2) - ground);
    if (sx > maxSlope || sz > maxSlope) return false;
    if (this.terrain.openness(tx, tz) > 0.3) return false;

    if (kind === K_PINE) {
      log = B.PINE_LOG;
      leaf = surf === Bi.TUNDRA || ground >= (surf === Bi.ALPINE ? 100 : 106) ? B.SNOWY_LEAVES : B.PINE_LEAVES;
    } else if (kind === K_BIRCH) {
      log = B.BIRCH_LOG;
      if (leaf === B.OAK_LEAVES) leaf = B.BIRCH_LEAVES;
    } else if (kind === K_PALM) {
      log = B.PALM_LOG;
      leaf = B.PALM_LEAVES;
    } else if (kind === K_DEAD && log === B.OAK_LOG) {
      log = B.DEAD_LOG;
    } else if (kind === K_SAVANNA) {
      leaf = B.BIRCH_LEAVES;
    } else if (kind === K_SPIRE) {
      log = pick < 0.6 ? B.CRYSTAL_VIOLET : B.CRYSTAL_BLUE;
    }
    this.kind = kind;
    this.tx = tx;
    this.tz = tz;
    this.base = ground;
    this.logB = log;
    this.leafB = leaf;
    this.tseed = hash32(hc ^ 0x5bd1e995);
    this.large = (this.tseed & 7) === 0;
    return true;
  }

  // --- block stamping, clipped to the chunk ---

  private leaf(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 1 || y >= WORLD_HEIGHT) return;
    const i = lx | (lz << 5) | (y << 10);
    if (this.blocks[i] === B.AIR) this.blocks[i] = id;
  }

  private wood(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0 || y < 1 || y >= WORLD_HEIGHT) return;
    const i = lx | (lz << 5) | (y << 10);
    if (SOFT[this.blocks[i]]) this.blocks[i] = id;
  }

  private trunk(x: number, y: number, z: number, height: number, id: number): void {
    for (let i = 0; i < height; i++) this.wood(x, y + i, z, id);
  }

  /** Ragged ellipsoid of leaves centred on (cx, cy, cz); layers below cy + cut are left out. */
  private blob(cx: number, cy: number, cz: number, rx: number, ry: number, cut: number, id: number): void {
    const xa = Math.max(Math.ceil(cx - rx), this.x0);
    const xb = Math.min(Math.floor(cx + rx), this.x0 + CHUNK_SIZE - 1);
    const za = Math.max(Math.ceil(cz - rx), this.z0);
    const zb = Math.min(Math.floor(cz + rx), this.z0 + CHUNK_SIZE - 1);
    if (xa > xb || za > zb) return;
    const seed = this.tseed;
    const irx = 1 / (rx * rx);
    const iry = 1 / (ry * ry);
    for (let y = Math.ceil(cy + cut); y <= cy + ry; y++) {
      const qy = (y - cy) * (y - cy) * iry;
      for (let z = za; z <= zb; z++) {
        for (let x = xa; x <= xb; x++) {
          const q = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) * irx + qy;
          if (q > 1) continue;
          if (q > 0.62 && (hash3(seed, x, y, z) & 255) < (q - 0.62) * 520) continue;
          this.leaf(x, y, z, id);
        }
      }
    }
  }

  /** Horizontal ring (or disc when `inner` is 0) of blocks; `solid` uses trunk rules, otherwise leaf rules. */
  private ring(cx: number, y: number, cz: number, inner: number, outer: number, id: number, solid: boolean): void {
    const o2 = outer * outer;
    const i2 = inner * inner;
    for (let z = Math.ceil(cz - outer); z <= cz + outer; z++) {
      for (let x = Math.ceil(cx - outer); x <= cx + outer; x++) {
        const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
        if (d2 > o2 || d2 < i2) continue;
        if (solid) this.wood(x, y, z, id);
        else this.leaf(x, y, z, id);
      }
    }
  }

  /** Vines hanging down from (x, y, z) until they reach `length` or meet anything. */
  private vine(x: number, y: number, z: number, length: number): void {
    const lx = x - this.x0;
    const lz = z - this.z0;
    if (((lx | lz) & ~31) !== 0) return;
    const col = lx | (lz << 5);
    for (let i = 0; i < length; i++) {
      const yy = y - i;
      if (yy < 1 || yy >= WORLD_HEIGHT || this.blocks[col | (yy << 10)] !== B.AIR) return;
      this.blocks[col | (yy << 10)] = B.VINES;
    }
  }

  // --- tree shapes ---

  private stamp(): void {
    const d = this.dice;
    d.seed(this.tseed);
    const x = this.tx;
    const z = this.tz;
    const y = this.base + 1;
    const log = this.logB;
    const leaf = this.leafB;
    switch (this.kind) {
      case K_OAK: {
        const h = d.int(4, 6);
        this.trunk(x, y, z, h, log);
        this.blob(x, y + h, z, d.range(2.5, 3.4), d.range(2.1, 2.7), -1, leaf);
        break;
      }
      case K_BIG_OAK: {
        const h = d.int(7, 9);
        this.trunk(x, y, z, h, log);
        this.blob(x, y + h, z, 4.2, 3.1, -1, leaf);
        for (let k = 0; k < 2; k++) {
          const dir = d.int(4, 7);
          const by = y + h - 3 + k;
          this.wood(x + DIR_X[dir], by, z + DIR_Z[dir], log);
          this.blob(x + DIR_X[dir] * 2, by + 1, z + DIR_Z[dir] * 2, 2.8, 2.1, -1, leaf);
        }
        break;
      }
      case K_BIRCH: {
        const h = d.int(6, 10);
        this.trunk(x, y, z, h, log);
        this.blob(x, y + h - 1, z, 2.1, 3, -2, leaf);
        break;
      }
      case K_PINE: {
        const h = d.int(7, 13);
        this.trunk(x, y, z, h, log);
        const from = 2 + d.int(0, 1);
        const layers = h - from + 1;
        const widest = 2.2 + h * 0.12;
        for (let i = 0; i < layers; i++) {
          const r = widest * (1 - i / layers) - (i & 1 ? 0.8 : 0);
          if (r >= 0.9) this.ring(x, y + from + i, z, 0, r, leaf, false);
          else this.leaf(x, y + from + i, z, leaf);
        }
        this.leaf(x, y + h, z, leaf);
        this.leaf(x, y + h + 1, z, leaf);
        break;
      }
      case K_PALM: {
        const h = d.int(5, 8);
        const dir = d.int(0, 3);
        const lean = d.int(0, 2);
        let px = x;
        let pz = z;
        for (let i = 0; i < h; i++) {
          const t = i / (h - 1);
          const off = Math.round(lean * t * t);
          px = x + DIR_X[dir] * off;
          pz = z + DIR_Z[dir] * off;
          this.wood(px, y + i, pz, log);
        }
        const py = y + h - 1;
        this.leaf(px, py + 1, pz, leaf);
        for (let k = 0; k < 8; k++) {
          const len = (k < 4 ? 3 : 2) + d.int(0, 1);
          for (let s = 1; s <= len; s++) {
            const rise = k < 4 ? (s <= 2 ? 1 : s === 3 ? 0 : -1) : 2 - s;
            this.leaf(px + DIR_X[k] * s, py + rise, pz + DIR_Z[k] * s, leaf);
          }
        }
        break;
      }
      case K_GIANT: {
        const h = d.int(20, 29);
        for (let i = -2; i < h; i++) {
          this.wood(x, y + i, z, log);
          this.wood(x + 1, y + i, z, log);
          this.wood(x, y + i, z + 1, log);
          this.wood(x + 1, y + i, z + 1, log);
        }
        // Buttress roots: every block around the 2x2 trunk flares up to a different height.
        for (let k = 0; k < 8; k++) {
          const side = k >> 1;
          const along = k & 1;
          const rx = side === 0 ? x - 1 : side === 1 ? x + 2 : x + along;
          const rz = side === 2 ? z - 1 : side === 3 ? z + 2 : z + along;
          const rh = d.int(1, 5);
          for (let i = -2; i < rh; i++) this.wood(rx, y + i, rz, log);
          if (rh >= 3 && d.next() < 0.6) {
            const ox = side === 0 ? -1 : side === 1 ? 1 : 0;
            const oz = side === 2 ? -1 : side === 3 ? 1 : 0;
            for (let i = -2; i < rh - 2; i++) this.wood(rx + ox, y + i, rz + oz, log);
          }
        }
        const cx = x + 0.5;
        const cz = z + 0.5;
        const top = y + h;
        const r = d.range(5.5, 6.5);
        this.blob(cx, top, cz, r, 3.4, -2, leaf);
        const boughs = d.int(2, 3);
        for (let k = 0; k < boughs; k++) {
          const dir = d.int(0, 7);
          const by = y + Math.floor(h * d.range(0.5, 0.78));
          const ox = DIR_X[dir] > 0 ? 1 : 0;
          const oz = DIR_Z[dir] > 0 ? 1 : 0;
          for (let s = 1; s <= 3; s++) this.wood(x + ox + DIR_X[dir] * s, by + (s >> 1), z + oz + DIR_Z[dir] * s, log);
          this.blob(x + ox + DIR_X[dir] * 3, by + 2, z + oz + DIR_Z[dir] * 3, 3, 2, -1, leaf);
        }
        const vines = d.int(10, 18);
        for (let k = 0; k < vines; k++) {
          const ang = d.next() * TAU;
          const rad = d.range(2.5, r - 0.5);
          this.vine(Math.round(cx + Math.cos(ang) * rad), top - 3, Math.round(cz + Math.sin(ang) * rad), d.int(3, 14));
        }
        for (let k = 0; k < 5; k++) {
          const side = d.int(0, 3);
          const along = d.int(0, 1);
          const vx = side === 0 ? x - 1 : side === 1 ? x + 2 : x + along;
          const vz = side === 2 ? z - 1 : side === 3 ? z + 2 : z + along;
          this.vine(vx, y + d.int(8, h - 5), vz, d.int(3, 9));
        }
        break;
      }
      case K_JUNGLE: {
        const h = d.int(8, 13);
        this.trunk(x, y, z, h, log);
        const r = d.range(3, 4);
        this.blob(x, y + h, z, r, 2.4, -1, leaf);
        const vines = d.int(2, 5);
        for (let k = 0; k < vines; k++) {
          const ang = d.next() * TAU;
          const rad = d.range(1.5, r - 0.5);
          this.vine(Math.round(x + Math.cos(ang) * rad), y + h - 2, Math.round(z + Math.sin(ang) * rad), d.int(2, 7));
        }
        break;
      }
      case K_BUSH:
        this.wood(x, y, z, log);
        this.blob(x, y + 1, z, d.range(1.5, 2.1), 1.4, -1, leaf);
        break;
      case K_SAVANNA: {
        const h = d.int(4, 6);
        const dir = d.int(0, 3);
        const bend = d.next() < 0.6 ? 1 : 0;
        const half = h >> 1;
        let px = x;
        let pz = z;
        for (let i = 0; i < h; i++) {
          if (i === half) {
            px += DIR_X[dir] * bend;
            pz += DIR_Z[dir] * bend;
          }
          this.wood(px, y + i, pz, log);
        }
        const r = d.range(3, 4.2);
        this.ring(px, y + h, pz, 0, r, leaf, false);
        this.ring(px, y + h + 1, pz, 0, r - 1.6, leaf, false);
        break;
      }
      case K_DEAD: {
        const h = d.int(3, 7);
        this.trunk(x, y, z, h, log);
        const arms = d.int(1, 3);
        for (let k = 0; k < arms; k++) {
          const dir = d.int(0, 3);
          const by = y + d.int(h >> 1, h - 1);
          this.wood(x + DIR_X[dir], by, z + DIR_Z[dir], log);
          if (d.next() < 0.6) this.wood(x + DIR_X[dir] * 2, by + 1, z + DIR_Z[dir] * 2, log);
        }
        break;
      }
      case K_WILLOW: {
        const h = d.int(4, 6);
        this.trunk(x, y, z, h, log);
        this.blob(x, y + h, z, 3.3, 2.1, -1, leaf);
        const vines = d.int(8, 14);
        for (let k = 0; k < vines; k++) {
          const ang = d.next() * TAU;
          const rad = d.range(2, 3.2);
          this.vine(Math.round(x + Math.cos(ang) * rad), y + h - 2, Math.round(z + Math.sin(ang) * rad), d.int(2, 5));
        }
        break;
      }
      case K_SHROOM_RED: {
        const h = this.large ? d.int(10, 13) : d.int(5, 9);
        const r = this.large ? 5 : d.int(3, 4);
        this.trunk(x, y, z, h, B.SHROOM_STEM);
        this.ring(x, y + h - 1, z, r - 1.2, r + 0.3, B.SHROOM_CAP_RED, true);
        this.ring(x, y + h, z, 0, r + 0.3, B.SHROOM_CAP_RED, true);
        this.ring(x, y + h + 1, z, 0, r - 1.3, B.SHROOM_CAP_RED, true);
        break;
      }
      case K_SHROOM_BLUE: {
        const h = d.int(7, 14);
        const r = d.int(2, 3);
        this.trunk(x, y, z, h, B.SHROOM_STEM);
        this.ring(x, y + h - 2, z, r - 0.8, r + 0.2, B.SHROOM_CAP_BLUE, true);
        this.ring(x, y + h - 1, z, r - 0.8, r + 0.2, B.SHROOM_CAP_BLUE, true);
        this.ring(x, y + h, z, 0, r + 0.2, B.SHROOM_CAP_BLUE, true);
        this.ring(x, y + h + 1, z, 0, r - 1.2, B.SHROOM_CAP_BLUE, true);
        break;
      }
      case K_SHROOM_SMALL: {
        const h = d.int(2, 3);
        this.trunk(x, y, z, h, B.SHROOM_STEM);
        this.ring(x, y + h, z, 0, 1.5, d.next() < 0.5 ? B.SHROOM_CAP_RED : B.SHROOM_CAP_BLUE, true);
        break;
      }
      case K_SPIRE: {
        const h = this.large ? d.int(14, 22) : d.int(5, 12);
        const r = this.large ? d.range(2, 2.8) : d.range(1.1, 1.9);
        this.spire(x, y - 3, z, h, r, d.range(-0.28, 0.28), d.range(-0.28, 0.28), log);
        const shards = d.int(1, 3);
        for (let k = 0; k < shards; k++) {
          const ang = d.next() * TAU;
          const cos = Math.cos(ang);
          const sin = Math.sin(ang);
          const off = d.range(1.8, 2.8);
          this.spire(Math.round(x + cos * off), y - 3, Math.round(z + sin * off), Math.max(3, Math.round(h * 0.35)), 0.9, cos * 0.35, sin * 0.35, log);
        }
        break;
      }
      default: {
        const h = d.int(2, 5);
        this.trunk(x, y, z, h, B.CACTUS);
        if (h >= 3 && d.next() < 0.6) {
          const dir = d.int(0, 3);
          const ay = y + d.int(1, h - 2);
          this.wood(x + DIR_X[dir], ay, z + DIR_Z[dir], B.CACTUS);
          this.wood(x + DIR_X[dir], ay + 1, z + DIR_Z[dir], B.CACTUS);
          if (d.next() < 0.4) this.wood(x - DIR_X[dir], ay + 1, z - DIR_Z[dir], B.CACTUS);
        }
        break;
      }
    }
  }

  /** Tapering, leaning crystal column. It starts below ground so it stays rooted on slopes. */
  private spire(x: number, y: number, z: number, height: number, radius: number, leanX: number, leanZ: number, id: number): void {
    const total = height + 3;
    for (let i = 0; i < total; i++) {
      const t = i <= 3 ? 0 : (i - 3) / height;
      const r = radius * (1 - t * 0.92);
      const cx = x + leanX * i;
      const cz = z + leanZ * i;
      if (r < 0.75) this.wood(Math.round(cx), y + i, Math.round(cz), id);
      else this.ring(cx, y + i, cz, 0, r, id, true);
    }
  }

  /** Stamp every tree that can reach into the chunk. Cells are visited in a fixed order so overlaps resolve the same everywhere. */
  trees(blocks: Uint8Array, grid: ChunkGrid): void {
    this.blocks = blocks;
    this.grid = grid;
    this.x0 = grid.x0;
    this.z0 = grid.z0;
    const cx0 = Math.floor((grid.x0 - MARGIN) / CELL);
    const cx1 = Math.floor((grid.x0 + CHUNK_SIZE - 1 + MARGIN) / CELL);
    const cz0 = Math.floor((grid.z0 - MARGIN) / CELL);
    const cz1 = Math.floor((grid.z0 + CHUNK_SIZE - 1 + MARGIN) / CELL);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (this.plan(cx, cz)) this.stamp();
      }
    }
  }

  /**
   * The ground-cover block for a column, or 0 for none: a pure function of position, surface
   * biome and the block the plant would stand on.
   */
  coverAt(x: number, z: number, surf: number, soil: number, ground: number): number {
    const waterside = ground <= SL;
    let c: Cover;
    switch (soil) {
      case B.GRASS:
        if (surf === Bi.FOREST) c = this.nGrove.noise2(x / 170, z / 170) > 0.6 ? C_BLOSSOM : C_FOREST;
        else if (surf === Bi.PINEWOOD) c = C_PINEWOOD;
        else if (surf === Bi.ALPINE) c = C_ALPINE;
        else if (surf === Bi.DESERT) c = C_OASIS;
        else c = C_MEADOW;
        break;
      case B.DRY_GRASS:
        c = C_SAVANNA;
        break;
      case B.LUSH_GRASS:
        c = C_JUNGLE;
        break;
      case B.FROST_GRASS:
        c = C_FROST;
        break;
      case B.SPORETURF:
        c = C_SPORE;
        break;
      case B.BOG_GRASS:
      case B.MUD:
        c = C_BOG;
        break;
      case B.SNOW:
        c = C_SNOW;
        break;
      case B.SAND:
      case B.RED_SAND:
        c = surf === Bi.DESERT ? C_DESERT : C_BEACH;
        break;
      case B.ASH:
        c = C_ASH;
        break;
      case B.SHARDSTONE:
        c = C_SHARD;
        break;
      default:
        return 0;
    }
    const h = hash2(this.plantSeed, x, z);
    const r = (h & 0xffff) / 65536;
    const pick = (h >>> 16) / 65536;
    // Tufts gather in patches a dozen blocks across, with a finer breakup so their edges are ragged.
    const patch = this.nPatch.noise2(x / 14 + 40.4, z / 14 - 12.1) + 0.35 * this.nPatch.noise2(x / 4.5 - 9.3, z / 4.5 + 27.7);
    const fill = c.fillDensity * (FILL_FLOOR + (1 - FILL_FLOOR) * ss(-0.2, 0.62, patch));
    if (waterside && soil !== B.SNOW && soil !== B.ASH && soil !== B.SHARDSTONE && surf !== Bi.DESERT && r < 0.12 + 0.6 * fill) return B.REEDS;
    let t = c.rareDensity;
    if (r < t) return pickFrom(c.rare, pick);
    if (c.accentDensity > 0) {
      const drift = this.nGrove.noise2(x / 21 - 71.3, z / 21 + 15.9);
      const accent = c.accentDensity * (ACCENT_FLOOR + (1 - ACCENT_FLOOR) * ss(0.42, 0.72, drift));
      if (r < t + accent) {
        // Most flowers of a drift are of the kind a slowly varying field picks, so drifts read as colour patches.
        const local = this.nGrove.noise2(x / 67 + 5.5, z / 67 - 33.1) * 1.9 + 0.5;
        const kind = ((hash32(h ^ 0x2545f491) >>> 8) & 255) < 190 ? local - Math.floor(local) : pick;
        return pickFrom(c.accent, kind);
      }
      t += accent;
    }
    return r < t + fill ? pickFrom(c.fill, pick) : 0;
  }

  /** Ground cover on land and seaweed and coral under water, for the columns of the chunk. */
  plants(blocks: Uint8Array, grid: ChunkGrid): void {
    const x0 = grid.x0;
    const z0 = grid.z0;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const gi = lx + GRID_MARGIN + (lz + GRID_MARGIN) * GRID_SIZE;
        const ground = grid.ground[gi];
        const col = lx | (lz << 5);
        const at = col | ((ground + 1) << 10);
        const flags = grid.flags[gi];
        const x = x0 + lx;
        const z = z0 + lz;
        if (flags & COL_WET) {
          if (flags & (COL_LAVA | COL_FROZEN) || blocks[at] !== B.WATER) continue;
          const depth = SL - 1 - ground;
          if (depth < 2) continue;
          const h = hash2(this.plantSeed ^ 0x5ea, x, z);
          const r = (h & 0xffff) / 65536;
          const reef = grid.temperature[gi] > 0.55 && depth <= 16 && this.nPatch.noise2(x / 19 - 7.7, z / 19 + 3.1) > 0.3;
          if (reef && r < 0.45) {
            const tall = 1 + ((h >>> 16) % Math.min(3, depth - 1));
            for (let k = 0; k < tall; k++) blocks[at + k * 1024] = B.CORAL;
          } else if (r > 0.9) {
            const tall = 1 + ((h >>> 16) % Math.min(4, depth - 1));
            for (let k = 0; k < tall; k++) blocks[at + k * 1024] = B.SEAWEED;
          }
          continue;
        }
        if (blocks[at] !== B.AIR || grid.townDist[gi] < 2.5) continue;
        const id = this.coverAt(x, z, grid.surf[gi], blocks[at - 1024], ground);
        if (id === 0) continue;
        blocks[at] = id;
        if (id === B.REEDS && (hash2(this.plantSeed ^ 0x9e, x, z) & 1) === 1 && blocks[at + 1024] === B.AIR) blocks[at + 1024] = B.REEDS;
      }
    }
  }
}
