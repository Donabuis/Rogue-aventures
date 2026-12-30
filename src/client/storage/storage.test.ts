import { describe, expect, it, vi } from 'vitest';
import type { Game } from '../../core/game';
import { getStat } from '../../sim/stats/stats';
import { B } from '../../content/blocks';
import { decodeSave, deriveMeta, encodeSaveSync, parseEnvelope } from './envelope';
import { EVENT_SAVE_DELAY } from './index';
import { EMERGENCY_PREFIX, MAX_SLOTS } from './store';
import { FakeBackend, type TestClient, createTestClient, tinySave } from './test-kit';

/** Run the frame-loop side of storage for a number of seconds. */
function frames(t: TestClient, seconds: number): void {
  for (let s = 0; s < seconds; s += 0.1) t.storage.update(0.1);
}

async function begin(opts: Parameters<typeof createTestClient>[0] = {}, character = { name: 'Maren', classKey: 'vanguard', hardcore: false }): Promise<TestClient & { game: Game }> {
  const t = createTestClient(opts);
  await t.storage.init();
  const game = t.host.startGame({ seed: 2024, character });
  return { ...t, game };
}

const savedLevel = async (backend: FakeBackend, slot: string): Promise<number> =>
  (await decodeSave(backend.stores.saves.get(slot))).entities.find((e) => e.player)!.player!.level;

const levelUp = (game: Game): void => game.progression.addXp(game.player!, game.progression.xpToNext(game.player!.player!.level), 'test');

