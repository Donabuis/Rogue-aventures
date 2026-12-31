import { beforeEach, describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import type { GameEvents } from '../../core/events';
import { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import { B, blockDef } from '../../content/blocks';
import { creatures } from '../../content';
import { DAY_LENGTH_SECONDS } from '../../core/constants';
import { landPlaces } from '../world/structures';
import type { Poi, PoiMarker } from '../world/types';
import { inscribe } from './lore';
import { championOf, nativeCreature } from './natives';
import { PLACE_TUNING, placeSpawnId } from './populations';

const SEED = 1337;

interface World {
  game: Game;
  player: Entity;
  places: ReturnType<typeof landPlaces>;
}

function setup(seed = SEED): World {
  const game = new Game({ seed });
  game.world.ensureArea(0, 0, 8);
  const player = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' });
  game.flags.ambientSpawnsOff = 1;
  return { game, player, places: landPlaces(game.world.generator, game.world.generator.zoneAt(0, 0)) };
}

/** Run only the places module, so nothing fights or wanders while counting. */
function settle(game: Game, seconds = 1): void {
  const system = game.getSystem('places');
  for (let t = 0; t < seconds; t += 0.5) {
    system?.update(0.5);
    game.entities.endTick();
    game.time.elapsed += 0.5;
  }
}

function goTo(game: Game, player: Entity, x: number, y: number, z: number, load = 48): void {
  game.world.ensureArea(x, z, load);
  game.physics.teleport(player, { x, y, z });
}

const markersOf = (game: Game, poi: Poi, type: string, key?: string): PoiMarker[] =>
  (game.world.generator.poiDetail(poi.id)?.markers ?? []).filter((m) => m.type === type && (key === undefined || m.key === key));
const tenants = (game: Game, poi: Poi): Entity[] =>
  game.entities.ofKind('creature').filter((e) => !e.removed && (e.vitals?.hp ?? 0) > 0 && e.creature?.spawnId?.startsWith(`place:${poi.id}#`));
const headcount = (game: Game, poi: Poi): number => markersOf(game, poi, 'spawner').reduce((n, m) => n + (m.n ?? 1), 0);

function listen<K extends keyof GameEvents>(game: Game, name: K): Array<GameEvents[K]> {
  const seen: Array<GameEvents[K]> = [];
  game.events.on(name, (e) => seen.push(e));
  return seen;
}

function slay(game: Game, list: Entity[], killer: Entity | null): void {
  for (const e of list) game.combat.kill(e, killer);
  game.entities.endTick();
}

function interact(game: Game, player: Entity, x: number, y: number, z: number): void {
  const id = game.world.getBlock(x, y, z);
  const kind = blockDef(id).interact;
  if (!kind) throw new Error(`block at ${x},${y},${z} has no interaction`);
  game.events.emit('interact', { player, focus: { type: 'block', kind, prompt: '', block: { x, y, z, id } } });
}
/** The functional block under a marker. */
const under = (m: PoiMarker): [number, number, number] => [Math.floor(m.x), m.y - 1, Math.floor(m.z)];

let w: World;
let camp: Poi;
beforeEach(() => {
  w = setup();
  camp = w.places.minor.find((p) => p.type === 'camp') as Poi;
});

describe('camp population', () => {
  it('spawns exactly the marked creatures at the marked spots and level', () => {
    const { game, player } = w;
    settle(game);
    expect(tenants(game, camp)).toHaveLength(0);
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game);
    const list = tenants(game, camp);
    expect(list).toHaveLength(headcount(game, camp));
    const all = game.world.generator.poiDetail(camp.id)?.markers ?? [];
    all.forEach((m, index) => {
      if (m.type !== 'spawner') return;
      for (let n = 0; n < (m.n ?? 1); n++) {
        const e = list.find((c) => c.creature?.spawnId === placeSpawnId(camp.id, index, n));
        expect(e?.def).toBe(m.key);
        expect(e?.creature?.level).toBe(game.progression.effectiveZoneLevel(camp.level, player));
        const at = e?.pos as Vec3;
        expect(Math.hypot(at.x - m.x, at.z - m.z)).toBeLessThanOrEqual(n === 0 ? 0.01 : 2.5);
        expect(at.y).toBe(m.y);
        expect(game.physics.isBoxFree(at, e?.body?.radius ?? 1, e?.body?.height ?? 1)).toBe(true);
        expect(e?.ai?.home).toEqual(at);
      }
    });
  });

  it('clears once, sets the permanent flag and pays once', () => {
    const { game, player } = w;
    const cleared = listen(game, 'place:cleared');
    const xp = listen(game, 'player:xp');
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game);
    const list = tenants(game, camp);
    slay(game, list.slice(1), player);
    expect(cleared).toHaveLength(0);
    expect(game.places.status(camp.id)).toMatchObject({ defeated: list.length - 1, total: list.length });
    // The last one was lured far away and dies there of something else.
    (list[0] as Entity).pos.x += 60;
    slay(game, list.slice(0, 1), null);
    expect(cleared).toEqual([{ poiId: camp.id, player }]);
    expect(game.flags[`cleared:${camp.id}`]).toBe(1);
    expect(game.places.isCleared(camp.id)).toBe(true);
    expect(xp.filter((e) => e.source === 'place')).toHaveLength(2);
    settle(game, 5);
    expect(tenants(game, camp)).toHaveLength(0);
    expect(cleared).toHaveLength(1);
  });

  it('stays empty while cleared, then fills again and pays no first-time bonus', () => {
    const { game, player } = w;
    const xp = listen(game, 'player:xp');
    const near = (): void => goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    near();
    settle(game);
    slay(game, tenants(game, camp), player);
    goTo(game, player, 300, 100, 300, 8);
    settle(game);
    near();
    settle(game);
    expect(tenants(game, camp)).toHaveLength(0);
    goTo(game, player, 300, 100, 300, 8);
    settle(game);
    game.time.elapsed += PLACE_TUNING.clearedFor;
    expect(game.places.isCleared(camp.id)).toBe(false);
    expect(game.flags[`cleared:${camp.id}`]).toBe(1);
    near();
    settle(game);
    expect(tenants(game, camp)).toHaveLength(headcount(game, camp));
    const before = xp.filter((e) => e.source === 'place').length;
    slay(game, tenants(game, camp), player);
    expect(xp.filter((e) => e.source === 'place').length - before).toBe(1);
  });

  it('does not duplicate creatures, and remembers the fallen for a while', () => {
    const { game, player } = w;
    const total = headcount(game, camp);
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game, 3);
    slay(game, tenants(game, camp).slice(0, 2), player);
    goTo(game, player, 300, 100, 300, 8);
    settle(game);
    expect(tenants(game, camp)).toHaveLength(0);
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game, 3);
    expect(tenants(game, camp)).toHaveLength(total - 2);
    expect(game.places.status(camp.id)?.defeated).toBe(2);
  });

  it('keeps its creatures through the ambient sweep, replaces lost ones and counts tamed ones', () => {
    const { game, player } = w;
    goTo(game, player, camp.x + 62, camp.y + 1, camp.z);
    const systems = ['spawner', 'places'].map((n) => game.getSystem(n));
    for (let i = 0; i < 60 * 100; i++) for (const s of systems) s?.update(1 / 60);
    game.entities.endTick();
    const total = headcount(game, camp);
    expect(tenants(game, camp)).toHaveLength(total);
    game.entities.remove(tenants(game, camp)[0] as Entity);
    game.entities.endTick();
    settle(game);
    expect(tenants(game, camp)).toHaveLength(total);
    expect(game.places.status(camp.id)?.defeated).toBe(0);
    const tamed = tenants(game, camp)[0] as Entity;
    if (tamed.creature) tamed.creature.ownerId = player.id;
    settle(game);
    expect(game.places.status(camp.id)?.defeated).toBe(1);
  });

  it('brings back a creature that ended up far from its spot', () => {
    const { game, player } = w;
    goTo(game, player, camp.x + 60, camp.y + 1, camp.z);
    settle(game);
    const e = tenants(game, camp)[0] as Entity;
    const spot = { ...e.pos };
    game.physics.teleport(e, { x: e.pos.x - 30, y: e.pos.y + 5, z: e.pos.z });
    settle(game, PLACE_TUNING.strayTime + 1);
    expect(e.pos).toEqual(spot);
  });

  it('reports the place the player is in', () => {
    const { game, player } = w;
    const seen = listen(game, 'place:tracked');
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game);
    expect(game.places.tracked()).toBeNull();
    goTo(game, player, camp.x, camp.y + 1, camp.z + 5);
    settle(game);
    expect(game.places.tracked()).toMatchObject({ poiId: camp.id, name: camp.name, defeated: 0 });
    slay(game, tenants(game, camp), player);
    settle(game);
    expect(game.places.tracked()).toBeNull();
    const total = headcount(game, camp);
    expect(seen.map((s) => s.status?.defeated ?? null)).toEqual([...Array.from({ length: total + 1 }, (_, i) => i), null]);
  });

  it('survives save and load', () => {
    const { game, player } = w;
    goTo(game, player, camp.x + 40, camp.y + 1, camp.z);
    settle(game);
    const total = headcount(game, camp);
    slay(game, tenants(game, camp).slice(0, 1), player);
    const reload = (from: Game): Game => {
      const next = new Game({ seed: SEED });
      next.load(from.save());
      next.world.ensureArea(camp.x, camp.z, 48);
      settle(next);
      return next;
    };
    const second = reload(game);
    expect(tenants(second, camp)).toHaveLength(total - 1);
    slay(second, tenants(second, camp), second.player);
    expect(second.places.isCleared(camp.id)).toBe(true);
    const third = reload(second);
    expect(third.places.isCleared(camp.id)).toBe(true);
    expect(third.flags[`cleared:${camp.id}`]).toBe(1);
    expect(tenants(third, camp)).toHaveLength(0);
  });
});

