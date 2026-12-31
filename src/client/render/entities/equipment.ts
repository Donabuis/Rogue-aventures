/**
 * What worn and held gear looks like. Pure: maps item stacks to a small description (armour family,
 * tier, rarity, unique tint) and that description to colours, so the model builders, the geometry
 * cache and the tests all agree on when two characters look the same.
 *
 * Mapping, in short:
 *   head / chest / legs / feet   ItemDef.armorClass picks the family (plate, leather, cloth: distinct shapes),
 *                                ItemDef.tier the palette and ornament level (0 worn .. 6 voidglass)
 *   ring / amulet                a small accent on the hand / at the throat in the tier's colour
 *   unique_<name>                drawn as top-tier gear tinted with the item's own colour
 *   rarity rare and better       a small glowing stud in the rarity colour
 *   tiers starmetal and above    glowing trim
 */
import { items } from '../../../content';
import { RARITIES, RARITY_COLORS, type EquipSlot, type GearInstance, type ItemDef, type ItemStack } from '../../../sim/items/types';

export type ArmorFamily = 'plate' | 'leather' | 'cloth';
export const ARMOR_FAMILIES: readonly ArmorFamily[] = ['plate', 'leather', 'cloth'];
export const ARMOR_SLOTS = ['head', 'chest', 'legs', 'feet'] as const;
export type ArmorSlot = (typeof ARMOR_SLOTS)[number];

export const GEAR_TIER_KEYS: readonly string[] = ['worn', 'copper', 'iron', 'silver', 'starmetal', 'sunstone', 'voidglass'];
export const GEAR_TIER_COUNT = GEAR_TIER_KEYS.length;
/** Tiers from this one up carry glowing accents. */
export const GLOW_TIER = 4;
/** Rarity index (into RARITIES) from which gear shows a rarity-coloured glint. */
export const GLINT_RARITY = 2;
/** Tier whose shapes unique items borrow. */
const UNIQUE_TIER = 5;

/** One worn armour piece or trinket, reduced to what changes its look. */
export interface WornPiece {
  family: ArmorFamily;
  /** 0 worn .. 6 voidglass. */
  tier: number;
  /** Index into RARITIES. Below GLINT_RARITY it does not change the look and is stored as 0. */
  rarity: number;
  /** Colour of a unique item, or -1. */
  tint: number;
}

export interface WornLook {
  head: WornPiece | null;
  chest: WornPiece | null;
  legs: WornPiece | null;
  feet: WornPiece | null;
  ring: WornPiece | null;
  amulet: WornPiece | null;
}

export const NO_GEAR: WornLook = { head: null, chest: null, legs: null, feet: null, ring: null, amulet: null };

const clampTier = (t: number): number => Math.max(0, Math.min(GEAR_TIER_COUNT - 1, Math.floor(t) || 0));

/** Tier named by an item key prefix (`silver_plate_chest`), or -1. */
export function tierFromKey(key: string): number {
  const cut = key.indexOf('_');
  return cut < 0 ? -1 : GEAR_TIER_KEYS.indexOf(key.slice(0, cut));
}

const isUnique = (def: ItemDef | undefined, key: string): boolean => key.startsWith('unique_') || !!def?.tags?.includes('unique');

function rarityIndex(gear: GearInstance | undefined, def: ItemDef | undefined): number {
  const r = RARITIES.indexOf(gear?.rarity ?? def?.rarity ?? 'common');
  return r >= GLINT_RARITY ? r : 0;
}

function familyOf(def: ItemDef | undefined, key: string): ArmorFamily {
  if (def?.armorClass) return def.armorClass;
  for (const f of ARMOR_FAMILIES) if (key.includes(`_${f}_`)) return f;
  return 'leather';
}

/** The look of one equipped stack, or null for an empty slot. Unknown items still get a look from their key. */
export function wornPiece(stack: ItemStack | null | undefined): WornPiece | null {
  if (!stack) return null;
  const def = items.find(stack.key);
  const unique = isUnique(def, stack.key);
  const keyTier = tierFromKey(stack.key);
  const tier = unique ? UNIQUE_TIER : clampTier(def?.tier ?? (keyTier < 0 ? 0 : keyTier));
  return { family: familyOf(def, stack.key), tier, rarity: rarityIndex(stack.gear, def), tint: unique ? (def?.color ?? 0xffd98a) & 0xffffff : -1 };
}

