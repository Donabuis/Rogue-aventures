import { TICK_DT } from '../../core/constants';
import { type Entity, isAlive } from '../../core/entity';
import type { Game } from '../../core/game';
import { TAU, type Vec3, clamp, distXZ, forwardFromYaw, v3dist } from '../../core/math';
import { createAIComponent } from '../creatures';
import { hold, isFlyer, steer } from '../creatures/steer';
import type { AIComponent, CreatureDef } from '../creatures/types';
import { MOVE } from '../physics/tuning';
import { getStat, setStatMods } from '../stats/stats';
import { PET, roleOf } from './tuning';
import type { PetOrder } from './types';

/**
 * THE ACTIVE COMPANION. A pet switches between two minds:
 *
 *  - Out of a fight its `ai` component is lifted off the entity and kept here, so the creature AI
 *    leaves it alone and this module steers it: following, waiting, fetching, stepping aside.
 *  - With something to fight, the component goes back on with the target set, and the pet uses its own
 *    abilities through the normal AI (which already treats the owner's position as its home).
 */
export interface Companion {
  readonly pet: Entity;
  readonly def: CreatureDef;
  /** The pet is fighting right now. */
  fighting(): boolean;
  update(owner: Entity, dt: number): void;
  /** A creature has just come into the world: let it pass over a companion that is not fighting. */
  meet(creature: Entity): void;
  setOrder(order: PetOrder, targetId: number | null): void;
  order(): PetOrder;
  /** Someone the owner hit, or someone who hit the owner or the pet. */
  noteFoe(foe: Entity, by: 'owner' | 'threat'): void;
  /** Stop everything (before riding, stabling or a teleport). */
  rest(): void;
}

export interface CompanionHooks {
  /** Creatures the owner is trying to tame are spared. */
  spare(creature: Entity): boolean;
  orderDone(): void;
}

const COMBAT_IDLE = new Set(['idle', 'wander', 'dormant', 'flee', 'return']);
const PACE = 'pet:pace';
const angles = [0, 1, -1, 2, -2, 3, -3, 4] as const;

/** A free spot to stand near `at`, preferring one in sight of it; `at` itself when there is none. */
export function spotNear(game: Game, at: Entity, body: { radius: number; height: number }, distance: number, facing: number, flying: boolean): Vec3 {
  const eye = { x: at.pos.x, y: at.pos.y + (at.body ? at.body.eyeHeight : 1.5), z: at.pos.z };
  const afloat = !!at.body && at.body.inWater;
  const airborne = !!at.body && !at.body.onGround && !afloat;
  let hidden: Vec3 | null = null;
  for (const k of angles) {
    if (afloat) break;
    const f = forwardFromYaw(facing + (k * TAU) / 8);
    const x = at.pos.x + f.x * distance;
    const z = at.pos.z + f.z * distance;
    const spot = game.physics.findStandable(x, z, at.pos.y + 2, body.radius, body.height);
    if (!spot || (!airborne && Math.abs(spot.y - at.pos.y) > 3) || game.world.isLiquid(Math.floor(spot.x), Math.floor(spot.y), Math.floor(spot.z))) continue;
    if (flying) {
      spot.y += 1.2;
      if (!game.physics.isBoxFree(spot, body.radius, body.height)) spot.y -= 1.2;
    }
    if (game.world.lineOfSight(eye, { x: spot.x, y: spot.y + body.height * 0.5, z: spot.z })) return spot;
    hidden ??= spot;
  }
  return hidden ?? { x: at.pos.x, y: at.pos.y, z: at.pos.z };
}