describe('dungeon', () => {
  it('fills its rooms and holds a champion, and rests until the next day once cleared', () => {
    const { game, player, places } = w;
    for (const dungeon of places.dungeons) {
      const boss = markersOf(game, dungeon, 'boss')[0] as PoiMarker;
      goTo(game, player, dungeon.x, dungeon.y + 30, dungeon.z);
      settle(game);
      const list = tenants(game, dungeon);
      expect(list).toHaveLength(headcount(game, dungeon) + 1);
      for (const e of list) {
        expect(game.physics.isBoxFree(e.pos, e.body?.radius ?? 1, e.body?.height ?? 1), `${e.def} at ${JSON.stringify(e.pos)}`).toBe(true);
        expect(e.pos.y).toBeLessThan(dungeon.y - 5);
      }
      const champions = list.filter((e) => e.creature?.rank === 'champion');
      expect(champions).toHaveLength(1);
      const champion = champions[0] as Entity;
      expect(champion.pos).toEqual({ x: boss.x, y: boss.y, z: boss.z });
      expect(champion.name).not.toBe(creatures.get(champion.def).name);
      expect(creatures.get(champion.def).biomes.meadow).toBeGreaterThan(0);
      slay(game, list, player);
      expect(game.places.isCleared(dungeon.id)).toBe(true);
      expect(game.flags[`cleared:${dungeon.id}`]).toBe(1);
      game.time.elapsed += DAY_LENGTH_SECONDS;
      expect(game.places.isCleared(dungeon.id)).toBe(true);
      game.time.day++;
      expect(game.places.isCleared(dungeon.id)).toBe(false);
    }
  });

  it('opens its sealed door only with the key from its key chest, for good', () => {
    const { game, player, places } = w;
    const toasts = listen(game, 'ui:toast');
    const dungeon = places.dungeons[0] as Poi;
    goTo(game, player, dungeon.x, dungeon.y + 30, dungeon.z);
    const door = findBlock(game, dungeon, B.SEALED_DOOR);
    interact(game, player, ...door);
    expect(game.world.getBlock(...door)).toBe(B.SEALED_DOOR);
    expect(toasts.at(-1)?.text).toMatch(/key/i);

    const other = markersOf(game, dungeon, 'chest').find((m) => m.key !== 'key') as PoiMarker;
    interact(game, player, ...under(other));
    expect(game.places.hasKey(player, dungeon.id)).toBe(false);
    interact(game, player, ...under(markersOf(game, dungeon, 'chest', 'key')[0] as PoiMarker));
    expect(game.places.hasKey(player, dungeon.id)).toBe(true);
    expect(player.player?.flags[`key:${dungeon.id}`]).toBe(1);

    interact(game, player, ...door);
    expect(() => findBlock(game, dungeon, B.SEALED_DOOR)).toThrow();

    const next = new Game({ seed: SEED });
    next.load(game.save());
    next.world.ensureArea(dungeon.x, dungeon.z, 48);
    expect(next.world.getBlock(...door)).toBe(B.AIR);
    expect(next.places.hasKey(next.player as Entity, dungeon.id)).toBe(true);
  });

  it('leaves a sealed door outside any dungeon shut', () => {
    const { game, player } = w;
    game.world.setBlock(5, 100, 5, B.SEALED_DOOR);
    interact(game, player, 5, 100, 5);
    expect(game.world.getBlock(5, 100, 5)).toBe(B.SEALED_DOOR);
  });
});

