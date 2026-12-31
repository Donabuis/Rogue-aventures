import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { Noise } from '../../../core/noise';
import { hash2, hash32 } from '../../../core/rng';
import { B, BLOCK_DEFS } from '../../../content/blocks';
import { Bi } from '../biomes';
import { Canvas } from './flora/canvas';
import {
  ACCENT_FLOOR, C_ALPINE, C_ASH, C_AUTUMN_SHADE, C_BASALT, C_BEACH, C_BLOSSOM, C_BOG, C_DESERT, C_FOREST, C_FOREST_SHADE, C_FROST,
  C_GRAVEL_SHORE, C_JUNGLE, C_MEADOW, C_MEADOW_SHADE, C_OASIS, C_PINEWOOD, C_PINEWOOD_SHADE, C_SAVANNA, C_SCREE, C_SHARD, C_SNOW, C_SPORE,
  FILL_FLOOR, pickFrom, type Cover,
} from './flora/cover';
import {
  FEATURE_REACH, F_BONES, F_BOULDER, F_BUSH, F_CRYSTAL_ROCK, F_EMBERS, F_GLOW_PATCH, F_HOODOO, F_ICE, F_LOG, F_PILLARS, F_STUMP, F_THICKET,
  FeatureArt, type FeaturePlan,
} from './flora/features';
import {
  ANCIENT, MATURE, REACH, T_CACTUS, T_CHARRED, T_CYPRESS, T_BIRCH, T_JUNGLE, T_OAK, T_PALM, T_PINE, T_SAVANNA, T_SHROOM, T_SNAG, T_SPIRE,
  T_WILLOW, TreeArt, YOUNG, type TreePlan,
} from './flora/trees';
import { COL_FROZEN, COL_LAVA, COL_WET, GRID_MARGIN, GRID_SIZE, type ChunkGrid } from './grid';
import type { Terrain } from './terrain';

const SL = SEA_LEVEL;
/** Trees are placed one candidate per cell of this size, at a hashed position inside the cell. */
const CELL = 5;
/** Every third cell in both directions is an elder cell: the only place an ancient tree may stand, so the giants keep apart. */
const ELDER_PITCH = 3;
/** Cells this far outside a chunk can still hold a tree that reaches into it; only elder cells are scanned past the first. */
const MARGIN = REACH[MATURE];
const ELDER_MARGIN = REACH[ANCIENT];
const MAX_DENSITY = 0.9;
/** Ground features (boulders, logs, bushes) are placed one candidate per cell of this size. */
const FEATURE_CELL = 8;
const MAX_FEATURE_DENSITY = 0.6;
/** Trees and features thin out to nothing around each zone centre, leaving a clearing for the town site. */
const CLEARING_INNER = 26;
const CLEARING_OUTER = 46;
/** How far above the ground a crown still counts as shading it. */
const CANOPY_REACH = 11;
/** Clear height kept above roads and building plots; higher boughs may arch over them. */
const HEADROOM = 5;
/** Water within this distance of the sea is treated as sea: shells on its beaches, no lily pads. */
const SEASIDE = 30;

/** Foliage and mushroom caps: what casts the shade that forest-floor plants grow in. */
const CANOPY = new Uint8Array(256);
for (const d of BLOCK_DEFS) if (d.tags.includes('leaves')) CANOPY[d.id] = 1;
CANOPY[B.SHROOM_CAP_RED] = 1;
CANOPY[B.SHROOM_CAP_BLUE] = 1;

/** Soils that reeds and cattails take root in at the water's edge. */
const REEDY = new Uint8Array(256);
for (const id of [B.GRASS, B.DRY_GRASS, B.LUSH_GRASS, B.SPORETURF, B.BOG_GRASS, B.MUD, B.SAND, B.GRAVEL, B.CLAY, B.FROST_GRASS]) REEDY[id] = 1;

const ss = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/**
 * Everything that grows or lies on the land: trees, giant mushrooms, crystal spires and cacti;
 * boulders, fallen logs and bushes; ground cover; and the plants of the water's edge and sea floor.
 * Trees and ground features are each a pure function of the hash of their cell and of the terrain
 * at their base, so the part of one that falls into a neighbouring chunk is generated identically there.
 */
export class Flora {
  private readonly nPatch: Noise;
  private readonly nGrove: Noise;
  private readonly nGlade: Noise;
  private readonly nKind: Noise;
  private readonly treeSeed: number;
  private readonly plantSeed: number;
  private readonly featureSeed: number;
  private readonly canvas = new Canvas();
  private readonly treeArt = new TreeArt(this.canvas);
  private readonly featureArt = new FeatureArt(this.canvas, (x, z) => this.groundAt(x, z));
  private grid!: ChunkGrid;

