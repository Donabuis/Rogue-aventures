import { B } from '../../../content/blocks';
import { Bi } from '../biomes';
import type { PoiType } from '../types';

export type RoofKind = 'gable' | 'steep' | 'flat' | 'cone' | 'cap';

/** How one biome builds its settlements. */
export interface Style {
  shape: 'rect' | 'round';
  wall: number;
  /** Lowest course of the walls. */
  base: number;
  /** Corner posts of rectangular buildings. */
  post: number;
  floor: number;
  roof: number;
  /** A second roof colour used by every other building, or 0. */
  roofAlt: number;
  roofKind: RoofKind;
  /** Wall height above the floor. */
  wallH: number;
  /** Window block; B.AIR leaves windows open. */
  glass: number;
  lamp: number;
  plaza: number;
  /** Masonry for wells, plinths and steps. */
  stone: number;
  /** Floors are raised this many blocks on posts. */
  stilt: number;
  /** Cloth awnings over doors, or 0. */
  awning: number;
  /** Material banked against the walls and laid on roofs, or 0. */
  bank: number;
  /** Accent block on ridge ends and parapet corners, or 0. */
  trim: number;
}

const base: Style = {
  shape: 'rect', wall: B.PLANKS_OAK, base: B.COBBLESTONE, post: B.OAK_LOG, floor: B.PLANKS_OAK, roof: B.THATCH, roofAlt: 0,
  roofKind: 'gable', wallH: 3, glass: B.GLASS, lamp: B.LANTERN, plaza: B.COBBLESTONE, stone: B.COBBLESTONE, stilt: 0, awning: 0,
  bank: 0, trim: 0,
};

const STYLES: Record<number, Style> = {
  [Bi.MEADOW]: base,
  [Bi.FOREST]: { ...base, wall: B.PLANKS_DARK, base: B.OAK_LOG, roof: B.ROOF_GREEN, floor: B.PLANKS_DARK, stone: B.MOSSY_BRICKS },
  [Bi.PINEWOOD]: {
    ...base, wall: B.PLANKS_PINE, base: B.STONE_BRICKS, post: B.PINE_LOG, floor: B.PLANKS_PINE, roof: B.PLANKS_DARK, roofKind: 'steep',
    stone: B.STONE_BRICKS,
  },
  [Bi.TUNDRA]: {
    ...base, wall: B.STONE_BRICKS, base: B.STONE_BRICKS, post: B.PINE_LOG, floor: B.PLANKS_PINE, roof: B.ROOF_BLUE, roofKind: 'steep',
    stone: B.STONE_BRICKS, bank: B.PACKED_SNOW,
  },
  [Bi.ALPINE]: {
    ...base, wall: B.STONE_BRICKS, base: B.COBBLESTONE, post: B.STONE_BRICKS, floor: B.PLANKS_PINE, roof: B.ROOF_RED, roofKind: 'steep',
    plaza: B.STONE_BRICKS, stone: B.STONE_BRICKS,
  },
  [Bi.DESERT]: {
    ...base, wall: B.SANDSTONE_BRICKS, base: B.SANDSTONE_BRICKS, post: B.SANDSTONE, floor: B.SANDSTONE, roof: B.SANDSTONE_BRICKS,
    roofKind: 'flat', glass: B.AIR, plaza: B.SANDSTONE_BRICKS, stone: B.SANDSTONE_BRICKS, awning: B.CLOTH_RED, trim: B.SANDSTONE,
  },
  [Bi.SAVANNA]: {
    ...base, shape: 'round', wall: B.CLAY_BRICKS, base: B.CLAY_BRICKS, floor: B.CLAY_BRICKS, roof: B.THATCH, roofKind: 'cone',
    glass: B.AIR, plaza: B.CLAY_BRICKS, stone: B.CLAY_BRICKS,
  },
  [Bi.JUNGLE]: {
    ...base, wall: B.PALM_LOG, base: B.JUNGLE_LOG, post: B.JUNGLE_LOG, roof: B.THATCH, roofKind: 'steep', wallH: 4, glass: B.AIR,
    plaza: B.MOSSY_BRICKS, stone: B.MOSSY_BRICKS, stilt: 1,
  },
  [Bi.BOG]: {
    ...base, wall: B.PLANKS_DARK, base: B.PLANKS_DARK, post: B.DEAD_LOG, floor: B.PLANKS_DARK, plaza: B.PLANKS_DARK,
    stone: B.MOSSY_BRICKS, stilt: 2,
  },
  [Bi.ASHLANDS]: {
    ...base, wall: B.BASALT_BRICKS, base: B.BASALT_BRICKS, post: B.COPPER_BLOCK, floor: B.DARK_BRICKS, roof: B.DARK_BRICKS,
    roofKind: 'flat', plaza: B.BASALT_BRICKS, stone: B.BASALT_BRICKS, trim: B.COPPER_BLOCK,
  },
  [Bi.SPOREWOOD]: {
    ...base, shape: 'round', wall: B.SHROOM_STEM, base: B.SHROOM_STEM, roof: B.SHROOM_CAP_RED, roofAlt: B.SHROOM_CAP_BLUE,
    roofKind: 'cap', wallH: 4, plaza: B.MOSSY_BRICKS, stone: B.MOSSY_BRICKS,
  },
  [Bi.SHARDLANDS]: {
    ...base, wall: B.MARBLE, base: B.MARBLE, post: B.CRYSTAL_VIOLET, floor: B.MARBLE, roof: B.ROOF_BLUE, lamp: B.CRYSTAL_LAMP,
    plaza: B.MARBLE, stone: B.MARBLE, trim: B.CRYSTAL_BLUE,
  },
};

