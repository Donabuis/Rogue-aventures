import { Rng, hash32, hashString } from '../../core/rng';
import { classes, creatures, items, recipes } from '../../content';
import { LEVEL_CAP, tierForLevel } from '../balance';
import { recipeScrollKey } from '../items/content/items';
import { ARMOR_CLASS_USERS, TIER_INGOT, TIER_KEYS, TOOL_TIER_KEYS } from '../items/tiers';
import type { ArmorClass, ItemStack, ItemsApi, Rarity } from '../items/types';
import { STANDINGS } from './types';

/** What each trade puts on its shelves. Pure functions of the shop's identity, the day and the land's level. */

export const TRADING_ROLES: ReadonlySet<string> = new Set(['vendor', 'smith', 'alchemist', 'cook', 'stablemaster']);

export interface StockLine {
  id: string;
  stack: ItemStack;
  count: number;
  /** Standing (index into STANDINGS) needed to be offered it. */
  standing: number;
}

export interface StockRequest {
  seed: number;
  npcId: string;
  role: string;
  day: number;
  /** Effective level of the land for the customer. */
  level: number;
  biome: string;
}

const HEALTH_POTIONS = ['minor_health_potion', 'health_potion', 'greater_health_potion'] as const;
const MANA_POTIONS = ['minor_mana_potion', 'mana_potion', 'greater_mana_potion'] as const;
/** Potion size that suits a gear tier. */
const potionSize = (tier: number): number => (tier >= 4 ? 2 : tier >= 2 ? 1 : 0);

const BUILDING_BLOCKS = ['planks_oak', 'planks_pine', 'planks_dark', 'stone_bricks', 'cobblestone', 'sandstone_bricks', 'clay_bricks', 'thatch', 'roof_red', 'roof_blue', 'roof_green', 'glass', 'cloth_white', 'cloth_red', 'cloth_blue', 'cloth_yellow', 'bookshelf', 'hay_bale'] as const;
const RARE_HERBS = ['firebloom', 'frostcap', 'moonpetal', 'spore_bloom'] as const;
const ELIXIRS = ['swiftness_draught', 'ironbark_tonic', 'regrowth_draught'] as const;
const RARE_ELIXIRS = ['veil_phial', 'aegis_phial', 'rejuvenation_draught'] as const;
const PLAIN_MEALS = ['roast_haunch', 'charred_riverfish', 'bramble_tart', 'hearth_loaf', 'sweetroot_mash'] as const;
const FINE_MEALS = ['honeyed_haunch', 'hunters_potful', 'tidepool_chowder', 'emberspice_skewers', 'frostcap_sorbet', 'moonpetal_tea', 'glowcap_broth', 'sporebloom_pilaf'] as const;
const LARDER = ['raw_meat', 'raw_fish', 'honeycomb', 'sweetroot', 'glowcap', 'berries'] as const;
const FEED = ['grain', 'seed_mix', 'berries', 'raw_meat', 'raw_fish', 'honeycomb', 'sweetroot', 'glowcap', 'bone'] as const;

class Shelf {
  readonly lines: StockLine[] = [];
  constructor(private readonly api: ItemsApi, readonly rng: Rng) {}

  add(key: string, min: number, max = min, standing = 0): void {
    const count = this.rng.int(min, max);
    if (!items.has(key) || this.lines.some((l) => l.id === key)) return;
    this.lines.push({ id: key, stack: { key, count: 1 }, count, standing });
  }

  gear(key: string, level: number, rarity: Rarity, standing: number): void {
    const seed = this.rng.int(1, 0x7ffffffe);
    if (!items.has(key)) return;
    this.lines.push({ id: `${key}:${seed}`, stack: this.api.createGear(key, level, rarity, seed), count: 1, standing });
  }

  some(keys: readonly string[], n: number): string[] {
    return this.rng.shuffle([...keys]).slice(0, n);
  }

  /** A recipe scroll of a station, on some days only. */
  scroll(station: string, tier: number, chance: number, standing: number): void {
    const lucky = this.rng.chance(chance);
    const pool = recipes.all().filter((r) => r.locked && r.station === station && r.tier <= Math.max(2, tier + 1));
    if (pool.length && lucky) this.add(recipeScrollKey(this.rng.pick(pool).key), 1, 1, standing);
  }
}

export function generateStock(api: ItemsApi, req: StockRequest): StockLine[] {
  const rng = new Rng(hash32(hash32(req.seed ^ hashString(req.npcId)) + Math.imul(req.day, 0x9e3779b1)));
  const shelf = new Shelf(api, rng);
  const level = Math.max(1, Math.min(LEVEL_CAP, req.level));
  const tier = tierForLevel(level);
  switch (req.role) {
    case 'vendor': vendor(shelf, tier); break;
    case 'smith': smith(shelf, level, tier); break;
    case 'alchemist': alchemist(shelf, tier); break;
    case 'cook': cook(shelf, tier); break;
    case 'stablemaster': stablemaster(shelf, req.biome); break;
    default: break;
  }
  return shelf.lines;
}

