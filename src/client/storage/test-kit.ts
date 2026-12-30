/** Fakes shared by the storage tests: a backend with a write log and switchable failures, and a tiny Web Storage. */
import type { ToastKind } from '../../core/event-types';
import { Game, type SaveData } from '../../core/game';
import type { StartOptions } from '../app';
import type { ClientState } from '../app';
import type { SaveSource } from '../ui/types';
import type { KeyValueStorage, StorageBackend, StoreName, WriteOp } from './backend';
import { type StorageEnv, type StorageHost, createStorageWith } from './index';
import type { BackendKind, StorageApi } from './types';

export class FakeBackend implements StorageBackend {
  readonly stores: Record<StoreName, Map<string, unknown>> = { saves: new Map(), meta: new Map() };
  /** Every successful write, in order. */
  readonly writes: WriteOp[][] = [];
  /** When set, write() rejects with it. */
  failure: unknown = null;
  /** Milliseconds each write takes. */
  delay = 0;

  constructor(readonly kind: BackendKind = 'indexeddb', readonly binary = true) {}

  private copy<T>(value: T): T {
    return this.binary ? structuredClone(value) : (JSON.parse(JSON.stringify(value)) as T);
  }

  async get(store: StoreName, key: string): Promise<unknown> {
    const value = this.stores[store].get(key);
    return value === undefined ? undefined : this.copy(value);
  }

  async keys(store: StoreName): Promise<string[]> {
    return [...this.stores[store].keys()];
  }

  async entries(store: StoreName): Promise<Array<[string, unknown]>> {
    return [...this.stores[store].entries()].map(([k, v]) => [k, this.copy(v)]);
  }

  async write(ops: readonly WriteOp[]): Promise<void> {
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    if (this.failure) throw this.failure;
    const copied = ops.map((op) => this.copy(op));
    this.writes.push(copied);
    for (const op of copied) {
      if (op.value === undefined) this.stores[op.store].delete(op.key);
      else this.stores[op.store].set(op.key, op.value);
    }
  }

  close(): void {}
}

export class FakeWebStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  /** When set, setItem() throws it. */
  failure: unknown = null;

  get length(): number {
    return this.items.size;
  }

  key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failure) throw this.failure;
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.items.delete(key);
  }
}

export interface Toast {
  text: string;
  kind: ToastKind;
}

/** A snapshot small enough to write by hand, for tests that do not need a running game. */
export function tinySave(over: { name?: string; level?: number; hardcore?: boolean; seed?: number; version?: number } = {}): SaveData {
  const player = { name: over.name ?? 'Tamsin', classKey: 'wayfarer', level: over.level ?? 4, counters: { playtime: 125.6 }, hardcore: over.hardcore ?? false };
  return {
    version: over.version ?? 1,
    seed: over.seed ?? 77,
    time: { tick: 600, elapsed: 10, dayTime: 0.4, day: 1, timeScale: 1 },
    flags: { opened: 1 },
    rngState: 12345,
    edits: [[3, [10, 2, 11, 0]]],
    entities: [{ id: 9, kind: 'player', name: player.name, pos: { x: 4, y: 70, z: -3 }, player }],
    playerId: 9,
    systems: {},
  } as unknown as SaveData;
}

export interface TestClient {
  host: StorageHost & { game: Game | null; state: ClientState; stopGame(): void };
  storage: StorageApi;
  backend: FakeBackend;
  emergency: FakeWebStorage;
  toasts: Toast[];
  downloads: Array<{ filename: string; text: string }>;
  /** The save source handed to the title screen. */
  source(): SaveSource;
  /** Fire the page-hidden or page-unloading notification. */
  hidePage(closing: boolean): void;
  clock: { now: number };
}

/**
 * A stand-in for the Client with real storage glue and real Games. Like the real client it calls
 * storage.onGameStart / onGameEnd around a game; unlike it, a game is 'playing' at once.
 */
export function createTestClient(opts: { backend?: FakeBackend; emergency?: FakeWebStorage; autosaveMinutes?: number } = {}): TestClient {
  const backend = opts.backend ?? new FakeBackend();
  const emergency = opts.emergency ?? new FakeWebStorage();
  const toasts: Toast[] = [];
  const downloads: Array<{ filename: string; text: string }> = [];
  const clock = { now: 1_700_000_000_000 };
  let source: SaveSource | null = null;
  let pageListener: ((closing: boolean) => void) | null = null;

  const host: TestClient['host'] = {
    settings: { autosaveMinutes: opts.autosaveMinutes ?? 3 },
    ui: {
      toast: (text, kind = 'info') => void toasts.push({ text, kind }),
      setSaveSource: (s) => {
        source = s;
      },
      registerPanel: () => {},
    },
    game: null,
    state: 'menu',
    slot: null,
    startGame(start: StartOptions): Game {
      host.stopGame();
      const game = new Game({ seed: start.save ? start.save.seed : start.seed });
      host.game = game;
      host.slot = start.slot ?? null;
      if (start.save) game.load(start.save);
      else game.spawnPlayer(start.character ?? { name: 'Kindler', classKey: 'vanguard' });
      host.state = 'playing';
      storage.onGameStart(game, host.slot);
      return game;
    },
    stopGame(): void {
      if (!host.game) return;
      storage.onGameEnd();
      host.game.dispose();
      host.game = null;
      host.slot = null;
      host.state = 'menu';
    },
  };

  const env: StorageEnv = {
    open: async () => backend,
    emergency,
    // Every reading is later than the one before, as wall-clock time is between two saves.
    now: () => ++clock.now,
    clock: () => performance.now(),
    onPageHide(listener) {
      pageListener = listener;
      return () => {
        pageListener = null;
      };
    },
    download: (filename, text) => void downloads.push({ filename, text }),
    pickFile: async () => null,
  };
  const storage = createStorageWith(host, env);

  return {
    host, storage, backend, emergency, toasts, downloads, clock,
    source: () => {
      if (!source) throw new Error('storage.init() has not set a save source');
      return source;
    },
    hidePage: (closing) => pageListener?.(closing),
  };
}