export const styleOf = (biome: number): Style => STYLES[biome] ?? base;

/** Masonry of dungeons, ruins and lairs. */
export interface Masonry {
  wall: number;
  floor: number;
  /** Weathered variant mixed into walls and floors. */
  worn: number;
  light: number;
  /** Rough natural rock for menhirs and boulders. */
  rock: number;
}

const stone: Masonry = { wall: B.STONE_BRICKS, floor: B.STONE_BRICKS, worn: B.CRACKED_BRICKS, light: B.TORCH, rock: B.COBBLESTONE };

const MASONRY: Record<number, Masonry> = {
  [Bi.MEADOW]: { ...stone, worn: B.MOSSY_BRICKS },
  [Bi.FOREST]: { ...stone, wall: B.MOSSY_BRICKS, worn: B.STONE_BRICKS, rock: B.MOSSY_BRICKS },
  [Bi.PINEWOOD]: stone,
  [Bi.TUNDRA]: { ...stone, wall: B.ICE_BRICKS, worn: B.STONE_BRICKS, light: B.CRYSTAL_LAMP },
  [Bi.ALPINE]: stone,
  [Bi.DESERT]: { ...stone, wall: B.SANDSTONE_BRICKS, floor: B.SANDSTONE_BRICKS, worn: B.CRACKED_BRICKS, rock: B.SANDSTONE_BRICKS },
  [Bi.SAVANNA]: { ...stone, wall: B.CLAY_BRICKS, floor: B.CLAY_BRICKS },
  [Bi.JUNGLE]: { ...stone, wall: B.MOSSY_BRICKS, floor: B.MOSSY_BRICKS, rock: B.MOSSY_BRICKS },
  [Bi.BOG]: { ...stone, wall: B.MOSSY_BRICKS, rock: B.MOSSY_BRICKS },
  [Bi.ASHLANDS]: { ...stone, wall: B.BASALT_BRICKS, floor: B.BASALT_BRICKS, worn: B.DARK_BRICKS, light: B.BRAZIER, rock: B.BASALT_BRICKS },
  [Bi.SPOREWOOD]: { ...stone, wall: B.MOSSY_BRICKS, worn: B.CRACKED_BRICKS, light: B.CRYSTAL_LAMP, rock: B.MOSSY_BRICKS },
  [Bi.SHARDLANDS]: { ...stone, wall: B.DARK_BRICKS, floor: B.DARK_BRICKS, worn: B.MARBLE, light: B.CRYSTAL_LAMP, rock: B.DARK_BRICKS },
};

export const masonryOf = (biome: number): Masonry => MASONRY[biome] ?? stone;