export function createCompanion(game: Game, pet: Entity, def: CreatureDef, hooks: CompanionHooks): Companion {
  const world = game.world;
  const role = roleOf(def);
  const brain: AIComponent = pet.ai ?? createAIComponent(def, pet.pos, game.rng.next());
  pet.ai = undefined;
  brain.targetId = null;
  const nearby: Entity[] = [];
  const skipped = new Map<number, number>();
  const post: Vec3 = { x: pet.pos.x, y: pet.pos.y, z: pet.pos.z };

  let order: PetOrder = 'follow';
  let orderTarget: number | null = null;
  let ownerFoe: number | null = null;
  let ownerFoeT = 0;
  let threat: number | null = null;
  let threatT = 0;
  /** Target the pet could not get at, and for how much longer it is left alone. */
  let ignored: number | null = null;
  let ignoredT = 0;
  let lastFoe: number | null = null;
  /** A harmless creature marked as an enemy while it is hunted. */
  let hunted: number | null = null;
  let following = false;
  let lag = 0;
  let lagBest = Infinity;
  let pace = 0;
  let tauntT = 0;
  let healT = PET.healInterval;
  let fetchT = 0;
  let fetching: number | null = null;

  const live = (id: number | null): Entity | null => {
    const e = game.entities.get(id);
    return e && isAlive(e) ? e : null;
  };
  const busy = (): boolean => !!pet.combat && (pet.combat.action !== null || pet.combat.stagger > 0);

  function setPace(value: number): void {
    const step = Math.ceil(value * 4) / 4;
    if (step === pace) return;
    pace = step;
    setStatMods(pet, PACE, step > 0 ? [{ stat: 'moveSpeed', pct: step }] : []);
  }

  function still(owner: Entity): void {
    hold(world, pet, brain, hoverY(owner));
    if (pet.intent) pet.intent.faceYaw = null;
  }

  const hoverY = (owner: Entity): number => (order === 'stay' ? post.y : owner.pos.y) + 1.5;

  // ---------------------------------------------------------------- fighting

  function endHunt(): void {
    const e = game.entities.get(hunted);
    if (e?.combat && e.combat.team === 'hostile') e.combat.team = 'neutral';
    hunted = null;
  }

  function disengage(): void {
    pet.ai = undefined;
    brain.targetId = null;
    brain.state = 'idle';
    brain.goal = null;
    if (pet.combat) pet.combat.targetId = null;
    if (hunted !== null) endHunt();
    following = true;
  }

  function engage(foe: Entity): void {
    if (pet.ai && brain.targetId === foe.id) return;
    if (hunted !== null && hunted !== foe.id) endHunt();
    if (foe.combat && foe.combat.team === 'neutral') {
      // The creature AI only fights declared enemies; the mark comes off again when the hunt is over.
      foe.combat.team = 'hostile';
      hunted = foe.id;
    }
    const d = brain.data;
    const flyer = brain.archetype === 'flyer';
    brain.targetId = foe.id;
    brain.state = brain.archetype === 'caster' ? 'hold' : flyer ? 'orbit' : 'approach';
    brain.timer = 0;
    brain.goal = null;
    d.phase = flyer ? 1 : 0;
    d.rest = d.fight = d.lost = d.losT = d.stuck = d.sidestep = 0;
    d.los = true;
    d.blocked = d.detour = false;
    d.ignore = null;
    if (pet.combat) pet.combat.targetId = foe.id;
    pet.ai = brain;
    fetching = null;
    setPace(0);
    game.events.emit('sfx', { name: 'creature_growl', pos: pet.pos, volume: 0.5 });
  }

  /** Something the pet may be sent at or decide to fight, within reach of its owner. */
  function fair(e: Entity | null, owner: Entity, range: number): e is Entity {
    if (!e || !e.creature || !e.combat || e.creature.ownerId !== null || e.id === ignored || e.combat.team === 'friendly') return false;
    if (distXZ(e.pos, owner.pos) > range) return false;
    if (order === 'stay' && distXZ(e.pos, post) > PET.guardRange) return false;
    return !game.combat.hasStatus(e, 'stealth') && (orderTarget === e.id || !hooks.spare(e));
  }

  function chooseFoe(owner: Entity): Entity | null {
    const ordered = order === 'attack' ? live(orderTarget) : null;
    if (order === 'attack') {
      if (fair(ordered, owner, PET.breakRange)) return ordered;
      setOrder('follow', null);
      hooks.orderDone();
    }
    // Healers keep out of it unless they are sent.
    if (role === 'healer') return null;
    const range = PET.engageRange;
    const current = pet.ai ? live(brain.targetId) : null;
    if (fair(current, owner, PET.breakRange) && game.combat.isHostile(pet, current)) return current;
    const struck = live(threatT > 0 ? threat : null);
    const target = live(ownerFoeT > 0 ? ownerFoe : null);
    // Guardians look to whoever threatens the owner first, the others to what the owner is fighting.
    const first = role === 'guardian' ? struck : target;
    const second = role === 'guardian' ? target : struck;
    if (fair(first, owner, range)) return first;
    if (fair(second, owner, range)) return second;
    if (role !== 'fighter' && role !== 'guardian') return null;
    let best: Entity | null = null;
    let bestD = Infinity;
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i] as Entity;
      if (!isAlive(e) || !game.combat.isHostile(pet, e) || !fair(e, owner, range)) continue;
      const after = e.ai?.targetId ?? null;
      const d = distXZ(e.pos, pet.pos);
      if (after !== owner.id && after !== pet.id && (role !== 'fighter' || d > PET.fighterRange)) continue;
      if (d >= bestD || !sees(e)) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  function sees(e: Entity): boolean {
    const eye = { x: pet.pos.x, y: pet.pos.y + (pet.body?.eyeHeight ?? 0.5), z: pet.pos.z };
    return world.lineOfSight(eye, { x: e.pos.x, y: e.pos.y + (e.body ? e.body.height * 0.6 : 0.5), z: e.pos.z });
  }

  /** Turn attackers of the owner onto the guardian. */
  function taunt(owner: Entity): void {
    let count = 0;
    for (let i = 0; i < nearby.length && count < 3; i++) {
      const e = nearby[i] as Entity;
      const ai = e.ai;
      if (!ai || !e.combat || ai.targetId !== owner.id || !isAlive(e) || e.creature?.rank === 'boss' || distXZ(e.pos, pet.pos) > PET.tauntRange) continue;
      if (e.combat.action || !game.combat.isHostile(pet, e)) continue;
      ai.targetId = pet.id;
      e.combat.targetId = pet.id;
      count++;
    }
    if (count === 0) return;
    tauntT = PET.tauntInterval;
    game.events.emit('vfx', { name: 'magic_ring', pos: { x: pet.pos.x, y: pet.pos.y + 0.1, z: pet.pos.z }, color: 0xffb35a, radius: PET.tauntRange * 0.5, duration: 0.5 });
    game.events.emit('sfx', { name: 'roar', pos: pet.pos, volume: 0.5 });
  }

  /** Predators pass over a companion that minds its own business. */
  function passUnnoticed(e: Entity): void {
    const d = e.ai?.data;
    if (!d || !e.creature || e.creature.ownerId !== null || e.creature.rank === 'boss') return;
    const calm = !pet.ai && (pet.combat?.combatTimer ?? 999) > PET.grudge;
    if (calm) {
      if (d.ignore === pet.id || !((d.ignoreT as number) > 0)) {
        d.ignore = pet.id;
        d.ignoreT = 1.5;
      }
    } else if (d.ignore === pet.id) d.ignoreT = 0;
  }

  // ---------------------------------------------------------------- moving with the owner

  function appear(owner: Entity): void {
    if (!pet.body) return;
    const spot = spotNear(game, owner, pet.body, 2 + pet.body.radius, owner.yaw + Math.PI, isFlyer(pet.body));
    game.physics.teleport(pet, spot);
    lag = 0;
    lagBest = Infinity;
    fetching = null;
    game.events.emit('vfx', { name: 'spawn_poof', pos: { x: spot.x, y: spot.y + pet.body.height * 0.5, z: spot.z }, scale: 0.7 });
  }

  function go(x: number, z: number, y: number, mag: number, sprint: boolean, dt: number): boolean {
    const dx = x - pet.pos.x;
    const dz = z - pet.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3) return true;
    if (pet.intent) pet.intent.faceYaw = null;
    return steer(world, pet, brain, dx / d, dz / d, mag, sprint, y, dt);
  }

  function follow(owner: Entity, dt: number): void {
    const body = pet.body;
    if (!body) return;
    const d = distXZ(pet.pos, owner.pos);
    const near = 2.1 + body.radius;
    const ownerSpeed = Math.hypot(owner.vel.x, owner.vel.z);
    if (role === 'healer' && keepClear(owner, dt)) return;

    if (following ? d < near && ownerSpeed < 1 : d > near + 1.8) following = !following;
    if (!following) {
      lag = 0;
      lagBest = Infinity;
      setPace(0);
      // Underfoot: get out of the way instead of being pushed along.
      const toX = pet.pos.x - owner.pos.x;
      const toZ = pet.pos.z - owner.pos.z;
      if (ownerSpeed > 0.8 && d < near && toX * owner.vel.x + toZ * owner.vel.z > 0.5 * d * ownerSpeed) {
        const side = toX * -owner.vel.z + toZ * owner.vel.x >= 0 ? 1 : -1;
        go(pet.pos.x - owner.vel.z * side, pet.pos.z + owner.vel.x * side, hoverY(owner), 1, false, dt);
        return;
      }
      still(owner);
      return;
    }

    // Trot at the owner's shoulder rather than in front of them; on the way there any gap closes first.
    const f = forwardFromYaw(owner.yaw);
    const side = (brain.data.side as number) > 0 ? 1 : -1;
    const back = d > near + 4 ? 0 : near * 0.75;
    const gx = owner.pos.x - f.x * back - f.z * side * back * 0.8;
    const gz = owner.pos.z - f.z * back + f.x * side * back * 0.8;
    const goal = Math.hypot(gx - pet.pos.x, gz - pet.pos.z);
    if (goal < 0.8) {
      still(owner);
      if (pet.intent && ownerSpeed < 1) following = false;
      return;
    }
    const full = body.walkSpeed * MOVE.sprintMul;
    const want = clamp(Math.max(ownerSpeed * 1.12, 5) + Math.max(0, d - near - 2) * 0.5, 0, 16);
    setPace(Math.max(0, want / full - 1));
    go(gx, gz, hoverY(owner), goal < 2 ? 0.7 : 1, goal > 2.5, dt);

    // Walled in or simply too slow: progress is measured against the closest it has come so far.
    if (d < near + 5) {
      lag = 0;
      lagBest = Infinity;
    } else if (d < lagBest - 1.5) {
      lagBest = d;
      lag = 0;
    } else if ((lag += dt) > PET.lagTime) appear(owner);
  }

  /** With a fight on, stay a few steps behind the owner, out of reach of whatever they are facing. */
  function keepClear(owner: Entity, dt: number): boolean {
    const foe = closestFoe(owner);
    if (!foe) return false;
    const len = Math.max(0.5, distXZ(foe.pos, owner.pos));
    const x = owner.pos.x + ((owner.pos.x - foe.pos.x) / len) * PET.healerDistance;
    const z = owner.pos.z + ((owner.pos.z - foe.pos.z) / len) * PET.healerDistance;
    const d = Math.hypot(x - pet.pos.x, z - pet.pos.z);
    setPace(0);
    following = true;
    if (d < 1.2 || !go(x, z, hoverY(owner), 1, d > 2, dt)) still(owner);
    return true;
  }

  function closestFoe(owner: Entity): Entity | null {
    let best: Entity | null = null;
    let bestD = 12;
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i] as Entity;
      if (!isAlive(e) || !game.combat.isHostile(owner, e) || (e.ai?.targetId ?? null) === null) continue;
      const d = distXZ(e.pos, owner.pos);
      if (d >= bestD) continue;
      best = e;
      bestD = d;
    }
    return best;
  }

  function wait(owner: Entity, dt: number): void {
    setPace(0);
    if (distXZ(pet.pos, post) > 1.2) {
      if (!go(post.x, post.z, hoverY(owner), 1, false, dt)) {
        post.x = pet.pos.x;
        post.z = pet.pos.z;
      }
      return;
    }
    still(owner);
    if (pet.visual && pet.visual.locomotion === 'idle') pet.visual.locomotion = 'sit';
  }

  // ---------------------------------------------------------------- the helpful roles

  function nurse(owner: Entity, dt: number): void {
    healT -= dt;
    if (healT > 0 || !owner.vitals || !isAlive(owner)) return;
    const max = getStat(owner, 'maxHp');
    if (owner.vitals.hp >= max * PET.healBelow || distXZ(pet.pos, owner.pos) > 14) return;
    healT = PET.healInterval;
    if (game.combat.heal(pet, owner, max * PET.healShare) <= 0) return;
    if (pet.visual && !pet.visual.action) pet.visual.action = { name: 'cast', t: 0, duration: 0.6 };
    game.events.emit('vfx', { name: 'heal', pos: { x: owner.pos.x, y: owner.pos.y, z: owner.pos.z }, scale: 0.7, entityId: owner.id });
    game.events.emit('vfx', { name: 'sparkle', pos: { x: pet.pos.x, y: pet.pos.y + (pet.body?.height ?? 1), z: pet.pos.z }, color: 0x8dffa0 });
    game.events.emit('sfx', { name: 'heal', pos: pet.pos, volume: 0.4, pitch: 1.3 });
  }

  /** Walk to a drop near the owner and hand it over. True while on an errand. */
  function fetch(owner: Entity, dt: number): boolean {
    if (fetchT > 0) fetchT -= dt;
    let drop = game.entities.get(fetching);
    if (!drop?.drop || distXZ(drop.pos, owner.pos) > PET.fetchRange + 3) {
      fetching = null;
      if (fetchT > 0) return false;
      fetchT = 0.5;
      drop = nearestDrop(owner);
      if (!drop) return false;
      fetching = drop.id;
      lag = 0;
    }
    const body = pet.body;
    if (!body) return false;
    lag += dt;
    if (distXZ(drop.pos, pet.pos) < body.radius + 0.9 && Math.abs(drop.pos.y - pet.pos.y) < 2) {
      // Landing at the owner's feet lets the items module do the rest: stacking, a full pack, the pickup feed.
      if (pet.visual && !pet.visual.action) pet.visual.action = { name: 'bite', t: 0, duration: 0.4 };
      game.events.emit('vfx', { name: 'pickup', pos: { x: drop.pos.x, y: drop.pos.y, z: drop.pos.z } });
      game.physics.teleport(drop, { x: owner.pos.x, y: owner.pos.y + 0.6, z: owner.pos.z });
      give(drop.id);
      return true;
    }
    setPace(Math.max(0, 7 / (body.walkSpeed * MOVE.sprintMul) - 1));
    if (!go(drop.pos.x, drop.pos.z, drop.pos.y + 0.2, 1, true, dt) || lag > 6) give(drop.id);
    return fetching !== null;
  }

  /** Done with a drop, one way or the other: do not go back for it for a while. */
  function give(id: number): void {
    if (skipped.size > 64) skipped.clear();
    skipped.set(id, game.time.elapsed + 20);
    fetching = null;
    lag = 0;
    following = true;
  }

  function nearestDrop(owner: Entity): Entity | undefined {
    let best: Entity | undefined;
    let bestD = Infinity;
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i] as Entity;
      const d = e.drop;
      if (!d || e.removed || d.pickupDelay > 0 || (d.ownerId !== null && d.ownerId !== owner.id) || (skipped.get(e.id) ?? 0) > game.time.elapsed) continue;
      const away = distXZ(e.pos, owner.pos);
      if (away > PET.fetchRange || away < 2 || Math.abs(e.pos.y - owner.pos.y) > 4 || away >= bestD) continue;
      best = e;
      bestD = away;
    }
    return best;
  }

  // ---------------------------------------------------------------- the loop

  function setOrder(next: PetOrder, targetId: number | null): void {
    order = next;
    orderTarget = next === 'attack' ? targetId : null;
    if (orderTarget !== null && orderTarget === ignored) ignored = null;
    fetching = null;
    if (next === 'stay') {
      post.x = pet.pos.x;
      post.y = pet.pos.y;
      post.z = pet.pos.z;
    }
    // Whatever it was doing, the new order comes first.
    if (pet.ai) disengage();
    if (next !== 'attack') ownerFoeT = threatT = 0;
    following = next !== 'stay';
    if (pet.visual && pet.visual.locomotion === 'sit') pet.visual.locomotion = 'idle';
  }

  function think(owner: Entity, dt: number): void {
    const far = v3dist(pet.pos, owner.pos);
    if (order === 'stay' ? far > PET.stayRange : far > PET.teleportRange) {
      if (order !== 'follow') {
        setOrder('follow', null);
        hooks.orderDone();
      } else if (pet.ai) disengage();
      appear(owner);
      return;
    }
    // The AI gave its target up on its own: leave that one be for a while.
    if (pet.ai && COMBAT_IDLE.has(brain.state)) {
      const lost = live(lastFoe);
      if (lost) {
        ignored = lost.id;
        ignoredT = PET.ignoreTime;
      }
      disengage();
    }
    const foe = isAlive(owner) ? chooseFoe(owner) : null;
    if (foe) {
      engage(foe);
      lastFoe = foe.id;
    } else if (pet.ai) disengage();
    if (role === 'healer') nurse(owner, dt);
    if (role === 'guardian' && tauntT <= 0) taunt(owner);
    if (pet.ai || busy()) return;
    if (order === 'stay') wait(owner, dt);
    else if (role !== 'gatherer' || !fetch(owner, dt)) follow(owner, dt);
  }

  return {
    pet, def,
    fighting: () => pet.ai !== undefined,
    order: () => order,
    setOrder,
    noteFoe(foe: Entity, by): void {
      if (by === 'owner') {
        ownerFoe = foe.id;
        ownerFoeT = PET.grudge;
      } else {
        threat = foe.id;
        threatT = PET.grudge;
      }
    },
    meet: passUnnoticed,
    update(owner: Entity, dt: number): void {
      if (ownerFoeT > 0) ownerFoeT -= dt;
      if (threatT > 0) threatT -= dt;
      if (tauntT > 0) tauntT -= dt;
      if (ignoredT > 0 && (ignoredT -= dt) <= 0) ignored = null;
      if (pet.intent && !pet.ai) pet.intent.jump = false;
      const tick = game.time.tick + pet.id;
      if (tick % PET.thinkTicks !== 0) return;
      if (tick % (PET.thinkTicks * 3) === 0) {
        nearby.length = 0;
        game.entities.queryRadius(owner.pos, PET.engageRange, undefined, nearby);
        for (let i = 0; i < nearby.length; i++) passUnnoticed(nearby[i] as Entity);
      }
      think(owner, PET.thinkTicks * TICK_DT);
    },
    rest(): void {
      if (pet.ai) disengage();
      if (hunted !== null) endHunt();
      setPace(0);
      fetching = null;
      if (pet.combat?.action) game.combat.cancelAction(pet);
      const intent = pet.intent;
      if (intent) {
        intent.x = intent.z = intent.vertical = 0;
        intent.jump = intent.jumpHeld = intent.sprint = false;
        intent.faceYaw = null;
      }
      if (pet.visual && pet.visual.locomotion === 'sit') pet.visual.locomotion = 'idle';
    },
  };
}
