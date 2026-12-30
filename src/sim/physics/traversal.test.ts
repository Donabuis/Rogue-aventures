import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { B } from '../../content/blocks';
import { getStat } from '../stats/stats';
import { MOVE } from './tuning';
import { FLOOR, createArena, fill, insideSolid, spawnTestPlayer, spawnWalker, stepSim } from './test-world';

const FLOAT = 1.8 * MOVE.floatDepth;

/** A pool five deep whose surface is `below` blocks under the arena floor. Spans x -6..6, z -12..-4. */
function digPool(game: Game, below = 0): void {
  fill(game, -7, FLOOR - 6, -13, 7, FLOOR - 1, -3, B.STONE);
  fill(game, -6, FLOOR - 5, -12, 6, FLOOR - 1, -4, B.AIR);
  fill(game, -6, FLOOR - 5, -12, 6, FLOOR - 1 - below, -4, B.WATER);
}

function modeLog(game: Game): string[] {
  const modes: string[] = [];
  game.events.on('player:modeChanged', (m) => modes.push(`${m.previous}>${m.mode}`));
  return modes;
}

describe('swimming', () => {
  it('floats at the surface with the head out of the water', () => {
    const game = createArena();
    digPool(game);
    const w = spawnWalker(game, 0.5, FLOOR + 3, -8.5);
    stepSim(game, 20);
    stepSim(game, 60, () => expect(insideSolid(game, w)).toBe(false));
    stepSim(game, 240);
    expect(w.body!.mode).toBe('swim');
    expect(FLOOR - w.pos.y).toBeCloseTo(FLOAT, 2);
    expect(w.body!.inWater).toBe(true);
    expect(w.body!.submerged).toBe(false);
    expect(Math.abs(w.vel.y)).toBeLessThan(0.01);
    const visual = spawnTestPlayer(game, 3.5, FLOOR - FLOAT, -8.5);
    stepSim(game, 10);
    expect(visual.visual!.locomotion).toBe('swim');
  });

  it('dives, swims back up and stays in the water at the surface', () => {
    const game = createArena();
    digPool(game);
    const w = spawnWalker(game, 0.5, FLOOR - FLOAT, -8.5);
    stepSim(game, 10);
    w.intent!.vertical = -1;
    stepSim(game, 90);
    expect(w.body!.submerged).toBe(true);
    expect(w.pos.y).toBe(FLOOR - 5);
    expect(w.body!.mode).toBe('swim');
    w.intent!.vertical = 0;
    w.intent!.jumpHeld = true;
    stepSim(game, 30);
    expect(w.vel.y).toBeCloseTo(MOVE.swimVertical, 6);
    let highest = -Infinity;
    stepSim(game, 240, () => {
      highest = Math.max(highest, w.pos.y);
    });
    expect(w.body!.submerged).toBe(false);
    expect(w.body!.mode).toBe('swim');
    expect(highest).toBeLessThan(FLOOR - FLOAT + 0.5);
    w.intent!.jumpHeld = false;
    stepSim(game, 120);
    expect(FLOOR - w.pos.y).toBeCloseTo(FLOAT, 2);
  });

  it('swims at about 60% of walking speed, scaled by the swimSpeed stat', () => {
    const game = createArena();
    digPool(game);
    const p = spawnTestPlayer(game, 0.5, FLOOR - FLOAT, -5);
    game.input.moveZ = 1;
    stepSim(game, 30);
    const from = p.pos.z;
    stepSim(game, 60);
    const target = p.body!.walkSpeed * MOVE.swimMul * getStat(p, 'swimSpeed');
    expect(Math.abs(from - p.pos.z - target) / target).toBeLessThan(0.05);
  });

  it('swims straight out onto a bank level with the water', () => {
    const game = createArena();
    digPool(game);
    const p = spawnTestPlayer(game, 0.5, FLOOR, -2.5);
    const modes = modeLog(game);
    game.input.moveZ = 1;
    stepSim(game, 300, () => {
      expect(insideSolid(game, p)).toBe(false);
      if (p.pos.z < -14) game.input.moveZ = 0;
    });
    expect(modes).toEqual(['walk>swim', 'swim>walk']);
    expect(p.pos.y).toBe(FLOOR);
    expect(p.pos.z).toBeLessThan(-13);
    expect(p.body!.inWater).toBe(false);
  });

  it('needs a jump to climb out over a rim above the water', () => {
    const game = createArena();
    digPool(game, 1);
    const p = spawnTestPlayer(game, 0.5, FLOOR - 1 - FLOAT, -10.5);
    game.input.moveZ = 1;
    stepSim(game, 180);
    expect(p.body!.mode).toBe('swim');
    expect(p.pos.z).toBeCloseTo(-12 + 0.35, 6);
    game.input.pressed.jump = true;
    game.input.held.jump = true;
    stepSim(game, 60, () => expect(insideSolid(game, p)).toBe(false));
    expect(p.body!.mode).toBe('walk');
    expect(p.pos.y).toBe(FLOOR);
    expect(p.pos.z).toBeLessThan(-12.3);
    expect(p.body!.onGround).toBe(true);
  });

  it('climbs out of a pool whose walls are too high to pull up onto', () => {
    const game = createArena();
    digPool(game, 3);
    const p = spawnTestPlayer(game, 0.5, FLOOR - 3 - FLOAT, -10.5);
    const modes = modeLog(game);
    game.input.moveZ = 1;
    stepSim(game, 60);
    expect(p.body!.mode).toBe('swim');
    game.input.held.jump = true;
    game.input.pressed.jump = true;
    stepSim(game, 200, () => {
      expect(insideSolid(game, p)).toBe(false);
      if (p.pos.z < -12.5) game.input.moveZ = 0;
    });
    expect(modes[0]).toBe('walk>swim');
    expect(modes.at(-1)).toBe('climb>walk');
    expect(p.pos.y).toBe(FLOOR);
    expect(p.body!.onGround).toBe(true);
  });

  it('takes hold of a high bank straight from the water when jump is already held', () => {
    const game = createArena();
    digPool(game, 3);
    const p = spawnTestPlayer(game, 0.5, FLOOR - 3 - FLOAT, -10.5);
    const modes = modeLog(game);
    game.input.moveZ = 1;
    game.input.held.jump = true;
    stepSim(game, 50);
    expect(modes).toEqual(['walk>swim', 'swim>climb']);
    expect(p.pos.y).toBeGreaterThan(FLOOR - 3 - FLOAT + 0.5);
    // Climbing back down ends in the water.
    game.input.held.jump = false;
    game.input.moveZ = -1;
    stepSim(game, 120);
    expect(p.body!.mode).toBe('swim');
  });

  it('wades through shallow water without swimming', () => {
    const game = createArena();
    fill(game, -6, FLOOR - 1, -12, 6, FLOOR - 1, -4, B.WATER);
    fill(game, -6, FLOOR - 2, -12, 6, FLOOR - 2, -4, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR, -2.5);
    const modes = modeLog(game);
    game.input.moveZ = 1;
    let slowest = Infinity;
    stepSim(game, 260, (i) => {
      if (i > 60 && p.body!.inWater) slowest = Math.min(slowest, Math.hypot(p.vel.x, p.vel.z));
      if (p.pos.z < -14) game.input.moveZ = 0;
    });
    expect(modes).toEqual([]);
    expect(slowest).toBeLessThan(p.body!.walkSpeed * getStat(p, 'moveSpeed') * 0.8);
    expect(p.pos.z).toBeLessThan(-13);
    expect(p.pos.y).toBe(FLOOR);
  });

  it('lets bodies that cannot swim sink and walk on the bottom', () => {
    const game = createArena();
    digPool(game);
    const golem = spawnWalker(game, 0.5, FLOOR + 1, -8.5, { canSwim: false });
    stepSim(game, 200);
    expect(golem.pos.y).toBe(FLOOR - 5);
    expect(golem.body!.mode).toBe('walk');
    expect(golem.body!.submerged).toBe(true);
  });
});

