import type { Entity } from '../../core/entity';
import { type Area, type AreaHit, type Ctx, DTYPE_COLOR, type Zone, alliedTeams, canHitTarget, centerY, heightOf, living, radiusOf, sortByDistance } from './shared';
import type { Team } from './types';

/** Height above an area's ground from which line of sight to its targets is checked. */
const AREA_EYE = 1.2;
const DOWN = { x: 0, y: -1, z: 0 };

export const TELEGRAPH_HOSTILE = 0xff4a3a;
export const TELEGRAPH_FRIENDLY = 0x6cc8ff;
export const telegraphColor = (team: Team): number => (team === 'hostile' ? TELEGRAPH_HOSTILE : TELEGRAPH_FRIENDLY);

/** Areas of effect: who is inside, what happens to them, and the zones that are delayed or linger. */
export function installAreas(ctx: Ctx): { zones: Zone[] } {
  const game = ctx.game;
  const zones: Zone[] = [];
  const found: Entity[] = [];
  const candidates: Entity[] = [];
  // The closest point of the current area to the entity last tested by `inside`.
  let nearX = 0;
  let nearZ = 0;

  function inside(area: Area, e: Entity): boolean {
    const reach = Math.max(2.5, Math.min(area.radius, 5));
    if (e.pos.y > area.y + reach || e.pos.y + heightOf(e) < area.y - reach) return false;
    nearX = area.x;
    nearZ = area.z;
    if (area.length > 0) {
      const along = Math.min(area.length, Math.max(0, (e.pos.x - area.x) * area.dirX + (e.pos.z - area.z) * area.dirZ));
      nearX += area.dirX * along;
      nearZ += area.dirZ * along;
    }
    const limit = area.radius + radiusOf(e);
    return (e.pos.x - nearX) ** 2 + (e.pos.z - nearZ) ** 2 <= limit * limit;
  }

  ctx.collectArea = (source, team, area, affects, targetId): Entity[] => {
    found.length = 0;
    candidates.length = 0;
    const half = area.length * 0.5;
    const centre = { x: area.x + area.dirX * half, y: area.y, z: area.z + area.dirZ * half };
    game.entities.queryRadius(centre, half + area.radius + 6, undefined, candidates);
    const eye = { x: 0, y: area.y + AREA_EYE, z: 0 };
    const to = { x: 0, y: 0, z: 0 };
    const bx = Math.floor(area.x);
    const bz = Math.floor(area.z);
    // Under a low ceiling the usual vantage point is inside a block: look from just above the ground instead.
    if (game.world.isSolid(bx, Math.floor(eye.y), bz)) eye.y = area.y + 0.05;
    for (let i = 0; i < candidates.length; i++) {
      const e = candidates[i] as Entity;
      if (affects === 'enemies') {
        if (!canHitTarget(source, team, e, targetId)) continue;
      } else if (!living(e) || !e.combat || (affects === 'allies' ? e !== source && !alliedTeams(team, e.combat.team) : e === source)) continue;
      if (!inside(area, e)) continue;
      eye.x = nearX;
      eye.z = nearZ;
      to.x = e.pos.x;
      to.y = centerY(e);
      to.z = e.pos.z;
      if (e !== source && !game.world.lineOfSight(eye, to)) continue;
      found.push(e);
    }
    return sortByDistance(found, area.x, area.z);
  };

  ctx.resolveArea = (source: Entity | null, team: Team, area: Area, hit: AreaHit): number => {
    const all = ctx.collectArea(source, team, area, hit.affects, hit.targetId);
    // Copied: damage can trigger reactions that collect another area.
    const targets = all.slice(0, Math.min(all.length, hit.maxTargets));
    let affected = 0;
    for (const t of targets) {
      if (!living(t) || t.id === hit.excludeId) continue;
      if (hit.dot && t.combat && t.combat.iframes > 0) continue;
      affected++;
      if (hit.damage > 0) {
        inside(area, t);
        let dx = t.pos.x - nearX;
        let dz = t.pos.z - nearZ;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          dx /= len;
          dz /= len;
        } else {
          dx = area.dirX;
          dz = area.dirZ;
        }
        const flat = 1 - hit.lift;
        const res = ctx.api.dealDamage(source, t, {
          amount: hit.damage, type: hit.dtype, ability: hit.ability, dot: hit.dot, canCrit: !hit.dot, knockback: hit.knockback,
          dir: { x: dx * flat, y: hit.lift, z: dz * flat }, poise: hit.poise, statuses: hit.dot ? undefined : hit.statuses,
        });
        if (hit.dot && !res.evaded && living(t)) ctx.applyList(source, t, hit.statuses);
      } else ctx.applyList(source, t, hit.statuses);
      if (hit.heal > 0) ctx.api.heal(source, t, hit.heal);
    }
    return affected;
  };

  ctx.groundY = (x: number, y: number, z: number): number => {
    const hit = game.world.raycast({ x, y: y + 2.5, z }, DOWN, 18, 'solid');
    if (!hit) return y;
    let top = hit.y + 1;
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    for (let i = 0; i < 6 && game.world.isSolid(bx, top, bz); i++) top++;
    return top;
  };

  function cue(zone: Zone, name: string, duration: number | undefined, color: number): void {
    ctx.vfx({
      name, pos: { x: zone.x, y: zone.y + 0.05, z: zone.z }, dir: { x: zone.dirX, y: 0, z: zone.dirZ }, radius: zone.radius,
      length: zone.length > 0 ? zone.length : undefined, duration, color,
    });
  }

  function burst(zone: Zone): void {
    const source = game.entities.get(zone.ownerId) ?? null;
    ctx.resolveArea(source, zone.team, zone, zone);
  }

  ctx.addZone = (zone: Zone): void => {
    zones.push(zone);
    if (zone.delay > 0) cue(zone, zone.length > 0 ? 'telegraph_line' : 'telegraph_circle', zone.delay, telegraphColor(zone.team));
  };

  ctx.updateZones = (dt: number): void => {
    for (let i = zones.length - 1; i >= 0; i--) {
      const zone = zones[i] as Zone;
      if (zone.delay >= 0) {
        zone.delay -= dt;
        if (zone.delay > 0) continue;
        // Started: -1 marks the delay as over, so the opening burst happens exactly once.
        zone.delay = -1;
        zone.dot = zone.ttl > 0;
        if (zone.visual) cue(zone, zone.visual, zone.ttl > 0 ? zone.ttl : undefined, DTYPE_COLOR[zone.dtype]);
        if (zone.ttl <= 0 && zone.damage > 0) ctx.sfx('explosion', zone, 1);
        burst(zone);
        zone.timer = zone.interval;
      } else {
        zone.ttl -= dt;
        zone.timer -= dt;
        // No burst in the closing moments: a 6 s zone on a 0.75 s interval bursts 8 times, not 9.
        if (zone.timer <= 0 && zone.ttl > zone.interval * 0.5) {
          zone.timer += zone.interval;
          burst(zone);
        }
      }
      if (zone.ttl <= 0) zones.splice(i, 1);
    }
  };

  return { zones };
}
