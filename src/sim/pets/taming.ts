import { type Entity, isAlive } from '../../core/entity';
import type { Game } from '../../core/game';
import { TAU, distXZ, yawFromDir } from '../../core/math';
import { creatures, items } from '../../content';
import type { CreatureDef } from '../creatures/types';
import { MOVE } from '../physics/tuning';
import { getStat } from '../stats/stats';
import { MAX_PETS, TAMING, TAME_HINT_KILLS, tameGain } from './tuning';
import type { TamingView } from './types';

/**
 * TAMING. A wild creature is won over with its favourite food, a bite at a time.
 *
 *  - Passive, skittish and neutral kinds take food as long as they have not been provoked. Aggressive
 *    kinds take it only below 35% health, or while they are still calm from the last bite.
 *  - Carrying its favourite food and moving no faster than a walk, the player can come close: skittish
 *    animals do not bolt, neutral ones do not lose patience, and birds come down to eye level.
 *  - Each bite takes a moment to chew and calms the creature for a while. Once the calm wears off or
 *    the player wanders away, trust fades; hurting the creature costs a good part of it at once.
 *
 * Trust is never saved: a creature that is not yet a companion does not survive a reload either.
 */
interface Bond {
  progress: number;
  /** Seconds of calm and of chewing left. */
  calm: number;
  eat: number;
  /** Team to return to when the calm of an aggressive creature ends, or null. */
  team: 'hostile' | null;
}

interface Lure {
  /** Cruising height a lured bird returns to. */
  cruise: number;
}

export interface Taming {
  refresh(player: Entity): void;
  update(player: Entity, dt: number): void;
  /** Offer food to a creature. True when a bite was taken. */
  feed(player: Entity, creature: Entity): boolean;
  hurt(creature: Entity): void;
  progress(creature: Entity): number;
  view(player: Entity): TamingView | null;
  /** The player is evidently out to tame this creature: weakened, with its food in the pack. */
  wanted(player: Entity, creature: Entity): boolean;
  hasMet(player: Entity, key: string): boolean;
  foodKnown(player: Entity, key: string): boolean;
  learnFood(player: Entity, key: string): void;
  clear(): void;
}

const metFlag = (key: string): string => `petMet:${key}`;
const foodFlag = (key: string): string => `petFood:${key}`;
const NO_VIEW: TamingView = { creatureId: 0, name: '', progress: 0, eating: false };

