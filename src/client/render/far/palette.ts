import { SEA_LEVEL } from '../../../core/constants';
import { B, blockDef } from '../../../content/blocks';
import { BIOMES, Bi } from '../../../sim/world/biomes';

/**
 * Colour and silhouette of one distant cell, chosen from its biome, height and steepness. It
 * mirrors the surface rules of world generation (Terrain.dress and the tree table of Flora) closely
 * enough that a land keeps its look when the detailed chunks take over, using the block colours of
 * the content table so both stay in step. Pure functions of their arguments; no three.js.
 */

const SL = SEA_LEVEL;

/** Colours are 0xRRGGBB in sRGB, like the block table. */
export const mixRgb = (a: number, b: number, t: number): number => {
  const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const r = ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * u;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * u;
  const bl = (a & 255) + ((b & 255) - (a & 255)) * u;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};

export const scaleRgb = (c: number, k: number): number => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
};

const top = (id: number): number => {
  const d = blockDef(id);
  return d.colorTop ?? d.color;
};
const side = (id: number): number => blockDef(id).color;

const C = {
  grass: top(B.GRASS), dryGrass: top(B.DRY_GRASS), lushGrass: top(B.LUSH_GRASS), frostGrass: top(B.FROST_GRASS),
  bogGrass: top(B.BOG_GRASS), sporeturf: top(B.SPORETURF), shardstone: top(B.SHARDSTONE), shardRock: side(B.SHARDSTONE),
  sand: top(B.SAND), redSand: top(B.RED_SAND), sandstone: top(B.SANDSTONE), gravel: top(B.GRAVEL), mud: top(B.MUD),
  snow: top(B.SNOW), ice: top(B.ICE), stone: top(B.STONE), slate: top(B.SLATE), mossyStone: top(B.MOSSY_STONE),
  ash: top(B.ASH), basalt: top(B.BASALT), obsidian: top(B.OBSIDIAN), emberRock: top(B.EMBER_ROCK), dirt: side(B.GRASS),
  oak: top(B.OAK_LEAVES), birch: top(B.BIRCH_LEAVES), autumn: top(B.AUTUMN_LEAVES), blossom: top(B.BLOSSOM_LEAVES),
  pine: top(B.PINE_LEAVES), snowyPine: top(B.SNOWY_LEAVES), snowyPineSide: side(B.SNOWY_LEAVES), palm: top(B.PALM_LEAVES),
  jungle: top(B.JUNGLE_LEAVES), capRed: top(B.SHROOM_CAP_RED), capBlue: top(B.SHROOM_CAP_BLUE), stem: top(B.SHROOM_STEM),
  crystalViolet: top(B.CRYSTAL_VIOLET), crystalBlue: top(B.CRYSTAL_BLUE), deadWood: top(B.DEAD_LOG),
} as const;

export const LAVA_COLOR = top(B.LAVA);
const WATER_COLOR = top(B.WATER);
/** The bed shines through the shallows and the deep is darker, as with the translucent near water. */
const WATER_SHALLOW = mixRgb(WATER_COLOR, 0x7fd8cf, 0.45);
const WATER_DEEP = scaleRgb(WATER_COLOR, 0.62);

/** Colour of open water `depth` blocks deep. `r` is a per-cell hash. */
export function waterColor(depth: number, r: number): number {
  const c = depth < 7 ? mixRgb(WATER_SHALLOW, WATER_COLOR, (depth - 1) / 6) : mixRgb(WATER_COLOR, WATER_DEEP, (depth - 7) / 22);
  return scaleRgb(c, 0.98 + (r & 255) / 6400);
}

const BIOME_INDEX = new Map<string, number>(BIOMES.map((b, i) => [b.key, i]));
/** Index of a biome key in BIOMES; unknown keys (content packs) get an index past the list and the map colour. */
export const biomeIndex = (key: string): number => BIOME_INDEX.get(key) ?? BIOMES.length;

const ss = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

export interface CellShade {
  /** Colour of the cell's top face. */
  top: number;
  /** Colour of its low side faces: an earthy slope, or the flank of a canopy. Tall faces use `rockColor`. */
  side: number;
  /** Blocks the top is lifted above the ground by what grows there: canopy, mushroom caps. */
  raise: number;
  /** Height in blocks of a narrow feature standing on the cell (a crystal spire), or 0. */
  spire: number;
  spireColor: number;
}

export const newShade = (): CellShade => ({ top: 0, side: 0, raise: 0, spire: 0, spireColor: 0 });

