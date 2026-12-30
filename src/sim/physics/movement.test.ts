import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { B } from '../../content/blocks';
import { getStat } from '../stats/stats';
import { MOVE } from './tuning';
import { FLOOR, createArena, fill, spawnTestPlayer, spawnWalker, stepSim } from './test-world';

const speedOf = (e: Entity): number => Math.hypot(e.vel.x, e.vel.z);

/** Distance covered along -Z during `ticks`, in blocks per second. */
function measureSpeed(game: Game, e: Entity, ticks: number): number {
  const from = e.pos.z;
  stepSim(game, ticks);
  return ((from - e.pos.z) * 60) / ticks;
}

function pressJump(game: Game, e: Entity, held = false): void {
  e.intent!.jump = true;
  e.intent!.jumpHeld = held;
  stepSim(game, 1);
  e.intent!.jump = false;
}

/** Highest point above the arena floor reached during `ticks`. */
function apexOver(game: Game, e: Entity, ticks: number, each?: (tick: number) => void): number {
  let apex = e.pos.y;
  stepSim(game, ticks, (i) => {
    apex = Math.max(apex, e.pos.y);
    each?.(i);
  });
  return apex - FLOOR;
}

describe('ground movement', () => {
  it('walks at walkSpeed, scaled by analog input', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 20.5);
    w.intent!.z = -1;
    stepSim(game, 20);
    const full = measureSpeed(game, w, 60);
    expect(Math.abs(full - 5.4) / 5.4).toBeLessThan(0.05);
    w.intent!.z = -0.5;
    stepSim(game, 20);
    const half = measureSpeed(game, w, 60);
    expect(Math.abs(half - 2.7) / 2.7).toBeLessThan(0.05);
  });

  it('applies the moveSpeed stat for a player', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    game.input.moveZ = 1;
    stepSim(game, 20);
    const target = p.body!.walkSpeed * getStat(p, 'moveSpeed');
    expect(Math.abs(measureSpeed(game, p, 60) - target) / target).toBeLessThan(0.05);
  });

  it('starts fast, stops quickly and steers less in the air', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 20.5);
    stepSim(game, 3);
    w.intent!.z = -1;
    stepSim(game, 6);
    expect(speedOf(w)).toBeGreaterThan(5.4 * 0.9);
    stepSim(game, 30);
    w.intent!.z = 0;
    const from = w.pos.z;
    stepSim(game, 9);
    expect(speedOf(w)).toBe(0);
    expect(from - w.pos.z).toBeLessThan(0.4);

    pressJump(game, w);
    w.intent!.z = -1;
    stepSim(game, 6);
    expect(speedOf(w)).toBeGreaterThan(1);
    expect(speedOf(w)).toBeLessThan(5.4 * 0.5);
  });

  it('keeps its momentum through a jump', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 20.5);
    w.intent!.z = -1;
    stepSim(game, 30);
    pressJump(game, w);
    w.intent!.z = 0;
    stepSim(game, 20);
    expect(w.body!.onGround).toBe(false);
    expect(speedOf(w)).toBeGreaterThan(4);
  });

  it('turns towards the movement direction at a finite rate, or to faceYaw when given', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.intent!.x = -1;
    stepSim(game, 1);
    expect(w.yaw).toBeGreaterThan(0.1);
    expect(w.yaw).toBeLessThan(0.5);
    stepSim(game, 20);
    expect(w.yaw).toBeCloseTo(Math.PI / 2, 6);
    w.intent!.faceYaw = -1;
    stepSim(game, 30);
    expect(w.yaw).toBeCloseTo(-1, 6);
    expect(w.vel.x).toBeLessThan(-5);
  });

  it('slides on ice', () => {
    const game = createArena(7, B.ICE);
    const w = spawnWalker(game, 0.5, FLOOR, 20.5);
    stepSim(game, 3);
    w.intent!.z = -1;
    stepSim(game, 12);
    expect(speedOf(w)).toBeLessThan(2);
    stepSim(game, 120);
    expect(speedOf(w)).toBeCloseTo(5.4, 6);
    w.intent!.z = 0;
    const from = w.pos.z;
    stepSim(game, 30);
    expect(speedOf(w)).toBeGreaterThan(1.5);
    stepSim(game, 120);
    expect(speedOf(w)).toBe(0);
    expect(from - w.pos.z).toBeGreaterThan(2.5);
  });

  it('is slowed by mud and sped up by paths', () => {
    const mud = createArena(7, B.MUD);
    const a = spawnWalker(mud, 0.5, FLOOR, 20.5);
    a.intent!.z = -1;
    stepSim(mud, 20);
    expect(Math.abs(measureSpeed(mud, a, 60) - 5.4 * 0.65) / (5.4 * 0.65)).toBeLessThan(0.05);

    const path = createArena(7, B.PATH);
    const b = spawnWalker(path, 0.5, FLOOR, 20.5);
    b.intent!.z = -1;
    stepSim(path, 20);
    expect(Math.abs(measureSpeed(path, b, 60) - 5.4 * 1.2) / (5.4 * 1.2)).toBeLessThan(0.05);
  });

  it('sprints while stamina lasts and has to be pressed again afterwards', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    const walk = p.body!.walkSpeed * getStat(p, 'moveSpeed');
    game.input.moveZ = 1;
    game.input.held.sprint = true;
    stepSim(game, 20);
    const before = p.vitals!.stamina;
    const fast = measureSpeed(game, p, 60);
    expect(Math.abs(fast - walk * MOVE.sprintMul) / (walk * MOVE.sprintMul)).toBeLessThan(0.05);
    expect(before - p.vitals!.stamina).toBeCloseTo(MOVE.sprintDrain, 1);
    expect(p.visual!.locomotion).toBe('run');

    // Run it dry on the spot (the arena is small).
    p.vitals!.stamina = 3;
    stepSim(game, 30);
    expect(p.vitals!.stamina).toBeLessThan(1);
    game.physics.teleport(p, { x: 0.5, y: FLOOR, z: 20.5 });
    stepSim(game, 20);
    expect(Math.abs(measureSpeed(game, p, 60) - walk) / walk).toBeLessThan(0.05);
    expect(p.visual!.locomotion).toBe('walk');

    // Still held: stamina comes back but the sprint does not restart by itself.
    game.physics.teleport(p, { x: 0.5, y: FLOOR, z: 20.5 });
    stepSim(game, 120);
    expect(p.vitals!.stamina).toBeGreaterThan(MOVE.sprintMinStamina);
    expect(speedOf(p)).toBeCloseTo(walk, 6);

    game.input.held.sprint = false;
    stepSim(game, 2);
    game.input.held.sprint = true;
    stepSim(game, 10);
    expect(speedOf(p)).toBeCloseTo(walk * MOVE.sprintMul, 6);
  });

  it('cannot start a sprint under the minimum stamina', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    p.vitals!.stamina = MOVE.sprintMinStamina - 4;
    p.vitals!.staminaDelay = 10;
    game.input.moveZ = 1;
    game.input.held.sprint = true;
    stepSim(game, 30);
    expect(speedOf(p)).toBeCloseTo(p.body!.walkSpeed * getStat(p, 'moveSpeed'), 6);
    expect(p.vitals!.stamina).toBe(MOVE.sprintMinStamina - 4);
  });

  it('lets AI bodies sprint without stamina', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 20.5);
    w.intent!.z = -1;
    w.intent!.sprint = true;
    stepSim(game, 20);
    expect(speedOf(w)).toBeCloseTo(5.4 * MOVE.sprintMul, 6);
  });
});

