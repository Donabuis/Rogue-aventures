import type { Entity } from '../../core/entity';
import type { Vec3 } from '../../core/math';
import type { ItemStack } from '../items/types';

/** A block position inside the world, with the id that was there when it was looked up. */
export interface BlockSpot {
  x: number;
  y: number;
  z: number;
  id: number;
}

/** The block under the crosshair within reach of the character, with the outward normal of the face looked at. */
export interface BuildTarget extends BlockSpot {
  nx: number;
  ny: number;
  nz: number;
}

/** Where the selected block would go. `reason` says why it cannot go there; null means it can. */
export interface BuildPlacement {
  x: number;
  y: number;
  z: number;
  blockId: number;
  reason: string | null;
}

/** One kind of placeable block the player carries. */
export interface CarriedBlock {
  key: string;
  blockId: number;
  count: number;
}

/** One slot of the chest window: a slot of the chest, or a slot of the player's pack. */
export interface StorageSlot {
  side: 'chest' | 'pack';
  index: number;
}

export type BlockUseHandler = (player: Entity, block: BlockSpot) => void;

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

  // --- build mode
  /** The block the player points at in build mode. The object is reused: read it, do not keep it. */
  target(player: Entity): Readonly<BuildTarget> | null;
  /** Where the selected block would be placed in build mode, and whether it may. The object is reused. */
  placement(player: Entity): Readonly<BuildPlacement> | null;
  /** The placeable blocks the player carries, one entry per kind, in pack order. */
  carriedBlocks(player: Entity): CarriedBlock[];
  /** Choose the block to place. False when the player does not carry it. */
  select(player: Entity, key: string): boolean;
  /** Move the selection by `step` through the carried blocks, wrapping around. Returns the new selection. */
  cycle(player: Entity, step: number): string | null;

  // --- breaking
  /** Seconds this player needs to break a kind of block, or Infinity when they cannot. */
  breakSeconds(player: Entity, blockId: number): number;

  // --- blocks with a use
  /**
   * React to the interact button on blocks whose BlockDef.interact is `kind`. The handler only runs while the block
   * is still there. Registering a kind again replaces its handler; the returned function removes it.
   */
  onUse(kind: string, handler: BlockUseHandler): () => void;
  /** A better prompt than the block's name (sign text, "Open" or "Close" on doors), or null to use the name. */
  focusPrompt(x: number, y: number, z: number, blockId: number): string | null;
  /**
   * Move a stack between (or within) a chest and the pack: onto `to`, merging or swapping, or to wherever it fits on
   * the other side when `to` is null. False when nothing moved.
   */
  moveStored(player: Entity, x: number, y: number, z: number, from: StorageSlot, to: StorageSlot | null): boolean;
  /** Text of the sign at a position; signs of a settlement tell what they stand in front of. '' when blank. */
  signText(x: number, y: number, z: number): string;
  /** Write on a sign. False when it may not be changed (too far away, or it belongs to a settlement). */
  setSignText(player: Entity, x: number, y: number, z: number, text: string): boolean;
  /** Where the player stands when they come home to their hearthstone, or null while none is claimed. */
  home(player: Entity): Vec3 | null;
  /** 0..1 through falling asleep and waking up, for the fade; null while awake. The night is skipped at 0.5. */
  sleeping(player: Entity): number | null;
  /** The player sits at a campfire. */
  isResting(player: Entity): boolean;
}

/** Slots of a chest. */
export const CHEST_SLOTS = 24;
/** Longest text a sign holds, line breaks included. */
export const SIGN_MAX_LENGTH = 120;
export const SIGN_MAX_LINES = 4;

declare module '../../core/events' {
  interface GameEvents {
    'build:mode': { player: Entity; on: boolean };
    'build:broke': { player: Entity; x: number; y: number; z: number; blockId: number };
    'build:placed': { player: Entity; x: number; y: number; z: number; blockId: number };
    /** The player went to sleep in a bed and the night was skipped. */
    'build:slept': { player: Entity };
    /** Another block was chosen for placing. */
    'build:selected': { player: Entity; key: string };
    /** The contents of a chest changed. */
    'build:stored': { x: number; y: number; z: number };
    /** A hearthstone was claimed as home. */
    'build:home': { player: Entity; x: number; y: number; z: number };
  }
}