describe('a real game through storage', () => {
  it('is saved, loaded into a fresh game through the title screen source, and is the same', async () => {
    const t = await begin();
    const { game } = t;
    const p = game.player!;
    const slot = t.host.slot!;
    expect(slot).toBeTruthy();

    game.world.ensureArea(p.pos.x, p.pos.z, 20);
    game.run(120);
    game.physics.teleport(p, { x: p.pos.x + 6, y: p.pos.y + 3, z: p.pos.z - 4 });
    game.run(30);
    const bx = Math.floor(p.pos.x) + 2;
    const by = Math.floor(p.pos.y) + 6;
    const bz = Math.floor(p.pos.z) + 1;
    const stone = B.STONE;
    expect(game.world.setBlock(bx, by, bz, stone)).toBe(true);
    expect(game.world.setBlock(bx, by + 1, bz, stone)).toBe(true);
    game.items.giveKey(p, 'minor_health_potion', 7);
    p.inventory!.gold += 321;
    levelUp(game);
    levelUp(game);
    game.flags.testFlag = 5;
    game.run(45);
    const before = {
      pos: { ...p.pos }, yaw: p.yaw, level: p.player!.level, xp: p.player!.xp, skillPoints: p.player!.skillPoints,
      inventory: structuredClone(p.inventory), stats: structuredClone(p.stats), vitals: structuredClone(p.vitals),
      maxHp: getStat(p, 'maxHp'), time: { ...game.time }, flags: { ...game.flags }, rng: game.rng.state,
      playtime: p.player!.counters.playtime,
    };
    expect(before.level).toBe(3);
    expect(game.items.count(p, 'minor_health_potion')).toBeGreaterThanOrEqual(7);

    const saved: string[] = [];
    game.events.on('game:saved', (e) => saved.push(e.slot));
    expect(await t.storage.saveNow()).toBe(true);
    expect(saved).toEqual([slot]);
    expect(t.toasts).toEqual([{ text: 'Journey saved', kind: 'good' }]);
    expect(t.storage.info()).toMatchObject({ backend: 'indexeddb', persistent: true, slots: 1, maxSlots: MAX_SLOTS });
    expect(t.storage.info().lastSnapshotMs).toBeGreaterThan(0);

    // Back to the title screen, then Continue.
    t.host.stopGame();
    await t.storage.flush();
    const listed = t.source().list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ slot, name: 'Maren', classKey: 'vanguard', level: 3, hardcore: false });
    expect(listed[0]!.zone!.length).toBeGreaterThan(0);

    const loadedEvents: string[] = [];
    const startGame = t.host.startGame.bind(t.host);
    t.host.startGame = (o) => {
      const g = startGame(o);
      g.events.on('game:loaded', (e) => loadedEvents.push(e.slot));
      return g;
    };
    t.source().load(slot);
    await vi.waitFor(() => expect(t.host.game).not.toBeNull());
    const next = t.host.game!;
    expect(next).not.toBe(game);
    expect(t.host.slot).toBe(slot);
    expect(loadedEvents).toEqual([slot]);

    const q = next.player!;
    expect(q.pos).toEqual(before.pos);
    expect(q.yaw).toBe(before.yaw);
    expect(q.player).toMatchObject({ name: 'Maren', level: before.level, xp: before.xp, skillPoints: before.skillPoints });
    expect(q.player!.counters.playtime).toBe(before.playtime);
    expect(q.inventory).toEqual(before.inventory);
    expect(q.stats).toEqual(before.stats);
    expect(q.vitals).toEqual(before.vitals);
    expect(getStat(q, 'maxHp')).toBe(before.maxHp);
    expect(next.time).toEqual(before.time);
    expect(next.flags).toEqual(before.flags);
    expect(next.rng.state).toBe(before.rng);
    next.world.ensureArea(q.pos.x, q.pos.z, 20);
    expect(next.world.getBlock(bx, by, bz)).toBe(stone);
    expect(next.world.getBlock(bx, by + 1, bz)).toBe(stone);
    expect(next.world.getBlock(bx, by + 2, bz)).not.toBe(stone);
  });

  it('gives every new character its own slot, and deleting one leaves the other', async () => {
    const t = await begin();
    const first = t.host.slot!;
    await t.storage.saveNow('test');
    t.host.startGame({ seed: 99, character: { name: 'Second', classKey: 'shade' } });
    const second = t.host.slot!;
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    t.host.stopGame();
    await t.storage.flush();
    expect((await t.storage.list()).map((m) => m.name)).toEqual(['Second', 'Maren']);

    t.source().remove!(second);
    expect(t.source().list().map((m) => m.name)).toEqual(['Maren']);
    await t.storage.flush();
    expect([...t.backend.stores.meta.keys()]).toEqual([first]);
    expect(await t.storage.load(second)).toBeNull();
    expect(t.toasts.at(-1)).toEqual({ text: 'This journey no longer exists.', kind: 'bad' });
    expect((await t.storage.load(first))!.seed).toBe(2024);
  });

  it('tells a new character when all slots are taken and does not save it', async () => {
    const t = createTestClient();
    await t.storage.init();
    for (let i = 0; i < MAX_SLOTS; i++) {
      const data = tinySave({ name: `Hero ${i}` });
      expect(await t.storage.importData(JSON.stringify(encodeSaveSync(data, deriveMeta(data, 'elsewhere', 1, 'Mossfen'))))).not.toBeNull();
    }
    t.toasts.length = 0;
    t.host.startGame({ seed: 5, character: { name: 'Latecomer', classKey: 'vanguard' } });
    expect(t.host.slot).toBeNull();
    expect(t.toasts).toHaveLength(1);
    expect(t.toasts[0]!.text).toMatch(/All 20 journey slots are in use.*not saved/);
    frames(t, 400);
    expect(await t.storage.saveNow('auto')).toBe(false);
    expect(t.toasts).toHaveLength(1);
    expect(await t.storage.saveNow()).toBe(false);
    expect(t.toasts).toHaveLength(2);
    t.host.stopGame();
    await t.storage.flush();
    expect(t.source().list()).toHaveLength(MAX_SLOTS);
  });
});

