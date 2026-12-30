/**
 * Saving and loading for the client: decides WHEN the running game is saved (autosave, shortly
 * after important events, on exit, when the page is hidden) and connects the save slots to the
 * title screen. The slots themselves live in ./store, the file format in ./envelope and the
 * browser storage in ./backend.
 */
import { type Entity, isAlive } from '../../core/entity';
import type { ToastKind } from '../../core/event-types';
import type { Game, SaveData } from '../../core/game';
import type { Client, ClientState, StartOptions } from '../app';
import type { SaveSource, UiApi } from '../ui/types';
import { type KeyValueStorage, type StorageBackend, openBackend } from './backend';
import { SAVE_FILE_EXTENSION, SaveError } from './envelope';
import { createJourneysPanel } from './panel';
import { MAX_SLOTS, SLOTS_FULL_MESSAGE, SaveStore } from './store';
import type { FallenHero, SaveMeta, StorageApi, StorageInfo } from './types';

/** Seconds between an important event and the save it causes; further events restart the wait. */
export const EVENT_SAVE_DELAY = 2;

/** The part of the Client that storage uses. */
export interface StorageHost {
  readonly settings: { autosaveMinutes: number };
  readonly ui: Pick<UiApi, 'toast' | 'setSaveSource' | 'registerPanel'>;
  readonly game: Game | null;
  readonly state: ClientState;
  slot: string | null;
  startGame(opts: StartOptions): Game;
}

/** Everything storage needs from the browser, so tests can replace it. */
export interface StorageEnv {
  open(): Promise<StorageBackend>;
  /** Synchronous storage for the copy written while the page closes, or null. */
  emergency: KeyValueStorage | null;
  /** Milliseconds since the epoch. */
  now(): number;
  /** Monotonic milliseconds, for measuring. */
  clock(): number;
  /** Call back when the page is hidden (closing false) or unloaded (closing true). Returns an unsubscribe function. */
  onPageHide(listener: (closing: boolean) => void): () => void;
  download(filename: string, text: string): void;
  /** Let the player choose a file. Resolves null when they cancel. */
  pickFile(): Promise<Blob | null>;
}

type SaveReason = 'manual' | 'auto' | 'exit' | 'hide';

function browserEnv(): StorageEnv {
  let emergency: KeyValueStorage | null = null;
  try {
    emergency = globalThis.localStorage ?? null;
  } catch {
    // Reading the property throws in sandboxed frames.
  }
  return {
    open: () => openBackend(),
    emergency,
    now: () => Date.now(),
    clock: () => performance.now(),
    onPageHide(listener): () => void {
      const onVisibility = (): void => {
        if (document.visibilityState === 'hidden') listener(false);
      };
      const onHide = (): void => listener(true);
      document.addEventListener('visibilitychange', onVisibility);
      globalThis.addEventListener('pagehide', onHide);
      return () => {
        document.removeEventListener('visibilitychange', onVisibility);
        globalThis.removeEventListener('pagehide', onHide);
      };
    },
    download(filename, text): void {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    },
    pickFile(): Promise<Blob | null> {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = `${SAVE_FILE_EXTENSION},application/json`;
        input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
        input.addEventListener('cancel', () => resolve(null), { once: true });
        input.click();
      });
    },
  };
}

export function createStorage(client: Client): StorageApi {
  return createStorageWith(client, browserEnv());
}

