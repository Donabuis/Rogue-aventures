import type { Entity } from '../../core/entity';
import { type Vec3, v3assign } from '../../core/math';
import { hash2, hash32, hashString } from '../../core/rng';
import { creatures } from '../../content';
import type { Poi, PoiMarker, PoiType } from '../world/types';
import { championOf, nativeCreature } from './natives';
import type { PlacesContext, Reward } from './shared';
import type { PlaceStatus } from './types';

/**
 * POPULATIONS. Camps, ruins, mines and dungeons are empty until the player comes near. Their
 * creatures then appear on the 'spawner' and 'boss' markers and stay until they are defeated or the
 * player has gone.
 *
 * Every creature belongs to a slot with a stable spawn id, `place:<poiId>#<marker>.<n>`. A slot is
 * emptied for good by a death, wherever it happens, or by taming. A creature that vanishes in any
 * other way leaves its slot open, and is replaced once the player is not standing next to it.
 */
export const PLACE_TUNING = {
  /** Horizontal distance from the player to the centre of a place at which it wakes, and at which it goes back to sleep. */
  wake: 70,
  sleep: 96,
  /** Seconds between checks. */
  interval: 0.5,
  /** Seconds for which a cleared place other than a dungeon stays empty. Dungeons stay empty until the next day. */
  clearedFor: 20 * 60,
  /** Seconds for which a place remembers who was already defeated after the player leaves it half done. */
  rememberFor: 10 * 60,
  /** A vanished creature is not replaced while the player is closer to its spot than this. */
  refillDistance: 40,
  /** Out of a fight and farther than this from its spot for `strayTime` seconds, a creature is taken back there, unless the player is near. */
  strayDistance: 22,
  strayDrop: 6,
  strayTime: 10,
  straySeen: 18,
  /** The place counts as entered this far outside its footprint. */
  enterMargin: 8,
} as const;

/** Spawn id prefix of every creature that belongs to a place. */
export const PLACE_SPAWN_PREFIX = 'place:';
export const placeSpawnId = (poiId: string, marker: number, n: number): string => `${PLACE_SPAWN_PREFIX}${poiId}#${marker}.${n}`;

const CLEAR_REWARD: Reward = { discoveries: 1.5, gold: 4 };
const CLEAR_REWARD_DUNGEON: Reward = { discoveries: 4, gold: 12 };
/** Paid on top the first time a place is cleared. */
const FIRST_BONUS: Reward = { discoveries: 1.5, gold: 8 };
const FIRST_BONUS_DUNGEON: Reward = { discoveries: 5, gold: 30 };

interface Slot {
  spawnId: string;
  marker: PoiMarker;
  /** Position among the creatures of its marker. */
  n: number;
  champion: boolean;
  entityId: number | null;
  defeated: boolean;
  /** It was on its feet earlier during this visit, so it may only come back out of the player's sight. */
  seen: boolean;
  spot: Vec3 | null;
  stray: number;
}

/** A place that the player is near. `slots` is empty for one that is resting after having been cleared. */
interface Visit {
  poi: Poi;
  underground: boolean;
  slots: Slot[];
  defeated: number;
}

export interface PopulationsSave {
  /** Place id -> simulated time (dungeons: the day) until which it stays empty. */
  cleared: Array<[string, number]>;
  /** Places left or saved half done: id, time until which that is remembered, spawn slots already defeated. */
  partial: Array<[string, number, string[]]>;
}

export interface Populations {
  update(dt: number): void;
  isCleared(poiId: string): boolean;
  tracked(): PlaceStatus | null;
  status(poiId: string): PlaceStatus | null;
  save(): PopulationsSave;
  load(data: Partial<PopulationsSave> | undefined): void;
  dispose(): void;
}

const isDungeonId = (poiId: string): boolean => poiId.startsWith('poi:dungeon:');
/** Settlements belong to the townsfolk and lairs to their Wardens. */
const UNPOPULATED: ReadonlySet<PoiType> = new Set<PoiType>(['town', 'village', 'outpost', 'boss_lair']);

/** Offsets tried around a marker, nearest first. The half steps are for wide bodies on a spot hemmed in by walls or tents. */
const AROUND: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5], [0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5],
  [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5], [2, 2], [-2, 2], [2, -2], [-2, -2],
];

