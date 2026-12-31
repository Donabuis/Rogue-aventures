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
/** The near water's colours by depth: turquoise shallows, blue, and the deep. */
const WATER_SHALLOW = 0x45c6bc;
const WATER_MIDDLE = 0x2e94c7;
const WATER_DEEP = 0x19599a;

const ss = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/** Colour of open water `depth` blocks deep over a sandy bed, which shines through the shallows. `r` is a per-cell hash. */
export function waterColor(depth: number, r: number): number {
  const water = mixRgb(mixRgb(WATER_SHALLOW, WATER_MIDDLE, ss(0.5, 2.6, depth)), WATER_DEEP, ss(2.6, 7, depth));
  return scaleRgb(mixRgb(C.sand, water, 0.55 + 0.45 * ss(0.2, 5, depth)), 0.98 + (r & 255) / 6400);
}

const BIOME_INDEX = new Map<string, number>(BIOMES.map((b, i) => [b.key, i]));
/** Index of a biome key in BIOMES; unknown keys (content packs) get an index past the list and the map colour. */
export const biomeIndex = (key: string): number => BIOME_INDEX.get(key) ?? BIOMES.length;

/** A small block shape standing on a cell: a crown, a mushroom cap, a crystal, a roof. */
export interface CellBox {
  /** Width in blocks, 1..15, and the corner's offset within the cell. */
  width: number;
  dx: number;
  dz: number;
  /** Foot above the terrain surface, and height. */
  base: number;
  height: number;
  top: number;
  side: number;
}

export interface CellShade {
  /** Colour of the cell's top face. */
  top: number;
  /** Colour of its low side faces: an earthy slope, or the flank of a canopy. Tall faces use `rockColor`. */
  side: number;
  /** Blocks the top is lifted above the ground by what grows there: a closed canopy. */
  raise: number;
  /** Shapes standing on the cell; only the first `boxCount` are valid. */
  readonly boxes: CellBox[];
  boxCount: number;
}

export const MAX_BOXES = 3;

export const newShade = (): CellShade => ({
  top: 0, side: 0, raise: 0, boxCount: 0,
  boxes: Array.from({ length: MAX_BOXES }, () => ({ width: 1, dx: 0, dz: 0, base: 0, height: 0, top: 0, side: 0 })),
});

/** Add a box of the given width, centred on (u, v) in 0..1 across the cell and kept inside it. */
function addBox(out: CellShade, cell: number, width: number, u: number, v: number, base: number, height: number, color: number, flank: number): void {
  const b = out.boxes[out.boxCount++] as CellBox;
  b.width = Math.min(15, width);
  b.dx = Math.round((cell - b.width) * Math.min(1, u));
  b.dz = Math.round((cell - b.width) * Math.min(1, v));
  b.base = base;
  b.height = Math.max(1, Math.round(height));
  b.top = color;
  b.side = flank;
}

/** Width in blocks of a crystal spire on a cell of the given size: thin, but wide enough to survive the distance. */
const spireWidth = (cell: number): number => (cell <= 4 ? 1 : cell <= 8 ? 3 : cell <= 16 ? 4 : 6);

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
  return 2.2 * Math.sqrt(4 / cell);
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
 * @param cleared  nothing grows here (a settlement)
 */
