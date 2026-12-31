import type { Entity } from '../../core/entity';
import type { ItemStack } from '../items/types';

/** One choice in a conversation with an NPC. Providers build these on demand; they are never saved. */
export interface DialogOption {
  id: string;
  label: string;
  /** Icon id from the UI icon set. */
  icon?: string;
  /** When set, the option is shown greyed out with this explanation. */
  disabled?: string;
  /** Lower numbers come first. Built-in options use 100 to 900. */
  order?: number;
  /** Close the conversation after running (default true). */
  closes?: boolean;
  run(): void;
}

/** Lets another module add options to conversations (quests, pets, travel). */
export type DialogProvider = (npc: Entity, player: Entity) => DialogOption[];

/**
 * Townsfolk: NPC entities created from settlement markers, conversations, shops, trainers and
 * settlement reputation. NPCs are identified by a stable npcId so they keep their name, stock and
 * role across visits and saves.
 */
export interface NpcApi {
  /** Add options to NPC conversations. Returns a function that removes the provider. */
  addDialogProvider(provider: DialogProvider): () => void;
  /** The loaded NPC entity with a stable id, if it is currently in the world. */
  find(npcId: string): Entity | undefined;
  /** Display name for a stable NPC id, loaded or not (names are derived from the id). */
  nameOf(npcId: string): string;
  /** Stable ids of the NPCs of a settlement, optionally filtered by role. */
  idsAt(poiId: string, role?: string): string[];
  /** Standing with a settlement, 0 and up. Higher standing improves shop stock and prices. */
  reputation(player: Entity, poiId: string): number;
  addReputation(player: Entity, poiId: string, amount: number): void;

  // --- people
  /** What a person does ("Smith", "Elder", "Miller"). `nameOf` is the personal name alone; the nameplate shows "Name, Title". */
  titleOf(npcId: string): string;
  /** The named rank that goes with a settlement's reputation. */
  standing(player: Entity, poiId: string): StandingInfo;

  // --- conversations (never saved)
  /** The conversation the local player is having, or null. */
  conversation(): Conversation | null;
  /** Start talking to an NPC: emits 'npc:talk' and opens the 'dialog' window. */
  talk(player: Entity, npc: Entity): boolean;
  /** Pick an option of the current conversation. False when it is unknown or disabled. */
  choose(optionId: string): boolean;
  /** Replace what the NPC is saying in the current conversation. Use it from 'npc:talk' or from an option with `closes: false`. */
  say(text: string): void;
  endConversation(): void;

  // --- shops
  /** Why this NPC does not trade right now ("Closed until sunrise."), or null when the shop is open. */
  shopBlocker(npcId: string): string | null;
  /** Open the 'shop' window of a trading NPC. */
  openShop(player: Entity, npcId: string): boolean;
  /** Today's stock with this player's prices. The same all day; restocked at sunrise. */
  stock(player: Entity, npcId: string): ShopEntry[];
  /** Buy `count` units of a stock entry, all or nothing. Returns how many were bought. */
  buy(player: Entity, npcId: string, entryId: string, count?: number): number;
  /** Sell `count` units (default: all) from an inventory slot. Returns the gold received. */
  sell(player: Entity, npcId: string, invIndex: number, count?: number): number;
  /** Gold this NPC pays for a stack, 0 when it will not take it. */
  sellPrice(player: Entity, npcId: string, stack: ItemStack): number;
  /** What the player sold here during this visit, newest first. */
  buyBackList(npcId: string): readonly BuyBackEntry[];
  /** Buy a sold stack back at the price that was paid for it. */
  buyBack(player: Entity, npcId: string, index: number): boolean;

  // --- services
  /** Price of a night at an inn of this settlement. */
  restCost(player: Entity, npcId: string): number;
  /** Why the player cannot rest here now, or null when they can. */
  restBlocker(player: Entity, npcId: string): string | null;
  /** Sleep until morning: pays the fee, skips to dawn, restores vitals and moves the respawn point here. */
  rest(player: Entity, npcId: string): boolean;
  /** Price of a trainer's respec for the player's level. */
  respecCost(player: Entity): number;
}

/** Ranks of standing with a settlement. `discount` is the share taken off prices and added to what is paid for goods. */
export const STANDINGS = [
  { name: 'Stranger', at: 0, discount: 0 },
  { name: 'Known', at: 100, discount: 0.05 },
  { name: 'Friend', at: 300, discount: 0.1 },
  { name: 'Champion', at: 700, discount: 0.15 },
] as const;

export interface StandingInfo {
  /** Index into STANDINGS. */
  index: number;
  name: string;
  value: number;
  discount: number;
  /** Reputation at which the next rank begins, or null at the top. */
  nextAt: number | null;
}

/** A conversation in progress, as the dialogue window shows it. */
export interface Conversation {
  npcId: string;
  entityId: number;
  name: string;
  title: string;
  role: string;
  /** Settlement the NPC lives in. */
  poiId: string;
  place: string;
  /** Submenu being shown: 'main', 'land', 'classes' or 'respec'. Providers only contribute to 'main'. */
  topic: string;
  text: string;
  options: DialogOption[];
}

export interface ShopEntry {
  /** Stable for the day. */
  id: string;
  /** One unit of the goods. */
  stack: ItemStack;
  /** Price of one unit for this player. */
  price: number;
  /** Units left today. */
  left: number;
  /** Set while the player's standing is too low to be offered this: "Offered to a Friend of the settlement". */
  locked: string | null;
}

export interface BuyBackEntry {
  stack: ItemStack;
  /** Price of the whole stack. */
  price: number;
}

declare module '../../core/events' {
  interface GameEvents {
    /** The player started talking to an NPC. */
    'npc:talk': { player: Entity; npc: Entity };
    'npc:trade': { player: Entity; npc: Entity; itemKey: string; count: number; bought: boolean; gold: number };
    'npc:reputation': { player: Entity; poiId: string; value: number };
    /** The conversation in progress changed (new text or options), or ended (null). */
    'npc:dialog': { conversation: Conversation | null };
    /** Stock, prices or the buy-back list of a shop changed. */
    'npc:shop': { npcId: string };
    /** The player slept until morning in a settlement. */
    'npc:rested': { player: Entity; poiId: string };
  }
}
