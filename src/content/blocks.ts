/**
 * Block table. Chunk data stores the numeric id (one byte per block), so ids are part of the save
 * format: NEVER renumber or reuse an id. Add new blocks in the reserved ranges at the bottom.
 *
 * There are no textures. Each block has a flat colour (optionally different on top/bottom) and a
 * `variance` that the mesher uses for per-block brightness jitter.
 */

export type BlockShape = 'none' | 'cube' | 'cross' | 'liquid';
export type BlockSound =
  | 'none' | 'stone' | 'dirt' | 'grass' | 'sand' | 'gravel' | 'snow' | 'wood' | 'leaves'
  | 'water' | 'lava' | 'metal' | 'glass' | 'cloth' | 'crystal' | 'plant';
export type ToolKind = 'none' | 'pick' | 'axe' | 'shovel' | 'sickle';

export interface BlockDef {
  /** Numeric id stored in chunks, 0..255. */
  id: number;
  key: string;
  name: string;
  /** cube = full block; cross = two crossed quads (plants, torches); liquid = water/lava; none = air. */
  shape: BlockShape;
  /** Blocks movement. */
  solid: boolean;
  /** Fully hides the faces of neighbouring blocks. */
  opaque: boolean;
  /** Rendered in the blended pass (water, glass). */
  translucent: boolean;
  /** 0xRRGGBB side colour. */
  color: number;
  colorTop?: number;
  colorBottom?: number;
  /** 0..1 per-block brightness jitter applied by the mesher. */
  variance: number;
  /** Light emitted, 0..15. Emissive blocks are drawn unlit and can host a dynamic light. */
  emissive: number;
  liquid: boolean;
  /** Can be climbed like a ladder without the climbing skill (vines, ladders). */
  climbable: boolean;
  /** May be overwritten by block placement and by world generation features (air, plants, liquids). */
  replaceable: boolean;
  /** Seconds to break bare-handed. Infinity = unbreakable. */
  hardness: number;
  /** Tool that breaks it efficiently, and the minimum tool tier needed to get a drop. */
  tool: ToolKind;
  toolTier: number;
  /** Item key dropped when broken. undefined = the item with the same key; null = nothing. */
  drop?: string | null;
  sound: BlockSound;
  /** Ground speed multiplier while standing on it. */
  speedMul: number;
  /** Ground friction multiplier (ice is low). */
  friction: number;
  /** Damage per second while touching or inside it. */
  contactDamage: number;
  /** Interaction id for functional blocks ('workbench', 'chest', 'waystone', ...). */
  interact?: string;
  tags: string[];
}

