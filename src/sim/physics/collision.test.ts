import { describe, expect, it } from 'vitest';
import { B } from '../../content/blocks';
import { MOVE } from './tuning';
import { Game } from '../../core/game';
import { FLOOR, createArena, fill, insideSolid, spawnTestPlayer, spawnWalker, stepSim } from './test-world';

/** Small deterministic generator for scripted chaos. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('collision', () => {
  it('a body rests on the ground without drifting', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    stepSim(game, 120, () => {
      expect(w.pos).toEqual({ x: 0.5, y: FLOOR, z: 0.5 });
      expect(w.body!.onGround).toBe(true);
    });
    expect(w.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(w.body!.groundBlock).toBe(B.STONE);
    expect(w.body!.mode).toBe('walk');
    expect(w.body!.airTime).toBe(0);
  });

  it('never enters solid blocks when thrown around a cluttered room at speed', () => {
    const game = createArena();
    // A closed room with pillars, a low beam and a raised corner.
    fill(game, -7, FLOOR, -7, 7, FLOOR + 6, 7, B.STONE);
    fill(game, -6, FLOOR, -6, 6, FLOOR + 5, 6, B.AIR);
    fill(game, -2, FLOOR, -2, -2, FLOOR + 5, -2, B.STONE);
    fill(game, 3, FLOOR, 1, 3, FLOOR + 5, 1, B.STONE);
    fill(game, -6, FLOOR + 2, 4, 6, FLOOR + 2, 4, B.STONE);
    fill(game, 4, FLOOR, -6, 6, FLOOR + 1, -4, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    const rnd = lcg(99);
    stepSim(game, 3000, (i) => {
      if (i % 20 === 0) {
        const a = rnd() * Math.PI * 2;
        w.intent!.x = Math.cos(a);
        w.intent!.z = Math.sin(a);
        w.intent!.jump = rnd() < 0.4;
      }
      if (i % 45 === 0) game.physics.dash(w, rnd() - 0.5, rnd() - 0.5, 20 + rnd() * 60, 0.3);
      if (i % 70 === 0) game.physics.applyImpulse(w, (rnd() - 0.5) * 120, rnd() * 50, (rnd() - 0.5) * 120);
      expect(insideSolid(game, w)).toBe(false);
      expect(Math.abs(w.pos.x)).toBeLessThan(7);
      expect(Math.abs(w.pos.z)).toBeLessThan(7);
      expect(w.pos.y).toBeGreaterThanOrEqual(FLOOR);
      expect(w.pos.y).toBeLessThan(FLOOR + 6);
    });
  });

  it('does not tunnel through a thin wall or the floor at extreme speed', () => {
    const game = createArena();
    fill(game, 5, FLOOR, -8, 5, FLOOR + 8, 8, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 2);
    game.physics.dash(w, 1, 0, 400, 0.5);
    stepSim(game, 40);
    expect(w.pos.x).toBeCloseTo(5 - 0.35, 6);
    expect(w.body!.againstWall).toBe(false);

    game.physics.teleport(w, { x: 0.5, y: FLOOR + 38, z: 0.5 });
    w.vel.y = -500;
    let fastest = 0;
    stepSim(game, 120, () => {
      fastest = Math.min(fastest, w.vel.y);
    });
    expect(fastest).toBeGreaterThanOrEqual(-MOVE.terminalVelocity);
    expect(w.pos.y).toBe(FLOOR);
    expect(w.body!.onGround).toBe(true);
  });

  it('walks up a one block ledge on a short ramp without losing speed', () => {
    const game = createArena();
    fill(game, -3, FLOOR, -20, 3, FLOOR, -6, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.intent!.z = -1;
    let biggestRise = 0;
    let risingTicks = 0;
    let lastY = w.pos.y;
    stepSim(game, 120, () => {
      const dy = w.pos.y - lastY;
      lastY = w.pos.y;
      if (dy > 1e-9) risingTicks++;
      biggestRise = Math.max(biggestRise, dy);
      expect(insideSolid(game, w)).toBe(false);
    });
    expect(w.pos.y).toBeCloseTo(FLOOR + 1, 9);
    expect(w.body!.onGround).toBe(true);
    // A ramp, not a teleport.
    expect(risingTicks).toBeGreaterThanOrEqual(4);
    expect(biggestRise).toBeLessThan(0.3);
    // Two seconds of walking minus the short acceleration at the start.
    expect(0.5 - w.pos.z).toBeGreaterThan(5.4 * 2 * 0.95);
  });

  it('keeps its pace up a staircase', () => {
    const game = createArena();
    for (let i = 0; i < 6; i++) fill(game, -3, FLOOR, -5 - i * 2 - 1, 3, FLOOR + i, -5 - i * 2, B.STONE);
    fill(game, -3, FLOOR, -24, 3, FLOOR + 5, -17, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.intent!.z = -1;
    stepSim(game, 200);
    expect(w.pos.y).toBeCloseTo(FLOOR + 6, 9);
    expect(0.5 - w.pos.z).toBeGreaterThan((5.4 * 200) / 60 * 0.95);
  });

  it('walks down a staircase without leaving the ground, but falls off a real drop', () => {
    const game = createArena();
    // Six steps down towards -Z, then a three block drop to the arena floor.
    for (let i = 0; i < 6; i++) fill(game, -3, FLOOR, 4 - i * 2 - 1, 3, FLOOR + 8 - i, 4 - i * 2, B.STONE);
    fill(game, -3, FLOOR, 5, 3, FLOOR + 8, 12, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR + 9, 8.5);
    const cues: string[] = [];
    game.events.on('sfx', (c) => cues.push(c.name));
    game.input.moveZ = 1;
    let airborneOnStairs = 0;
    let fellAnim = false;
    let dropTicks = 0;
    stepSim(game, 260, () => {
      expect(insideSolid(game, p)).toBe(false);
      if (p.pos.z > -7) {
        if (!p.body!.onGround) airborneOnStairs++;
        fellAnim ||= p.visual!.locomotion === 'fall';
      } else if (!p.body!.onGround) dropTicks++;
    });
    expect(airborneOnStairs).toBe(0);
    expect(fellAnim).toBe(false);
    expect(dropTicks).toBeGreaterThan(15);
    expect(p.pos.y).toBe(FLOOR);
    expect(cues.filter((c) => c === 'land')).toHaveLength(1);
    expect(8.5 - p.pos.z).toBeGreaterThan((5.4 * 260) / 60 * 0.9);
  });

  it('wanders over generated terrain without ever entering a block', () => {
    const game = new Game({ seed: 4242 });
    const spawn = game.world.generator.findSpawn();
    game.world.ensureArea(spawn.x, spawn.z, 160);
    const p = game.spawnPlayer({ name: 'Rover', classKey: 'test' }, spawn);
    p.player!.unlocks.glider = 1;
    const rnd = lcg(5);
    let farthest = 0;
    stepSim(game, 4000, (i) => {
      if (i % 90 === 0) {
        game.input.cameraYaw = rnd() * Math.PI * 2;
        game.input.moveZ = 1;
        game.input.held.sprint = rnd() < 0.5;
      }
      game.input.held.jump = p.body!.againstWall || i % 240 < 12;
      game.input.pressed.jump = game.input.held.jump && i % 6 === 0;
      game.input.pressed.dodge = i % 200 === 0;
      expect(insideSolid(game, p)).toBe(false);
      farthest = Math.max(farthest, Math.hypot(p.pos.x - spawn.x, p.pos.z - spawn.z));
    });
    expect(farthest).toBeGreaterThan(12);
    expect(Number.isFinite(p.pos.x + p.pos.y + p.pos.z)).toBe(true);
  });

  it('is stopped by a two block ledge', () => {
    const game = createArena();
    fill(game, -3, FLOOR, -20, 3, FLOOR + 1, -6, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.intent!.z = -1;
    stepSim(game, 180);
    expect(w.pos.y).toBe(FLOOR);
    expect(w.pos.z).toBeCloseTo(-5 + 0.35, 6);
    expect(w.body!.againstWall).toBe(true);
  });

  it('does not step up where there is no headroom', () => {
    const game = createArena();
    fill(game, -3, FLOOR, -20, 3, FLOOR, -6, B.STONE);
    fill(game, -3, FLOOR + 2, -20, 3, FLOOR + 2, -6, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.intent!.z = -1;
    stepSim(game, 120);
    expect(w.pos.y).toBe(FLOOR);
    expect(w.pos.z).toBeCloseTo(-5 + 0.35, 6);
  });

  it('freezes a body whose chunk is not loaded', () => {
    const game = createArena();
    const w = spawnWalker(game, 4000.5, 120, 4000.5);
    w.intent!.x = 1;
    w.intent!.jump = true;
    w.vel.y = -5;
    stepSim(game, 120);
    expect(w.pos).toEqual({ x: 4000.5, y: 120, z: 4000.5 });
  });

  it('is held in by the unloaded edge of the world', () => {
    const game = createArena();
    const w = spawnWalker(game, 20.5, FLOOR, 0.5);
    w.intent!.x = 1;
    stepSim(game, 600);
    expect(w.pos.x).toBeCloseTo(32 - 0.35, 6);
    expect(insideSolid(game, w)).toBe(false);
  });

  it('lets noClip bodies pass through terrain', () => {
    const game = createArena();
    fill(game, 3, FLOOR, -8, 3, FLOOR + 8, 8, B.STONE);
    const ghost = spawnWalker(game, 0.5, FLOOR + 1, 0.5, { noClip: true, canFly: true, gravityScale: 0 });
    ghost.intent!.x = 1;
    stepSim(game, 120);
    expect(ghost.pos.x).toBeGreaterThan(6);
    expect(ghost.pos.y).toBeCloseTo(FLOOR + 1, 6);
  });

  it('lifts a body out of blocks placed on top of it', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 5);
    fill(game, 0, FLOOR, 0, 0, FLOOR + 1, 0, B.STONE);
    stepSim(game, 30);
    expect(insideSolid(game, w)).toBe(false);
    expect(w.pos.y).toBeCloseTo(FLOOR + 2, 6);
  });

  it('pushes overlapping bodies apart, the lighter one further', () => {
    const game = createArena();
    const a = spawnWalker(game, 0.5, FLOOR, 0.5);
    const b = spawnWalker(game, 0.6, FLOOR, 0.5);
    const big = spawnWalker(game, 10.5, FLOOR, 0.5, { radius: 1.2, height: 3 });
    const small = spawnWalker(game, 11, FLOOR, 0.5);
    const loose = spawnWalker(game, -10.5, FLOOR, 0.5, { pushable: false });
    const other = spawnWalker(game, -10.4, FLOOR, 0.5);
    stepSim(game, 120);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(0.66);
    expect(Math.abs(big.pos.x - 10.5)).toBeLessThan(Math.abs(small.pos.x - 11) * 0.2);
    expect(Math.hypot(big.pos.x - small.pos.x, big.pos.z - small.pos.z)).toBeGreaterThan(1.5);
    expect(loose.pos.x).toBe(-10.5);
    expect(other.pos.x).toBe(-10.4);
  });

  it('stacks bodies that land exactly on each other side by side', () => {
    const game = createArena();
    const a = spawnWalker(game, 0.5, FLOOR, 0.5);
    const b = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 120);
    expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(0.66);
  });

  it('answers box and standing queries', () => {
    const game = createArena();
    fill(game, 4, FLOOR, 4, 4, FLOOR + 2, 4, B.STONE);
    fill(game, -6, FLOOR + 4, -6, -2, FLOOR + 4, -2, B.STONE);
    const physics = game.physics;
    expect(physics.isBoxFree({ x: 0.5, y: FLOOR, z: 0.5 }, 0.35, 1.8)).toBe(true);
    expect(physics.isBoxFree({ x: 0.5, y: FLOOR - 0.01, z: 0.5 }, 0.35, 1.8)).toBe(false);
    expect(physics.isBoxFree({ x: 4.9, y: FLOOR, z: 4.5 }, 0.35, 1.8)).toBe(false);
    expect(physics.isBoxFree({ x: 5.35, y: FLOOR, z: 4.5 }, 0.35, 1.8)).toBe(true);
    expect(physics.isBoxFree({ x: 4000, y: 100, z: 4000 }, 0.35, 1.8)).toBe(false);

    expect(physics.findStandable(0.2, 0.9)).toEqual({ x: 0.5, y: FLOOR, z: 0.5 });
    expect(physics.findStandable(4.5, 4.5)).toEqual({ x: 4.5, y: FLOOR + 3, z: 4.5 });
    // Under a roof: the top of the column by default, the floor below it when asked for.
    expect(physics.findStandable(-4.5, -4.5)).toEqual({ x: -4.5, y: FLOOR + 5, z: -4.5 });
    expect(physics.findStandable(-4.5, -4.5, FLOOR + 2)).toEqual({ x: -4.5, y: FLOOR, z: -4.5 });
    // Too low a ceiling for this body.
    expect(physics.findStandable(-4.5, -4.5, FLOOR + 2, 0.35, 4.5)?.y).toBeLessThan(FLOOR);
    expect(physics.findStandable(4000, 4000)).toBeNull();
  });
});
