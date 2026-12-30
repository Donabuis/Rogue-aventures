import { Registry } from '../core/registry';
import type { AbilityDef, StatusDef } from '../sim/combat/types';
import type { ItemDef, LootTableDef, RecipeDef } from '../sim/items/types';
import type { BoonDef, ClassDef } from '../sim/progression/types';
import type { CreatureDef } from '../sim/creatures/types';
import type { BiomeDef } from '../sim/world/types';

/**
 * Global content registries. Everything here is plain data, registered once at startup by
 * `loadContent()` (src/content/load.ts) and extendable at runtime by JSON content packs.
 * Blocks live in src/content/blocks.ts because chunk data needs numeric ids.
 */
export const biomes = new Registry<BiomeDef>('biomes');
export const abilities = new Registry<AbilityDef>('abilities');
export const statuses = new Registry<StatusDef>('statuses');
export const items = new Registry<ItemDef>('items');
export const lootTables = new Registry<LootTableDef>('lootTables');
export const recipes = new Registry<RecipeDef>('recipes');
export const classes = new Registry<ClassDef>('classes');
export const boons = new Registry<BoonDef>('boons');
export const creatures = new Registry<CreatureDef>('creatures');

export const content = { biomes, abilities, statuses, items, lootTables, recipes, classes, boons, creatures };
export type Content = typeof content;