/** Numeric block ids. Use these constants, never raw numbers. */
export const B = {
  AIR: 0, BEDROCK: 1, STONE: 2, DIRT: 3, GRASS: 4, SAND: 5, GRAVEL: 6, CLAY: 7, SNOW: 8, ICE: 9,
  WATER: 10, LAVA: 11, SANDSTONE: 12, RED_SAND: 13, MUD: 14, ASH: 15, BASALT: 16, OBSIDIAN: 17,
  MOSSY_STONE: 18, LIMESTONE: 19, SLATE: 20, DRY_GRASS: 21, LUSH_GRASS: 22, FROST_GRASS: 23,
  SPORETURF: 24, SHARDSTONE: 25, PACKED_SNOW: 26, BOG_GRASS: 27, PATH: 28, FARMLAND: 29, CORAL: 30,
  EMBER_ROCK: 31,
  // ores
  COAL_ORE: 32, COPPER_ORE: 33, IRON_ORE: 34, SILVER_ORE: 35, GOLD_ORE: 36, STARMETAL_ORE: 37,
  AETHER_CRYSTAL: 38, GEM_ORE: 39, SUNSTONE_ORE: 40, VOIDGLASS_ORE: 41,
  // trees
  OAK_LOG: 48, OAK_LEAVES: 49, PINE_LOG: 50, PINE_LEAVES: 51, BIRCH_LOG: 52, BIRCH_LEAVES: 53,
  PALM_LOG: 54, PALM_LEAVES: 55, JUNGLE_LOG: 56, JUNGLE_LEAVES: 57, DEAD_LOG: 58, AUTUMN_LEAVES: 59,
  BLOSSOM_LEAVES: 60, SHROOM_STEM: 61, SHROOM_CAP_RED: 62, SHROOM_CAP_BLUE: 63, CACTUS: 64, VINES: 65,
  CRYSTAL_BLUE: 66, SNOWY_LEAVES: 67, CRYSTAL_VIOLET: 68, ASHEN_LOG: 69,
  // plants (cross shape)
  TALL_GRASS: 70, FLOWER_RED: 71, FLOWER_YELLOW: 72, FLOWER_BLUE: 73, FERN: 74, DEAD_BUSH: 75, REEDS: 76,
  MUSHROOM_RED: 77, GLOWSHROOM: 78, BERRY_BUSH: 79, SUNLEAF: 80, FLAX: 81, WHEAT: 82, PUMPKIN: 83,
  FLOWER_WHITE: 84, SEAWEED: 85, SNOW_TUFT: 86, THORNBUSH: 87, FIREBLOOM: 88, FROSTCAP: 89, MOONPETAL: 90,
  DRY_TUFT: 91, BROADLEAF: 92, SPORE_BLOOM: 93,
  // building
  PLANKS_OAK: 96, PLANKS_PINE: 97, PLANKS_DARK: 98, STONE_BRICKS: 99, MOSSY_BRICKS: 100, COBBLESTONE: 101,
  SANDSTONE_BRICKS: 102, CLAY_BRICKS: 103, THATCH: 104, ROOF_RED: 105, ROOF_BLUE: 106, GLASS: 107,
  CLOTH_WHITE: 108, CLOTH_RED: 109, CLOTH_BLUE: 110, CLOTH_YELLOW: 111, IRON_BLOCK: 112, GOLD_BLOCK: 113,
  DARK_BRICKS: 114, CRACKED_BRICKS: 115, MARBLE: 116, ROOF_GREEN: 117, BASALT_BRICKS: 118, ICE_BRICKS: 119,
  BONE_BLOCK: 120, HAY_BALE: 121, CRATE: 122, BOOKSHELF: 123, COPPER_BLOCK: 124, STARMETAL_BLOCK: 125,
  LADDER: 126,
  // functional
  TORCH: 128, LANTERN: 129, CAMPFIRE: 130, WORKBENCH: 131, FORGE: 132, ALCHEMY_TABLE: 133, COOKING_POT: 134,
  CHEST: 135, BED: 136, WAYSTONE: 137, HEARTHSTONE: 138, QUEST_BOARD: 139, SHRINE: 140, SEALED_DOOR: 141,
  TREASURE_CHEST: 142, TREASURE_CHEST_OPEN: 143, DOOR_CLOSED: 144, DOOR_OPEN: 145, SPIKES: 146,
  CRYSTAL_LAMP: 147, BRAZIER: 148, RUNE_STONE: 149, RIFT_PORTAL: 150, LOOM: 151, ANVIL: 152, STABLE: 153,
  SIGN: 154, BOSS_ALTAR: 155, BEACON: 156, BEACON_UNLIT: 157,
  // decoration (small non-solid shapes)
  PEBBLES: 158, CLOVER: 159, CATTAIL: 160, LAVENDER: 161, DAWNCUP: 162, HEATHER: 163, HANGING_MOSS: 164, ICICLE: 165,
  LILY_PAD: 166, FALLEN_LEAVES: 167, TWIGS: 168, SMALL_ROCK: 169, SHELL: 170, BONES: 171, CORAL_FAN: 172, SUNSPIRE: 173,
  STALAGMITE: 174, EMBER_VENT: 175, CRYSTAL_CLUSTER: 176, GLOW_MOSS: 177,
  /** Returned by World.getBlock for chunks that are not loaded. Solid and invisible. */
  BARRIER: 255,
} as const;

export type BlockId = (typeof B)[keyof typeof B];

const DEFAULTS: Omit<BlockDef, 'id' | 'key' | 'name' | 'color'> = {
  shape: 'cube', solid: true, opaque: true, translucent: false, variance: 0.06, emissive: 0, liquid: false,
  climbable: false, replaceable: false, hardness: 1, tool: 'none', toolTier: 0, sound: 'stone', speedMul: 1,
  friction: 1, contactDamage: 0, tags: [],
};

function def(id: number, key: string, name: string, color: number, o: Partial<BlockDef> = {}): BlockDef {
  return { ...DEFAULTS, tags: [], id, key, name, color, ...o };
}

const stone = (h: number, tier = 0): Partial<BlockDef> => ({ hardness: h, tool: 'pick', toolTier: tier, sound: 'stone' });
const soil = (h: number, sound: BlockSound = 'dirt'): Partial<BlockDef> => ({ hardness: h, tool: 'shovel', sound });
const wood = (h = 1.6): Partial<BlockDef> => ({ hardness: h, tool: 'axe', sound: 'wood', tags: ['wood'] });
const leaves: Partial<BlockDef> = { hardness: 0.3, tool: 'sickle', sound: 'leaves', variance: 0.14, drop: null, tags: ['leaves'] };
const plant = (o: Partial<BlockDef> = {}): Partial<BlockDef> => ({
  shape: 'cross', solid: false, opaque: false, replaceable: true, hardness: 0.05, tool: 'sickle', sound: 'plant',
  variance: 0.12, tags: ['plant'], ...o,
});
const ore = (h: number, tier: number, o: Partial<BlockDef> = {}): Partial<BlockDef> => ({
  hardness: h, tool: 'pick', toolTier: tier, sound: 'stone', variance: 0.16, tags: ['ore'], ...o,
});
const station = (interact: string, o: Partial<BlockDef> = {}): Partial<BlockDef> => ({
  hardness: 2, tool: 'axe', sound: 'wood', interact, tags: ['station'], ...o,
});