describe('climbing', () => {
  /** A wall `height` blocks tall whose face is at z = -5, with the player standing in front of it. */
  function atWall(height: number): { game: Game; p: Entity; modes: string[] } {
    const game = createArena();
    fill(game, -4, FLOOR, -10, 4, FLOOR + height - 1, -6, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR, -4.5);
    const modes = modeLog(game);
    game.input.moveZ = 1;
    stepSim(game, 10);
    return { game, p, modes };
  }

  it('climbs a six block wall and pulls up onto the top', () => {
    const { game, p, modes } = atWall(6);
    expect(p.body!.againstWall).toBe(true);
    const stamina = p.vitals!.stamina;
    let lowest = stamina;
    game.input.pressed.jump = true;
    game.input.held.jump = true;
    let climbTicks = 0;
    let sawClimbAnim = false;
    stepSim(game, 200, () => {
      lowest = Math.min(lowest, p.vitals!.stamina);
      if (p.body!.mode === 'climb') {
        climbTicks++;
        expect(p.body!.againstWall).toBe(true);
        sawClimbAnim ||= p.visual!.locomotion === 'climb';
      }
      expect(insideSolid(game, p)).toBe(false);
      if (p.pos.z < -7) game.input.moveZ = 0;
    });
    expect(modes).toEqual(['walk>climb', 'climb>walk']);
    expect(p.pos.y).toBe(FLOOR + 6);
    expect(p.body!.onGround).toBe(true);
    expect(p.pos.z).toBeLessThan(-5.4);
    expect(sawClimbAnim).toBe(true);
    // The jump covers the first two blocks; the rest is climbed at about 2.6 blocks a second.
    expect(climbTicks).toBeGreaterThan(40);
    expect(climbTicks).toBeLessThan(90);
    expect(stamina - lowest).toBeCloseTo((climbTicks / 60) * (MOVE.climbDrain / getStat(p, 'climbSpeed')), 0);
  });

  it('drains stamina while climbing and falls when it runs out', () => {
    const { game, p } = atWall(14);
    p.vitals!.stamina = 15;
    p.vitals!.staminaDelay = 1;
    game.input.pressed.jump = true;
    game.input.held.jump = true;
    let highest = 0;
    let drained = 0;
    let last = p.vitals!.stamina;
    let climbTicks = 0;
    stepSim(game, 420, () => {
      highest = Math.max(highest, p.pos.y - FLOOR);
      if (p.body!.mode === 'climb') {
        climbTicks++;
        drained += last - p.vitals!.stamina;
      }
      last = p.vitals!.stamina;
      if (climbTicks > 0 && p.body!.mode !== 'climb') game.input.held.jump = false;
    });
    const perSecond = (drained * 60) / climbTicks;
    expect(perSecond).toBeCloseTo(MOVE.climbDrain / getStat(p, 'climbSpeed'), 1);
    expect(highest).toBeGreaterThan(4);
    expect(highest).toBeLessThan(10);
    expect(p.body!.mode).toBe('walk');
    expect(p.pos.y).toBe(FLOOR);
  });

  it('climbs at about 2.6 blocks a second, sideways too, and stops at the end of the wall', () => {
    const game = createArena();
    fill(game, -2, FLOOR, -10, 2, FLOOR + 12, -6, B.STONE);
    const w = spawnWalker(game, 0.5, FLOOR, -4.65, { canClimb: true });
    w.intent!.z = -1;
    w.intent!.climb = true;
    stepSim(game, 10);
    expect(w.body!.mode).toBe('climb');
    const y = w.pos.y;
    stepSim(game, 60);
    expect(w.pos.y - y).toBeCloseTo(MOVE.climbSpeed, 1);
    expect(w.yaw).toBeCloseTo(0, 6);
    w.intent!.z = 0;
    w.intent!.x = 1;
    const x = w.pos.x;
    stepSim(game, 30);
    expect(w.pos.x - x).toBeCloseTo(MOVE.climbSpeed * MOVE.climbSideMul * 0.5, 1);
    stepSim(game, 120);
    expect(w.body!.mode).toBe('climb');
    expect(w.pos.x).toBeLessThan(3);
    w.intent!.x = 0;
    w.intent!.vertical = -1;
    stepSim(game, 600);
    expect(w.body!.mode).toBe('walk');
    expect(w.pos.y).toBe(FLOOR);
  });

  it('kicks off the wall on jump and lets go on a dodge', () => {
    const game = createArena();
    fill(game, -2, FLOOR, -10, 2, FLOOR + 12, -6, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR, -4.65);
    p.intent!.z = -1;
    p.intent!.climb = true;
    const climb = (): void => {
      const physics = game.getSystem('physics')!;
      for (let i = 0; i < 90; i++) {
        game.entities.beginTick(1 / 60);
        physics.update(1 / 60);
        game.entities.endTick();
        game.time.tick++;
      }
    };
    climb();
    expect(p.body!.mode).toBe('climb');
    const y = p.pos.y;
    p.intent!.jump = true;
    p.intent!.z = 0;
    p.intent!.climb = false;
    game.getSystem('physics')!.update(1 / 60);
    p.intent!.jump = false;
    expect(p.body!.mode).toBe('walk');
    expect(p.vel.z).toBeCloseTo(MOVE.wallKickSpeed, 0);
    expect(p.vel.y).toBeGreaterThan(8);
    expect(p.pos.y).toBeGreaterThan(y);

    game.physics.teleport(p, { x: 0.5, y: FLOOR, z: -4.65 });
    p.intent!.z = -1;
    p.intent!.climb = true;
    climb();
    expect(p.body!.mode).toBe('climb');
    expect(game.physics.dodge(p, 0, 1)).toBe(true);
    expect(p.body!.mode).toBe('walk');
    p.intent!.climb = false;
    p.intent!.z = 0;
    game.getSystem('physics')!.update(1 / 60);
    expect(p.pos.z).toBeGreaterThan(-4.6);
  });

  it('anything climbs ladders and vines, without stamina', () => {
    const game = createArena();
    fill(game, -2, FLOOR, -10, 2, FLOOR + 5, -6, B.STONE);
    fill(game, 0, FLOOR, -5, 0, FLOOR + 5, -5, B.LADDER);
    const beast = spawnWalker(game, 0.5, FLOOR, -2.5);
    const p = spawnTestPlayer(game, 0.5, FLOOR, 3.5);
    p.body!.canClimb = false;
    beast.intent!.z = -1;
    let sawClimb = false;
    stepSim(game, 240, () => {
      sawClimb ||= beast.body!.mode === 'climb';
      if (beast.pos.z < -6.5) beast.intent!.z = 0;
    });
    expect(sawClimb).toBe(true);
    expect(beast.pos.y).toBe(FLOOR + 6);
    expect(beast.pos.z).toBeLessThan(-6);
    expect(beast.body!.mode).toBe('walk');

    const stamina = p.vitals!.stamina;
    game.input.moveZ = 1;
    stepSim(game, 160);
    expect(p.body!.mode).toBe('climb');
    expect(p.pos.y).toBeGreaterThan(FLOOR + 2);
    expect(p.vitals!.stamina).toBe(stamina);
    // Letting go of everything slides down slowly.
    game.input.moveZ = 0;
    const y = p.pos.y;
    stepSim(game, 30);
    expect(y - p.pos.y).toBeCloseTo(MOVE.ladderSlide * 0.5, 1);
  });
});

