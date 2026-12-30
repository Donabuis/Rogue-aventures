import type { StatMod } from '../../stats/types';
import type { ItemDef, Rarity, UseEffect } from '../types';

/**
 * Potions, elixirs, salves, scrolls, traversal kits and food.
 *
 * Potions of one family share a cooldown through `cooldownGroup`. Healing amounts are fractions of
 * the drinker's maximum, so a potion stays useful at every level. Meals grant the 'wellfed' status
 * plus their own stat modifiers (written under the 'food' modifier source); only one meal is active
 * at a time. Snacks (food with a duration of 0) only restore a little health and never replace a meal.
 */

interface Extra {
  rarity?: Rarity;
  tier?: number;
  stack?: number;
  tags?: string[];
  group?: string;
  model?: string;
}

const consumable = (key: string, name: string, description: string, icon: string, color: number, value: number, use: UseEffect, cooldown: number, o: Extra = {}): ItemDef => ({
  key, name, description, kind: 'consumable', icon, color, value, stack: o.stack ?? 20, use, useCooldown: cooldown,
  ...(o.group ? { cooldownGroup: o.group } : {}), ...(o.rarity ? { rarity: o.rarity } : {}), ...(o.tier !== undefined ? { tier: o.tier } : {}),
  ...(o.tags ? { tags: o.tags } : {}), ...(o.model ? { model: o.model } : {}),
});

const POTION_COOLDOWN = 12;

const POTIONS: ItemDef[] = [
  consumable('minor_health_potion', 'Minor Health Potion', 'Restores 30% of your health.', 'potion', 0xe0483f, 12, { type: 'heal', hp: 0.3, pct: true }, POTION_COOLDOWN, { group: 'health', tier: 0 }),
  consumable('health_potion', 'Health Potion', 'Restores 45% of your health.', 'potion', 0xe0303a, 30, { type: 'heal', hp: 0.45, pct: true }, POTION_COOLDOWN, { group: 'health', tier: 2 }),
  consumable('greater_health_potion', 'Greater Health Potion', 'Restores 65% of your health.', 'potion', 0xff2a4a, 70, { type: 'heal', hp: 0.65, pct: true }, POTION_COOLDOWN, { group: 'health', tier: 4, rarity: 'uncommon' }),
  consumable('minor_mana_potion', 'Minor Mana Potion', 'Restores 35% of your mana.', 'potion', 0x4f8fe0, 12, { type: 'heal', mp: 0.35, pct: true }, POTION_COOLDOWN, { group: 'mana', tier: 0 }),
  consumable('mana_potion', 'Mana Potion', 'Restores 55% of your mana.', 'potion', 0x3f6fe8, 30, { type: 'heal', mp: 0.55, pct: true }, POTION_COOLDOWN, { group: 'mana', tier: 2 }),
  consumable('greater_mana_potion', 'Greater Mana Potion', 'Restores 80% of your mana.', 'potion', 0x2f4ff0, 70, { type: 'heal', mp: 0.8, pct: true }, POTION_COOLDOWN, { group: 'mana', tier: 4, rarity: 'uncommon' }),
  consumable('rejuvenation_draught', 'Rejuvenation Draught', 'Restores 35% of your health and mana.', 'potion', 0xb04ae0, 60, { type: 'heal', hp: 0.35, mp: 0.35, pct: true }, POTION_COOLDOWN, { group: 'health', tier: 3, rarity: 'uncommon' }),
  consumable('stamina_tonic', 'Stamina Tonic', 'Refills your stamina at once.', 'potion', 0x6fd05a, 16, { type: 'heal', stamina: 1, pct: true }, 20, { group: 'tonic', tier: 1 }),
  consumable('antidote', 'Antidote', 'Purges poison and steadies the stomach.', 'potion', 0xa0d86a, 14, { type: 'heal', hp: 0.05, pct: true, cure: ['poison'] }, 6, { group: 'cure', tier: 1 }),
  consumable('sunleaf_salve', 'Sunleaf Salve', 'Restores 50% of your health over 10 seconds.', 'heal', 0x9fd85a, 20, { type: 'heal', hp: 0.5, pct: true, over: 10 }, 25, { group: 'salve', tier: 1 }),
  consumable('bandage', 'Bandage', 'Stops bleeding and restores 25% of your health over 6 seconds.', 'heal', 0xeeeeee, 8, { type: 'heal', hp: 0.25, pct: true, over: 6, cure: ['bleed'] }, 15, { group: 'salve', tier: 0 }),
];

const ELIXIR_COOLDOWN = 30;

