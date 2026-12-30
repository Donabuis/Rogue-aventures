import { TIER_COUNT, TIER_INGOT, TIER_KEYS, TOOL_TIER_KEYS, TOOL_TIER_MATERIAL } from '../tiers';
import type { RecipeDef } from '../types';

/**
 * Crafting recipes. Stations: 'hand' (anywhere), 'workbench', 'forge' (smelting), 'anvil' (metal
 * arms, plate and tools), 'alchemy', 'cooking', 'loom' (cloth, leather and light armour).
 *
 * A recipe's key is its output item key; alternative ways to make the same item add a suffix.
 * Gear recipes produce an instance at the crafter's level, capped at the top level of the gear's
 * tier. Locked recipes must be learned from a recipe scroll (`recipe_<recipe key>`).
 */

type Stack = [item: string, count: number];

const out: RecipeDef[] = [];

function recipe(station: string, category: string, tier: number, output: Stack, inputs: Stack[], o: { key?: string; locked?: boolean } = {}): void {
  out.push({
    key: o.key ?? output[0], station, category, tier, output: { item: output[0], count: output[1] },
    inputs: inputs.map(([item, count]) => ({ item, count })), ...(o.locked ? { locked: true } : {}),
  });
}

// ---------------------------------------------------------------- by hand

recipe('hand', 'materials', 0, ['planks_oak', 4], [['oak_log', 1]]);
recipe('hand', 'materials', 0, ['planks_oak', 4], [['birch_log', 1]], { key: 'planks_oak_from_birch' });
recipe('hand', 'materials', 0, ['planks_oak', 4], [['palm_log', 1]], { key: 'planks_oak_from_palm' });
recipe('hand', 'materials', 0, ['planks_pine', 4], [['pine_log', 1]]);
recipe('hand', 'materials', 0, ['planks_dark', 4], [['jungle_log', 1]]);
recipe('hand', 'materials', 0, ['planks_dark', 4], [['dead_log', 1]], { key: 'planks_dark_from_dead' });
recipe('hand', 'materials', 0, ['planks_dark', 4], [['ashen_log', 1]], { key: 'planks_dark_from_ashen' });
recipe('hand', 'materials', 0, ['planks_oak', 1], [['planks_pine', 1]], { key: 'planks_oak_from_pine' });
recipe('hand', 'materials', 0, ['planks_oak', 1], [['planks_dark', 1]], { key: 'planks_oak_from_dark' });
recipe('hand', 'materials', 0, ['stick', 4], [['planks_oak', 1]]);
recipe('hand', 'materials', 0, ['flint', 1], [['gravel', 2]]);
recipe('hand', 'materials', 0, ['grain', 2], [['wheat', 1]]);
recipe('hand', 'materials', 0, ['seed_mix', 2], [['grain', 1], ['berries', 1]]);
recipe('hand', 'materials', 0, ['glowcap', 1], [['glowshroom', 1]]);
recipe('hand', 'building', 0, ['cobblestone', 1], [['stone', 1]]);
recipe('hand', 'lighting', 0, ['torch', 4], [['stick', 1], ['coal', 1]]);
recipe('hand', 'lighting', 0, ['torch', 2], [['stick', 1], ['sap', 1]], { key: 'torch_from_sap' });
recipe('hand', 'stations', 0, ['workbench', 1], [['planks_oak', 4]]);
recipe('hand', 'stations', 0, ['campfire', 1], [['stick', 4], ['stone', 3]]);
recipe('hand', 'utility', 0, ['bandage', 2], [['cloth', 1]]);
recipe('hand', 'meals', 0, ['travel_ration', 1], [['grain', 2], ['berries', 2]]);

const TOOL_PARTS: Array<[suffix: string, heads: number, sticks: number]> = [['pickaxe', 3, 2], ['hatchet', 3, 2], ['shovel', 2, 2], ['sickle', 2, 1]];
for (const [suffix, heads, sticks] of TOOL_PARTS) {
  recipe('hand', 'tools', 0, [`flint_${suffix}`, 1], [['flint', heads], ['stick', sticks]]);
}

