/** What quests pay: XP and gold scaled by level and effort, supplies, and gear the player's class can use. */
import type { Rng } from '../../core/rng';
import { classes, items } from '../../content';
import { LEVEL_CAP, goldDrop, questXp, tierForLevel } from '../balance';
import type { ItemDef, Rarity } from '../items/types';
import type { QuestRewardItem, QuestRewards } from './types';

export type GearPick = 'weapon' | 'armor' | 'accessory';

const isRandomGear = (d: ItemDef, tier: number): boolean => d.slot !== undefined && d.tier === tier && !d.uniqueAffixes;

/** Item keys of one kind and tier that a class can equip. */
export function gearChoices(classKey: string, pick: GearPick, tier: number): ItemDef[] {
  const cls = classes.find(classKey);
  return items.all().filter((d) => d.kind === pick && isRandomGear(d, tier) && (!d.classes || d.classes.includes(classKey)) &&
    (!d.weaponType || !cls || cls.weaponTypes.includes(d.weaponType)));
}

/** A piece of gear for a class, rolled for good when the quest is built so the preview shows the real item. */
export function gearReward(rng: Rng, classKey: string, pick: GearPick, level: number, rarity: Rarity): QuestRewardItem | null {
  const at = Math.min(LEVEL_CAP, Math.max(1, Math.round(level)));
  const choices = gearChoices(classKey, pick, tierForLevel(at));
  if (!choices.length) return null;
  return { key: rng.pick(choices).key, count: 1, gear: { level: at, rarity, seed: rng.int(1, 0x7fffffff) } };
}

const byTier = <T>(level: number, low: T, mid: T, high: T): T => (level < 12 ? low : level < 30 ? mid : high);

export const healthPotion = (level: number): string => byTier(level, 'minor_health_potion', 'health_potion', 'greater_health_potion');
const manaPotion = (level: number): string => byTier(level, 'minor_mana_potion', 'mana_potion', 'greater_mana_potion');

/** A small bundle of things every traveller can use. */
export function supplies(rng: Rng, level: number): QuestRewardItem {
  switch (rng.int(0, 5)) {
    case 0: return { key: healthPotion(level), count: rng.int(2, 3) };
    case 1: return { key: manaPotion(level), count: rng.int(2, 3) };
    case 2: return { key: 'bandage', count: rng.int(3, 5) };
    case 3: return { key: 'recall_scroll', count: 1 };
    case 4: return { key: ['copper_ingot', 'copper_ingot', 'iron_ingot', 'silver_ingot', 'starmetal_ingot', 'sunstone_ingot', 'voidglass_ingot'][tierForLevel(level)] as string, count: rng.int(2, 4) };
    default: return { key: 'travel_ration', count: rng.int(3, 5) };
  }
}

/** Rewards of a quest that takes `effort` times the work of a standard one. */
export function pay(level: number, effort: number, reputation: number, ...extra: Array<QuestRewardItem | null>): QuestRewards {
  return {
    xp: Math.max(1, Math.round(questXp(level) * effort)),
    gold: Math.max(1, Math.round(goldDrop(level) * 6 * effort)),
    items: extra.filter((i): i is QuestRewardItem => i !== null),
    reputation,
  };
}
