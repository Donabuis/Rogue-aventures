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
  /**
   * Restores vitals. With `pct` the amounts are fractions of the maximum. `over` spreads the healing over that
   * many seconds instead of applying it at once. `cure` removes the listed statuses.
   */
  | { type: 'heal'; hp?: number; mp?: number; stamina?: number; pct?: boolean; over?: number; cure?: string[] }
  | { type: 'status'; status: string; duration?: number }
  /** A meal: `hp` (a fraction of maximum health when <= 1, flat otherwise) is restored over FOOD_HEAL_SECONDS. */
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
  /** Armour line of an armour piece: sets its armour factor and which classes wear it. */
  armorClass?: ArmorClass;
  /** Items sharing a group share one use cooldown (all health potions, all mana potions, ...). */
  cooldownGroup?: string;
  /** Unique gear: the affix stats it always rolls, instead of random ones. Never part of random gear pools. */
  uniqueAffixes?: StatKey[];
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
  /** Timed item effects in progress. Created and maintained by the items system; other modules only read it. */
  effects?: ItemEffects;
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
  /**
   * Item key, or `table:<key>` to roll another table, or `gear:<slot or weaponType or any>` for random gear, or `gold`.
   * Also: `gear:weapon`, `gear:armor`, `gear:accessory`; `tier:ingot`, `tier:health_potion`, `tier:mana_potion` (the
   * variant that suits the roll's level); and `nothing` (an empty pool pick).
   */
  item: string;
  weight?: number;
  /** Independent drop chance 0..1 (used instead of weight for guaranteed/independent rolls). */
  chance?: number;
  /** Count range. For `gold` these are multiples of the level's average gold drop (default 0.6 .. 1.4). */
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

  // --- additions by the items module
  /** Why the entity cannot equip this stack (a short sentence for the UI), or null when it can. */
  equipBlocker(e: Entity, stack: ItemStack): string | null;
  /** Bind a quick-use key to an inventory slot, or clear it with null. */
  setQuick(e: Entity, quickIndex: number, invIndex: number | null): void;
  /** Recipes crafted at a station ('hand', 'workbench', 'forge', 'anvil', 'alchemy', 'cooking', 'loom'), in catalogue order. */
  recipesFor(station: string): RecipeDef[];
  /** Price of the next forge upgrade of a gear stack, or null when it is not gear or already at MAX_UPGRADE. */
  upgradeCost(stack: ItemStack): UpgradeCost | null;
  /** Apply one forge upgrade step to a gear stack without charging for it. False when it cannot be upgraded further. */
  upgrade(stack: ItemStack): boolean;
  /** Pay the upgrade cost from the entity's inventory and upgrade the gear in an inventory slot or an equipment slot. */
  upgradeItem(e: Entity, where: number | EquipSlot): boolean;
  /** Roll a gear rarity: weighted towards common, pushed up by luck, never below `floor`. */
  rollRarity(rng: Rng, luck: number, floor?: Rarity): Rarity;
  /** Give a new character its class starting items and equip them. Happens automatically once per character. */
  grantStarterKit(player: Entity): void;
}

/** Armour lines: plate for vanguards, leather for wayfarers and shades, cloth for runeweavers. */
export type ArmorClass = 'plate' | 'leather' | 'cloth';

/** Gold is a number on the inventory, but loot rolls and drops carry it as a stack with this key. */
export const GOLD_KEY = 'gold';
/** Forge upgrades stop at this many steps. */
export const MAX_UPGRADE = 10;
/** Seconds over which a meal restores its health. */
export const FOOD_HEAL_SECONDS = 10;

export interface UpgradeCost {
  gold: number;
  items: Array<{ item: string; count: number }>;
}

/** Healing delivered in pulses (potions over time, bandages, meals). Amounts are per pulse. */
export interface HealOverTime {
  /** What it came from ('food', or the item's cooldown group or key). A new one replaces an old one from the same source. */
  source: string;
  hp: number;
  mp: number;
  stamina: number;
  /** Pulses left and seconds until the next one. */
  pulses: number;
  timer: number;
}

/** Timed item effects running on an inventory holder. Plain data so it is saved with the entity. */
export interface ItemEffects {
  /** The active meal (one at a time): its item key and the seconds left. */
  food: { key: string; t: number } | null;
  hots: HealOverTime[];
  /** Recall channel in progress: the scroll being read, seconds left and where the channel started. */
  recall: { key: string; t: number; x: number; y: number; z: number } | null;
  /** Item use cooldowns, item key -> seconds left. Mirrored into combat.cooldowns['item:<key>'] for the HUD. */
  cooldowns: Record<string, number>;
}

export type ChestTier = 'common' | 'rare' | 'epic';

declare module '../../core/events' {
  interface GameEvents {
    /** A treasure chest was opened. */
    'item:chestOpened': { player: Entity; x: number; y: number; z: number; tier: ChestTier };
    /** A plant was harvested through interaction. `block` is the block id that was harvested. */
    'item:harvested': { player: Entity; block: number; x: number; y: number; z: number };
    /** A crate was broken open. */
    'item:crateBroken': { player: Entity; x: number; y: number; z: number };
    'item:upgraded': { entity: Entity; stack: ItemStack };
  }
}
