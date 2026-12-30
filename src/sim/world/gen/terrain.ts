import { SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { Noise } from '../../../core/noise';
import { hash2, hash32, hashToFloat } from '../../../core/rng';
import { B } from '../../../content/blocks';
import { Bi } from '../biomes';
import type { ZoneField, ZoneSite } from './zones';

const SL = SEA_LEVEL;
/** Height that land eases towards where it meets the ocean: just above the waterline, so beaches form. */
const SHORE = SL + 1.3;
/** Around each land zone's centre the ground is levelled for a future town: fully flat inside, fading out. */
const TOWN_FLAT_INNER = 40;
export const TOWN_FLAT_OUTER = 76;
const MAX_HEIGHT = WORLD_HEIGHT - 6;
const RIVER_HALF_WIDTH = 0.0125;
const RIVER_SLOPE = 0.0026;

/** Indexed by Bi: height of the levelled town site, and how strongly rivers and lakes cut into the biome. */
const PLATEAU = [70, 72, 82, 70, 97, 70, 77, 74, 66.5, 80, 72, 79, 0];
const RIVER_F = [1, 1, 1, 1, 0.9, 0, 1, 1, 0.6, 1, 1, 0.8, 0];
const LAKE_F = [1, 1, 1, 0.8, 0.6, 0, 0.5, 0.8, 0.4, 0, 1, 0.5, 0];

export const ROCK_STRATA = 0;
export const ROCK_BASALT = 1;
export const ROCK_DESERT = 2;
export const ROCK_SHARD = 3;

/** Repeating stack of stone, slate and limestone layers, indexed by (y + per-column shift) & 63. */
const STRATA = new Uint8Array(64).fill(B.STONE);
for (const [from, to, id] of [[5, 9, B.SLATE], [17, 20, B.LIMESTONE], [29, 33, B.SLATE], [41, 44, B.LIMESTONE], [52, 54, B.SLATE]] as const) {
  for (let i = from; i <= to; i++) STRATA[i] = id;
}

/**
 * Reshapes the height field where structures stand (levelled pads, sunken arenas). The generator
 * installs one; without it the terrain is purely natural, which is also what structure planning samples.
 */
export interface TerrainShaper {
  /** Whether the column last passed to `shape` is built on: no trees there and a full cave roof below. */
  built: boolean;
  /** Called at the start of every column query, before any sampling state is touched, so it may sample terrain itself. */
  enter(x: number, z: number): void;
  /** The height of the column after structures, given its natural height. */
  shape(x: number, z: number, h: number): number;
}

const ss = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/** Snap a height towards steps of `step` blocks: `amount` 0 leaves it alone, 1 gives flat terraces with steep risers. */
const terrace = (v: number, step: number, e0: number, e1: number, amount: number): number => {
  const u = v / step;
  const f = Math.floor(u);
  return v + ((f + ss(e0, e1, u - f)) * step - v) * amount;
};

/**
 * The height field and surface materials. `sample` evaluates one world column and leaves the
 * result in public fields (no allocation); generateChunk, surfaceHeight and flora all use it,
 * so they agree by construction.
 */
export class Terrain {
  /** The y of the top solid terrain block. */
  ground = 0;
  /** What surfaceHeight reports: `ground`, or the ice sheet on frozen water. */
  top = 0;
  /** The biome used for surface dressing: the owning zone's, dithered with its neighbours' across borders. */
  surf = 0;
  /** The column is under liquid (ground below the waterline). */
  wet = false;
  lava = false;
  frozen = false;
  low = 0;
  mid = 0;
  hi = 0;
  /** Distance in blocks to the nearest land zone centre. */
  townDist = 0;
  site!: ZoneSite;
  /** The column is part of a structure footprint or road (always false without a shaper). */
  built = false;
  shaper: TerrainShaper | null = null;

  /** Outputs of `dress`. */
  topB = 0;
  fillB = 0;
  fillDepth = 0;
  rockKind = 0;

  private readonly nLow: Noise;
  private readonly nMid: Noise;
  private readonly nHi: Noise;
  private readonly nRidge: Noise;
  private readonly nRiver: Noise;
  private readonly nLake: Noise;
  private readonly nAux: Noise;
  private readonly nOpen: Noise;
  private readonly ditherSeed: number;
  private readonly speckSeed: number;

  constructor(
    seed: number,
    readonly zones: ZoneField,
  ) {
    this.nLow = new Noise(hash32(seed ^ 0x7e11a001));
    this.nMid = new Noise(hash32(seed ^ 0x7e11a002));
    this.nHi = new Noise(hash32(seed ^ 0x7e11a003));
    this.nRidge = new Noise(hash32(seed ^ 0x7e11a004));
    this.nRiver = new Noise(hash32(seed ^ 0x7e11a005));
    this.nLake = new Noise(hash32(seed ^ 0x7e11a006));
    this.nAux = new Noise(hash32(seed ^ 0x7e11a007));
    this.nOpen = new Noise(hash32(seed ^ 0x7e11a008));
    this.ditherSeed = hash32(seed ^ 0x7e11a009);
    this.speckSeed = hash32(seed ^ 0x7e11a00a);
  }

  /** Height of one biome's own landscape at the current column, before coasts, towns, rivers and blending. */
  private shape(biome: number, border: number, coast: number, dist: number): number {
    const px = this.zones.px;
    const pz = this.zones.pz;
    const low = this.low;
    const mid = this.mid;
    const hi = this.hi;
    const aux = this.nAux;
    switch (biome) {
      case Bi.MEADOW:
        return 70.5 + low * 6.5 + mid * 3.5 + hi * 0.9;
      case Bi.FOREST:
        return 72 + low * 9 + mid * 5.5 + hi * 1.4;
      case Bi.PINEWOOD: {
        const r = this.nRidge.ridged2(px / 260, pz / 260, 3);
        return 77 + low * 11 + mid * 6.5 + hi * 1.7 + r * r * 30 * ss(0, 70, border);
      }
      case Bi.TUNDRA: {
        const pond = Math.max(0, aux.noise2(px / 120 + 5.5, pz / 120 - 3.3) - 0.42);
        return 69.5 + low * 5 + mid * 2.5 + hi * 0.7 - pond * 30;
      }
      case Bi.ALPINE: {
        // Peaks rise away from the borders and leave a high valley around the zone centre.
        const rise = ss(0, 80, border) * (0.3 + 0.7 * ss(50, 110, dist));
        const r = this.nRidge.ridged2(px / 330, pz / 330, 4);
        const v = 80 + low * 8 + mid * 5 + hi * 2 + rise * (16 + r * Math.sqrt(r) * 104 + low * 10 + mid * 12 + hi * 4);
        return terrace(v, 13, 0.3, 0.7, 0.55 * rise);
      }
      case Bi.DESERT: {
        const dune = 1 - Math.abs(aux.noise2(px / 52 + low * 1.5, pz / 95 + 17.3));
        let v = 68.5 + low * 4.5 + dune * dune * 5.5 + hi * 0.5;
        const mm = aux.fbm2(px / 230 - 40.7, pz / 230 + 61.3, 2);
        const mesa = ss(0.3, 0.37, mm) * ss(0, 45, border);
        if (mesa > 0) v += (86 + low * 3 + ss(0.52, 0.57, mm) * 11 + hi * 0.8 - v) * mesa;
        const oasis = ss(0.78, 0.9, aux.noise2(px / 170 - 55.5, pz / 170 + 12.3));
        return v + (SL - 3.2 - v) * oasis;
      }
      case Bi.SAVANNA:
        return terrace(78 + low * 12 + mid * 4, 6, 0.3, 0.7, 0.85) + hi * 0.9;
      case Bi.JUNGLE: {
        const ravine = Math.abs(aux.noise2(px / 160 + 88.8, pz / 160 - 14.4));
        return 75 + low * 10 + mid * 7.5 + hi * 2 - (1 - ss(0.015, 0.07, ravine)) * ss(0, 40, border) * 13;
      }
      case Bi.BOG:
        return 63.5 + low * 1.5 + mid * 1.6 + hi * 0.8;
      case Bi.ASHLANDS: {
        const r = this.nRidge.ridged2(px / 170, pz / 170, 3);
        const v = 78.5 + low * 7 + mid * 5 + hi * 2.2 + r * r * 18 * ss(0, 60, border);
        // Lava pools keep well inside the zone so lava never meets a neighbour's water.
        const pool = ss(0.5, 0.64, aux.noise2(px / 110 + 3.3, pz / 110 + 71.7)) * ss(16, 44, border);
        return v + (SL - 4.5 - v) * pool;
      }
      case Bi.SPOREWOOD:
        return 71 + low * 7 + Math.abs(mid) * 9 + hi * 1.5;
      case Bi.SHARDLANDS: {
        const jag = Math.abs(aux.noise2(px / 36 - 9.9, pz / 36 + 27.2));
        return terrace(76 + low * 9 + mid * 6 + hi * 1.2 + jag * jag * 10 * ss(0, 50, border), 5, 0.25, 0.75, 0.6);
      }
      default: {
        const depth = ss(0, 110, coast);
        let v = SL - 2.8 - 27 * depth + (low * 5 + mid * 3) * depth + hi * 0.8;
        const isle = aux.noise2(px / 150 + 9.1, pz / 150 - 77.7);
        if (isle > 0.6 && depth > 0.7) v += ss(0.6, 0.88, isle) * ss(0.7, 1, depth) * 44;
        return v;
      }
    }
  }

  /** Evaluate an integer world column. */
  sample(x: number, z: number): void {
    const shaper = this.shaper;
    if (shaper !== null) shaper.enter(x, z);
    const zf = this.zones;
    zf.sample(x, z);
    const px = zf.px;
    const pz = zf.pz;
    const low = (this.low = this.nLow.fbm2(px / 340, pz / 340, 3));
    this.mid = this.nMid.fbm2(px / 96, pz / 96, 3);
    const hi = (this.hi = this.nHi.fbm2(px / 23, pz / 23, 2));
    const n = zf.n;
    let h = 0;
    let riverF = 0;
    let lakeF = 0;
    for (let k = 0; k < n; k++) {
      const site = zf.site[k] as ZoneSite;
      const b = site.biome;
      const w = zf.w[k];
      let hk = this.shape(b, zf.border[k], zf.coast[k], zf.dist[k]);
      let rf = RIVER_F[b] as number;
      let lf = LAKE_F[b] as number;
      if (b !== Bi.OCEAN) {
        hk = SHORE + (hk - SHORE) * ss(0, 75, zf.coast[k]);
        if (b === Bi.ASHLANDS) rf *= ss(8, 30, zf.border[k]);
      }
      h += w * hk;
      riverF += w * rf;
      lakeF += w * lf;
    }

    // Level the town site around the nearest land zone centre. This works on the blended height and
    // on plain world distance, so the site is round, level and continuous whatever the warp does there.
    if (zf.townDist < TOWN_FLAT_OUTER) {
      const town = zf.townSite;
      const flat = 1 - ss(TOWN_FLAT_INNER, TOWN_FLAT_OUTER, zf.townDist);
      h += ((PLATEAU[town.biome] as number) + (town.roll - 0.5) * 4 + hi * 0.7 - h) * flat;
      riverF *= 1 - flat;
      lakeF *= 1 - flat;
    }
    const owner = zf.site[0] as ZoneSite;

    const rise = h - SL;
    if (rise > -4 && rise < 68) {
      if (lakeF > 0.01) {
        const c = ss(0.58, 0.76, this.nLake.noise2(px / 480, pz / 480)) * lakeF * (1 - ss(30, 60, rise));
        if (c > 0) h += (SL - 7 - h) * c;
      }
      if (riverF > 0.01) {
        const r = Math.abs(this.nRiver.noise2(px / 900, pz / 900) + 0.22 * this.nRiver.noise2(px / 260 + 31.4, pz / 260 - 8.2));
        const up = h - SL;
        const bank = RIVER_HALF_WIDTH + RIVER_SLOPE * (5 + (up > 0 ? up * 1.5 : 0));
        if (r < bank) {
          const mid = r < RIVER_HALF_WIDTH ? 1 - r / RIVER_HALF_WIDTH : 0;
          const c = (1 - ss(RIVER_HALF_WIDTH, bank, r)) * riverF * (1 - ss(38, 68, up));
          h += (SL - 2.2 - 2.3 * mid - h) * c;
        }
      }
    }
    if (h > 160) h = 160 + (h - 160) * 0.55;
    if (shaper !== null) {
      h = shaper.shape(x, z, h);
      this.built = shaper.built;
    }
    h = h < 3 ? 3 : h > MAX_HEIGHT ? MAX_HEIGHT : h;

    const ground = Math.floor(h);
    const wet = ground < SL - 1;
    this.ground = ground;
    this.site = owner;
    this.wet = wet;
    this.lava = wet && owner.biome === Bi.ASHLANDS && zf.border[0] > 14;
    this.frozen = wet && owner.biome === Bi.TUNDRA;
    this.top = this.frozen ? SL - 1 : ground;
    this.townDist = zf.townDist;

    let surf = owner.biome;
    if (n > 1) {
      // Dress the blend band with a dither of both biomes instead of a hard line.
      const w = zf.w;
      let total = 0;
      for (let k = 0; k < n; k++) total += w[k] * w[k] * w[k];
      let r = hashToFloat(hash2(this.ditherSeed, x, z)) * total;
      for (let k = 0; k < n; k++) {
        r -= w[k] * w[k] * w[k];
        if (r < 0) {
          surf = (zf.site[k] as ZoneSite).biome;
          break;
        }
      }
    }
    this.surf = surf;
  }

  /**
   * How far caves may break through the surface at a column: 0 keeps a full roof, 1 lets them
   * open to the sky. A pure function of position so trees can avoid the openings.
   */
  openness(x: number, z: number): number {
    return ss(0.5, 0.64, this.nOpen.noise2(x / 43, z / 43));
  }

  /** Per-column offset into the rock strata, so the layers tilt and fold instead of lying flat. */
  strataShift(low: number, mid: number): number {
    return Math.floor(low * 9 + mid * 5) + 64;
  }

  /**
   * Choose the surface block, the filler under it and the bedrock type for a column.
   * `slope` is the largest height difference to the four neighbouring columns.
   */
  dress(surf: number, ground: number, slope: number, wet: boolean, lava: boolean, mid: number, hi: number, x: number, z: number): void {
    let top: number = B.GRASS;
    let fill: number = B.DIRT;
    let depth = 3;
    let rock = ROCK_STRATA;
    const shore = ground <= SL + 1;
    const speck = hash2(this.speckSeed, x, z) & 255;
    switch (surf) {
      case Bi.MEADOW:
      case Bi.FOREST:
      case Bi.SPOREWOOD:
      case Bi.SAVANNA:
        if (surf === Bi.SPOREWOOD) top = B.SPORETURF;
        else if (surf === Bi.SAVANNA) top = B.DRY_GRASS;
        if (slope >= 4) {
          top = B.STONE;
          depth = 0;
        } else if (shore) {
          top = fill = B.SAND;
        }
        break;
      case Bi.PINEWOOD:
        if (slope >= 4) {
          top = B.STONE;
          depth = 0;
        } else if (shore) {
          top = fill = B.GRAVEL;
        } else if (ground >= 113 + hi * 4) {
          top = B.SNOW;
        } else if (ground >= 100 + hi * 4) {
          top = B.FROST_GRASS;
        }
        break;
      case Bi.TUNDRA:
        if (slope >= 4) {
          top = B.STONE;
          depth = 0;
        } else {
          top = B.SNOW;
          fill = B.PACKED_SNOW;
          depth = 2;
        }
        break;
      case Bi.ALPINE: {
        const snowline = 134 + mid * 8;
        if (slope >= 4 || (slope >= 3 && ground > 104)) {
          top = B.STONE;
          depth = 0;
        } else if (ground > snowline) {
          top = B.SNOW;
          fill = B.PACKED_SNOW;
          depth = 2;
        } else if (ground > 112 + hi * 5) {
          top = speck < 90 ? B.GRAVEL : B.STONE;
          depth = 0;
        } else if (ground > 96 + hi * 4) {
          top = B.FROST_GRASS;
        } else if (shore) {
          top = fill = B.GRAVEL;
        }
        break;
      }
      case Bi.DESERT:
        rock = ROCK_DESERT;
        fill = B.SANDSTONE;
        if (slope >= 3) {
          top = B.SANDSTONE;
          depth = 0;
        } else if (shore) {
          top = B.GRASS;
          fill = B.DIRT;
        } else if (ground >= 83) {
          top = speck < 150 ? B.RED_SAND : B.SANDSTONE;
          depth = 1;
        } else {
          top = B.SAND;
          depth = 4;
        }
        break;
      case Bi.JUNGLE:
        top = B.LUSH_GRASS;
        depth = 4;
        if (slope >= 4) {
          top = B.MOSSY_STONE;
          fill = B.MOSSY_STONE;
          depth = 1;
        } else if (shore) {
          top = fill = speck < 128 ? B.SAND : B.MUD;
        }
        break;
      case Bi.BOG:
        fill = B.MUD;
        top = ground < SL || hi > 0.3 || speck < 40 ? B.MUD : B.BOG_GRASS;
        break;
      case Bi.ASHLANDS:
        rock = ROCK_BASALT;
        fill = B.BASALT;
        if (ground <= SL + 1) {
          top = speck < 70 ? B.EMBER_ROCK : speck < 120 ? B.OBSIDIAN : B.BASALT;
          depth = 0;
        } else if (slope >= 3 || mid > 0.3) {
          top = speck < 8 ? B.EMBER_ROCK : B.BASALT;
          depth = 0;
        } else {
          top = fill = B.ASH;
          depth = 2;
        }
        break;
      case Bi.SHARDLANDS:
        rock = ROCK_SHARD;
        top = hi > 0.5 ? B.GRAVEL : B.SHARDSTONE;
        fill = B.SHARDSTONE;
        depth = 2;
        break;
      default:
        if (ground <= SL + 2) top = fill = B.SAND;
        break;
    }
    if (wet) {
      depth = 3;
      if (lava) {
        top = speck < 90 ? B.OBSIDIAN : B.BASALT;
        fill = B.BASALT;
      } else if (surf === Bi.BOG) {
        top = fill = B.MUD;
      } else if (surf === Bi.TUNDRA || surf === Bi.ALPINE || surf === Bi.PINEWOOD) {
        top = fill = B.GRAVEL;
      } else if (surf === Bi.ASHLANDS) {
        top = fill = B.BASALT;
      } else if (surf === Bi.SHARDLANDS) {
        top = B.GRAVEL;
      } else if (hi > 0.45) {
        top = fill = B.CLAY;
      } else if (mid > 0.25 && ground < SL - 8) {
        top = fill = B.GRAVEL;
      } else {
        top = fill = B.SAND;
      }
    }
    this.topB = top;
    this.fillB = fill;
    this.fillDepth = depth;
    this.rockKind = rock;
  }

  /** Write one column of terrain and liquid into chunk data, using the last `dress` result. `col` is x | z << 5. */
  fillColumn(blocks: Uint8Array, col: number, ground: number, wet: boolean, lava: boolean, frozen: boolean, shift: number): void {
    const soilFrom = ground - this.fillDepth;
    const kind = this.rockKind;
    blocks[col] = B.BEDROCK;
    for (let y = 1; y < soilFrom; y++) {
      let id = STRATA[(y + shift) & 63];
      if (kind === ROCK_BASALT) {
        if (y >= 22) id = B.BASALT;
      } else if (kind === ROCK_DESERT) {
        if (y >= 56) id = (y + (shift >> 3)) % 9 < 2 ? B.RED_SAND : B.SANDSTONE;
      } else if (kind === ROCK_SHARD && y >= ground - 9) {
        id = B.SHARDSTONE;
      }
      blocks[col | (y << 10)] = id;
    }
    const fill = this.fillB;
    for (let y = soilFrom < 1 ? 1 : soilFrom; y < ground; y++) blocks[col | (y << 10)] = fill;
    // Bare rock faces show the strata instead of uniform stone.
    blocks[col | (ground << 10)] = this.topB === B.STONE && kind === ROCK_STRATA ? STRATA[(ground + shift) & 63] : this.topB;
    if (wet) {
      const liquid = lava ? B.LAVA : B.WATER;
      for (let y = ground + 1; y < SL; y++) blocks[col | (y << 10)] = liquid;
      if (frozen) blocks[col | ((SL - 1) << 10)] = B.ICE;
    }
  }
}