// ---------------------------------------------------------------- workbench

recipe('workbench', 'stations', 0, ['forge', 1], [['stone', 12], ['clay', 4], ['coal', 4]]);
recipe('workbench', 'stations', 1, ['anvil', 1], [['copper_ingot', 6], ['stone', 4]]);
recipe('workbench', 'stations', 0, ['alchemy_table', 1], [['planks_oak', 6], ['glass', 2], ['sunleaf', 3]]);
recipe('workbench', 'stations', 1, ['cooking_pot', 1], [['copper_ingot', 4], ['stick', 3]]);
recipe('workbench', 'stations', 0, ['loom', 1], [['planks_oak', 6], ['stick', 4], ['flax', 4]]);
recipe('workbench', 'stations', 1, ['chest', 1], [['planks_oak', 8], ['copper_ingot', 1]]);
recipe('workbench', 'stations', 0, ['bed', 1], [['planks_oak', 4], ['cloth', 3]]);
recipe('workbench', 'stations', 1, ['stable', 1], [['planks_oak', 8], ['hay_bale', 2], ['leather', 2]]);
recipe('workbench', 'stations', 2, ['hearthstone', 1], [['stone_bricks', 8], ['ember_core', 1], ['coal', 4]]);

recipe('workbench', 'building', 0, ['planks_pine', 1], [['planks_oak', 1]], { key: 'planks_pine_from_oak' });
recipe('workbench', 'building', 0, ['planks_dark', 1], [['planks_oak', 1]], { key: 'planks_dark_from_oak' });
recipe('workbench', 'building', 0, ['ladder', 4], [['stick', 6]]);
recipe('workbench', 'building', 0, ['door_closed', 1], [['planks_oak', 4]]);
recipe('workbench', 'building', 0, ['sign', 1], [['planks_oak', 1], ['stick', 1]]);
recipe('workbench', 'building', 0, ['bookshelf', 1], [['planks_oak', 4], ['paper', 3]]);
recipe('workbench', 'building', 0, ['stone_bricks', 4], [['stone', 4]]);
recipe('workbench', 'building', 0, ['mossy_bricks', 1], [['stone_bricks', 1], ['vines', 1]]);
recipe('workbench', 'building', 0, ['cracked_bricks', 1], [['stone_bricks', 1]]);
recipe('workbench', 'building', 0, ['sandstone_bricks', 4], [['sandstone', 4]]);
recipe('workbench', 'building', 1, ['basalt_bricks', 4], [['basalt', 4]]);
recipe('workbench', 'building', 1, ['dark_bricks', 4], [['slate', 4]]);
recipe('workbench', 'building', 0, ['ice_bricks', 4], [['ice', 4]]);
recipe('workbench', 'building', 0, ['bone_block', 1], [['bone', 4]]);
recipe('workbench', 'building', 0, ['hay_bale', 1], [['wheat', 4]]);
recipe('workbench', 'building', 0, ['thatch', 2], [['reeds', 3]]);
recipe('workbench', 'building', 0, ['thatch', 2], [['wheat', 2]], { key: 'thatch_from_wheat' });
recipe('workbench', 'building', 0, ['roof_red', 4], [['clay_bricks', 2], ['flower_red', 1]]);
recipe('workbench', 'building', 0, ['roof_blue', 4], [['clay_bricks', 2], ['flower_blue', 1]]);
recipe('workbench', 'building', 0, ['roof_green', 4], [['clay_bricks', 2], ['sunleaf', 1]]);
recipe('workbench', 'lighting', 2, ['lantern', 1], [['iron_ingot', 1], ['glass', 1], ['torch', 1]]);
recipe('workbench', 'lighting', 2, ['brazier', 1], [['iron_ingot', 2], ['coal', 2]], { locked: true });
recipe('workbench', 'lighting', 3, ['crystal_lamp', 1], [['crystal_shard', 2], ['glass', 1], ['aether_dust', 1]], { locked: true });
recipe('workbench', 'building', 2, ['spikes', 2], [['iron_ingot', 1]]);
recipe('workbench', 'materials', 0, ['paper', 2], [['reeds', 2]]);
recipe('workbench', 'materials', 2, ['polished_gem', 1], [['rough_gem', 2]]);
recipe('workbench', 'utility', 1, ['windsail_kit', 1], [['cloth', 8], ['stick', 6], ['silk', 4], ['feather', 6]]);
recipe('workbench', 'utility', 2, ['skiff_kit', 1], [['planks_oak', 16], ['cloth', 6], ['sap', 4], ['iron_ingot', 2]], { locked: true });
recipe('workbench', 'utility', 3, ['delver_lantern', 1], [['lantern', 1], ['gold_ingot', 1], ['polished_gem', 1]], { locked: true });

