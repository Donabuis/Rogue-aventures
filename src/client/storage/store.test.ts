import { describe, expect, it, vi } from 'vitest';
import { SAVE_VERSION } from '../../core/constants';
import type { SaveData } from '../../core/game';
import { type KeyValueStorage, openBackend } from './backend';
import { type SaveCodec, type SaveEnvelope, SaveError, decodeSave, deriveMeta, encodeSaveSync, parseEnvelope } from './envelope';
import { EMERGENCY_PREFIX, MAX_SLOTS, SaveStore, type SaveStoreOptions } from './store';
import { FakeBackend, FakeWebStorage, type Toast, tinySave } from './test-kit';

interface Rig {
  store: SaveStore;
  backend: FakeBackend;
  emergency: FakeWebStorage;
  toasts: Toast[];
  clock: { now: number };
  changes: { count: number };
}

function rig(over: Partial<SaveStoreOptions> & { backend?: FakeBackend; emergencyStore?: FakeWebStorage; clock?: { now: number } } = {}): Rig {
  const backend = over.backend ?? new FakeBackend();
  const emergency = over.emergencyStore ?? new FakeWebStorage();
  const toasts: Toast[] = [];
  const clock = over.clock ?? { now: 10_000 };
  const changes = { count: 0 };
  const store = new SaveStore({
    open: async () => backend,
    emergency,
    now: () => ++clock.now,
    notify: (text, kind) => void toasts.push({ text, kind }),
    onChange: () => void changes.count++,
    ...over,
  });
  return { store, backend, emergency, toasts, clock, changes };
}

const stored = (backend: FakeBackend, key: string): SaveEnvelope => backend.stores.saves.get(key) as SaveEnvelope;
const storedData = (backend: FakeBackend, key: string): Promise<SaveData> => decodeSave(stored(backend, key));

function damage(backend: FakeBackend, key: string): void {
  const env = stored(backend, key);
  const bytes = (env.data as Uint8Array).slice();
  bytes[bytes.length >> 1] ^= 0xff;
  backend.stores.saves.set(key, { ...env, data: bytes });
}

async function rejection(promise: Promise<unknown>): Promise<SaveError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof SaveError) return err;
    throw err;
  }
  throw new Error('expected a SaveError');
}

