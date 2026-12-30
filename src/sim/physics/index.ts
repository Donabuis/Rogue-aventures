import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { type Vec3, approachAngle, yawFromDir } from '../../core/math';
import { getStat } from '../stats/stats';
import type { PhysicsApi } from './types';

/**
 * PLACEHOLDER movement: bodies slide over the terrain heightmap with no real collision.
 * The movement module owns and replaces this file with swept voxel collision and all move modes.
 */
export function createPhysicsSystem(game: Game): System & PhysicsApi {
  const api: System & PhysicsApi = {
    name: 'physics',
    update(dt: number): void {
      for (const e of game.entities.all()) {
        const body = e.body;
        if (!body || e.removed || !game.world.isLoaded(e.pos.x, e.pos.z)) continue;
        const intent = e.intent;
        const len = intent ? Math.hypot(intent.x, intent.z) : 0;
        if (intent && len > 0.01) {
          const speed = body.walkSpeed * getStat(e, 'moveSpeed') * (intent.sprint ? 1.6 : 1);
          e.vel.x = (intent.x / Math.max(1, len)) * speed;
          e.vel.z = (intent.z / Math.max(1, len)) * speed;
          e.yaw = approachAngle(e.yaw, intent.faceYaw ?? yawFromDir(intent.x, intent.z), 12 * dt);
        } else {
          e.vel.x = 0;
          e.vel.z = 0;
        }
        e.pos.x += e.vel.x * dt;
        e.pos.z += e.vel.z * dt;
        e.pos.y = game.world.surfaceY(e.pos.x, e.pos.z);
        body.onGround = true;
        if (e.visual) e.visual.locomotion = len > 0.01 ? (intent?.sprint ? 'run' : 'walk') : 'idle';
      }
    },
    teleport(e: Entity, pos: Vec3): void {
      e.pos.x = pos.x; e.pos.y = pos.y; e.pos.z = pos.z;
      e.prevPos.x = pos.x; e.prevPos.y = pos.y; e.prevPos.z = pos.z;
      e.vel.x = 0; e.vel.y = 0; e.vel.z = 0;
    },
    applyImpulse(e: Entity, ix: number, iy: number, iz: number): void {
      e.vel.x += ix; e.vel.y += iy; e.vel.z += iz;
    },
    dash(): void {},
    isBoxFree(): boolean {
      return true;
    },
    findStandable(x: number, z: number): Vec3 | null {
      if (!game.world.isLoaded(x, z)) return null;
      return { x: Math.floor(x) + 0.5, y: game.world.surfaceY(x, z), z: Math.floor(z) + 0.5 };
    },
  };
  return api;
}
