import { GRAVITY, TICK_DT } from '../../core/constants';
import type { Entity } from '../../core/entity';
import { type Vec3, approachAngle, clamp, clamp01, forwardFromYaw, lerp, wrapAngle, yawFromDir } from '../../core/math';
import { abilities } from '../../content';
import { MOVE } from '../physics/tuning';
import { removeStatMods, setStatMods, spendMana, spendStamina } from '../stats/stats';
import { telegraphColor } from './area';
import {
  ALLY_RADIUS, ALL_TARGETS, type Area, type AreaHit, BURST_VFX, type Ctx, DTYPE_COLOR, type UseBlocker, canHitTarget, centerY, chestY, hasteMul,
  heightOf, levelOf, living, radiusOf, scaled, sortByDistance, statusBonus,
} from './shared';
import type { AbilityDef, AbilityEffect, ActionStep, ActiveAction, CombatApi, CombatComponent } from './types';

type Effect<T extends AbilityEffect['type']> = Extract<AbilityEffect, { type: T }>;

/** Seconds after an attack's recovery in which the next attack continues the chain. */
const COMBO_WINDOW = 0.65;
/** Creature attacks with at least this much windup show their shape on the ground. */
const TELEGRAPH_MIN_WINDUP = 0.4;
/** Seconds a fully charged attack can be held before it looses by itself. */
const CHARGE_HOLD = 3;
/** Seconds a held stance lasts when nothing is holding it. */
const HOLD_DEFAULT = 1.5;
/** Point of the action clip at which a held pose waits. */
const HOLD_POSE = 0.4;
/** Stat modifier source for the movement penalty of a held stance. */
const STANCE_SOURCE = 'status:stance';
const TURN_RATE = 14;
const DEFAULT_POISE = { melee: 25, projectile: 10, aoe: 15, dash: 20, landing: 60 } as const;
const MIN_ANIM = 0.25;
const BLINK_STEP = 0.5;
/** Blocks a blink climbs per step over rising ground. */
const BLINK_RISE = 1.05;
const LEAP_MIN = 0.5;
/** Gap left between a stopping dash and the enemy that stopped it. */
const CONTACT_GAP = 0.3;
/** Seconds into a leap before touching the ground counts as landing. */
const LEAP_LIFTOFF = 0.12;