/** The visible gear of an equipment record. Returns NO_GEAR (the same object) when nothing visible is worn. */
export function wornLook(equipment: Partial<Record<EquipSlot, ItemStack | null>> | null | undefined): WornLook {
  if (!equipment) return NO_GEAR;
  const head = wornPiece(equipment.head);
  const chest = wornPiece(equipment.chest);
  const legs = wornPiece(equipment.legs);
  const feet = wornPiece(equipment.feet);
  const ring = wornPiece(equipment.ring);
  const amulet = wornPiece(equipment.amulet);
  if (!head && !chest && !legs && !feet && !ring && !amulet) return NO_GEAR;
  return { head, chest, legs, feet, ring, amulet };
}

/** Equal for two pieces exactly when they look the same. */
export const pieceSignature = (p: WornPiece | null): string => (p ? `${p.family[0]}${p.tier}${p.rarity}${p.tint >= 0 ? p.tint.toString(16) : ''}` : '-');

/**
 * A string that is equal for two looks exactly when they draw the same: the geometry cache key of
 * the worn gear. Empty for no gear.
 */
export function wornSignature(look: WornLook): string {
  if (look === NO_GEAR) return '';
  return `${pieceSignature(look.head)}.${pieceSignature(look.chest)}.${pieceSignature(look.legs)}.${pieceSignature(look.feet)}.${pieceSignature(look.ring)}.${pieceSignature(look.amulet)}`;
}

/** A cheap number that changes when the visible gear of an equipment record may have changed. */
export function equipmentStamp(equipment: Partial<Record<EquipSlot, ItemStack | null>> | null | undefined): number {
  if (!equipment) return 0;
  let h = 0;
  for (const slot of ['head', 'chest', 'legs', 'feet', 'ring', 'amulet', 'mainhand', 'offhand'] as const) {
    const s = equipment[slot];
    h = Math.imul(h, 31) + 7;
    if (!s) continue;
    for (let i = 0; i < s.key.length; i++) h = (Math.imul(h, 33) + s.key.charCodeAt(i)) | 0;
    if (s.gear) h = (Math.imul(h, 33) + RARITIES.indexOf(s.gear.rarity) + 1) | 0;
  }
  return h;
}

// ------------------------------------------------------------------------------------------ colour

