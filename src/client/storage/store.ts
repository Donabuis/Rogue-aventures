/**
 * Save slots on top of a backend: summaries, coalesced writes, a backup per slot, the emergency
 * copy written while the page closes, import and export, and the list of fallen hardcore heroes.
 * It knows nothing about the Client or the DOM, so it runs in Node tests with fake backends.
 */
import type { ToastKind } from '../../core/event-types';
import type { SaveData } from '../../core/game';
import { type KeyValueStorage, type StorageBackend, type WriteOp, createMemoryBackend, isQuotaError } from './backend';
import {
  DEFAULT_CODEC, type SaveCodec, type SaveEnvelope, SaveError, asEnvelope, decodeSave, deriveMeta, encodeSave, encodeSaveSync,
  originOf, parseEnvelope, playerOf, serializeEnvelope,
} from './envelope';
import type { BackendKind, FallenHero, SaveMeta } from './types';

export const MAX_SLOTS = 20;
export const MAX_FALLEN = 40;
export const EMERGENCY_PREFIX = 'rogue-aventures:emergency:';
export const SLOTS_FULL_MESSAGE = `All ${MAX_SLOTS} journey slots are in use. Delete a journey, or export it to a file and then delete it, to make room.`;

const BACKUP_SUFFIX = '.bak';
const FALLEN_KEY = '@fallen';

type ZoneSource = Parameters<typeof deriveMeta>[3];

export interface SaveStoreOptions {
  /** Opens the backend. A rejection falls back to memory. */
  open(): Promise<StorageBackend>;
  /** Synchronous storage for the emergency copy, or null when there is none. */
  emergency: KeyValueStorage | null;
  /** Milliseconds since the epoch. */
  now(): number;
  /** Tell the player something (a toast). */
  notify(text: string, kind: ToastKind): void;
  /** The slot list or the fallen list changed. */
  onChange?(): void;
  /** Default true. */
  compress?: boolean;
  codec?: SaveCodec;
}

export interface LoadedSave {
  data: SaveData;
  meta: SaveMeta;
  /** The newest save was unreadable and the previous one was used. */
  fromBackup: boolean;
}

interface PendingWrite {
  data: SaveData;
  meta: SaveMeta;
  promise: Promise<boolean>;
  resolve(ok: boolean): void;
}

const isMeta = (v: unknown): v is SaveMeta =>
  typeof v === 'object' && v !== null && typeof (v as SaveMeta).slot === 'string' && typeof (v as SaveMeta).savedAt === 'number';

