import type { ToolKind } from '../../../content/blocks';
import { ARMOR_SLOT_WEIGHT, TIER_NAMES, armorSetArmor, armorSetHp, itemValueScale, weaponPower } from '../../balance';
import type { StatKey } from '../../stats/types';
import {
  ARMOR_CLASS_FACTOR, ARMOR_CLASS_USERS, TIER_COLORS, TIER_COUNT, TIER_KEYS, TIER_MIN_LEVEL, TOOL_TIER_KEYS, TOOL_TIER_NAMES, TWO_HANDED_POWER,
} from '../tiers';
import type { ArmorClass, EquipSlot, ItemDef, WeaponType } from '../types';

/**
 * Tiered gear and tools, generated from a few profiles.
 *
 * Keys: weapons and offhands `<tier>_<weaponType>` (iron_sword, voidglass_tome); armour
 * `<tier>_<line>_<slot>` (silver_plate_chest, worn_cloth_feet); accessories `<tier>_ring` and
 * `<tier>_amulet`; tools `<material>_<tool>` (flint_pickaxe .. sunstone_sickle).
 *
 * `baseStats` are the stats of a common item at item level 1. Instances scale them with the balance
 * curves (see ../gear.ts), so a weapon's power is weaponPower(1) times its profile multiplier here.
 */

type Stats = Partial<Record<StatKey, number>>;

const POWER_1 = weaponPower(1, 'common');
const ARMOR_1 = armorSetArmor(1, 'common');
const HP_1 = armorSetHp(1, 'common');

interface WeaponProfile {
  type: WeaponType;
  noun: string;
  /** Joins the tier name to the noun for tiers above Worn ("Silver-bound Tome"). */
  joiner?: string;
  slot: 'mainhand' | 'offhand';
  twoHanded?: boolean;
  stats: Stats;
  /** Gold value in multiples of itemValueScale. */
  worth: number;
  basicAbility?: string;
  description: string;
}

const WEAPONS: WeaponProfile[] = [
  { type: 'sword', noun: 'Sword', slot: 'mainhand', worth: 4, stats: { power: POWER_1, critChance: 0.03 }, description: 'A balanced blade: steady damage with a keen edge.' },
  { type: 'greatsword', noun: 'Greatsword', slot: 'mainhand', twoHanded: true, worth: 5.5, stats: { power: POWER_1 * TWO_HANDED_POWER, critDamage: 0.1 }, description: 'A two-handed blade that trades the shield for reach and weight.' },
  { type: 'axe', noun: 'Axe', slot: 'mainhand', worth: 4, stats: { power: POWER_1 * 1.05, critDamage: 0.12 }, description: 'A bearded war axe. Its critical hits bite deep.' },
  { type: 'mace', noun: 'Mace', slot: 'mainhand', worth: 4, stats: { power: POWER_1 * 1.04, poisePower: 0.15 }, description: 'A flanged mace that breaks an enemy\'s footing.' },
  { type: 'dagger', noun: 'Dagger', slot: 'mainhand', worth: 3.6, stats: { power: POWER_1 * 0.92, critChance: 0.06, backstab: 0.15 }, basicAbility: 'shade_stab1', description: 'A quick blade that rewards striking from behind.' },
  { type: 'spear', noun: 'Spear', slot: 'mainhand', twoHanded: true, worth: 5, stats: { power: POWER_1 * 1.2, haste: 0.05 }, basicAbility: 'shade_stab1', description: 'A long two-handed spear, fast for its reach.' },
  { type: 'bow', noun: 'Bow', joiner: '-braced ', slot: 'mainhand', twoHanded: true, worth: 5, stats: { power: POWER_1 * TWO_HANDED_POWER, critChance: 0.03 }, description: 'A hunting bow with an easy draw.' },
  { type: 'crossbow', noun: 'Crossbow', slot: 'mainhand', twoHanded: true, worth: 5.5, stats: { power: POWER_1 * 1.3, critDamage: 0.15, haste: -0.05 }, description: 'Slow to span, but its bolts hit like a hammer.' },
  { type: 'staff', noun: 'Staff', joiner: '-shod ', slot: 'mainhand', twoHanded: true, worth: 5.5, stats: { power: POWER_1 * TWO_HANDED_POWER, maxMp: 10, mpRegen: 0.4 }, description: 'A two-handed focus that deepens the well of mana.' },
  { type: 'wand', noun: 'Wand', joiner: '-tipped ', slot: 'mainhand', worth: 4, stats: { power: POWER_1, haste: 0.04, mpRegen: 0.3 }, description: 'A light focus for quick casting, leaving a hand free for a tome.' },
  { type: 'shield', noun: 'Shield', slot: 'offhand', worth: 3, stats: { armor: ARMOR_1 * 0.25, maxHp: HP_1 * 0.15, blockPower: 0.1 }, description: 'Carried in the off hand. Makes guarding stop more of every blow.' },
  { type: 'tome', noun: 'Tome', joiner: '-bound ', slot: 'offhand', worth: 3, stats: { power: POWER_1 * 0.25, maxMp: 8, resist: ARMOR_1 * 0.1 }, description: 'An off-hand book of workings that feeds a caster\'s reserves.' },
];