describe('jumping', () => {
  it('reaches about 2.2 blocks', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    pressJump(game, w);
    const apex = apexOver(game, w, 80);
    expect(apex).toBeGreaterThan(2.15);
    expect(apex).toBeLessThan(2.3);
    expect(w.pos.y).toBe(FLOOR);
    expect(w.body!.jumpsUsed).toBe(0);
  });

  it('clears a two block ledge but not a three block one', () => {
    const game = createArena();
    fill(game, -3, FLOOR, -20, 3, FLOOR + 1, -6, B.STONE);
    fill(game, 5, FLOOR, -20, 11, FLOOR + 2, -6, B.STONE);
    const a = spawnWalker(game, 0.5, FLOOR, -3.5);
    const b = spawnWalker(game, 8.5, FLOOR, -3.5);
    a.intent!.z = b.intent!.z = -1;
    stepSim(game, 20);
    a.intent!.jump = b.intent!.jump = true;
    stepSim(game, 1);
    a.intent!.jump = b.intent!.jump = false;
    stepSim(game, 90);
    expect(a.pos.y).toBe(FLOOR + 2);
    expect(a.pos.z).toBeLessThan(-6);
    expect(b.pos.y).toBe(FLOOR);
    expect(b.pos.z).toBeCloseTo(-5 + 0.35, 6);
  });

  it('cuts the jump short when the button is released early, but not for a pulsed AI jump', () => {
    const game = createArena();
    const tap = spawnWalker(game, 0.5, FLOOR, 0.5);
    const pulse = spawnWalker(game, 5.5, FLOOR, 0.5);
    stepSim(game, 3);
    tap.intent!.jump = pulse.intent!.jump = true;
    tap.intent!.jumpHeld = true;
    stepSim(game, 1);
    tap.intent!.jump = pulse.intent!.jump = false;
    stepSim(game, 2);
    tap.intent!.jumpHeld = false;
    let tapApex = 0;
    let pulseApex = 0;
    stepSim(game, 80, () => {
      tapApex = Math.max(tapApex, tap.pos.y - FLOOR);
      pulseApex = Math.max(pulseApex, pulse.pos.y - FLOOR);
    });
    expect(tapApex).toBeGreaterThan(0.5);
    expect(tapApex).toBeLessThan(1.3);
    expect(pulseApex).toBeGreaterThan(2.15);
  });

  it('still jumps shortly after walking off a ledge (coyote time)', () => {
    const run = (delayTicks: number): number => {
      const game = createArena();
      fill(game, -2, FLOOR, 0, 2, FLOOR + 4, 6, B.STONE);
      const w = spawnWalker(game, 0.5, FLOOR + 5, 1.5);
      w.intent!.z = -1;
      let airborne = -1;
      let peak = 0;
      stepSim(game, 120, () => {
        if (airborne < 0 && !w.body!.onGround) airborne = 0;
        else if (airborne >= 0) airborne++;
        w.intent!.jump = airborne === delayTicks;
        if (airborne >= 0) peak = Math.max(peak, w.pos.y - (FLOOR + 5));
      });
      return peak;
    };
    expect(run(4)).toBeGreaterThan(1.8);
    expect(run(10)).toBeLessThan(0.01);
  });

  it('remembers a jump pressed just before landing (jump buffering)', () => {
    const landingTick = ((): number => {
      const game = createArena();
      const w = spawnWalker(game, 0.5, FLOOR + 6, 0.5);
      let tick = -1;
      stepSim(game, 120, (i) => {
        if (tick < 0 && w.body!.onGround) tick = i;
      });
      return tick;
    })();
    const run = (ticksBefore: number): number => {
      const game = createArena();
      const w = spawnWalker(game, 0.5, FLOOR + 6, 0.5);
      stepSim(game, landingTick + 1, (i) => {
        w.intent!.jump = i === landingTick - ticksBefore - 1;
      });
      return apexOver(game, w, 60);
    };
    expect(landingTick).toBeGreaterThan(20);
    expect(run(5)).toBeGreaterThan(2);
    expect(run(14)).toBeLessThan(0.01);
  });

  it('double jumps only with the unlock, once per tier', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    const jumpAt = (ticks: number[]): number =>
      apexOver(game, p, 150, (i) => {
        game.input.pressed.jump = ticks.includes(i);
      });
    game.input.pressed.jump = true;
    const single = jumpAt([19, 30]);
    expect(single).toBeLessThan(2.4);
    expect(p.body!.onGround).toBe(true);

    p.player!.unlocks.doubleJump = 1;
    game.input.pressed.jump = true;
    const double = jumpAt([19, 30]);
    expect(double).toBeGreaterThan(3.8);
    expect(double).toBeLessThan(4.6);
    expect(p.body!.onGround).toBe(true);
  });
});