function vendor(s: Shelf, tier: number): void {
  const material = Math.min(tier, TOOL_TIER_KEYS.length - 1);
  for (const tool of ['pickaxe', 'hatchet', 'shovel', 'sickle']) s.add(`${TOOL_TIER_KEYS[material] as string}_${tool}`, 1);
  if (material + 1 < TOOL_TIER_KEYS.length) s.add(`${TOOL_TIER_KEYS[material + 1] as string}_pickaxe`, 1, 1, 2);
  s.add('torch', 24, 40);
  s.add(HEALTH_POTIONS[potionSize(tier)] as string, 4, 6);
  s.add(MANA_POTIONS[potionSize(tier)] as string, 3, 4);
  s.add('bandage', 5, 8);
  s.add('travel_ration', 6, 10);
  s.add('recall_scroll', 2, 3);
  s.add('coal', 12, 20);
  s.add('flint', 6, 12);
  s.add('cloth', 5, 10);
  s.add('leather', 3, 6);
  s.add('paper', 4, 8);
  s.add('ladder', 10, 20);
  s.add('lantern', 3, 6);
  for (const key of s.some(['workbench', 'campfire', 'chest', 'bed', 'door_closed', 'cooking_pot'], 2)) s.add(key, 1, 2);
  for (const key of s.some(BUILDING_BLOCKS, 4)) s.add(key, 32, 64);
  s.add('skiff_kit', 1, 1, 1);
  s.add('delver_lantern', 1, 1, 1);
  s.scroll('workbench', tier, 0.35, 1);
}

function smith(s: Shelf, level: number, tier: number): void {
  const prefixOf = (l: number): string => TIER_KEYS[tierForLevel(l)] as string;
  const near = (): number => Math.max(1, level - s.rng.int(0, 1));
  const lineOf = (classKey: string): ArmorClass => (Object.keys(ARMOR_CLASS_USERS) as ArmorClass[]).find((l) => ARMOR_CLASS_USERS[l].includes(classKey)) ?? 'leather';
  const pieces = ['head', 'chest', 'legs', 'feet'];
  const roster = classes.all();
  for (const cls of roster) {
    for (const type of s.some(cls.weaponTypes, 2)) {
      const l = near();
      s.gear(`${prefixOf(l)}_${type}`, l, 'common', 0);
    }
    for (const piece of s.some(pieces, 2)) {
      const l = near();
      s.gear(`${prefixOf(l)}_${lineOf(cls.key)}_${piece}`, l, 'common', 0);
    }
  }
  // One better piece per class, for customers the settlement has come to trust.
  const finer: Array<[Rarity, number]> = [['uncommon', 1], ['uncommon', 1], ['rare', 2], ['rare', 3]];
  s.rng.shuffle([...roster]).forEach((cls, i) => {
    const [rarity, standing] = finer[i % finer.length] as [Rarity, number];
    const key = s.rng.chance(0.6) ? s.rng.pick(cls.weaponTypes) : `${lineOf(cls.key)}_${s.rng.pick(pieces)}`;
    s.gear(`${prefixOf(level)}_${key}`, level, rarity, standing);
  });
  s.gear(`${prefixOf(level)}_${s.rng.pick(['ring', 'amulet'])}`, level, 'uncommon', 1);
  s.add(TIER_INGOT[tier] as string, 6, 12);
  if (tier > 1) s.add(TIER_INGOT[tier - 1] as string, 6, 10);
  s.add('gold_ingot', 2, 4, 2);
  s.add('coal', 15, 25);
}

function alchemist(s: Shelf, tier: number): void {
  const size = potionSize(tier);
  s.add(HEALTH_POTIONS[size] as string, 6, 10);
  s.add(MANA_POTIONS[size] as string, 6, 10);
  if (size > 0) {
    s.add(HEALTH_POTIONS[size - 1] as string, 6, 10);
    s.add(MANA_POTIONS[size - 1] as string, 6, 10);
  }
  s.add('stamina_tonic', 3, 5);
  s.add('antidote', 3, 5);
  s.add('sunleaf_salve', 2, 4);
  s.add('sunleaf', 6, 12);
  for (const herb of s.some(RARE_HERBS, 2)) s.add(herb, 3, 6);
  s.add('glass_vial', 8, 16);
  s.add('slime_gel', 3, 6);
  s.add('aether_dust', 2, 5);
  for (const key of s.some(ELIXIRS, 2)) s.add(key, 1, 2, 1);
  s.add(s.rng.pick(RARE_ELIXIRS), 1, 2, 2);
  s.scroll('alchemy', tier, 0.4, 0);
}

function cook(s: Shelf, tier: number): void {
  s.add('travel_ration', 8, 12);
  for (const key of s.some(PLAIN_MEALS, 3)) s.add(key, 3, 5);
  s.some(FINE_MEALS, 2).forEach((key, i) => s.add(key, 1, 3, i));
  s.add('longtable_feast', 1, 1, 2);
  s.add('grain', 8, 16);
  s.add('wheat', 6, 12);
  for (const key of s.some(LARDER, 4)) s.add(key, 4, 8);
  s.scroll('cooking', tier, 0.4, 0);
}

function stablemaster(s: Shelf, biome: string): void {
  // Whatever the animals of this land like to eat is always in stock.
  const wanted: string[] = [];
  for (const c of creatures.all()) if (c.tame && (c.biomes[biome] ?? 0) > 0 && !wanted.includes(c.tame.food)) wanted.push(c.tame.food);
  for (const key of wanted) s.add(key, 5, 10);
  for (const key of s.some(FEED, 5)) s.add(key, 4, 8);
  s.add('grain', 10, 20);
  s.add('hay_bale', 8, 16);
  s.add('wheat', 8, 16);
}

// ---------------------------------------------------------------- prices

const discountOf = (standing: number): number => STANDINGS[standing]?.discount ?? 0;

/** Price of one unit. Rounded up, so a discount never makes goods worth less than a shop pays for them. */
export const unitPrice = (value: number, standing: number): number => Math.max(1, Math.ceil(value * (1 - discountOf(standing)) - 1e-9));

/** Gold paid for goods with a base selling value. */
export const payout = (sellValue: number, standing: number): number => (sellValue <= 0 ? 0 : Math.max(1, Math.floor(sellValue * (1 + discountOf(standing)) + 1e-9)));