// ---------------------------------------------------------------- forge

const ORES: Array<[ingot: string, ore: string, tier: number]> = [
  ['copper_ingot', 'copper_ore', 1], ['iron_ingot', 'iron_ore', 2], ['silver_ingot', 'silver_ore', 3], ['gold_ingot', 'gold_ore', 3],
  ['starmetal_ingot', 'starmetal_ore', 4], ['sunstone_ingot', 'sunstone_ore', 5], ['voidglass_ingot', 'voidglass_ore', 6],
];
for (const [ingot, ore, tier] of ORES) recipe('forge', 'smelting', tier, [ingot, 1], [[ore, 2], ['coal', 1]]);
recipe('forge', 'smelting', 0, ['glass', 2], [['sand', 2], ['coal', 1]]);
recipe('forge', 'smelting', 0, ['glass', 2], [['red_sand', 2], ['coal', 1]], { key: 'glass_from_red_sand' });
recipe('forge', 'smelting', 0, ['glass_vial', 3], [['glass', 1]]);
recipe('forge', 'smelting', 0, ['clay_bricks', 2], [['clay', 2], ['coal', 1]]);
recipe('forge', 'smelting', 0, ['coal', 1], [['oak_log', 2]], { key: 'coal_from_oak' });
recipe('forge', 'smelting', 0, ['coal', 1], [['pine_log', 2]], { key: 'coal_from_pine' });
recipe('forge', 'smelting', 0, ['stone', 1], [['cobblestone', 1]]);

// ---------------------------------------------------------------- tiered gear

/** Rare component the three highest tiers add to weapons and body armour. */
const TIER_REAGENT: Array<string | null> = [null, null, null, null, 'crystal_shard', 'ember_core', 'spirit_essence'];
const withReagent = (tier: number, inputs: Stack[]): Stack[] => {
  const reagent = TIER_REAGENT[tier];
  return reagent ? [...inputs, [reagent, 1]] : inputs;
};

