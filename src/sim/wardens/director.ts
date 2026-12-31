import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { GRAVITY } from '../../core/constants';
import { type Vec3, distXZ, forwardFromYaw } from '../../core/math';
import { abilities, statuses } from '../../content';
import { TELEGRAPH_HOSTILE } from '../combat/area';
import type { AbilityDef } from '../combat/types';
import { createAIComponent } from '../creatures/ai';
import { faceTowards, hold, steer } from '../creatures/steer';
import type { AIComponent } from '../creatures/types';
import { getStat, setBaseStats, setStatMods } from '../stats/stats';
import type { StatMod } from '../stats/types';
import { GUARD_SECONDS, REBUKE } from './abilities';
import { type KitEntry, type WardenInfo, fullName } from './roster';

export const FIGHT = {
  /** Seconds between the summoning and the Warden standing at its altar. */
  arrive: 2.2,
  /** Health fractions at which phases 2 and 3 begin, and the seconds a transition lasts. */
  phaseAt: [0.7, 0.35],
  shift: 2.2,
  /** Seconds of fighting before it enrages. */
  enrage: 240,
  /** Distance from the altar at which the player counts as gone after `leaveGrace` seconds, and at once. */
  leash: 30,
  leashHard: 46,
  leashHeight: 18,
  leaveGrace: 3,
  /** The Warden turns back when it strays this far from the altar, and is brought back after `strayTime` seconds. */
  roam: 14,
  /** Charges that would end farther from the altar than this are not started: the fight stays in the ring. */
  chargeReach: 18,
  strayTime: 5,
  /** Seconds a stagger lasts when its poise breaks, and when its raised guard does. */
  stagger: 2.2,
  guardStagger: 3.4,
  /** Health of the guard as a fraction of maximum health, and the poise it stands on. */
  guardHealth: 0.06,
  guardPoise: 22,
  /** Helpers it may have standing before it calls again. */
  helperCap: 2,
  /** Seconds the player may stand out of its reach before the altar intervenes. */
  perchTime: 3.5,
  /** Haste and rest by phase. */
  haste: [0, 0.08, 0.16],
  restMul: [1, 0.85, 0.7],
  thinkTicks: 4,
  /** Longest walk back to the altar after an attempt ended. */
  retire: 5,
} as const;

/** What the fight is doing: rising at the altar, fighting, changing phase, or walking home after a failed attempt. */
export type FightState = 'arriving' | 'fighting' | 'shifting' | 'retiring';

export interface Arena {
  zoneId: string;
  /** Standing position on the altar. */
  altar: Vec3;
}

/** One running Warden fight. Lives only in memory: a saved game always loads with the altar at rest. */
export interface Fight {
  readonly info: WardenInfo;
  readonly zoneId: string;
  readonly altar: Vec3;
  readonly warden: Entity;
  readonly echo: boolean;
  /** Steering memory. Kept off the entity, so the generic creature AI leaves the Warden alone. */
  readonly ai: AIComponent;
  state: FightState;
  /** Seconds left in the current state (all but 'fighting'). */
  timer: number;
  phase: 1 | 2 | 3;
  /** Seconds of actual fighting, for the enrage. */
  time: number;
  enraged: boolean;
  /** Seconds until the next attack; the first `winded` of them the Warden stands still. */
  rest: number;
  winded: number;
  current: KitEntry | null;
  /** Further uses of the current attack to come. */
  repeats: number;
  /** The last attacks used, newest first. */
  recent: string[];
  /** Attacks used at least once. */
  used: Set<string>;
  staggered: boolean;
  /** While its guard is up: the attack that follows if it holds, and the seconds until then. */
  release: string | null;
  guard: number;
  helpers: number[];
  away: number;
  stray: number;
  perched: number;
}

