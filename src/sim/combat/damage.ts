import type { Entity } from '../../core/entity';
import { clamp, forwardFromYaw } from '../../core/math';
import { abilities } from '../../content';
import { RANK_MUL, armorReduction, resistReduction } from '../balance';
import { getStat, removeStatModsByPrefix } from '../stats/stats';
import {
  BACKSTAB_DOT, BLOCK_BASE, BLOCK_CAP, BLOCK_STAMINA_FLAT, BLOCK_STAMINA_PER_HP, type Ctx, DTYPE_COLOR, FRONTAL_DOT, GUARD_BREAK_STAGGER,
  HIT_FLASH, HP_REGEN_DELAY, PARRY_STAGGER, PARRY_WINDOW, POISE_MAX, STAGGER_TIME, THORNS_RANGE, centerY, knockbackScale, levelOf, living,
  rankOf, typePower,
} from './shared';
import type { CombatApi, DamageResult, DamageSpec } from './types';

const NO_HIT: Readonly<DamageResult> = Object.freeze({ dealt: 0, crit: false, killed: false, blocked: false, evaded: true });
/** Share of knockback that still pushes a guarding target. */
const BLOCKED_KNOCKBACK = 0.3;
/** Upward part of an ordinary knockback, as a fraction of its speed. */
const KNOCKBACK_LIFT = 0.3;
/** Mitigation above which a hit sounds like it struck armour. */
const ARMOR_SOUND = 0.3;