export const BLOCK_DEFS: BlockDef[] = [
  def(B.AIR, 'air', 'Air', 0x000000, { shape: 'none', solid: false, opaque: false, replaceable: true, hardness: 0, sound: 'none', drop: null }),
  def(B.BEDROCK, 'bedrock', 'Worldroot', 0x2a2530, { hardness: Infinity, drop: null }),
  def(B.STONE, 'stone', 'Stone', 0x8a8f98, { ...stone(2.4), variance: 0.08 }),
  def(B.DIRT, 'dirt', 'Dirt', 0x7a5536, soil(0.7)),
  def(B.GRASS, 'grass', 'Grass', 0x7a5536, { ...soil(0.8, 'grass'), colorTop: 0x6fb04a, drop: 'dirt' }),
  def(B.SAND, 'sand', 'Sand', 0xe6d49a, soil(0.6, 'sand')),
  def(B.GRAVEL, 'gravel', 'Gravel', 0x9a948c, { ...soil(0.8, 'gravel'), variance: 0.16 }),
  def(B.CLAY, 'clay', 'Clay', 0xa9a3b5, soil(0.9)),
  def(B.SNOW, 'snow', 'Snow', 0xf2f6fb, { ...soil(0.4, 'snow'), variance: 0.03 }),
  def(B.ICE, 'ice', 'Ice', 0xa9d8f0, { ...stone(1.2), sound: 'glass', friction: 0.08, variance: 0.04 }),
  def(B.WATER, 'water', 'Water', 0x3d7fd9, { shape: 'liquid', solid: false, opaque: false, translucent: true, liquid: true, replaceable: true, hardness: Infinity, sound: 'water', drop: null, variance: 0 }),
  def(B.LAVA, 'lava', 'Lava', 0xff6a1a, { shape: 'liquid', solid: false, opaque: false, liquid: true, replaceable: true, hardness: Infinity, sound: 'lava', drop: null, emissive: 14, contactDamage: 30, variance: 0.1 }),
  def(B.SANDSTONE, 'sandstone', 'Sandstone', 0xd9bf80, stone(1.8)),
  def(B.RED_SAND, 'red_sand', 'Red Sand', 0xc8793f, soil(0.6, 'sand')),
  def(B.MUD, 'mud', 'Mud', 0x5b4636, { ...soil(0.8), speedMul: 0.65 }),
  def(B.ASH, 'ash', 'Ash', 0x55525a, soil(0.5, 'sand')),
  def(B.BASALT, 'basalt', 'Basalt', 0x3b3a44, stone(3, 1)),
  def(B.OBSIDIAN, 'obsidian', 'Obsidian', 0x1d1626, stone(10, 3)),
  def(B.MOSSY_STONE, 'mossy_stone', 'Mossy Stone', 0x6f8a66, { ...stone(2.4), variance: 0.12 }),
  def(B.LIMESTONE, 'limestone', 'Limestone', 0xcfc9b8, stone(2)),
  def(B.SLATE, 'slate', 'Slate', 0x565c6b, stone(2.8, 1)),
  def(B.DRY_GRASS, 'dry_grass', 'Dry Grass', 0x8a6a3c, { ...soil(0.8, 'grass'), colorTop: 0xc9b458, drop: 'dirt' }),
  def(B.LUSH_GRASS, 'lush_grass', 'Lush Grass', 0x6b4a2f, { ...soil(0.8, 'grass'), colorTop: 0x3f9a3a, drop: 'dirt' }),
  def(B.FROST_GRASS, 'frost_grass', 'Frost Grass', 0x6f5a48, { ...soil(0.8, 'grass'), colorTop: 0x9fc4b4, drop: 'dirt' }),
  def(B.SPORETURF, 'sporeturf', 'Sporeturf', 0x5a4460, { ...soil(0.8, 'grass'), colorTop: 0x9a6fc0, drop: 'dirt' }),
  def(B.SHARDSTONE, 'shardstone', 'Shardstone', 0x3c3556, { ...stone(3, 2), colorTop: 0x5a4a8a }),
  def(B.PACKED_SNOW, 'packed_snow', 'Packed Snow', 0xdfe8f2, soil(0.9, 'snow')),
  def(B.BOG_GRASS, 'bog_grass', 'Bog Grass', 0x4f4634, { ...soil(0.8, 'grass'), colorTop: 0x5f7a3c, drop: 'dirt' }),
  def(B.PATH, 'path', 'Path', 0x9c8660, { ...soil(0.9, 'gravel'), colorTop: 0xb39c72, speedMul: 1.2, drop: 'dirt' }),
  def(B.FARMLAND, 'farmland', 'Tilled Soil', 0x5e3f27, { ...soil(0.7), colorTop: 0x4e331f, drop: 'dirt' }),
  def(B.CORAL, 'coral', 'Coral', 0xe8788a, { ...stone(1), variance: 0.2 }),
  def(B.EMBER_ROCK, 'ember_rock', 'Ember Rock', 0x7a2f22, { ...stone(3, 1), emissive: 5, variance: 0.2 }),

  def(B.COAL_ORE, 'coal_ore', 'Coal Seam', 0x3f3f47, ore(2.6, 0, { drop: 'coal' })),
  def(B.COPPER_ORE, 'copper_ore', 'Copper Ore', 0xc27a4a, ore(2.8, 0)),
  def(B.IRON_ORE, 'iron_ore', 'Iron Ore', 0xa88a72, ore(3.4, 1)),
  def(B.SILVER_ORE, 'silver_ore', 'Silver Ore', 0xd5dde6, ore(4, 2)),
  def(B.GOLD_ORE, 'gold_ore', 'Gold Ore', 0xf0c23c, ore(4, 2, { emissive: 1 })),
  def(B.STARMETAL_ORE, 'starmetal_ore', 'Starmetal Ore', 0x5ad1e6, ore(5.5, 3, { emissive: 5 })),
  def(B.AETHER_CRYSTAL, 'aether_crystal', 'Aether Crystal', 0xb07cff, ore(3, 1, { emissive: 8, sound: 'crystal' })),
  def(B.GEM_ORE, 'gem_ore', 'Gem Vein', 0xe04a6a, ore(4.5, 2, { emissive: 2, drop: 'rough_gem' })),
  def(B.SUNSTONE_ORE, 'sunstone_ore', 'Sunstone Ore', 0xffa23a, ore(7, 4, { emissive: 7 })),
  def(B.VOIDGLASS_ORE, 'voidglass_ore', 'Voidglass Ore', 0x4a2a7a, ore(8.5, 5, { emissive: 4 })),

  def(B.OAK_LOG, 'oak_log', 'Oak Log', 0x6e4a2b, { ...wood(), colorTop: 0xa8834f, colorBottom: 0xa8834f }),
  def(B.OAK_LEAVES, 'oak_leaves', 'Oak Leaves', 0x4f9a3e, leaves),
  def(B.PINE_LOG, 'pine_log', 'Pine Log', 0x4d3322, { ...wood(), colorTop: 0x8a6a45, colorBottom: 0x8a6a45 }),
  def(B.PINE_LEAVES, 'pine_leaves', 'Pine Needles', 0x2f6b45, leaves),
  def(B.BIRCH_LOG, 'birch_log', 'Birch Log', 0xd8d4c4, { ...wood(), colorTop: 0xc9b98a, colorBottom: 0xc9b98a, variance: 0.1 }),
  def(B.BIRCH_LEAVES, 'birch_leaves', 'Birch Leaves', 0x8fbf4a, leaves),
  def(B.PALM_LOG, 'palm_log', 'Palm Trunk', 0x9a7a4a, wood()),
  def(B.PALM_LEAVES, 'palm_leaves', 'Palm Fronds', 0x5fae3a, leaves),
  def(B.JUNGLE_LOG, 'jungle_log', 'Jungle Log', 0x5a3f22, { ...wood(1.9), colorTop: 0x9a7448, colorBottom: 0x9a7448 }),
  def(B.JUNGLE_LEAVES, 'jungle_leaves', 'Jungle Leaves', 0x2f8a2f, leaves),
  def(B.DEAD_LOG, 'dead_log', 'Dead Wood', 0x5c5148, wood(1.2)),
  def(B.AUTUMN_LEAVES, 'autumn_leaves', 'Autumn Leaves', 0xd9792b, { ...leaves, variance: 0.2 }),
  def(B.BLOSSOM_LEAVES, 'blossom_leaves', 'Blossom', 0xf2a7c3, leaves),
  def(B.SHROOM_STEM, 'shroom_stem', 'Giant Shroom Stem', 0xe9e2cf, wood(1.1)),
  def(B.SHROOM_CAP_RED, 'shroom_cap_red', 'Red Shroom Cap', 0xc9403a, { ...wood(0.8), variance: 0.1 }),
  def(B.SHROOM_CAP_BLUE, 'shroom_cap_blue', 'Glowcap', 0x3f7fd0, { ...wood(0.8), emissive: 6 }),
  def(B.CACTUS, 'cactus', 'Cactus', 0x4f8f45, { ...wood(0.8), contactDamage: 4, sound: 'plant' }),
  def(B.VINES, 'vines', 'Vines', 0x3f7a35, plant({ climbable: true, replaceable: false, hardness: 0.2 })),
  def(B.CRYSTAL_BLUE, 'crystal_blue', 'Azure Crystal', 0x7fd6ff, { ...stone(2.5, 1), emissive: 9, sound: 'crystal' }),
  def(B.SNOWY_LEAVES, 'snowy_leaves', 'Snowy Needles', 0x3f7a58, { ...leaves, colorTop: 0xeef3f7 }),
  def(B.CRYSTAL_VIOLET, 'crystal_violet', 'Violet Crystal', 0xc08aff, { ...stone(2.5, 1), emissive: 9, sound: 'crystal' }),
  def(B.ASHEN_LOG, 'ashen_log', 'Charred Wood', 0x2f2a2a, wood(1.2)),

  def(B.TALL_GRASS, 'tall_grass', 'Tall Grass', 0x6fb04a, plant({ drop: null })),
  def(B.FLOWER_RED, 'flower_red', 'Emberpoppy', 0xe0483f, plant()),
  def(B.FLOWER_YELLOW, 'flower_yellow', 'Sunbutton', 0xf0cf3a, plant()),
  def(B.FLOWER_BLUE, 'flower_blue', 'Skybell', 0x5a8ff0, plant()),
  def(B.FERN, 'fern', 'Fern', 0x3f8f4a, plant({ drop: null })),
  def(B.DEAD_BUSH, 'dead_bush', 'Dry Bramble', 0x8a6f4a, plant({ drop: 'stick' })),
  def(B.REEDS, 'reeds', 'Reeds', 0x8fae5a, plant()),
  def(B.MUSHROOM_RED, 'mushroom_red', 'Redcap', 0xd0483f, plant()),
  def(B.GLOWSHROOM, 'glowshroom', 'Glowshroom', 0x6fe0d0, plant({ emissive: 7 })),
  def(B.BERRY_BUSH, 'berry_bush', 'Berry Bush', 0x3f7f3a, plant({ replaceable: false, hardness: 0.3, interact: 'harvest', drop: 'berries' })),
  def(B.SUNLEAF, 'sunleaf', 'Sunleaf', 0x9fd85a, plant({ interact: 'harvest' })),
  def(B.FLAX, 'flax', 'Flax', 0xb0c0f0, plant({ interact: 'harvest' })),
  def(B.WHEAT, 'wheat', 'Wheat', 0xe0c060, plant({ interact: 'harvest' })),
  def(B.PUMPKIN, 'pumpkin', 'Gourd', 0xe0862a, { hardness: 0.6, tool: 'axe', sound: 'wood', colorTop: 0xc9741f }),
  def(B.FLOWER_WHITE, 'flower_white', 'Snowdrop', 0xf0f0f0, plant()),
  def(B.SEAWEED, 'seaweed', 'Seaweed', 0x2f7f5a, plant({ drop: null })),
  def(B.SNOW_TUFT, 'snow_tuft', 'Frosted Tuft', 0xdfeaf0, plant({ drop: null })),
  def(B.THORNBUSH, 'thornbush', 'Thornbush', 0x5a6f3a, plant({ contactDamage: 6, replaceable: false, hardness: 0.3, drop: 'stick' })),
  def(B.FIREBLOOM, 'firebloom', 'Firebloom', 0xff7a2a, plant({ emissive: 5, interact: 'harvest' })),
  def(B.FROSTCAP, 'frostcap', 'Frostcap', 0xa0e0ff, plant({ emissive: 3, interact: 'harvest' })),
  def(B.MOONPETAL, 'moonpetal', 'Moonpetal', 0xd0c0ff, plant({ emissive: 6, interact: 'harvest' })),
  def(B.DRY_TUFT, 'dry_tuft', 'Dry Tuft', 0xc9b458, plant({ drop: null })),
  def(B.BROADLEAF, 'broadleaf', 'Broadleaf', 0x2f9a4a, plant({ drop: null })),
  def(B.SPORE_BLOOM, 'spore_bloom', 'Spore Bloom', 0xd08ae0, plant({ emissive: 4, interact: 'harvest' })),

  def(B.PLANKS_OAK, 'planks_oak', 'Oak Planks', 0xb58a55, wood(1.4)),
  def(B.PLANKS_PINE, 'planks_pine', 'Pine Planks', 0x8a6540, wood(1.4)),
  def(B.PLANKS_DARK, 'planks_dark', 'Dark Planks', 0x4f3626, wood(1.4)),
  def(B.STONE_BRICKS, 'stone_bricks', 'Stone Bricks', 0x8c8f96, { ...stone(3), variance: 0.12 }),
  def(B.MOSSY_BRICKS, 'mossy_bricks', 'Mossy Bricks', 0x768a6e, { ...stone(3), variance: 0.14 }),
  def(B.COBBLESTONE, 'cobblestone', 'Cobblestone', 0x7c7f86, { ...stone(2.6), variance: 0.2 }),
  def(B.SANDSTONE_BRICKS, 'sandstone_bricks', 'Sandstone Bricks', 0xd4b878, { ...stone(2.4), variance: 0.1 }),
  def(B.CLAY_BRICKS, 'clay_bricks', 'Clay Bricks', 0xa8563f, { ...stone(2.6), variance: 0.12 }),
  def(B.THATCH, 'thatch', 'Thatch', 0xcfae5a, { hardness: 0.6, tool: 'sickle', sound: 'grass', variance: 0.14 }),
  def(B.ROOF_RED, 'roof_red', 'Red Shingles', 0xb5483a, { ...stone(1.6), variance: 0.1 }),
  def(B.ROOF_BLUE, 'roof_blue', 'Blue Shingles', 0x3f5f9a, { ...stone(1.6), variance: 0.1 }),
  def(B.GLASS, 'glass', 'Glass', 0xcfeaf5, { opaque: false, translucent: true, hardness: 0.4, sound: 'glass', variance: 0 }),
  def(B.CLOTH_WHITE, 'cloth_white', 'White Cloth', 0xeeeeee, { hardness: 0.5, sound: 'cloth' }),
  def(B.CLOTH_RED, 'cloth_red', 'Red Cloth', 0xc23b3b, { hardness: 0.5, sound: 'cloth' }),
  def(B.CLOTH_BLUE, 'cloth_blue', 'Blue Cloth', 0x3b5fc2, { hardness: 0.5, sound: 'cloth' }),
  def(B.CLOTH_YELLOW, 'cloth_yellow', 'Yellow Cloth', 0xe0c040, { hardness: 0.5, sound: 'cloth' }),
  def(B.IRON_BLOCK, 'iron_block', 'Iron Plating', 0xb8bcc4, { ...stone(5, 1), sound: 'metal' }),
  def(B.GOLD_BLOCK, 'gold_block', 'Gold Plating', 0xf0c23c, { ...stone(4, 2), sound: 'metal' }),
  def(B.DARK_BRICKS, 'dark_bricks', 'Dark Bricks', 0x3f3b4a, { ...stone(4, 1), variance: 0.12 }),
  def(B.CRACKED_BRICKS, 'cracked_bricks', 'Cracked Bricks', 0x6f6a72, { ...stone(1.5), variance: 0.22 }),
  def(B.MARBLE, 'marble', 'Marble', 0xe8e6e0, { ...stone(3, 1), variance: 0.04 }),
  def(B.ROOF_GREEN, 'roof_green', 'Green Shingles', 0x3f7f5a, { ...stone(1.6), variance: 0.1 }),
  def(B.BASALT_BRICKS, 'basalt_bricks', 'Basalt Bricks', 0x34333c, { ...stone(4, 1), variance: 0.1 }),
  def(B.ICE_BRICKS, 'ice_bricks', 'Ice Bricks', 0xb5e0f5, { ...stone(1.5), sound: 'glass', friction: 0.3 }),
  def(B.BONE_BLOCK, 'bone_block', 'Bone Block', 0xe0dccb, stone(2)),
  def(B.HAY_BALE, 'hay_bale', 'Hay Bale', 0xd9b84a, { hardness: 0.5, tool: 'sickle', sound: 'grass', variance: 0.12 }),
  def(B.CRATE, 'crate', 'Crate', 0xa07a45, { ...wood(0.6), interact: 'crate', drop: null, variance: 0.1 }),
  def(B.BOOKSHELF, 'bookshelf', 'Bookshelf', 0x7a5536, { ...wood(1.2), variance: 0.2 }),
  def(B.COPPER_BLOCK, 'copper_block', 'Copper Plating', 0xc27a4a, { ...stone(4), sound: 'metal' }),
  def(B.STARMETAL_BLOCK, 'starmetal_block', 'Starmetal Plating', 0x5ad1e6, { ...stone(6, 3), sound: 'metal', emissive: 3 }),
  def(B.LADDER, 'ladder', 'Ladder', 0xa8834f, plant({ climbable: true, replaceable: false, hardness: 0.4, tool: 'axe', sound: 'wood', tags: [] })),

  def(B.TORCH, 'torch', 'Torch', 0xffc85a, plant({ emissive: 13, replaceable: false, hardness: 0.05, tool: 'none', sound: 'wood', tags: ['light'] })),
  def(B.LANTERN, 'lantern', 'Lantern', 0xffd98a, { hardness: 0.6, sound: 'metal', emissive: 14, tags: ['light'] }),
  def(B.CAMPFIRE, 'campfire', 'Campfire', 0xff8a3a, station('campfire', { emissive: 12, contactDamage: 3, hardness: 0.6, tags: ['station', 'light'] })),
  def(B.WORKBENCH, 'workbench', 'Workbench', 0x9a6f40, station('workbench', { colorTop: 0xc29a62 })),
  def(B.FORGE, 'forge', 'Forge', 0x5a5560, station('forge', { emissive: 6, tool: 'pick', sound: 'stone', colorTop: 0xff7a2a })),
  def(B.ALCHEMY_TABLE, 'alchemy_table', 'Alchemy Table', 0x6a4f8a, station('alchemy', { colorTop: 0x9fe0c0 })),
  def(B.COOKING_POT, 'cooking_pot', 'Cooking Pot', 0x4a4a52, station('cooking', { sound: 'metal', tool: 'pick', colorTop: 0xc9a05a })),
  def(B.CHEST, 'chest', 'Chest', 0x8a5a2b, station('chest', { colorTop: 0xa8723a })),
  def(B.BED, 'bed', 'Bedroll', 0xc23b3b, station('bed', { sound: 'cloth', hardness: 0.5, colorTop: 0xe8e0d0 })),
  def(B.WAYSTONE, 'waystone', 'Waystone', 0x5f7f9a, { hardness: Infinity, emissive: 10, interact: 'waystone', colorTop: 0x6fe0ff, drop: null, tags: ['station', 'light'] }),
  def(B.HEARTHSTONE, 'hearthstone', 'Hearthstone', 0x8a5a4a, station('hearth', { emissive: 10, tool: 'pick', sound: 'stone', colorTop: 0xffa24a })),
  def(B.QUEST_BOARD, 'quest_board', 'Notice Board', 0x9a7a4a, { hardness: Infinity, sound: 'wood', interact: 'questboard', colorTop: 0xe8dcb8, drop: null, tags: ['station'] }),
  def(B.SHRINE, 'shrine', 'Shrine', 0xf5e6a0, { hardness: Infinity, emissive: 8, interact: 'shrine', drop: null, tags: ['station', 'light'] }),
  def(B.SEALED_DOOR, 'sealed_door', 'Sealed Door', 0x4a3f6a, { hardness: Infinity, emissive: 3, interact: 'sealed_door', drop: null, sound: 'metal' }),
  def(B.TREASURE_CHEST, 'treasure_chest', 'Treasure Chest', 0xd9a23a, { hardness: Infinity, emissive: 3, interact: 'treasure', drop: null, sound: 'wood', colorTop: 0xf0c85a }),
  def(B.TREASURE_CHEST_OPEN, 'treasure_chest_open', 'Opened Chest', 0x7a5a2b, { ...wood(1), colorTop: 0x3a2a1a, drop: null }),
  def(B.DOOR_CLOSED, 'door_closed', 'Door', 0x7a5536, { ...wood(1.2), interact: 'door', variance: 0.1 }),
  def(B.DOOR_OPEN, 'door_open', 'Open Door', 0x7a5536, plant({ replaceable: false, hardness: 1.2, tool: 'axe', sound: 'wood', interact: 'door', drop: 'door_closed', tags: [] })),
  def(B.SPIKES, 'spikes', 'Spikes', 0x9a9aa5, plant({ replaceable: false, hardness: 1.5, tool: 'pick', sound: 'metal', contactDamage: 14, tags: ['trap'] })),
  def(B.CRYSTAL_LAMP, 'crystal_lamp', 'Crystal Lamp', 0x9fe0ff, { hardness: 0.8, sound: 'crystal', emissive: 13, tags: ['light'] }),
  def(B.BRAZIER, 'brazier', 'Brazier', 0x5a5560, { hardness: 1.5, tool: 'pick', sound: 'metal', emissive: 13, colorTop: 0xff9a3a, contactDamage: 3, tags: ['light'] }),
  def(B.RUNE_STONE, 'rune_stone', 'Rune Stone', 0x6a7a9a, { hardness: Infinity, emissive: 4, interact: 'rune', drop: null }),
  def(B.RIFT_PORTAL, 'rift_portal', 'Rift', 0xb04aff, plant({ replaceable: false, hardness: Infinity, emissive: 12, interact: 'rift', drop: null, sound: 'crystal', tags: ['light'] })),
  def(B.LOOM, 'loom', 'Loom', 0xb58a55, station('loom', { colorTop: 0xeeeeee })),
  def(B.ANVIL, 'anvil', 'Anvil', 0x55555f, station('anvil', { sound: 'metal', tool: 'pick' })),
  def(B.STABLE, 'stable', 'Companion Roost', 0xc9a05a, station('stable', { colorTop: 0xd9b84a })),
  def(B.SIGN, 'sign', 'Signpost', 0xb58a55, plant({ replaceable: false, hardness: 0.4, tool: 'axe', sound: 'wood', interact: 'sign', tags: [] })),
  def(B.BOSS_ALTAR, 'boss_altar', 'Warden Altar', 0x8a2a3a, { hardness: Infinity, emissive: 9, interact: 'boss_altar', drop: null, colorTop: 0xff5a6a }),
  def(B.BEACON, 'beacon', 'Emberlight Beacon', 0x7a6a4a, { hardness: Infinity, emissive: 15, interact: 'beacon', drop: null, colorTop: 0xffd24a, tags: ['light'] }),

  def(B.BEACON_UNLIT, 'beacon_unlit', 'Cold Beacon', 0x5a5248, { hardness: Infinity, interact: 'beacon', drop: null, colorTop: 0x3a3630 }),

  def(B.PEBBLES, 'pebbles', 'Pebbles', 0x8f8a84, plant({ drop: null, sound: 'gravel', tags: ['decor'] })),
  def(B.CLOVER, 'clover', 'Clover', 0x4fa84a, plant({ drop: null })),
  def(B.CATTAIL, 'cattail', 'Cattail', 0x7a9a4a, plant({ drop: null })),
  def(B.LAVENDER, 'lavender', 'Duskspike', 0x8a6fd0, plant({ drop: null })),
  def(B.DAWNCUP, 'dawncup', 'Dawncup', 0xf08a6a, plant({ drop: null })),
  def(B.HEATHER, 'heather', 'Heather', 0xc07aa8, plant({ drop: null })),
  def(B.HANGING_MOSS, 'hanging_moss', 'Hanging Moss', 0x5f8a4a, plant({ drop: null })),
  def(B.ICICLE, 'icicle', 'Icicle', 0xcfeaf8, plant({ drop: null, sound: 'glass', tags: ['decor'] })),
  def(B.LILY_PAD, 'lily_pad', 'Lily Pad', 0x4f9f4a, plant({ drop: null })),
  def(B.FALLEN_LEAVES, 'fallen_leaves', 'Fallen Leaves', 0xc9792b, plant({ drop: null, sound: 'leaves', tags: ['decor'] })),
  def(B.TWIGS, 'twigs', 'Twigs', 0x6e4a2b, plant({ drop: 'stick', sound: 'wood', tags: ['decor'] })),
  def(B.SMALL_ROCK, 'small_rock', 'Loose Rock', 0x8a8f98, plant({ drop: 'stone', sound: 'stone', tags: ['decor'] })),
  def(B.SHELL, 'shell', 'Shell', 0xf2dcc8, plant({ drop: null, sound: 'stone', tags: ['decor'] })),
  def(B.BONES, 'bones', 'Old Bones', 0xe0dccb, plant({ drop: 'bone', sound: 'stone', tags: ['decor'] })),
  def(B.CORAL_FAN, 'coral_fan', 'Coral Fan', 0xf07a9a, plant({ drop: null })),
  def(B.SUNSPIRE, 'sunspire', 'Sunspire', 0xf0c83a, plant({ drop: null })),
  def(B.STALAGMITE, 'stalagmite', 'Stalagmite', 0x7c7f86, plant({ drop: null, sound: 'stone', replaceable: false, hardness: 0.6, tool: 'pick', tags: ['decor'] })),
  def(B.EMBER_VENT, 'ember_vent', 'Ember Vent', 0xff7a2a, plant({ drop: null, sound: 'lava', emissive: 7, contactDamage: 4, replaceable: false, hardness: Infinity, tool: 'none', tags: ['decor', 'light'] })),
  def(B.CRYSTAL_CLUSTER, 'crystal_cluster', 'Crystal Cluster', 0x9fd6ff, plant({ drop: 'crystal_shard', sound: 'crystal', emissive: 6, replaceable: false, hardness: 0.8, tool: 'pick', tags: ['decor', 'light'] })),
  def(B.GLOW_MOSS, 'glow_moss', 'Glow Moss', 0x6fe0b0, plant({ drop: null, emissive: 4 })),

  // Reserved id ranges for later additions: 178-199 world and structure blocks, 200-254 player building blocks.

  def(B.BARRIER, 'barrier', 'Barrier', 0xff00ff, { shape: 'none', opaque: false, hardness: Infinity, drop: null, sound: 'none' }),
];