describe('slots', () => {
  it('stores a save with its summary and lists the most recent first', async () => {
    const { store, backend } = rig();
    expect(await store.save('a', tinySave({ name: 'Ada', level: 2 }), 'Mossfen')).toBe(true);
    expect(await store.save('b', tinySave({ name: 'Bram', level: 9 }), 'Cinderreach')).toBe(true);
    expect(store.list().map((m) => m.name)).toEqual(['Bram', 'Ada']);
    expect(await store.save('a', tinySave({ name: 'Ada', level: 3 }), 'Mossfen')).toBe(true);
    expect(store.list().map((m) => `${m.name} ${m.level}`)).toEqual(['Ada 3', 'Bram 9']);

    // The summary is stored on its own, equals the one inside the envelope and the one derived from the payload.
    const meta = backend.stores.meta.get('a');
    expect(meta).toEqual(store.list()[0]);
    expect(stored(backend, 'a').meta).toEqual(meta);
    expect(deriveMeta(await storedData(backend, 'a'), 'a', stored(backend, 'a').savedAt, 'Mossfen')).toEqual(meta);
    expect(meta).toMatchObject({ slot: 'a', name: 'Ada', classKey: 'wayfarer', level: 3, zone: 'Mossfen', seed: 77, playtime: 125, hardcore: false, version: SAVE_VERSION });

    const loaded = await store.load('b');
    expect(loaded.fromBackup).toBe(false);
    expect(loaded.data).toEqual(tinySave({ name: 'Bram', level: 9 }));
  });

  it('a new store on the same backend sees the slots without reading any payload', async () => {
    const first = rig();
    await first.store.save('a', tinySave({ name: 'Ada' }), 'Mossfen');
    await first.store.save('b', tinySave({ name: 'Bram' }), 'Mossfen');
    const get = vi.spyOn(first.backend, 'get');
    const second = rig({ backend: first.backend });
    await second.store.ready;
    expect(second.store.list().map((m) => m.name)).toEqual(['Bram', 'Ada']);
    expect(get.mock.calls.filter(([name]) => name === 'saves')).toEqual([]);
    expect(second.changes.count).toBeGreaterThan(0);
  });

  it('stores base64 text when the backend cannot hold binary values, and plain JSON without compression', async () => {
    const text = rig({ backend: new FakeBackend('localstorage', false) });
    await text.store.save('a', tinySave(), 'Mossfen');
    expect(stored(text.backend, 'a').encoding).toBe('gzip-base64');
    expect((await text.store.load('a')).data).toEqual(tinySave());

    const plain = rig({ compress: false });
    await plain.store.save('a', tinySave(), 'Mossfen');
    expect(stored(plain.backend, 'a').encoding).toBe('json');
    expect((await plain.store.load('a')).data).toEqual(tinySave());
  });

  it('removes a slot with its backup and summary', async () => {
    const { store, backend } = rig();
    await store.save('a', tinySave({ level: 1 }), 'Mossfen');
    await store.load('a');
    await store.save('a', tinySave({ level: 2 }), 'Mossfen');
    expect([...backend.stores.saves.keys()].sort()).toEqual(['a', 'a.bak']);
    await store.remove('a');
    expect(store.list()).toEqual([]);
    expect(backend.stores.saves.size).toBe(0);
    expect(backend.stores.meta.size).toBe(0);
    expect((await rejection(store.load('a'))).code).toBe('missing');
  });

  it('a save still waiting to be written does not come back after its slot is removed', async () => {
    const { store, backend } = rig();
    const pending = store.save('a', tinySave(), 'Mossfen');
    await store.remove('a');
    expect(await pending).toBe(false);
    await store.flush();
    expect(backend.stores.saves.size).toBe(0);
    expect(store.list()).toEqual([]);
  });

  it(`holds at most ${MAX_SLOTS} journeys and says clearly when full`, async () => {
    const { store } = rig();
    for (let i = 0; i < MAX_SLOTS; i++) {
      expect(store.isFull()).toBe(false);
      await store.save(store.newSlot(), tinySave({ name: `Hero ${i}` }), 'Mossfen');
    }
    expect(store.list()).toHaveLength(MAX_SLOTS);
    expect(new Set(store.list().map((m) => m.slot)).size).toBe(MAX_SLOTS);
    expect(store.isFull()).toBe(true);

    const file = (await store.exportText(store.list()[0]!.slot)).text;
    const err = await rejection(store.importText(file));
    expect(err.code).toBe('full');
    expect(err.message).toMatch(/All 20 journey slots are in use/);
    expect(store.list()).toHaveLength(MAX_SLOTS);

    await store.remove(store.list()[0]!.slot);
    expect(store.isFull()).toBe(false);
    expect((await store.importText(file)).name).toBe('Hero 19');
  });
});

describe('backup', () => {
  it('keeps the previous good save and uses it when the newest is damaged', async () => {
    const { store, backend, toasts } = rig();
    await store.save('a', tinySave({ level: 5 }), 'Mossfen');
    await store.save('a', tinySave({ level: 6 }), 'Mossfen');
    expect((await storedData(backend, 'a.bak')).entities[0]!.player!.level).toBe(5);
    expect((await storedData(backend, 'a')).entities[0]!.player!.level).toBe(6);

    damage(backend, 'a');
    const loaded = await store.load('a');
    expect(loaded.fromBackup).toBe(true);
    expect(loaded.data.entities[0]!.player!.level).toBe(5);
    expect(toasts).toEqual([{ text: 'The latest save of Tamsin was damaged. The previous save was restored.', kind: 'warn' }]);

    // Saving again must not push the damaged save into the backup.
    await store.save('a', tinySave({ level: 7 }), 'Mossfen');
    expect((await storedData(backend, 'a.bak')).entities[0]!.player!.level).toBe(5);
    expect((await storedData(backend, 'a')).entities[0]!.player!.level).toBe(7);
  });

  it('a store that did not load the slot leaves the existing backup alone', async () => {
    const first = rig();
    await first.store.save('a', tinySave({ level: 5 }), 'Mossfen');
    await first.store.save('a', tinySave({ level: 6 }), 'Mossfen');
    const second = rig({ backend: first.backend });
    damage(first.backend, 'a');
    await second.store.save('a', tinySave({ level: 9 }), 'Mossfen');
    expect((await storedData(first.backend, 'a.bak')).entities[0]!.player!.level).toBe(5);
  });

  it('reports the damage when the backup is unreadable too', async () => {
    const { store, backend, toasts } = rig();
    await store.save('a', tinySave({ level: 5 }), 'Mossfen');
    await store.save('a', tinySave({ level: 6 }), 'Mossfen');
    damage(backend, 'a');
    damage(backend, 'a.bak');
    const err = await rejection(store.load('a'));
    expect(err.code).toBe('corrupt');
    expect(toasts).toEqual([]);
  });

  it('does not fall back to an older backup when the newest save is from a newer game', async () => {
    const { store, backend } = rig();
    await store.save('a', tinySave({ level: 5 }), 'Mossfen');
    await store.save('a', tinySave({ level: 6 }), 'Mossfen');
    backend.stores.saves.set('a', encodeSaveSync(tinySave({ version: SAVE_VERSION + 1 }), deriveMeta(tinySave(), 'a', 1, 'Mossfen')));
    expect((await rejection(store.load('a'))).code).toBe('newer');
  });

  it('loads an older stored save through the migration table', async () => {
    const backend = new FakeBackend();
    const old = rig({ backend, codec: { version: 1, migrations: {} } });
    await old.store.save('a', tinySave({ version: 1 }), 'Mossfen');
    const codec: SaveCodec = { version: 2, migrations: { 1: (d) => ({ ...d, flags: { upgraded: 1 } }) } };
    const next = rig({ backend, codec });
    const loaded = await next.store.load('a');
    expect(loaded.data.version).toBe(2);
    expect(loaded.data.flags).toEqual({ upgraded: 1 });
  });
});