for (let tier = 1; tier < TIER_COUNT; tier++) {
  const t = TIER_KEYS[tier] as string;
  const ingot = TIER_INGOT[tier] as string;
  const gear = (station: string, category: string, key: string, inputs: Stack[]): void => recipe(station, category, tier, [`${t}_${key}`, 1], inputs);

  gear('anvil', 'weapons', 'sword', withReagent(tier, [[ingot, 3], ['stick', 1], ['leather', 1]]));
  gear('anvil', 'weapons', 'greatsword', withReagent(tier, [[ingot, 5], ['leather', 2]]));
  gear('anvil', 'weapons', 'axe', withReagent(tier, [[ingot, 3], ['stick', 2]]));
  gear('anvil', 'weapons', 'mace', withReagent(tier, [[ingot, 4], ['stick', 1]]));
  gear('anvil', 'weapons', 'dagger', withReagent(tier, [[ingot, 2], ['leather', 1]]));
  gear('anvil', 'weapons', 'spear', withReagent(tier, [[ingot, 2], ['stick', 3]]));
  gear('anvil', 'weapons', 'shield', withReagent(tier, [[ingot, 4], ['planks_oak', 2]]));
  gear('anvil', 'weapons', 'crossbow', withReagent(tier, [[ingot, 3], ['planks_oak', 2], ['flax', 2]]));
  gear('workbench', 'weapons', 'bow', withReagent(tier, [['planks_oak', 2], ['flax', 2], [ingot, 1]]));
  gear('workbench', 'weapons', 'staff', withReagent(tier, [['planks_oak', 3], [ingot, 2], ['aether_dust', tier]]));
  gear('workbench', 'weapons', 'wand', withReagent(tier, [['stick', 2], [ingot, 1], ['aether_dust', tier]]));
  gear('loom', 'weapons', 'tome', withReagent(tier, [['paper', 6], ['leather', 1], [ingot, 1], ['aether_dust', tier]]));

  gear('anvil', 'armor', 'plate_head', [[ingot, 3], ['leather', 1]]);
  gear('anvil', 'armor', 'plate_chest', withReagent(tier, [[ingot, 6], ['leather', 2]]));
  gear('anvil', 'armor', 'plate_legs', [[ingot, 4], ['leather', 1]]);
  gear('anvil', 'armor', 'plate_feet', [[ingot, 2], ['leather', 1]]);
  gear('loom', 'armor', 'leather_head', [['leather', 3], [ingot, 1]]);
  gear('loom', 'armor', 'leather_chest', withReagent(tier, [['leather', 6], [ingot, 2]]));
  gear('loom', 'armor', 'leather_legs', [['leather', 4], [ingot, 1]]);
  gear('loom', 'armor', 'leather_feet', [['leather', 2], [ingot, 1]]);
  gear('loom', 'armor', 'cloth_head', [['cloth', 3], [ingot, 1]]);
  gear('loom', 'armor', 'cloth_chest', withReagent(tier, [['cloth', 6], [ingot, 2]]));
  gear('loom', 'armor', 'cloth_legs', [['cloth', 4], [ingot, 1]]);
  gear('loom', 'armor', 'cloth_feet', [['cloth', 2], [ingot, 1]]);

  const jewel: Stack[] = tier >= 3 ? [['gold_ingot', 1], ['polished_gem', 1]] : [];
  gear('anvil', 'jewelry', 'ring', [[ingot, 2], ...jewel]);
  gear('anvil', 'jewelry', 'amulet', [[ingot, 2], ['leather', 1], ...jewel]);
}

for (let tier = 1; tier < TOOL_TIER_KEYS.length; tier++) {
  for (const [suffix, heads, sticks] of TOOL_PARTS) {
    recipe('anvil', 'tools', tier, [`${TOOL_TIER_KEYS[tier]}_${suffix}`, 1], [[TOOL_TIER_MATERIAL[tier] as string, heads], ['stick', sticks]]);
  }
}

recipe('anvil', 'building', 1, ['copper_block', 2], [['copper_ingot', 2]]);
recipe('anvil', 'building', 2, ['iron_block', 2], [['iron_ingot', 2]]);
recipe('anvil', 'building', 3, ['gold_block', 2], [['gold_ingot', 2]]);
recipe('anvil', 'building', 4, ['starmetal_block', 2], [['starmetal_ingot', 2]]);

// ---------------------------------------------------------------- loom

recipe('loom', 'materials', 0, ['cloth', 1], [['flax', 2]]);
recipe('loom', 'materials', 0, ['cloth', 2], [['silk', 2]], { key: 'cloth_from_silk' });
recipe('loom', 'materials', 0, ['leather', 1], [['hide', 2]]);
recipe('loom', 'building', 0, ['cloth_white', 2], [['cloth', 1]]);
recipe('loom', 'building', 0, ['cloth_red', 2], [['cloth', 1], ['flower_red', 1]]);
recipe('loom', 'building', 0, ['cloth_blue', 2], [['cloth', 1], ['flower_blue', 1]]);
recipe('loom', 'building', 0, ['cloth_yellow', 2], [['cloth', 1], ['flower_yellow', 1]]);

// ---------------------------------------------------------------- alchemy