const ELIXIRS: ItemDef[] = [
  consumable('swiftness_draught', 'Swiftness Draught', 'Hastens everything you do for 20 seconds.', 'speed', 0xf0e05a, 40, { type: 'status', status: 'haste', duration: 20 }, ELIXIR_COOLDOWN, { group: 'elixir', tier: 2, rarity: 'uncommon' }),
  consumable('ironbark_tonic', 'Ironbark Tonic', 'Fortifies you against harm for 20 seconds.', 'guard', 0x9a7a4a, 40, { type: 'status', status: 'fortified', duration: 20 }, ELIXIR_COOLDOWN, { group: 'elixir', tier: 2, rarity: 'uncommon' }),
  consumable('regrowth_draught', 'Regrowth Draught', 'Knits wounds steadily for 15 seconds.', 'heart', 0x5fd38a, 36, { type: 'status', status: 'regen', duration: 15 }, ELIXIR_COOLDOWN, { group: 'elixir', tier: 1, rarity: 'uncommon' }),
  consumable('veil_phial', 'Veil Phial', 'Hides you from sight for 6 seconds.', 'stealth', 0x6a5a8a, 60, { type: 'status', status: 'stealth', duration: 6 }, ELIXIR_COOLDOWN, { group: 'elixir', tier: 3, rarity: 'rare' }),
  consumable('aegis_phial', 'Aegis Phial', 'Wraps you in a ward that soaks up harm for 10 seconds.', 'shield', 0x9fe0ff, 60, { type: 'status', status: 'shielded', duration: 10 }, ELIXIR_COOLDOWN, { group: 'elixir', tier: 3, rarity: 'rare' }),
];

const SCROLLS_AND_KITS: ItemDef[] = [
  consumable('recall_scroll', 'Scroll of Homeward Paths', 'Read it and stand still: after a short channel you return to your resting place.', 'scroll', 0xf0e8d0, 35, { type: 'recall' }, 30, { stack: 10, group: 'recall', rarity: 'uncommon', model: 'item:scroll' }),
  consumable('windsail_kit', 'Windsail Kit', 'Cloth, spars and cord. Teaches you to glide: hold jump in the air.', 'feather', 0xe8e4d8, 180, { type: 'unlock', key: 'glider', tier: 1 }, 1, { stack: 1, rarity: 'rare', model: 'item:scroll' }),
  consumable('skiff_kit', 'Skiff Kit', 'Planks, pitch and a small sail. Teaches you to launch a boat on open water.', 'flag', 0xb58a55, 220, { type: 'unlock', key: 'boat', tier: 1 }, 1, { stack: 1, rarity: 'rare', model: 'item:scroll' }),
  consumable('delver_lantern', 'Delver\'s Lantern', 'A belt lantern that lights your way underground, forever.', 'torch', 0xffd98a, 160, { type: 'unlock', key: 'lantern', tier: 1 }, 1, { stack: 1, rarity: 'rare', model: 'item:torch' }),
];

const food = (key: string, name: string, description: string, color: number, value: number, hp: number, duration: number, mods: StatMod[] = [], o: Extra = {}): ItemDef => ({
  key, name, description, kind: 'food', icon: 'food', color, value, stack: o.stack ?? 20,
  use: mods.length ? { type: 'food', hp, duration, mods } : { type: 'food', hp, duration }, useCooldown: 2,
  ...(o.rarity ? { rarity: o.rarity } : {}), ...(o.tags ? { tags: o.tags } : {}),
});

const pct = (stat: string, value: number): StatMod => ({ stat, pct: value });
const add = (stat: string, value: number): StatMod => ({ stat, add: value });

const SNACKS: ItemDef[] = [
  food('berries', 'Berries', 'A handful of tart berries. Restores a little health; small animals love them.', 0xc23b6a, 2, 0.04, 0, [], { tags: ['treat'] }),
  food('raw_meat', 'Raw Meat', 'Better cooked. Predators disagree.', 0xc2584a, 4, 0.03, 0, [], { tags: ['treat', 'raw'] }),
  food('raw_fish', 'Raw Fish', 'Fresh from the water. Better cooked.', 0x7fa8c8, 4, 0.03, 0, [], { tags: ['treat', 'raw'] }),
  food('honeycomb', 'Honeycomb', 'Dripping and sweet. Restores a little health.', 0xf0b83a, 6, 0.06, 0, [], { tags: ['treat'] }),
  food('sweetroot', 'Sweetroot', 'A crisp, sugary tuber dug from soft ground.', 0xe0a06a, 4, 0.05, 0, [], { tags: ['treat'] }),
  food('glowcap', 'Glowcap', 'A faintly luminous mushroom with an odd, cool taste.', 0x6fe0d0, 5, 0.04, 0, [], { tags: ['treat'] }),
];

