import type { Entity } from '../../core/entity';
import { type Vec3, clamp, yawFromDir } from '../../core/math';
import { ALL_TARGETS, BURST_VFX, type Ctx, DTYPE_COLOR, type ProjectileSpec, canHitTarget, centerY, heightOf, living, radiusOf, statusBonus } from './shared';
import type { ProjectileComponent } from './types';

/** Turn rate a chaining projectile uses to reach its next target. */
const CHAIN_HOMING = 24;

/** Projectiles: plain entities without a physics body that combat flies, collides and resolves itself. */
export function installProjectiles(ctx: Ctx): void {
  const game = ctx.game;
  const world = game.world;
  const candidates: Entity[] = [];
  const mid = { x: 0, y: 0, z: 0 };

  ctx.spawnProjectile = (owner: Entity, origin: Vec3, dir: Vec3, spec: ProjectileSpec): Entity =>
    game.entities.create('projectile', spec.ability, origin, {
      name: spec.ability,
      yaw: yawFromDir(dir.x, dir.z),
      pitch: Math.asin(clamp(dir.y, -1, 1)),
      vel: { x: dir.x * spec.speed, y: dir.y * spec.speed, z: dir.z * spec.speed },
      projectile: {
        ownerId: owner.id, team: owner.combat ? owner.combat.team : 'neutral', ability: spec.ability, damage: spec.damage, dtype: spec.dtype,
        radius: spec.radius, ttl: spec.lifetime, pierce: spec.pierce, knockback: spec.knockback, hitIds: [], statuses: spec.statuses,
        explode: spec.explode, homing: spec.homing, targetId: spec.targetId, gravity: spec.gravity, poise: spec.poise,
        critBonus: spec.critBonus, bonusVs: spec.bonusVs, chain: spec.chain,
      },
      visual: {
        model: spec.visual, scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null,
        attachment: null,
      },
    });

  function explode(e: Entity, p: ProjectileComponent, owner: Entity | null, excludeId: number | null): void {
    const blast = p.explode;
    if (!blast) return;
    const at = { x: e.pos.x, y: e.pos.y, z: e.pos.z };
    ctx.vfx({ name: BURST_VFX[p.dtype], pos: at, radius: blast.radius, color: DTYPE_COLOR[p.dtype] });
    ctx.sfx('explosion', at, 0.9);
    ctx.resolveArea(owner, p.team, { x: at.x, y: at.y, z: at.z, radius: blast.radius, length: 0, dirX: 0, dirZ: 0 }, {
      ability: p.ability, affects: 'enemies', damage: blast.damage, dtype: p.dtype, dot: false, knockback: p.knockback, lift: 0,
      poise: p.poise ?? 0, heal: 0, statuses: p.statuses, maxTargets: ALL_TARGETS, targetId: p.targetId, excludeId,
    });
  }

  /** Point the projectile at the nearest enemy it has not hit yet within its chain radius. False when there is none. */
  function chain(e: Entity, p: ProjectileComponent, owner: Entity | null, from: Entity, speed: number): boolean {
    const range = p.chain ?? 0;
    const origin = { x: from.pos.x, y: centerY(from), z: from.pos.z };
    let next: Entity | null = null;
    let best = Infinity;
    candidates.length = 0;
    game.entities.queryRadius(origin, range + 2, undefined, candidates);
    const to = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i] as Entity;
      if (p.hitIds.includes(c.id) || !canHitTarget(owner, p.team, c, null)) continue;
      to.x = c.pos.x;
      to.y = centerY(c);
      to.z = c.pos.z;
      const d = Math.hypot(to.x - origin.x, to.y - origin.y, to.z - origin.z);
      if (d > range || d >= best || !world.lineOfSight(origin, to)) continue;
      best = d;
      next = c;
    }
    if (!next) return false;
    const tx = next.pos.x - origin.x;
    const ty = centerY(next) - origin.y;
    const tz = next.pos.z - origin.z;
    const len = Math.max(1e-6, Math.hypot(tx, ty, tz));
    e.pos.x = origin.x;
    e.pos.y = origin.y;
    e.pos.z = origin.z;
    e.vel.x = (tx / len) * speed;
    e.vel.y = (ty / len) * speed;
    e.vel.z = (tz / len) * speed;
    p.targetId = next.id;
    p.homing = Math.max(p.homing, CHAIN_HOMING);
    p.ttl = Math.max(p.ttl, range / speed + 0.15);
    ctx.vfx({ name: 'beam', pos: origin, dir: { x: tx / len, y: ty / len, z: tz / len }, length: len, color: DTYPE_COLOR[p.dtype], duration: 0.2 });
    return true;
  }

  /** Resolve a hit on `target`. Returns true when the projectile is spent. */
  function hit(e: Entity, p: ProjectileComponent, target: Entity, dirX: number, dirZ: number, speed: number): boolean {
    p.hitIds.push(target.id);
    const owner = game.entities.get(p.ownerId) ?? null;
    const flat = Math.hypot(dirX, dirZ);
    const res = ctx.api.dealDamage(owner, target, {
      amount: p.damage * statusBonus(target, p.bonusVs), type: p.dtype, knockback: p.knockback, poise: p.poise, ability: p.ability,
      dir: flat > 1e-6 ? { x: dirX / flat, y: 0, z: dirZ / flat } : undefined, statuses: p.explode ? undefined : p.statuses, critBonus: p.critBonus,
    });
    // A dodged projectile flies on through.
    if (res.evaded) return false;
    if (p.dtype === 'physical') ctx.sfx('arrow_hit', e.pos, 0.6);
    if (p.explode) {
      explode(e, p, owner, target.id);
      return true;
    }
    if (res.blocked || p.pierce <= 0) return true;
    p.pierce--;
    return p.chain !== undefined && p.chain > 0 && !chain(e, p, owner, target, speed);
  }

  function steer(e: Entity, p: ProjectileComponent, dt: number): void {
    const target = game.entities.get(p.targetId);
    if (!target || !living(target)) {
      p.targetId = null;
      return;
    }
    const vel = e.vel;
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    let tx = target.pos.x - e.pos.x;
    let ty = centerY(target) - e.pos.y;
    let tz = target.pos.z - e.pos.z;
    const len = Math.hypot(tx, ty, tz);
    if (speed < 1e-6 || len < 1e-6) return;
    tx /= len;
    ty /= len;
    tz /= len;
    const cx = vel.x / speed;
    const cy = vel.y / speed;
    const cz = vel.z / speed;
    const angle = Math.acos(clamp(cx * tx + cy * ty + cz * tz, -1, 1));
    const k = angle <= p.homing * dt ? 1 : (p.homing * dt) / angle;
    const nx = cx + (tx - cx) * k;
    const ny = cy + (ty - cy) * k;
    const nz = cz + (tz - cz) * k;
    const n = Math.max(1e-6, Math.hypot(nx, ny, nz));
    vel.x = (nx / n) * speed;
    vel.y = (ny / n) * speed;
    vel.z = (nz / n) * speed;
  }

  ctx.updateProjectile = (e: Entity, p: ProjectileComponent, dt: number): void => {
    const pos = e.pos;
    const vel = e.vel;
    p.ttl -= dt;
    if (p.ttl <= 0 || !world.isLoaded(pos.x, pos.z)) {
      game.entities.remove(e);
      return;
    }
    if (p.homing > 0 && p.targetId !== null) steer(e, p, dt);
    if (p.gravity) vel.y -= p.gravity * dt;
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    if (speed < 1e-6) {
      game.entities.remove(e);
      return;
    }
    const dx = vel.x / speed;
    const dy = vel.y / speed;
    const dz = vel.z / speed;
    const step = speed * dt;
    const wall = world.raycast(pos, vel, step, 'solid');
    const reach = wall ? wall.dist : step;

    // The nearest hittable body the step passes through.
    mid.x = pos.x + dx * reach * 0.5;
    mid.y = pos.y + dy * reach * 0.5;
    mid.z = pos.z + dz * reach * 0.5;
    candidates.length = 0;
    game.entities.queryRadius(mid, reach * 0.5 + p.radius + 4, undefined, candidates);
    const owner = game.entities.get(p.ownerId) ?? null;
    const flatSq = dx * dx + dz * dz;
    let target: Entity | null = null;
    let at = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i] as Entity;
      if (c === owner || p.hitIds.includes(c.id) || !canHitTarget(owner, p.team, c, p.targetId)) continue;
      // Distance along the step at which the projectile passes closest to the body's axis.
      const raw = flatSq > 1e-6 ? ((c.pos.x - pos.x) * dx + (c.pos.z - pos.z) * dz) / flatSq : (centerY(c) - pos.y) * dy;
      const s = clamp(raw, 0, reach);
      const limit = radiusOf(c) + p.radius;
      const px = pos.x + dx * s - c.pos.x;
      const pz = pos.z + dz * s - c.pos.z;
      const py = pos.y + dy * s;
      if (px * px + pz * pz > limit * limit || py < c.pos.y - p.radius || py > c.pos.y + heightOf(c) + p.radius) continue;
      if (s < at) {
        at = s;
        target = c;
      }
    }

    // Stop just short of a wall, so an explosion there is centred in open air.
    const travel = target ? at : wall ? Math.max(0, reach - 0.05) : reach;
    pos.x += dx * travel;
    pos.y += dy * travel;
    pos.z += dz * travel;
    e.yaw = yawFromDir(dx, dz);
    e.pitch = Math.asin(clamp(dy, -1, 1));
    if (target) {
      if (hit(e, p, target, dx, dz, speed)) game.entities.remove(e);
    } else if (wall) {
      if (p.explode) explode(e, p, owner, null);
      else {
        if (p.dtype === 'physical') ctx.sfx('arrow_hit', pos, 0.5);
        ctx.vfx({ name: 'hit_puff', pos: { x: pos.x, y: pos.y, z: pos.z }, color: DTYPE_COLOR[p.dtype] });
      }
      game.entities.remove(e);
    }
  };
}
