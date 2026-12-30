import type { Entity } from '../../core/entity';
import { statuses } from '../../content';
import { STAT_DEFAULTS, getStat, removeStatMods, setStatMods } from '../stats/stats';
import type { StatMod } from '../stats/types';
import { type Ctx, RANK_CONTROL, type StatusFlag, centerY, hostileTeams, living, rankOf } from './shared';
import type { AbilityKind, CombatApi, CombatComponent, StatusApply, StatusDef, StatusInstance } from './types';

/** Opacity of a stealthed entity: the player's own side stays readable, enemies all but vanish. */
const STEALTH_OPACITY_OWN = 0.35;
const STEALTH_OPACITY_ENEMY = 0.12;

const modSource = (key: string): string => `status:${key}`;
const hasFlag = (def: StatusDef, flag: StatusFlag): boolean => def.flags !== undefined && def.flags.includes(flag);

function scaledMods(mods: StatMod[], stacks: number): StatMod[] {
  if (stacks === 1) return mods;
  return mods.map((m) => ({ stat: m.stat, add: m.add === undefined ? undefined : m.add * stacks, pct: m.pct === undefined ? undefined : m.pct * stacks }));
}

/** Status effects: stacking, durations, periodic ticks, stat modifiers and behaviour flags. */
export function installStatuses(ctx: Ctx): Pick<CombatApi, 'applyStatus' | 'removeStatus' | 'hasStatus'> {
  const game = ctx.game;

  function find(c: CombatComponent, key: string): number {
    const list = c.statuses;
    for (let i = 0; i < list.length; i++) if ((list[i] as StatusInstance).key === key) return i;
    return -1;
  }

  /** Remove the instance at `index` and undo everything it did. */
  function drop(target: Entity, c: CombatComponent, index: number): void {
    const inst = c.statuses[index] as StatusInstance;
    c.statuses.splice(index, 1);
    removeStatMods(target, modSource(inst.key));
    const def = statuses.find(inst.key);
    if (def && hasFlag(def, 'stealth') && target.visual && living(target)) target.visual.opacity = 1;
    game.events.emit('combat:status', { target, key: inst.key, applied: false });
  }

  /** Enemies that were after `target` lose track of it. */
  function dropPursuers(target: Entity, team: CombatComponent['team']): void {
    for (const e of game.entities.all()) {
      const c = e.combat;
      if (!c || e.removed || !hostileTeams(c.team, team)) continue;
      if (c.targetId === target.id) c.targetId = null;
      if (e.ai && e.ai.targetId === target.id) e.ai.targetId = null;
    }
  }

  function tick(target: Entity, inst: StatusInstance, def: StatusDef): void {
    const t = def.tick;
    if (!t) return;
    const source = game.entities.get(inst.sourceId) ?? null;
    if (t.damage) {
      const amount = (t.damage.base + (t.damage.power ?? 0) * inst.power) * inst.stacks;
      ctx.api.dealDamage(source, target, { amount, type: t.dtype ?? 'physical', dot: true, canCrit: false, ability: `status:${def.key}` });
    }
    if (t.heal && living(target)) ctx.api.heal(source, target, (t.heal.base + (t.heal.power ?? 0) * inst.power) * inst.stacks);
  }

  function applyStatus(source: Entity | null, target: Entity, key: string, opts?: { duration?: number; stacks?: number }): boolean {
    const def = statuses.find(key);
    const c = target.combat;
    if (!def || !c || !living(target)) return false;
    if (def.kind === 'debuff' && (c.iframes > 0 || ctx.flag(target, 'invulnerable'))) return false;
    let duration = opts?.duration ?? def.duration;
    const control = hasFlag(def, 'stun') || hasFlag(def, 'frozen');
    if (control || hasFlag(def, 'root')) {
      duration *= RANK_CONTROL[rankOf(target)];
      if (duration <= 0) return false;
    }
    for (let i = 0; i < c.statuses.length; i++) {
      const other = statuses.find((c.statuses[i] as StatusInstance).key);
      if (other?.blocks && other.blocks.includes(key)) return false;
    }

    const add = Math.max(1, Math.floor(opts?.stacks ?? 1));
    const power = source ? getStat(source, 'power') : (STAT_DEFAULTS.power as number);
    const index = find(c, key);
    let inst: StatusInstance;
    const fresh = index < 0;
    if (fresh) {
      inst = { key, t: duration, stacks: Math.min(def.maxStacks, add), sourceId: source ? source.id : null, power, tickTimer: def.tick ? def.tick.interval : 0 };
      c.statuses.push(inst);
    } else {
      inst = c.statuses[index] as StatusInstance;
      inst.stacks = Math.min(def.maxStacks, inst.stacks + add);
      inst.t = Math.max(inst.t, duration);
      inst.power = Math.max(inst.power, power);
      if (source) inst.sourceId = source.id;
    }

    if (def.convert && inst.stacks >= def.convert.stacks) {
      drop(target, c, find(c, key));
      return applyStatus(source, target, def.convert.into);
    }
    if (def.removes) for (const other of def.removes) removeStatus(target, other);
    if (def.mods && def.mods.length) setStatMods(target, modSource(key), scaledMods(def.mods, inst.stacks));
    if (hasFlag(def, 'shielded')) inst.value = (def.absorb ?? 0) * getStat(target, 'maxHp');
    if (control) {
      // The per-tick update keeps the bearer staggered for as long as the status lasts.
      ctx.endAction(target);
      c.stagger = Math.max(c.stagger, 0.05);
      if (target.visual && hasFlag(def, 'stun')) target.visual.action = { name: 'hurt', t: 0, duration: Math.min(0.5, duration) };
    }
    if (hasFlag(def, 'stealth')) {
      if (target.visual) target.visual.opacity = c.team === 'hostile' ? STEALTH_OPACITY_ENEMY : STEALTH_OPACITY_OWN;
      dropPursuers(target, c.team);
    }

    game.events.emit('combat:status', { target, key, applied: true });
    if (fresh) {
      if (target === game.player) ctx.sfx(def.kind === 'buff' ? 'buff' : 'debuff', target.pos, 0.5);
      if (def.vfx) ctx.vfx({ name: def.vfx, pos: { x: target.pos.x, y: centerY(target), z: target.pos.z }, entityId: target.id, duration: Math.min(duration, 1.5) });
    }
    return true;
  }

  function removeStatus(target: Entity, key: string): void {
    const c = target.combat;
    if (!c) return;
    const index = find(c, key);
    if (index >= 0) drop(target, c, index);
  }

  ctx.flag = (e: Entity, flag: StatusFlag): boolean => {
    const list = e.combat?.statuses;
    if (!list || list.length === 0) return false;
    for (let i = 0; i < list.length; i++) {
      const def = statuses.find((list[i] as StatusInstance).key);
      if (def && hasFlag(def, flag)) return true;
    }
    return false;
  };

  ctx.updateStatuses = (e: Entity, c: CombatComponent, dt: number): void => {
    const list = c.statuses;
    let controlled = false;
    let rooted = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const inst = list[i] as StatusInstance;
      const def = statuses.find(inst.key);
      if (!def) {
        list.splice(i, 1);
        continue;
      }
      inst.t -= dt;
      if (def.tick) {
        inst.tickTimer -= dt;
        if (inst.tickTimer <= 0) {
          inst.tickTimer += def.tick.interval;
          tick(e, inst, def);
          // The tick may have killed the bearer (which clears the list) or removed this status.
          if (!living(e)) return;
          if (list[i] !== inst) continue;
        }
      }
      if (inst.t <= 0) {
        drop(e, c, i);
        continue;
      }
      if (def.flags) {
        if (hasFlag(def, 'stun') || hasFlag(def, 'frozen')) controlled = true;
        if (hasFlag(def, 'root')) rooted = true;
      }
    }
    // Held a little past the tick so the stagger ends just after the status does.
    if (controlled) c.stagger = Math.max(c.stagger, dt * 1.5);
    if (rooted || controlled) {
      if (e.intent) {
        e.intent.x = 0;
        e.intent.z = 0;
        e.intent.jump = false;
      }
      if (e.body) e.body.dashTime = 0;
    }
  };

  ctx.clearStatuses = (e: Entity): void => {
    const c = e.combat;
    if (!c) return;
    for (let i = c.statuses.length - 1; i >= 0; i--) drop(e, c, i);
  };

  ctx.nextHitCrit = false;
  ctx.takeNextHit = (source: Entity): number => {
    ctx.nextHitCrit = false;
    const c = source.combat;
    if (!c || c.statuses.length === 0) return 1;
    let mul = 1;
    for (let i = c.statuses.length - 1; i >= 0; i--) {
      const def = statuses.find((c.statuses[i] as StatusInstance).key);
      if (!def || !def.nextHit) continue;
      mul *= def.nextHit.damageMul ?? 1;
      if (def.nextHit.crit) ctx.nextHitCrit = true;
      drop(source, c, i);
    }
    return mul;
  };

  ctx.applyList = (source: Entity | null, target: Entity, list: StatusApply[] | undefined): void => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const s = list[i] as StatusApply;
      if (s.chance !== undefined && s.chance < 1 && !game.rng.chance(s.chance)) continue;
      applyStatus(source, target, s.key, s);
    }
  };

  ctx.applyOnHit = (source: Entity, target: Entity, kind: AbilityKind | undefined): void => {
    const list = source.combat?.statuses;
    if (!list || list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      const on = statuses.find((list[i] as StatusInstance).key)?.onHit;
      if (on && (!on.kinds || (kind !== undefined && on.kinds.includes(kind)))) ctx.applyList(source, target, on.statuses);
    }
  };

  ctx.absorb = (target: Entity, amount: number): number => {
    const c = target.combat;
    if (!c || c.statuses.length === 0) return amount;
    for (let i = c.statuses.length - 1; i >= 0 && amount > 0; i--) {
      const inst = c.statuses[i] as StatusInstance;
      if (inst.value === undefined) continue;
      const soaked = Math.min(inst.value, amount);
      inst.value -= soaked;
      amount -= soaked;
      if (inst.value <= 0) drop(target, c, i);
    }
    return amount;
  };

  return {
    applyStatus,
    removeStatus,
    hasStatus(target: Entity, key: string): boolean {
      return target.combat !== undefined && find(target.combat, key) >= 0;
    },
  };
}