export function createStorageWith(host: StorageHost, env: StorageEnv): StorageApi {
  let game: Game | null = null;
  let unsubscribe: Array<() => void> = [];
  /** A hardcore character died: this session must never be saved again. */
  let ended = false;
  let fullWarned = false;
  let autosaveClock = 0;
  /** Seconds until the save caused by an event; negative when none is due. */
  let eventDelay = -1;
  let lastSnapshotMs = 0;
  /** Simulation tick of the last emergency copy, so hiding and unloading the page do not write it twice. */
  let hiddenAtTick = -1;
  let resuming = false;
  const seenZones = new Set<string>();

  const toast = (text: string, kind: ToastKind): void => {
    try {
      host.ui.toast(text, kind);
    } catch (err) {
      console.error('[storage] could not show a message', err);
    }
  };

  const report = (err: unknown, fallback: string): void => {
    if (err instanceof SaveError) {
      toast(err.message, 'bad');
    } else {
      console.error('[storage]', err);
      toast(fallback, 'bad');
    }
  };

  const source: SaveSource = {
    list: () => store.list(),
    load: (slot) => void api.resume(slot),
    remove: (slot) => void api.remove(slot),
  };

  const journeys = createJourneysPanel({
    list: () => store.list(),
    fallen: () => store.fallen(),
    info: () => api.info(),
    exportSlot: (slot) => api.exportSlot(slot),
    importFromPicker: () => api.importFromPicker(),
  });

  const store = new SaveStore({
    open: env.open,
    emergency: env.emergency,
    now: env.now,
    notify: toast,
    onChange(): void {
      // Setting the source again makes the title screen redraw its Continue button and save list.
      host.ui.setSaveSource(source);
      journeys.refresh();
    },
  });

  const playerAlive = (g: Game): boolean => g.player !== null && isAlive(g.player);

  /** The slot of the running game, allocating one for a new character. Null when every slot is taken. */
  function claimSlot(announce: boolean): string | null {
    if (host.slot) return host.slot;
    if (store.isFull()) {
      if (announce || !fullWarned) toast(`${SLOTS_FULL_MESSAGE} Until then this journey is not saved.`, 'warn');
      fullWarned = true;
      return null;
    }
    host.slot = store.newSlot();
    return host.slot;
  }

  /** Snapshot the game now and queue the write. The caller has checked that the game may be saved. */
  function commit(g: Game, reason: SaveReason): Promise<boolean> {
    const slot = claimSlot(reason === 'manual');
    if (!slot) return Promise.resolve(false);
    const started = env.clock();
    const data = g.save();
    lastSnapshotMs = env.clock() - started;
    autosaveClock = 0;
    eventDelay = -1;
    if (reason === 'hide') store.writeEmergency(slot, data, g.world.generator);
    return store.save(slot, data, g.world.generator).then((ok) => {
      if (ok) {
        if (host.game === g) g.events.emit('game:saved', { slot });
        if (reason === 'manual' || reason === 'exit') toast('Journey saved', 'good');
      } else if (reason === 'manual') {
        toast('The journey could not be saved.', 'bad');
      }
      return ok;
    });
  }

  function background(g: Game, reason: SaveReason): void {
    try {
      void commit(g, reason);
    } catch (err) {
      console.error('[storage] save failed', err);
    }
  }

  function onDeath(player: Entity, killer: Entity | null): void {
    const g = game;
    const pc = player.player;
    if (!g || ended || player !== g.player || !pc?.hardcore) return;
    ended = true;
    eventDelay = -1;
    const slot = host.slot;
    host.slot = null;
    void store.bury(slot, {
      name: pc.name,
      classKey: pc.classKey,
      level: pc.level,
      playtime: Math.floor(pc.counters.playtime ?? 0),
      cause: killer && killer !== player ? killer.name : null,
      zone: g.world.generator.zoneAt(player.pos.x, player.pos.z).name,
      diedAt: env.now(),
    });
  }

  function onPageHide(closing: boolean): void {
    const g = game;
    if (!g || ended || host.state !== 'playing' || !g.player || g.time.tick === hiddenAtTick) return;
    try {
      if (!isAlive(g.player)) {
        // A dead character must not be stored. Only wake it when the page really goes away.
        if (!closing) return;
        g.combat.respawnPlayer(g.player);
        if (!isAlive(g.player)) return;
      }
      hiddenAtTick = g.time.tick;
      void commit(g, 'hide');
    } catch (err) {
      console.error('[storage] emergency save failed', err);
    }
  }

  const stopListening = env.onPageHide(onPageHide);

  const api: StorageApi = {
    async init(): Promise<void> {
      host.ui.registerPanel(journeys.def);
      host.ui.setSaveSource(source);
      await store.ready;
      // A character created before storage opened claimed a slot without knowing they were all taken.
      if (game && host.slot && !store.has(host.slot) && store.isFull()) {
        host.slot = null;
        claimSlot(false);
      }
    },

    onGameStart(g: Game, slot: string | null): void {
      game = g;
      ended = false;
      fullWarned = false;
      autosaveClock = 0;
      eventDelay = -1;
      hiddenAtTick = -1;
      seenZones.clear();
      for (const id in g.player?.player?.discovered) seenZones.add(id);
      if (slot === null) claimSlot(false);
      const soon = (): void => {
        eventDelay = EVENT_SAVE_DELAY;
      };
      const ev = g.events;
      unsubscribe = [
        ev.on('player:levelUp', soon),
        ev.on('player:boon', soon),
        ev.on('player:unlock', soon),
        ev.on('item:crafted', soon),
        ev.on('player:respawned', soon),
        ev.on('player:zoneEntered', ({ zone }) => {
          if (seenZones.has(zone.id)) return;
          seenZones.add(zone.id);
          soon();
        }),
        ev.on('player:died', ({ player, killer }) => onDeath(player, killer)),
        ev.on('game:saveRequest', ({ reason }) => void api.saveNow(reason ?? 'manual')),
      ];
    },

    onGameEnd(): void {
      const g = game;
      if (!g) return;
      try {
        if (!ended && host.state === 'playing' && g.player) {
          // Leaving while dead: store the character as it wakes up, never as a corpse.
          if (!isAlive(g.player)) g.combat.respawnPlayer(g.player);
          if (isAlive(g.player)) void commit(g, 'exit');
        }
      } catch (err) {
        console.error('[storage] final save failed', err);
      }
      for (const off of unsubscribe) off();
      unsubscribe = [];
      game = null;
      ended = false;
      eventDelay = -1;
    },

    update(dt: number): void {
      const g = game;
      if (!g || ended || host.state !== 'playing') return;
      if (eventDelay >= 0) {
        eventDelay -= dt;
        if (eventDelay < 0) {
          eventDelay = -1;
          if (playerAlive(g)) background(g, 'auto');
        }
      }
      const every = host.settings.autosaveMinutes * 60;
      if (every > 0) {
        autosaveClock += dt;
        if (autosaveClock >= every) {
          autosaveClock = 0;
          if (playerAlive(g)) background(g, 'auto');
        }
      }
    },

    async saveNow(reason = 'manual'): Promise<boolean> {
      const g = game;
      const manual = reason === 'manual';
      if (!g || ended || host.state !== 'playing') return false;
      if (!playerAlive(g)) {
        if (manual) toast('You cannot save while fallen. The journey is saved when you rise again.', 'warn');
        return false;
      }
      try {
        return await commit(g, manual ? 'manual' : 'auto');
      } catch (err) {
        console.error('[storage] save failed', err);
        if (manual) toast('The journey could not be saved.', 'bad');
        return false;
      }
    },

    async list(): Promise<SaveMeta[]> {
      await store.ready;
      return store.list().slice();
    },

    async load(slot: string): Promise<SaveData | null> {
      try {
        return (await store.load(slot)).data;
      } catch (err) {
        report(err, 'This journey could not be loaded.');
        return null;
      }
    },

    async remove(slot: string): Promise<void> {
      // The running game's own slot would only come back with the next autosave.
      if (game && slot === host.slot) return;
      await store.remove(slot);
    },

    async resume(slot: string): Promise<boolean> {
      if (resuming) return false;
      resuming = true;
      try {
        const loaded = await store.load(slot);
        const g = host.startGame({ seed: loaded.data.seed, save: loaded.data, slot });
        g.events.emit('game:loaded', { slot });
        return true;
      } catch (err) {
        report(err, 'This journey could not be loaded.');
        return false;
      } finally {
        resuming = false;
      }
    },

    async exportData(slot: string): Promise<string | null> {
      try {
        return (await store.exportText(slot)).text;
      } catch (err) {
        report(err, 'This journey could not be exported.');
        return null;
      }
    },

    async exportSlot(slot: string): Promise<boolean> {
      try {
        const { text, meta } = await store.exportText(slot);
        const name = meta.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'journey';
        env.download(`${name}-level-${meta.level}${SAVE_FILE_EXTENSION}`, text);
        toast(`Exported ${meta.name}'s journey`, 'good');
        return true;
      } catch (err) {
        report(err, 'This journey could not be exported.');
        return false;
      }
    },

    async importData(text: string): Promise<SaveMeta | null> {
      try {
        const meta = await store.importText(text);
        toast(`Imported ${meta.name}'s journey`, 'good');
        return meta;
      } catch (err) {
        report(err, 'This file could not be imported.');
        return null;
      }
    },

    async importFile(file: Blob): Promise<SaveMeta | null> {
      let text: string;
      try {
        text = await file.text();
      } catch (err) {
        report(err, 'This file could not be read.');
        return null;
      }
      return api.importData(text);
    },

    async importFromPicker(): Promise<SaveMeta | null> {
      const file = await env.pickFile();
      return file ? api.importFile(file) : null;
    },

    fallen: (): FallenHero[] => store.fallen().slice(),

    info: (): StorageInfo => ({
      backend: store.kind,
      persistent: store.kind !== null && store.kind !== 'memory',
      slots: store.list().length,
      maxSlots: MAX_SLOTS,
      lastSnapshotMs,
    }),

    flush: () => store.flush(),

    dispose(): void {
      stopListening();
      for (const off of unsubscribe) off();
      unsubscribe = [];
      game = null;
      void store.flush().then(() => store.close());
    },
  };

  return api;
}