/** Damage, healing and death. */
export function installDamage(ctx: Ctx): Pick<CombatApi, 'dealDamage' | 'heal' | 'kill' | 'stagger'> {
  const game = ctx.game;

  /** Dot product of the target's facing with the horizontal direction (dx, dz) pointing away from it. */
  function facingDot(target: Entity, dx: number, dz: number): number {
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return 1;
    const f = forwardFromYaw(target.yaw);
    return (f.x * dx + f.z * dz) / len;
  }

  function stagger(target: Entity, seconds: number): void {
    const c = target.combat;
    if (!c || !living(target) || seconds <= 0) return;
    ctx.endAction(target);
    c.stagger = Math.max(c.stagger, seconds);
    c.poise = POISE_MAX;
    if (target.visual) target.visual.action = { name: 'hurt', t: 0, duration: Math.min(seconds, STAGGER_TIME) };
  }

  function knockback(target: Entity, source: Entity | null, spec: DamageSpec, speed: number): void {
    const k = speed * knockbackScale(target);
    if (k <= 0.05) return;
    let dx = 0;
    let dy = KNOCKBACK_LIFT;
    let dz = 0;
    if (spec.dir) {
      dx = spec.dir.x;
      dz = spec.dir.z;
      if (spec.dir.y !== 0) dy = spec.dir.y;
    } else if (source) {
      const len = Math.hypot(target.pos.x - source.pos.x, target.pos.z - source.pos.z);
      if (len > 1e-6) {
        dx = (target.pos.x - source.pos.x) / len;
        dz = (target.pos.z - source.pos.z) / len;
      }
    }
    game.physics.applyImpulse(target, dx * k, dy * k, dz * k);
  }

  function dealDamage(source: Entity | null, target: Entity, spec: DamageSpec): DamageResult {
    const v = target.vitals;
    if (!v || v.hp <= 0 || target.removed) return NO_HIT;
    const c = target.combat;
    const direct = !spec.dot;
    if (c && ((direct && c.iframes > 0) || ctx.flag(target, 'invulnerable'))) {
      if (direct) game.events.emit('combat:evade', { entity: target });
      return NO_HIT;
    }

    let amount = Math.max(0, spec.amount);
    let crit = false;
    if (source) {
      amount *= 1 + typePower(source, spec.type);
      if (spec.dot) amount *= 1 + getStat(source, 'dotPower');
      else {
        const opener = ctx.takeNextHit(source);
        if (spec.canCrit !== false && (ctx.nextHitCrit || game.rng.chance(getStat(source, 'critChance') + (spec.critBonus ?? 0)))) {
          crit = true;
          amount *= Math.max(1, getStat(source, 'critDamage'));
        }
        if (source !== target && facingDot(target, source.pos.x - target.pos.x, source.pos.z - target.pos.z) < BACKSTAB_DOT) amount *= 1 + getStat(source, 'backstab');
        amount *= opener;
      }
    }
    amount *= Math.max(0, 1 + getStat(target, 'damageTaken'));

    let mitigation = 0;
    if (spec.type !== 'true') {
      const level = levelOf(source ?? target);
      mitigation = spec.type === 'physical' ? armorReduction(getStat(target, 'armor'), level) : resistReduction(getStat(target, 'resist'), level);
      amount *= 1 - mitigation;
    }

    let blocked = false;
    if (direct && c && c.blocking && source) {
      // The hit comes from where the knockback points away from, or else from the attacker itself.
      const fromX = spec.dir && (spec.dir.x !== 0 || spec.dir.z !== 0) ? -spec.dir.x : source.pos.x - target.pos.x;
      const fromZ = spec.dir && (spec.dir.x !== 0 || spec.dir.z !== 0) ? -spec.dir.z : source.pos.z - target.pos.z;
      if (facingDot(target, fromX, fromZ) >= FRONTAL_DOT) {
        blocked = true;
        const at = { x: target.pos.x, y: centerY(target), z: target.pos.z };
        if ((c.blockTime ?? 0) <= PARRY_WINDOW) {
          c.combatTimer = 0;
          ctx.sfx('parry', at, 1);
          ctx.vfx({ name: 'hit_spark', pos: at, scale: 1.4 });
          const near = Math.hypot(source.pos.x - target.pos.x, source.pos.z - target.pos.z) <= THORNS_RANGE + 1;
          if (near && source.combat) {
            source.combat.combatTimer = 0;
            if (rankOf(source) === 'boss') source.combat.poise -= POISE_MAX * 0.34;
            if (rankOf(source) !== 'boss' || source.combat.poise <= 0) stagger(source, PARRY_STAGGER);
          }
          game.events.emit('combat:damage', { source, target, amount: 0, crit: false, dtype: spec.type, killed: false, blocked: true, dot: false, ability: spec.ability });
          return { dealt: 0, crit: false, killed: false, blocked: true, evaded: false };
        }
        const cost = BLOCK_STAMINA_FLAT + (BLOCK_STAMINA_PER_HP * amount) / Math.max(1, getStat(target, 'maxHp'));
        if (v.stamina >= cost) {
          v.stamina -= cost;
          v.staminaDelay = Math.max(v.staminaDelay, 0.8);
          // Classes set blockPower outright; anything without a base value guards at BLOCK_BASE plus its bonuses.
          const power = getStat(target, 'blockPower') + (target.stats && target.stats.base.blockPower !== undefined ? 0 : BLOCK_BASE);
          amount *= 1 - clamp(power, 0, BLOCK_CAP);
          ctx.sfx('block', at, 0.9);
        } else {
          // Out of stamina: the guard breaks and the hit lands in full.
          blocked = false;
          v.stamina = 0;
          v.staminaDelay = Math.max(v.staminaDelay, 1.2);
          ctx.sfx('block', at, 1, 0.7);
          stagger(target, GUARD_BREAK_STAGGER);
        }
      }
    }

    let dealt = amount > 0 ? Math.max(1, Math.round(amount)) : 0;
    if (dealt > 0) dealt = Math.round(ctx.absorb(target, dealt));
    dealt = Math.min(v.hp, dealt);
    v.hp -= dealt;
    v.hpDelay = Math.max(v.hpDelay, HP_REGEN_DELAY);
    const killed = v.hp <= 0;

    if (c) {
      c.combatTimer = 0;
      if (source) c.lastHitBy = source.id;
    }
    if (source && source.combat && source !== target) source.combat.combatTimer = 0;

    if (direct) {
      const at = { x: target.pos.x, y: centerY(target), z: target.pos.z };
      if (target.visual && dealt > 0) target.visual.flash = HIT_FLASH;
      if (!blocked) ctx.sfx(crit ? 'hit_crit' : mitigation >= ARMOR_SOUND ? 'hit_armor' : 'hit_flesh', at, crit ? 1 : 0.8);
      ctx.vfx({ name: crit ? 'hit_crit' : 'hit_spark', pos: at, color: DTYPE_COLOR[spec.type], scale: crit ? 1.4 : 1 });
      if (target === game.player && dealt > 0) ctx.sfx('hurt', at, 0.7);
      if (c && dealt > 0 && ctx.flag(target, 'stealth')) ctx.api.removeStatus(target, 'stealth');

      if (!killed) {
        if (spec.knockback) knockback(target, source, spec, blocked ? spec.knockback * BLOCKED_KNOCKBACK : spec.knockback);
        if (!blocked) {
          if (c && spec.poise && c.stagger <= 0) {
            const power = source ? 1 + getStat(source, 'poisePower') : 1;
            c.poise -= (spec.poise * power * Math.max(0, 1 - getStat(target, 'stability'))) / RANK_MUL[rankOf(target)].poise;
            if (c.poise <= 0) stagger(target, STAGGER_TIME);
          }
          ctx.applyList(source, target, spec.statuses);
          if (source) ctx.applyOnHit(source, target, spec.ability ? abilities.find(spec.ability)?.kind : undefined);
        }
      }
      if (source && source !== target && dealt > 0) {
        const steal = getStat(source, 'lifesteal');
        if (steal > 0 && living(source)) heal(source, source, dealt * steal);
        const thorns = getStat(target, 'thorns');
        if (thorns > 0 && living(source) && Math.hypot(source.pos.x - target.pos.x, source.pos.z - target.pos.z) <= THORNS_RANGE) {
          dealDamage(target, source, { amount: dealt * thorns, type: 'physical', dot: true, canCrit: false, ability: 'thorns' });
        }
      }
    }

    game.events.emit('combat:damage', { source, target, amount: dealt, crit, dtype: spec.type, killed, blocked, dot: !direct, ability: spec.ability });
    if (killed) kill(target, source);
    return { dealt, crit, killed, blocked, evaded: false };
  }

  function heal(source: Entity | null, target: Entity, amount: number): number {
    const v = target.vitals;
    if (!v || v.hp <= 0 || target.removed || amount <= 0) return 0;
    const bonus = source ? 1 + getStat(source, 'healPower') : 1;
    const healed = Math.min(getStat(target, 'maxHp') - v.hp, amount * bonus);
    if (healed <= 0) return 0;
    v.hp += healed;
    game.events.emit('combat:heal', { source, target, amount: healed });
    return healed;
  }

  function kill(target: Entity, killer: Entity | null = null): void {
    const c = target.combat;
    if (target.removed || (c && c.deadTime !== undefined)) return;
    if (target.vitals) target.vitals.hp = 0;
    // Kill credit for a pet's kill goes to its owner.
    const credit = killer && killer.creature && killer.creature.ownerId != null ? (game.entities.get(killer.creature.ownerId) ?? killer) : killer;
    if (c) {
      ctx.endAction(target);
      ctx.clearStatuses(target);
      c.deadTime = 0;
      c.stagger = 0;
      c.iframes = 0;
      c.targetId = null;
      c.combo = 0;
      c.comboTimer = 0;
    }
    removeStatModsByPrefix(target, 'status:');
    if (target.intent) {
      target.intent.x = 0;
      target.intent.z = 0;
      target.intent.jump = false;
      target.intent.sprint = false;
    }
    if (target.visual) {
      target.visual.locomotion = 'dead';
      target.visual.action = null;
      target.visual.flash = 0;
    }
    ctx.sfx(target.kind === 'player' ? 'death' : 'creature_death', target.pos, 0.9);
    game.events.emit('combat:death', { entity: target, killer: credit });
    if (target.kind === 'player') game.events.emit('player:died', { player: target, killer: credit });
    else if (!c) game.entities.remove(target);
  }

  return { dealDamage, heal, kill, stagger };
}
