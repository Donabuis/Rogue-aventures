import type { CreatureRank } from './creatures/types';
import type { Rarity } from './items/types';

/**
 * BALANCE SPINE. Every module that produces or consumes numbers (combat formulas, class growth,
 * gear budgets, creature scaling, XP) imports these curves instead of inventing its own, so the
 * game stays tuned from one file.
 *
 * Targets at equal level with level-appropriate common gear:
 *   - a normal enemy dies to about 5 basic attacks; the player survives about 10 enemy hits;
 *   - player total power is about 12 + 3.8 per level (roughly half class growth, half weapon);
 *   - player total health is about 120 + 30 per level (class growth plus armour).
 */
export const LEVEL_CAP = 60;

/** XP needed to go from `level` to `level + 1`. */
export const xpToNext = (level: number): number =>
  level >= LEVEL_CAP ? Infinity : 50 + Math.round((50 * Math.pow(Math.max(1, level), 1.6)) / 5) * 5;

export const expectedPlayerPower = (level: number): number => 12 + 3.8 * (level - 1);
export const expectedPlayerHp = (level: number): number => 120 + 30 * (level - 1);

/** Multipliers applied to a CreatureDef's level-1 maxHp and power when spawned at `level`. */
export const creatureHpMul = (level: number): number => 1 + 0.38 * (Math.max(1, level) - 1);
export const creaturePowerMul = (level: number): number => 1 + 0.3 * (Math.max(1, level) - 1);
/** Flat armour a creature gains per level on top of its definition. */
export const creatureArmorPerLevel = 0.8;

export const RANK_MUL: Record<CreatureRank, { hp: number; power: number; xp: number; loot: number; poise: number }> = {
  normal: { hp: 1, power: 1, xp: 1, loot: 1, poise: 1 },
  elite: { hp: 2.6, power: 1.3, xp: 3, loot: 2, poise: 2 },
  champion: { hp: 6, power: 1.6, xp: 8, loot: 4, poise: 4 },
  boss: { hp: 22, power: 2, xp: 30, loot: 10, poise: 10 },
};

/** Fraction of physical damage removed by armour. Diminishing returns; attacker level sets the scale. */
export const armorReduction = (armor: number, attackerLevel: number): number => {
  const a = Math.max(0, armor);
  return Math.min(0.8, a / (a + 40 + 14 * Math.max(1, attackerLevel)));
};
/** Fraction of non-physical damage removed by resist. */
export const resistReduction = (resist: number, attackerLevel: number): number => {
  const r = Math.max(0, resist);
  return Math.min(0.75, r / (r + 40 + 14 * Math.max(1, attackerLevel)));
};

/** XP for killing a creature, before the level-difference factor. */
export const killXp = (creatureLevel: number, xpMul: number, rank: CreatureRank): number =>
  Math.max(1, Math.round((10 + 2.2 * creatureLevel) * xpMul * RANK_MUL[rank].xp));

/** XP factor for fighting above or below your level: 1.3 at +5 or more, 1 at equal, 0.5 at -5, 0.1 at -10 or lower. */
export const levelDiffXpMul = (playerLevel: number, creatureLevel: number): number => {
  const d = creatureLevel - playerLevel;
  if (d >= 5) return 1.3;
  if (d >= 0) return 1 + (d / 5) * 0.3;
  if (d >= -5) return 1 + (d / 5) * 0.5;
  if (d >= -10) return 0.5 + ((d + 5) / 5) * 0.4;
  return 0.1;
};

/** XP for completing a standard quest and for discovering a place, at the player's level. */
export const questXp = (level: number): number => Math.round(xpToNext(Math.min(level, LEVEL_CAP - 1)) * 0.12);
export const discoveryXp = (level: number): number => Math.round(xpToNext(Math.min(level, LEVEL_CAP - 1)) * 0.04);

export const RARITY_MUL: Record<Rarity, number> = { common: 1, uncommon: 1.1, rare: 1.22, epic: 1.36, legendary: 1.52, mythic: 1.7 };
export const AFFIX_COUNT: Record<Rarity, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };

/** Power stat on a main-hand weapon of an item level and rarity (two-handed weapons use 1.25x). */
export const weaponPower = (itemLevel: number, rarity: Rarity): number => (2 + 2 * itemLevel) * RARITY_MUL[rarity];
/** Total armour and health across a full four-piece plate set; leather is 0.7x armour, cloth 0.45x. */
export const armorSetArmor = (itemLevel: number, rarity: Rarity): number => (6 + 6 * itemLevel) * RARITY_MUL[rarity];
export const armorSetHp = (itemLevel: number, rarity: Rarity): number => 15 * itemLevel * RARITY_MUL[rarity];
/** Share of a set's budget carried by each armour slot. */
export const ARMOR_SLOT_WEIGHT = { head: 0.2, chest: 0.4, legs: 0.25, feet: 0.15 } as const;

/** Average gold from a normal kill at a level, and the gold value scale for items of an item level. */
export const goldDrop = (level: number): number => 2 + 1.2 * level;
export const itemValueScale = (itemLevel: number): number => 4 + 3 * itemLevel;

/** Gear and material tier for a level: 0 starter, 1 copper, 2 iron, 3 silver, 4 starmetal, 5 sunstone, 6 voidglass. */
export const tierForLevel = (level: number): number => (level < 5 ? 0 : level < 12 ? 1 : level < 20 ? 2 : level < 30 ? 3 : level < 40 ? 4 : level < 50 ? 5 : 6);
export const TIER_NAMES = ['Worn', 'Copper', 'Iron', 'Silver', 'Starmetal', 'Sunstone', 'Voidglass'] as const;

/** Enemy levels added per world tier (the endgame difficulty dial). */
export const WORLD_TIER_LEVELS = 15;
export const MAX_WORLD_TIER = 4;