function findBlock(game: Game, poi: Poi, id: number): [number, number, number] {
  for (let y = 20; y < poi.y; y++) {
    for (let z = poi.z - 45; z <= poi.z + 45; z++) for (let x = poi.x - 45; x <= poi.x + 45; x++) if (game.world.getBlock(x, y, z) === id) return [x, y, z];
  }
  throw new Error('no such block');
}

describe('waystones', () => {
  let town: Poi;
  let far: Poi;
  const stand = (player: Entity, poi: Poi): void => {
    const [x, y, z] = under(markersOf(w.game, poi, 'waystone')[0] as PoiMarker);
    w.game.world.ensureArea(x, z, 8);
    const at = w.game.physics.findStandable(x + 2, z + 2, y + 2) as Vec3;
    w.game.physics.teleport(player, at);
    if (player.body) player.body.onGround = true;
  };
  const touch = (player: Entity, poi: Poi): void => {
    stand(player, poi);
    interact(w.game, player, ...under(markersOf(w.game, poi, 'waystone')[0] as PoiMarker));
  };
  beforeEach(() => {
    town = w.places.settlement as Poi;
    far = w.places.waystones[0] as Poi;
  });

  it('attunes once, and a settlement becomes the respawn point', () => {
    const { game, player } = w;
    const attuned = listen(game, 'place:attuned');
    const opened = listen(game, 'ui:open');
    const pc = player.player;
    if (pc) pc.respawn = null;
    touch(player, far);
    expect(pc?.respawn).toBeNull();
    touch(player, town);
    touch(player, town);
    expect(attuned.map((a) => a.poiId)).toEqual([far.id, town.id]);
    expect(pc?.flags[`way:${town.id}`]).toBe(1);
    expect(pc?.respawn).not.toBeNull();
    expect(opened).toHaveLength(3);
    expect(game.places.travelTargets(player).map((p) => p.id)).toEqual([far.id]);
  });

  it('explains why travel is refused', () => {
    const { game, player } = w;
    stand(player, town);
    expect(game.places.travelBlocker(player, far.id)).toMatch(/not touched/);
    touch(player, far);
    touch(player, town);
    expect(game.places.travelBlocker(player, far.id)).toBeNull();
    expect(game.places.travelBlocker(player, town.id)).toMatch(/already/);
    if (player.body) player.body.onGround = false;
    expect(game.places.travelBlocker(player, far.id)).toMatch(/ground/);
    if (player.body) player.body.onGround = true;
    if (player.combat) player.combat.combatTimer = 0;
    expect(game.places.travelBlocker(player, far.id)).toMatch(/fighting/);
    expect(game.places.travel(player, far.id)).toBe(false);
    if (player.combat) player.combat.combatTimer = 999;
    player.pos.x += 20;
    expect(game.places.travelBlocker(player, far.id)).toMatch(/Stand at/);
  });

  it('channels, then arrives on a standable spot beside the stone', () => {
    const { game, player } = w;
    touch(player, far);
    touch(player, town);
    const travelled = listen(game, 'place:travelled');
    expect(game.places.beginTravel(player, far.id)).toBe(true);
    game.run(60);
    expect(game.places.channel()?.to).toBe(far.id);
    expect(travelled).toHaveLength(0);
    game.run(75);
    expect(travelled).toEqual([{ from: town.id, to: far.id, player }]);
    expect(game.places.channel()).toBeNull();
    const m = markersOf(game, far, 'waystone')[0] as PoiMarker;
    expect(Math.hypot(player.pos.x - m.x, player.pos.z - m.z)).toBeLessThan(4.5);
    expect(game.physics.isBoxFree(player.pos, 0.35, 1.8)).toBe(true);
    game.run(20);
    expect(player.body?.onGround).toBe(true);
    expect(game.places.waystoneAt(player)?.id).toBe(far.id);
  });

  it('is interrupted by damage and by movement', () => {
    const { game, player } = w;
    touch(player, far);
    touch(player, town);
    const channel = listen(game, 'place:channel');
    const at = { ...player.pos };
    game.places.beginTravel(player, far.id);
    game.run(30);
    game.combat.dealDamage(null, player, { amount: 3, type: 'true' });
    expect(game.places.channel()).toBeNull();
    game.run(150);
    expect(Math.hypot(player.pos.x - at.x, player.pos.z - at.z)).toBeLessThan(1);
    if (player.combat) player.combat.combatTimer = 999;
    expect(game.places.beginTravel(player, far.id)).toBe(true);
    player.pos.x += 1;
    game.run(2);
    expect(channel.map((c) => c.state)).toEqual(['started', 'interrupted', 'started', 'interrupted']);
  });
});

