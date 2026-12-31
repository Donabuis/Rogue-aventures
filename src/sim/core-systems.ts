import { DAY_LENGTH_SECONDS } from '../core/constants';
import type { Focus } from '../core/event-types';
import type { Entity } from '../core/entity';
import type { Game } from '../core/game';
import type { Vec3 } from '../core/math';
import type { System } from '../core/system';
import { blockDef } from '../content/blocks';
import { getStat } from './stats/stats';
import type { ZoneInfo } from './world/types';

/** True between dusk and dawn. dayTime: 0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset. */
export const isNight = (dayTime: number): boolean => dayTime < 0.24 || dayTime > 0.76;

/** Advances the day/night clock and announces dawn and dusk. */
export function createTimeSystem(game: Game): System {
  let wasNight = isNight(game.time.dayTime);
  return {
    name: 'time',
    update(dt: number): void {
      const t = game.time;
      t.dayTime += (dt * t.timeScale) / DAY_LENGTH_SECONDS;
      if (t.dayTime >= 1) {
        t.dayTime -= 1;
        t.day++;
      }
      const night = isNight(t.dayTime);
      if (night !== wasNight) {
        wasNight = night;
        game.events.emit(night ? 'time:nightStart' : 'time:dayStart', { day: t.day });
      }
    },
  };
}

/** Natural regeneration of health, mana and stamina, after each resource's delay has run out. */
export function createVitalsSystem(game: Game): System {
  return {
    name: 'vitals',
    update(dt: number): void {
      for (const e of game.entities.all()) {
        const v = e.vitals;
        if (!v || e.removed || v.hp <= 0) continue;
        if (v.hpDelay > 0) v.hpDelay -= dt;
        else v.hp = Math.min(getStat(e, 'maxHp'), v.hp + getStat(e, 'hpRegen') * dt);
        if (v.mpDelay > 0) v.mpDelay -= dt;
        else v.mp = Math.min(getStat(e, 'maxMp'), v.mp + getStat(e, 'mpRegen') * dt);
        if (v.staminaDelay > 0) v.staminaDelay -= dt;
        else v.stamina = Math.min(getStat(e, 'maxStamina'), v.stamina + getStat(e, 'staminaRegen') * dt);
        if (e.visual && e.visual.flash > 0) e.visual.flash = Math.max(0, e.visual.flash - dt);
        const act = e.visual?.action;
        if (act) {
          act.t += dt;
          if (act.t >= act.duration && e.visual) e.visual.action = null;
        }
      }
    },
  };
}

const REACH = 5;
/** How far beside a body the crosshair may pass and still count as on it. */
const CROSSHAIR_SLACK = 0.3;

/** The crosshair ray passes through (or just beside) an entity before it has gone `limit` blocks. */
function crosshairOn(e: Entity, from: Vec3, dir: Vec3, limit: number): boolean {
  const flat = dir.x * dir.x + dir.z * dir.z;
  if (flat < 1e-6) return false;
  const along = ((e.pos.x - from.x) * dir.x + (e.pos.z - from.z) * dir.z) / flat;
  if (along < 0 || along > limit) return false;
  const beside = Math.hypot(from.x + dir.x * along - e.pos.x, from.z + dir.z * along - e.pos.z);
  const height = from.y + dir.y * along - e.pos.y;
  return beside <= (e.body?.radius ?? 0.4) + CROSSHAIR_SLACK && height >= -CROSSHAIR_SLACK && height <= (e.body?.height ?? 1) + CROSSHAIR_SLACK;
}

/**
 * Works out what the player is looking at (an interactable entity or a functional block), stores it
 * in `game.focus` for the HUD prompt, and emits 'interact' when the interact button is pressed.
 */
export function createFocusSystem(game: Game): System {
  return {
    name: 'focus',
    update(): void {
      const p = game.player;
      if (!p || !p.body || (p.vitals && p.vitals.hp <= 0)) {
        game.focus = null;
        return;
      }
      const input = game.input;
      const eye = { x: p.pos.x, y: p.pos.y + p.body.eyeHeight, z: p.pos.z };
      let focus: Focus | null = null;

      // Blocks: the first non-air block along the crosshair ray, if it is functional and within reach of the player.
      const hit = game.world.raycast(input.aimOrigin, input.aimDir, 24, 'any');
      let pointedAt = Infinity;
      if (hit) {
        const def = blockDef(hit.id);
        const d = Math.hypot(hit.x + 0.5 - eye.x, hit.y + 0.5 - eye.y, hit.z + 0.5 - eye.z);
        if (def.interact && d <= REACH) {
          pointedAt = Math.hypot(hit.x + 0.5 - input.aimOrigin.x, hit.y + 0.5 - input.aimOrigin.y, hit.z + 0.5 - input.aimOrigin.z);
          focus = {
            type: 'block', kind: def.interact, prompt: game.building.focusPrompt(hit.x, hit.y, hit.z, hit.id) ?? def.name,
            block: { x: hit.x, y: hit.y, z: hit.z, id: hit.id },
          };
        }
      }

      // Entities: nearest interactable in range that lies roughly along the aim direction. A functional block right
      // under the crosshair comes first, unless the crosshair is on someone standing in front of it.
      let bestScore = -Infinity;
      for (const e of game.entities.queryRadius(p.pos, 8)) {
        const it = e.interact;
        if (!it || e === p || e.removed) continue;
        const dx = e.pos.x - p.pos.x;
        const dy = e.pos.y + (e.body ? e.body.height * 0.5 : 0.5) - eye.y;
        const dz = e.pos.z - p.pos.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > it.range) continue;
        const facing = d > 0.001 ? (dx * input.aimDir.x + dy * input.aimDir.y + dz * input.aimDir.z) / d : 1;
        if (facing < 0.3 && d > 1.5) continue;
        if (pointedAt < Infinity && !crosshairOn(e, input.aimOrigin, input.aimDir, pointedAt)) continue;
        const score = facing * 2 - d * 0.2;
        if (score > bestScore) {
          bestScore = score;
          focus = { type: 'entity', kind: it.kind, prompt: it.prompt, entityId: e.id };
        }
      }

      game.focus = focus;
      if (focus && input.pressed.interact && !input.blocked) game.events.emit('interact', { player: p, focus });
    },
  };
}

/** Tracks which zone the player is in and which points of interest they have found. */
export function createZoneSystem(game: Game): System {
  let current: ZoneInfo | null = null;
  let timer = 0;
  return {
    name: 'zones',
    update(dt: number): void {
      const p = game.player;
      if (!p || !p.player) return;
      timer -= dt;
      if (timer > 0) return;
      timer = 0.5;
      const gen = game.world.generator;
      const zone = gen.zoneAt(p.pos.x, p.pos.z);
      if (!current || current.id !== zone.id) {
        const previous = current;
        current = zone;
        p.player.discovered[zone.id] = 1;
        game.events.emit('player:zoneEntered', { player: p, zone, previous });
      }
      for (const poi of gen.poisInArea(p.pos.x - 48, p.pos.z - 48, p.pos.x + 48, p.pos.z + 48)) {
        if (p.player.discovered[poi.id]) continue;
        if (Math.hypot(poi.x - p.pos.x, poi.z - p.pos.z) > poi.radius + 24) continue;
        p.player.discovered[poi.id] = 1;
        game.events.emit('player:discovered', { player: p, poi });
      }
    },
  };
}
