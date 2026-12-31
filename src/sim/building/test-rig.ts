import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { B } from '../../content/blocks';
import { TICK } from '../combat/test-rig';

/** Test support for building: a flat stone platform high above unprotected land, with the player on it. */

export const FLOOR = 150;
export const RADIUS = 10;

export interface Site {
  game: Game;
  p: Entity;
  /** Centre column of the platform: the player stands at (x + 0.5, FLOOR, z + 0.5). */
  x: number;
  z: number;
}

/** A spot with no point of interest anywhere near. */
export function findWild(game: Game): { x: number; z: number } {
  const gen = game.world.generator;
  for (let r = 120; r < 2000; r += 40) {
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]] as const) {
      const x = dx * r;
      const z = dz * r;
      if (gen.poisInArea(x - 90, z - 90, x + 90, z + 90).every((p) => Math.hypot(p.x - x, p.z - z) > p.radius + 30)) return { x, z };
    }
  }
  throw new Error('no wild land found');
}

export function createSite(seed = 7): Site {
  const game = new Game({ seed });
  game.flags.ambientSpawnsOff = 1;
  const { x, z } = findWild(game);
  game.world.ensureArea(x, z, RADIUS + 1);
  for (let dz = -RADIUS; dz <= RADIUS; dz++) {
    for (let dx = -RADIUS; dx <= RADIUS; dx++) {
      for (let y = FLOOR - 3; y < FLOOR + 14; y++) game.world.setBlock(x + dx, y, z + dz, y < FLOOR ? B.STONE : B.AIR, { transient: true });
    }
  }
  const p = game.spawnPlayer({ name: 'Mason', classKey: 'vanguard' }, { x: x + 0.5, y: FLOOR, z: z + 0.5 });
  if (p.inventory) {
    p.inventory.slots.fill(null);
    p.inventory.quick.fill(null);
  }
  lookAt(game, p, x + 0.5, FLOOR + 0.5, z - 2);
  game.run(3);
  return { game, p, x, z };
}

/** Point the crosshair at a position, from a camera behind the player's shoulder line. */
export function lookAt(game: Game, p: Entity, x: number, y: number, z: number): void {
  const ey = p.pos.y + (p.body?.eyeHeight ?? 1.6);
  const dx = x - p.pos.x;
  const dy = y - ey;
  const dz = z - p.pos.z;
  const len = Math.hypot(dx, dy, dz);
  const input = game.input;
  input.aimDir = { x: dx / len, y: dy / len, z: dz / len };
  input.aimOrigin = { x: p.pos.x - (dx / len) * 4, y: ey - (dy / len) * 4, z: p.pos.z - (dz / len) * 4 };
  input.cameraYaw = Math.atan2(-dx, -dz);
  input.cameraPitch = Math.asin(dy / len);
}

/** Hold the attack button until the block at a position is gone. Returns the seconds it took, or Infinity after `limit`. */
export function dig(game: Game, x: number, y: number, z: number, limit = 12): number {
  const before = game.world.getBlock(x, y, z);
  let n = 0;
  game.input.held.attack = true;
  while (game.world.getBlock(x, y, z) === before && n * TICK < limit) {
    game.tick();
    n++;
  }
  game.input.held.attack = false;
  const gone = game.world.getBlock(x, y, z) !== before;
  game.run(10);
  return gone ? n * TICK : Infinity;
}

/** Press a button for one tick. */
export function tap(game: Game, action: 'build' | 'special' | 'place' | 'attack' | 'interact'): void {
  game.input.pressed[action] = true;
  game.tick();
}
