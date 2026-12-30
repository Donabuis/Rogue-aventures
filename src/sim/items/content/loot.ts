import type { CreatureFamily } from '../../creatures/types';
import type { LootEntry, LootTableDef, Rarity } from '../types';
import { recipeScrollKey } from './items';
import { RECIPES } from './recipes';
import { UNIQUE_ITEMS } from './uniques';

/**
 * Loot tables.
 *
 * Every creature rolls 'creature:<family>' (named by its CreatureDef.loot); elites, champions and
 * bosses also roll 'creature:<rank>', and all of their gold is multiplied by RANK_MUL[rank].loot. Chests roll 'chest:common' / 'chest:rare' / 'chest:epic' and
 * crates roll 'crate'. The small helper tables at the bottom ('herbs', 'gems', 'cores', 'treats',
 * 'elixirs', 'recipes', 'uniques') are shared through 'table:<key>' entries.
 *
 * Entry forms (see LootEntry): an item key; 'gold' (min/max are multiples of the level's goldDrop);
 * 'gear:<slot | weaponType | weapon | armor | accessory | any>'; 'tier:ingot', 'tier:health_potion'
 * and 'tier:mana_potion' (the variant that fits the level); 'table:<key>'; and 'nothing'.
 */

const sure = (item: string, min = 1, max = min, minRarity?: Rarity): LootEntry => ({ item, min, max, ...(minRarity ? { minRarity } : {}) });
const maybe = (item: string, chance: number, min = 1, max = min, minRarity?: Rarity): LootEntry => ({ item, chance, min, max, ...(minRarity ? { minRarity } : {}) });
const pick = (item: string, weight: number, min = 1, max = min, minRarity?: Rarity): LootEntry => ({ item, weight, min, max, ...(minRarity ? { minRarity } : {}) });

/** One bonus roll every ordinary creature gets: usually nothing, sometimes a potion or a piece of gear. */
const BONUS_POOL: LootEntry[] = [
  pick('nothing', 70), pick('gear:any', 9), pick('tier:health_potion', 6), pick('tier:mana_potion', 3), pick('table:treats', 4), pick('table:herbs', 4),
];

const family = (key: CreatureFamily, always: LootEntry[], goldChance = 0.6): LootTableDef => ({
  key: `creature:${key}`, always: [maybe('gold', goldChance, 0.6, 1.4), ...always], pool: BONUS_POOL, rolls: 1,
});

const FAMILY_TABLES: LootTableDef[] = [
  family('beast', [maybe('hide', 0.6, 1, 2), maybe('raw_meat', 0.55, 1, 2), maybe('fang', 0.3), maybe('bone', 0.25)]),
  family('bird', [maybe('feather', 0.7, 1, 3), maybe('raw_meat', 0.3), maybe('seed_mix', 0.2, 1, 2), maybe('bone', 0.1)]),
  family('insect', [maybe('chitin', 0.6, 1, 2), maybe('silk', 0.3, 1, 2), maybe('venom_sac', 0.2), maybe('honeycomb', 0.15)]),
  family('reptile', [maybe('scale', 0.6, 1, 2), maybe('raw_meat', 0.3), maybe('fang', 0.25), maybe('venom_sac', 0.15)]),
  family('aquatic', [maybe('raw_fish', 0.65, 1, 2), maybe('scale', 0.35), maybe('slime_gel', 0.2), maybe('rough_gem', 0.03)]),
  family('plant', [maybe('sap', 0.55, 1, 2), maybe('stick', 0.3, 1, 3), maybe('sweetroot', 0.3), maybe('seed_mix', 0.25), maybe('table:herbs', 0.3)]),
  family('undead', [maybe('bone', 0.7, 1, 3), maybe('cloth', 0.2), maybe('spirit_essence', 0.2), maybe('table:gems', 0.04)], 0.7),
  family('elemental', [maybe('table:cores', 0.5), maybe('crystal_shard', 0.35), maybe('aether_crystal', 0.1)], 0.4),
  family('construct', [maybe('crystal_shard', 0.4), maybe('tier:ingot', 0.35), maybe('coal', 0.3, 1, 3), maybe('rough_gem', 0.08)], 0.5),
  family('humanoid', [maybe('cloth', 0.25), maybe('leather', 0.2), maybe('travel_ration', 0.2), maybe('tier:health_potion', 0.15), maybe('torch', 0.15, 1, 3), maybe('gear:any', 0.06)], 0.9),
  family('spirit', [maybe('spirit_essence', 0.65), maybe('moonpetal', 0.2), maybe('crystal_shard', 0.15)], 0.3),
  family('aberration', [maybe('slime_gel', 0.6, 1, 2), maybe('spore', 0.45, 1, 2), maybe('glowcap', 0.25), maybe('venom_sac', 0.15), maybe('spirit_essence', 0.1)], 0.5),
  family('drake', [maybe('drake_scale', 0.7, 1, 2), maybe('fang', 0.4, 1, 2), maybe('raw_meat', 0.4, 1, 2), maybe('ember_core', 0.3), maybe('rough_gem', 0.1)], 0.9),
];