  /** Column facts loaded by `look`. */
  private cGround = 0;
  private cSurf = 0;
  private cWet = false;
  private cTownDist = 0;
  private cTemp = 0;
  private cBuilt = false;

  /** The tree planned by `plan` and the feature planned by `planFeature`. */
  private readonly tree: TreePlan = { species: 0, size: 0, x: 0, base: 0, z: 0, log: 0, leaf: 0, leaf2: 0, blend: 0, frosty: false, seed: 0 };
  private readonly feature: FeaturePlan = { kind: 0, size: 0, x: 0, base: 0, z: 0, main: 0, alt: 0, growth: 0, seed: 0 };

  constructor(
    seed: number,
    private readonly terrain: Terrain,
  ) {
    this.nPatch = new Noise(hash32(seed ^ 0xf10ea001));
    this.nGrove = new Noise(hash32(seed ^ 0xf10ea002));
    this.treeSeed = hash32(seed ^ 0xf10ea003);
    this.plantSeed = hash32(seed ^ 0xf10ea004);
    this.nGlade = new Noise(hash32(seed ^ 0xf10ea005));
    this.nKind = new Noise(hash32(seed ^ 0xf10ea006));
    this.featureSeed = hash32(seed ^ 0xf10ea007);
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

  /** Whether a column lies on or near the sea rather than on inland water. */
  private seaside(x: number, z: number): boolean {
    const t = this.terrain;
    t.sample(x, z);
    return t.site.biome === Bi.OCEAN || t.zones.coast[0] < SEASIDE;
  }

  // ------------------------------------------------------------------ trees

  /** Decide whether the tree cell holds a tree and which one. Fills `this.tree`. */
  private plan(cellX: number, cellZ: number, elder: boolean): boolean {
    const hc = hash2(this.treeSeed, cellX, cellZ);
    const roll = ((hc >>> 8) & 0xffff) / 65536;
    if (roll >= MAX_DENSITY) return false;
    const tx = cellX * CELL + (hc % CELL);
    const tz = cellZ * CELL + ((hc >>> 3) % CELL);
    this.look(tx, tz);
    const ground = this.cGround;
    const surf = this.cSurf;
    if (this.cWet || ground < SL - 1 || this.cTownDist < CLEARING_INNER || this.cBuilt) return false;
    const clearing = ss(CLEARING_INNER, CLEARING_OUTER, this.cTownDist);
    const warm = this.cTemp > 0.6;
    const patch = this.nPatch.noise2(tx / 75, tz / 75);
    const h2 = hash32(hc ^ 0x68bc21eb);
    const pick = (h2 & 0xffff) / 65536;
    const age = (h2 >>> 16) / 65536;
    const h3 = hash32(hc ^ 0x1b873593);
    const tint = (h3 & 0xffff) / 65536;
    const shore = ground <= SL + 1;

    let density = 0;
    let species = T_OAK;
    let leaf: number = B.OAK_LEAVES;
    let leaf2 = 0;
    let blend = 0;
    let maxSlope = 2;
    /** Share of young trees, and of elder cells whose tree is ancient. */
    let young = 0.22;
    let old = 0.5;
    switch (surf) {
      case Bi.MEADOW: {
        // Copses with open grass between them, where the odd lone tree grows broad and old.
        const copse = ss(0.36, 0.5, patch);
        density = 0.012 + 0.29 * copse;
        if (copse < 0.5) {
          species = pick < 0.85 ? T_OAK : T_BIRCH;
          young = 0.08;
          old = 0.7;
        } else {
          species = pick < 0.66 ? T_OAK : T_BIRCH;
          young = 0.3;
          if (this.nGrove.noise2(tx / 170, tz / 170) > 0.5) {
            species = T_OAK;
            leaf = B.BLOSSOM_LEAVES;
          }
        }
        break;
      }
      case Bi.FOREST: {
        // Dense cores, glades ringed by saplings, birch groves, and stands in blossom or autumn colour.
        const glade = this.nGlade.noise2(tx / 46, tz / 46);
        density = (0.64 + 0.3 * patch) * (1 - 0.95 * ss(0.34, 0.56, glade));
        const birches = this.nKind.noise2(tx / 64, tz / 64) > 0.28;
        species = birches ? (pick < 0.86 ? T_BIRCH : T_OAK) : pick < 0.84 ? T_OAK : pick < 0.97 ? T_BIRCH : T_SNAG;
        young = 0.18 + 0.5 * ss(0.08, 0.36, glade);
        old = patch > -0.1 ? 0.62 : 0.25;
        const grove = this.nGrove.noise2(tx / 170, tz / 170);
        if (grove > 0.6) {
          if (species !== T_SNAG) species = T_OAK;
          leaf = B.BLOSSOM_LEAVES;
        } else if (grove < -0.46) {
          const turn = ss(0.46, 0.7, -grove);
          leaf2 = B.AUTUMN_LEAVES;
          blend = 0.25 + 0.6 * turn;
          if (tint < turn * 0.75) leaf = B.AUTUMN_LEAVES;
        } else {
          // Lighter boughs here and there keep a green canopy from being one flat tone.
          leaf2 = B.BIRCH_LEAVES;
          blend = 0.14;
        }
        break;
      }
      case Bi.PINEWOOD: {
        const glade = this.nGlade.noise2(tx / 52, tz / 52);
        density = (0.6 + 0.32 * patch) * (1 - 0.7 * ss(112, 124, ground)) * (1 - 0.94 * ss(0.36, 0.58, glade));
        species = pick < 0.06 ? T_SNAG : pick < 0.1 && ground < 98 ? T_BIRCH : T_PINE;
        young = 0.16 + 0.5 * ss(0.1, 0.36, glade);
        break;
      }
      case Bi.TUNDRA:
        density = 0.035 + 0.3 * ss(0.12, 0.3, patch);
        species = pick < 0.16 ? T_SNAG : T_PINE;
        young = 0.35;
        old = 0.3;
        break;
      case Bi.ALPINE:
        density = 0.3 * (1 - ss(100, 122, ground)) * (0.6 + 0.4 * patch);
        species = T_PINE;
        young = 0.35;
        old = 0.3;
        break;
      case Bi.DESERT:
        if (ground <= SL + 2) {
          density = 0.5;
          species = T_PALM;
          young = 0.25;
        } else {
          density = 0.06;
          species = pick < 0.1 ? T_SNAG : T_CACTUS;
          maxSlope = 3;
          young = 0.3;
          old = 0.6;
        }
        break;
      case Bi.SAVANNA:
        density = 0.06 + 0.1 * ss(0.42, 0.56, patch);
        species = pick < 0.05 ? T_SNAG : T_SAVANNA;
        break;
      case Bi.JUNGLE: {
        // Half the trees are understory; clearings and ravine floors let light in.
        const glade = this.nGlade.noise2(tx / 40, tz / 40);
        density = 0.8 * (1 - 0.85 * ss(0.42, 0.62, glade));
        species = pick < 0.06 ? T_PALM : pick < 0.09 ? T_SNAG : T_JUNGLE;
        leaf = tint < 0.14 ? B.OAK_LEAVES : B.JUNGLE_LEAVES;
        leaf2 = tint < 0.14 ? B.JUNGLE_LEAVES : B.OAK_LEAVES;
        blend = 0.3;
        young = 0.52;
        old = 0.6;
        break;
      }
      case Bi.BOG:
        density = 0.24 + 0.12 * patch;
        species = pick < 0.34 ? T_SNAG : pick < 0.56 ? T_CYPRESS : T_WILLOW;
        young = 0.2;
        old = 0.45;
        break;
      case Bi.ASHLANDS:
        density = 0.07 + 0.13 * ss(0.15, 0.4, patch);
        species = T_CHARRED;
        maxSlope = 3;
        young = 0.25;
        break;
      case Bi.SPOREWOOD: {
        const glade = this.nGlade.noise2(tx / 46, tz / 46);
        density = (0.4 + 0.2 * patch) * (1 - 0.85 * ss(0.4, 0.62, glade));
        species = T_SHROOM;
        young = 0.24;
        break;
      }
      case Bi.SHARDLANDS:
        density = 0.1 + 0.15 * ss(0.22, 0.36, patch);
        species = T_SPIRE;
        maxSlope = 4;
        young = 0.3;
        old = 0.45;
        break;
      default:
        density = 0.3;
        species = ground <= SL + 2 ? T_PALM : T_OAK;
        break;
    }
    if (shore && warm && (surf === Bi.MEADOW || surf === Bi.FOREST || surf === Bi.SAVANNA || surf === Bi.JUNGLE)) {
      density = 0.25;
      species = T_PALM;
      leaf2 = 0;
      blend = 0;
    } else if (ground < SL && surf !== Bi.BOG) {
      return false;
    }
    if (roll >= density * clearing) return false;

    const sx = Math.abs(this.groundAt(tx + 2, tz) - ground);
    const sz = Math.abs(this.groundAt(tx, tz + 2) - ground);
    if (sx > maxSlope || sz > maxSlope) return false;
    if (this.terrain.openness(tx, tz) > 0.3) return false;

    let size = age < young ? YOUNG : MATURE;
    if (elder && tint < old && species !== T_SNAG) {
      // The giants stand on a 2x2 foot: all of it must be dry, level ground.
      this.look(tx + 1, tz + 1);
      if (!this.cWet && !this.cBuilt && Math.abs(this.cGround - ground) <= 2 && Math.abs(this.groundAt(tx + 1, tz) - ground) <= 2) size = ANCIENT;
    }

    let log: number = B.OAK_LOG;
    switch (species) {
      case T_BIRCH:
        log = B.BIRCH_LOG;
        if (leaf === B.OAK_LEAVES) leaf = B.BIRCH_LEAVES;
        break;
      case T_PINE:
        log = B.PINE_LOG;
        leaf = surf === Bi.TUNDRA || ground >= (surf === Bi.ALPINE ? 100 : 106) ? B.SNOWY_LEAVES : B.PINE_LEAVES;
        break;
      case T_PALM:
        log = B.PALM_LOG;
        leaf = B.PALM_LEAVES;
        break;
      case T_JUNGLE:
        log = B.JUNGLE_LOG;
        break;
      case T_SAVANNA:
        leaf = B.BIRCH_LEAVES;
        break;
      case T_CYPRESS:
        log = B.PINE_LOG;
        leaf = B.PINE_LEAVES;
        break;
      case T_SNAG:
        log = B.DEAD_LOG;
        break;
      case T_CHARRED:
        log = B.ASHEN_LOG;
        break;
      case T_SPIRE:
        log = pick < 0.6 ? B.CRYSTAL_VIOLET : B.CRYSTAL_BLUE;
        leaf = pick < 0.6 ? B.CRYSTAL_BLUE : B.CRYSTAL_VIOLET;
        break;
      default:
        break;
    }
    const t = this.tree;
    t.species = species;
    t.size = size;
    t.x = tx;
    t.base = ground;
    t.z = tz;
    t.log = log;
    t.leaf = leaf;
    t.leaf2 = leaf2 === 0 ? leaf : leaf2;
    t.blend = blend;
    t.frosty = leaf === B.SNOWY_LEAVES && surf === Bi.TUNDRA;
    t.seed = hash32(hc ^ 0x5bd1e995);
    return true;
  }

  // ------------------------------------------------------------------ ground features

  /** Decide whether the feature cell holds a boulder, log, bush or the like. Fills `this.feature`. */
  private planFeature(cellX: number, cellZ: number): boolean {
    const hc = hash2(this.featureSeed, cellX, cellZ);
    const roll = ((hc >>> 8) & 0xffff) / 65536;
    if (roll >= MAX_FEATURE_DENSITY) return false;
    const fx = cellX * FEATURE_CELL + (hc & 7);
    const fz = cellZ * FEATURE_CELL + ((hc >>> 3) & 7);
    this.look(fx, fz);
    const ground = this.cGround;
    const surf = this.cSurf;
    if (this.cWet || ground < SL - 1 || this.cTownDist < CLEARING_INNER || this.cBuilt) return false;
    const h2 = hash32(hc ^ 0x7feb352d);
    const pick = (h2 & 0xffff) / 65536;
    const bulk = ((h2 >>> 16) & 255) / 256;
    const whim = (h2 >>> 24) / 256;
    const warm = this.cTemp > 0.6;

    let density = 0;
    let kind = F_BOULDER;
    let size = bulk < 0.5 ? 0 : bulk < 0.88 ? 1 : 2;
    let main: number = B.STONE;
    let alt: number = B.MOSSY_STONE;
    let growth = 0;
    let maxSlope = 2;
    if (ground <= SL + 1 && surf !== Bi.TUNDRA && surf !== Bi.ASHLANDS && surf !== Bi.SHARDLANDS && surf !== Bi.BOG && surf !== Bi.DESERT) {
      // Shores: driftwood and the odd wave-worn rock.
      density = 0.17;
      if (pick < 0.6) {
        kind = F_LOG;
        main = warm ? B.PALM_LOG : B.DEAD_LOG;
        size = bulk < 0.6 ? 1 : 2;
      } else {
        size = bulk < 0.7 ? 0 : 1;
        alt = B.STONE;
      }
    } else {
      switch (surf) {
        case Bi.MEADOW:
          density = 0.15;
          if (pick < 0.42) {
            kind = F_BUSH;
            main = whim < 0.18 ? B.BLOSSOM_LEAVES : B.OAK_LEAVES;
            growth = whim > 0.72 ? B.BERRY_BUSH : 0;
          } else if (pick < 0.76) {
            size = bulk < 0.62 ? 0 : bulk < 0.94 ? 1 : 2;
            growth = whim < 0.4 ? B.CLOVER : 0;
          } else if (pick < 0.88) {
            kind = F_STUMP;
            main = B.OAK_LOG;
            growth = B.MUSHROOM_RED;
          } else {
            kind = F_LOG;
            main = B.DEAD_LOG;
            growth = B.CLOVER;
            size = 1;
          }
          break;
        case Bi.FOREST:
          density = 0.36;
          if (pick < 0.3) {
            kind = F_BUSH;
            main = B.OAK_LEAVES;
            growth = whim < 0.3 ? B.BERRY_BUSH : whim < 0.42 ? B.THORNBUSH : 0;
          } else if (pick < 0.53) {
            kind = F_LOG;
            main = B.DEAD_LOG;
            growth = whim < 0.3 ? B.MUSHROOM_RED : whim < 0.62 ? B.FERN : whim < 0.8 ? B.CLOVER : 0;
          } else if (pick < 0.65) {
            kind = F_STUMP;
            main = whim < 0.7 ? B.OAK_LOG : B.BIRCH_LOG;
            growth = B.MUSHROOM_RED;
          } else {
            main = B.MOSSY_STONE;
            alt = B.STONE;
            growth = B.FERN;
          }
          break;
        case Bi.PINEWOOD:
          density = 0.34;
          maxSlope = 3;
          if (pick < 0.45) {
            main = ground > 100 ? B.STONE : B.SLATE;
            alt = ground > 100 ? B.SLATE : B.MOSSY_STONE;
            size = bulk < 0.4 ? 0 : bulk < 0.8 ? 1 : 2;
          } else if (pick < 0.65) {
            kind = F_LOG;
            main = B.DEAD_LOG;
            growth = whim < 0.4 ? B.MUSHROOM_RED : whim < 0.7 ? B.FERN : 0;
          } else if (pick < 0.77) {
            kind = F_STUMP;
            main = B.PINE_LOG;
            growth = B.MUSHROOM_RED;
          } else {
            kind = F_BUSH;
            main = ground >= 106 ? B.SNOWY_LEAVES : B.PINE_LEAVES;
            growth = whim < 0.25 ? B.BERRY_BUSH : 0;
          }
          break;
        case Bi.TUNDRA:
          density = ground <= SL + 1 ? 0.34 : 0.2;
          if (pick < (ground <= SL + 1 ? 0.75 : 0.3)) {
            kind = F_ICE;
          } else if (pick < 0.72) {
            alt = B.SLATE;
            growth = B.SNOW_TUFT;
          } else if (pick < 0.87) {
            kind = F_BUSH;
            main = B.SNOWY_LEAVES;
          } else {
            kind = F_LOG;
            main = B.DEAD_LOG;
          }
          break;
        case Bi.ALPINE:
          density = 0.34;
          maxSlope = 4;
          if (pick < 0.2 && ground < 108) {
            kind = F_BUSH;
            main = ground >= 100 ? B.SNOWY_LEAVES : B.PINE_LEAVES;
          } else if (pick < 0.36 && ground > 128) {
            kind = F_ICE;
          } else {
            alt = whim < 0.5 ? B.SLATE : B.LIMESTONE;
            size = bulk < 0.3 ? 0 : bulk < 0.7 ? 1 : 2;
          }
          break;
        case Bi.DESERT:
          density = 0.18;
          maxSlope = 3;
          if (ground <= SL + 2) {
            kind = F_BUSH;
            main = B.PALM_LEAVES;
          } else if (pick < 0.28) {
            kind = F_HOODOO;
            main = B.SANDSTONE;
            alt = B.RED_SAND;
          } else if (pick < 0.52) {
            main = B.SANDSTONE;
            alt = B.SANDSTONE;
          } else if (pick < 0.86) {
            kind = F_THICKET;
            main = B.DEAD_LOG;
            growth = whim < 0.6 ? B.DEAD_BUSH : B.THORNBUSH;
          } else {
            kind = F_BONES;
          }
          break;
        case Bi.SAVANNA:
          density = 0.18;
          if (pick < 0.3) {
            main = B.SANDSTONE;
            alt = B.STONE;
            growth = B.DRY_TUFT;
          } else if (pick < 0.55) {
            kind = F_THICKET;
            main = B.DEAD_LOG;
            growth = B.THORNBUSH;
          } else if (pick < 0.82) {
            kind = F_BUSH;
            main = B.BIRCH_LEAVES;
          } else if (pick < 0.93) {
            kind = F_LOG;
            main = B.DEAD_LOG;
          } else {
            kind = F_BONES;
          }
          break;
        case Bi.JUNGLE:
          density = 0.46;
          if (pick < 0.46) {
            kind = F_BUSH;
            main = B.JUNGLE_LEAVES;
            growth = whim < 0.5 ? B.BROADLEAF : whim < 0.62 ? B.BERRY_BUSH : 0;
            size = bulk < 0.35 ? 0 : bulk < 0.85 ? 1 : 2;
          } else if (pick < 0.68) {
            main = B.MOSSY_STONE;
            alt = B.MOSSY_STONE;
            growth = B.FERN;
          } else if (pick < 0.9) {
            kind = F_LOG;
            main = B.DEAD_LOG;
            growth = whim < 0.5 ? B.FERN : B.MUSHROOM_RED;
          } else {
            kind = F_STUMP;
            main = B.JUNGLE_LOG;
            growth = B.FERN;
          }
          break;
        case Bi.BOG:
          density = 0.3;
          if (pick < 0.3) {
            kind = F_LOG;
            main = B.DEAD_LOG;
            growth = B.MUSHROOM_RED;
          } else if (pick < 0.5) {
            kind = F_STUMP;
            main = B.DEAD_LOG;
            growth = B.MUSHROOM_RED;
          } else if (pick < 0.7) {
            main = B.MOSSY_STONE;
            alt = B.MOSSY_STONE;
            growth = B.FERN;
          } else if (pick < 0.85) {
            kind = F_BUSH;
            main = B.OAK_LEAVES;
            growth = B.THORNBUSH;
          } else {
            kind = F_THICKET;
            main = B.DEAD_LOG;
            growth = B.DEAD_BUSH;
          }
          break;
        case Bi.ASHLANDS:
          density = 0.34;
          maxSlope = 3;
          if (pick < 0.44) {
            kind = F_PILLARS;
            main = B.BASALT;
            alt = B.OBSIDIAN;
          } else if (pick < 0.6) {
            kind = F_EMBERS;
          } else if (pick < 0.8) {
            kind = F_LOG;
            main = B.ASHEN_LOG;
          } else if (pick < 0.85) {
            kind = F_BONES;
          } else {
            main = B.BASALT;
            alt = B.OBSIDIAN;
          }
          break;
        case Bi.SPOREWOOD:
          density = 0.3;
          if (pick < 0.3) {
            kind = F_LOG;
            main = B.SHROOM_STEM;
            growth = B.GLOWSHROOM;
          } else if (pick < 0.6) {
            main = B.MOSSY_STONE;
            alt = B.STONE;
            growth = B.GLOW_MOSS;
          } else {
            kind = F_GLOW_PATCH;
            main = B.GLOW_MOSS;
            alt = B.GLOWSHROOM;
          }
          break;
        case Bi.SHARDLANDS:
          density = 0.26;
          maxSlope = 4;
          if (pick < 0.55) {
            kind = F_CRYSTAL_ROCK;
            main = B.SHARDSTONE;
            alt = whim < 0.5 ? B.CRYSTAL_VIOLET : B.CRYSTAL_BLUE;
          } else {
            kind = F_PILLARS;
            main = B.SHARDSTONE;
            alt = whim < 0.5 ? B.CRYSTAL_VIOLET : B.SHARDSTONE;
          }
          break;
        default:
          density = 0.1;
          alt = B.STONE;
          break;
      }
    }
    if (roll >= density * ss(CLEARING_INNER, CLEARING_OUTER, this.cTownDist)) return false;
    if (Math.abs(this.groundAt(fx + 1, fz) - ground) > maxSlope || Math.abs(this.groundAt(fx, fz + 1) - ground) > maxSlope) return false;
    if (this.terrain.openness(fx, fz) > 0.3) return false;
    const f = this.feature;
    f.kind = kind;
    f.size = size;
    f.x = fx;
    f.base = ground;
    f.z = fz;
    f.main = main;
    f.alt = alt;
    f.growth = growth;
    f.seed = hash32(hc ^ 0x2c1b3c6d);
    return true;
  }

  /**
   * Stamp every tree and ground feature that can reach into the chunk. Cells are visited in a
   * fixed order so overlaps resolve the same everywhere.
   */
  trees(blocks: Uint8Array, grid: ChunkGrid): void {
    this.grid = grid;
    const canvas = this.canvas;
    canvas.begin(blocks, grid.x0, grid.z0);
    for (let col = 0; col < CHUNK_SIZE * CHUNK_SIZE; col++) {
      const gi = (col & 31) + GRID_MARGIN + ((col >> 5) + GRID_MARGIN) * GRID_SIZE;
      canvas.lowest[col] = grid.built[gi] ? grid.ground[gi] + HEADROOM : 0;
    }
    const x0 = grid.x0;
    const z0 = grid.z0;
    const cx0 = Math.floor((x0 - ELDER_MARGIN) / CELL);
    const cx1 = Math.floor((x0 + CHUNK_SIZE - 1 + ELDER_MARGIN) / CELL);
    const cz0 = Math.floor((z0 - ELDER_MARGIN) / CELL);
    const cz1 = Math.floor((z0 + CHUNK_SIZE - 1 + ELDER_MARGIN) / CELL);
    const nearX0 = Math.floor((x0 - MARGIN) / CELL);
    const nearX1 = Math.floor((x0 + CHUNK_SIZE - 1 + MARGIN) / CELL);
    const nearZ0 = Math.floor((z0 - MARGIN) / CELL);
    const nearZ1 = Math.floor((z0 + CHUNK_SIZE - 1 + MARGIN) / CELL);
    const tree = this.tree;
    for (let cz = cz0; cz <= cz1; cz++) {
      const elderRow = (((cz % ELDER_PITCH) + ELDER_PITCH) % ELDER_PITCH) === 1;
      for (let cx = cx0; cx <= cx1; cx++) {
        const elder = elderRow && (((cx % ELDER_PITCH) + ELDER_PITCH) % ELDER_PITCH) === 1;
        if (!elder && (cx < nearX0 || cx > nearX1 || cz < nearZ0 || cz > nearZ1)) continue;
        if (this.plan(cx, cz, elder) && canvas.touches(tree.x, tree.z, REACH[tree.size])) this.treeArt.draw(tree);
      }
    }
    const fx0 = Math.floor((x0 - FEATURE_REACH) / FEATURE_CELL);
    const fx1 = Math.floor((x0 + CHUNK_SIZE - 1 + FEATURE_REACH) / FEATURE_CELL);
    const fz0 = Math.floor((z0 - FEATURE_REACH) / FEATURE_CELL);
    const fz1 = Math.floor((z0 + CHUNK_SIZE - 1 + FEATURE_REACH) / FEATURE_CELL);
    const feature = this.feature;
    for (let cz = fz0; cz <= fz1; cz++) {
      for (let cx = fx0; cx <= fx1; cx++) {
        if (this.planFeature(cx, cz) && canvas.touches(feature.x, feature.z, FEATURE_REACH)) this.featureArt.draw(feature);
      }
    }
  }

  // ------------------------------------------------------------------ ground cover

  /**
   * The ground-cover block for a dry column, or 0 for none: a pure function of position, surface
   * biome, the block the plant would stand on, the foliage block shading it (0 in the open) and
   * the slope of the ground.
   */
  coverAt(x: number, z: number, surf: number, soil: number, ground: number, canopy = 0, slope = 0): number {
    const shade = canopy !== 0;
    let c: Cover;
    let grassy = false;
    switch (soil) {
      case B.GRASS:
        grassy = true;
        if (surf === Bi.FOREST) {
          if (shade) c = canopy === B.AUTUMN_LEAVES ? C_AUTUMN_SHADE : C_FOREST_SHADE;
          else c = this.nGrove.noise2(x / 170, z / 170) > 0.6 ? C_BLOSSOM : C_FOREST;
        } else if (surf === Bi.PINEWOOD) c = shade ? C_PINEWOOD_SHADE : C_PINEWOOD;
        else if (surf === Bi.ALPINE) c = C_ALPINE;
        else if (surf === Bi.DESERT) c = C_OASIS;
        else c = shade ? C_MEADOW_SHADE : C_MEADOW;
        break;
      case B.DRY_GRASS:
        grassy = true;
        c = C_SAVANNA;
        break;
      case B.LUSH_GRASS:
        grassy = true;
        c = C_JUNGLE;
        break;
      case B.FROST_GRASS:
        grassy = true;
        c = C_FROST;
        break;
      case B.SPORETURF:
        grassy = true;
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
      case B.GRAVEL:
        c = surf === Bi.SHARDLANDS ? C_SHARD : ground <= SL + 1 ? C_GRAVEL_SHORE : C_SCREE;
        break;
      case B.STONE:
      case B.SLATE:
      case B.LIMESTONE:
      case B.MOSSY_STONE:
      case B.SANDSTONE:
        c = C_SCREE;
        break;
      case B.BASALT:
      case B.OBSIDIAN:
        c = C_BASALT;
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
    if (ground <= SL && REEDY[soil] && (surf !== Bi.DESERT || soil === B.GRASS) && r < 0.14 + 0.6 * fill) {
      // Reed beds line inland water; sea beaches stay open sand.
      if (soil !== B.SAND || !this.seaside(x, z)) return pick < 0.42 ? B.CATTAIL : B.REEDS;
    }
    let t = c.rareDensity;
    if (r < t) return pickFrom(c.rare, pick);
    if (c.accentDensity > 0) {
      const drift = this.nGrove.noise2(x / 21 - 71.3, z / 21 + 15.9);
      const accent = c.accentDensity * (ACCENT_FLOOR + (1 - ACCENT_FLOOR) * ss(0.3, 0.6, drift));
      if (r < t + accent) {
        // Most flowers of a drift are of the kind a slowly varying field picks, so drifts read as colour patches.
        const local = this.nGrove.noise2(x / 67 + 5.5, z / 67 - 33.1) * 1.9 + 0.5;
        const kind = ((hash32(h ^ 0x2545f491) >>> 8) & 255) < 238 ? local - Math.floor(local) : pick;
        return pickFrom(c.accent, kind);
      }
      t += accent;
    }
    if (c.carpetDensity > 0) {
      const carpet = c.carpetDensity * ss(0.34, 0.6, this.nGlade.noise2(x / 12 + 3.3, z / 12 - 8.1));
      if (r < t + carpet) return pickFrom(c.carpet, pick);
      t += carpet;
    }
    if (r < t + fill) return pickFrom(c.fill, pick);
    t += fill;
    if (r < t + c.litterDensity) return pickFrom(c.litter, pick);
    // Loose stones gather where grassy ground steepens.
    if (grassy && slope >= 2 && r < t + c.litterDensity + 0.07) return pick < 0.65 ? B.PEBBLES : B.SMALL_ROCK;
    return 0;
  }

  /** Seaweed, coral heads and coral fans on the floor of a water column `depth` blocks deep. */
  private seabed(blocks: Uint8Array, at: number, x: number, z: number, depth: number, warm: boolean): void {
    const h = hash2(this.plantSeed ^ 0x5ea, x, z);
    const r = (h & 0xffff) / 65536;
    const span = (h >>> 16) & 255;
    const reef = warm && depth <= 16 && this.nPatch.noise2(x / 19 - 7.7, z / 19 + 3.1) > 0.3;
    if (reef) {
      if (r < 0.4) {
        const tall = 1 + (span % Math.min(3, depth - 1));
        for (let k = 0; k < tall; k++) blocks[at + k * 1024] = B.CORAL;
        if (tall < depth - 1 && (span & 3) !== 0) blocks[at + tall * 1024] = B.CORAL_FAN;
      } else if (r < 0.58) {
        blocks[at] = B.CORAL_FAN;
      } else if (r > 0.93) {
        blocks[at] = B.SEAWEED;
      }
      return;
    }
    // Kelp grows in beds, thin elsewhere; shallow warm sand carries the odd lone fan.
    const bed = ss(0.25, 0.5, this.nPatch.noise2(x / 23 + 61.7, z / 23 - 18.3));
    if (r > 0.94 - 0.3 * bed) {
      const tall = 1 + (span % Math.min(bed > 0.5 ? 6 : 4, depth - 1));
      for (let k = 0; k < tall; k++) blocks[at + k * 1024] = B.SEAWEED;
    } else if (warm && depth <= 8 && r < 0.012) {
      blocks[at] = B.CORAL_FAN;
    }
  }

  /** Ground cover on land, lily pads on calm inland water, and seaweed and coral under water, for the columns of the chunk. */
  plants(blocks: Uint8Array, grid: ChunkGrid): void {
    const x0 = grid.x0;
    const z0 = grid.z0;
    const groundOf = grid.ground;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const gi = lx + GRID_MARGIN + (lz + GRID_MARGIN) * GRID_SIZE;
        const ground = groundOf[gi];
        const col = lx | (lz << 5);
        const at = col | ((ground + 1) << 10);
        const flags = grid.flags[gi];
        const surf = grid.surf[gi];
        const x = x0 + lx;
        const z = z0 + lz;
        if (flags & COL_WET) {
          if (flags & (COL_LAVA | COL_FROZEN) || blocks[at] !== B.WATER) continue;
          const depth = SL - 1 - ground;
          if (depth >= 2) this.seabed(blocks, at, x, z, depth, grid.temperature[gi] > 0.55);
          const above = col | (SL << 10);
          if (depth <= 4 && surf !== Bi.OCEAN && surf !== Bi.ALPINE && surf !== Bi.SHARDLANDS && blocks[above] === B.AIR && blocks[above - 1024] === B.WATER) {
            const pads = (surf === Bi.BOG ? 0.5 : 0.42) * ss(0.12, 0.5, this.nGlade.noise2(x / 9 - 14.2, z / 9 + 6.6));
            if (pads > 0 && (hash2(this.plantSeed ^ 0x11b, x, z) & 0xffff) / 65536 < pads && !this.seaside(x, z)) blocks[above] = B.LILY_PAD;
          }
          continue;
        }
        if (blocks[at] !== B.AIR || grid.townDist[gi] < 2.5) continue;
        let canopy = 0;
        const top = Math.min(WORLD_HEIGHT - 1, ground + CANOPY_REACH);
        for (let y = ground + 2; y <= top; y++) {
          const id = blocks[col | (y << 10)];
          if (CANOPY[id]) {
            canopy = id;
            break;
          }
        }
        const slope = Math.max(
          Math.abs(groundOf[gi - 1] - ground), Math.abs(groundOf[gi + 1] - ground), Math.abs(groundOf[gi - GRID_SIZE] - ground),
          Math.abs(groundOf[gi + GRID_SIZE] - ground),
        );
        let id = this.coverAt(x, z, surf, blocks[at - 1024], ground, canopy, slope);
        if (id === 0) continue;
        if (id === B.SHELL && !this.seaside(x, z)) id = B.PEBBLES;
        blocks[at] = id;
        if (id === B.REEDS && (hash2(this.plantSeed ^ 0x9e, x, z) & 1) === 1 && blocks[at + 1024] === B.AIR) blocks[at + 1024] = B.REEDS;
      }
    }
  }
}
