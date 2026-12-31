/**
 * Surface classes: which procedural pattern the terrain shader draws on each face of a block. Pure
 * TypeScript (used by the mesher in workers and Node); the patterns themselves are GLSL in
 * surface-glsl.ts and are selected by these numbers, so the two files must stay in step.
 *
 * Every face carries a class and a secondary colour next to its base colour. What the secondary
 * colour means depends on the class: mortar for bricks, the turf colour for the fringe on grass
 * sides, the fleck colour for ores, the glyph colour for runes, and so on.
 */
import { B, type BlockDef } from '../../../content/blocks';

export const SC = {
  PLAIN: 0, STONE: 1, COBBLE: 2, BRICK: 3, BRICK_SMALL: 4, BRICK_MOSSY: 5, BRICK_CRACKED: 6, PLANKS: 7, LOG: 8,
  LOG_BIRCH: 9, LOG_PALM: 10, LOG_END: 11, DIRT: 12, GRASS_TOP: 13, GRASS_SIDE: 14, SAND: 15, GRAVEL: 16, SNOW: 17,
  ICE: 18, LEAVES: 19, LEAVES_MIXED: 20, LEAVES_SNOWY: 21, THATCH: 22, SHINGLES: 23, CLOTH: 24, GLASS: 25, METAL: 26,
  ORE: 27, BASALT: 28, OBSIDIAN: 29, CRYSTAL: 30, SHARDSTONE: 31, BOOKSHELF: 32, CRATE: 33, HAY: 34, MOSSY: 35,
  CORAL: 36, EMBER: 37, FARMLAND: 38, PATH: 39, SHROOM_CAP: 40, FIBRE: 41, MARBLE: 42, STRATA: 43, SEALED: 44,
  RUNE: 45, CACTUS: 46, SPORE_TOP: 47, WATER: 48, LAVA: 49,
  /** Vertex-animated classes for prop parts: a flickering flame and a slowly bobbing core. The second byte is the amount. */
  FLAME: 50, FLOAT: 51,
  LEAVES_NEEDLE: 52, LEAVES_FROND: 53,
} as const;

export const FACE_SIDE = 0;
export const FACE_TOP = 1;
export const FACE_BOTTOM = 2;

/** Class, base colour and secondary colour of the side, top and bottom faces of a block. */
export interface BlockSurface {
  cls: [number, number, number];
  color: [number, number, number];
  sec: [number, number, number];
}

/** Scale the channels of a 0xRRGGBB colour. */
export function shade(hex: number, f: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return (r << 16) | (g << 8) | b;
}