export const mixColor = (a: number, b: number, t: number): number => {
  const ch = (shift: number): number => Math.round(((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};
export const darken = (c: number, t: number): number => mixColor(c, 0x0a0812, t);
export const lighten = (c: number, t: number): number => mixColor(c, 0xffffff, t);

export const rarityColor = (index: number): number => parseInt((RARITY_COLORS[RARITIES[index] ?? 'common'] ?? '#ffffff').slice(1), 16);

/** Colours of one piece of gear. `glow` is 0 for tiers that do not glow. */
export interface GearPalette {
  main: number;
  dark: number;
  light: number;
  trim: number;
  /** Colour of glowing accents (also used, unlit, as a highlight on tiers that do not glow). */
  spark: number;
  /** Emissive strength of the accents: 0 below starmetal. */
  glow: number;
}

type Row = [main: number, dark: number, light: number, trim: number, spark: number];

/** Metal: what plate is made of, and the blades, studs and buckles of everything else. */
const METAL: readonly Row[] = [
  [0x8a8176, 0x5e574f, 0xa39a8d, 0x6b4a2e, 0xb8ae9e],
  [0xc47a48, 0x8f5230, 0xe6a36a, 0x5a3a26, 0xf2c08a],
  [0xa9b0ba, 0x747b86, 0xcfd5dc, 0x46546c, 0xe6ebf0],
  [0xdfe6ee, 0x9fb0c4, 0xf8fbfd, 0xd9a441, 0xfff1c0],
  [0x3f6f8a, 0x24435a, 0x66b8d0, 0xbfeef5, 0x6ff2ff],
  [0xe0862e, 0x9a4a1c, 0xffc04a, 0xfff0b0, 0xffd24a],
  [0x4a2f7a, 0x24163f, 0x8a5ae0, 0xc9a8ff, 0xc77dff],
];
/** Leather: hide colours, with the tier's metal as studs. */
const HIDE: readonly Row[] = [
  [0x7a5a3c, 0x553c26, 0x93714e, 0x8a8176, 0xb8ae9e],
  [0x8a5a36, 0x5e3a22, 0xa5714a, 0xc47a48, 0xf2c08a],
  [0x6b4a32, 0x463020, 0x866246, 0xa9b0ba, 0xe6ebf0],
  [0x5f4a3e, 0x3c2e28, 0x7a6456, 0xdfe6ee, 0xfff1c0],
  [0x2f4a55, 0x1c2e38, 0x466a78, 0x66b8d0, 0x6ff2ff],
  [0x8a4a26, 0x5a2c16, 0xa8663a, 0xffc04a, 0xffd24a],
  [0x2e2440, 0x1a1428, 0x46386a, 0x8a5ae0, 0xc77dff],
];
/** Cloth: dyes, with embroidered trim. */
const DYE: readonly Row[] = [
  [0x9a8f7a, 0x6f6656, 0xb5ab96, 0x7a5a3c, 0xd8cfb8],
  [0xb5683c, 0x82452a, 0xd08658, 0xe6c9a0, 0xf2dcb8],
  [0x5f7896, 0x40546e, 0x7e97b4, 0xcfd5dc, 0xe6ebf0],
  [0xe6e9f2, 0xb0b8d0, 0xffffff, 0xd9a441, 0xfff1c0],
  [0x2c6f80, 0x1a4654, 0x4a94a6, 0xa8ecf5, 0x6ff2ff],
  [0xc2452e, 0x862a1c, 0xe0683e, 0xffd98a, 0xffd24a],
  [0x3a2466, 0x221440, 0x5a3c96, 0xc9a8ff, 0xc77dff],
];
const ROWS: Record<ArmorFamily, readonly Row[]> = { plate: METAL, leather: HIDE, cloth: DYE };

const paletteOf = (row: Row, glow: number): GearPalette => ({ main: row[0], dark: row[1], light: row[2], trim: row[3], spark: row[4], glow });

/** Palette of an armour piece: tier colours, or shades of a unique item's own colour with gold trim. */
export function gearPalette(family: ArmorFamily, tier: number, tint = -1): GearPalette {
  if (tint >= 0) {
    return { main: tint, dark: darken(tint, 0.42), light: lighten(tint, 0.35), trim: 0xf2d98a, spark: lighten(tint, 0.55), glow: 1.2 };
  }
  const t = clampTier(tier);
  return paletteOf(ROWS[family][t] as Row, t >= GLOW_TIER ? 1.15 : 0);
}

/** Palette of the metal of a tier: blades, hafts' fittings, shield faces. */
export const metalPalette = (tier: number, tint = -1): GearPalette => gearPalette('plate', tier, tint);

// ----------------------------------------------------------------------------------------- weapons

/** A held item reduced to what changes its model. */
export interface HeldLook {
  /** Model family: a weapon type ('sword', 'bow', ...) or a tool ('pickaxe', ...). */
  type: string;
  tier: number;
  rarity: number;
  tint: number;
}

export const WEAPON_TYPES: readonly string[] = ['sword', 'greatsword', 'axe', 'mace', 'dagger', 'spear', 'bow', 'crossbow', 'staff', 'wand', 'shield', 'tome'];
const TOOL_MODELS: Record<string, string> = { pick: 'pickaxe', axe: 'hatchet', shovel: 'shovel', sickle: 'sickle' };
const TOOL_TIER_KEYS: readonly string[] = ['flint', 'copper', 'iron', 'silver', 'starmetal', 'sunstone'];

/**
 * The tiered look of a weapon, shield, tome or tool item, or null when the item is none of those
 * (potions, materials: they keep their plain models). `gear` adds the rarity glint.
 */
export function heldLook(itemKey: string, gear?: GearInstance): HeldLook | null {
  const def = items.find(itemKey);
  if (!def) return null;
  const unique = isUnique(def, itemKey);
  let type: string | undefined;
  let tier = def.tier ?? tierFromKey(itemKey);
  if (def.weaponType && def.weaponType !== 'fists') type = def.weaponType;
  else if (def.tool) {
    type = TOOL_MODELS[def.tool.kind];
    const cut = itemKey.indexOf('_');
    const toolTier = cut < 0 ? -1 : TOOL_TIER_KEYS.indexOf(itemKey.slice(0, cut));
    // Tool tiers start at flint, one step below copper: draw flint as the worn tier.
    tier = toolTier >= 0 ? toolTier : def.tool.tier;
  }
  if (!type) return null;
  return { type, tier: unique ? UNIQUE_TIER : clampTier(tier < 0 ? 2 : tier), rarity: rarityIndex(gear, def), tint: unique ? def.color & 0xffffff : -1 };
}

export const heldSignature = (h: HeldLook): string => `${h.type}/${h.tier}${h.rarity ? `r${h.rarity}` : ''}${h.tint >= 0 ? `u${h.tint.toString(16)}` : ''}`;