describe('dashes and rolls', () => {
  it('dash moves at the given speed for the given time and ignores input', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    w.intent!.x = -1;
    game.physics.dash(w, 3, 0, 10, 0.5);
    stepSim(game, 30);
    expect(w.pos.x - 0.5).toBeCloseTo(5, 6);
    expect(w.body!.dashTime).toBe(0);
    expect(w.pos.z).toBe(0.5);
  });

  it('dash without a direction goes where the body faces', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    w.yaw = Math.PI / 2;
    stepSim(game, 3);
    game.physics.dash(w, 0, 0, 10, 0.2);
    stepSim(game, 12);
    expect(w.pos.x - 0.5).toBeCloseTo(-2, 6);
  });

  it('a dash in the air stays nearly level', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR + 10, 0.5);
    stepSim(game, 12);
    const y = w.pos.y;
    game.physics.dash(w, 1, 0, 12, 0.3);
    stepSim(game, 18);
    expect(y - w.pos.y).toBeLessThan(1.8);
    expect(w.pos.x - 0.5).toBeCloseTo(3.6, 6);
  });

  it('dodge roll: distance, stamina, i-frames, animation and cooldown', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    stepSim(game, 3);
    const stamina = p.vitals!.stamina;
    const cues: string[] = [];
    game.events.on('sfx', (c) => cues.push(c.name));
    expect(game.physics.dodge(p, 0, -1)).toBe(true);
    expect(p.vitals!.stamina).toBe(stamina - MOVE.rollCost);
    expect(p.combat!.iframes).toBeCloseTo(MOVE.rollIframes, 9);
    expect(p.visual!.locomotion).toBe('roll');
    expect(cues).toContain('roll');
    expect(game.physics.dodge(p, 0, -1)).toBe(false);
    stepSim(game, 26, () => {
      if (p.body!.dashTime > 0) expect(p.visual!.locomotion).toBe('roll');
    });
    expect(20.5 - p.pos.z).toBeCloseTo(MOVE.rollSpeed * MOVE.rollTime, 6);
    expect(p.yaw).toBeCloseTo(0, 6);
    expect(p.visual!.locomotion).not.toBe('roll');
    // Short recovery before the next one.
    expect(game.physics.dodge(p, 0, -1)).toBe(false);
    stepSim(game, 20);
    expect(game.physics.dodge(p, 1, 0)).toBe(true);
  });

  it('dodge needs stamina and works once in the air', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR + 12, 0.5);
    stepSim(game, 12);
    expect(p.body!.onGround).toBe(false);
    expect(game.physics.dodge(p, 1, 0)).toBe(true);
    stepSim(game, 45);
    expect(p.body!.onGround).toBe(false);
    expect(game.physics.dodge(p, 1, 0)).toBe(false);
    stepSim(game, 60);
    expect(p.body!.onGround).toBe(true);
    p.vitals!.stamina = MOVE.rollCost - 1;
    p.vitals!.staminaDelay = 10;
    expect(game.physics.dodge(p, 1, 0)).toBe(false);
    p.vitals!.stamina = MOVE.rollCost;
    expect(game.physics.dodge(p, 1, 0)).toBe(true);
  });
});