describe('shrines', () => {
  it('blesses once per day and pays for the discovery once', () => {
    const { game, player, places } = w;
    const shrine = places.minor.find((p) => p.type === 'shrine') as Poi;
    goTo(game, player, shrine.x, shrine.y + 1, shrine.z + 3, 16);
    const block = structureBlock(game, shrine, B.SHRINE);
    const prayers = listen(game, 'place:shrine');
    const xp = listen(game, 'player:xp');
    interact(game, player, ...block);
    const { status } = game.places.blessingAt(...block);
    expect(game.combat.hasStatus(player, status)).toBe(true);
    expect(player.combat?.statuses.find((s) => s.key === status)?.t).toBeGreaterThan(500);
    interact(game, player, ...block);
    expect(prayers).toEqual([{ poiId: shrine.id, player }]);
    game.time.day++;
    interact(game, player, ...block);
    expect(prayers).toHaveLength(2);
    expect(xp).toHaveLength(1);
  });

  it('offers every blessing somewhere', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) seen.add(w.game.places.blessingAt(i * 37, 70, i * 11).status);
    expect(seen.size).toBe(5);
  });
});

function structureBlock(game: Game, poi: Poi, id: number): [number, number, number] {
  for (let y = poi.y - 2; y <= poi.y + 4; y++) {
    for (let z = poi.z - 5; z <= poi.z + 5; z++) for (let x = poi.x - 5; x <= poi.x + 5; x++) if (game.world.getBlock(x, y, z) === id) return [x, y, z];
  }
  throw new Error('no such block');
}