/** The ability pipeline: windup, effects, follow-ups and recovery, driven entirely by AbilityDef data. */
export function installAbilities(ctx: Ctx): Pick<CombatApi, 'useAbility' | 'useAbilityAt' | 'canUseAbility' | 'releaseAbility' | 'cancelAction'> {
  const game = ctx.game;
  const world = game.world;
  const candidates: Entity[] = [];
  const hits: Entity[] = [];
  // Scratch: horizontal aim of the action being processed.
  let dirX = 0;
  let dirZ = -1;

  function flatAim(user: Entity, a: ActiveAction): void {
    const len = Math.hypot(a.aim.x, a.aim.z);
    if (len > 1e-4) {
      dirX = a.aim.x / len;
      dirZ = a.aim.z / len;
    } else {
      const f = forwardFromYaw(user.yaw);
      dirX = f.x;
      dirZ = f.z;
    }
  }

  const chargeMul = (def: AbilityDef, a: ActiveAction): number => (def.charge ? lerp(def.charge.minMul, def.charge.maxMul, a.charge) : 1);
  const teamOf = (user: Entity): CombatComponent['team'] => (user.combat ? user.combat.team : 'neutral');

  function moves(def: AbilityDef): boolean {
    for (const e of def.effects) if (e.type === 'dash' || e.type === 'leap') return true;
    return false;
  }

  function aimsAtGround(def: AbilityDef): boolean {
    for (const e of def.effects) if (e.type === 'leap' || (e.type === 'aoe' && e.at !== 'self')) return true;
    return false;
  }

  /** Abilities that go somewhere: the user turns to the aim for these. Mobile self-buffs leave the facing alone. */
  function directional(def: AbilityDef): boolean {
    if (!def.mobile || def.hold) return true;
    for (const e of def.effects) {
      if (e.type === 'melee' || e.type === 'projectile' || e.type === 'dash' || e.type === 'blink' || e.type === 'leap' || (e.type === 'aoe' && e.at !== 'self')) return true;
    }
    return false;
  }

  const silenced = (def: AbilityDef): boolean =>
    def.kind === 'active' || def.kind === 'ultimate' || def.kind === 'special' || (def.tags !== undefined && def.tags.includes('spell'));

  /** Seconds the active phase is expected to last, for the length of the action clip. */
  function activeTime(def: AbilityDef): number {
    let t = 0;
    for (const e of def.effects) {
      if (e.type === 'melee' || e.type === 'projectile') t = Math.max(t, (e.delay ?? 0) + (e.repeat ? (e.repeat.count - 1) * e.repeat.interval : 0));
      else if (e.type === 'dash') t = Math.max(t, e.duration);
      else if (e.type === 'leap') t = Math.max(t, 2 * Math.sqrt((2 * e.height) / GRAVITY));
      else if (e.type === 'aoe' && e.sequence !== undefined) t = Math.max(t, e.sequence * (e.strikes ?? e.maxTargets ?? 1));
    }
    return t;
  }

  // ---------------------------------------------------------------- starting

  ctx.useBlocker = (user: Entity, def: AbilityDef): UseBlocker | null => {
    const c = user.combat;
    if (!c || !living(user)) return 'disabled';
    if (c.stagger > 0 || c.action) return 'busy';
    if ((c.cooldowns[def.key] ?? 0) > 0) return 'cooldown';
    if (silenced(def) && ctx.flag(user, 'silence')) return 'disabled';
    if (moves(def) && ctx.flag(user, 'root')) return 'disabled';
    const v = user.vitals;
    if (v) {
      if (def.mpCost && v.mp < def.mpCost) return 'mana';
      if (def.staminaCost && v.stamina < def.staminaCost) return 'stamina';
    }
    return null;
  };

  /** Where an aimed area lands when the user gave no point: on the target, or at full range along the aim. */
  function defaultPoint(user: Entity, a: ActiveAction, range: number): Vec3 {
    const target = game.entities.get(a.targetId);
    if (target) return { x: target.pos.x, y: target.pos.y, z: target.pos.z };
    flatAim(user, a);
    return { x: user.pos.x + dirX * range, y: user.pos.y, z: user.pos.z + dirZ * range };
  }

  function telegraph(user: Entity, def: AbilityDef, a: ActiveAction, duration: number): void {
    flatAim(user, a);
    const color = telegraphColor(teamOf(user));
    const dir = { x: dirX, y: 0, z: dirZ };
    const at = { x: user.pos.x, y: user.pos.y + 0.05, z: user.pos.z };
    for (let i = 0; i < def.effects.length; i++) {
      const e = def.effects[i] as AbilityEffect;
      if (e.type === 'melee') {
        ctx.vfx({ name: 'telegraph_cone', pos: at, dir, radius: e.range + radiusOf(user), angle: e.arc, duration, color, entityId: user.id });
      } else if (e.type === 'projectile') {
        const length = Math.min(def.range, e.speed * (e.lifetime ?? def.range / e.speed), 16);
        ctx.vfx({ name: 'telegraph_line', pos: at, dir, radius: Math.max(0.3, e.radius ?? 0.2), length, duration, color });
      } else if (e.type === 'dash') {
        const back = e.distance < 0 ? -1 : 1;
        ctx.vfx({ name: 'telegraph_line', pos: at, dir: { x: dirX * back, y: 0, z: dirZ * back }, radius: (e.width ?? 1.2) * 0.5, length: Math.abs(e.distance), duration, color });
      } else if (e.type === 'aoe') {
        const area = areaOf(user, a, def, e);
        ctx.vfx({
          name: area.length > 0 ? 'telegraph_line' : 'telegraph_circle', pos: { x: area.x, y: area.y + 0.05, z: area.z },
          dir: { x: area.dirX, y: 0, z: area.dirZ }, radius: area.radius, length: area.length > 0 ? area.length : undefined, duration, color,
        });
      } else if (e.type === 'leap' && e.landing) {
        const land = leapTarget(user, a, e);
        ctx.vfx({ name: 'telegraph_circle', pos: { x: land.x, y: land.y + 0.05, z: land.z }, radius: e.landing.radius, duration, color });
      }
    }
  }

  ctx.startAbility = (user, def, aim, targetId, point, held): boolean => {
    const c = user.combat;
    if (!c || ctx.useBlocker(user, def) !== null) return false;
    if (def.mpCost) spendMana(user, def.mpCost);
    if (def.staminaCost) spendStamina(user, def.staminaCost);

    const a: ActiveAction = { ability: def.key, phase: 'windup', t: 0, aim: { x: aim.x, y: aim.y, z: aim.z }, targetId, hitIds: [], charge: 0 };
    const len = Math.hypot(aim.x, aim.y, aim.z);
    if (len > 1e-6) {
      a.aim.x /= len;
      a.aim.y /= len;
      a.aim.z /= len;
    } else a.aim = forwardFromYaw(user.yaw);
    if (held !== undefined) a.held = held;
    if (point) a.point = { x: point.x, y: point.y, z: point.z };
    // An enemy's aimed area is fixed here, so what its telegraph shows is what lands.
    else if (user.kind !== 'player' && aimsAtGround(def)) a.point = defaultPoint(user, a, def.range);
    c.action = a;

    const haste = hasteMul(user);
    if (user.visual) user.visual.action = { name: def.anim, t: 0, duration: Math.max(MIN_ANIM, (def.windup + def.recovery) / haste + activeTime(def)) };
    game.events.emit('combat:abilityStarted', { entity: user, ability: def.key });
    if (def.charge) ctx.sfx('bow_draw', user.pos, 0.6);
    if (user.kind !== 'player' && def.windup / haste >= TELEGRAPH_MIN_WINDUP) telegraph(user, def, a, def.windup / haste);
    return true;
  };

  function useAbility(user: Entity, abilityKey: string, aim: Vec3, targetId: number | null = null): boolean {
    const def = abilities.find(abilityKey);
    return def !== undefined && ctx.startAbility(user, def, aim, targetId, null, undefined);
  }

  function useAbilityAt(user: Entity, abilityKey: string, point: Vec3, targetId: number | null = null): boolean {
    const def = abilities.find(abilityKey);
    if (!def) return false;
    const aim = { x: point.x - user.pos.x, y: point.y - chestY(user), z: point.z - user.pos.z };
    return ctx.startAbility(user, def, aim, targetId, point, undefined);
  }

  // ---------------------------------------------------------------- ending

  /** End a lunge or leap where the user is, so no momentum carries it past the intended spot. */
  function halt(user: Entity): void {
    if (user.body) user.body.dashTime = 0;
    user.vel.x = 0;
    user.vel.z = 0;
  }

  function dropStance(user: Entity, c: CombatComponent, def: AbilityDef | undefined): void {
    if (!def || !def.hold) return;
    if (def.hold.block) c.blocking = false;
    if (def.hold.moveMul !== undefined) removeStatMods(user, STANCE_SOURCE);
  }

  ctx.endAction = (user: Entity): void => {
    const c = user.combat;
    const a = c?.action;
    if (!c || !a) return;
    const def = abilities.find(a.ability);
    if (a.phase === 'active') {
      dropStance(user, c, def);
      // A lunge or leap in progress stops where it is.
      if (user.body && a.steps && a.steps.length > 0) user.body.dashTime = 0;
    }
    c.action = null;
    if (user.visual && user.visual.action && def && user.visual.action.name === def.anim) user.visual.action = null;
  };

  // ---------------------------------------------------------------- effects

  function swing(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'melee'>): void {
    flatAim(user, a);
    const team = teamOf(user);
    const reach = e.range + radiusOf(user);
    const eye = { x: user.pos.x, y: chestY(user), z: user.pos.z };
    const to = { x: 0, y: 0, z: 0 };
    candidates.length = 0;
    hits.length = 0;
    game.entities.queryRadius(user.pos, reach + 6, undefined, candidates);
    for (let i = 0; i < candidates.length; i++) {
      const t = candidates[i] as Entity;
      if (!canHitTarget(user, team, t, a.targetId)) continue;
      const dx = t.pos.x - user.pos.x;
      const dz = t.pos.z - user.pos.z;
      const d = Math.hypot(dx, dz);
      const r = radiusOf(t);
      if (d - r > reach || t.pos.y > user.pos.y + heightOf(user) + 0.75 || t.pos.y + heightOf(t) < user.pos.y - 0.75) continue;
      // Wide bodies are hit when any part of them is inside the arc.
      if (d > r && Math.acos(clamp((dx * dirX + dz * dirZ) / d, -1, 1)) - Math.asin(r / d) > e.arc * 0.5) continue;
      to.x = t.pos.x;
      to.y = centerY(t);
      to.z = t.pos.z;
      if (!world.lineOfSight(eye, to)) continue;
      hits.push(t);
    }
    sortByDistance(hits, user.pos.x, user.pos.z);
    const amount = scaled(e.damage, user) * chargeMul(def, a);
    const struck = hits.slice(0, Math.min(hits.length, e.maxTargets ?? ALL_TARGETS));
    const aimX = dirX;
    const aimZ = dirZ;
    for (const t of struck) {
      const dx = t.pos.x - user.pos.x;
      const dz = t.pos.z - user.pos.z;
      const d = Math.hypot(dx, dz);
      ctx.api.dealDamage(user, t, {
        amount: amount * statusBonus(t, e.bonusVs), type: e.dtype ?? 'physical', knockback: e.knockback, poise: e.poise ?? DEFAULT_POISE.melee,
        dir: d > 1e-4 ? { x: dx / d, y: 0, z: dz / d } : { x: aimX, y: 0, z: aimZ }, ability: def.key, statuses: e.statuses, critBonus: e.critBonus,
      });
    }
  }

  /** Unit launch direction that carries a projectile from `from` to `to` under gravity (the flat arc). */
  function launchDir(from: Vec3, to: Vec3, speed: number, gravity: number): Vec3 {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const flat = Math.hypot(dx, dz);
    const len = Math.hypot(flat, dy);
    if (len < 1e-4) return { x: dirX, y: 0, z: dirZ };
    if (gravity <= 0 || flat < 1e-3) return { x: dx / len, y: dy / len, z: dz / len };
    const v2 = speed * speed;
    const disc = v2 * v2 - gravity * (gravity * flat * flat + 2 * dy * v2);
    // Out of reach: throw at 45 degrees for the longest carry.
    const tan = disc < 0 ? 1 : (v2 - Math.sqrt(disc)) / (gravity * flat);
    const cos = 1 / Math.sqrt(1 + tan * tan);
    return { x: (dx / flat) * cos, y: tan * cos, z: (dz / flat) * cos };
  }

  function shoot(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'projectile'>): void {
    flatAim(user, a);
    const mul = chargeMul(def, a);
    const speed = e.speed * (def.charge ? lerp(def.charge.speedMin ?? 1, def.charge.speedMax ?? 1, a.charge) : 1);
    const gravity = e.gravity ?? 0;
    const chest = { x: user.pos.x, y: chestY(user), z: user.pos.z };
    const reach = radiusOf(user) + 0.3;
    let origin = { x: chest.x + dirX * reach, y: chest.y, z: chest.z + dirZ * reach };
    if (!world.lineOfSight(chest, origin)) origin = chest;

    let dir = a.aim;
    const target = game.entities.get(a.targetId);
    if (a.point) dir = launchDir(origin, a.point, speed, gravity);
    else if (target && living(target)) {
      const tx = target.pos.x - user.pos.x;
      const tz = target.pos.z - user.pos.z;
      // A target still roughly where the user aimed is shot at directly; one that has moved well aside is missed.
      if (tx * dirX + tz * dirZ > 0.5 * Math.hypot(tx, tz)) dir = launchDir(origin, { x: target.pos.x, y: centerY(target), z: target.pos.z }, speed, gravity);
    }

    const count = Math.max(1, e.count ?? 1);
    const spread = e.spread ?? 0;
    const spec = {
      ability: def.key, visual: e.visual, damage: scaled(e.damage, user) * mul, dtype: e.dtype ?? 'physical', speed, gravity,
      radius: e.radius ?? 0.2, lifetime: e.lifetime ?? Math.max(0.3, def.range / speed), pierce: e.pierce ?? 0, knockback: e.knockback ?? 0,
      poise: e.poise ?? DEFAULT_POISE.projectile, homing: e.homing ?? 0, chain: e.chain ?? 0, critBonus: e.critBonus ?? 0, bonusVs: e.bonusVs,
      statuses: e.statuses, explode: e.explode ? { radius: e.explode.radius, damage: scaled(e.explode.damage, user) * mul } : undefined,
      targetId: a.targetId,
    };
    for (let i = 0; i < count; i++) {
      const turn = count > 1 ? spread * (i / (count - 1) - 0.5) : spread > 0 ? (game.rng.next() - 0.5) * spread : 0;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      ctx.spawnProjectile(user, origin, { x: dir.x * cos + dir.z * sin, y: dir.y, z: dir.z * cos - dir.x * sin }, spec);
    }
  }

  /** The area an 'aoe' effect covers for this action. */
  function areaOf(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'aoe'>): Area {
    flatAim(user, a);
    let x = user.pos.x;
    let y = user.pos.y;
    let z = user.pos.z;
    if (e.at !== 'self') {
      const target = e.at === 'target' ? game.entities.get(a.targetId) : undefined;
      const p = target ? target.pos : (a.point ?? defaultPoint(user, a, e.range ?? def.range));
      const range = e.range ?? def.range;
      let dx = p.x - x;
      let dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d > range) {
        dx *= range / d;
        dz *= range / d;
      }
      x += dx;
      z += dz;
      y = ctx.groundY(x, d > range ? y : p.y, z);
    }
    let ax = dirX;
    let az = dirZ;
    const length = e.length ?? 0;
    if (length > 0 && e.across) {
      // A wall: perpendicular to the aim and centred on the point.
      ax = -dirZ;
      az = dirX;
      x -= ax * length * 0.5;
      z -= az * length * 0.5;
    }
    return { x, y, z, radius: e.radius, length, dirX: ax, dirZ: az };
  }

  function areaHit(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'aoe'>): AreaHit {
    return {
      ability: def.key, affects: e.affects ?? (e.damage || !e.heal ? 'enemies' : 'allies'), damage: e.damage ? scaled(e.damage, user) * chargeMul(def, a) : 0,
      dtype: e.dtype ?? 'physical', dot: false, knockback: e.knockback ?? 0, lift: clamp01(e.lift ?? 0), poise: e.poise ?? DEFAULT_POISE.aoe,
      heal: e.heal ? scaled(e.heal, user) : 0, statuses: e.statuses, maxTargets: e.maxTargets ?? ALL_TARGETS, targetId: a.targetId, excludeId: null,
    };
  }

  function areaEffect(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'aoe'>, index: number): void {
    const area = areaOf(user, a, def, e);
    const hit = areaHit(user, a, def, e);
    const team = teamOf(user);
    if (e.sequence !== undefined) {
      const targets = ctx.collectArea(user, team, area, hit.affects, a.targetId);
      const n = Math.min(targets.length, hit.maxTargets);
      if (n === 0) return;
      const steps = a.steps ?? (a.steps = []);
      const total = e.strikes ?? n;
      for (let i = 0; i < total; i++) steps.push({ kind: 'strike', effect: index, at: i * e.sequence, targetId: (targets[i % n] as Entity).id });
      return;
    }
    const visual = e.visual ?? (hit.damage > 0 ? BURST_VFX[hit.dtype] : null);
    if (e.delay || e.duration) {
      ctx.addZone({
        ...area, ...hit, ownerId: user.id, team, delay: e.delay ?? 0, ttl: e.duration ?? 0, interval: e.interval ?? 0.5, timer: 0, visual,
      });
      return;
    }
    if (visual) {
      ctx.vfx({
        name: visual, pos: { x: area.x, y: area.y + 0.05, z: area.z }, dir: { x: area.dirX, y: 0, z: area.dirZ }, radius: area.radius,
        length: area.length > 0 ? area.length : undefined, color: DTYPE_COLOR[hit.dtype],
      });
    }
    ctx.resolveArea(user, team, area, hit);
  }

  /** One hit of a sequenced area: the user appears beside the target and strikes it. */
  function strike(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'aoe'>, step: ActionStep, order: number): void {
    const target = game.entities.get(step.targetId);
    if (!target || !living(target) || !e.damage) return;
    if (e.follow) {
      const gap = radiusOf(target) + radiusOf(user) + 0.3;
      const back = forwardFromYaw(target.yaw);
      // Behind the target first, then its other sides.
      for (let side = 0; side < 4; side++) {
        const sx = side === 0 ? -back.x : side === 1 ? back.z : side === 2 ? -back.z : back.x;
        const sz = side === 0 ? -back.z : side === 1 ? -back.x : side === 2 ? back.x : back.z;
        const spot = { x: target.pos.x + sx * gap, y: target.pos.y, z: target.pos.z + sz * gap };
        if (user.body && !game.physics.isBoxFree(spot, user.body.radius, user.body.height)) continue;
        game.physics.teleport(user, spot);
        break;
      }
    }
    const dx = target.pos.x - user.pos.x;
    const dz = target.pos.z - user.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) {
      a.aim.x = dx / d;
      a.aim.y = 0;
      a.aim.z = dz / d;
      user.yaw = yawFromDir(dx, dz);
    }
    if (user.visual) user.visual.action = { name: order % 2 === 0 ? 'slash1' : 'slash2', t: 0, duration: Math.max(MIN_ANIM, (e.sequence ?? 0) + 0.1) };
    const at = { x: target.pos.x, y: centerY(target), z: target.pos.z };
    ctx.sfx('swing_light', at, 0.7, 1 + 0.04 * (order % 3));
    ctx.vfx({ name: 'slash_arc', pos: at, dir: { x: a.aim.x, y: 0, z: a.aim.z }, color: DTYPE_COLOR[e.dtype ?? 'physical'] });
    ctx.api.dealDamage(user, target, {
      amount: scaled(e.damage, user) * chargeMul(def, a), type: e.dtype ?? 'physical', knockback: e.knockback, poise: e.poise ?? DEFAULT_POISE.aoe,
      ability: def.key, statuses: e.statuses,
    });
  }

  function dash(user: Entity, c: CombatComponent, a: ActiveAction, e: Effect<'dash'>, index: number): void {
    if (ctx.flag(user, 'root')) return;
    flatAim(user, a);
    const back = e.distance < 0 ? -1 : 1;
    const distance = Math.abs(e.distance);
    const duration = Math.max(1 / 60, e.duration);
    if (user.body) game.physics.dash(user, dirX * back, dirZ * back, distance / duration, duration);
    else {
      user.pos.x += dirX * back * distance;
      user.pos.z += dirZ * back * distance;
    }
    if (e.iframes) c.iframes = Math.max(c.iframes, e.iframes);
    (a.steps ?? (a.steps = [])).push({ kind: 'dash', effect: index, at: duration });
    ctx.vfx({ name: 'trail', pos: { x: user.pos.x, y: centerY(user), z: user.pos.z }, dir: { x: dirX * back, y: 0, z: dirZ * back }, length: distance, duration, entityId: user.id });
  }

  /** Damage whatever the dashing user is passing through, once per target. */
  function sweep(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'dash'>): void {
    if (!e.damage) return;
    const team = teamOf(user);
    const half = (e.width ?? 1.2) * 0.5 + radiusOf(user);
    candidates.length = 0;
    game.entities.queryRadius(user.pos, half + 6, undefined, candidates);
    const amount = scaled(e.damage, user) * chargeMul(def, a);
    for (let i = 0; i < candidates.length; i++) {
      const t = candidates[i] as Entity;
      if (a.hitIds.includes(t.id) || !canHitTarget(user, team, t, a.targetId)) continue;
      const limit = half + radiusOf(t);
      const dx = t.pos.x - user.pos.x;
      const dz = t.pos.z - user.pos.z;
      if (dx * dx + dz * dz > limit * limit || t.pos.y > user.pos.y + heightOf(user) || t.pos.y + heightOf(t) < user.pos.y) continue;
      a.hitIds.push(t.id);
      ctx.api.dealDamage(user, t, {
        amount, type: e.dtype ?? 'physical', knockback: e.knockback, poise: e.poise ?? DEFAULT_POISE.dash, ability: def.key, statuses: e.statuses,
      });
    }
  }

  /** True when an enemy stands right in the way of the dashing user. */
  function obstructed(user: Entity, a: ActiveAction, e: Effect<'dash'>): boolean {
    flatAim(user, a);
    const back = e.distance < 0 ? -1 : 1;
    const team = teamOf(user);
    // Far enough ahead that one tick of travel cannot carry the user past the contact point.
    const ahead = CONTACT_GAP + (Math.abs(e.distance) / Math.max(TICK_DT, e.duration)) * TICK_DT;
    candidates.length = 0;
    game.entities.queryRadius(user.pos, ahead + 6, undefined, candidates);
    for (let i = 0; i < candidates.length; i++) {
      const t = candidates[i] as Entity;
      if (!canHitTarget(user, team, t, a.targetId)) continue;
      if (t.pos.y > user.pos.y + heightOf(user) || t.pos.y + heightOf(t) < user.pos.y) continue;
      const dx = t.pos.x - user.pos.x;
      const dz = t.pos.z - user.pos.z;
      const along = (dx * dirX + dz * dirZ) * back;
      const reach = radiusOf(user) + radiusOf(t);
      if (along > 0 && along <= reach + ahead && Math.abs(dx * dirZ - dz * dirX) <= reach) return true;
    }
    return false;
  }

  function blink(user: Entity, a: ActiveAction, e: Effect<'blink'>): void {
    flatAim(user, a);
    const r = radiusOf(user);
    const h = heightOf(user);
    const spot = { x: user.pos.x, y: user.pos.y, z: user.pos.z };
    let best: Vec3 | null = null;
    for (let d = BLINK_STEP; d <= e.distance + 1e-6; d += BLINK_STEP) {
      spot.x = user.pos.x + dirX * d;
      spot.z = user.pos.z + dirZ * d;
      if (!game.physics.isBoxFree(spot, r, h)) {
        spot.y += BLINK_RISE;
        // Neither level nor one block up is open: a wall.
        if (!game.physics.isBoxFree(spot, r, h)) break;
      }
      best = { x: spot.x, y: spot.y, z: spot.z };
    }
    if (!best) return;
    const from = { x: user.pos.x, y: centerY(user), z: user.pos.z };
    ctx.vfx({ name: 'magic_ring', pos: from, color: DTYPE_COLOR.radiant });
    ctx.vfx({ name: 'beam', pos: from, dir: { x: dirX, y: 0, z: dirZ }, length: Math.hypot(best.x - from.x, best.z - from.z), duration: 0.2, color: DTYPE_COLOR.radiant });
    game.physics.teleport(user, best);
    ctx.vfx({ name: 'magic_ring', pos: { x: best.x, y: best.y + h * 0.5, z: best.z }, color: DTYPE_COLOR.radiant });
  }

  /** Entities on the user's side within `radius`, the user included. */
  function allies(user: Entity, radius: number): Entity[] {
    return ctx
      .collectArea(user, teamOf(user), { x: user.pos.x, y: user.pos.y, z: user.pos.z, radius, length: 0, dirX: 0, dirZ: 0 }, 'allies', null)
      .slice();
  }

  function statusEffect(user: Entity, a: ActiveAction, e: Effect<'status'>): void {
    if (e.target === 'self') ctx.api.applyStatus(user, user, e.status, e);
    else if (e.target === 'allies') for (const t of allies(user, e.radius ?? ALLY_RADIUS)) ctx.api.applyStatus(user, t, e.status, e);
    else {
      const target = game.entities.get(a.targetId);
      if (target && living(target)) ctx.api.applyStatus(user, target, e.status, e);
    }
  }

  function healEffect(user: Entity, e: Effect<'heal'>): void {
    const amount = scaled(e.amount, user);
    const targets = e.target === 'self' ? [user] : allies(user, e.radius ?? ALLY_RADIUS);
    for (const t of targets) {
      if (ctx.api.heal(user, t, amount) > 0) ctx.vfx({ name: 'heal', pos: { x: t.pos.x, y: centerY(t), z: t.pos.z }, entityId: t.id });
    }
  }

  function summon(user: Entity, e: Effect<'summon'>): void {
    const team = teamOf(user);
    const ownerId = user.creature?.ownerId ?? (user.kind === 'player' ? user.id : undefined);
    const gap = radiusOf(user) + 1.5;
    for (let i = 0; i < e.count; i++) {
      const angle = user.yaw + 2.4 * (i + 1);
      const x = user.pos.x + Math.cos(angle) * gap;
      const z = user.pos.z + Math.sin(angle) * gap;
      const pos = game.physics.findStandable(x, z, user.pos.y + 2) ?? user.pos;
      const made = game.spawner.spawnCreature(e.creature, pos, { level: levelOf(user), ownerId });
      if (!made) continue;
      if (made.combat) made.combat.team = team === 'player' ? 'friendly' : team;
      ctx.summoned(made, e.duration);
      ctx.vfx({ name: 'spawn_poof', pos: { x: made.pos.x, y: centerY(made), z: made.pos.z } });
    }
  }

  /** Where a leap comes down: the aimed point pulled in to the leap's reach, on the ground. */
  function leapTarget(user: Entity, a: ActiveAction, e: Effect<'leap'>): Vec3 {
    const p = a.point ?? defaultPoint(user, a, e.distance);
    flatAim(user, a);
    let dx = p.x - user.pos.x;
    let dz = p.z - user.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < LEAP_MIN) {
      dx = dirX * LEAP_MIN;
      dz = dirZ * LEAP_MIN;
    } else if (d > e.distance) {
      dx *= e.distance / d;
      dz *= e.distance / d;
    }
    const x = user.pos.x + dx;
    const z = user.pos.z + dz;
    return { x, y: ctx.groundY(x, Math.max(user.pos.y, p.y), z), z };
  }

  function leap(user: Entity, a: ActiveAction, e: Effect<'leap'>, index: number): void {
    const steps = a.steps ?? (a.steps = []);
    const body = user.body;
    const land = leapTarget(user, a, e);
    const g = GRAVITY * (body ? body.gravityScale : 0);
    if (!body || g <= 0 || ctx.flag(user, 'root')) {
      // Nothing to arc with: bodiless and flying users arrive at once, rooted ones slam where they stand.
      if (!ctx.flag(user, 'root')) game.physics.teleport(user, land);
      steps.push({ kind: 'land', effect: index, at: 0 });
      return;
    }
    const dx = land.x - user.pos.x;
    const dz = land.z - user.pos.z;
    const d = Math.hypot(dx, dz);
    const rise = clamp(land.y - user.pos.y, -12, 12);
    const vy = Math.sqrt(2 * g * Math.max(e.height, rise + 1));
    const time = (vy + Math.sqrt(Math.max(0, vy * vy - 2 * g * rise))) / g;
    // Air drag eats into the flight, so set off fast enough to still cover the distance.
    const drag = 0.5 * MOVE.airDrag * time * time;
    const speed = d >= drag ? (d + drag) / time : Math.sqrt(2 * MOVE.airDrag * d);
    const k = d > 1e-6 ? speed / d : 0;
    game.physics.applyImpulse(user, dx * k - user.vel.x, vy - user.vel.y, dz * k - user.vel.z);
    steps.push({ kind: 'land', effect: index, at: time + 0.5 });
  }

  function landing(user: Entity, a: ActiveAction, def: AbilityDef, e: Effect<'leap'>): void {
    halt(user);
    const hit = e.landing;
    if (!hit) return;
    const at = { x: user.pos.x, y: user.pos.y, z: user.pos.z };
    ctx.vfx({ name: 'dust', pos: at, radius: hit.radius, scale: 2 });
    ctx.sfx('land', at, 1, 0.7);
    ctx.resolveArea(user, teamOf(user), { x: at.x, y: at.y, z: at.z, radius: hit.radius, length: 0, dirX: 0, dirZ: 0 }, {
      ability: def.key, affects: 'enemies', damage: scaled(hit.damage, user) * chargeMul(def, a), dtype: 'physical', dot: false,
      knockback: hit.knockback ?? 0, lift: 0, poise: hit.poise ?? DEFAULT_POISE.landing, heal: 0, statuses: hit.statuses, maxTargets: ALL_TARGETS,
      targetId: a.targetId, excludeId: null,
    });
  }

  function runEffect(user: Entity, c: CombatComponent, a: ActiveAction, def: AbilityDef, e: AbilityEffect, index: number): void {
    switch (e.type) {
      case 'melee': swing(user, a, def, e); break;
      case 'projectile': shoot(user, a, def, e); break;
      case 'aoe': areaEffect(user, a, def, e, index); break;
      case 'dash': dash(user, c, a, e, index); break;
      case 'blink': blink(user, a, e); break;
      case 'status': statusEffect(user, a, e); break;
      case 'heal': healEffect(user, e); break;
      case 'summon': summon(user, e); break;
      case 'leap': leap(user, a, e, index); break;
    }
  }

  // ---------------------------------------------------------------- phases

  function fire(user: Entity, c: CombatComponent, a: ActiveAction, def: AbilityDef): void {
    const haste = hasteMul(user);
    a.phase = 'active';
    a.t = 0;
    if (def.cooldown > 0) c.cooldowns[def.key] = def.cooldown / haste;
    if (def.next) {
      c.combo++;
      c.comboTimer = def.recovery / haste + COMBO_WINDOW;
    } else if (def.kind === 'basic') {
      c.combo = 0;
      c.comboTimer = 0;
    }
    game.events.emit('combat:abilityFired', { entity: user, ability: def.key });
    flatAim(user, a);
    const at = { x: user.pos.x, y: chestY(user), z: user.pos.z };
    if (def.sfx) ctx.sfx(def.sfx, at, 0.8);
    if (def.vfx) ctx.vfx({ name: def.vfx, pos: at, dir: { x: dirX, y: 0, z: dirZ }, radius: def.range, entityId: user.id });
    if (def.hold) {
      if (def.hold.block) {
        c.blocking = true;
        c.blockTime = 0;
      }
      if (def.hold.moveMul !== undefined) setStatMods(user, STANCE_SOURCE, [{ stat: 'moveSpeed', pct: def.hold.moveMul - 1 }]);
    }
    for (let i = 0; i < def.effects.length; i++) {
      const e = def.effects[i] as AbilityEffect;
      const timed = e.type === 'melee' || e.type === 'projectile' ? e : null;
      const delay = timed?.delay ?? 0;
      if (delay > 0) (a.steps ?? (a.steps = [])).push({ kind: 'effect', effect: i, at: delay });
      else runEffect(user, c, a, def, e, i);
      // The user may have died or been staggered by a reaction to its own hit.
      if (c.action !== a) return;
      if (timed?.repeat) {
        const steps = a.steps ?? (a.steps = []);
        for (let n = 1; n < timed.repeat.count; n++) steps.push({ kind: 'effect', effect: i, at: delay + n * timed.repeat.interval });
      }
    }
  }

  /** Run the follow-ups that are due. Returns false when the action ended meanwhile. */
  function runSteps(user: Entity, c: CombatComponent, a: ActiveAction, def: AbilityDef, steps: ActionStep[]): boolean {
    for (let i = 0; i < steps.length; ) {
      const s = steps[i] as ActionStep;
      const e = def.effects[s.effect];
      let done = e === undefined;
      if (e !== undefined) {
        if (s.kind === 'dash' && e.type === 'dash') {
          sweep(user, a, def, e);
          done = a.t >= s.at || (user.body !== undefined && user.body.dashTime <= 0) || (e.stop === true && obstructed(user, a, e));
          if (done) halt(user);
        } else if (s.kind === 'land' && e.type === 'leap') {
          done = a.t >= s.at || !user.body || (a.t > LEAP_LIFTOFF && user.body.onGround);
          if (done) landing(user, a, def, e);
        } else if (a.t >= s.at) {
          done = true;
          if (s.kind === 'strike' && e.type === 'aoe') strike(user, a, def, e, s, Math.round(s.at / Math.max(1e-6, e.sequence ?? 1)));
          else if (s.kind === 'effect') runEffect(user, c, a, def, e, s.effect);
        }
      }
      if (c.action !== a) return false;
      if (done) steps.splice(steps.indexOf(s), 1);
      else i++;
    }
    return true;
  }

  function holdPose(user: Entity, def: AbilityDef): void {
    const clip = user.visual?.action;
    if (clip && clip.name === def.anim) clip.t = Math.min(clip.t, clip.duration * HOLD_POSE);
    else if (user.visual) user.visual.action = { name: def.anim, t: 0, duration: Math.max(MIN_ANIM, def.windup + def.recovery + 0.3) };
  }

  ctx.updateAction = (user: Entity, c: CombatComponent, a: ActiveAction, dt: number): void => {
    const def = abilities.find(a.ability);
    if (!def) {
      c.action = null;
      return;
    }
    const haste = hasteMul(user);
    a.t += dt;
    if (def.invulnerable) c.iframes = Math.max(c.iframes, dt * 2);

    // Face the aim, and stand still unless the ability allows moving.
    if ((a.aim.x !== 0 || a.aim.z !== 0) && directional(def)) {
      const yaw = yawFromDir(a.aim.x, a.aim.z);
      if (user.intent) user.intent.faceYaw = yaw;
      else user.yaw = wrapAngle(approachAngle(user.yaw, yaw, TURN_RATE * dt));
    }
    if (!def.mobile && user.intent) {
      user.intent.x = 0;
      user.intent.z = 0;
    }

    if (a.phase === 'windup') {
      const windup = def.windup / haste;
      if (def.charge) {
        const full = Math.max(windup + 1e-3, def.charge.time / haste);
        a.charge = clamp01((a.t - windup) / (full - windup));
        const waiting = a.held === true ? a.t < full + CHARGE_HOLD : a.held === undefined ? a.t < full : a.t < windup;
        if (waiting) {
          holdPose(user, def);
          return;
        }
      } else if (a.t < windup) return;
      fire(user, c, a, def);
      if (c.action !== a) return;
    }

    if (a.phase === 'active') {
      if (a.steps && a.steps.length > 0 && !runSteps(user, c, a, def, a.steps)) return;
      let holding = false;
      if (def.hold) {
        holding = a.held === true || (a.held === undefined && a.t < (def.hold.duration ?? HOLD_DEFAULT));
        if (holding) holdPose(user, def);
      }
      if (holding || (a.steps && a.steps.length > 0)) return;
      dropStance(user, c, def);
      a.phase = 'recovery';
      a.t = 0;
      a.steps = undefined;
      return;
    }

    if (a.phase === 'recovery' && a.t >= def.recovery / haste) c.action = null;
  };

  return {
    useAbility,
    useAbilityAt,
    canUseAbility(user: Entity, abilityKey: string): boolean {
      const def = abilities.find(abilityKey);
      return def !== undefined && ctx.useBlocker(user, def) === null;
    },
    releaseAbility(user: Entity): void {
      const a = user.combat?.action;
      if (a) a.held = false;
    },
    cancelAction(user: Entity): void {
      ctx.endAction(user);
    },
  };
}