describe('falling and hazards', () => {
  it('lands safely from below the threshold and is hurt above it', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR + 13, 0.5);
    const landings: number[] = [];
    game.events.on('player:landed', (l) => landings.push(l.fallDistance));
    stepSim(game, 120);
    const maxHp = getStat(p, 'maxHp');
    expect(p.pos.y).toBe(FLOOR);
    expect(p.vitals!.hp).toBe(maxHp);
    expect(landings).toHaveLength(1);
    expect(landings[0]).toBeCloseTo(13, 6);

    game.physics.teleport(p, { x: 0.5, y: FLOOR + 20, z: 0.5 });
    const hits: Array<{ amount: number; dtype: string }> = [];
    game.events.on('combat:damage', (d) => hits.push({ amount: d.amount, dtype: d.dtype }));
    stepSim(game, 120);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.dtype).toBe('true');
    expect(p.vitals!.hp).toBeLessThan(maxHp * 0.75);
    expect(p.vitals!.hp).toBeGreaterThan(0);
    expect(landings[1]).toBeCloseTo(20, 6);

    // Higher is worse.
    p.vitals!.hp = maxHp;
    game.physics.teleport(p, { x: 0.5, y: FLOOR + 26, z: 0.5 });
    stepSim(game, 150);
    expect(hits[1]!.amount).toBeGreaterThan(hits[0]!.amount * 1.5);
  });

  it('takes no fall damage into water', () => {
    const game = createArena();
    fill(game, -3, FLOOR - 3, -3, 3, FLOOR - 1, 3, B.WATER);
    fill(game, 8, FLOOR, -3, 12, FLOOR, 3, B.WATER);
    const deep = spawnTestPlayer(game, 0.5, FLOOR + 35, 0.5);
    const shallow = spawnWalker(game, 10.5, FLOOR + 35, 0.5);
    const cues: string[] = [];
    game.events.on('sfx', (c) => cues.push(c.name));
    const hits: number[] = [];
    game.events.on('combat:damage', (d) => hits.push(d.amount));
    stepSim(game, 240);
    expect(hits).toHaveLength(0);
    expect(deep.vitals!.hp).toBe(getStat(deep, 'maxHp'));
    expect(deep.body!.mode).toBe('swim');
    expect(cues.filter((c) => c === 'splash')).toHaveLength(2);
    expect(shallow.pos.y).toBe(FLOOR);
  });

  it('burns in lava in half second ticks and wades through it slowly', () => {
    const game = createArena();
    fill(game, -4, FLOOR - 1, -10, 4, FLOOR - 1, 10, B.LAVA);
    fill(game, -4, FLOOR - 2, -10, 4, FLOOR - 2, 10, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR - 1, 8.5);
    const hits: Array<{ tick: number; dtype: string }> = [];
    game.events.on('combat:damage', (d) => hits.push({ tick: game.time.tick, dtype: d.dtype }));
    game.input.moveZ = 1;
    stepSim(game, 20);
    const speed = speedOf(p);
    expect(speed).toBeCloseTo(p.body!.walkSpeed * getStat(p, 'moveSpeed') * MOVE.lavaMul, 6);
    stepSim(game, 100);
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits.every((h) => h.dtype === 'fire')).toBe(true);
    expect(hits[1]!.tick - hits[0]!.tick).toBeGreaterThanOrEqual(30);
    expect(hits[1]!.tick - hits[0]!.tick).toBeLessThanOrEqual(36);
    expect(p.vitals!.hp).toBeLessThan(getStat(p, 'maxHp'));
  });

  it('is pricked by a cactus it leans on', () => {
    const game = createArena();
    fill(game, 0, FLOOR, -3, 0, FLOOR + 2, -3, B.CACTUS);
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    const hits: string[] = [];
    game.events.on('combat:damage', (d) => hits.push(d.dtype));
    stepSim(game, 60);
    expect(hits).toHaveLength(0);
    game.input.moveZ = 1;
    stepSim(game, 90);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]).toBe('physical');
  });

  it('knockback carries a grounded body and can launch it', () => {
    const game = createArena();
    const w = spawnWalker(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    game.physics.applyImpulse(w, 10, 0, 0);
    stepSim(game, 60);
    expect(w.pos.x - 0.5).toBeGreaterThan(1.2);
    expect(speedOf(w)).toBe(0);
    game.physics.applyImpulse(w, 0, 12, 0);
    expect(w.body!.onGround).toBe(false);
    expect(apexOver(game, w, 60)).toBeGreaterThan(2);
  });

  it('teleport clears velocity and fall tracking', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR + 30, 0.5);
    stepSim(game, 70);
    expect(p.vel.y).toBeLessThan(-20);
    game.physics.teleport(p, { x: 3.5, y: FLOOR + 1, z: 3.5 });
    expect(p.vel).toEqual({ x: 0, y: 0, z: 0 });
    expect(p.prevPos).toEqual(p.pos);
    stepSim(game, 60);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
    expect(p.pos).toEqual({ x: 3.5, y: FLOOR, z: 3.5 });
  });
});