export interface Director {
  readonly fight: Fight | null;
  /** Bring a Warden to its altar. The caller has checked that it may come. */
  begin(info: WardenInfo, arena: Arena, player: Entity, level: number, echoMods: StatMod[] | null): Fight | null;
  update(dt: number): void;
  /** The Warden died: clear the field. Returns the fight that was won. */
  finish(): Fight | null;
  /** Forget everything at once (load, dispose). */
  reset(): void;
  onEntityAdded(e: Entity): void;
  onAbilityFired(e: Entity, ability: string): void;
}

/** Attacks with at least this much rest leave the Warden winded: it stands still for most of it. */
const WINDED_REST = 0.95;
const isHeavy = (def: AbilityDef | undefined): boolean => def?.tags?.includes('heavy') === true;

export function createDirector(game: Game, onReset: (fight: Fight, reason: 'died' | 'left') => void): Director {
  const { events, world, rng } = game;
  let fight: Fight | null = null;
  let tick = 0;

  const vfx = (name: string, pos: Vec3, radius: number, color?: number, duration?: number): void =>
    events.emit('vfx', { name, pos: { x: pos.x, y: pos.y + 0.05, z: pos.z }, radius, scale: 1.5, color, duration });
  const sfx = (name: string, pos: Vec3, pitch = 1): void => events.emit('sfx', { name, pos: { x: pos.x, y: pos.y, z: pos.z }, volume: 1, pitch });

  function act(w: Entity, name: string, duration: number): void {
    if (w.visual) w.visual.action = { name, t: 0, duration };
  }

  function clearDebuffs(w: Entity): void {
    const list = w.combat?.statuses ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const key = list[i]?.key;
      if (key && statuses.find(key)?.kind === 'debuff') game.combat.removeStatus(w, key);
    }
  }

  function dismissHelpers(f: Fight): void {
    for (const id of f.helpers) {
      const e = game.entities.get(id);
      if (!e || !e.vitals || e.vitals.hp <= 0) continue;
      vfx('death_poof', e.pos, 1);
      game.entities.remove(e);
    }
    f.helpers.length = 0;
  }

  function livingHelpers(f: Fight): number {
    let n = 0;
    for (const id of f.helpers) {
      const e = game.entities.get(id);
      if (e?.vitals && e.vitals.hp > 0) n++;
    }
    return n;
  }

  /** Wildlife has no business in the ring while a Warden is up. Creatures that belong to a place carry its spawn id and are left alone. */
  function clearWildlife(f: Fight): void {
    for (const e of game.entities.queryRadius(f.altar, FIGHT.leash)) {
      const c = e.creature;
      if (!c || e === f.warden || c.ownerId !== null || e.persistent || c.rank === 'boss' || f.helpers.includes(e.id)) continue;
      if (c.spawnId !== null && !c.spawnId.startsWith('cell:')) continue;
      vfx('death_poof', e.pos, 0.8);
      game.entities.remove(e);
    }
  }

  // ---------------------------------------------------------------- beginning and ending

  function begin(info: WardenInfo, arena: Arena, player: Entity, level: number, echoMods: StatMod[] | null): Fight | null {
    if (fight) return null;
    const { altar, zoneId } = arena;
    // It rises on the far side of the altar, so the player has the stone between them for the first moment.
    const dx = altar.x - player.pos.x;
    const dz = altar.z - player.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const spot = game.physics.findStandable(altar.x + (dx / d) * 5, altar.z + (dz / d) * 5, altar.y + 2, info.creature.body.radius, info.creature.body.height) ?? altar;
    const w = game.spawner.spawnCreature(info.key, spot, { level, rank: 'boss', yaw: Math.atan2(dx, dz) });
    if (!w || !w.combat || !w.visual) return null;
    w.name = echoMods ? `Echo of ${info.name}` : fullName(info);
    // Without an `ai` component the generic creature AI skips the entity: this director alone drives it.
    delete w.ai;
    setBaseStats(w, { hpRegen: 0 });
    if (echoMods) {
      setStatMods(w, 'warden:echo', echoMods);
      if (w.vitals) w.vitals.hp = getStat(w, 'maxHp');
    }
    w.combat.targetId = player.id;
    w.combat.iframes = FIGHT.arrive;
    // Rank already divides the poise damage a boss takes; it starts from the same pool it refills to.
    w.combat.poise = 100;
    w.visual.hidden = true;
    fight = {
      info, zoneId, altar: { ...altar }, warden: w, echo: echoMods !== null, ai: createAIComponent(info.creature, altar, 0.3), state: 'arriving', timer: FIGHT.arrive,
      phase: 1, time: 0, enraged: false, rest: 0, winded: 0, current: null, repeats: 0, recent: [], used: new Set(), staggered: false, guard: 0, release: null,
      helpers: [], away: 0, stray: 0, perched: 0,
    };
    clearWildlife(fight);
    vfx('telegraph_circle', w.pos, 5, info.color, FIGHT.arrive);
    vfx('magic_ring', altar, 7, info.color, FIGHT.arrive);
    sfx('cast_shadow', altar, 0.7);
    return fight;
  }

  function arrive(f: Fight): void {
    const w = f.warden;
    if (w.visual) w.visual.hidden = false;
    act(w, 'roar', 1.6);
    sfx('boss_roar', w.pos);
    sfx('explosion', w.pos, 0.8);
    vfx('radiant_burst', w.pos, 5, f.info.color);
    vfx('dust', w.pos, 5);
    shove(w.pos, 6, 9);
    f.state = 'fighting';
    f.rest = 1.8;
    f.winded = 1.8;
    events.emit('ui:banner', { title: w.name, subtitle: f.echo ? `${f.info.title}, remembered by the altar` : `Warden of ${world.generator.zoneById(f.zoneId)?.name ?? 'this land'}`, kind: 'boss' });
  }

  /** Push the player away from a point: transitions make room without hurting. */
  function shove(from: Vec3, radius: number, speed: number): void {
    const p = game.player;
    if (!p) return;
    const dx = p.pos.x - from.x;
    const dz = p.pos.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d > radius) return;
    const k = d > 0.1 ? speed / d : 0;
    game.physics.applyImpulse(p, dx * k, 4, dz * k);
  }

  function endAttempt(f: Fight, reason: 'died' | 'left'): void {
    const w = f.warden;
    dismissHelpers(f);
    dropGuard(f);
    f.repeats = 0;
    f.current = null;
    f.state = 'retiring';
    f.timer = FIGHT.retire;
    game.combat.cancelAction(w);
    clearDebuffs(w);
    game.combat.removeStatus(w, 'enraged');
    if (w.combat) {
      w.combat.team = 'neutral';
      w.combat.targetId = null;
    }
    onReset(f, reason);
  }

  function vanish(f: Fight): void {
    fight = null;
    if (f.warden.removed) return;
    vfx('shadow_burst', f.warden.pos, 4, f.info.color);
    game.entities.remove(f.warden);
  }

  // ---------------------------------------------------------------- guard, stagger and phases

  function raiseGuard(f: Fight, release: string): void {
    const c = f.warden.combat;
    const inst = c?.statuses.find((s) => s.key === 'shielded');
    if (!c || !inst) return;
    inst.value = getStat(f.warden, 'maxHp') * FIGHT.guardHealth;
    c.poise = Math.min(c.poise, FIGHT.guardPoise);
    f.guard = GUARD_SECONDS;
    f.release = release;
    vfx('magic_ring', f.warden.pos, 3.5, f.info.color, 1.2);
    events.emit('ui:toast', { text: `${f.info.name} raises its guard. Break it!`, kind: 'warn', icon: 'shield' });
  }

  function dropGuard(f: Fight): void {
    f.guard = 0;
    f.release = null;
    game.combat.removeStatus(f.warden, 'shielded');
  }

  function breakGuard(f: Fight): void {
    const w = f.warden;
    dropGuard(f);
    f.staggered = true;
    game.combat.stagger(w, FIGHT.guardStagger);
    sfx('parry', w.pos, 0.8);
    vfx('radiant_burst', w.pos, 3.5, f.info.color);
    events.emit('ui:toast', { text: 'Its guard shatters. Strike now!', kind: 'good', icon: 'sword' });
  }

  function startPhase(f: Fight, phase: 2 | 3): void {
    const w = f.warden;
    game.combat.cancelAction(w);
    dropGuard(f);
    clearDebuffs(w);
    f.phase = phase;
    f.state = 'shifting';
    f.timer = FIGHT.shift;
    f.repeats = 0;
    f.current = null;
    f.staggered = false;
    if (w.combat) {
      w.combat.stagger = 0;
      w.combat.poise = 100;
      w.combat.iframes = FIGHT.shift;
    }
    setStatMods(w, 'warden:phase', [{ stat: 'haste', add: FIGHT.haste[phase - 1] as number }]);
    act(w, 'roar', FIGHT.shift * 0.8);
    sfx('boss_roar', w.pos, phase === 2 ? 1 : 0.85);
    vfx('magic_ring', w.pos, 8, f.info.color, 1.4);
    vfx('radiant_burst', w.pos, 5, f.info.color);
    shove(w.pos, 7, 10);
    events.emit('ui:toast', { text: f.info.phaseLines[phase - 2] as string, kind: 'warn', icon: f.info.icon });
    events.emit('warden:phase', { zoneId: f.zoneId, warden: w, phase });
  }

  function enrage(f: Fight): void {
    f.enraged = true;
    game.combat.applyStatus(f.warden, f.warden, 'enraged', { duration: 3600 });
    act(f.warden, 'roar', 1.2);
    sfx('boss_roar', f.warden.pos, 0.7);
    vfx('explosion_fire', f.warden.pos, 5);
    events.emit('ui:banner', { title: `${f.info.name} is enraged`, subtitle: 'It hits harder and moves faster. End this.', kind: 'boss' });
  }

  // ---------------------------------------------------------------- attacks

  function use(f: Fight, key: string, player: Entity): boolean {
    const w = f.warden;
    const dx = player.pos.x - w.pos.x;
    const dz = player.pos.z - w.pos.z;
    const d = Math.hypot(dx, dz);
    const aim = d > 1e-3 ? { x: dx / d, y: 0, z: dz / d } : forwardFromYaw(w.yaw);
    faceTowards(w, player.pos.x, player.pos.z);
    return game.combat.useAbility(w, key, aim, player.id);
  }

  /** True when an attack is a charge that would carry the Warden out of the ring. */
  function leavesRing(f: Fight, key: string, player: Entity): boolean {
    for (const fx of abilities.find(key)?.effects ?? []) {
      if (fx.type !== 'dash') continue;
      const w = f.warden.pos;
      const k = fx.distance / Math.max(0.1, distXZ(w, player.pos));
      return Math.hypot(w.x + (player.pos.x - w.x) * k - f.altar.x, w.z + (player.pos.z - w.z) * k - f.altar.z) > FIGHT.chargeReach;
    }
    return false;
  }

  function startAttack(f: Fight, entry: KitEntry, player: Entity): void {
    if (!use(f, entry.ability, player)) {
      f.rest = 0.2;
      return;
    }
    f.current = entry;
    f.repeats = (entry.repeat?.[f.phase - 1] ?? 1) - 1;
    f.used.add(entry.ability);
    f.recent.unshift(entry.ability);
    if (f.recent.length > 4) f.recent.length = 4;
  }

  /**
   * Weighted choice among the attacks that are ready and fit the distance. Attacks used lately are
   * unlikely, ones not shown yet are favoured, and two heavy attacks in a row call for a light one.
   */
  function choose(f: Fight, player: Entity, gap: number): KitEntry | null {
    const cooldowns = f.warden.combat?.cooldowns ?? {};
    const heavies = isHeavy(abilities.find(f.recent[0])) && isHeavy(abilities.find(f.recent[1]));
    let total = 0;
    let pick: KitEntry | null = null;
    for (const entry of f.info.kit) {
      if (entry.phase > f.phase || gap < entry.min || gap > entry.max || (cooldowns[entry.ability] ?? 0) > 0) continue;
      const heavy = isHeavy(abilities.find(entry.ability));
      // Behind its guard it only fends the player off.
      if (f.release && (heavy || entry.guard || entry.summon)) continue;
      if (entry.summon && livingHelpers(f) >= FIGHT.helperCap) continue;
      if (leavesRing(f, entry.ability, player)) continue;
      let w = entry.weight;
      if (entry.ability === f.recent[0]) w *= heavy ? 0.1 : 0.5;
      else if (entry.ability === f.recent[1]) w *= 0.5;
      if (!f.used.has(entry.ability)) w *= 2.5;
      if (heavies && !heavy) w *= 2;
      total += w;
      if (rng.next() * total < w) pick = entry;
    }
    return pick;
  }

  /** The attack that was running has ended: follow up, or rest. */
  function afterAttack(f: Fight, entry: KitEntry, player: Entity): void {
    const w = f.warden;
    if (entry.guard && !f.release && game.combat.hasStatus(w, 'shielded')) raiseGuard(f, entry.guard.release);
    if (f.repeats > 0 && !leavesRing(f, entry.ability, player)) {
      f.repeats--;
      // A repeat is one attack in several beats, so its own cooldown does not hold it up.
      if (w.combat) delete w.combat.cooldowns[entry.ability];
      if (use(f, entry.ability, player)) return;
    }
    f.current = null;
    f.repeats = 0;
    f.rest = entry.rest * (FIGHT.restMul[f.phase - 1] as number) * rng.range(0.85, 1.2) * (f.enraged ? 0.6 : 1);
    f.winded = entry.rest >= WINDED_REST ? f.rest * 0.75 : 0;
  }

  // ---------------------------------------------------------------- movement

  function move(f: Fight, player: Entity, gap: number, dt: number): void {
    const w = f.warden;
    const dx = player.pos.x - w.pos.x;
    const dz = player.pos.z - w.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    if (distXZ(w.pos, f.altar) > FIGHT.roam && distXZ(player.pos, f.altar) > FIGHT.roam - 1) {
      goTo(f, f.altar, true, dt);
      return;
    }
    const reach = f.info.kit[0]?.max ?? 3;
    if (f.winded > 0) {
      hold(world, w, f.ai, w.pos.y);
    } else if (gap > reach * 0.75) {
      if (!steer(world, w, f.ai, dx / d, dz / d, 1, gap > 5, w.pos.y, dt)) goTo(f, f.altar, false, dt);
      if (gap > 5 && w.intent) {
        w.intent.faceYaw = null;
        return;
      }
    } else if (f.rest > 0.3) {
      // In reach and not ready yet: prowl around the player.
      const side = f.ai.data.side as number;
      if (!steer(world, w, f.ai, (-dz / d) * side, (dx / d) * side, 0.45, false, w.pos.y, dt)) f.ai.data.side = -side;
    } else hold(world, w, f.ai, w.pos.y);
    faceTowards(w, player.pos.x, player.pos.z);
  }

  function goTo(f: Fight, to: Vec3, sprint: boolean, dt: number): void {
    const w = f.warden;
    const dx = to.x - w.pos.x;
    const dz = to.z - w.pos.z;
    const d = Math.hypot(dx, dz);
    if (w.intent) w.intent.faceYaw = null;
    if (d < 1.5) hold(world, w, f.ai, w.pos.y);
    else steer(world, w, f.ai, dx / d, dz / d, 1, sprint, w.pos.y, dt);
  }

  // ---------------------------------------------------------------- the fight, tick by tick

  function fighting(f: Fight, player: Entity, dt: number): void {
    const w = f.warden;
    const c = w.combat;
    const v = w.vitals;
    if (!c || !v) return;
    f.time += dt;
    const hp = v.hp / Math.max(1, getStat(w, 'maxHp'));
    if (f.phase < 3 && hp <= (FIGHT.phaseAt[f.phase - 1] as number)) {
      startPhase(f, (f.phase + 1) as 2 | 3);
      return;
    }

    if (c.stagger > 0) {
      if (!f.staggered) {
        if (f.release) breakGuard(f);
        else {
          f.staggered = true;
          game.combat.stagger(w, FIGHT.stagger);
          sfx('parry', w.pos, 0.7);
          events.emit('ui:toast', { text: `${f.info.name} staggers!`, kind: 'good', icon: 'stun' });
        }
        f.current = null;
        f.repeats = 0;
        f.rest = 0.5;
        f.winded = 0;
      }
      hold(world, w, f.ai, w.pos.y);
      return;
    }
    f.staggered = false;
    if (f.release) {
      if (!game.combat.hasStatus(w, 'shielded')) {
        breakGuard(f);
        return;
      }
      f.guard -= dt;
    }

    if (c.action) return;
    if (f.current) {
      afterAttack(f, f.current, player);
      if (c.action) return;
    }
    if (!f.enraged && f.time >= FIGHT.enrage) {
      enrage(f);
      f.rest = 1.2;
      f.winded = 1.2;
    }
    if (f.rest > 0) f.rest -= dt;
    if (f.winded > 0) f.winded -= dt;

    // Brought back when a charge carried it somewhere it cannot walk out of.
    const strayed = distXZ(w.pos, f.altar) > FIGHT.roam + 5 || w.pos.y < f.altar.y - 6;
    f.stray = strayed ? f.stray + dt : 0;
    if (f.stray > FIGHT.strayTime) {
      f.stray = 0;
      vfx('shadow_burst', w.pos, 3, f.info.color);
      game.physics.teleport(w, f.altar);
      vfx('shadow_burst', f.altar, 4, f.info.color);
    }

    // An unseen player gives it nothing to aim at.
    if (game.combat.hasStatus(player, 'stealth')) {
      hold(world, w, f.ai, w.pos.y);
      return;
    }

    if (f.rest <= 0) {
      if (f.release && f.guard <= 0) {
        const release = f.release;
        dropGuard(f);
        f.current = { ability: release, phase: 1, weight: 0, min: 0, max: 0, rest: 2.2 };
        f.repeats = 0;
        if (!use(f, release, player)) f.current = null;
        return;
      }
      if (f.perched > FIGHT.perchTime && use(f, REBUKE, player)) {
        f.perched = 0;
        f.rest = 0.8;
        return;
      }
      const gap = gapTo(w, player);
      const entry = choose(f, player, gap);
      if (entry) {
        startAttack(f, entry, player);
        return;
      }
    }
    if (tick % FIGHT.thinkTicks === 0) move(f, player, gapTo(w, player), dt * FIGHT.thinkTicks);
  }

  function gapTo(w: Entity, player: Entity): number {
    return Math.max(0, distXZ(w.pos, player.pos) - (w.body?.radius ?? 1) - (player.body?.radius ?? 0.35));
  }

  /** True once the player has given up on the ring. */
  function gone(f: Fight, player: Entity, dt: number): boolean {
    const d = distXZ(player.pos, f.altar);
    if (d > FIGHT.leashHard) return true;
    const out = d > FIGHT.leash || Math.abs(player.pos.y - f.altar.y) > FIGHT.leashHeight;
    if (out && f.away === 0) events.emit('ui:toast', { text: `Return to the ring, or ${f.info.name} will settle again.`, kind: 'warn', icon: 'alert' });
    f.away = out ? f.away + dt : 0;
    return f.away > FIGHT.leaveGrace;
  }

  function retiring(f: Fight, dt: number): void {
    const w = f.warden;
    if (w.combat) w.combat.iframes = 0.2;
    const max = getStat(w, 'maxHp');
    if (w.vitals) w.vitals.hp = Math.min(max, w.vitals.hp + max * 0.4 * dt);
    if (f.timer <= 0 || distXZ(w.pos, f.altar) < 2) vanish(f);
    else if (tick % FIGHT.thinkTicks === 0) goTo(f, f.altar, true, dt * FIGHT.thinkTicks);
  }

  function update(dt: number): void {
    const f = fight;
    if (!f) return;
    tick++;
    const w = f.warden;
    const player = game.player;
    if (w.removed || !w.vitals || w.vitals.hp <= 0) {
      // Gone without dying (cleared away, or left behind by a far teleport): the attempt is over.
      if (f.state !== 'retiring') endAttempt(f, 'left');
      vanish(f);
      return;
    }
    // A jump is a one-tick pulse.
    if (w.intent) w.intent.jump = false;
    if (f.timer > 0) f.timer -= dt;
    if (f.state === 'retiring') {
      retiring(f, dt);
      return;
    }
    if (!player?.vitals || player.vitals.hp <= 0) {
      endAttempt(f, 'died');
      return;
    }
    if (gone(f, player, dt)) {
      endAttempt(f, 'left');
      return;
    }
    if (tick % 60 === 0) clearWildlife(f);

    if (f.state === 'fighting') {
      const perched = player.pos.y > w.pos.y + (w.body?.height ?? 3) * 0.5 + 1 && player.body?.onGround !== false;
      f.perched = perched ? f.perched + dt : 0;
      fighting(f, player, dt);
      return;
    }
    hold(world, w, f.ai, w.pos.y);
    faceTowards(w, player.pos.x, player.pos.z);
    if (w.combat) w.combat.iframes = Math.max(w.combat.iframes, 0.1);
    if (f.timer > 0) return;
    if (f.state === 'arriving') arrive(f);
    else {
      f.state = 'fighting';
      f.rest = 0.5;
      f.winded = 0;
    }
  }

  return {
    get fight(): Fight | null {
      return fight;
    },
    begin,
    update,

    finish(): Fight | null {
      const f = fight;
      if (!f) return null;
      dismissHelpers(f);
      fight = null;
      return f;
    },

    reset(): void {
      fight = null;
    },

    onEntityAdded(e: Entity): void {
      const f = fight;
      if (!f || e.kind !== 'creature' || e === f.warden) return;
      const a = f.warden.combat?.action;
      if (!a || a.phase !== 'active' || !f.current?.summon || f.current.ability !== a.ability) return;
      f.helpers.push(e.id);
      // Called to a fight: no lying in wait, straight for the player.
      if (e.visual) e.visual.opacity = 1;
      if (e.ai && game.player) {
        e.ai.state = 'approach';
        e.ai.targetId = game.player.id;
      }
      if (e.combat && game.player) e.combat.targetId = game.player.id;
    },

    onAbilityFired(e: Entity, ability: string): void {
      // Combat's telegraph ends as the leap begins; keep the landing marked until it comes down.
      const a = e.combat?.action;
      if (!fight || e !== fight.warden || !a?.point) return;
      for (const fx of abilities.find(ability)?.effects ?? []) {
        if (fx.type !== 'leap' || !fx.landing) continue;
        const dx = a.point.x - e.pos.x;
        const dz = a.point.z - e.pos.z;
        const k = Math.min(1, fx.distance / (Math.hypot(dx, dz) || 1));
        vfx('telegraph_circle', { x: e.pos.x + dx * k, y: a.point.y, z: e.pos.z + dz * k }, fx.landing.radius, TELEGRAPH_HOSTILE, 2 * Math.sqrt((2 * fx.height) / GRAVITY));
      }
    },
  };
}
