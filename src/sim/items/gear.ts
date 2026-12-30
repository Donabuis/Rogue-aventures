import { items } from '../../content';
import { Rng, hash32, hashString } from '../../core/rng';
import { clamp } from '../../core/math';
import { AFFIX_COUNT, LEVEL_CAP, RARITY_MUL, armorSetArmor, armorSetHp, itemValueScale, tierForLevel, weaponPower } from '../balance';
import type { StatKey, StatMod } from '../stats/types';
import { TIER_INGOT, TIER_MIN_LEVEL } from './tiers';
import { type Affix, type EquipSlot, type GearInstance, type ItemDef, type ItemStack, MAX_UPGRADE, RARITIES, type Rarity, type UpgradeCost } from './types';

/**
 * Gear rules: how an ItemDef plus a GearInstance (level, rarity, affixes, upgrades) becomes stats,
 * a name and a price. Everything here is a pure function of its arguments, so an instance rolled
 * from a seed is identical on every machine and after every reload.
 */

/** Stats that are fractions or multipliers: they do not grow with item level and are shown as percentages. */
const RATIO_STATS = new Set<string>([
  'critChance', 'critDamage', 'haste', 'moveSpeed', 'lifesteal', 'luck', 'xpGain', 'goldFind', 'jumpPower', 'glideSpeed', 'climbSpeed',
  'swimSpeed', 'gatherSpeed', 'tamePower', 'backstab', 'blockPower', 'physicalPower', 'firePower', 'frostPower', 'shockPower',
  'naturePower', 'shadowPower', 'radiantPower', 'dotPower', 'healPower', 'poisePower', 'thorns',
]);
export const isRatioStat = (stat: StatKey): boolean => RATIO_STATS.has(stat);

/** Levels of base stats added by one forge upgrade step. */
export const UPGRADE_LEVELS = 2;

/** Growth of a base stat from item level 1 to `level`, following the balance curves. */
function levelScale(stat: StatKey, level: number): number {
  if (RATIO_STATS.has(stat)) return 1;
  switch (stat) {
    case 'power': return weaponPower(level, 'common') / weaponPower(1, 'common');
    case 'armor':
    case 'resist': return armorSetArmor(level, 'common') / armorSetArmor(1, 'common');
    case 'maxHp': return armorSetHp(level, 'common') / armorSetHp(1, 'common');
    case 'maxMp':
    case 'maxStamina': return 1 + 0.25 * (level - 1);
    default: return 1 + 0.08 * (level - 1);
  }
}

/** Resource pools are whole numbers everywhere else in the game, so gear never adds a fraction of a point to them. */
const WHOLE_STATS = new Set<string>(['maxHp', 'maxMp', 'maxStamina']);

const round = (v: number, stat: StatKey): number =>
  RATIO_STATS.has(stat) ? Math.round(v * 1000) / 1000 : WHOLE_STATS.has(stat) ? Math.round(v) : Math.round(v * 10) / 10;

/** Base stats of a gear instance (before affixes): the definition's level-1 stats scaled by level, upgrades and rarity. */
export function gearBaseStats(def: ItemDef, gear: GearInstance): Record<string, number> {
  const out: Record<string, number> = {};
  const base = def.baseStats;
  if (!base) return out;
  const level = gear.level + UPGRADE_LEVELS * gear.upgrade;
  const rarity = RARITY_MUL[gear.rarity];
  for (const stat in base) {
    const v = base[stat] as number;
    out[stat] = round(RATIO_STATS.has(stat) ? v : v * levelScale(stat, level) * rarity, stat);
  }
  return out;
}

/** Stat modifiers a gear stack grants while equipped. Empty for anything that is not gear. */
export function gearMods(stack: ItemStack): StatMod[] {
  const def = items.find(stack.key);
  const gear = stack.gear;
  if (!def || !gear) return [];
  const total = gearBaseStats(def, gear);
  for (const a of gear.affixes) total[a.stat] = (total[a.stat] ?? 0) + a.value;
  const mods: StatMod[] = [];
  for (const stat in total) {
    const v = total[stat] as number;
    if (v !== 0) mods.push({ stat, add: round(v, stat) });
  }
  return mods;
}

// ---------------------------------------------------------------- affixes

export interface AffixDef {
  stat: StatKey;
  /** Item tags it may roll on (see affixTags). */
  on: string[];
  /** Value at the middle of the roll range: `base + perLevel * itemLevel`. */
  base: number;
  perLevel: number;
  weight: number;
  /** Name fragments for generated item names. */
  prefix: string;
  suffix: string;
}

