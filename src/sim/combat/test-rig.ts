import type { Entity } from '../../core/entity';
import type { GameEvents } from '../../core/events';
import type { Game } from '../../core/game';
import type { CreatureRank } from '../creatures/types';
import { FLOOR, createArena } from '../physics/test-world';
import { createBody, createCombat, createIntent } from '../player/factory';
import { createStats, createVitals, getStat, setBaseStats } from '../stats/stats';
import type { StatKey } from '../stats/types';
import type { Team } from './types';

/**
 * Test support for combat: an arena with a player of a chosen class at the origin facing -Z, hand-made
 * creatures to hit, and recorders for the events combat emits.
 */

export const TICK = 1 / 60;
export const ticks = (seconds: number): number => Math.ceil(seconds / TICK);

export interface DummyOptions {
  hp?: number;
  team?: Team;
  level?: number;
  rank?: CreatureRank;
  yaw?: number;
  stats?: Partial<Record<StatKey, number>>;
  radius?: number;
  ownerId?: number | null;
}

/** A creature that stands still: stats, vitals, a body and a combat component, but no AI. */
export function spawnDummy(game: Game, x: number, z: number, opts: DummyOptions = {}): Entity {
  const stats = createStats({ maxHp: opts.hp ?? 1000, power: 10, armor: 0, resist: 0, critChance: 0, hpRegen: 0, ...opts.stats });
  return game.entities.create('creature', 'dummy', { x, y: FLOOR, z }, {
    name: 'Dummy',
    yaw: opts.yaw ?? 0,
    body: createBody(opts.radius ?? 0.4, 1.6, 4),
    intent: createIntent(),
    stats,
    vitals: createVitals(stats),
    combat: createCombat(opts.team ?? 'hostile'),
    creature: { level: opts.level ?? 1, rank: opts.rank ?? 'normal', spawnId: null, ownerId: opts.ownerId ?? null, petXp: 0, petName: null, idleTime: 0 },
    visual: { model: 'boar', scale: 1, locomotion: 'idle', action: null, flash: 0, hidden: false, opacity: 1, heldMain: null, heldOff: null, attachment: null },
  });
}

export interface Rig {
  game: Game;
  p: Entity;
}

/** An arena with a player standing at its centre. Critical hits are off unless a test turns them on. */
export function createRig(classKey = 'vanguard', seed = 7): Rig {
  const game = createArena(seed);
  // Combat tests measure the class alone in an empty arena: no wildlife wandering in, no starter gear stats.
  game.flags.ambientSpawnsOff = 1;
  const p = game.spawnPlayer({ name: 'Tester', classKey }, { x: 0.5, y: FLOOR, z: 0.5 });
  for (const slot of ['mainhand', 'offhand'] as const) game.items.unequip(p, slot);
  setBaseStats(p, { critChance: 0 });
  // Let the body settle on the floor, with the crosshair looking level over the character's shoulder.
  aimAlong(game, p, 0, -1);
  game.run(3);
  return { game, p };
}

/** Point the camera and the crosshair ray along (dx, dz) from just behind the player's head. */
export function aimAlong(game: Game, p: Entity, dx: number, dz: number, dy = 0): void {
  const len = Math.hypot(dx, dy, dz);
  const input = game.input;
  input.cameraYaw = Math.atan2(-dx, -dz);
  input.cameraPitch = Math.asin(dy / len);
  input.aimDir = { x: dx / len, y: dy / len, z: dz / len };
  input.aimOrigin = { x: p.pos.x - (dx / len) * 3, y: p.pos.y + 1.3 - (dy / len) * 3, z: p.pos.z - (dz / len) * 3 };
}

export function refill(e: Entity): void {
  const v = e.vitals;
  if (!v) return;
  v.hp = getStat(e, 'maxHp');
  v.mp = getStat(e, 'maxMp');
  v.stamina = getStat(e, 'maxStamina');
}

/** Record every payload of one event type. */
export function record<K extends keyof GameEvents>(game: Game, type: K): Array<GameEvents[K]> {
  const out: Array<GameEvents[K]> = [];
  game.events.on(type, (payload) => out.push(payload));
  return out;
}

/** Run until the entity has no action in progress (at most `limit` seconds). Returns the ticks it took. */
export function runUntilIdle(game: Game, e: Entity, limit = 10): number {
  const max = ticks(limit);
  let n = 0;
  while (n < max && e.combat && e.combat.action) {
    game.tick();
    n++;
  }
  return n;
}

/** Total health a dummy has lost. */
export const lost = (e: Entity): number => getStat(e, 'maxHp') - (e.vitals ? e.vitals.hp : 0);
