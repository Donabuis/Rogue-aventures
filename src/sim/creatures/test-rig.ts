import { TICK_DT } from '../../core/constants';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Vec3 } from '../../core/math';
import { abilities } from '../../content';
import { FLOOR, createArena } from '../physics/test-world';
import type { CreatureRank } from './types';

/**
 * Test support for creature behaviour. The rig runs only the systems creatures depend on (AI,
 * movement, vitals, and the ambient spawner on request) and replaces `game.combat.useAbility` with a
 * recorder that mimics the parts of combat the AI relies on: cooldowns start, and `combat.action`
 * stays set for the ability's windup and recovery.
 */
export interface AbilityCall {
  user: Entity;
  key: string;
  aim: Vec3;
  targetId: number | null;
  /** Centre distance on the XZ plane between user and target when the ability was requested. */
  dist: number;
  /** How squarely the aim pointed at the target on the XZ plane: 1 is dead on. */
  onTarget: number;
  /** Surface-to-surface gap. */
  gap: number;
  /** AI state of the user when it asked. */
  state: string;
  time: number;
}

export interface Rig {
  game: Game;
  player: Entity;
  calls: AbilityCall[];
  /** Requests made while the user was already acting or staggered: the AI must never make one. */
  violations: AbilityCall[];
  /** Entities the recorder treats as stealthed. */
  stealthed: Set<number>;
  spawn(key: string, x: number, z: number, opts?: { level?: number; rank?: CreatureRank; y?: number; ownerId?: number }): Entity;
  step(seconds: number, each?: (tick: number) => void): void;
}

export interface RigOptions {
  seed?: number;
  /** Also run the ambient spawner. */
  ambient?: boolean;
  /** Where the player starts. Default: the middle of the arena. */
  at?: Vec3;
}

/** Record ability requests on any game, and run the action timers combat would run. */
export function recordAbilities(game: Game): Pick<Rig, 'calls' | 'violations' | 'stealthed'> & { tickActions(dt: number): void } {
  const calls: AbilityCall[] = [];
  const violations: AbilityCall[] = [];
  const stealthed = new Set<number>();
  /** Seconds left of each running action, by user id. */
  const acting = new Map<number, number>();

  game.combat.useAbility = (user, key, aim, targetId = null): boolean => {
    const def = abilities.find(key);
    const c = user.combat;
    const target = game.entities.get(targetId);
    const dist = target ? Math.hypot(target.pos.x - user.pos.x, target.pos.z - user.pos.z) : 0;
    const flat = Math.hypot(aim.x, aim.z) * dist;
    const call: AbilityCall = {
      user, key, aim: { ...aim }, targetId, dist,
      onTarget: target && flat > 1e-6 ? (aim.x * (target.pos.x - user.pos.x) + aim.z * (target.pos.z - user.pos.z)) / flat : 1,
      gap: Math.max(0, dist - (user.body?.radius ?? 0) - (target?.body?.radius ?? 0)),
      state: user.ai?.state ?? '', time: game.time.elapsed,
    };
    if (!def || !c) return false;
    if (c.action || c.stagger > 0) {
      violations.push(call);
      return false;
    }
    if ((c.cooldowns[key] ?? 0) > 0) return false;
    calls.push(call);
    c.cooldowns[key] = def.cooldown;
    c.action = { ability: key, phase: 'windup', t: 0, aim: { ...aim }, targetId, hitIds: [], charge: 0 };
    acting.set(user.id, def.windup + def.recovery);
    return true;
  };
  game.combat.hasStatus = (target, key): boolean => key === 'stealth' && stealthed.has(target.id);

  function tickActions(dt: number): void {
    const list = game.entities.all();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Entity;
      const c = e.combat;
      if (!c) continue;
      for (const k in c.cooldowns) if ((c.cooldowns[k] as number) > 0) c.cooldowns[k] = (c.cooldowns[k] as number) - dt;
      if (c.stagger > 0) c.stagger = Math.max(0, c.stagger - dt);
      if (!c.action) continue;
      // Like combat: a non-mobile action roots its user.
      if (e.intent) e.intent.x = e.intent.z = 0;
      const left = (acting.get(e.id) ?? 0) - dt;
      if (left <= 0) {
        c.action = null;
        acting.delete(e.id);
      } else acting.set(e.id, left);
    }
  }

  return { calls, violations, stealthed, tickActions };
}

/** A flat arena with a player in the middle and nothing else alive. */
export function createRig(opts: RigOptions = {}): Rig {
  const game = createArena(opts.seed ?? 7);
  const at = opts.at ?? { x: 0.5, y: FLOOR, z: 0.5 };
  const player = game.spawnPlayer({ name: 'Tester', classKey: 'vanguard' }, at);
  const rec = recordAbilities(game);
  const names = opts.ambient ? ['ai', 'physics', 'spawner', 'vitals'] : ['ai', 'physics', 'vitals'];
  const systems = names.map((n) => {
    const s = game.getSystem(n);
    if (!s) throw new Error(`system "${n}" is not installed`);
    return s;
  });

  return {
    game, player, calls: rec.calls, violations: rec.violations, stealthed: rec.stealthed,
    spawn(key, x, z, o = {}): Entity {
      const e = game.spawner.spawnCreature(key, { x, y: o.y ?? FLOOR, z }, { level: o.level ?? 1, rank: o.rank, ownerId: o.ownerId });
      if (!e) throw new Error(`could not spawn "${key}"`);
      return e;
    },
    step(seconds, each): void {
      const ticks = Math.round(seconds / TICK_DT);
      for (let i = 0; i < ticks; i++) {
        game.entities.beginTick(TICK_DT);
        (systems[0] as (typeof systems)[number]).update(TICK_DT);
        rec.tickActions(TICK_DT);
        for (let s = 1; s < systems.length; s++) (systems[s] as (typeof systems)[number]).update(TICK_DT);
        game.entities.endTick();
        game.time.tick++;
        game.time.elapsed += TICK_DT;
        each?.(i);
      }
    },
  };
}

export const distXZ = (a: Entity, b: Entity): number => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