const UNKNOWN: BlockDef = def(-1, 'unknown', 'Unknown', 0xff00ff, { hardness: Infinity, drop: null });

/** Block definition by numeric id. Unregistered ids resolve to a solid magenta "unknown" block. */
export const BLOCK_BY_ID: BlockDef[] = [];
const BLOCK_BY_KEY = new Map<string, BlockDef>();

// Hot-path lookup tables indexed by block id.
export const BLOCK_SOLID = new Uint8Array(256);
export const BLOCK_OPAQUE = new Uint8Array(256);
export const BLOCK_LIQUID = new Uint8Array(256);
export const BLOCK_CLIMBABLE = new Uint8Array(256);
export const BLOCK_REPLACEABLE = new Uint8Array(256);
export const BLOCK_EMISSIVE = new Uint8Array(256);
/** 0 none, 1 cube, 2 cross, 3 liquid */
export const BLOCK_SHAPE = new Uint8Array(256);
export const SHAPE_NONE = 0;
export const SHAPE_CUBE = 1;
export const SHAPE_CROSS = 2;
export const SHAPE_LIQUID = 3;

const SHAPE_CODE: Record<BlockShape, number> = { none: SHAPE_NONE, cube: SHAPE_CUBE, cross: SHAPE_CROSS, liquid: SHAPE_LIQUID };

