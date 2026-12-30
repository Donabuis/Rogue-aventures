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
  /**
   * Slot the journey was first saved in. It survives export and import, so a hardcore journey
   * cannot be duplicated on one device or brought back after it ended. Missing means `slot`.
   */
  origin?: string;
}

/** Where saves are kept. 'memory' means they are lost when the tab closes. */
export type BackendKind = 'indexeddb' | 'localstorage' | 'memory';

/** What remains of a hardcore character after its death: the slot itself is deleted. */
export interface FallenHero {
  name: string;
  classKey: string;
  level: number;
  /** Seconds played. */
  playtime: number;
  /** Name of what killed the character, or null when unknown. */
  cause: string | null;
  /** Land the character died in. */
  zone: string;
  /** Milliseconds since the epoch. */
  diedAt: number;
  /** Origin slot of the journey (see SaveMeta.origin); empty when it was never saved. */
  origin: string;
}

export interface StorageInfo {
  /** Null until init() has opened a backend. */
  backend: BackendKind | null;
  /** False when saves will not outlive the tab. */
  persistent: boolean;
  slots: number;
  maxSlots: number;
  /** Milliseconds the last game.save() snapshot took on the main thread. */
  lastSnapshotMs: number;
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

  /** Load a slot and start playing it (client.startGame). Resolves false, after a toast, when it cannot be loaded. */
  resume(slot: string): Promise<boolean>;
  /** The slot as the text of a .rasave file (a JSON save envelope), or null, after a toast, when it cannot be read. */
  exportData(slot: string): Promise<string | null>;
  /** Offer the slot to the player as a downloadable .rasave file. */
  exportSlot(slot: string): Promise<boolean>;
  /** Validate the text of a .rasave file and store it in a new slot. Resolves null, after a toast, when refused. */
  importData(text: string): Promise<SaveMeta | null>;
  importFile(file: Blob): Promise<SaveMeta | null>;
  /** Let the player choose a .rasave file and import it. Must be called from a click handler. */
  importFromPicker(): Promise<SaveMeta | null>;
  /** Hardcore characters that died, most recent first. */
  fallen(): FallenHero[];
  info(): StorageInfo;
  /** Resolves once every save requested so far has been written (or has failed). */
  flush(): Promise<void>;
}

declare module '../../core/events' {
  interface GameEvents {
    /**
     * Ask storage to save the running game now, as if the player pressed a "Save" button.
     * Storage answers with 'game:saved' and a toast, or a toast saying why it could not.
     */
    'game:saveRequest': { reason?: string };
  }
}
