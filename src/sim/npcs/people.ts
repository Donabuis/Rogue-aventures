import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { type Vec3, distXZ, yawFromDir } from '../../core/math';
import { Rng, hash32, hashString } from '../../core/rng';
import { B, blockDef } from '../../content/blocks';
import { isNight } from '../core-systems';
import { createBody, createIntent } from '../player/factory';
import { SETTLEMENT_TYPES } from '../world/structures';
import type { Poi } from '../world/types';
import { makeNpcId, personName, personTitle } from './names';
import { TRADING_ROLES } from './stock';

/** Distances from the player to the middle of a settlement at which its people appear and disappear. */
export const APPEAR_RANGE = 110;
export const VANISH_RANGE = 150;
/** Farthest a strolling person goes from the place they belong to. */
export const STROLL_RADIUS = 5;
/** Anyone this far from where they belong is put back. */
const LOST_RANGE = 14;
const LOST_DROP = 5;

const SCAN_INTERVAL = 0.5;
const STROLL_SPEED = 1.7;
const NOTICE_RANGE = 4.5;
const FADE_SECONDS = 0.7;
const BODY_RADIUS = 0.3;
const BODY_HEIGHT = 1.8;
/** People turn in one after the other over this many seconds of play. */
const BEDTIME_SPREAD = 25;

const STROLLERS: ReadonlySet<string> = new Set(['villager', 'guard']);
const HELD: Record<string, [main: string | null, off: string | null]> = { guard: ['iron_spear', null], smith: ['iron_mace', null] };

interface Person {
  npcId: string;
  role: string;
  /** Where they belong by day, and how they face. */
  post: Vec3;
  yaw: number;
  /** Bed marker of the one they sleep beside; only villagers have one. */
  bed: Vec3 | null;
  /** Free spot next to the bed, worked out when it is first needed. */
  bedside: Vec3 | null | undefined;
  bedtime: number;
  entity: Entity | null;
  /** Which of the two places they currently live at. */
  home: boolean;
  goal: Vec3;
  walking: boolean;
  wait: number;
  /** Seconds without getting closer to the goal, and the best distance so far. */
  stuck: number;
  best: number;
  /** Seconds spent somewhere they should not be. */
  astray: number;
  /** Seconds since dusk or dawn, for staggered bedtimes. */
  shift: number;
  /** -1 fading out before being moved, 1 fading back in, 0 settled. */
  fade: number;
}

interface Town {
  poi: Poi;
  people: Person[];
}

export interface People {
  update(dt: number): void;
  find(npcId: string): Entity | undefined;
  /** Forget every entity without removing it from the world (the world was replaced). */
  reset(): void;
  /** Called when a settlement's people leave the world. */
  onVanish: ((poi: Poi) => void) | null;
  /** The person the player is talking to, who stands still and looks at them. */
  talkingTo: number | null;
}