export function createPopulations(ctx: PlacesContext): Populations {
  const { game } = ctx;
  const { world, events } = game;
  const gen = world.generator;
  const T = PLACE_TUNING;

  const visits = new Map<string, Visit>();
  /** Living creature id -> its slot. */
  const bySlot = new Map<number, { visit: Visit; slot: Slot }>();
  const cleared = new Map<string, number>();
  const partial = new Map<string, { until: number; defeated: string[] }>();
  let timer = 0;
  let inside: Visit | null = null;
  const from: Vec3 = { x: 0, y: 0, z: 0 };
  const to: Vec3 = { x: 0, y: 0, z: 0 };

  // ---------------------------------------------------------------- cleared places

  function isCleared(poiId: string): boolean {
    const until = cleared.get(poiId);
    if (until === undefined) return false;
    if (isDungeonId(poiId) ? game.time.day <= until : game.time.elapsed < until) return true;
    cleared.delete(poiId);
    return false;
  }

  const statusOf = (v: Visit): PlaceStatus => ({
    poiId: v.poi.id, name: v.poi.name, type: v.poi.type, defeated: v.defeated, total: v.slots.length, cleared: v.defeated >= v.slots.length,
  });

  function progress(v: Visit): void {
    if (v === inside) events.emit('place:tracked', { status: statusOf(v) });
  }

  function finish(v: Visit): void {
    const { poi } = v;
    const dungeon = poi.type === 'dungeon';
    cleared.set(poi.id, dungeon ? game.time.day : game.time.elapsed + T.clearedFor);
    partial.delete(poi.id);
    const flag = `cleared:${poi.id}`;
    const first = !game.flags[flag];
    game.flags[flag] = 1;
    const player = game.player;
    const pc = player?.player;
    if (player && pc) {
      const level = game.progression.effectiveZoneLevel(poi.level, player);
      let xp = ctx.reward(player, level, dungeon ? CLEAR_REWARD_DUNGEON : CLEAR_REWARD);
      if (first) xp += ctx.reward(player, level, dungeon ? FIRST_BONUS_DUNGEON : FIRST_BONUS);
      pc.counters.placesCleared = (pc.counters.placesCleared ?? 0) + 1;
      events.emit('ui:banner', { title: `${poi.name} cleared`, subtitle: `${first ? 'First victory here' : 'Quiet once more'}  ·  +${xp} XP`, kind: 'discover' });
      ctx.sfx('discover', player.pos);
    }
    events.emit('place:cleared', { poiId: poi.id, player });
  }

  function defeat(v: Visit, slot: Slot): void {
    if (slot.defeated) return;
    slot.defeated = true;
    if (slot.entityId !== null) bySlot.delete(slot.entityId);
    slot.entityId = null;
    v.defeated++;
    if (v.defeated === v.slots.length) finish(v);
    progress(v);
  }

  // ---------------------------------------------------------------- spawning

  function slotsOf(poi: Poi): Slot[] {
    const slots: Slot[] = [];
    ctx.markers(poi.id).forEach((marker, index) => {
      const champion = marker.type === 'boss' && poi.type === 'dungeon';
      if (marker.type !== 'spawner' && !champion) return;
      const count = champion ? 1 : Math.max(1, marker.n ?? 1);
      for (let n = 0; n < count; n++) {
        slots.push({ spawnId: placeSpawnId(poi.id, index, n), marker, n, champion, entityId: null, defeated: false, seen: false, spot: null, stray: 0 });
      }
    });
    return slots;
  }

  /**
   * The spot of creature number `n` of a marker: the marker itself for the first, then free cells around it that
   * can be seen from it. Whatever is too big for its cell moves on to the next one that holds it.
   */
  function standAt(marker: PoiMarker, n: number, radius: number, height: number): Vec3 {
    const spots: Vec3[] = [];
    from.x = marker.x;
    from.y = marker.y + 0.6;
    from.z = marker.z;
    for (const [ox, oz] of AROUND) {
      const spot = { x: marker.x + ox, y: marker.y, z: marker.z + oz };
      if (!world.isSolid(Math.floor(spot.x), marker.y - 1, Math.floor(spot.z)) || !game.physics.isBoxFree(spot, radius, height)) continue;
      to.x = spot.x;
      to.y = from.y;
      to.z = spot.z;
      if ((ox !== 0 || oz !== 0) && !world.lineOfSight(from, to)) continue;
      spots.push(spot);
      if (spots.length > n) return spot;
    }
    return spots.length ? (spots[n % spots.length] as Vec3) : { x: marker.x, y: marker.y, z: marker.z };
  }

  function spawn(v: Visit, slot: Slot): void {
    const { marker } = slot;
    const { poi } = v;
    if (!world.isLoaded(marker.x, marker.z)) return;
    const biome = gen.zoneById(poi.zoneId)?.biome ?? gen.biomeAt(poi.x, poi.z);
    const level = game.progression.effectiveZoneLevel(poi.level, game.player);
    const roll = hash2(hashString(poi.id) ^ game.seed, Math.floor(marker.x), Math.floor(marker.z) * 257 + marker.y);
    const champion = slot.champion ? championOf(biome, level, roll) : null;
    const key = marker.key || champion?.key || nativeCreature(biome, v.underground, level, roll);
    const def = creatures.find(key);
    if (!def) return;
    slot.spot ??= standAt(marker, slot.n, def.body.radius, def.body.height);
    const yaw = marker.yaw ?? (hash32(roll + slot.n) / 4294967296) * Math.PI * 2;
    const e = game.spawner.spawnCreature(key, slot.spot, { level, rank: champion ? 'champion' : def.rank ?? 'normal', spawnId: slot.spawnId, yaw });
    if (!e) return;
    if (champion) {
      e.name = champion.name;
      if (champion.size !== 1 && e.body && e.visual) {
        const radius = e.body.radius * champion.size;
        const height = e.body.height * champion.size;
        if (game.physics.isBoxFree(e.pos, radius, height)) {
          e.body.radius = radius;
          e.body.height = height;
          e.body.eyeHeight = height * 0.9;
          e.visual.scale *= champion.size;
        }
      }
    }
    if (e.ai) v3assign(e.ai.home, slot.spot);
    slot.entityId = e.id;
    slot.seen = true;
    slot.stray = 0;
    bySlot.set(e.id, { visit: v, slot });
  }

  /** Look after one creature: notice that it is gone or tamed, keep it from being tidied away, bring it home when it is lost. */
  function tend(v: Visit, slot: Slot, player: Entity): void {
    if (slot.defeated) return;
    const e = game.entities.get(slot.entityId);
    if (!e) {
      if (slot.entityId !== null) bySlot.delete(slot.entityId);
      slot.entityId = null;
      const near = Math.hypot(player.pos.x - slot.marker.x, player.pos.z - slot.marker.z) < T.refillDistance;
      if (!slot.seen || !near) spawn(v, slot);
      return;
    }
    const c = e.creature;
    if (!c || !e.vitals || e.vitals.hp <= 0) return;
    if (c.ownerId !== null) {
      defeat(v, slot);
      return;
    }
    // The ambient spawner removes creatures that idle far from the player; this one's stay is ours to decide.
    c.idleTime = 0;
    const spot = slot.spot;
    if (!spot || !e.ai || e.ai.targetId !== null) {
      slot.stray = 0;
      return;
    }
    v3assign(e.ai.home, spot);
    const away = Math.hypot(e.pos.x - spot.x, e.pos.z - spot.z) > T.strayDistance || e.pos.y < spot.y - T.strayDrop;
    slot.stray = away ? slot.stray + T.interval : 0;
    if (slot.stray < T.strayTime || Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) < T.straySeen) return;
    slot.stray = 0;
    game.physics.teleport(e, spot);
  }

  // ---------------------------------------------------------------- visits

  function begin(poi: Poi): void {
    const visit: Visit = { poi, underground: false, slots: [], defeated: 0 };
    if (!isCleared(poi.id)) {
      visit.slots = slotsOf(poi);
      if (visit.slots.length === 0) return;
      const first = (visit.slots[0] as Slot).marker;
      visit.underground = first.y < gen.surfaceHeight(Math.floor(first.x), Math.floor(first.z)) - 4;
      const memory = partial.get(poi.id);
      partial.delete(poi.id);
      if (memory && memory.until > game.time.elapsed) {
        for (const slot of visit.slots) {
          if (!memory.defeated.includes(slot.spawnId)) continue;
          slot.defeated = true;
          visit.defeated++;
        }
      }
    }
    visits.set(poi.id, visit);
  }

  function remember(v: Visit): void {
    if (v.defeated === 0 || v.defeated >= v.slots.length) return;
    partial.set(v.poi.id, { until: game.time.elapsed + T.rememberFor, defeated: v.slots.filter((s) => s.defeated).map((s) => s.spawnId) });
  }

  /** Put a place back to sleep. False while one of its creatures is still fighting. */
  function end(v: Visit): boolean {
    for (const slot of v.slots) {
      const e = game.entities.get(slot.entityId);
      if (e?.ai && e.ai.targetId !== null && isAliveCreature(e)) return false;
    }
    for (const slot of v.slots) {
      const e = game.entities.get(slot.entityId);
      if (slot.entityId !== null) bySlot.delete(slot.entityId);
      if (e && isAliveCreature(e)) game.entities.remove(e);
    }
    remember(v);
    visits.delete(v.poi.id);
    return true;
  }

  const isAliveCreature = (e: Entity): boolean => (e.vitals?.hp ?? 0) > 0;

  function contains(v: Visit, player: Entity): boolean {
    const { poi } = v;
    const d = Math.hypot(player.pos.x - poi.x, player.pos.z - poi.z);
    if (d > poi.radius + T.enterMargin) return false;
    // A dungeon is entered at its gatehouse; walking over its halls does not count.
    return poi.type !== 'dungeon' || player.pos.y < poi.y - 4 || d < T.enterMargin;
  }

  function setInside(v: Visit | null): void {
    if (v === inside) return;
    inside = v;
    events.emit('place:tracked', { status: v ? statusOf(v) : null });
  }

  function scan(player: Entity): void {
    const { x, z } = player.pos;
    for (const poi of gen.poisInArea(x - T.wake, z - T.wake, x + T.wake, z + T.wake)) {
      if (visits.has(poi.id) || UNPOPULATED.has(poi.type) || Math.hypot(poi.x - x, poi.z - z) > T.wake) continue;
      begin(poi);
    }
    let here: Visit | null = null;
    for (const v of visits.values()) {
      if (Math.hypot(v.poi.x - x, v.poi.z - z) > T.sleep && end(v)) continue;
      for (let i = 0; i < v.slots.length; i++) tend(v, v.slots[i] as Slot, player);
      if (v.slots.length > 0 && v.defeated < v.slots.length && contains(v, player)) here = v;
    }
    setInside(here);
  }

  const offDeath = events.on('combat:death', ({ entity }) => {
    const found = bySlot.get(entity.id);
    if (found) defeat(found.visit, found.slot);
  });

  return {
    update(dt: number): void {
      const player = game.player;
      if (!player) return;
      timer -= dt;
      if (timer > 0) return;
      timer = T.interval;
      scan(player);
    },
    isCleared,
    tracked: () => (inside ? statusOf(inside) : null),
    status(poiId): PlaceStatus | null {
      const v = visits.get(poiId);
      return v && v.slots.length > 0 ? statusOf(v) : null;
    },
    save(): PopulationsSave {
      const now = game.time.elapsed;
      const half: PopulationsSave['partial'] = [];
      for (const [id, m] of partial) if (m.until > now) half.push([id, m.until, m.defeated]);
      for (const v of visits.values()) {
        if (v.defeated > 0 && v.defeated < v.slots.length) half.push([v.poi.id, now + T.rememberFor, v.slots.filter((s) => s.defeated).map((s) => s.spawnId)]);
      }
      return { cleared: [...cleared].filter(([id]) => isCleared(id)), partial: half };
    },
    load(data): void {
      visits.clear();
      bySlot.clear();
      cleared.clear();
      partial.clear();
      inside = null;
      timer = 0;
      for (const [id, until] of data?.cleared ?? []) cleared.set(id, until);
      for (const [id, until, defeated] of data?.partial ?? []) partial.set(id, { until, defeated });
    },
    dispose: offDeath,
  };
}
