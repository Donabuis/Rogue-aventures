import type { Entity } from '../../core/entity';
import type { ItemStack } from '../items/types';

/**
 * Digging and building: build mode, breaking blocks with tools, placing block items, and the
 * blocks that hold state or do something when used (chests, beds, doors, hearthstones, campfires).
 * While build mode is on, player.player.flags.buildMode is 1 and combat ignores attack and special.
 */
export interface BuildingApi {
  isBuildMode(player: Entity): boolean;
  setBuildMode(player: Entity, on: boolean): void;
  /** Why the block at a position may not be changed by this player (protected place, bedrock, ...), or null. */
  editBlocker(player: Entity, x: number, y: number, z: number): string | null;
  /** 0..1 progress of the block currently being broken, and which block. Null when idle. */
  breaking(player: Entity): { x: number; y: number; z: number; progress: number } | null;
  /** Item key of the block selected for placing, or null. */
  selected(player: Entity): string | null;
  /** Contents of the container at a position, creating it if the block is a container. Null otherwise. */
  container(x: number, y: number, z: number): Array<ItemStack | null> | null;
}

declare module '../../core/events' {
  interface GameEvents {
    'build:mode': { player: Entity; on: boolean };
    'build:broke': { player: Entity; x: number; y: number; z: number; blockId: number };
    'build:placed': { player: Entity; x: number; y: number; z: number; blockId: number };
    /** The player went to sleep in a bed and the night was skipped. */
    'build:slept': { player: Entity };
  }
}