/** Lets the frame that took the snapshot finish before the heavy part of a save starts. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export class SaveStore {
  /** Resolves when the backend is open and the slot list is known. Never rejects. */
  readonly ready: Promise<void>;
  private backend: StorageBackend | null = null;
  /** Every operation that touches the backend runs on this chain, one after the other. */
  private chain: Promise<unknown>;
  private readonly metas = new Map<string, SaveMeta>();
  private sorted: SaveMeta[] | null = null;
  /** Latest snapshot of each slot that is still waiting to be written. */
  private readonly pending = new Map<string, PendingWrite>();
  /** Envelope of each slot known to be readable (loaded or written this session): the next backup. */
  private readonly verified = new Map<string, SaveEnvelope>();
  /** savedAt of the emergency copies written this session. */
  private readonly emergencies = new Map<string, number>();
  private heroes: FallenHero[] = [];
  private quotaReported = false;
  private failureReported = false;
  private readonly codec: SaveCodec;
  private readonly compress: boolean;

  constructor(private readonly opts: SaveStoreOptions) {
    this.codec = opts.codec ?? DEFAULT_CODEC;
    this.compress = opts.compress !== false;
    this.ready = this.start();
    this.chain = this.ready;
  }

  get kind(): BackendKind | null {
    return this.backend?.kind ?? null;
  }

  /** Slot summaries, most recently saved first. The array is shared: do not change it. */
  list(): SaveMeta[] {
    this.sorted ??= [...this.metas.values()].sort((a, b) => b.savedAt - a.savedAt);
    return this.sorted;
  }

  has(slot: string): boolean {
    return this.metas.has(slot);
  }

  isFull(): boolean {
    return this.metas.size >= MAX_SLOTS;
  }

  /** A slot id that is not in use. Nothing is stored until the first save. */
  newSlot(): string {
    let id: string;
    do {
      id = `j${this.opts.now().toString(36)}${Math.floor(Math.random() * 0x100000).toString(36).padStart(4, '0')}`;
    } while (this.metas.has(id) || this.pending.has(id));
    return id;
  }

  fallen(): FallenHero[] {
    return this.heroes;
  }

  /**
   * Store a snapshot in a slot. The summary is updated at once; the write happens later, one at
   * a time. A snapshot that arrives while an earlier one of the same slot is still waiting
   * replaces it, so only the latest state is written. Resolves true once this state or a newer
   * one is stored.
   */
  save(slot: string, data: SaveData, zones?: ZoneSource): Promise<boolean> {
    return this.put(slot, data, deriveMeta(data, slot, this.opts.now(), zones, this.metas.get(slot)?.origin));
  }

  /** Read a slot, falling back to its backup when the newest save is unreadable. Rejects with a SaveError. */
  load(slot: string): Promise<LoadedSave> {
    return this.enqueue(async (backend) => {
      const read = await this.read(backend, slot);
      this.verified.set(slot, read.env);
      if (read.fromBackup) {
        this.opts.notify(`The latest save of ${read.env.meta.name} was damaged. The previous save was restored.`, 'warn');
      }
      return { data: read.data, meta: read.env.meta, fromBackup: read.fromBackup };
    });
  }

  remove(slot: string): Promise<void> {
    const waiting = this.pending.get(slot);
    if (waiting) {
      this.pending.delete(slot);
      waiting.resolve(false);
    }
    this.metas.delete(slot);
    this.dropEmergency(slot);
    this.changed();
    return this.enqueue(async (backend) => {
      this.verified.delete(slot);
      try {
        await backend.write([{ store: 'saves', key: slot }, { store: 'saves', key: slot + BACKUP_SUFFIX }, { store: 'meta', key: slot }]);
      } catch (err) {
        this.fail(err);
      }
    });
  }

  /** The slot as the text of a .rasave file. Rejects with a SaveError when it cannot be read. */
  exportText(slot: string): Promise<{ text: string; meta: SaveMeta }> {
    return this.enqueue(async (backend) => {
      const { env } = await this.read(backend, slot);
      return { text: serializeEnvelope(env), meta: env.meta };
    });
  }

  /** Validate the text of a .rasave file and store it in a new slot. Rejects with a SaveError. */
  async importText(text: string): Promise<SaveMeta> {
    const env = parseEnvelope(text);
    const data = await decodeSave(env, this.codec);
    await this.ready;
    const hardcore = playerOf(data)?.player?.hardcore === true;
    const origin = originOf(env.meta);
    if (hardcore) {
      if (this.isFallen(origin)) throw new SaveError('ended', 'This hardcore journey has already ended and cannot be brought back.');
      for (const meta of this.metas.values()) {
        if (originOf(meta) === origin) throw new SaveError('ended', 'This hardcore journey is already on this device. Hardcore journeys cannot be copied.');
      }
    }
    if (this.isFull()) throw new SaveError('full', SLOTS_FULL_MESSAGE);
    const slot = this.newSlot();
    const meta = deriveMeta(data, slot, this.opts.now(), undefined, hardcore ? origin : undefined);
    if (!(await this.put(slot, data, meta))) throw new SaveError('full', 'The journey could not be stored on this device.');
    return meta;
  }

  /** Record a dead hardcore character and delete its slot for good. */
  bury(slot: string | null, hero: Omit<FallenHero, 'origin'>): Promise<void> {
    const meta = slot === null ? undefined : this.metas.get(slot);
    this.heroes = [{ ...hero, origin: meta ? originOf(meta) : slot ?? '' }, ...this.heroes].slice(0, MAX_FALLEN);
    this.changed();
    const written = this.enqueue(async (backend) => {
      try {
        await backend.write([{ store: 'meta', key: FALLEN_KEY, value: this.heroes }]);
      } catch (err) {
        this.fail(err);
      }
    });
    return slot === null ? written : this.remove(slot);
  }

  /**
   * Write an uncompressed copy of a snapshot to synchronous storage, for when the page may close
   * before the normal write finishes. It is merged into the slot on the next start if it is newer.
   */
  writeEmergency(slot: string, data: SaveData, zones?: ZoneSource): boolean {
    const storage = this.opts.emergency;
    if (!storage) return false;
    try {
      const meta = deriveMeta(data, slot, this.opts.now(), zones, this.metas.get(slot)?.origin);
      storage.setItem(EMERGENCY_PREFIX + slot, JSON.stringify(encodeSaveSync(data, meta)));
      this.emergencies.set(slot, meta.savedAt);
      return true;
    } catch {
      // Too large for the quota, or storage is blocked: the normal write is still on its way.
      return false;
    }
  }

  /** Resolves once everything requested so far has been written or has failed. */
  async flush(): Promise<void> {
    let seen: Promise<unknown>;
    do {
      seen = this.chain;
      await seen;
    } while (seen !== this.chain);
  }

  close(): void {
    this.backend?.close();
  }

  private async start(): Promise<void> {
    let backend: StorageBackend;
    try {
      backend = await this.opts.open();
    } catch (err) {
      console.warn('[storage] no backend could be opened, saves stay in memory', err);
      backend = createMemoryBackend();
    }
    this.backend = backend;
    try {
      for (const [key, value] of await backend.entries('meta')) {
        if (key === FALLEN_KEY) {
          if (Array.isArray(value)) this.heroes = [...this.heroes, ...(value as FallenHero[])].slice(0, MAX_FALLEN);
        } else if (isMeta(value) && !this.metas.has(key)) {
          this.metas.set(key, value);
        }
      }
      await this.repair(backend);
    } catch (err) {
      this.fail(err);
    }
    await this.reconcileEmergencies(backend);
    if (backend.kind === 'memory') {
      this.opts.notify('This browser is blocking storage, so journeys are lost when the tab closes. Export a journey to a file to keep it.', 'warn');
    }
    this.changed();
  }

  /**
   * Make summaries and payloads agree again after an interrupted write (localStorage has no
   * transactions): drop summaries without a payload and rebuild summaries of orphaned payloads.
   */
  private async repair(backend: StorageBackend): Promise<void> {
    const stored = new Set<string>();
    for (const key of await backend.keys('saves')) stored.add(key.endsWith(BACKUP_SUFFIX) ? key.slice(0, -BACKUP_SUFFIX.length) : key);
    const ops: WriteOp[] = [];
    for (const slot of [...this.metas.keys()]) {
      if (stored.has(slot) || this.pending.has(slot)) continue;
      this.metas.delete(slot);
      ops.push({ store: 'meta', key: slot });
    }
    for (const slot of stored) {
      if (this.metas.has(slot)) continue;
      const meta = (await this.embeddedMeta(backend, slot)) ?? (await this.embeddedMeta(backend, slot + BACKUP_SUFFIX));
      if (meta) {
        this.metas.set(slot, { ...meta, slot });
        ops.push({ store: 'meta', key: slot, value: { ...meta, slot } });
      } else {
        ops.push({ store: 'saves', key: slot }, { store: 'saves', key: slot + BACKUP_SUFFIX });
      }
    }
    if (ops.length) await backend.write(ops);
  }

  private async embeddedMeta(backend: StorageBackend, key: string): Promise<SaveMeta | null> {
    try {
      const meta = asEnvelope(await backend.get('saves', key)).meta;
      return isMeta(meta) ? meta : null;
    } catch {
      return null;
    }
  }

  /** Merge emergency copies left by a tab that closed before its last write finished. */
  private async reconcileEmergencies(backend: StorageBackend): Promise<void> {
    const storage = this.opts.emergency;
    if (!storage) return;
    const keys: string[] = [];
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key !== null && key.startsWith(EMERGENCY_PREFIX)) keys.push(key);
      }
    } catch {
      return;
    }
    for (const key of keys) {
      const slot = key.slice(EMERGENCY_PREFIX.length);
      let keep = false;
      try {
        const env = parseEnvelope(storage.getItem(key) ?? '');
        const data = await decodeSave(env, this.codec);
        const stored = this.metas.get(slot);
        const wanted = stored ? env.savedAt > stored.savedAt : !this.isFallen(originOf(env.meta)) && !this.isFull();
        if (wanted) {
          try {
            this.verified.set(slot, (await this.read(backend, slot)).env);
          } catch {
            // Nothing readable is stored for the slot, so there is nothing to keep as its backup.
          }
          const meta = deriveMeta(data, slot, env.savedAt, typeof env.meta.zone === 'string' ? env.meta.zone : undefined, env.meta.origin);
          this.metas.set(slot, meta);
          keep = !(await this.write(backend, slot, data, meta));
          if (!keep) this.opts.notify(`Recovered the last moments of ${meta.name}'s journey.`, 'info');
        }
      } catch {
        // An unreadable emergency copy is worth nothing: it is dropped below.
      }
      if (!keep) this.dropEmergency(slot);
    }
  }

  private dropEmergency(slot: string): void {
    this.emergencies.delete(slot);
    try {
      this.opts.emergency?.removeItem(EMERGENCY_PREFIX + slot);
    } catch {
      // Blocked storage holds no emergency copy either.
    }
  }

  private isFallen(origin: string): boolean {
    return origin !== '' && this.heroes.some((h) => h.origin === origin);
  }

  private changed(): void {
    this.sorted = null;
    try {
      this.opts.onChange?.();
    } catch (err) {
      console.error('[storage] change listener failed', err);
    }
  }

  private enqueue<T>(op: (backend: StorageBackend) => Promise<T>): Promise<T> {
    const run = this.chain.then(() => op(this.backend as StorageBackend));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private put(slot: string, data: SaveData, meta: SaveMeta): Promise<boolean> {
    this.metas.set(slot, meta);
    this.changed();
    const waiting = this.pending.get(slot);
    if (waiting) {
      waiting.data = data;
      waiting.meta = meta;
      return waiting.promise;
    }
    let resolve!: (ok: boolean) => void;
    const promise = new Promise<boolean>((r) => {
      resolve = r;
    });
    this.pending.set(slot, { data, meta, promise, resolve });
    void this.enqueue(async (backend) => {
      await nextTask();
      const job = this.pending.get(slot);
      if (!job) return;
      this.pending.delete(slot);
      job.resolve(await this.write(backend, slot, job.data, job.meta));
    });
    return promise;
  }

  /** Encode and store one snapshot, moving the last readable save of the slot to its backup. */
  private async write(backend: StorageBackend, slot: string, data: SaveData, meta: SaveMeta): Promise<boolean> {
    try {
      const env = await encodeSave(data, meta, { compress: this.compress, binary: backend.binary });
      const previous = this.verified.get(slot);
      const ops: WriteOp[] = [];
      if (previous) ops.push({ store: 'saves', key: slot + BACKUP_SUFFIX, value: previous });
      ops.push({ store: 'saves', key: slot, value: env }, { store: 'meta', key: slot, value: meta });
      await backend.write(ops);
      this.verified.set(slot, env);
      const emergency = this.emergencies.get(slot);
      if (emergency !== undefined && emergency <= env.savedAt) this.dropEmergency(slot);
      return true;
    } catch (err) {
      this.fail(err);
      await this.resyncMeta(backend, slot);
      return false;
    }
  }

  /** After a failed write the summary shown to the player must describe what is really stored. */
  private async resyncMeta(backend: StorageBackend, slot: string): Promise<void> {
    if (this.pending.has(slot)) return;
    try {
      const stored = await backend.get('meta', slot);
      if (isMeta(stored)) this.metas.set(slot, stored);
      else this.metas.delete(slot);
    } catch {
      this.metas.delete(slot);
    }
    this.changed();
  }

  private async read(backend: StorageBackend, slot: string): Promise<{ env: SaveEnvelope; data: SaveData; fromBackup: boolean }> {
    let failure: unknown;
    try {
      const raw = await backend.get('saves', slot);
      if (raw !== undefined) return { env: raw as SaveEnvelope, data: await decodeSave(raw, this.codec), fromBackup: false };
      failure = new SaveError('missing', 'This journey no longer exists.');
    } catch (err) {
      // A save from a newer game is not damaged: falling back to an older backup would overwrite it later.
      if (err instanceof SaveError && err.code === 'newer') throw err;
      failure = err;
    }
    try {
      const raw = await backend.get('saves', slot + BACKUP_SUFFIX);
      if (raw !== undefined) return { env: raw as SaveEnvelope, data: await decodeSave(raw, this.codec), fromBackup: true };
    } catch {
      // The backup is unreadable too: report what was wrong with the newest save.
    }
    throw failure;
  }

  private fail(err: unknown): void {
    console.error('[storage] storage operation failed', err);
    if (isQuotaError(err)) {
      if (this.quotaReported) return;
      this.quotaReported = true;
      this.opts.notify('Storage is full, so the journey could not be saved. Delete old journeys, or export them to a file first, to make room.', 'bad');
    } else if (!this.failureReported) {
      this.failureReported = true;
      this.opts.notify('Saving failed. Export your journey to a file to keep it safe.', 'bad');
    }
  }
}