export function blend(a: number, b: number, t: number): number {
  const r = Math.round(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t);
  const g = Math.round(((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t);
  const bl = Math.round((a & 255) * (1 - t) + (b & 255) * t);
  return (r << 16) | (g << 8) | bl;
}

const STONE_GREY = 0x8a8f98;
const DEEP_ROCK = 0x5b606c;

interface Rule {
  side: number;
  top?: number;
  bottom?: number;
  /** Secondary colour of the sides, and of the top and bottom when they differ. */
  sec?: number;
  secTop?: number;
  secBottom?: number;
  /** Replaces the block's own side colour (ores are drawn as flecks in their host rock). */
  color?: number;
}

const all = (cls: number, sec?: number): Rule => ({ side: cls, sec });

function rules(): Map<number, (d: BlockDef) => Rule> {
  const m = new Map<number, (d: BlockDef) => Rule>();
  const set = (ids: number[], rule: (d: BlockDef) => Rule): void => {
    for (const id of ids) m.set(id, rule);
  };
  const turf = (top: number) => (d: BlockDef): Rule => ({ side: SC.GRASS_SIDE, top, bottom: SC.DIRT, sec: d.colorTop ?? d.color });
  const bricks = (cls: number, mortar: number) => (d: BlockDef): Rule => all(cls, shade(d.color, mortar));
  const leaves = (tip: number) => (): Rule => all(SC.LEAVES, tip);
  const log = (cls: number) => (d: BlockDef): Rule => (d.colorTop === undefined ? all(cls) : { side: cls, top: SC.LOG_END, bottom: SC.LOG_END, secTop: d.color, secBottom: d.color });
  const ore = (host: number) => (d: BlockDef): Rule => ({ side: SC.ORE, color: host, sec: d.color });

  set([B.BEDROCK, B.STONE, B.SLATE, B.BONE_BLOCK], () => all(SC.STONE));
  set([B.LIMESTONE, B.SANDSTONE, B.CLAY], () => all(SC.STRATA));
  set([B.DIRT, B.MUD], () => all(SC.DIRT));
  set([B.GRASS, B.DRY_GRASS, B.LUSH_GRASS, B.FROST_GRASS, B.BOG_GRASS], turf(SC.GRASS_TOP));
  set([B.SPORETURF], (d) => ({ ...turf(SC.SPORE_TOP)(d), secTop: 0xe9d2ff }));
  set([B.SAND, B.RED_SAND, B.ASH], () => all(SC.SAND));
  set([B.GRAVEL], (d) => all(SC.GRAVEL, shade(d.color, 0.55)));
  set([B.SNOW, B.PACKED_SNOW], () => all(SC.SNOW));
  set([B.ICE], () => all(SC.ICE));
  set([B.BASALT], () => all(SC.BASALT));
  set([B.OBSIDIAN], () => all(SC.OBSIDIAN, 0x8a6fd0));
  set([B.MOSSY_STONE], () => ({ side: SC.MOSSY, color: 0x858a90, sec: 0x55883f }));
  set([B.SHARDSTONE], () => all(SC.SHARDSTONE, 0x9a82e0));
  set([B.PATH], (d) => ({ side: SC.DIRT, top: SC.PATH, bottom: SC.DIRT, secTop: blend(d.colorTop ?? d.color, 0xd8d2c4, 0.6) }));
  set([B.FARMLAND], () => ({ side: SC.DIRT, top: SC.FARMLAND, bottom: SC.DIRT }));
  set([B.CORAL], () => all(SC.CORAL));
  set([B.EMBER_ROCK], () => ({ side: SC.EMBER, color: 0x3d2420, sec: 0xff8a2a }));

  set([B.COAL_ORE], () => ({ side: SC.ORE, color: STONE_GREY, sec: 0x26262c }));
  set([B.COPPER_ORE, B.IRON_ORE, B.SILVER_ORE, B.GOLD_ORE, B.GEM_ORE], ore(STONE_GREY));
  set([B.STARMETAL_ORE, B.AETHER_CRYSTAL, B.SUNSTONE_ORE], ore(DEEP_ROCK));
  set([B.VOIDGLASS_ORE], () => ({ side: SC.ORE, color: DEEP_ROCK, sec: 0x8a4ae0 }));

  set([B.OAK_LOG, B.PINE_LOG, B.JUNGLE_LOG, B.DEAD_LOG, B.ASHEN_LOG], (d) => log(SC.LOG)(d));
  set([B.BIRCH_LOG], (d) => log(SC.LOG_BIRCH)(d));
  set([B.PALM_LOG], () => all(SC.LOG_PALM));
  set([B.OAK_LEAVES], leaves(0x86c24e));
  set([B.PINE_LEAVES], () => all(SC.LEAVES_NEEDLE, 0x4f9460));
  set([B.BIRCH_LEAVES], leaves(0xc4dc66));
  set([B.PALM_LEAVES], () => all(SC.LEAVES_FROND, 0x9ad24a));
  set([B.JUNGLE_LEAVES], leaves(0x62b83a));
  set([B.AUTUMN_LEAVES], () => all(SC.LEAVES_MIXED, 0xe9b43a));
  set([B.BLOSSOM_LEAVES], () => all(SC.LEAVES_MIXED, 0xfce4ee));
  set([B.SNOWY_LEAVES], (d) => ({ side: SC.LEAVES_SNOWY, top: SC.SNOW, bottom: SC.LEAVES_NEEDLE, sec: d.colorTop ?? 0xeef3f7, secBottom: 0x5f9a70 }));
  set([B.SHROOM_STEM], () => all(SC.FIBRE));
  set([B.SHROOM_CAP_RED], () => all(SC.SHROOM_CAP, 0xf6efe2));
  set([B.SHROOM_CAP_BLUE], () => all(SC.SHROOM_CAP, 0xbfeaff));
  set([B.CRYSTAL_BLUE, B.CRYSTAL_VIOLET], () => all(SC.CRYSTAL));

  set([B.PLANKS_OAK, B.PLANKS_PINE, B.PLANKS_DARK], () => all(SC.PLANKS));
  set([B.STONE_BRICKS, B.DARK_BRICKS, B.BASALT_BRICKS], bricks(SC.BRICK, 0.66));
  set([B.MARBLE], () => all(SC.MARBLE, 0x9a98a4));
  set([B.ICE_BRICKS], bricks(SC.BRICK, 0.82));
  set([B.MOSSY_BRICKS], () => ({ side: SC.BRICK_MOSSY, color: 0x8c8f96, sec: shade(0x8c8f96, 0.66) }));
  set([B.CRACKED_BRICKS], bricks(SC.BRICK_CRACKED, 0.6));
  set([B.SANDSTONE_BRICKS], bricks(SC.BRICK_SMALL, 0.74));
  set([B.CLAY_BRICKS], () => all(SC.BRICK_SMALL, 0xc9bfae));
  set([B.COBBLESTONE], (d) => all(SC.COBBLE, shade(d.color, 0.5)));
  set([B.THATCH], () => all(SC.THATCH));
  set([B.HAY_BALE], () => all(SC.HAY, 0x8a6a2e));
  set([B.ROOF_RED, B.ROOF_BLUE, B.ROOF_GREEN], () => all(SC.SHINGLES));
  set([B.GLASS], () => all(SC.GLASS, 0x5a4632));
  set([B.CLOTH_WHITE, B.CLOTH_RED, B.CLOTH_BLUE, B.CLOTH_YELLOW], () => all(SC.CLOTH));
  set([B.IRON_BLOCK, B.GOLD_BLOCK, B.COPPER_BLOCK, B.STARMETAL_BLOCK], () => all(SC.METAL));
  set([B.CRATE], () => all(SC.CRATE));
  set([B.BOOKSHELF], () => ({ side: SC.BOOKSHELF, top: SC.PLANKS, bottom: SC.PLANKS }));
  set([B.SEALED_DOOR], () => all(SC.SEALED, 0xb9a2ff));
  return m;
}

const RULES = rules();

/** A block the table does not name gets a pattern from what it is made of. */
function fallback(d: BlockDef): Rule {
  if (d.shape === 'liquid') return all(d.emissive > 0 ? SC.LAVA : SC.WATER);
  if (d.shape !== 'cube') return all(SC.PLAIN);
  if (d.tags.includes('ore')) return { side: SC.ORE, color: STONE_GREY, sec: d.color };
  if (d.tags.includes('leaves')) return all(SC.LEAVES, shade(d.color, 1.35));
  switch (d.sound) {
    case 'stone': return all(SC.STONE);
    case 'wood': return all(SC.PLANKS);
    case 'dirt': return all(SC.DIRT);
    case 'grass': return d.colorTop === undefined ? all(SC.GRASS_TOP) : { side: SC.GRASS_SIDE, top: SC.GRASS_TOP, bottom: SC.DIRT, sec: d.colorTop };
    case 'sand': return all(SC.SAND);
    case 'gravel': return all(SC.GRAVEL, shade(d.color, 0.55));
    case 'snow': return all(SC.SNOW);
    case 'metal': return all(SC.METAL);
    case 'glass': return d.translucent ? all(SC.GLASS, 0x5a4632) : all(SC.ICE);
    case 'cloth': return all(SC.CLOTH);
    case 'crystal': return all(SC.CRYSTAL);
    default: return all(SC.PLAIN);
  }
}

export function surfaceOf(d: BlockDef): BlockSurface {
  const r = (RULES.get(d.id) ?? fallback)(d);
  const sec = r.sec ?? 0;
  return {
    cls: [r.side, r.top ?? r.side, r.bottom ?? r.side],
    color: [r.color ?? d.color, r.color ?? d.colorTop ?? d.color, r.color ?? d.colorBottom ?? d.color],
    sec: [sec, r.secTop ?? sec, r.secBottom ?? sec],
  };
}