const tierName = (tier: number, noun: string, joiner = ' '): string => (tier === 0 ? `${TIER_NAMES[0]} ${noun}` : `${TIER_NAMES[tier]}${joiner}${noun}`);
const tierValue = (tier: number, worth: number): number => Math.round(itemValueScale(TIER_MIN_LEVEL[tier] as number) * worth);

function weapon(p: WeaponProfile, tier: number): ItemDef {
  return {
    key: `${TIER_KEYS[tier]}_${p.type}`, name: tierName(tier, p.noun, p.joiner), description: p.description, kind: 'weapon',
    icon: p.type, color: TIER_COLORS[tier] as number, model: `item:${p.type}`, stack: 1, value: tierValue(tier, p.worth), tier,
    slot: p.slot, weaponType: p.type, ...(p.twoHanded ? { twoHanded: true } : {}), baseStats: { ...p.stats },
    ...(p.basicAbility ? { basicAbility: p.basicAbility } : {}),
  };
}

const ARMOR_SLOTS = ['head', 'chest', 'legs', 'feet'] as const;
type ArmorSlot = (typeof ARMOR_SLOTS)[number];

interface ArmorLine {
  line: ArmorClass;
  /** Tier adjective for tiers above Worn. */
  adjective: (tierName: string) => string;
  nouns: Record<ArmorSlot, string>;
  /** Extra stats of a whole set at item level 1, split across the slots by ARMOR_SLOT_WEIGHT. */
  setExtras: Stats;
  colorShift: number;
  description: string;
}

const ARMOR_LINES: ArmorLine[] = [
  {
    line: 'plate', adjective: (t) => t, nouns: { head: 'Helm', chest: 'Cuirass', legs: 'Greaves', feet: 'Sabatons' }, setExtras: {}, colorShift: 0,
    description: 'Plate armour. The heaviest protection there is.',
  },
  {
    line: 'leather', adjective: (t) => `${t}-studded`, nouns: { head: 'Hood', chest: 'Jerkin', legs: 'Leggings', feet: 'Boots' },
    setExtras: { maxStamina: 10 }, colorShift: -0x101810,
    description: 'Leather armour. Light enough to run and roll in all day.',
  },
  {
    line: 'cloth', adjective: (t) => `${t}-thread`, nouns: { head: 'Cowl', chest: 'Robe', legs: 'Breeches', feet: 'Slippers' },
    setExtras: { maxMp: 20, resist: ARMOR_1 * 0.55 }, colorShift: 0x0c0c18,
    description: 'Woven cloth. Thin against blades, but it turns magic and holds mana.',
  },
];

const SLOT_WORTH: Record<ArmorSlot, number> = { head: 2.5, chest: 4, legs: 3, feet: 2 };

const shiftColor = (color: number, shift: number): number => {
  const ch = (c: number, d: number): number => Math.min(255, Math.max(0, c + d));
  const sign = shift < 0 ? -1 : 1;
  const s = Math.abs(shift);
  return (ch((color >> 16) & 255, sign * ((s >> 16) & 255)) << 16) | (ch((color >> 8) & 255, sign * ((s >> 8) & 255)) << 8) | ch(color & 255, sign * (s & 255));
};

function armor(l: ArmorLine, slot: ArmorSlot, tier: number): ItemDef {
  const w = ARMOR_SLOT_WEIGHT[slot];
  const stats: Stats = { armor: ARMOR_1 * ARMOR_CLASS_FACTOR[l.line] * w, maxHp: HP_1 * w };
  for (const k in l.setExtras) stats[k] = (l.setExtras[k] as number) * w;
  return {
    key: `${TIER_KEYS[tier]}_${l.line}_${slot}`,
    name: tier === 0 ? `${TIER_NAMES[0]} ${l.nouns[slot]}` : `${l.adjective(TIER_NAMES[tier] as string)} ${l.nouns[slot]}`,
    description: l.description, kind: 'armor', icon: slot, color: shiftColor(TIER_COLORS[tier] as number, l.colorShift), stack: 1,
    value: tierValue(tier, SLOT_WORTH[slot]), tier, slot, armorClass: l.line, classes: [...ARMOR_CLASS_USERS[l.line]], baseStats: stats,
  };
}