export function shadeCell(out: CellShade, biome: number, ground: number, gradient: number, cell: number, r: number, patch: number, grove: number, cleared = false): void {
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
  /** Crowns taper to a point (conifers) or are round; or they are caps on stems. */
  let growth: 'round' | 'cone' | 'cap' = 'round';
  out.raise = 0;
  out.boxCount = 0;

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
      growth = 'cone';
      low = 9;
      high = 15;
      leaf = snowy ? mixRgb(C.snowyPine, C.snowyPineSide, 0.25) : C.pine;
      leafSide = snowy ? C.snowyPineSide : 0;
      break;
    }
    case Bi.TUNDRA:
      color = ground < SL ? C.ice : C.snow;
      soil = mixRgb(C.snow, C.stone, 0.25);
      cover = ground < SL ? 0 : patch > 0.25 ? 0.2 : 0.03;
      growth = 'cone';
      low = 8;
      high = 13;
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
      growth = 'cone';
      low = 9;
      high = 15;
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
      // From afar the caps gather into the violet of the land instead of a red and blue scatter.
      leaf = mixRgb(r2 < 0.6 ? C.capRed : C.capBlue, C.sporeturf, cell <= 4 ? 0.1 : cell <= 8 ? 0.3 : 0.5);
      leafSide = mixRgb(leaf, C.stem, 0.3);
      growth = 'cap';
      break;
    case Bi.SHARDLANDS:
      color = blend(C.shardstone, C.gravel, 0.1);
      soil = C.shardRock;
      // Spires are far thinner than a cell: they stand on it instead of lifting it.
      if (!steep && !cleared && ground >= SL && r1 < (patch > 0.3 ? 0.2 : 0.08) * Math.min(2.5, cell / 4)) {
        const tall = (r >>> 29) === 0 ? 14 + ((r >>> 20) & 7) : 6 + ((r >>> 20) & 7);
        const crystal = r2 < 0.6 ? C.crystalViolet : C.crystalBlue;
        const w = spireWidth(cell);
        addBox(out, cell, w, 0.5, 0.5, 0, tall, crystal, scaleRgb(crystal, 0.8));
        if (tall > 12) addBox(out, cell, w, 0.5 + w / (cell - w), 0.5, 0, tall * 0.55, scaleRgb(crystal, 0.92), scaleRgb(crystal, 0.72));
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
    return;
  }

  // Slight variation per cell plus a slow drift, so wide plains are not one flat colour.
  const vary = 0.95 + r2 * 0.1 + patch * 0.03;
  out.top = scaleRgb(color, vary);
  out.side = scaleRgb(mixRgb(color, soil, cell <= 4 ? 0.45 : 0.3), vary * 0.88);
  if (cleared || cover <= 0 || ground < SL - 1) return;

  const crown = low + (high - low) * (((r >>> 8) & 255) / 255);
  const flank = leafSide !== 0 ? leafSide : scaleRgb(leaf, 0.72);
  const leafTop = scaleRgb(leaf, 0.88 + r2 * 0.2);
  const u = ((r >>> 4) & 15) / 15;
  const v = ((r >>> 12) & 15) / 15;
  if (cell > 8) {
    // A canopy seen from afar: lift and tint by the share of ground it hides, unevenly, with crowns sticking out.
    const share = Math.min(1, cover * 1.15);
    out.raise = Math.round(share * crown * (0.5 + r1 * 0.5));
    out.top = mixRgb(out.top, scaleRgb(leaf, 0.8 + r2 * 0.18), share);
    out.side = mixRgb(out.side, flank, share);
    if (cover > 0.05 && r1 < 0.1 + 0.5 * cover) addBox(out, cell, cell >> 1, u, v, out.raise, crown * (0.3 + 0.35 * r2), leafTop, flank);
    return;
  }
  // Single crowns: a cell holds one or it does not. An 8 block cell holds a tree more often than a 4 block one.
  if (r1 >= (cell <= 4 || growth === 'cap' ? cover : 1 - (1 - cover) * (1 - cover) * (1 - cover * 0.5))) return;
  if (growth === 'cap') {
    const w = cell <= 4 ? 1 : 2;
    const capW = cell <= 4 ? 4 : 5 + ((r >>> 20) & 3);
    const at = capW === cell ? 0.5 : u;
    const stem = capW === cell ? 0.5 : (Math.round((cell - capW) * u) + (capW - w) / 2) / (cell - w);
    addBox(out, cell, w, stem, stem, 0, crown * 0.7, C.stem, scaleRgb(C.stem, 0.8));
    addBox(out, cell, capW, at, at, Math.round(crown * 0.6), crown * 0.3, leafTop, flank);
    addBox(out, cell, capW - 2, stem, stem, Math.round(crown * 0.6) + Math.max(1, Math.round(crown * 0.3)), 1, scaleRgb(leafTop, 1.08), flank);
  } else if (cover >= 0.5) {
    // Closed forest: the canopy itself is the surface, with the tips of single trees above it.
    out.raise = Math.round(crown * 0.62);
    out.top = mixRgb(out.top, scaleRgb(leaf, 0.84 + r2 * 0.2), cover + 0.15);
    out.side = flank;
    if (((r >>> 24) & 7) > 3) return;
    const w = growth === 'cone' ? cell >> 1 : cell - 2 - (cell >> 3);
    addBox(out, cell, w, u, v, out.raise, growth === 'cone' ? crown * 0.55 : crown * 0.28, leafTop, flank);
  } else {
    // A single tree on open ground.
    const w = Math.min(cell, 4 + (cell >> 3) + ((r >>> 20) & 1));
    const foot = growth === 'cone' ? 1 : Math.round(crown * 0.35);
    const full = Math.round(crown * (growth === 'cone' ? 0.5 : 0.45));
    addBox(out, cell, w, 0.5, 0.5, foot, full, scaleRgb(leafTop, 0.92), flank);
    addBox(out, cell, Math.max(2, w - 2), 0.5, 0.5, foot + full, crown - full - foot, leafTop, flank);
  }
}