describe('state, cues and determinism', () => {
  it('reports locomotion and emits movement cues', () => {
    const game = createArena();
    fill(game, -3, FLOOR - 1, -24, 3, FLOOR - 1, -10, B.GRASS);
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    const cues: Array<{ name: string; pitch: number; volume: number }> = [];
    const effects: string[] = [];
    game.events.on('sfx', (c) => cues.push({ name: c.name, pitch: c.pitch ?? 1, volume: c.volume ?? 1 }));
    game.events.on('vfx', (c) => effects.push(c.name));
    stepSim(game, 5);
    expect(p.visual!.locomotion).toBe('idle');
    game.input.moveZ = 1;
    stepSim(game, 100);
    expect(p.visual!.locomotion).toBe('walk');
    const stone = cues.filter((c) => c.name === 'footstep');
    // 100 ticks at 5.4 blocks/s is 9 blocks: one step per 2.4.
    expect(stone).toHaveLength(3);
    expect(effects).not.toContain('footstep_dust');
    stepSim(game, 100);
    const grass = cues.filter((c) => c.name === 'footstep').slice(-2);
    expect(Math.max(...grass.map((c) => c.pitch))).toBeLessThan(Math.min(...stone.map((c) => c.pitch)));

    game.input.held.sprint = true;
    stepSim(game, 40);
    expect(effects).toContain('footstep_dust');
    game.input.held.sprint = false;
    game.input.moveZ = 0;
    stepSim(game, 20);

    game.input.pressed.jump = true;
    game.input.held.jump = true;
    stepSim(game, 8);
    expect(p.visual!.locomotion).toBe('jump');
    stepSim(game, 26);
    expect(p.visual!.locomotion).toBe('fall');
    stepSim(game, 30);
    expect(p.visual!.locomotion).toBe('idle');
    expect(cues.map((c) => c.name)).toContain('jump');
    const land = cues.filter((c) => c.name === 'land');
    expect(land).toHaveLength(1);
    expect(effects).toContain('dust');
  });

  it('a dead player stays put and is in mode dead until revived', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    const modes: string[] = [];
    game.events.on('player:modeChanged', (m) => modes.push(`${m.previous}>${m.mode}`));
    game.input.moveZ = 1;
    stepSim(game, 30);
    p.vitals!.hp = 0;
    stepSim(game, 20);
    const at = { ...p.pos };
    game.input.pressed.jump = true;
    game.input.pressed.dodge = true;
    stepSim(game, 60);
    expect(p.pos).toEqual(at);
    expect(p.body!.mode).toBe('dead');
    expect(p.visual!.locomotion).toBe('dead');
    expect(game.physics.dodge(p, 1, 0)).toBe(false);
    p.vitals!.hp = 10;
    stepSim(game, 30);
    expect(p.body!.mode).toBe('walk');
    expect(p.pos.z).toBeLessThan(at.z - 1);
    expect(modes).toEqual(['walk>dead', 'dead>walk']);
  });

  it('a staggered body does not act on its intent', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    p.combat!.stagger = 1;
    game.input.moveZ = 1;
    game.input.pressed.jump = true;
    stepSim(game, 20);
    expect(p.pos).toEqual({ x: 0.5, y: FLOOR, z: 0.5 });
    expect(game.physics.dodge(p, 1, 0)).toBe(false);
  });

  it('flyers hold their height, follow the vertical intent and collide', () => {
    const game = createArena();
    fill(game, -3, FLOOR, -24, 3, FLOOR + 12, -8, B.STONE);
    const bird = spawnWalker(game, 0.5, FLOOR + 4, 0.5, { canFly: true, gravityScale: 0, walkSpeed: 6 });
    stepSim(game, 60);
    expect(bird.pos.y).toBe(FLOOR + 4);
    expect(bird.body!.mode).toBe('fly');
    bird.intent!.vertical = 1;
    bird.intent!.z = -1;
    stepSim(game, 180);
    expect(bird.pos.y).toBeGreaterThan(FLOOR + 14);
    expect(bird.pos.z).toBeLessThan(-9);
    bird.intent!.vertical = -1;
    bird.intent!.z = 0;
    stepSim(game, 300);
    expect(bird.pos.y).toBe(FLOOR + 13);
    bird.body!.gravityScale = 1;
    stepSim(game, 5);
    expect(bird.body!.mode).toBe('walk');
  });

  it('two identical runs produce identical positions', () => {
    const run = (): number[] => {
      const game = createArena(21);
      fill(game, -8, FLOOR, -12, 8, FLOOR, -8, B.STONE);
      fill(game, -8, FLOOR, -16, 8, FLOOR + 3, -13, B.STONE);
      fill(game, 6, FLOOR - 3, 2, 12, FLOOR - 1, 8, B.WATER);
      const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
      p.player!.unlocks.glider = 1;
      p.player!.unlocks.doubleJump = 1;
      const others = [spawnWalker(game, 2.5, FLOOR, 1.5), spawnWalker(game, -2.5, FLOOR, -1.5)];
      let s = 12345;
      const rnd = (): number => {
        s = (Math.imul(s, 1103515245) + 12345) >>> 0;
        return s / 4294967296;
      };
      const out: number[] = [];
      stepSim(game, 1500, (i) => {
        if (i % 15 === 0) {
          game.input.moveX = rnd() * 2 - 1;
          game.input.moveZ = rnd() * 2 - 1;
          game.input.cameraYaw = rnd() * 6.28;
          game.input.held.sprint = rnd() < 0.4;
          game.input.held.jump = rnd() < 0.5;
          game.input.pressed.jump = game.input.held.jump;
          game.input.pressed.dodge = rnd() < 0.2;
          for (const o of others) {
            o.intent!.x = rnd() * 2 - 1;
            o.intent!.z = rnd() * 2 - 1;
            o.intent!.jump = rnd() < 0.3;
          }
        }
        if (i % 10 === 0) out.push(p.pos.x, p.pos.y, p.pos.z, p.yaw, p.vitals!.stamina, others[0]!.pos.x, others[1]!.pos.z);
      });
      return out;
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    expect(new Set(a.map((v) => v.toFixed(3))).size).toBeGreaterThan(200);
  });
});