/** Exposed rock of a biome, for tall side faces. `r` is a per-cell hash; strata show as slate bands. */
export function rockColor(biome: number, y: number, r: number): number {
  const jitter = 0.94 + ((r >>> 4) & 15) / 125;
  switch (biome) {
    case Bi.DESERT:
      return scaleRgb(mixRgb(C.sandstone, C.redSand, ((y >> 2) & 3) === 1 ? 0.45 : 0.1), jitter * 0.92);
    case Bi.ASHLANDS:
      return scaleRgb(C.basalt, jitter);
    case Bi.SHARDLANDS:
      return scaleRgb(C.shardRock, jitter);
    case Bi.JUNGLE:
      return scaleRgb(mixRgb(C.mossyStone, C.stone, 0.35), jitter * 0.95);
    default:
      return scaleRgb(((y >> 2) & 7) === 2 ? mixRgb(C.stone, C.slate, 0.6) : C.stone, jitter * 0.96);
  }
}

/** Gradient (blocks of height per block of distance, towards the steepest neighbour) from which a cell's top is bare rock. */
export function steepGradient(cell: number): number {
  return 1.5 * Math.sqrt(4 / cell);
}

/**
 * Shade a land cell.
 * @param biome    index in BIOMES
 * @param ground   y of the top terrain block
 * @param gradient steepest height difference to a neighbouring cell divided by the cell size
 * @param cell     cell size in blocks
 * @param r        per-cell 32-bit hash
 * @param patch    tree patch noise at the cell, -1..1 (the generator's own, so clearings line up)
 * @param grove    grove noise at the cell, -1..1 (blossom and autumn groves)
 */