describe('coalesced writes', () => {
  const levels = async (backend: FakeBackend): Promise<number[]> => {
    const out: number[] = [];
    for (const ops of backend.writes) {
      const put = ops.find((op) => op.store === 'saves' && op.key === 'a');
      if (put) out.push((await decodeSave(put.value)).entities[0]!.player!.level);
    }
    return out;
  };

  it('three saves requested in a row store only the last state', async () => {
    const { store, backend } = rig();
    const results = await Promise.all([
      store.save('a', tinySave({ level: 1 }), 'Mossfen'),
      store.save('a', tinySave({ level: 2 }), 'Mossfen'),
      store.save('a', tinySave({ level: 3 }), 'Mossfen'),
    ]);
    expect(results).toEqual([true, true, true]);
    expect(await levels(backend)).toEqual([3]);
    expect(store.list()[0]!.level).toBe(3);
    expect((backend.stores.meta.get('a') as { level: number }).level).toBe(3);
  });

  it('saves requested while a write is running wait for it, and only the latest of them is written', async () => {
    const { store, backend } = rig();
    backend.delay = 25;
    const first = store.save('a', tinySave({ level: 1 }), 'Mossfen');
    // Let the first write get under way before the next two arrive.
    await new Promise((r) => setTimeout(r, 10));
    const second = store.save('a', tinySave({ level: 2 }), 'Mossfen');
    const third = store.save('a', tinySave({ level: 3 }), 'Mossfen');
    expect(second).toBe(third);
    expect(await first).toBe(true);
    expect(await levels(backend)).toEqual([1]);
    expect(await third).toBe(true);
    expect(await levels(backend)).toEqual([1, 3]);
    // Each write is one whole transaction: backup, payload and summary together, never interleaved.
    expect(backend.writes.map((ops) => ops.map((op) => `${op.store}:${op.key}`))).toEqual([
      ['saves:a', 'meta:a'],
      ['saves:a.bak', 'saves:a', 'meta:a'],
    ]);
    expect((await storedData(backend, 'a.bak')).entities[0]!.player!.level).toBe(1);
  });

  it('different slots are written one after the other', async () => {
    const { store, backend } = rig();
    backend.delay = 5;
    await Promise.all([store.save('a', tinySave({ level: 1 }), 'Mossfen'), store.save('b', tinySave({ level: 2 }), 'Mossfen'), store.save('a', tinySave({ level: 3 }), 'Mossfen')]);
    expect(backend.writes.map((ops) => ops[0]!.key)).toEqual(['a', 'b']);
    expect(await levels(backend)).toEqual([3]);
  });
});

