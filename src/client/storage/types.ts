import type { Game, SaveData } from '../../core/game';

/** Summary of one save slot, shown in the title screen's save list. */
export interface SaveMeta {
  slot: string;
  name: string;
  classKey: string;
  level: number;
  /** Name of the land the character was last in. */
  zone: string;
  seed: number;
  /** Seconds played. */
  playtime: number;
  /** Milliseconds since the epoch. */
  savedAt: number;
  hardcore: boolean;
  version: number;
}

/**
 * Persistence for characters and their worlds. One slot holds one character together with its
 * world (seed, edits, time, flags). Saves stay on the player's device.
 */
export interface StorageApi {
  /** Called once at startup: opens storage and hands the save list to the UI (client.ui.setSaveSource). */
  init(): Promise<void>;
  /** A game started. `slot` is null for a brand new character; storage then allocates one and sets client.slot. */
  onGameStart(game: Game, slot: string | null): void;
  /** The game is about to be disposed. Take the final snapshot synchronously; writing may finish later. */
  onGameEnd(): void;
  /** Called every frame: drives autosave. */
  update(dt: number): void;
  /** Save the running game to its slot now. Resolves false when nothing was saved. */
  saveNow(reason?: string): Promise<boolean>;
  list(): Promise<SaveMeta[]>;
  load(slot: string): Promise<SaveData | null>;
  remove(slot: string): Promise<void>;
  dispose(): void;
}
