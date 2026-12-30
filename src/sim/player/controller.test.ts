import { describe, expect, it } from 'vitest';
import { B } from '../../content/blocks';
import { MOVE } from '../physics/tuning';
import { FLOOR, createArena, fill, spawnTestPlayer, stepSim } from '../physics/test-world';

describe('player controller', () => {
  it('moves relative to the camera and keeps analog length', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    const input = game.input;
    input.moveZ = 1;
    stepSim(game, 1);
    expect(p.intent!.x).toBeCloseTo(0, 9);
    expect(p.intent!.z).toBeCloseTo(-1, 9);

    input.cameraYaw = Math.PI / 2;
    stepSim(game, 1);
    expect(p.intent!.x).toBeCloseTo(-1, 9);
    expect(p.intent!.z).toBeCloseTo(0, 9);

    input.moveZ = 0;
    input.moveX = 1;
    stepSim(game, 1);
    expect(p.intent!.x).toBeCloseTo(0, 9);
    expect(p.intent!.z).toBeCloseTo(-1, 9);

    input.moveX = 0.3;
    input.moveZ = 0.4;
    stepSim(game, 1);
    expect(Math.hypot(p.intent!.x, p.intent!.z)).toBeCloseTo(0.5, 9);

    input.moveX = 1;
    input.moveZ = 1;
    stepSim(game, 1);
    expect(Math.hypot(p.intent!.x, p.intent!.z)).toBeCloseTo(1, 9);
  });

  it('walks, turns to face the way it moves and reports the motion', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    game.input.cameraYaw = -Math.PI / 2;
    game.input.moveZ = 1;
    stepSim(game, 60);
    expect(p.pos.x).toBeGreaterThan(4);
    expect(p.pos.z).toBeCloseTo(0.5, 6);
    expect(p.yaw).toBeCloseTo(-Math.PI / 2, 6);
    expect(p.visual!.locomotion).toBe('walk');
  });

  it('faces the camera while attacking or aiming', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    game.input.cameraYaw = 0.6;
    game.input.moveX = 1;
    game.input.held.attack = true;
    stepSim(game, 30);
    expect(p.intent!.faceYaw).toBe(0.6);
    expect(p.yaw).toBeCloseTo(0.6, 6);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeGreaterThan(5);
    game.input.held.attack = false;
    game.input.held.special = true;
    game.input.cameraYaw = -1;
    stepSim(game, 30);
    expect(p.yaw).toBeCloseTo(-1, 6);
    game.input.held.special = false;
    stepSim(game, 30);
    expect(p.intent!.faceYaw).toBeNull();
    expect(p.yaw).not.toBeCloseTo(-1, 1);
  });

  it('jumps, sprints and rolls from the action buttons', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    stepSim(game, 3);
    game.input.pressed.jump = true;
    game.input.held.jump = true;
    stepSim(game, 2);
    expect(p.vel.y).toBeGreaterThan(9);
    game.input.held.jump = false;
    stepSim(game, 60);
    expect(p.body!.onGround).toBe(true);

    game.input.moveZ = 1;
    game.input.held.sprint = true;
    stepSim(game, 20);
    expect(p.intent!.sprint).toBe(true);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeGreaterThan(p.body!.walkSpeed * 1.4);
    game.input.held.sprint = false;
    stepSim(game, 20);

    const stamina = p.vitals!.stamina;
    const from = p.pos.z;
    game.input.pressed.dodge = true;
    stepSim(game, 1);
    expect(p.vitals!.stamina).toBeCloseTo(stamina - MOVE.rollCost, 6);
    expect(p.combat!.iframes).toBeCloseTo(MOVE.rollIframes, 6);
    expect(p.visual!.locomotion).toBe('roll');
    stepSim(game, 25);
    expect(from - p.pos.z).toBeCloseTo(MOVE.rollSpeed * MOVE.rollTime, 1);
  });

  it('rolls backwards relative to the camera when standing still', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    game.input.cameraYaw = Math.PI / 2;
    stepSim(game, 3);
    game.input.pressed.dodge = true;
    stepSim(game, 30);
    // The camera looks towards -X, so backwards is +X.
    expect(p.pos.x - 0.5).toBeCloseTo(MOVE.rollSpeed * MOVE.rollTime, 1);
    expect(p.pos.z).toBeCloseTo(0.5, 6);
  });

  it('remembers a dodge pressed at the very end of a roll', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 20.5);
    game.input.moveZ = 1;
    stepSim(game, 3);
    game.input.pressed.dodge = true;
    stepSim(game, 34);
    expect(p.body!.dashTime).toBe(0);
    game.input.pressed.dodge = true;
    let rolled = false;
    stepSim(game, 12, () => {
      rolled ||= p.body!.dashTime > 0;
    });
    expect(rolled).toBe(true);
  });

  it('ignores input while blocked by a menu', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    const stamina = p.vitals!.stamina;
    game.input.blocked = true;
    game.input.moveZ = 1;
    game.input.held.sprint = true;
    game.input.held.jump = true;
    stepSim(game, 30, () => {
      game.input.pressed.jump = true;
      game.input.pressed.dodge = true;
    });
    expect(p.pos).toEqual({ x: 0.5, y: FLOOR, z: 0.5 });
    expect(p.vitals!.stamina).toBe(stamina);
    expect(p.intent).toMatchObject({ x: 0, z: 0, jump: false, jumpHeld: false, sprint: false, climb: false, faceYaw: null });
    game.input.blocked = false;
    stepSim(game, 30);
    expect(p.pos.z).toBeLessThan(0);
  });

  it('ignores input while dead', () => {
    const game = createArena();
    const p = spawnTestPlayer(game, 0.5, FLOOR, 0.5);
    stepSim(game, 3);
    p.vitals!.hp = 0;
    game.input.moveZ = 1;
    stepSim(game, 30, () => {
      game.input.pressed.jump = true;
      game.input.pressed.dodge = true;
    });
    expect(p.pos).toEqual({ x: 0.5, y: FLOOR, z: 0.5 });
    expect(p.body!.mode).toBe('dead');
    expect(p.intent!.z).toBe(0);
  });

  it('climbs with forward and back, and shuffles with left and right, whatever the camera does', () => {
    const game = createArena();
    fill(game, -6, FLOOR, -10, 6, FLOOR + 12, -6, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR, -4.5);
    game.input.moveZ = 1;
    game.input.pressed.jump = true;
    game.input.held.jump = true;
    stepSim(game, 40);
    expect(p.body!.mode).toBe('climb');
    game.input.held.jump = false;
    // Swing the camera round: on the wall the controls stay tied to the wall.
    game.input.cameraYaw = 2;
    let y = p.pos.y;
    stepSim(game, 30);
    expect(p.pos.y - y).toBeGreaterThan(1);
    game.input.moveZ = -1;
    y = p.pos.y;
    stepSim(game, 30);
    expect(y - p.pos.y).toBeGreaterThan(1);
    game.input.moveZ = 0;
    game.input.moveX = 1;
    const x = p.pos.x;
    y = p.pos.y;
    stepSim(game, 30);
    expect(p.pos.x - x).toBeGreaterThan(0.8);
    expect(p.pos.y).toBeCloseTo(y, 6);
    expect(p.body!.mode).toBe('climb');

    // Dodge lets go, away from the wall.
    game.input.moveX = 0;
    game.input.pressed.dodge = true;
    stepSim(game, 20);
    expect(p.body!.mode).toBe('walk');
    expect(p.pos.z).toBeGreaterThan(-3);
  });

  it('catches a wall when falling against it while pushing forward', () => {
    const game = createArena();
    fill(game, -6, FLOOR, -10, 6, FLOOR + 20, -6, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR + 14, -4.2);
    game.input.moveZ = 1;
    stepSim(game, 60);
    expect(p.body!.mode).toBe('climb');
    expect(p.pos.y).toBeGreaterThan(FLOOR + 8);
  });

  it('opens the glider with jump in the air and steers it with the camera', () => {
    const game = createArena();
    fill(game, -2, FLOOR, 16, 2, FLOOR + 29, 22, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR + 30, 17.5);
    p.player!.unlocks.glider = 1;
    game.input.moveZ = 1;
    stepSim(game, 50);
    expect(p.body!.onGround).toBe(false);
    game.input.pressed.jump = true;
    stepSim(game, 30);
    expect(p.body!.mode).toBe('glide');
    expect(p.intent!.faceYaw).toBe(0);
    expect(p.intent!.vertical).toBe(0);
    game.input.cameraYaw = 1;
    game.input.cameraPitch = -1.2;
    stepSim(game, 40);
    expect(p.intent!.vertical).toBe(-1);
    expect(p.yaw).toBeGreaterThan(0.5);
    expect(p.vel.y).toBeLessThan(-8);
    game.input.cameraPitch = 0.5;
    stepSim(game, 1);
    expect(p.intent!.vertical).toBe(1);
  });

  it('dives with the dodge button while swimming', () => {
    const game = createArena();
    fill(game, -6, FLOOR - 5, -12, 6, FLOOR - 1, -4, B.WATER);
    fill(game, -7, FLOOR - 6, -13, 7, FLOOR - 6, -3, B.STONE);
    const p = spawnTestPlayer(game, 0.5, FLOOR - 1.3, -8.5);
    stepSim(game, 20);
    expect(p.body!.mode).toBe('swim');
    const stamina = p.vitals!.stamina;
    game.input.held.dodge = true;
    game.input.pressed.dodge = true;
    stepSim(game, 60);
    expect(p.body!.submerged).toBe(true);
    expect(p.vitals!.stamina).toBe(stamina);
    game.input.held.dodge = false;
    game.input.held.jump = true;
    stepSim(game, 120);
    expect(p.body!.submerged).toBe(false);
    expect(p.body!.mode).toBe('swim');
  });
});