describe('failures', () => {
  const quota = (): Error => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });

  it('reports a full disk once, with advice, and keeps the summary truthful', async () => {
    const { store, backend, toasts } = rig();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await store.save('a', tinySave({ level: 1 }), 'Mossfen');
    backend.failure = quota();
    expect(await store.save('a', tinySave({ level: 2 }), 'Mossfen')).toBe(false);
    expect(await store.save('b', tinySave({ level: 2 }), 'Mossfen')).toBe(false);
    expect(await store.save('a', tinySave({ level: 3 }), 'Mossfen')).toBe(false);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.text).toMatch(/Storage is full.*Delete old journeys.*export/);
    // What the list shows is what is really stored: level 1, and no slot b.
    expect(store.list().map((m) => `${m.slot} ${m.level}`)).toEqual(['a 1']);

    backend.failure = null;
    expect(await store.save('a', tinySave({ level: 4 }), 'Mossfen')).toBe(true);
    expect(store.list()[0]!.level).toBe(4);
    errors.mockRestore();
  });

  it('reports other write failures once and never rejects', async () => {
    const { store, backend, toasts } = rig();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    backend.failure = new Error('disk on fire');
    expect(await store.save('a', tinySave(), 'Mossfen')).toBe(false);
    expect(await store.save('a', tinySave(), 'Mossfen')).toBe(false);
    await expect(store.remove('a')).resolves.toBeUndefined();
    expect(toasts).toEqual([{ text: 'Saving failed. Export your journey to a file to keep it safe.', kind: 'bad' }]);
    errors.mockRestore();
  });

  it('falls back to memory, and says so once, when IndexedDB and localStorage both refuse to write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refusing: KeyValueStorage = {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: () => {
        throw Object.assign(new Error('denied'), { name: 'SecurityError' });
      },
      removeItem: () => {},
    };
    const brokenFactory = {
      open: () => {
        throw Object.assign(new Error('denied'), { name: 'SecurityError' });
      },
    } as unknown as IDBFactory;
    const backend = await openBackend({ indexedDB: () => brokenFactory, localStorage: () => refusing });
    expect(backend.kind).toBe('memory');
    expect((await openBackend({ indexedDB: () => { throw new Error('sandboxed'); }, localStorage: () => { throw new Error('sandboxed'); } })).kind).toBe('memory');

    const toasts: Toast[] = [];
    const store = new SaveStore({ open: async () => backend, emergency: null, now: () => 1, notify: (text, kind) => void toasts.push({ text, kind }) });
    await store.ready;
    expect(store.kind).toBe('memory');
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ kind: 'warn' });
    expect(toasts[0]!.text).toMatch(/lost when the tab closes/);
    // Saving still works for as long as the tab lives.
    expect(await store.save('a', tinySave(), 'Mossfen')).toBe(true);
    expect((await store.load('a')).data).toEqual(tinySave());
    expect(store.writeEmergency('a', tinySave(), 'Mossfen')).toBe(false);
    expect(toasts).toHaveLength(1);
    warn.mockRestore();
  });

  it('uses localStorage when IndexedDB is missing, with working stores', async () => {
    const web = new FakeWebStorage();
    const backend = await openBackend({ indexedDB: () => undefined, localStorage: () => web });
    expect(backend.kind).toBe('localstorage');
    expect(backend.binary).toBe(false);
    expect(web.items.size).toBe(0);
    await backend.write([{ store: 'saves', key: 'a', value: { n: 1 } }, { store: 'meta', key: 'a', value: { m: 1 } }, { store: 'meta', key: 'b', value: { m: 2 } }]);
    web.items.set('unrelated', 'x');
    expect(await backend.get('saves', 'a')).toEqual({ n: 1 });
    expect(await backend.get('saves', 'zzz')).toBeUndefined();
    expect(await backend.keys('saves')).toEqual(['a']);
    expect(await backend.entries('meta')).toEqual([['a', { m: 1 }], ['b', { m: 2 }]]);
    await backend.write([{ store: 'meta', key: 'a' }]);
    expect(await backend.keys('meta')).toEqual(['b']);

    const store = new SaveStore({ open: async () => backend, emergency: web, now: () => 5, notify: () => {} });
    expect(await store.save('s', tinySave(), 'Mossfen')).toBe(true);
    expect((await store.load('s')).data).toEqual(tinySave());
  });

  it('repairs summaries after an interrupted write', async () => {
    const first = rig();
    await first.store.save('a', tinySave({ name: 'Ada' }), 'Mossfen');
    await first.store.save('b', tinySave({ name: 'Bram' }), 'Mossfen');
    first.backend.stores.meta.delete('a');
    first.backend.stores.saves.delete('b');
    first.backend.stores.saves.set('junk', { nonsense: true });
    const second = rig({ backend: first.backend });
    await second.store.ready;
    expect(second.store.list().map((m) => m.name)).toEqual(['Ada']);
    expect([...first.backend.stores.meta.keys()]).toEqual(['a']);
    expect([...first.backend.stores.saves.keys()]).toEqual(['a']);
  });
});

