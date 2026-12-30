import { TICK_DT } from '../../core/constants';
import type { Entity } from '../../core/entity';
import { Game } from '../../core/game';
import { clearInputEdges } from '../../core/input';
import { B } from '../../content/blocks';
import { createBody, createIntent } from '../player/factory';
import { COLLIDE_EPS } from './collide';
import type { BodyComponent } from './types';

/**
 * Test support for movement: a flat stone arena high above the generated terrain, helpers to shape it,
 * and a stepper that runs only the systems movement depends on, so other modules (spawning, AI) cannot
 * disturb a measurement.
 */

/** Y of the arena surface: bodies stand at this height. */
export const FLOOR = 150;
export const ARENA_RADIUS = 24;

/** Set every block in the inclusive box to `id`. */
export function fill(game: Game, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, id: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) game.world.setBlock(x, y, z, id, { transient: true });
    }
  }
}

/** A game whose world has a flat arena of `ground` blocks around the origin with open air above it. */
export function createArena(seed = 7, ground: number = B.STONE): Game {
  const game = new Game({ seed });
  game.world.ensureArea(0, 0, ARENA_RADIUS + 1);
  fill(game, -ARENA_RADIUS, FLOOR - 1, -ARENA_RADIUS, ARENA_RADIUS, FLOOR - 1, ARENA_RADIUS, ground);
  fill(game, -ARENA_RADIUS, FLOOR, -ARENA_RADIUS, ARENA_RADIUS, FLOOR + 40, ARENA_RADIUS, B.AIR);
  return game;
}

/** A bare body with an intent and nothing else: no stamina, no health. Stands in for an AI creature. */
export function spawnWalker(game: Game, x: number, y: number, z: number, over: Partial<BodyComponent> = {}): Entity {
  return game.entities.create('creature', 'test', { x, y, z }, { body: createBody(0.35, 1.8, 5.4, over), intent: createIntent() });
}

export function spawnTestPlayer(game: Game, x: number, y: number, z: number): Entity {
  return game.spawnPlayer({ name: 'Tester', classKey: 'test' }, { x, y, z });
}

/** Advance only input handling, movement and vitals. */
export function stepSim(game: Game, ticks: number, each?: (tick: number) => void): void {
  const controller = game.getSystem('playerController');
  const physics = game.getSystem('physics');
  const vitals = game.getSystem('vitals');
  if (!controller || !physics || !vitals) throw new Error('movement systems are not installed');
  for (let i = 0; i < ticks; i++) {
    game.entities.beginTick(TICK_DT);
    controller.update(TICK_DT);
    physics.update(TICK_DT);
    vitals.update(TICK_DT);
    game.entities.endTick();
    game.time.tick++;
    game.time.elapsed += TICK_DT;
    clearInputEdges(game.input);
    each?.(i);
  }
}

/** True when the entity's collision box overlaps a solid block. */
export function insideSolid(game: Game, e: Entity): boolean {
  const body = e.body;
  if (!body) return false;
  const shrink = COLLIDE_EPS * 10;
  const y1 = Math.floor(e.pos.y + body.height - shrink);
  const z1 = Math.floor(e.pos.z + body.radius - shrink);
  const x1 = Math.floor(e.pos.x + body.radius - shrink);
  for (let y = Math.floor(e.pos.y + shrink); y <= y1; y++) {
    for (let z = Math.floor(e.pos.z - body.radius + shrink); z <= z1; z++) {
      for (let x = Math.floor(e.pos.x - body.radius + shrink); x <= x1; x++) if (game.world.isSolid(x, y, z)) return true;
    }
  }
  return false;
}