function accessory(slot: 'ring' | 'amulet', tier: number): ItemDef {
  const ring = slot === 'ring';
  return {
    key: `${TIER_KEYS[tier]}_${slot}`, name: tierName(tier, ring ? 'Ring' : 'Amulet'), kind: 'accessory', icon: slot,
    description: ring ? 'A plain band that sharpens every strike a little.' : 'A charm worn at the throat for a sturdier heart.',
    color: TIER_COLORS[tier] as number, stack: 1, value: tierValue(tier, ring ? 3.5 : 4), tier, slot,
    baseStats: ring ? { power: POWER_1 * 0.1, critChance: 0.01 } : { maxHp: HP_1 * 0.15, maxMp: 4 },
  };
}

const TOOLS: Array<{ suffix: string; noun: string; kind: ToolKind; icon: string; description: string }> = [
  { suffix: 'pickaxe', noun: 'Pickaxe', kind: 'pick', icon: 'pickaxe', description: 'Breaks stone and ore. Better picks cut harder rock.' },
  { suffix: 'hatchet', noun: 'Hatchet', kind: 'axe', icon: 'hatchet', description: 'Fells trees and takes apart anything wooden.' },
  { suffix: 'shovel', noun: 'Shovel', kind: 'shovel', icon: 'shovel', description: 'Digs soil, sand, snow and gravel.' },
  { suffix: 'sickle', noun: 'Sickle', kind: 'sickle', icon: 'sickle', description: 'Clears leaves, thatch and undergrowth.' },
];
const TOOL_SPEED = [2.2, 3, 4, 5.2, 6.6, 8.2];

function tool(t: (typeof TOOLS)[number], tier: number): ItemDef {
  return {
    key: `${TOOL_TIER_KEYS[tier]}_${t.suffix}`, name: `${TOOL_TIER_NAMES[tier]} ${t.noun}`, description: t.description, kind: 'tool',
    icon: t.icon, color: tier === 0 ? 0x6f6a66 : (TIER_COLORS[tier] as number), stack: 1, value: tierValue(tier, 2.5), tier,
    tool: { kind: t.kind, tier, speed: TOOL_SPEED[tier] as number },
  };
}

export const GEAR_ITEMS: ItemDef[] = [];
for (let tier = 0; tier < TIER_COUNT; tier++) {
  for (const p of WEAPONS) GEAR_ITEMS.push(weapon(p, tier));
  for (const l of ARMOR_LINES) for (const slot of ARMOR_SLOTS) GEAR_ITEMS.push(armor(l, slot, tier));
  GEAR_ITEMS.push(accessory('ring', tier), accessory('amulet', tier));
}
for (let tier = 0; tier < TOOL_TIER_KEYS.length; tier++) for (const t of TOOLS) GEAR_ITEMS.push(tool(t, tier));

/** Weapon and offhand types that exist in every tier. */
export const GEAR_WEAPON_TYPES: WeaponType[] = WEAPONS.map((p) => p.type);

/** Base stats of a weapon type at item level 1, for unique items built on the same chassis. */
export function weaponChassis(type: WeaponType): Pick<ItemDef, 'slot' | 'weaponType' | 'twoHanded' | 'baseStats' | 'basicAbility' | 'model' | 'icon'> {
  const p = WEAPONS.find((w) => w.type === type);
  if (!p) throw new Error(`no weapon profile for "${type}"`);
  return {
    slot: p.slot, weaponType: p.type, ...(p.twoHanded ? { twoHanded: true } : {}), baseStats: { ...p.stats },
    ...(p.basicAbility ? { basicAbility: p.basicAbility } : {}), model: `item:${p.type}`, icon: p.type,
  };
}

/** Base stats of an armour piece at item level 1. */
export function armorChassis(line: ArmorClass, slot: ArmorSlot): Pick<ItemDef, 'slot' | 'armorClass' | 'classes' | 'baseStats' | 'icon'> {
  const l = ARMOR_LINES.find((a) => a.line === line) as ArmorLine;
  const base = armor(l, slot, 0);
  return { slot: slot as EquipSlot, armorClass: line, classes: base.classes, baseStats: base.baseStats, icon: slot };
}
