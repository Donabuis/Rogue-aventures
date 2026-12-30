import type { Entity } from '../../core/entity';
import type { VfxCue } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { Vec3 } from '../../core/math';
import { getStat, removeStatModsByPrefix } from '../stats/stats';
import { installAbilities } from './ability';
import { installAreas } from './area';
import { installDamage } from './damage';
import { installInput } from './input';
import { installProjectiles } from './projectile';
import {
  CORPSE_FADE, CORPSE_TIME, CUE_RANGE, type Ctx, DEATH_GOLD_LOSS, IN_COMBAT_TIME, POISE_MAX, POISE_REFILL, RESPAWN_IFRAMES, type Zone, canHitTarget,
  centerY, chestY, hostileTeams, living, sortByDistance,
} from './shared';
import { installStatuses } from './status';
import type { CombatApi, CombatComponent } from './types';

interface Summon {
  id: number;
  ttl: number;
}

interface CombatSave {
  zones: Zone[];
  summons: Summon[];
}

/**
 * Combat: damage and healing, the ability pipeline, status effects, projectiles, lingering areas,
 * the local player's attack input, and death and respawn. Everything it does is driven by the
 * AbilityDef and StatusDef data in the content registries.
 */
export function createCombatSystem(game: Game): System & CombatApi {
  const ctx = { game } as Ctx;
  const summons: Summon[] = [];

  /** Cues far from the local player are dropped; without a player (headless runs) everything is emitted. */
  const audible = (pos: Vec3): boolean => {
    const p = game.player;
    if (!p) return true;
    const dx = pos.x - p.pos.x;
    const dz = pos.z - p.pos.z;
    return dx * dx + dz * dz <= CUE_RANGE * CUE_RANGE;
  };
  ctx.sfx = (name: string, pos: Vec3, volume = 1, pitch = 1): void => {
    if (audible(pos)) game.events.emit('sfx', { name, pos: { x: pos.x, y: pos.y, z: pos.z }, volume, pitch });
  };
  ctx.vfx = (cue: VfxCue): void => {
    if (audible(cue.pos)) game.events.emit('vfx', cue);
  };
  ctx.summoned = (e: Entity, duration: number): void => {
    summons.push({ id: e.id, ttl: duration });
  };

  const statusApi = installStatuses(ctx);
  const damageApi = installDamage(ctx);
  const { zones } = installAreas(ctx);
  installProjectiles(ctx);
  const abilityApi = installAbilities(ctx);
  const input = installInput(ctx);
  const found: Entity[] = [];

  function isHostile(a: Entity, b: Entity): boolean {
    return a !== b && a.combat !== undefined && b.combat !== undefined && hostileTeams(a.combat.team, b.combat.team);
  }

  /** Fade a dead creature out and remove it. A dead player stays until respawned; anything healed back is alive again. */
  function corpse(e: Entity, c: CombatComponent, dt: number): void {
    if (e.vitals && e.vitals.hp > 0) {
      c.deadTime = undefined;
      if (e.visual) e.visual.opacity = 1;
      return;
    }
    if (e.kind === 'player') return;
    c.deadTime = (c.deadTime ?? 0) + dt;
    if (e.visual) e.visual.opacity = Math.min(1, Math.max(0, (CORPSE_TIME - c.deadTime) / CORPSE_FADE));
    if (c.deadTime >= CORPSE_TIME) game.entities.remove(e);
  }

  function updateSummons(dt: number): void {
    for (let i = summons.length - 1; i >= 0; i--) {
      const s = summons[i] as Summon;
      s.ttl -= dt;
      const e = game.entities.get(s.id);
      if (e && living(e) && s.ttl > 0) continue;
      summons.splice(i, 1);
      if (!e || !living(e)) continue;
      ctx.vfx({ name: 'death_poof', pos: { x: e.pos.x, y: centerY(e), z: e.pos.z } });
      game.entities.remove(e);
    }
  }

  const api: System & CombatApi = {
    name: 'combat',
    ...statusApi,
    ...damageApi,
    ...abilityApi,

    update(dt: number): void {
      input.update(dt);
      const list = game.entities.all();
      // Entities created during the loop (projectiles) are appended and get their first step this tick.
      for (let i = 0; i < list.length; i++) {
        const e = list[i] as Entity;
        if (e.removed) continue;
        if (e.projectile) {
          ctx.updateProjectile(e, e.projectile, dt);
          continue;
        }
        const c = e.combat;
        if (!c) continue;
        if (c.deadTime !== undefined) {
          corpse(e, c, dt);
          continue;
        }
        if (e.vitals && e.vitals.hp <= 0) {
          // Health was taken away without going through dealDamage (a fall, a script).
          api.kill(e, game.entities.get(c.lastHitBy) ?? null);
          continue;
        }
        if (c.iframes > 0) c.iframes = Math.max(0, c.iframes - dt);
        if (c.stagger > 0) c.stagger = Math.max(0, c.stagger - dt);
        c.combatTimer += dt;
        if (c.comboTimer > 0) {
          c.comboTimer -= dt;
          if (c.comboTimer <= 0) {
            c.comboTimer = 0;
            c.combo = 0;
          }
        }
        if (c.blocking) c.blockTime = (c.blockTime ?? 0) + dt;
        else if (c.blockTime) c.blockTime = 0;
        if (c.poise < POISE_MAX && c.combatTimer >= IN_COMBAT_TIME) c.poise = Math.min(POISE_MAX, c.poise + POISE_REFILL * dt);
        const cooldowns = c.cooldowns;
        for (const key in cooldowns) {
          const left = (cooldowns[key] as number) - dt;
          if (left > 0) cooldowns[key] = left;
          else delete cooldowns[key];
        }
        if (c.statuses.length > 0) {
          ctx.updateStatuses(e, c, dt);
          if (c.deadTime !== undefined) continue;
        }
        if (c.targetId !== null) {
          const target = game.entities.get(c.targetId);
          if (target && ctx.flag(target, 'stealth')) c.targetId = null;
        }
        if (c.action) ctx.updateAction(e, c, c.action, dt);
      }
      ctx.updateZones(dt);
      if (summons.length > 0) updateSummons(dt);
    },

    isHostile,

    canHit(attacker: Entity, target: Entity, targetId: number | null = null): boolean {
      return canHitTarget(attacker, attacker.combat ? attacker.combat.team : 'neutral', target, targetId);
    },

    findTargets(e: Entity, radius: number, opts?: { los?: boolean }): Entity[] {
      found.length = 0;
      game.entities.queryRadius(e.pos, radius, undefined, found);
      const out: Entity[] = [];
      const eye = { x: e.pos.x, y: chestY(e), z: e.pos.z };
      for (let i = 0; i < found.length; i++) {
        const o = found[i] as Entity;
        if (!living(o) || !isHostile(e, o) || ctx.flag(o, 'stealth')) continue;
        if (opts?.los && !game.world.lineOfSight(eye, { x: o.pos.x, y: centerY(o), z: o.pos.z })) continue;
        out.push(o);
      }
      return sortByDistance(out, e.pos.x, e.pos.z);
    },

    inCombat: (e: Entity): boolean => e.combat !== undefined && e.combat.combatTimer < IN_COMBAT_TIME,

    respawnPlayer(player: Entity): void {
      const pc = player.player;
      const v = player.vitals;
      const c = player.combat;
      if (!pc || !v || v.hp > 0 || pc.hardcore) return;
      const inv = player.inventory;
      const lost = inv ? Math.floor(inv.gold * DEATH_GOLD_LOSS) : 0;
      if (inv && lost > 0) {
        inv.gold -= lost;
        game.events.emit('inventory:changed', { entity: player });
        game.events.emit('ui:toast', { text: `Lost ${lost} gold`, kind: 'bad', icon: 'coin' });
      }
      if (c) {
        ctx.endAction(player);
        ctx.clearStatuses(player);
        c.deadTime = undefined;
        c.iframes = RESPAWN_IFRAMES;
        c.stagger = 0;
        c.poise = POISE_MAX;
        c.blocking = false;
        c.combatTimer = 999;
        c.combo = 0;
        c.comboTimer = 0;
        c.targetId = null;
        c.lastHitBy = null;
      }
      removeStatModsByPrefix(player, 'status:');
      v.hp = getStat(player, 'maxHp');
      v.mp = getStat(player, 'maxMp');
      v.stamina = getStat(player, 'maxStamina');
      v.hpDelay = v.mpDelay = v.staminaDelay = 0;
      if (player.visual) {
        player.visual.opacity = 1;
        player.visual.action = null;
        player.visual.flash = 0;
        player.visual.locomotion = 'idle';
      }
      game.physics.teleport(player, pc.respawn ?? game.world.generator.findSpawn());
      ctx.sfx('respawn', player.pos, 0.9);
      game.events.emit('player:respawned', { player });
    },

    save(): CombatSave {
      return { zones, summons };
    },

    load(data: unknown): void {
      const saved = data as Partial<CombatSave> | null;
      zones.length = 0;
      summons.length = 0;
      if (saved?.zones) zones.push(...saved.zones);
      if (saved?.summons) summons.push(...saved.summons);
    },
  };
  ctx.api = api;
  return api;
}