const RANK_TABLES: LootTableDef[] = [
  {
    key: 'creature:elite',
    always: [sure('gold', 1, 2), maybe('gear:any', 0.55, 1, 1, 'uncommon'), maybe('tier:health_potion', 0.4), maybe('table:gems', 0.15), maybe('table:recipes', 0.03)],
  },
  {
    key: 'creature:champion',
    always: [
      sure('gold', 1.5, 2.5), sure('gear:any', 1, 1, 'rare'), maybe('gear:any', 0.5, 1, 1, 'uncommon'), maybe('table:uniques', 0.06),
      maybe('tier:ingot', 0.6, 1, 3), maybe('table:gems', 0.4), maybe('table:elixirs', 0.3), maybe('table:recipes', 0.1),
    ],
  },
  {
    key: 'creature:boss',
    always: [
      sure('gold', 2, 3), sure('gear:any', 2, 2, 'epic'), sure('gear:any', 1, 2, 'rare'), maybe('table:uniques', 0.3),
      sure('tier:ingot', 3, 6), sure('table:gems', 2, 3), sure('tier:health_potion', 2, 3), maybe('table:elixirs', 0.6, 1, 2), maybe('table:recipes', 0.5),
    ],
  },
];

const CONTAINER_TABLES: LootTableDef[] = [
  {
    key: 'chest:common', always: [sure('gold', 2, 4)], rolls: [2, 3],
    pool: [
      pick('tier:health_potion', 10, 1, 2), pick('tier:mana_potion', 6, 1, 2), pick('travel_ration', 8, 1, 3), pick('torch', 8, 3, 6),
      pick('tier:ingot', 8, 1, 2), pick('table:herbs', 8, 2, 3), pick('table:treats', 5, 1, 2), pick('gear:any', 9), pick('bandage', 5, 1, 3),
      pick('recall_scroll', 2), pick('table:gems', 2),
    ],
  },
  {
    key: 'chest:rare', always: [sure('gold', 5, 8), sure('gear:any', 1, 1, 'uncommon')], rolls: [3, 4],
    pool: [
      pick('tier:health_potion', 9, 2, 3), pick('tier:mana_potion', 6, 2, 3), pick('tier:ingot', 9, 2, 4), pick('table:gems', 7), pick('table:herbs', 6, 3, 5),
      pick('gear:any', 8, 1, 1, 'rare'), pick('gear:accessory', 4, 1, 1, 'uncommon'), pick('table:elixirs', 6, 1, 2), pick('recall_scroll', 4, 1, 2),
      pick('table:recipes', 4), pick('table:cores', 3),
    ],
  },
  {
    key: 'chest:epic', always: [sure('gold', 12, 18), sure('gear:any', 1, 1, 'rare'), maybe('gear:any', 0.5, 1, 1, 'epic'), sure('table:gems', 1, 2)], rolls: [4, 5],
    pool: [
      pick('tier:health_potion', 7, 3, 4), pick('tier:mana_potion', 5, 3, 4), pick('tier:ingot', 9, 3, 6), pick('polished_gem', 6, 1, 2),
      pick('gear:any', 8, 1, 1, 'epic'), pick('gear:accessory', 5, 1, 1, 'rare'), pick('table:elixirs', 7, 2, 3), pick('table:recipes', 7),
      pick('table:cores', 4, 1, 2), pick('recall_scroll', 3, 2, 3), pick('longtable_feast', 2),
    ],
  },
  {
    key: 'crate', always: [maybe('gold', 0.5, 0.3, 0.8)], rolls: [1, 2],
    pool: [
      pick('nothing', 12), pick('stick', 10, 2, 5), pick('torch', 9, 1, 3), pick('coal', 8, 1, 3), pick('travel_ration', 7), pick('grain', 7, 1, 3),
      pick('berries', 6, 2, 4), pick('cloth', 6, 1, 2), pick('leather', 4), pick('flint', 5, 1, 2), pick('bandage', 4), pick('tier:health_potion', 4),
      pick('sweetroot', 4, 1, 2), pick('tier:ingot', 2), pick('paper', 3, 1, 3),
    ],
  },
];

const SHARED_TABLES: LootTableDef[] = [
  { key: 'herbs', rolls: 1, pool: [pick('sunleaf', 10), pick('firebloom', 4), pick('frostcap', 4), pick('moonpetal', 3), pick('spore_bloom', 3), pick('glowcap', 3)] },
  { key: 'gems', rolls: 1, pool: [pick('rough_gem', 10), pick('crystal_shard', 6), pick('aether_crystal', 4), pick('polished_gem', 2)] },
  { key: 'cores', rolls: 1, pool: [pick('ember_core', 1), pick('frost_core', 1), pick('storm_core', 1)] },
  { key: 'treats', rolls: 1, pool: [pick('berries', 6, 1, 3), pick('seed_mix', 4, 1, 2), pick('honeycomb', 3), pick('sweetroot', 3), pick('raw_meat', 3), pick('bone', 3)] },
  { key: 'elixirs', rolls: 1, pool: [pick('swiftness_draught', 4), pick('ironbark_tonic', 4), pick('regrowth_draught', 5), pick('sunleaf_salve', 5), pick('rejuvenation_draught', 3), pick('veil_phial', 2), pick('aegis_phial', 2)] },
  { key: 'recipes', rolls: 1, pool: RECIPES.filter((r) => r.locked).map((r) => pick(recipeScrollKey(r.key), 1)) },
  { key: 'uniques', rolls: 1, pool: UNIQUE_ITEMS.map((d) => pick(d.key, 1)) },
];

export const LOOT_TABLES: LootTableDef[] = [...FAMILY_TABLES, ...RANK_TABLES, ...CONTAINER_TABLES, ...SHARED_TABLES];