describe('when the game is saved', () => {
  it('autosaves on the interval from the settings, read live, without a toast', async () => {
    const t = await begin({ autosaveMinutes: 1 });
    const slot = t.host.slot!;
    frames(t, 59);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(0);
    frames(t, 2);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(1);
    expect(t.source().list()[0]!.slot).toBe(slot);

    (t.host.settings as { autosaveMinutes: number }).autosaveMinutes = 0.5;
    frames(t, 31);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(2);

    (t.host.settings as { autosaveMinutes: number }).autosaveMinutes = 0;
    frames(t, 600);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(2);
    expect(t.toasts).toEqual([]);
  });

  it('saves shortly after important events, once for a burst of them', async () => {
    const t = await begin({ autosaveMinutes: 0 });
    const { game } = t;
    const slot = t.host.slot!;
    levelUp(game);
    frames(t, EVENT_SAVE_DELAY - 0.5);
    levelUp(game);
    game.events.emit('player:boon', { player: game.player!, boon: 'test' });
    frames(t, EVENT_SAVE_DELAY - 0.5);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(0);
    frames(t, 1);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(1);
    expect(await savedLevel(t.backend, slot)).toBe(3);

    for (const emit of [
      () => game.events.emit('player:unlock', { player: game.player!, key: 'glider', tier: 1 }),
      () => game.events.emit('item:crafted', { entity: game.player!, recipe: 'r', stack: { key: 'plank', count: 1 } }),
    ]) {
      const count = t.backend.writes.length;
      emit();
      frames(t, EVENT_SAVE_DELAY + 0.5);
      await t.storage.flush();
      expect(t.backend.writes).toHaveLength(count + 1);
    }
    expect(t.toasts).toEqual([]);
  });

  it('saves when a land is entered for the first time, not when returning to it', async () => {
    const t = await begin({ autosaveMinutes: 0 });
    const { game } = t;
    const gen = game.world.generator;
    const home = gen.zoneAt(game.player!.pos.x, game.player!.pos.z);
    const other = gen.zoneAt(home.center.x + 900, home.center.z);
    expect(other.id).not.toBe(home.id);
    const enter = async (zone: typeof home, previous: typeof home | null): Promise<number> => {
      const count = t.backend.writes.length;
      game.events.emit('player:zoneEntered', { player: game.player!, zone, previous });
      frames(t, EVENT_SAVE_DELAY + 0.5);
      await t.storage.flush();
      return t.backend.writes.length - count;
    };
    expect(await enter(home, null)).toBe(1);
    expect(await enter(other, home)).toBe(1);
    expect(await enter(home, other)).toBe(0);
    expect(await enter(other, home)).toBe(0);

    // After loading, lands the character already knows do not trigger a save either.
    game.player!.player!.discovered[other.id] = 1;
    const slot = t.host.slot!;
    await t.storage.saveNow('test');
    t.host.stopGame();
    expect(await t.storage.resume(slot)).toBe(true);
    const count = t.backend.writes.length;
    t.host.game!.events.emit('player:zoneEntered', { player: t.host.game!.player!, zone: other, previous: null });
    frames(t, EVENT_SAVE_DELAY + 0.5);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(count);
  });

  it('answers a save request event like a manual save', async () => {
    const t = await begin();
    const saved: string[] = [];
    t.game.events.on('game:saved', (e) => saved.push(e.slot));
    t.game.events.emit('game:saveRequest', {});
    await t.storage.flush();
    await vi.waitFor(() => expect(saved).toEqual([t.host.slot]));
    expect(t.toasts).toEqual([{ text: 'Journey saved', kind: 'good' }]);
  });

  it('never stores a dead character: it waits for the respawn', async () => {
    const t = await begin({ autosaveMinutes: 1 });
    const { game } = t;
    const p = game.player!;
    const slot = t.host.slot!;
    await t.storage.saveNow('test');
    levelUp(game);
    game.combat.kill(p, null);
    expect(p.vitals!.hp).toBe(0);
    frames(t, 200);
    expect(await t.storage.saveNow('auto')).toBe(false);
    expect(await t.storage.saveNow()).toBe(false);
    expect(t.toasts.at(-1)!.text).toMatch(/cannot save while fallen/);
    t.hidePage(false);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(1);
    expect(t.emergency.items.size).toBe(0);

    game.combat.respawnPlayer(p);
    frames(t, EVENT_SAVE_DELAY + 0.5);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(2);
    const data = await decodeSave(t.backend.stores.saves.get(slot));
    expect(data.entities.find((e) => e.player)!.vitals!.hp).toBeGreaterThan(0);
    expect(await savedLevel(t.backend, slot)).toBe(2);
  });

  it('closing the page while dead stores the character as it wakes up', async () => {
    const t = await begin();
    const { game } = t;
    game.combat.kill(game.player!, null);
    t.hidePage(false);
    expect(t.emergency.items.size).toBe(0);
    t.hidePage(true);
    const copy = await decodeSave(parseEnvelope(t.emergency.getItem(EMERGENCY_PREFIX + t.host.slot!)!));
    expect(copy.entities.find((e) => e.player)!.vitals!.hp).toBeGreaterThan(0);
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(1);
  });

  it('leaving while dead stores the character as it wakes up', async () => {
    const t = await begin();
    const { game } = t;
    const slot = t.host.slot!;
    game.combat.kill(game.player!, null);
    t.host.stopGame();
    await t.storage.flush();
    const data = await decodeSave(t.backend.stores.saves.get(slot));
    const saved = data.entities.find((e) => e.player)!;
    expect(saved.vitals!.hp).toBeGreaterThan(0);
    expect(saved.visual!.locomotion).not.toBe('dead');
    expect(t.toasts).toEqual([{ text: 'Journey saved', kind: 'good' }]);
  });

  it('does not save while the world is still loading', async () => {
    const t = await begin({ autosaveMinutes: 1 });
    t.host.state = 'loading';
    levelUp(t.game);
    frames(t, 200);
    expect(await t.storage.saveNow()).toBe(false);
    t.hidePage(true);
    t.host.stopGame();
    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(0);
    expect(t.emergency.items.size).toBe(0);
  });

  it('takes the final snapshot synchronously when the game ends and shows one "saved" toast', async () => {
    const t = await begin();
    const { game } = t;
    const slot = t.host.slot!;
    levelUp(game);
    t.host.stopGame();
    // The game is disposed already; the write has not happened yet but the list shows the journey.
    expect(t.backend.writes).toHaveLength(0);
    expect(t.source().list()[0]).toMatchObject({ slot, level: 2 });
    await t.storage.flush();
    expect(await savedLevel(t.backend, slot)).toBe(2);
    expect(t.toasts).toEqual([{ text: 'Journey saved', kind: 'good' }]);
  });

  it('writes an emergency copy when the page is hidden, once per moment', async () => {
    const t = await begin();
    const { game } = t;
    const slot = t.host.slot!;
    levelUp(game);
    t.hidePage(false);
    // Synchronously, before any asynchronous write could finish.
    const copy = t.emergency.getItem(EMERGENCY_PREFIX + slot);
    expect(copy).not.toBeNull();
    expect((await decodeSave(parseEnvelope(copy!))).entities.find((e) => e.player)!.player!.level).toBe(2);
    const setItem = vi.spyOn(t.emergency, 'setItem');
    t.hidePage(true);
    expect(setItem).not.toHaveBeenCalled();

    await t.storage.flush();
    expect(t.backend.writes).toHaveLength(1);
    expect(t.emergency.items.size).toBe(0);
    expect(t.toasts).toEqual([]);

    game.run(1);
    t.hidePage(true);
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it('a tab that dies after the emergency copy loses nothing', async () => {
    const backend = new FakeBackend();
    const t = await begin({ backend });
    const slot = t.host.slot!;
    await t.storage.saveNow('test');
    levelUp(t.game);
    levelUp(t.game);
    backend.failure = new Error('the tab is gone');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    t.hidePage(true);
    await t.storage.flush();
    errors.mockRestore();
    backend.failure = null;
    expect(await savedLevel(backend, slot)).toBe(1);

    const reopened = createTestClient({ backend, emergency: t.emergency });
    reopened.clock.now = t.clock.now;
    await reopened.storage.init();
    expect(reopened.source().list()[0]).toMatchObject({ slot, level: 3 });
    expect(await reopened.storage.resume(slot)).toBe(true);
    expect(reopened.host.game!.player!.player!.level).toBe(3);
    expect(reopened.emergency.items.size).toBe(0);
  });
});

describe('hardcore', () => {
  it('a hardcore death deletes the slot, keeps a summary and cannot be loaded again', async () => {
    const t = await begin({}, { name: 'Ysolde', classKey: 'shade', hardcore: true });
    const { game } = t;
    const p = game.player!;
    const slot = t.host.slot!;
    levelUp(game);
    await t.storage.saveNow('test');
    expect(t.source().list()[0]).toMatchObject({ slot, hardcore: true });
    const exported = await t.storage.exportData(slot);

    game.world.ensureArea(p.pos.x, p.pos.z, 20);
    game.run(60);
    const killer = game.spawner.spawnCreature('hedgeprowler', { x: p.pos.x + 2, y: p.pos.y, z: p.pos.z }, { level: 1 })!;
    game.combat.kill(p, killer);
    expect(t.host.slot).toBeNull();
    expect(t.source().list()).toEqual([]);
    await t.storage.flush();
    expect(t.backend.stores.saves.size).toBe(0);
    expect(t.storage.fallen()).toEqual([{
      name: 'Ysolde', classKey: 'shade', level: 2, playtime: Math.floor(p.player!.counters.playtime ?? 0), cause: killer.name,
      zone: game.world.generator.zoneAt(p.pos.x, p.pos.z).name, diedAt: expect.any(Number), origin: slot,
    }]);
    expect(t.storage.fallen()[0]!.playtime).toBeGreaterThanOrEqual(1);

    // Nothing brings the journey back: not a save, not hiding the page, not leaving, not the exported file.
    frames(t, 400);
    expect(await t.storage.saveNow()).toBe(false);
    t.hidePage(true);
    t.host.stopGame();
    await t.storage.flush();
    expect(t.backend.stores.saves.size).toBe(0);
    expect(t.emergency.items.size).toBe(0);
    expect(await t.storage.load(slot)).toBeNull();
    expect(await t.storage.resume(slot)).toBe(false);
    expect(t.host.game).toBeNull();
    expect(await t.storage.importData(exported!)).toBeNull();
    expect(t.toasts.at(-1)).toEqual({ text: 'This hardcore journey has already ended and cannot be brought back.', kind: 'bad' });
    expect(t.source().list()).toEqual([]);
  });

  it('a normal character keeps its slot when it dies', async () => {
    const t = await begin();
    await t.storage.saveNow('test');
    t.game.combat.kill(t.game.player!, null);
    await t.storage.flush();
    expect(t.source().list()).toHaveLength(1);
    expect(t.storage.fallen()).toEqual([]);
  });
});

describe('export and import through the api', () => {
  it('offers the slot as a .rasave download and imports it as a new journey', async () => {
    const t = await begin({}, { name: 'Maren of the Vale', classKey: 'vanguard', hardcore: false });
    const slot = t.host.slot!;
    levelUp(t.game);
    await t.storage.saveNow('test');
    expect(await t.storage.exportSlot(slot)).toBe(true);
    expect(t.downloads).toHaveLength(1);
    expect(t.downloads[0]!.filename).toBe('Maren-of-the-Vale-level-2.rasave');
    expect(parseEnvelope(t.downloads[0]!.text).meta.slot).toBe(slot);
    expect(await t.storage.exportData(slot)).toBe(t.downloads[0]!.text);

    const imported = await t.storage.importFile(new Blob([t.downloads[0]!.text]));
    expect(imported).toMatchObject({ name: 'Maren of the Vale', level: 2 });
    expect(imported!.slot).not.toBe(slot);
    expect(t.source().list().map((m) => m.slot)).toEqual([imported!.slot, slot]);

    expect(await t.storage.importFile(new Blob(['garbage']))).toBeNull();
    expect(t.toasts.at(-1)).toEqual({ text: 'This is not a Rogue Aventures save.', kind: 'bad' });
    expect(await t.storage.exportSlot('nope')).toBe(false);
    expect(await t.storage.importFromPicker()).toBeNull();
  });
});

describe('snapshot cost', () => {
  it('snapshots a world with a hundred thousand edits quickly and compresses it off the frame', async () => {
    const t = await begin({ autosaveMinutes: 0 });
    const { game } = t;
    const p = game.player!;
    const x0 = Math.floor(p.pos.x) - 32;
    const z0 = Math.floor(p.pos.z) - 32;
    game.world.ensureArea(p.pos.x, p.pos.z, 48);
    let edits = 0;
    for (let y = 120; y < 145; y++) {
      for (let z = z0; z < z0 + 64; z++) for (let x = x0; x < x0 + 64; x++) if (game.world.setBlock(x, y, z, (x + y + z) % 3 === 0 ? B.STONE : B.DIRT)) edits++;
    }
    expect(edits).toBeGreaterThan(100_000);

    let best = Infinity;
    for (let i = 0; i < 5; i++) {
      await t.storage.saveNow('auto');
      best = Math.min(best, t.storage.info().lastSnapshotMs);
    }
    const env = t.backend.stores.saves.get(t.host.slot!) as { data: Uint8Array };
    const json = JSON.stringify(game.save()).length;
    console.info(`[storage] snapshot of ${edits} edits: ${best.toFixed(1)} ms on the main thread, ${(json / 1024).toFixed(0)} KiB of JSON, ${(env.data.length / 1024).toFixed(0)} KiB stored`);
    expect(best).toBeLessThan(250);
    expect(env.data.length).toBeLessThan(json / 3);
  });
});