describe('gliding', () => {
  /** A long strip of floor with a tower at its start; the player stands on the tower facing down the strip. */
  function onTower(height: number, glider: boolean): { game: Game; p: Entity } {
    const game = createArena();
    game.world.ensureArea(0, -110, 110);
    fill(game, -3, FLOOR - 1, -200, 3, FLOOR - 1, -24, B.STONE);
    fill(game, -3, FLOOR, -200, 3, FLOOR + height + 6, -24, B.AIR);
    fill(game, -2, FLOOR, 16, 2, FLOOR + height - 1, 22, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR + height, 17.5);
    if (glider) p.player!.unlocks.glider = 1;
    return { game, p };
  }

  /** Walk off the tower, optionally open the glider, and return the landing spot. */
  function leap(game: Game, p: Entity, open: boolean, each?: (tick: number) => void): { distance: number; ticks: number } {
    game.input.moveZ = 1;
    let pressed = false;
    let ticks = 0;
    let landed = false;
    stepSim(game, 1500, (i) => {
      if (landed) return;
      game.input.pressed.jump = false;
      if (open && !pressed && !p.body!.onGround && p.body!.airTime > 0.25) {
        game.input.pressed.jump = true;
        pressed = true;
      }
      if (pressed || !open) each?.(i);
      if (p.pos.z < 15 && p.body!.onGround) {
        landed = true;
        ticks = i;
        game.input.moveZ = 0;
      }
    });
    return { distance: 16 - p.pos.z, ticks };
  }

  it('covers far more ground than a plain fall and lands unharmed', () => {
    const fall = onTower(20, false);
    const hits: number[] = [];
    fall.game.events.on('combat:damage', (d) => hits.push(d.amount));
    const plain = leap(fall.game, fall.p, true);
    expect(hits).toHaveLength(1);
    expect(plain.distance).toBeLessThan(10);

    const { game, p } = onTower(20, true);
    const modes = modeLog(game);
    const cues: string[] = [];
    const landings: number[] = [];
    game.events.on('sfx', (c) => cues.push(c.name));
    game.events.on('combat:damage', (d) => hits.push(d.amount));
    game.events.on('player:landed', (l) => landings.push(l.fallDistance));
    let sink = 0;
    let samples = 0;
    const glide = leap(game, p, true, () => {
      if (p.body!.mode !== 'glide') return;
      expect(p.visual!.attachment).toBe('glider');
      expect(p.visual!.locomotion).toBe('glide');
      if (p.body!.airTime > 1.5) {
        sink -= p.vel.y;
        samples++;
        expect(Math.hypot(p.vel.x, p.vel.z)).toBeCloseTo(MOVE.glideSpeed * getStat(p, 'glideSpeed'), 6);
      }
    });
    expect(sink / samples).toBeCloseTo(MOVE.glideSink, 6);
    expect(glide.distance).toBeGreaterThan(plain.distance * 8);
    expect(hits).toHaveLength(1);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
    expect(landings.at(-1)).toBeLessThan(0.5);
    stepSim(game, 5);
    expect(modes).toEqual(['walk>glide', 'glide>walk']);
    expect(p.visual!.attachment).toBeNull();
    expect(cues).toContain('glide_open');
    expect(cues).toContain('glide_close');
  });

  it('closes on a second jump press and falls from there', () => {
    const { game, p } = onTower(30, true);
    game.input.moveZ = 1;
    stepSim(game, 60);
    expect(p.body!.onGround).toBe(false);
    game.input.pressed.jump = true;
    stepSim(game, 90);
    expect(p.body!.mode).toBe('glide');
    const y = p.pos.y;
    game.input.pressed.jump = true;
    stepSim(game, 2);
    expect(p.body!.mode).toBe('walk');
    expect(p.visual!.attachment).toBeNull();
    const landings: number[] = [];
    game.events.on('player:landed', (l) => landings.push(l.fallDistance));
    stepSim(game, 200);
    expect(landings[0]).toBeCloseTo(y - FLOOR, 0);
  });

  it('dives for speed, pulls up to bleed it, and banks into turns', () => {
    const { game, p } = onTower(30, false);
    p.body!.canGlide = true;
    p.intent!.z = -1;
    const physics = game.getSystem('physics')!;
    const run = (ticks: number): void => {
      for (let i = 0; i < ticks; i++) {
        game.entities.beginTick(1 / 60);
        physics.update(1 / 60);
        game.entities.endTick();
        game.time.tick++;
      }
    };
    run(40);
    p.intent!.glide = true;
    run(90);
    expect(p.body!.mode).toBe('glide');
    const cruise = Math.hypot(p.vel.x, p.vel.z);
    expect(p.vel.y).toBeCloseTo(-MOVE.glideSink, 6);

    p.intent!.vertical = -1;
    run(60);
    const diving = Math.hypot(p.vel.x, p.vel.z);
    expect(diving).toBeGreaterThan(cruise + 6);
    expect(p.vel.y).toBeLessThan(-10);

    p.intent!.vertical = 1;
    run(45);
    expect(p.vel.y).toBeGreaterThan(0);
    run(120);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeLessThan(cruise * 0.7);
    expect(p.vel.y).toBeLessThan(-MOVE.glideSink);

    p.intent!.vertical = 0;
    run(120);
    p.intent!.faceYaw = Math.PI / 2;
    run(1);
    expect(Math.abs(p.yaw)).toBeLessThan(0.01);
    run(20);
    expect(p.yaw).toBeGreaterThan(0.3);
    expect(p.yaw).toBeLessThan(1.2);
    run(100);
    expect(p.yaw).toBeCloseTo(Math.PI / 2, 2);
    expect(p.vel.x).toBeLessThan(-9);

    // Opened by intent, so letting go of it closes the glider.
    p.intent!.glide = false;
    run(2);
    expect(p.body!.mode).toBe('walk');

    // A dodge closes it too.
    p.intent!.glide = true;
    run(30);
    expect(p.body!.mode).toBe('glide');
    expect(game.physics.dodge(p, 1, 0)).toBe(true);
    expect(p.body!.mode).toBe('walk');
    expect(p.visual!.attachment).toBeNull();
  });

  it('does not open without the unlock or right above the ground', () => {
    const locked = onTower(20, false);
    leap(locked.game, locked.p, true, () => expect(locked.p.body!.mode).toBe('walk'));

    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    p.player!.unlocks.glider = 1;
    stepSim(game, 3);
    game.input.pressed.jump = true;
    stepSim(game, 41);
    // Coming down, a metre above the floor: the press is kept for a jump instead.
    expect(p.pos.y - FLOOR).toBeLessThan(1.2);
    expect(p.vel.y).toBeLessThan(0);
    game.input.pressed.jump = true;
    let glided = false;
    let rejumped = false;
    stepSim(game, 20, () => {
      glided ||= p.body!.mode === 'glide';
      rejumped ||= p.vel.y > 5;
    });
    expect(glided).toBe(false);
    expect(rejumped).toBe(true);
  });
});