export function shadeCell(out: CellShade, biome: number, ground: number, gradient: number, cell: number, r: number, patch: number, grove: number): void {
  const r1 = (r & 0xffff) / 65536;
  const r2 = (r >>> 16) / 65536;
  // Coarse cells average what fine cells pick between.
  const pick = cell <= 8 ? 1.7 : 0.5;
  const blend = (a: number, b: number, share: number): number => mixRgb(a, b, share + (r1 - 0.5) * pick);
  const steep = gradient >= steepGradient(cell);
  const shore = ground <= SL + 1;

  let color: number = C.grass;
  let soil: number = C.dirt;
  /** Share of the ground under tree crowns, crown height range and colours. */
  let cover = 0;
  let low = 5;
  let high = 7;
  let leaf: number = C.oak;
  let leafSide = 0;
  let bare = steep;
  out.spire = 0;
  out.spireColor = 0;

  switch (biome) {
    case Bi.MEADOW:
      if (shore) color = soil = C.sand;
      cover = patch > 0.42 ? 0.34 : 0.02;
      leaf = r2 < 0.75 ? C.oak : C.birch;
      break;
    case Bi.FOREST:
      if (shore) color = soil = C.sand;
      cover = 0.8 + 0.14 * patch;
      high = 10;
      leaf = grove > 0.6 ? C.blossom : grove < -0.62 ? C.autumn : r2 < 0.62 ? C.oak : C.birch;
      break;
    case Bi.PINEWOOD: {
      const snowy = ground >= 106;
      if (shore) color = soil = C.gravel;
      else if (ground >= 113) color = C.snow;
      else if (ground >= 100) color = C.frostGrass;
      cover = (0.62 + 0.25 * patch) * (1 - 0.7 * ss(112, 124, ground));
      low = 8;
      high = 13;
      leaf = snowy ? mixRgb(C.snowyPine, C.snowyPineSide, 0.25) : C.pine;
      leafSide = snowy ? C.snowyPineSide : 0;
      break;
    }
    case Bi.TUNDRA:
      color = ground < SL ? C.ice : C.snow;
      soil = mixRgb(C.snow, C.stone, 0.25);
      cover = ground < SL ? 0 : patch > 0.25 ? 0.2 : 0.03;
      low = 8;
      high = 12;
      leaf = mixRgb(C.snowyPine, C.snowyPineSide, 0.25);
      leafSide = C.snowyPineSide;
      break;
    case Bi.ALPINE: {
      const snowline = 134 + patch * 5;
      if (gradient >= steepGradient(cell) * 0.75 && ground > 104) bare = true;
      if (ground > snowline) {
        color = C.snow;
        soil = mixRgb(C.snow, C.stone, 0.4);
      } else if (ground > 113) {
        color = blend(C.stone, C.gravel, 0.35);
        soil = C.stone;
      } else if (ground > 97) {
        color = C.frostGrass;
      } else if (shore) {
        color = soil = C.gravel;
      }
      cover = 0.34 * (1 - ss(100, 122, ground)) * (0.6 + 0.4 * patch);
      low = 8;
      high = 13;
      leaf = ground >= 100 ? mixRgb(C.snowyPine, C.snowyPineSide, 0.25) : C.pine;
      leafSide = ground >= 100 ? C.snowyPineSide : 0;
      break;
    }
    case Bi.DESERT:
      soil = C.sandstone;
      if (shore) {
        color = C.grass;
        soil = C.dirt;
      } else if (ground >= 83) {
        color = blend(C.sandstone, C.redSand, 0.6);
      } else {
        color = C.sand;
        soil = mixRgb(C.sand, C.sandstone, 0.5);
      }
      if (ground <= SL + 2) {
        cover = 0.45;
        leaf = C.palm;
        high = 8;
      }
      break;
    case Bi.SAVANNA:
      color = C.dryGrass;
      if (shore) color = soil = C.sand;
      cover = patch > 0.5 ? 0.2 : 0.07;
      leaf = mixRgb(C.birch, C.dryGrass, 0.25);
      break;
    case Bi.JUNGLE:
      color = C.lushGrass;
      if (shore) color = soil = blend(C.sand, C.mud, 0.5);
      cover = 0.95;
      low = 7;
      high = r2 < 0.1 ? 24 : 13;
      leaf = C.jungle;
      break;
    case Bi.BOG:
      soil = C.mud;
      color = ground < SL ? C.mud : blend(C.bogGrass, C.mud, 0.22);
      cover = ground < SL ? 0 : 0.15 + 0.09 * patch;
      leaf = r2 < 0.45 ? mixRgb(C.deadWood, C.bogGrass, 0.35) : mixRgb(C.oak, C.bogGrass, 0.5);
      break;
    case Bi.ASHLANDS:
      soil = C.basalt;
      if (shore) color = blend(C.basalt, mixRgb(C.emberRock, C.obsidian, 0.4), 0.45);
      else if (patch > 0.3) color = C.basalt;
      else color = blend(C.ash, C.basalt, 0.12);
      break;
    case Bi.SPOREWOOD:
      color = C.sporeturf;
      soil = side(B.SPORETURF);
      if (shore) color = soil = C.sand;
      cover = 0.42 + 0.18 * patch;
      low = 6;
      high = r2 < 0.12 ? 14 : 11;
      leaf = r2 < 0.6 ? C.capRed : C.capBlue;
      leafSide = mixRgb(leaf, C.stem, 0.3);
      break;
    case Bi.SHARDLANDS:
      color = blend(C.shardstone, C.gravel, 0.1);
      soil = C.shardRock;
      // Spires are far thinner than a cell: they stand on it instead of lifting it.
      if (!steep && ground >= SL && r1 < (patch > 0.3 ? 0.2 : 0.08) * Math.min(2.5, cell / 4)) {
        out.spire = (r >>> 29) === 0 ? 14 + ((r >>> 20) & 7) : 6 + ((r >>> 20) & 7);
        out.spireColor = r2 < 0.6 ? C.crystalViolet : C.crystalBlue;
      }
      break;
    case Bi.OCEAN:
      if (ground <= SL + 2) color = soil = C.sand;
      cover = 0.3;
      leaf = ground <= SL + 2 ? C.palm : C.oak;
      break;
    default:
      color = (BIOMES[biome]?.mapColor ?? C.grass) as number;
      break;
  }

  if (bare) {
    out.top = rockColor(biome, ground, r);
    out.side = out.top;
    out.raise = 0;
    return;
  }

  // Slight variation per cell plus a slow drift, so wide plains are not one flat colour.
  const vary = 0.95 + r2 * 0.1 + patch * 0.03;
  let topColor = scaleRgb(color, vary);
  let sideColor = scaleRgb(mixRgb(color, soil, 0.45), vary * 0.86);
  let raise = 0;
  if (cover > 0 && ground >= SL - 1) {
    const crown = low + (high - low) * (((r >>> 8) & 255) / 255);
    const flank = leafSide !== 0 ? leafSide : scaleRgb(leaf, 0.72);
    if (cell <= 8) {
      // Single crowns: a cell is under one or it is not. An 8 block cell holds a tree more often than a 4 block one.
      const chance = cell <= 4 ? cover : 1 - (1 - cover) * (1 - cover) * (1 - cover * 0.5);
      if (r1 < chance) {
        raise = Math.round(crown);
        topColor = scaleRgb(leaf, 0.9 + r2 * 0.14);
        sideColor = flank;
      }
    } else {
      // A canopy seen from afar: lift and tint by the share of ground it hides, unevenly.
      const share = Math.min(1, cover * 1.15);
      raise = Math.round(share * crown * (0.75 + r1 * 0.5));
      topColor = mixRgb(topColor, scaleRgb(leaf, 0.84 + r2 * 0.16), share);
      sideColor = mixRgb(sideColor, flank, share);
    }
  }
  out.top = topColor;
  out.side = sideColor;
  out.raise = raise;
}