/** Hostile creatures that hold camps and outdoor ruins, by biome. */
const CAMP_CREATURES: Record<number, readonly string[]> = {
  [Bi.MEADOW]: ['hedgeprowler', 'gloamflit', 'dewblob'],
  [Bi.FOREST]: ['thicketweaver', 'saplurk', 'rootsnout'],
  [Bi.PINEWOOD]: ['needlestalker', 'hollowwalker', 'briarcreep'],
  [Bi.TUNDRA]: ['rimewisp', 'paleclaw'],
  [Bi.ALPINE]: ['rimebrute', 'glacierwyrm', 'cragleaper'],
  [Bi.DESERT]: ['sandskitter', 'dustbound', 'glasswinder'],
  [Bi.SAVANNA]: ['sunprowler', 'reedblade', 'dusttusker'],
  [Bi.JUNGLE]: ['shadepelt', 'vinecoil', 'bulgethroat'],
  [Bi.BOG]: ['mirecroak', 'peatblob', 'mudclaw'],
  [Bi.ASHLANDS]: ['cinderling', 'charhound', 'slagback'],
  [Bi.SPOREWOOD]: ['blightcap', 'gloomweaver', 'violetlasher'],
  [Bi.SHARDLANDS]: ['glasslegs', 'riftling', 'voltmote'],
  [Bi.OCEAN]: ['tideclaw'],
};

/** Creatures that live underground whatever the land above. */
const DEEP_CREATURES = ['dripwing', 'pallidspinner', 'gritblob', 'tunnelmauler'] as const;

/** A creature key for a spawner: `pick` is any non-negative integer. */
export function campCreature(biome: number, pick: number): string {
  const list = CAMP_CREATURES[biome] ?? (CAMP_CREATURES[Bi.MEADOW] as readonly string[]);
  return list[pick % list.length] as string;
}

export function deepCreature(pick: number): string {
  return DEEP_CREATURES[pick % DEEP_CREATURES.length] as string;
}

export type MinorType = Extract<PoiType, 'camp' | 'ruin' | 'shrine' | 'tower' | 'landmark' | 'treasure' | 'mine' | 'grove'>;

export const MINOR_TYPES: readonly MinorType[] = ['camp', 'ruin', 'shrine', 'tower', 'landmark', 'treasure', 'mine', 'grove'];

/** Relative frequency of each minor place per biome, in MINOR_TYPES order. */
const MINOR_WEIGHTS: Record<number, readonly number[]> = {
  [Bi.MEADOW]: [3, 2, 2, 2, 2, 1, 1, 2],
  [Bi.FOREST]: [3, 2, 2, 1, 2, 1, 1, 3],
  [Bi.PINEWOOD]: [3, 2, 1, 2, 2, 1, 3, 1],
  [Bi.TUNDRA]: [2, 2, 2, 2, 3, 2, 1, 0],
  [Bi.ALPINE]: [2, 2, 2, 3, 2, 1, 3, 0],
  [Bi.DESERT]: [3, 4, 2, 2, 2, 2, 1, 0],
  [Bi.SAVANNA]: [4, 2, 1, 2, 3, 1, 1, 1],
  [Bi.JUNGLE]: [3, 4, 2, 1, 1, 2, 1, 2],
  [Bi.BOG]: [2, 3, 2, 1, 2, 3, 0, 1],
  [Bi.ASHLANDS]: [3, 3, 1, 2, 2, 1, 3, 0],
  [Bi.SPOREWOOD]: [2, 2, 3, 1, 2, 1, 1, 4],
  [Bi.SHARDLANDS]: [2, 3, 2, 2, 4, 1, 2, 0],
};

export const minorWeights = (biome: number): readonly number[] => MINOR_WEIGHTS[biome] ?? (MINOR_WEIGHTS[Bi.MEADOW] as readonly number[]);

export type LairKind = 'ring' | 'pit' | 'hall';

/** Which arena a biome's Warden holds: a ring of standing stones, a sunken amphitheatre or a ruined hall. */
export function lairKind(biome: number): LairKind {
  switch (biome) {
    case Bi.DESERT:
    case Bi.JUNGLE:
    case Bi.SHARDLANDS:
    case Bi.BOG:
      return 'pit';
    case Bi.ASHLANDS:
    case Bi.ALPINE:
    case Bi.TUNDRA:
      return 'hall';
    default:
      return 'ring';
  }
}
