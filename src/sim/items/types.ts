import type { Vec3 } from '../../core/math';
import type { Entity } from '../../core/entity';
import type { Rng } from '../../core/rng';
import type { ToolKind } from '../../content/blocks';
import type { StatKey, StatMod } from '../stats/types';

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITIES: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
export const RARITY_COLORS: Record<Rarity, string> = {
  common: '#c9c9c9', uncommon: '#5fd35f', rare: '#4f9dff', epic: '#b76bff', legendary: '#ffa53a', mythic: '#ff5a7a',
};

export type ItemKind = 'weapon' | 'armor' | 'accessory' | 'tool' | 'consumable' | 'food' | 'material' | 'block' | 'key' | 'quest';
export type EquipSlot = 'mainhand' | 'offhand' | 'head' | 'chest' | 'legs' | 'feet' | 'ring' | 'amulet';
export const EQUIP_SLOTS: EquipSlot[] = ['mainhand', 'offhand', 'head', 'chest', 'legs', 'feet', 'ring', 'amulet'];
export type WeaponType = 'sword' | 'greatsword' | 'axe' | 'mace' | 'dagger' | 'spear' | 'bow' | 'crossbow' | 'staff' | 'wand' | 'shield' | 'tome' | 'fists';

/** What using a consumable does. */
export type UseEffect =
  | { type: 'heal'; hp?: number; mp?: number; stamina?: number; pct?: boolean }
  | { type: 'status'; status: string; duration?: number }
  | { type: 'food'; hp: number; duration: number; mods?: StatMod[] }
  | { type: 'tame'; power: number }
  | { type: 'recall' }
  | { type: 'unlock'; key: string; tier: number }
  | { type: 'learnRecipe'; recipe: string };

export interface ItemDef {
  key: string;
  name: string;
  description?: string;
  kind: ItemKind;
  /** Icon id for the UI icon renderer (shape) and its main colour (0xRRGGBB). */
  icon: string;
  color: number;
  /** Voxel model key for the held / dropped item. Falls back to a generic model per kind. */
  model?: string;
  /** Maximum stack size. Gear is always 1. */
  stack: number;
  /** Base gold value of one unit. */
  value: number;
  /** Fixed rarity for non-gear, or the minimum rarity for gear. */
  rarity?: Rarity;
  /** Material / gear tier, 0 = starter. */
  tier?: number;
  // --- gear
  slot?: EquipSlot;
  weaponType?: WeaponType;
  twoHanded?: boolean;
  /** Class keys that can equip it. Omit for everyone. */
  classes?: string[];
  /** Stats at item level 1; scaled by item level and rarity when an instance is created. */
  baseStats?: Partial<Record<StatKey, number>>;
  /** First ability of the basic attack chain this weapon grants. */
  basicAbility?: string;
  // --- tools
  tool?: { kind: ToolKind; tier: number; speed: number };
  // --- consumables
  use?: UseEffect;
  useCooldown?: number;
  // --- placeable
  placesBlock?: number;
  tags?: string[];
}

export interface Affix {
  stat: StatKey;
  value: number;
  /** True when `value` is a fractional (percentage) bonus. */
  pct?: boolean;
}

/** Rolled properties of one piece of gear. Gear never loses power when you travel. */
export interface GearInstance {
  level: number;
  rarity: Rarity;
  affixes: Affix[];
  seed: number;
  /** Upgrade steps applied at a forge, each adds a few item levels worth of stats. */
  upgrade: number;
  /** Custom name for unique or renamed items. */
  name?: string;
}

export interface ItemStack {
  key: string;
  count: number;
  gear?: GearInstance;
}

export const INVENTORY_SIZE = 40;

export interface InventoryComponent {
  slots: Array<ItemStack | null>;
  equipment: Partial<Record<EquipSlot, ItemStack | null>>;
  gold: number;
  /** Inventory slot indices bound to quick-use keys. */
  quick: Array<number | null>;
}

export interface DropComponent {
  stack: ItemStack;
  /** Seconds before it can be picked up. */
  pickupDelay: number;
  /** Only this entity may pick it up, if set. */
  ownerId: number | null;
  ttl: number;
}

export interface LootEntry {
  /** Item key, or `table:<key>` to roll another table, or `gear:<slot or weaponType or any>` for random gear, or `gold`. */
  item: string;
  weight?: number;
  /** Independent drop chance 0..1 (used instead of weight for guaranteed/independent rolls). */
  chance?: number;
  min?: number;
  max?: number;
  /** Rarity floor for gear rolls. */
  minRarity?: Rarity;
}

export interface LootTableDef {
  key: string;
  /** Each entry with `chance` is rolled independently. */
  always?: LootEntry[];
  /** `rolls` picks are made from the weighted pool. */
  pool?: LootEntry[];
  rolls?: number | [number, number];
}

export interface RecipeDef {
  key: string;
  /** Station interact id required ('workbench', 'forge', 'alchemy', 'cooking', 'loom', 'anvil') or 'hand'. */
  station: string;
  output: { item: string; count: number };
  inputs: Array<{ item: string; count: number }>;
  /** Gear recipes produce an instance at this item level (default: crafter level). */
  gearLevel?: number;
  /** Must be learned first (from a scroll, trainer or discovery) when true. */
  locked?: boolean;
  category: string;
  tier: number;
}

export interface LootContext {
  level: number;
  luck: number;
  rng: Rng;
}

export interface ItemsApi {
  /** Add items to an inventory. Returns how many did not fit. */
  give(e: Entity, stack: ItemStack): number;
  giveKey(e: Entity, key: string, count?: number): number;
  /** Remove `count` of an item if the inventory holds that many. */
  take(e: Entity, key: string, count: number): boolean;
  count(e: Entity, key: string): number;
  equip(e: Entity, invIndex: number): boolean;
  unequip(e: Entity, slot: EquipSlot): boolean;
  /** Use the consumable in an inventory slot. */
  use(e: Entity, invIndex: number): boolean;
  /** Swap or merge two inventory slots (drag and drop). */
  moveSlot(e: Entity, from: number, to: number): void;
  /** Drop items from an inventory slot into the world. */
  dropFromSlot(e: Entity, invIndex: number, count?: number): void;
  sortInventory(e: Entity): void;
  /** Create an item entity lying in the world. */
  spawnDrop(pos: Vec3, stack: ItemStack, ownerId?: number | null): Entity;
  rollLoot(tableKey: string, ctx: LootContext): ItemStack[];
  /** Create a gear stack with rolled stats. */
  createGear(key: string, level: number, rarity?: Rarity, seed?: number): ItemStack;
  /** Stat modifiers a gear stack grants when equipped. */
  gearMods(stack: ItemStack): StatMod[];
  displayName(stack: ItemStack): string;
  rarityOf(stack: ItemStack): Rarity;
  sellValue(stack: ItemStack): number;
  buyValue(stack: ItemStack): number;
  canCraft(e: Entity, recipeKey: string): boolean;
  craft(e: Entity, recipeKey: string): boolean;
  /** Best tool tier/speed the entity has equipped or in inventory for a tool kind. */
  toolPower(e: Entity, kind: ToolKind): { tier: number; speed: number };
}