/** Roll range around an affix's nominal value. */
export const AFFIX_ROLL: readonly [number, number] = [0.75, 1.25];
/** Unique items always carry their affixes at this point of the roll range. */
const UNIQUE_ROLL = 1.15;

const affix = (stat: StatKey, on: string[], base: number, perLevel: number, weight: number, prefix: string, suffix: string): AffixDef =>
  ({ stat, on, base, perLevel, weight, prefix, suffix });

export const AFFIXES: AffixDef[] = [
  affix('power', ['weapon', 'caster', 'accessory'], 0.5, 0.3, 10, 'Fierce', 'of Might'),
  affix('maxHp', ['armor', 'shield', 'accessory'], 4, 3, 10, 'Stalwart', 'of the Bear'),
  affix('armor', ['armor', 'shield', 'ring'], 1, 0.9, 8, 'Ironbound', 'of the Rampart'),
  affix('resist', ['armor', 'offhand', 'accessory'], 1, 0.9, 7, 'Warded', 'of Warding'),
  affix('critChance', ['weapon', 'accessory', 'head'], 0.04, 0, 7, 'Keen', 'of Precision'),
  affix('critDamage', ['weapon', 'accessory'], 0.12, 0, 6, 'Cruel', 'of Ruin'),
  affix('haste', ['weapon', 'accessory', 'feet'], 0.05, 0, 6, 'Swift', 'of the Gale'),
  affix('moveSpeed', ['feet', 'legs'], 0.05, 0, 6, 'Fleet', 'of the Hare'),
  affix('maxMp', ['caster', 'cloth', 'accessory', 'head'], 3, 2, 7, 'Brimming', 'of the Wellspring'),
  affix('mpRegen', ['caster', 'cloth', 'amulet'], 0.3, 0.05, 6, 'Flowing', 'of the Tide'),
  affix('maxStamina', ['leather', 'plate', 'accessory', 'legs'], 4, 0.8, 6, 'Tireless', 'of the Long Road'),
  affix('staminaRegen', ['leather', 'legs', 'feet', 'ring'], 1.5, 0.1, 5, 'Restless', 'of Second Wind'),
  affix('hpRegen', ['chest', 'amulet', 'shield', 'plate'], 0.3, 0.06, 5, 'Mending', 'of Renewal'),
  affix('lifesteal', ['melee', 'ring'], 0.03, 0, 3, 'Thirsting', 'of the Leech'),
  affix('luck', ['accessory', 'head'], 0.08, 0, 4, 'Fortunate', 'of Fortune'),
  affix('goldFind', ['accessory', 'feet'], 0.1, 0, 4, 'Gilded', 'of the Magpie'),
  affix('xpGain', ['amulet', 'head'], 0.05, 0, 3, 'Studied', 'of Insight'),
  affix('physicalPower', ['melee', 'ranged', 'ring'], 0.06, 0, 6, 'Honed', 'of the Edge'),
  affix('firePower', ['caster', 'accessory'], 0.08, 0, 4, 'Smouldering', 'of Embers'),
  affix('frostPower', ['caster', 'accessory'], 0.08, 0, 4, 'Rimed', 'of Winter'),
  affix('shockPower', ['caster', 'accessory'], 0.08, 0, 4, 'Crackling', 'of Storms'),
  affix('naturePower', ['ranged', 'caster', 'accessory'], 0.08, 0, 3, 'Verdant', 'of Thorns'),
  affix('shadowPower', ['melee', 'caster', 'accessory'], 0.08, 0, 3, 'Umbral', 'of Dusk'),
  affix('radiantPower', ['melee', 'caster', 'shield', 'accessory'], 0.08, 0, 3, 'Gleaming', 'of Dawn'),
  affix('backstab', ['melee', 'leather', 'ring'], 0.12, 0, 4, 'Treacherous', 'of the Unseen'),
  affix('blockPower', ['shield', 'plate'], 0.05, 0, 4, 'Unyielding', 'of the Bulwark'),
  affix('dotPower', ['weapon', 'accessory'], 0.1, 0, 3, 'Festering', 'of Lingering'),
  affix('healPower', ['caster', 'cloth', 'amulet'], 0.1, 0, 3, 'Kindly', 'of Mercy'),
  affix('poisePower', ['melee', 'plate'], 0.12, 0, 3, 'Staggering', 'of the Avalanche'),
  affix('thorns', ['shield', 'chest'], 0.08, 0, 3, 'Barbed', 'of Reprisal'),
  affix('gatherSpeed', ['accessory'], 0.1, 0, 2, 'Industrious', 'of the Delver'),
  affix('tamePower', ['amulet', 'leather'], 0.1, 0, 2, 'Gentle', 'of the Herd'),
];
const AFFIX_BY_STAT = new Map(AFFIXES.map((a) => [a.stat as string, a]));