export function createPeople(game: Game): People {
  const world = game.world;
  const towns = new Map<string, Town>();
  const byNpcId = new Map<string, Person>();
  // Idle wandering has its own random stream, so standing about in a town never changes loot rolls.
  const rng = new Rng(hash32(game.seed ^ 0x746f776e));
  let scan = 0;
  const probe: Vec3 = { x: 0, y: 0, z: 0 };

  function openTown(poi: Poi): Town {
    const markers = world.generator.poiDetail(poi.id)?.markers ?? [];
    const people: Person[] = [];
    markers.forEach((m, index) => {
      if (m.type !== 'npc') return;
      const npcId = makeNpcId(poi.id, index);
      people.push({
        npcId, role: m.key ?? 'villager', post: { x: m.x, y: m.y, z: m.z }, yaw: m.yaw ?? 0, bed: null, bedside: undefined,
        bedtime: (hashString(npcId) % 1000) / 1000 * BEDTIME_SPREAD, entity: null, home: false, goal: { x: m.x, y: m.y, z: m.z }, walking: false,
        wait: 0, stuck: 0, best: 0, astray: 0, shift: 0, fade: 0,
      });
    });
    // Everyone who sleeps takes the nearest bed that is still free.
    const beds = markers.filter((m) => m.type === 'bed').map((m) => ({ x: m.x, y: m.y, z: m.z }));
    for (const p of people) {
      if (p.role !== 'villager' || !beds.length) continue;
      let at = 0;
      for (let i = 1; i < beds.length; i++) if (distXZ(beds[i] as Vec3, p.post) < distXZ(beds[at] as Vec3, p.post)) at = i;
      p.bed = beds.splice(at, 1)[0] as Vec3;
    }
    const town: Town = { poi, people };
    towns.set(poi.id, town);
    for (const p of people) byNpcId.set(p.npcId, p);
    return town;
  }

  function closeTown(town: Town): void {
    for (const p of town.people) {
      if (p.entity) game.entities.remove(p.entity);
      byNpcId.delete(p.npcId);
    }
    towns.delete(town.poi.id);
    people.onVanish?.(town.poi);
  }

  /** Free floor next to the bed. Beds stand along the inside of walls, so any free neighbour is indoors. */
  function bedsideOf(p: Person): Vec3 | null {
    if (p.bedside !== undefined) return p.bedside;
    if (!p.bed || !world.isLoaded(p.bed.x, p.bed.z)) return null;
    p.bedside = null;
    const floor = p.bed.y - 1;
    let best = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dz === 0) continue;
        const x = p.bed.x + dx;
        const z = p.bed.z + dz;
        const cost = Math.abs(dx) + Math.abs(dz) + distXZ({ x, y: 0, z }, p.post) * 0.01;
        if (cost >= best || floorAt(Math.floor(x), floor, Math.floor(z)) !== floor) continue;
        best = cost;
        p.bedside = { x, y: floor, z };
      }
    }
    return p.bedside;
  }

  const anchorOf = (p: Person): Vec3 => (p.home && p.bedside ? p.bedside : p.post);

  function appear(p: Person, poi: Poi, night: boolean): void {
    p.home = night && bedsideOf(p) !== null;
    const at = anchorOf(p);
    if (!world.isLoaded(at.x, at.z)) return;
    const name = personName(game.seed, p.npcId);
    const held = HELD[p.role];
    const yaw = p.yaw;
    p.entity = game.entities.create('npc', p.role, at, {
      name: `${name}, ${personTitle(game.seed, p.npcId, p.role)}`,
      yaw,
      body: createBody(BODY_RADIUS, BODY_HEIGHT, STROLL_SPEED),
      intent: createIntent(),
      npc: { role: p.role, poiId: poi.id, npcId: p.npcId, dialog: p.role, shop: TRADING_ROLES.has(p.role) ? p.role : null },
      interact: { kind: 'talk', prompt: `Talk to ${name}`, range: 3.4 },
      visual: {
        model: 'npc', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: held?.[0] ?? null, heldOff: held?.[1] ?? null,
        attachment: null,
      },
    });
    p.walking = false;
    p.wait = rng.range(1, 6);
    p.astray = p.stuck = p.fade = 0;
    p.shift = BEDTIME_SPREAD;
  }

  function scanTowns(): void {
    const player = game.player;
    if (!player) return;
    const { x, z } = player.pos;
    for (const town of towns.values()) if (Math.hypot(town.poi.x - x, town.poi.z - z) > VANISH_RANGE) closeTown(town);
    const night = isNight(game.time.dayTime);
    for (const poi of world.generator.poisInArea(x - APPEAR_RANGE, z - APPEAR_RANGE, x + APPEAR_RANGE, z + APPEAR_RANGE)) {
      if (!SETTLEMENT_TYPES.includes(poi.type)) continue;
      let town = towns.get(poi.id);
      if (!town) {
        if (Math.hypot(poi.x - x, poi.z - z) > APPEAR_RANGE) continue;
        town = openTown(poi);
      }
      for (const p of town.people) {
        if (p.entity?.removed) p.entity = null;
        if (!p.entity && world.isLoaded(p.post.x, p.post.z)) appear(p, poi, night);
      }
    }
  }

  // ---------------------------------------------------------------- walking

  const passable = (x: number, y: number, z: number): boolean => {
    const def = blockDef(world.getBlock(x, y, z));
    return !def.solid && !def.liquid && def.contactDamage === 0;
  };

  /** Feet height of the floor in a column, at most one step from `y`; NaN when nobody could stand there. */
  function floorAt(x: number, y: number, z: number): number {
    for (let dy = 1; dy >= -1; dy--) {
      const f = y + dy;
      if (!world.isSolid(x, f - 1, z)) continue;
      const under = blockDef(world.getBlock(x, f - 1, z));
      if (under.contactDamage > 0 || under.id === B.FARMLAND) return NaN;
      return passable(x, f, z) && passable(x, f + 1, z) ? f : NaN;
    }
    return NaN;
  }

  /** Walls close on two opposite sides: a doorway or a gap nobody should be stopped in. */
  function isGap(x: number, y: number, z: number): boolean {
    return (world.isSolid(x - 1, y, z) && world.isSolid(x + 1, y, z)) || (world.isSolid(x, y, z - 1) && world.isSolid(x, y, z + 1));
  }

  /** True when a straight walk to a column stays on firm floor. Writes the height reached into `probe`. */
  function clearWalk(from: Vec3, toX: number, toZ: number): boolean {
    const dist = Math.hypot(toX - from.x, toZ - from.z);
    const steps = Math.max(1, Math.ceil(dist / 0.4));
    let y = Math.floor(from.y + 0.1);
    let lastX = Math.floor(from.x);
    let lastZ = Math.floor(from.z);
    for (let i = 1; i <= steps; i++) {
      const x = Math.floor(from.x + ((toX - from.x) * i) / steps);
      const z = Math.floor(from.z + ((toZ - from.z) * i) / steps);
      if (x === lastX && z === lastZ) continue;
      lastX = x;
      lastZ = z;
      y = floorAt(x, y, z);
      if (Number.isNaN(y)) return false;
    }
    probe.x = toX;
    probe.y = y;
    probe.z = toZ;
    return true;
  }

  function walkTo(p: Person, to: Vec3): void {
    p.goal.x = to.x;
    p.goal.y = to.y;
    p.goal.z = to.z;
    p.walking = true;
    p.stuck = 0;
    p.best = Infinity;
  }

  function stroll(p: Person, e: Entity, poi: Poi): void {
    for (let tries = 0; tries < 4; tries++) {
      const a = rng.range(0, Math.PI * 2);
      const r = STROLL_RADIUS * Math.sqrt(rng.next());
      const x = Math.floor(p.post.x + Math.cos(a) * r) + 0.5;
      const z = Math.floor(p.post.z + Math.sin(a) * r) + 0.5;
      if (Math.hypot(x - poi.x, z - poi.z) > poi.radius - 1 || Math.hypot(x - p.post.x, z - p.post.z) > STROLL_RADIUS) continue;
      if (!clearWalk(e.pos, x, z) || isGap(Math.floor(x), probe.y, Math.floor(z))) continue;
      // Only go where the way back is just as easy.
      const y = probe.y;
      if (!clearWalk(probe, p.post.x, p.post.z)) continue;
      walkTo(p, { x, y, z });
      return;
    }
  }

  /** Vanish here and come back where they belong. */
  function slipAway(p: Person): void {
    if (p.fade < 0) return;
    p.fade = -1;
    p.walking = false;
  }

  function fading(p: Person, e: Entity, dt: number): void {
    const v = e.visual;
    if (!v) return;
    v.opacity = Math.max(0, Math.min(1, v.opacity + (p.fade * dt) / FADE_SECONDS));
    if (p.fade < 0 && v.opacity <= 0) {
      game.physics.teleport(e, anchorOf(p));
      e.yaw = e.prevYaw = p.yaw;
      p.astray = 0;
      p.wait = rng.range(1, 5);
      p.fade = 1;
    } else if (p.fade > 0 && v.opacity >= 1) p.fade = 0;
  }

  function live(p: Person, e: Entity, poi: Poi, dt: number, night: boolean): void {
    const intent = e.intent;
    const body = e.body;
    if (!intent || !body || !world.isLoaded(e.pos.x, e.pos.z)) return;
    intent.x = intent.z = 0;
    intent.faceYaw = null;
    const act = e.visual?.action;
    if (act && e.visual) {
      act.t += dt;
      if (act.t >= act.duration) e.visual.action = null;
    }
    if (p.fade !== 0) return fading(p, e, dt);

    const player = game.player;
    const near = player ? distXZ(player.pos, e.pos) : Infinity;
    if (player && people.talkingTo === e.id) {
      p.walking = false;
      p.wait = Math.max(p.wait, 2);
      intent.faceYaw = yawFromDir(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
      return;
    }

    // Dusk and dawn: those who sleep go home, one after the other.
    const sleep = night && p.bed !== null;
    if (sleep !== p.home) {
      p.shift += dt;
      if (p.shift >= p.bedtime) {
        p.shift = 0;
        if (!sleep || bedsideOf(p)) {
          p.home = sleep;
          return slipAway(p);
        }
      }
    } else p.shift = 0;

    const anchor = anchorOf(p);
    const away = distXZ(e.pos, anchor);
    if (away > LOST_RANGE || Math.abs(e.pos.y - anchor.y) > LOST_DROP || body.inWater) {
      p.astray += dt;
      if (p.astray > 2) return slipAway(p);
    }

    const cellX = Math.floor(e.pos.x);
    const cellZ = Math.floor(e.pos.z);
    if (p.walking) {
      const dx = p.goal.x - e.pos.x;
      const dz = p.goal.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.25) {
        p.walking = false;
        p.wait = rng.range(3, 10);
        p.astray = 0;
        return;
      }
      if (near < 2.2 && !isGap(cellX, Math.floor(e.pos.y + 0.1), cellZ) && player) {
        intent.faceYaw = yawFromDir(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
        return;
      }
      if (d < p.best - 0.05) {
        p.best = d;
        p.stuck = 0;
      } else if ((p.stuck += dt) > 1.5) {
        p.walking = false;
        p.wait = 1;
        return;
      }
      const pace = Math.min(1, d + 0.3);
      intent.x = (dx / d) * pace;
      intent.z = (dz / d) * pace;
      return;
    }

    if (player && near < NOTICE_RANGE && near > 0.2) intent.faceYaw = yawFromDir(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
    const strolls = STROLLERS.has(p.role) && !p.home;
    if (away > (strolls ? STROLL_RADIUS + 1.5 : 0.7)) {
      // Pushed or knocked away: walk back, or slip back when there is no way.
      p.astray += dt;
      if (p.astray > 8) return slipAway(p);
      if ((p.wait -= dt) <= 0) {
        p.wait = 1;
        if (clearWalk(e.pos, anchor.x, anchor.z)) walkTo(p, anchor);
      }
      return;
    }
    p.astray = 0;
    if (strolls) {
      if (near > NOTICE_RANGE && (p.wait -= dt) <= 0) {
        p.wait = 1.5;
        stroll(p, e, poi);
      }
    } else if (intent.faceYaw === null) intent.faceYaw = p.yaw;
  }

  const people: People = {
    onVanish: null,
    talkingTo: null,
    update(dt: number): void {
      if ((scan -= dt) <= 0) {
        scan = SCAN_INTERVAL;
        scanTowns();
      }
      const night = isNight(game.time.dayTime);
      for (const town of towns.values()) {
        for (const p of town.people) if (p.entity && !p.entity.removed) live(p, p.entity, town.poi, dt, night);
      }
    },
    find(npcId: string): Entity | undefined {
      const e = byNpcId.get(npcId)?.entity;
      return e && !e.removed ? e : undefined;
    },
    reset(): void {
      for (const town of towns.values()) for (const p of town.people) if (p.entity && game.entities.get(p.entity.id) === p.entity) game.entities.remove(p.entity);
      towns.clear();
      byNpcId.clear();
      scan = 0;
    },
  };
  return people;
}