recipe('alchemy', 'potions', 0, ['minor_health_potion', 1], [['sunleaf', 2], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 2, ['health_potion', 1], [['sunleaf', 3], ['honeycomb', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 4, ['greater_health_potion', 1], [['sunleaf', 4], ['firebloom', 2], ['slime_gel', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 0, ['minor_mana_potion', 1], [['flower_blue', 2], ['sunleaf', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 2, ['mana_potion', 1], [['moonpetal', 2], ['flower_blue', 2], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 4, ['greater_mana_potion', 1], [['moonpetal', 3], ['frostcap', 2], ['aether_dust', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 3, ['rejuvenation_draught', 1], [['health_potion', 1], ['mana_potion', 1], ['spore_bloom', 1]], { locked: true });
recipe('alchemy', 'potions', 1, ['stamina_tonic', 1], [['berries', 3], ['sunleaf', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 1, ['antidote', 1], [['sunleaf', 1], ['mushroom_red', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 1, ['sunleaf_salve', 1], [['sunleaf', 3], ['sap', 1]]);
recipe('alchemy', 'potions', 2, ['swiftness_draught', 1], [['feather', 3], ['firebloom', 1], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 2, ['ironbark_tonic', 1], [['sap', 2], ['chitin', 2], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 1, ['regrowth_draught', 1], [['sunleaf', 2], ['slime_gel', 2], ['glass_vial', 1]]);
recipe('alchemy', 'potions', 3, ['veil_phial', 1], [['spirit_essence', 1], ['moonpetal', 2], ['glass_vial', 1]], { locked: true });
recipe('alchemy', 'potions', 3, ['aegis_phial', 1], [['crystal_shard', 2], ['frostcap', 2], ['glass_vial', 1]], { locked: true });
recipe('alchemy', 'materials', 1, ['aether_dust', 2], [['aether_crystal', 1]]);
recipe('alchemy', 'utility', 1, ['recall_scroll', 1], [['paper', 1], ['moonpetal', 1], ['aether_dust', 1]]);

// ---------------------------------------------------------------- cooking

recipe('cooking', 'meals', 0, ['roast_haunch', 1], [['raw_meat', 1]]);
recipe('cooking', 'meals', 0, ['charred_riverfish', 1], [['raw_fish', 1]]);
recipe('cooking', 'meals', 0, ['bramble_tart', 1], [['berries', 4], ['grain', 2]]);
recipe('cooking', 'meals', 0, ['hearth_loaf', 1], [['grain', 3]]);
recipe('cooking', 'meals', 0, ['sweetroot_mash', 1], [['sweetroot', 2]]);
recipe('cooking', 'meals', 1, ['honeyed_haunch', 1], [['raw_meat', 2], ['honeycomb', 1]]);
recipe('cooking', 'meals', 1, ['hunters_potful', 1], [['raw_meat', 2], ['sweetroot', 1], ['sunleaf', 1]]);
recipe('cooking', 'meals', 1, ['tidepool_chowder', 1], [['raw_fish', 2], ['grain', 1], ['glowcap', 1]]);
recipe('cooking', 'meals', 2, ['emberspice_skewers', 1], [['raw_meat', 2], ['firebloom', 1]]);
recipe('cooking', 'meals', 2, ['frostcap_sorbet', 1], [['frostcap', 2], ['berries', 2], ['honeycomb', 1]]);
recipe('cooking', 'meals', 2, ['moonpetal_tea', 1], [['moonpetal', 2], ['honeycomb', 1]], { locked: true });
recipe('cooking', 'meals', 2, ['glowcap_broth', 1], [['glowcap', 3], ['bone', 1]], { locked: true });
recipe('cooking', 'meals', 2, ['sporebloom_pilaf', 1], [['spore_bloom', 2], ['grain', 2]]);
recipe('cooking', 'meals', 3, ['longtable_feast', 1], [['roast_haunch', 1], ['hearth_loaf', 1], ['bramble_tart', 1], ['honeycomb', 1]], { locked: true });

export const RECIPES: RecipeDef[] = out;
