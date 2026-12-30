import { items, lootTables } from '../../content';
import { clamp } from '../../core/math';
import { LEVEL_CAP, goldDrop, tierForLevel } from '../balance';
import { isGearDef, rollGear, rollRarity } from './gear';
import { TIER_INGOT } from './tiers';
import { GOLD_KEY, type ItemDef, type ItemStack, type LootContext, type LootEntry, type Rarity } from './types';

/** Tables may nest through 'table:<key>' entries; deeper than this is treated as a content loop. */
const MAX_DEPTH = 6;
/** Each point of luck raises the chance of a non-guaranteed entry by this fraction of itself. */
const LUCK_CHANCE = 0.5;
/** Rarity luck gained per creature level above the level cap (high world tiers). */
const OVERLEVEL_LUCK = 0.02;
/** Random gear drops this many levels around the roll's level. */
const GEAR_LEVEL_SPREAD = 1;

const GEAR_CATEGORY_WEIGHT: Array<[kind: string, weight: number]> = [['weapon', 40], ['armor', 45], ['accessory', 15]];

let gearIndex: { size: number; byTier: ItemDef[][] } | null = null;

/** Random-drop gear definitions grouped by tier. Rebuilt when the item registry changes (content packs). */
function gearByTier(tier: number): ItemDef[] {
  if (!gearIndex || gearIndex.size !== items.size) {
    const byTier: ItemDef[][] = [];
    for (const def of items.all()) {
      if (!isGearDef(def) || def.uniqueAffixes || def.tier === undefined) continue;
      (byTier[def.tier] ??= []).push(def);
    }
    gearIndex = { size: items.size, byTier };
  }
  return gearIndex.byTier[tier] ?? [];
}

function matchesGearSpec(def: ItemDef, spec: string): boolean {
  if (spec === 'any') return true;
  if (spec === 'weapon' || spec === 'armor' || spec === 'accessory') return def.kind === spec;
  return def.slot === spec || def.weaponType === spec;
}

/** Health and mana potion sizes by the tier of the level they drop at. */
const HEALTH_POTION_BY_TIER = ['minor_health_potion', 'minor_health_potion', 'health_potion', 'health_potion', 'greater_health_potion', 'greater_health_potion', 'greater_health_potion'];
const MANA_POTION_BY_TIER = ['minor_mana_potion', 'minor_mana_potion', 'mana_potion', 'mana_potion', 'greater_mana_potion', 'greater_mana_potion', 'greater_mana_potion'];

function tieredItem(kind: string, level: number): string | undefined {
  const tier = tierForLevel(level);
  if (kind === 'ingot') return TIER_INGOT[tier];
  if (kind === 'health_potion') return HEALTH_POTION_BY_TIER[tier];
  if (kind === 'mana_potion') return MANA_POTION_BY_TIER[tier];
  return undefined;
}

/**
 * Roll a loot table. Gold comes back as a stack with key GOLD_KEY; gear comes back as rolled
 * instances near `ctx.level`. Unknown tables and unknown items yield nothing rather than throwing,
 * so a content typo never breaks a kill.
 */
export function rollLoot(tableKey: string, ctx: LootContext): ItemStack[] {
  const out: ItemStack[] = [];
  const level = Math.max(1, Math.round(ctx.level));
  const luck = Math.max(0, ctx.luck) + Math.max(0, level - LEVEL_CAP) * OVERLEVEL_LUCK;
  const rng = ctx.rng;

  const push = (key: string, count: number): void => {
    if (count <= 0) return;
    for (const s of out) {
      if (s.key === key && !s.gear) {
        s.count += count;
        return;
      }
    }
    out.push({ key, count });
  };

  const gear = (def: ItemDef, minRarity: Rarity | undefined): void => {
    const gearLevel = clamp(level + rng.int(-GEAR_LEVEL_SPREAD, GEAR_LEVEL_SPREAD), 1, LEVEL_CAP);
    const rarity = rollRarity(rng, luck, minRarity ?? 'common');
    out.push({ key: def.key, count: 1, gear: rollGear(def, gearLevel, rarity, rng.int(1, 0x7fffffff)) });
  };

  const randomGear = (spec: string, minRarity: Rarity | undefined): void => {
    const pool = gearByTier(tierForLevel(clamp(level, 1, LEVEL_CAP)));
    let kind = spec;
    if (spec === 'any') kind = rng.weighted(GEAR_CATEGORY_WEIGHT, (c) => c[1])[0];
    const candidates = pool.filter((d) => matchesGearSpec(d, kind));
    if (candidates.length) gear(rng.pick(candidates), minRarity);
  };

  const resolve = (entry: LootEntry, depth: number): void => {
    const item = entry.item;
    if (item === 'nothing') return;
    if (item === GOLD_KEY) {
      push(GOLD_KEY, Math.max(1, Math.round(goldDrop(level) * rng.range(entry.min ?? 0.6, entry.max ?? 1.4))));
      return;
    }
    const min = entry.min ?? 1;
    const count = rng.int(min, Math.max(min, entry.max ?? min));
    if (item.startsWith('table:')) {
      for (let i = 0; i < count; i++) roll(item.slice(6), depth + 1);
    } else if (item.startsWith('gear:')) {
      for (let i = 0; i < count; i++) randomGear(item.slice(5), entry.minRarity);
    } else if (item.startsWith('tier:')) {
      const key = tieredItem(item.slice(5), level);
      if (key) push(key, count);
    } else {
      const def = items.find(item);
      if (!def) return;
      if (isGearDef(def)) for (let i = 0; i < count; i++) gear(def, entry.minRarity);
      else push(def.key, count);
    }
  };

  const roll = (key: string, depth: number): void => {
    const table = lootTables.find(key);
    if (!table || depth > MAX_DEPTH) return;
    if (table.always) {
      for (const entry of table.always) {
        const chance = entry.chance ?? 1;
        if (chance >= 1 || rng.next() < chance * (1 + LUCK_CHANCE * luck)) resolve(entry, depth);
      }
    }
    const pool = table.pool;
    if (!pool || pool.length === 0) return;
    const rolls = table.rolls ?? 1;
    const n = typeof rolls === 'number' ? rolls : rng.int(rolls[0], rolls[1]);
    for (let i = 0; i < n; i++) resolve(rng.weighted(pool, (e) => e.weight ?? 1), depth);
  };

  roll(tableKey, 0);
  return out;
}
