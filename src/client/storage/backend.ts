/**
 * Key-value backends behind one small async interface: IndexedDB, localStorage and memory.
 * Two stores exist in each: 'saves' holds envelopes (large), 'meta' holds slot summaries (small),
 * so listing never touches a payload.
 */
import type { BackendKind } from './types';

export type StoreName = 'saves' | 'meta';

/** A put, or a delete when `value` is undefined. */
export interface WriteOp {
  store: StoreName;
  key: string;
  value?: unknown;
}

export interface StorageBackend {
  readonly kind: BackendKind;
  /** Values may hold binary data (structured clone). When false they must survive JSON. */
  readonly binary: boolean;
  get(store: StoreName, key: string): Promise<unknown>;
  keys(store: StoreName): Promise<string[]>;
  entries(store: StoreName): Promise<Array<[string, unknown]>>;
  /** Apply the operations in order: atomically where the backend can, otherwise one by one. */
  write(ops: readonly WriteOp[]): Promise<void>;
  close(): void;
}

/** The part of the Web Storage interface used here, so tests can pass a fake. */
export interface KeyValueStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const DB_NAME = 'rogue-aventures';
const DB_VERSION = 1;
const STORES: readonly StoreName[] = ['saves', 'meta'];
const OPEN_TIMEOUT_MS = 4000;
const PROBE_KEY = '@probe';
export const LOCAL_PREFIX = 'rogue-aventures:db:';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    // Some sandboxed and private contexts never answer open(): give up instead of hanging startup.
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error('IndexedDB did not open in time'));
    }, OPEN_TIMEOUT_MS);
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name);
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      if (settled) req.result.close();
      else resolve(req.result);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error ?? new Error('IndexedDB could not be opened'));
    };
    req.onblocked = () => {
      clearTimeout(timer);
      reject(new Error('IndexedDB is blocked by another tab'));
    };
  });
}

class IndexedDbBackend implements StorageBackend {
  readonly kind = 'indexeddb';
  readonly binary = true;

  constructor(private readonly db: IDBDatabase) {
    // Let a newer build in another tab upgrade the database instead of blocking it.
    db.onversionchange = () => db.close();
  }

  get(store: StoreName, key: string): Promise<unknown> {
    return request(this.db.transaction(store, 'readonly').objectStore(store).get(key));
  }

  async keys(store: StoreName): Promise<string[]> {
    return (await request(this.db.transaction(store, 'readonly').objectStore(store).getAllKeys())).map(String);
  }

  async entries(store: StoreName): Promise<Array<[string, unknown]>> {
    const os = this.db.transaction(store, 'readonly').objectStore(store);
    const [keys, values] = await Promise.all([request(os.getAllKeys()), request(os.getAll())]);
    return keys.map((k, i) => [String(k), values[i]]);
  }

  write(ops: readonly WriteOp[]): Promise<void> {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(STORES as StoreName[], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      for (const op of ops) {
        const os = tx.objectStore(op.store);
        if (op.value === undefined) os.delete(op.key);
        else os.put(op.value, op.key);
      }
    });
  }

  close(): void {
    this.db.close();
  }
}

class LocalStorageBackend implements StorageBackend {
  readonly kind = 'localstorage';
  readonly binary = false;

  constructor(private readonly storage: KeyValueStorage) {}

  private prefix(store: StoreName): string {
    return `${LOCAL_PREFIX}${store}:`;
  }

  async get(store: StoreName, key: string): Promise<unknown> {
    const raw = this.storage.getItem(this.prefix(store) + key);
    return raw === null ? undefined : JSON.parse(raw);
  }

  async keys(store: StoreName): Promise<string[]> {
    const prefix = this.prefix(store);
    const out: string[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const k = this.storage.key(i);
      if (k !== null && k.startsWith(prefix)) out.push(k.slice(prefix.length));
    }
    return out;
  }

  async entries(store: StoreName): Promise<Array<[string, unknown]>> {
    const out: Array<[string, unknown]> = [];
    for (const key of await this.keys(store)) {
      try {
        out.push([key, await this.get(store, key)]);
      } catch {
        // One unreadable record must not hide the others.
      }
    }
    return out;
  }

  async write(ops: readonly WriteOp[]): Promise<void> {
    for (const op of ops) {
      const k = this.prefix(op.store) + op.key;
      if (op.value === undefined) this.storage.removeItem(k);
      else this.storage.setItem(k, JSON.stringify(op.value));
    }
  }

  close(): void {}
}

class MemoryBackend implements StorageBackend {
  readonly kind = 'memory';
  readonly binary = true;
  private readonly stores: Record<StoreName, Map<string, unknown>> = { saves: new Map(), meta: new Map() };

  async get(store: StoreName, key: string): Promise<unknown> {
    return this.stores[store].get(key);
  }

  async keys(store: StoreName): Promise<string[]> {
    return [...this.stores[store].keys()];
  }

  async entries(store: StoreName): Promise<Array<[string, unknown]>> {
    return [...this.stores[store].entries()];
  }

  async write(ops: readonly WriteOp[]): Promise<void> {
    for (const op of ops) {
      if (op.value === undefined) this.stores[op.store].delete(op.key);
      else this.stores[op.store].set(op.key, op.value);
    }
  }

  close(): void {}
}

export const createMemoryBackend = (): StorageBackend => new MemoryBackend();

export interface BackendSources {
  /** Returns the IndexedDB factory. May throw or return nothing (sandboxed frames). */
  indexedDB(): IDBFactory | null | undefined;
  /** Returns localStorage. May throw or return nothing. */
  localStorage(): KeyValueStorage | null | undefined;
}

export const browserSources: BackendSources = {
  indexedDB: () => globalThis.indexedDB,
  localStorage: () => globalThis.localStorage,
};

async function probe(backend: StorageBackend): Promise<void> {
  await backend.write([{ store: 'meta', key: PROBE_KEY, value: { probe: 1 } }]);
  if ((await backend.get('meta', PROBE_KEY)) === undefined) throw new Error('probe record was not stored');
  await backend.write([{ store: 'meta', key: PROBE_KEY }]);
}

/**
 * Open the best backend that really accepts a write: IndexedDB, then localStorage, then memory.
 * Feature detection is not enough: private modes and sandboxed frames expose the APIs and then
 * refuse to store anything.
 */
export async function openBackend(sources: BackendSources = browserSources): Promise<StorageBackend> {
  try {
    const factory = sources.indexedDB();
    if (factory) {
      const backend = new IndexedDbBackend(await openDatabase(factory));
      try {
        await probe(backend);
        return backend;
      } catch (err) {
        backend.close();
        throw err;
      }
    }
  } catch (err) {
    console.warn('[storage] IndexedDB is not usable, trying localStorage', err);
  }
  try {
    const storage = sources.localStorage();
    if (storage) {
      const backend = new LocalStorageBackend(storage);
      await probe(backend);
      return backend;
    }
  } catch (err) {
    console.warn('[storage] localStorage is not usable, saves stay in memory', err);
  }
  return new MemoryBackend();
}

/** True for the errors browsers raise when the origin's storage is full. */
export function isQuotaError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { name?: unknown; code?: unknown };
  return e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014;
}