describe('emergency copy', () => {
  it('is merged on the next start when it is newer than the stored save', async () => {
    const first = rig();
    await first.store.save('a', tinySave({ level: 5 }), 'Mossfen');
    await first.store.load('a');
    // The page closes: the synchronous copy is written but the normal write never happens.
    expect(first.store.writeEmergency('a', tinySave({ level: 6 }), 'Cinderreach')).toBe(true);
    const key = `${EMERGENCY_PREFIX}a`;
    expect(parseEnvelope(first.emergency.getItem(key)!).encoding).toBe('json');

    const second = rig({ backend: first.backend, emergencyStore: first.emergency, clock: first.clock });
    await second.store.ready;
    // Closing the tab while playing is normal: the copy is merged without bothering the player.
    expect(second.toasts).toEqual([]);
    expect(first.emergency.getItem(key)).toBeNull();
    expect(second.store.list()[0]).toMatchObject({ slot: 'a', level: 6, zone: 'Cinderreach' });
    expect((await second.store.load('a')).data.entities[0]!.player!.level).toBe(6);
    // The save it replaced became the backup.
    expect((await storedData(first.backend, 'a.bak')).entities[0]!.player!.level).toBe(5);
  });

  it('is dropped when the stored save is newer or when it is damaged', async () => {
    const first = rig();
    first.store.writeEmergency('a', tinySave({ level: 6 }), 'Mossfen');
    await first.store.save('a', tinySave({ level: 7 }), 'Mossfen');
    // A finished normal write of the same or a newer state makes the copy pointless.
    expect(first.emergency.items.size).toBe(0);

    first.emergency.setItem(`${EMERGENCY_PREFIX}a`, JSON.stringify(encodeSaveSync(tinySave({ level: 2 }), deriveMeta(tinySave({ level: 2 }), 'a', 5, 'Mossfen'))));
    first.emergency.setItem(`${EMERGENCY_PREFIX}b`, '{"format":"rogue-aventures-save","truncated');
    const second = rig({ backend: first.backend, emergencyStore: first.emergency, clock: first.clock });
    await second.store.ready;
    expect(second.toasts).toEqual([]);
    expect(first.emergency.items.size).toBe(0);
    expect(second.store.list().map((m) => `${m.slot} ${m.level}`)).toEqual(['a 7']);
  });

  it('an older write finishing late does not discard a newer emergency copy', async () => {
    const { store, backend, emergency } = rig();
    backend.delay = 20;
    const write = store.save('a', tinySave({ level: 1 }), 'Mossfen');
    await new Promise((r) => setTimeout(r, 8));
    store.writeEmergency('a', tinySave({ level: 2 }), 'Mossfen');
    await write;
    expect(emergency.items.size).toBe(1);
  });

  it('restores a character whose first save never reached the store, and survives a full emergency storage', async () => {
    const first = rig();
    first.store.writeEmergency('fresh', tinySave({ name: 'Newcomer' }), 'Mossfen');
    const second = rig({ backend: first.backend, emergencyStore: first.emergency, clock: first.clock });
    await second.store.ready;
    expect(second.store.list().map((m) => m.name)).toEqual(['Newcomer']);

    second.emergency.failure = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    expect(second.store.writeEmergency('fresh', tinySave(), 'Mossfen')).toBe(false);
    expect(second.toasts.filter((t) => t.kind === 'bad')).toEqual([]);
  });

  it('is removed together with its slot', async () => {
    const { store, emergency } = rig();
    await store.save('a', tinySave(), 'Mossfen');
    store.writeEmergency('a', tinySave(), 'Mossfen');
    await store.remove('a');
    expect(emergency.items.size).toBe(0);
  });
});