describe('rune stones', () => {
  it('are deterministic, varied and fully filled in', () => {
    const { game } = w;
    const other = new Game({ seed: SEED });
    const texts = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const at = [((i * 97) % 900) - 450, 70 + (i % 5), ((i * 61) % 900) - 450] as const;
      const text = inscribe(game, ...at);
      expect(inscribe(other, ...at)).toEqual(text);
      expect(text.lines.length).toBeGreaterThanOrEqual(2);
      const joined = [text.title, ...text.lines].join(' ');
      expect(joined).not.toMatch(/[{}]|undefined/);
      texts.add(joined);
    }
    expect(texts.size).toBeGreaterThan(150);
  });

  it('are recorded once, reward a complete land and survive a save', () => {
    const { game, player, places } = w;
    const complete = listen(game, 'place:loreComplete');
    const reads = listen(game, 'place:lore');
    const stones = places.all.flatMap((p) => markersOf(game, p, 'lore'));
    const zoneId = game.world.generator.zoneAt(0, 0).id;
    expect(stones.length).toBeGreaterThan(1);
    expect(game.places.loreTotal(zoneId)).toBe(stones.length);
    for (const m of [...stones, stones[0] as PoiMarker]) {
      goTo(game, player, m.x + 1, m.y, m.z, 8);
      interact(game, player, ...under(m));
    }
    expect(reads.map((r) => r.first)).toEqual([...stones.map(() => true), false]);
    expect(game.places.lore()).toHaveLength(stones.length);
    expect(complete).toEqual([{ player, zoneId }]);
    const next = new Game({ seed: SEED });
    next.load(game.save());
    expect(next.places.lore()).toEqual(game.places.lore());
  });
});

describe('natives', () => {
  it('finds a hostile creature and a champion for every biome that has land', () => {
    const biomes = new Set(creatures.all().flatMap((d) => Object.keys(d.biomes)));
    for (const biome of biomes) {
      for (let roll = 0; roll < 40; roll++) {
        const r = (roll * 2654435761) >>> 0;
        for (const underground of [true, false]) {
          const def = creatures.get(nativeCreature(biome, underground, 5, r));
          expect(def.locomotion).not.toBe('swimming');
          expect(def.rank).toBeUndefined();
        }
        const champion = championOf(biome, 5, r);
        expect(creatures.get(champion.key).locomotion).not.toMatch(/swimming|flying/);
        expect(champion.name).toMatch(/^\S+ \S/);
      }
    }
  });
});
