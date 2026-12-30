import type { Entity } from '../../core/entity';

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
}

declare module '../../core/events' {
  interface GameEvents {
    /** The player started talking to an NPC. */
    'npc:talk': { player: Entity; npc: Entity };
    'npc:trade': { player: Entity; npc: Entity; itemKey: string; count: number; bought: boolean; gold: number };
    'npc:reputation': { player: Entity; poiId: string; value: number };
  }
}
