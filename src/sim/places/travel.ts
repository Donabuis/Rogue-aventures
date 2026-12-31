import { type Entity, isAlive } from '../../core/entity';
import { type Vec3, distXZ, v3dist, yawFromDir } from '../../core/math';
import { SETTLEMENT_TYPES } from '../world/structures';
import type { Poi } from '../world/types';
import type { PlacesContext } from './shared';
import type { PlacesApi, TravelChannel } from './types';

/**
 * WAYSTONES. Touching one attunes the player to it for good. Standing at any waystone, the player
 * can travel to every other one they are attuned to, after a short channel that damage or movement breaks.
 */
export const TRAVEL_TUNING = {
  channel: 2,
  /** Moving this far from where the channel began breaks it. */
  leash: 0.6,
  /** A player this close to a waystone is standing at it. */
  reach: 6,
} as const;

const wayFlag = (poiId: string): string => `way:${poiId}`;
const WAY = wayFlag('');
const LIGHT = 0x6fe0ff;

interface Journey extends TravelChannel {
  playerId: number;
  from: string | null;
  origin: Vec3;
}

export type Travel = Pick<PlacesApi, 'isAttuned' | 'travelTargets' | 'travelBlocker' | 'travel' | 'beginTravel' | 'channel' | 'waystoneAt'> & {
  update(dt: number): void;
  /** Drop a channel without a word (a save was loaded). */
  reset(): void;
  dispose(): void;
};