const MEALS: ItemDef[] = [
  food('travel_ration', 'Travel Ration', 'Hard bread and dried fruit. Keeps your legs going for 3 minutes.', 0xc9a05a, 6, 0.12, 180, [add('staminaRegen', 2)]),
  food('roast_haunch', 'Fire-roasted Haunch', 'Well fed for 5 minutes: +6% maximum health.', 0xa8563f, 14, 0.18, 300, [pct('maxHp', 0.06)]),
  food('charred_riverfish', 'Charred Riverfish', 'Well fed for 5 minutes: +8% maximum mana and faster mana recovery.', 0x8fa8b8, 14, 0.15, 300, [pct('maxMp', 0.08), add('mpRegen', 0.5)]),
  food('bramble_tart', 'Brambleberry Tart', 'Well fed for 5 minutes: +10% maximum stamina and faster stamina recovery.', 0xb04a7a, 16, 0.12, 300, [pct('maxStamina', 0.1), add('staminaRegen', 2)]),
  food('hearth_loaf', 'Hearth Loaf', 'Well fed for 5 minutes: steady health regeneration.', 0xd9b06a, 12, 0.14, 300, [add('hpRegen', 1)]),
  food('sweetroot_mash', 'Sweetroot Mash', 'Well fed for 5 minutes: +8% armour.', 0xe0b07a, 14, 0.16, 300, [pct('armor', 0.08)]),
  food('honeyed_haunch', 'Honey-glazed Haunch', 'Well fed for 8 minutes: +10% maximum health and +4% power.', 0xd98a3a, 34, 0.22, 480, [pct('maxHp', 0.1), pct('power', 0.04)], { rarity: 'uncommon' }),
  food('hunters_potful', 'Hunter\'s Potful', 'Well fed for 10 minutes: +10% maximum health and faster stamina recovery.', 0x9a6a3a, 36, 0.25, 600, [pct('maxHp', 0.1), add('staminaRegen', 3)], { rarity: 'uncommon' }),
  food('tidepool_chowder', 'Tidepool Chowder', 'Well fed for 10 minutes: +12% maximum mana and faster mana recovery.', 0xc8d8e0, 36, 0.22, 600, [pct('maxMp', 0.12), add('mpRegen', 1)], { rarity: 'uncommon' }),
  food('emberspice_skewers', 'Emberspice Skewers', 'Well fed for 8 minutes: +8% power and stronger fire.', 0xe0582a, 40, 0.15, 480, [pct('power', 0.08), add('firePower', 0.1)], { rarity: 'uncommon' }),
  food('frostcap_sorbet', 'Frostcap Sorbet', 'Well fed for 8 minutes: +15% resistance and stronger frost.', 0xbfeaff, 40, 0.12, 480, [pct('resist', 0.15), add('frostPower', 0.1)], { rarity: 'uncommon' }),
  food('moonpetal_tea', 'Moonpetal Tea', 'Well fed for 10 minutes: much faster mana recovery and +5% experience.', 0xd0c0ff, 44, 0.08, 600, [add('mpRegen', 1.5), add('xpGain', 0.05)], { rarity: 'uncommon' }),
  food('glowcap_broth', 'Glowcap Broth', 'Well fed for 10 minutes: better luck and more gold.', 0x7fe0c8, 44, 0.15, 600, [add('luck', 0.1), add('goldFind', 0.1)], { rarity: 'uncommon' }),
  food('sporebloom_pilaf', 'Sporebloom Pilaf', 'Well fed for 8 minutes: +5% haste and stronger nature damage.', 0xc89ad8, 40, 0.18, 480, [add('haste', 0.05), add('naturePower', 0.1)], { rarity: 'uncommon' }),
  food('longtable_feast', 'Longtable Feast', 'Well fed for 15 minutes: +12% health, +10% mana, +8% power and faster stamina recovery.', 0xf0c85a, 120, 0.35, 900, [pct('maxHp', 0.12), pct('maxMp', 0.1), pct('power', 0.08), add('staminaRegen', 3)], { rarity: 'rare', stack: 10 }),
];

export const CONSUMABLE_ITEMS: ItemDef[] = [...POTIONS, ...ELIXIRS, ...SCROLLS_AND_KITS, ...SNACKS, ...MEALS];