const MELEE = new Set(['sword', 'greatsword', 'axe', 'mace', 'dagger', 'spear', 'fists']);

/** Tags describing a gear definition, matched against AffixDef.on. */
export function affixTags(def: ItemDef): string[] {
  const tags: string[] = [];
  const w = def.weaponType;
  if (w === 'shield') tags.push('offhand', 'shield');
  else if (w === 'tome') tags.push('offhand', 'caster');
  else if (w === 'staff' || w === 'wand') tags.push('weapon', 'caster');
  else if (w === 'bow' || w === 'crossbow') tags.push('weapon', 'ranged');
  else if (w && MELEE.has(w)) tags.push('weapon', 'melee');
  else if (def.slot === 'ring' || def.slot === 'amulet') tags.push('accessory', def.slot);
  else if (def.slot === 'mainhand') tags.push('weapon');
  else if (def.slot === 'offhand') tags.push('offhand');
  else if (def.slot) {
    tags.push('armor', def.slot);
    if (def.armorClass) tags.push(def.armorClass);
  }
  return tags;
}

/** Affixes that can roll on a gear definition. */
export function affixPool(def: ItemDef): AffixDef[] {
  const tags = affixTags(def);
  return AFFIXES.filter((a) => a.on.some((t) => tags.includes(t)));
}

const affixValue = (a: AffixDef, level: number, roll: number): Affix => {
  const value = round((a.base + a.perLevel * level) * roll, a.stat);
  return RATIO_STATS.has(a.stat) ? { stat: a.stat, value, pct: true } : { stat: a.stat, value };
};

// ---------------------------------------------------------------- rarity

const RARITY_WEIGHT: Record<Rarity, number> = { common: 600, uncommon: 270, rare: 95, epic: 28, legendary: 6, mythic: 1 };

/** Weighted rarity roll. Each rarity step above common is `1 + luck` times likelier; nothing below `floor` is rolled. */
export function rollRarity(rng: Rng, luck: number, floor: Rarity = 'common'): Rarity {
  const from = RARITIES.indexOf(floor);
  const boost = 1 + Math.max(-0.5, luck);
  let total = 0;
  for (let i = from; i < RARITIES.length; i++) total += RARITY_WEIGHT[RARITIES[i] as Rarity] * Math.pow(boost, i);
  let r = rng.next() * total;
  for (let i = from; i < RARITIES.length; i++) {
    r -= RARITY_WEIGHT[RARITIES[i] as Rarity] * Math.pow(boost, i);
    if (r < 0) return RARITIES[i] as Rarity;
  }
  return RARITIES[RARITIES.length - 1] as Rarity;
}

export const maxRarity = (a: Rarity, b: Rarity): Rarity => (RARITIES.indexOf(a) >= RARITIES.indexOf(b) ? a : b);

// ---------------------------------------------------------------- names

const NAME_HEAD = ['Ember', 'Gale', 'Dusk', 'Thorn', 'Rime', 'Storm', 'Hollow', 'Sun', 'Moon', 'Ash', 'Grave', 'Star', 'Mist', 'Briar', 'Dawn', 'Night', 'Wild', 'Stone', 'Tide', 'Cinder'];
const NAME_TAIL = ['song', 'fang', 'bloom', 'wake', 'brand', 'vow', 'spite', 'reach', 'fall', 'heart', 'shard', 'call', 'rest', 'mark', 'weave', 'crest', 'howl', 'veil', 'grasp', 'oath'];

/** Generated name for a rolled instance, or undefined when the plain definition name is used (common gear, uniques). */
function generateName(def: ItemDef, rarity: Rarity, affixes: Affix[], rng: Rng): string | undefined {
  if (def.uniqueAffixes || rarity === 'common') return undefined;
  const first = AFFIX_BY_STAT.get(affixes[0]?.stat ?? '');
  const second = AFFIX_BY_STAT.get(affixes[1]?.stat ?? '');
  if (rarity === 'uncommon') return first ? `${first.prefix} ${def.name}` : undefined;
  if (rarity === 'rare') return first && second ? `${first.prefix} ${def.name} ${second.suffix}` : undefined;
  return `${rng.pick(NAME_HEAD)}${rng.pick(NAME_TAIL)}, ${def.name}`;
}

