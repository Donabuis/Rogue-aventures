import { LEVEL_CAP, TIER_NAMES, tierForLevel } from '../balance';
import type { ArmorClass } from './types';

/** Number of gear and material tiers (Worn .. Voidglass). */
export const TIER_COUNT = TIER_NAMES.length;

/** Item key prefix per tier: worn, copper, iron, silver, starmetal, sunstone, voidglass. */
export const TIER_KEYS: readonly string[] = TIER_NAMES.map((n) => n.toLowerCase());

/** First and last character level of each tier, derived from the balance curve. */
export const TIER_MIN_LEVEL: number[] = [];
export const TIER_MAX_LEVEL: number[] = [];
for (let level = 1; level <= LEVEL_CAP; level++) {
  const tier = tierForLevel(level);
  if (TIER_MIN_LEVEL[tier] === undefined) TIER_MIN_LEVEL[tier] = level;
  TIER_MAX_LEVEL[tier] = level;
}

export const TIER_COLORS: readonly number[] = [0x8f8577, 0xc27a4a, 0xb8bcc4, 0xd5dde6, 0x5ad1e6, 0xffa23a, 0x8a5ae0];

/** Ingot that gear of a tier is forged and upgraded with. Worn gear is patched up with copper. */
export const TIER_INGOT: readonly string[] = ['copper_ingot', 'copper_ingot', 'iron_ingot', 'silver_ingot', 'starmetal_ingot', 'sunstone_ingot', 'voidglass_ingot'];

/** Tool material prefixes for tool tiers 0..5. */
export const TOOL_TIER_KEYS: readonly string[] = ['flint', 'copper', 'iron', 'silver', 'starmetal', 'sunstone'];
export const TOOL_TIER_NAMES: readonly string[] = ['Flint', 'Copper', 'Iron', 'Silver', 'Starmetal', 'Sunstone'];
/** Material a tool head of each tool tier is made from. */
export const TOOL_TIER_MATERIAL: readonly string[] = ['flint', 'copper_ingot', 'iron_ingot', 'silver_ingot', 'starmetal_ingot', 'sunstone_ingot'];

/** Share of the plate armour budget each armour line gets (see balance.ts armorSetArmor). */
export const ARMOR_CLASS_FACTOR: Record<ArmorClass, number> = { plate: 1, leather: 0.7, cloth: 0.45 };
export const ARMOR_CLASS_USERS: Record<ArmorClass, string[]> = { plate: ['vanguard'], leather: ['wayfarer', 'shade'], cloth: ['runeweaver'] };

/** Two-handed weapons carry this multiple of the one-handed power budget. */
export const TWO_HANDED_POWER = 1.25;