describe('export and import', () => {
  it('exports a slot as envelope text and imports it into a new slot', async () => {
    const { store } = rig();
    await store.save('a', tinySave({ name: 'Ada', level: 12 }), 'Mossfen');
    const { text, meta } = await store.exportText('a');
    expect(meta.name).toBe('Ada');
    const env = parseEnvelope(text);
    expect(env).toMatchObject({ format: 'rogue-aventures-save', version: SAVE_VERSION, encoding: 'gzip-base64' });
    expect(Object.keys(env).sort()).toEqual(['checksum', 'data', 'encoding', 'format', 'meta', 'savedAt', 'version']);

    const other = rig();
    const imported = await other.store.importText(text);
    expect(imported.slot).not.toBe('a');
    expect(imported).toMatchObject({ name: 'Ada', level: 12, classKey: 'wayfarer', seed: 77 });
    expect(imported.zone.length).toBeGreaterThan(0);
    expect(other.store.list()).toEqual([imported]);
    expect((await other.store.load(imported.slot)).data).toEqual(tinySave({ name: 'Ada', level: 12 }));

    // Importing the same file again on the same device makes a second, independent copy.
    const again = await other.store.importText(text);
    expect(again.slot).not.toBe(imported.slot);
    expect(other.store.list()).toHaveLength(2);
  });

  it('refuses files that are damaged, foreign or from a newer game', async () => {
    const { store } = rig();
    await store.save('a', tinySave(), 'Mossfen');
    const { text } = await store.exportText('a');
    const env = parseEnvelope(text);
    const data = env.data as string;
    const flipped = data.slice(0, 40) + (data[40] === 'A' ? 'B' : 'A') + data.slice(41);
    expect((await rejection(store.importText(JSON.stringify({ ...env, data: flipped })))).code).toBe('corrupt');
    expect((await rejection(store.importText('{"hello":"world"}'))).code).toBe('invalid');
    expect((await rejection(store.importText('not a save at all'))).code).toBe('invalid');
    const newer = JSON.stringify(encodeSaveSync(tinySave({ version: SAVE_VERSION + 3 }), deriveMeta(tinySave(), 'z', 1, 'Mossfen')));
    expect((await rejection(store.importText(newer))).code).toBe('newer');
    expect(store.list()).toHaveLength(1);
  });
});

describe('fallen heroes', () => {
  const hero = { name: 'Ysolde', classKey: 'shade', level: 14, playtime: 3600, cause: 'Gloamfang', zone: 'Mossfen', diedAt: 99 };

  it('buries a hardcore character: the slot is gone for good and only the summary remains', async () => {
    const { store, backend } = rig();
    await store.save('h', tinySave({ name: 'Ysolde', hardcore: true }), 'Mossfen');
    await store.load('h');
    await store.save('h', tinySave({ name: 'Ysolde', hardcore: true, level: 14 }), 'Mossfen');
    store.writeEmergency('h', tinySave({ name: 'Ysolde', hardcore: true, level: 14 }), 'Mossfen');
    const exported = (await store.exportText('h')).text;

    await store.bury('h', hero);
    expect(store.list()).toEqual([]);
    expect(store.fallen()).toEqual([{ ...hero, origin: 'h' }]);
    expect(backend.stores.saves.size).toBe(0);
    expect((await rejection(store.load('h'))).code).toBe('missing');

    // A new session still remembers the hero, ignores the stale emergency copy and refuses the exported file.
    const next = rig({ backend, emergencyStore: new FakeWebStorage() });
    next.emergency.setItem(`${EMERGENCY_PREFIX}h`, JSON.stringify(encodeSaveSync(tinySave({ hardcore: true }), deriveMeta(tinySave({ hardcore: true }), 'h', 1e15, 'Mossfen'))));
    await next.store.ready;
    expect(next.store.fallen()).toEqual([{ ...hero, origin: 'h' }]);
    expect(next.store.list()).toEqual([]);
    expect(next.emergency.items.size).toBe(0);
    const err = await rejection(next.store.importText(exported));
    expect(err.code).toBe('ended');
    expect(err.message).toMatch(/already ended/);
  });

  it('a hardcore journey cannot be duplicated on one device, but moves to another with its origin', async () => {
    const { store } = rig();
    await store.save('h', tinySave({ hardcore: true }), 'Mossfen');
    const file = (await store.exportText('h')).text;
    expect((await rejection(store.importText(file))).message).toMatch(/cannot be copied/);

    const elsewhere = rig();
    const moved = await elsewhere.store.importText(file);
    expect(moved.origin).toBe('h');
    // Dying there buries the origin, so the original file is refused afterwards.
    await elsewhere.store.bury(moved.slot, hero);
    expect(elsewhere.store.fallen()[0]!.origin).toBe('h');
    expect((await rejection(elsewhere.store.importText(file))).code).toBe('ended');
  });
});