/** Name of a stack as shown to the player: generated or unique gear names, upgrade steps, plain item names. */
export function displayName(stack: ItemStack): string {
  const def = items.find(stack.key);
  const base = stack.gear?.name ?? def?.name ?? stack.key;
  return stack.gear && stack.gear.upgrade > 0 ? `${base} +${stack.gear.upgrade}` : base;
}

export function rarityOf(stack: ItemStack): Rarity {
  return stack.gear?.rarity ?? items.find(stack.key)?.rarity ?? 'common';
}

// ---------------------------------------------------------------- creation

/** Gear is anything worn or wielded in an equipment slot. Tools are not gear: they work from the bag. */
export const isGearDef = (def: ItemDef | undefined): def is ItemDef & { slot: EquipSlot } => !!def && !!def.slot;

/**
 * Roll a gear instance. Everything random (rarity when not given, affixes, their values, the name)
 * comes from `seed`, so the same arguments always produce the same item.
 */
export function rollGear(def: ItemDef, level: number, rarity: Rarity | undefined, seed: number): GearInstance {
  const rng = new Rng(hash32((seed >>> 0) ^ hashString(def.key)));
  const lvl = clamp(Math.round(level), 1, LEVEL_CAP);
  const floor = def.rarity ?? 'common';
  const finalRarity = def.uniqueAffixes ? floor : rarity ? maxRarity(rarity, floor) : rollRarity(rng, 0, floor);
  const affixes: Affix[] = [];
  if (def.uniqueAffixes) {
    for (const stat of def.uniqueAffixes) {
      const a = AFFIX_BY_STAT.get(stat);
      if (a) affixes.push(affixValue(a, lvl, UNIQUE_ROLL));
    }
  } else {
    const pool = affixPool(def);
    for (let n = AFFIX_COUNT[finalRarity]; n > 0 && pool.length > 0; n--) {
      const pick = rng.weighted(pool, (a) => a.weight);
      pool.splice(pool.indexOf(pick), 1);
      affixes.push(affixValue(pick, lvl, rng.range(AFFIX_ROLL[0], AFFIX_ROLL[1])));
    }
  }
  const gear: GearInstance = { level: lvl, rarity: finalRarity, affixes, seed: seed >>> 0, upgrade: 0 };
  const name = generateName(def, finalRarity, affixes, rng);
  if (name) gear.name = name;
  return gear;
}

// ---------------------------------------------------------------- value and upgrades

const RARITY_VALUE: Record<Rarity, number> = { common: 1, uncommon: 1.6, rare: 2.8, epic: 5, legendary: 9, mythic: 15 };
/** Fraction of an item's value a vendor pays for it. */
export const SELL_FRACTION = 0.3;

/** Gold value of a whole stack. Gear is priced by its item level, rarity and upgrades. */
export function stackValue(stack: ItemStack): number {
  const def = items.find(stack.key);
  if (!def) return 0;
  const gear = stack.gear;
  if (!gear) return def.value * stack.count;
  const reference = itemValueScale(TIER_MIN_LEVEL[def.tier ?? 0] ?? 1);
  return Math.max(1, Math.round((def.value * itemValueScale(gear.level) / reference) * RARITY_VALUE[gear.rarity] * (1 + 0.25 * gear.upgrade)));
}

export const buyValue = (stack: ItemStack): number => stackValue(stack);
export function sellValue(stack: ItemStack): number {
  const value = stackValue(stack);
  return value <= 0 ? 0 : Math.max(1, Math.floor(value * SELL_FRACTION));
}

/** Ingot a piece of gear is upgraded with: its own tier's, or the tier of its level for tierless uniques. */
const upgradeIngot = (def: ItemDef, gear: GearInstance): string => TIER_INGOT[def.tier ?? tierForLevel(gear.level)] as string;

export function upgradeCost(stack: ItemStack): UpgradeCost | null {
  const def = items.find(stack.key);
  const gear = stack.gear;
  if (!def || !gear || gear.upgrade >= MAX_UPGRADE) return null;
  const step = gear.upgrade + 1;
  const cost: UpgradeCost = {
    gold: Math.round(itemValueScale(gear.level) * 3 * step),
    items: [{ item: upgradeIngot(def, gear), count: 1 + Math.floor(step / 2) }],
  };
  if (step > MAX_UPGRADE / 2) cost.items.push({ item: 'polished_gem', count: step - MAX_UPGRADE / 2 });
  return cost;
}

/** Apply one upgrade step. Each step is worth UPGRADE_LEVELS item levels of base stats. */
export function upgradeGear(stack: ItemStack): boolean {
  const gear = stack.gear;
  if (!gear || gear.upgrade >= MAX_UPGRADE) return false;
  gear.upgrade++;
  return true;
}