/** Register (or override) a block definition and refresh the lookup tables. Used at startup and by mods. */
export function registerBlock(d: BlockDef): void {
  if (d.id < 0 || d.id > 255 || !Number.isInteger(d.id)) throw new Error(`block "${d.key}" has invalid id ${d.id}`);
  const prev = BLOCK_BY_ID[d.id];
  if (prev && prev !== UNKNOWN) BLOCK_BY_KEY.delete(prev.key);
  BLOCK_BY_ID[d.id] = d;
  BLOCK_BY_KEY.set(d.key, d);
  BLOCK_SOLID[d.id] = d.solid ? 1 : 0;
  BLOCK_OPAQUE[d.id] = d.opaque ? 1 : 0;
  BLOCK_LIQUID[d.id] = d.liquid ? 1 : 0;
  BLOCK_CLIMBABLE[d.id] = d.climbable ? 1 : 0;
  BLOCK_REPLACEABLE[d.id] = d.replaceable ? 1 : 0;
  BLOCK_EMISSIVE[d.id] = d.emissive;
  BLOCK_SHAPE[d.id] = SHAPE_CODE[d.shape];
}

for (let i = 0; i < 256; i++) {
  BLOCK_BY_ID[i] = UNKNOWN;
  BLOCK_SOLID[i] = 1;
  BLOCK_OPAQUE[i] = 1;
  BLOCK_SHAPE[i] = SHAPE_CUBE;
}
for (const d of BLOCK_DEFS) registerBlock(d);

export const blockDef = (id: number): BlockDef => BLOCK_BY_ID[id & 255] as BlockDef;
export const blockByKey = (key: string): BlockDef | undefined => BLOCK_BY_KEY.get(key);
export const isSolid = (id: number): boolean => BLOCK_SOLID[id] === 1;
export const isOpaque = (id: number): boolean => BLOCK_OPAQUE[id] === 1;
export const isLiquid = (id: number): boolean => BLOCK_LIQUID[id] === 1;