/** `ownedCount` and `tamed` connect to the companion records. */
export function createTaming(game: Game, ownedCount: () => number, tamed: (player: Entity, creature: Entity, def: CreatureDef) => void): Taming {
  const bonds = new Map<number, Bond>();
  const lures = new Map<number, Lure>();
  const offered = new Set<number>();
  const nearby: Entity[] = [];
  const viewOut: TamingView = { ...NO_VIEW };

  const foodName = (def: CreatureDef): string => items.find(def.tame?.food)?.name ?? 'food';
  const toast = (text: string, kind: 'info' | 'good' | 'warn'): void => game.events.emit('ui:toast', { text, kind, icon: 'paw' });

  /** A wild, ordinary creature of a kind that can be tamed. Elites and champions answer to nobody. */
  function tameable(e: Entity): CreatureDef | null {
    if (e.kind !== 'creature' || !e.creature || e.creature.ownerId !== null || e.creature.rank !== 'normal' || !isAlive(e)) return null;
    const def = creatures.find(e.def);
    return def && def.tame ? def : null;
  }

  const weakened = (e: Entity): boolean => !!e.vitals && e.vitals.hp < getStat(e, 'maxHp') * TAMING.weakened;

  function accepts(e: Entity, def: CreatureDef): boolean {
    if ((bonds.get(e.id)?.calm ?? 0) > 0 || weakened(e)) return true;
    if (def.temperament === 'aggressive') return false;
    return e.combat?.team === 'neutral' && (e.ai?.targetId ?? null) === null;
  }

  /** Near enough, slow enough and carrying the right food: the creature stays curious instead of wary. */
  function lured(player: Entity, e: Entity, def: CreatureDef, hasFood: boolean): boolean {
    if (!hasFood || def.temperament === 'aggressive' || !e.combat || e.combat.team !== 'neutral' || e.combat.combatTimer < TAMING.waryTime) return false;
    if (!player.body || player.body.mode !== 'walk' || player.combat?.action) return false;
    const walk = player.body.walkSpeed * getStat(player, 'moveSpeed') * (1 + (MOVE.sprintMul - 1) * 0.4);
    return Math.hypot(player.vel.x, player.vel.z) < walk;
  }

  function coax(player: Entity, e: Entity): void {
    const ai = e.ai;
    if (!ai) return;
    ai.data.sense = 0.5;
    ai.data.linger = 0;
    if (ai.state === 'flee' && ai.timer > 1) settle(e);
    const d = distXZ(player.pos, e.pos);
    if (e.body?.canFly && e.body.gravityScale === 0) {
      if (!lures.has(e.id)) lures.set(e.id, { cruise: ai.data.cruise as number });
      ai.data.cruise = 0.3;
      if (d > 3 && (ai.state === 'idle' || ai.state === 'wander')) {
        const spot = landing(player, e);
        if (spot) {
          ai.goal = spot;
          ai.home.x = spot.x;
          ai.home.z = spot.z;
          ai.state = 'wander';
          ai.timer = 0;
          return;
        }
      }
    }
    if (d < 7) {
      if (ai.state === 'wander') settle(e);
      if (ai.state === 'idle') ai.timer = 0;
    }
  }

  /** Open ground next to the player where a bird can come down, on the bird's side first. */
  function landing(player: Entity, e: Entity): { x: number; y: number; z: number } | null {
    const base = Math.atan2(e.pos.z - player.pos.z, e.pos.x - player.pos.x);
    for (let i = 0; i < 8; i++) {
      const a = base + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (TAU / 8);
      const x = player.pos.x + Math.cos(a) * 2.2;
      const z = player.pos.z + Math.sin(a) * 2.2;
      const top = game.world.topSolidY(x, z);
      if (top >= 0 && Math.abs(top + 1 - player.pos.y) <= 1.5) return { x, y: top + 1, z };
    }
    return null;
  }

  /** Stand still, forget whatever it was running from or after. */
  function settle(e: Entity): void {
    const ai = e.ai;
    if (!ai) return;
    ai.state = 'idle';
    ai.timer = 0;
    ai.goal = null;
    ai.targetId = null;
    ai.data.threat = null;
    ai.data.linger = 0;
    if (e.combat) e.combat.targetId = null;
  }

  function unlure(id: number): void {
    const lure = lures.get(id);
    if (!lure) return;
    lures.delete(id);
    const e = game.entities.get(id);
    if (e?.ai) e.ai.data.cruise = lure.cruise;
  }

  function prompt(e: Entity, def: CreatureDef, hasFood: boolean): string {
    if ((bonds.get(e.id)?.eat ?? 0) > 0) return `${e.name} is still eating`;
    return hasFood ? `Offer ${foodName(def)} to ${e.name}` : `${e.name} would like ${foodName(def)}`;
  }

  function withdraw(e: Entity): void {
    if (e.interact && e.interact.kind === 'pet') e.interact = undefined;
  }

  function refresh(player: Entity): void {
    nearby.length = 0;
    const riding = player.body?.mode === 'mounted';
    if (isAlive(player) && !riding) game.entities.queryRadius(player.pos, TAMING.noticeRange, undefined, nearby);
    for (const id of offered) {
      const e = game.entities.get(id);
      if (e && nearby.includes(e) && tameable(e)) continue;
      if (e && (e.creature?.ownerId ?? null) === null) withdraw(e);
      offered.delete(id);
    }
    for (const id of lures.keys()) {
      const e = game.entities.get(id);
      if (!e || !nearby.includes(e)) unlure(id);
    }
    const flags = player.player?.flags;
    for (let i = 0; i < nearby.length; i++) {
      const e = nearby[i] as Entity;
      const def = tameable(e);
      if (!def || !def.tame) continue;
      const hasFood = game.items.count(player, def.tame.food) > 0;
      if (lured(player, e, def, hasFood)) coax(player, e);
      else unlure(e.id);
      if (!accepts(e, def)) {
        if (offered.delete(e.id)) withdraw(e);
        continue;
      }
      if (flags && !flags[metFlag(def.key)]) flags[metFlag(def.key)] = 1;
      const text = prompt(e, def, hasFood);
      if (e.interact && e.interact.kind === 'pet') e.interact.prompt = text;
      else if (!e.interact) e.interact = { kind: 'pet', prompt: text, range: TAMING.offerRange };
      offered.add(e.id);
    }
  }

  function forget(id: number, bond: Bond): void {
    bonds.delete(id);
    const e = game.entities.get(id);
    if (e?.combat && bond.team && e.combat.team === 'neutral') e.combat.team = bond.team;
  }

  function update(player: Entity, dt: number): void {
    for (const [id, bond] of bonds) {
      const e = game.entities.get(id);
      if (!e || !isAlive(e) || (e.creature && e.creature.ownerId !== null)) {
        bonds.delete(id);
        continue;
      }
      if (bond.eat > 0) bond.eat -= dt;
      const near = distXZ(player.pos, e.pos) <= TAMING.walkAwayRange;
      if (bond.calm > 0) {
        bond.calm -= dt;
        const ai = e.ai;
        if (ai) {
          if (ai.state !== 'idle') settle(e);
          ai.timer = 0;
          ai.data.sense = 0.5;
          ai.data.linger = 0;
        }
        if (e.intent && near) e.intent.faceYaw = yawFromDir(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
        if (bond.calm <= 0 && bond.team && e.combat) {
          e.combat.team = bond.team;
          bond.team = null;
        }
      }
      if (bond.calm > 0 && near) continue;
      bond.progress -= TAMING.decay * dt;
      if (bond.progress > 0) continue;
      forget(id, bond);
      game.events.emit('pet:tameProgress', { player, creature: e, progress: 0 });
    }
  }

  function feed(player: Entity, e: Entity): boolean {
    const def = tameable(e);
    if (!def || !def.tame || !accepts(e, def)) return false;
    let bond = bonds.get(e.id);
    if (bond && bond.eat > 0) return false;
    if (ownedCount() >= MAX_PETS) {
      toast(`You already keep ${MAX_PETS} companions. Release one before you befriend another.`, 'warn');
      game.events.emit('sfx', { name: 'ui_error', volume: 0.5 });
      return false;
    }
    if (!game.items.take(player, def.tame.food, 1)) {
      toast(`${e.name} wants ${foodName(def)}, and you have none.`, 'warn');
      return false;
    }
    if (!bond) bonds.set(e.id, (bond = { progress: 0, calm: 0, eat: 0, team: null }));
    const spread = 1 + (game.rng.next() * 2 - 1) * TAMING.spread;
    bond.progress = Math.min(1, bond.progress + tameGain(def.tame.difficulty, getStat(player, 'tamePower')) * spread);
    bond.calm = TAMING.calmTime;
    bond.eat = TAMING.eatTime;
    if (e.combat) {
      if (e.combat.team === 'hostile') {
        if (def.temperament === 'aggressive') bond.team = 'hostile';
        e.combat.team = 'neutral';
      }
      game.combat.cancelAction(e);
    }
    settle(e);
    if (e.visual) {
      e.visual.action = { name: 'eat', t: 0, duration: 1.6 };
      e.visual.opacity = 1;
    }
    const at = { x: e.pos.x, y: e.pos.y + (e.body ? e.body.height : 1), z: e.pos.z };
    game.events.emit('vfx', { name: 'sparkle', pos: at, color: 0xff7f9e, scale: 1.1 });
    game.events.emit('sfx', { name: 'tame', pos: at, volume: 0.8, pitch: 0.9 + bond.progress * 0.4 });
    game.events.emit('pet:tameProgress', { player, creature: e, progress: bond.progress });
    if (bond.progress >= 1) {
      bonds.delete(e.id);
      unlure(e.id);
      offered.delete(e.id);
      withdraw(e);
      learnFood(player, def.key);
      tamed(player, e, def);
    } else if (e.interact) e.interact.prompt = prompt(e, def, true);
    return true;
  }

  function hurt(e: Entity): void {
    const bond = bonds.get(e.id);
    if (!bond) return;
    bond.progress -= TAMING.hurtLoss;
    bond.calm = 0;
    bond.eat = 0;
    if (bond.team && e.combat) e.combat.team = bond.team;
    bond.team = null;
    if (bond.progress <= 0) bonds.delete(e.id);
  }

  function hasMet(player: Entity, key: string): boolean {
    const pc = player.player;
    return !!pc && (!!pc.flags[metFlag(key)] || !!pc.flags[foodFlag(key)] || (pc.bestiary[key] ?? 0) > 0);
  }

  function foodKnown(player: Entity, key: string): boolean {
    const pc = player.player;
    return !!pc && (!!pc.flags[foodFlag(key)] || (pc.bestiary[key] ?? 0) >= TAME_HINT_KILLS);
  }

  function learnFood(player: Entity, key: string): void {
    const flags = player.player?.flags;
    if (!flags) return;
    flags[metFlag(key)] = 1;
    flags[foodFlag(key)] = 1;
  }

  return {
    refresh, update, feed, hurt, hasMet, foodKnown, learnFood,
    progress: (e) => Math.max(0, bonds.get(e.id)?.progress ?? 0),
    view(player: Entity): TamingView | null {
      let best: Entity | null = null;
      let bestD: number = TAMING.walkAwayRange;
      for (const id of bonds.keys()) {
        const e = game.entities.get(id);
        const d = e ? distXZ(e.pos, player.pos) : Infinity;
        if (!e || d >= bestD) continue;
        best = e;
        bestD = d;
      }
      const bond = best ? bonds.get(best.id) : undefined;
      if (!best || !bond) return null;
      viewOut.creatureId = best.id;
      viewOut.name = best.name;
      viewOut.progress = Math.max(0, bond.progress);
      viewOut.eating = bond.eat > 0;
      return viewOut;
    },
    wanted(player: Entity, e: Entity): boolean {
      const def = tameable(e);
      return !!def?.tame && (bonds.has(e.id) || weakened(e)) && game.items.count(player, def.tame.food) > 0;
    },
    clear(): void {
      for (const id of [...lures.keys()]) unlure(id);
      for (const id of offered) {
        const e = game.entities.get(id);
        if (e) withdraw(e);
      }
      bonds.clear();
      offered.clear();
    },
  };
}