export function createTravel(ctx: PlacesContext): Travel {
  const { game } = ctx;
  const { events, world } = game;
  const gen = world.generator;
  let journey: Journey | null = null;

  /** Where the waystone of a place stands: the centre of its base. */
  function stoneOf(poiId: string): Vec3 | null {
    const m = ctx.markers(poiId).find((k) => k.type === 'waystone');
    return m ? { x: m.x, y: m.y - 1, z: m.z } : null;
  }

  const isAttuned = (player: Entity, poiId: string): boolean => player.player?.flags[wayFlag(poiId)] === 1;

  function waystoneAt(player: Entity): Poi | null {
    const { pos } = player;
    // The stone of a settlement or wayside plinth stands at the centre of its place, give or take a block.
    const r = TRAVEL_TUNING.reach + 4;
    for (const poi of gen.poisInArea(pos.x - r, pos.z - r, pos.x + r, pos.z + r)) {
      const stone = stoneOf(poi.id);
      if (stone && v3dist(stone, pos) <= TRAVEL_TUNING.reach) return poi;
    }
    return null;
  }

  function travelBlocker(player: Entity, poiId: string): string | null {
    if (!isAlive(player)) return 'You cannot travel now.';
    if (!isAttuned(player, poiId)) return 'You have not touched that waystone yet.';
    const here = waystoneAt(player);
    if (here?.id === poiId) return 'You are already there.';
    if (!here) return 'Stand at a waystone to travel.';
    if (game.combat.inCombat(player)) return 'You cannot travel while fighting.';
    if (player.body && !player.body.onGround && !player.body.inWater) return 'Stand on firm ground to travel.';
    return null;
  }

  /** A safe spot to stand beside a waystone, loading the ground there if need be. */
  function arrival(stone: Vec3): Vec3 | null {
    world.ensureArea(stone.x, stone.z, 4);
    for (const d of [2, 3, 1]) {
      for (let k = 0; k < 8; k++) {
        // Diagonals first: wayside stones have lantern posts to their sides.
        const a = ((k < 4 ? 0.5 : 0) + (k % 4)) * (Math.PI / 2);
        const spot = game.physics.findStandable(stone.x + Math.round(Math.cos(a) * d), stone.z + Math.round(Math.sin(a) * d), stone.y + 1.5);
        if (spot && Math.abs(spot.y - stone.y) <= 1.01 && !world.isLiquid(Math.floor(spot.x), Math.floor(spot.y), Math.floor(spot.z))) return spot;
      }
    }
    return game.physics.findStandable(stone.x, stone.z);
  }

  function arrive(player: Entity, poiId: string, from: string | null): boolean {
    const stone = stoneOf(poiId);
    const spot = stone && arrival(stone);
    if (!stone || !spot) {
      ctx.toast(player, 'The far waystone does not answer.', 'warn', 'waystone');
      return false;
    }
    events.emit('vfx', { name: 'radiant_burst', pos: { ...player.pos }, color: LIGHT, radius: 2.5 });
    ctx.sfx('waystone', player.pos);
    game.physics.teleport(player, spot);
    player.yaw = player.prevYaw = yawFromDir(stone.x - spot.x, stone.z - spot.z);
    events.emit('vfx', { name: 'radiant_burst', pos: { ...spot }, color: LIGHT, radius: 2.5 });
    ctx.sfx('waystone', spot);
    if (player.player) player.player.counters.waystoneTravels = (player.player.counters.waystoneTravels ?? 0) + 1;
    events.emit('place:travelled', { from, to: poiId, player });
    return true;
  }

  function travel(player: Entity, poiId: string): boolean {
    if (travelBlocker(player, poiId)) return false;
    return arrive(player, poiId, waystoneAt(player)?.id ?? null);
  }

  function stop(player: Entity | undefined, state: 'finished' | 'interrupted'): void {
    const j = journey;
    if (!j) return;
    journey = null;
    if (!player) return;
    if (player.visual?.action?.name === 'cast_up') player.visual.action = null;
    if (state === 'interrupted') ctx.toast(player, 'Travel interrupted.', 'warn', 'waystone');
    events.emit('place:channel', { player, to: j.to, seconds: j.total, state });
  }

  function attune(player: Entity, poi: Poi, stone: Vec3): void {
    const pc = player.player;
    if (!pc) return;
    pc.flags[wayFlag(poi.id)] = 1;
    const home = SETTLEMENT_TYPES.includes(poi.type) ? arrival(stone) : null;
    if (home) pc.respawn = home;
    ctx.reward(player, game.progression.effectiveZoneLevel(poi.level, player), { discoveries: 1, gold: 0 });
    if (player === game.player) {
      events.emit('ui:banner', { title: poi.name, subtitle: home ? 'Waystone attuned  ·  You will wake here if you fall' : 'Waystone attuned', kind: 'discover' });
    }
    ctx.sfx('waystone', stone);
    events.emit('vfx', { name: 'radiant_burst', pos: { x: stone.x, y: stone.y, z: stone.z }, color: LIGHT, radius: 3 });
    events.emit('place:attuned', { poiId: poi.id, player });
  }

  const offs = [
    events.on('interact', ({ player, focus }) => {
      const b = focus.block;
      if (focus.kind !== 'waystone' || !b || !player.player) return;
      const poi = ctx.poiOfBlock(b.x, b.y, b.z, 'waystone');
      if (!poi) {
        ctx.toast(player, 'This stone is silent.', 'info', 'waystone');
        return;
      }
      if (!isAttuned(player, poi.id)) attune(player, poi, { x: b.x + 0.5, y: b.y, z: b.z + 0.5 });
      if (player === game.player) events.emit('ui:open', { panel: 'travel', data: { poiId: poi.id } });
    }),
    events.on('combat:damage', ({ target, amount }) => {
      if (journey && target.id === journey.playerId && amount > 0) stop(target, 'interrupted');
    }),
  ];

  return {
    isAttuned,
    waystoneAt,
    travelBlocker,
    travel,
    travelTargets(player): Poi[] {
      const here = waystoneAt(player)?.id;
      const out: Poi[] = [];
      for (const flag in player.player?.flags) {
        if (!flag.startsWith(WAY)) continue;
        const poi = gen.poiDetail(flag.slice(WAY.length))?.poi;
        if (poi && poi.id !== here) out.push(poi);
      }
      return out.sort((a, b) => distXZ(a, player.pos) - distXZ(b, player.pos));
    },
    beginTravel(player, poiId): boolean {
      const why = travelBlocker(player, poiId);
      if (why || journey) {
        if (why) ctx.toast(player, why, 'warn', 'waystone');
        return false;
      }
      const seconds = TRAVEL_TUNING.channel;
      journey = { to: poiId, t: seconds, total: seconds, playerId: player.id, from: waystoneAt(player)?.id ?? null, origin: { ...player.pos } };
      events.emit('vfx', { name: 'magic_ring', pos: { ...player.pos }, color: LIGHT, radius: 1.8, duration: seconds, entityId: player.id });
      events.emit('sfx', { name: 'cast_radiant', pos: { ...player.pos } });
      events.emit('place:channel', { player, to: poiId, seconds, state: 'started' });
      return true;
    },
    channel: () => journey,
    update(dt): void {
      const j = journey;
      if (!j) return;
      const player = game.entities.get(j.playerId);
      const broken = !player || !isAlive(player) || (player.combat?.stagger ?? 0) > 0 || v3dist(player.pos, j.origin) > TRAVEL_TUNING.leash;
      if (broken) {
        stop(player, 'interrupted');
        return;
      }
      j.t -= dt;
      if (j.t > 0) {
        if (player.visual && !player.visual.action && !player.combat?.action) player.visual.action = { name: 'cast_up', t: 0, duration: j.t };
        return;
      }
      stop(player, 'finished');
      arrive(player, j.to, j.from);
    },
    reset(): void {
      journey = null;
    },
    dispose(): void {
      for (const off of offs) off();
    },
  };
}
