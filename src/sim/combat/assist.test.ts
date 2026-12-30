import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { Action } from '../../core/input';
import { B } from '../../content/blocks';
import { FLOOR, createArena, fill } from '../physics/test-world';
import { LOCK_BREAK_RANGE, LOCK_RANGE, MELEE_ASSIST_ANGLE, MELEE_ASSIST_RANGE, RANGED_ASSIST_ANGLE } from './input';
import { chestY } from './shared';
import { aimAlong, createRig, lost, runUntilIdle, spawnDummy, ticks } from './test-rig';

/** The player stands at (0.5, 0.5); these place a dummy relative to it. Forward is -Z, left is -X. */
const at = (game: Game, left: number, forward: number, opts: Parameters<typeof spawnDummy>[3] = {}): Entity =>
  spawnDummy(game, 0.5 - left, 0.5 - forward, { hp: 5000, ...opts });

function tap(game: Game, button: Action): void {
  game.input.pressed[button] = true;
  game.tick();
}

/** Start a basic attack and report where it is aimed. */
function swing(game: Game, p: Entity): { x: number; z: number; target: number | null } {
  tap(game, 'attack');
  const a = p.combat!.action!;
  return { x: a.aim.x, z: a.aim.z, target: a.targetId };
}

describe('melee aim assist', () => {
  it('turns a swing to an enemy beside the character while the camera faces forward', () => {
    const { game, p } = createRig('vanguard');
    const side = at(game, 2.4, 0);
    const aim = swing(game, p);
    expect(aim.target).toBe(side.id);
    expect(aim.x).toBeCloseTo(-1, 6);
    expect(aim.z).toBeCloseTo(0, 6);
    runUntilIdle(game, p);
    expect(lost(side)).toBeGreaterThan(0);
    // The character turned to face it.
    expect(p.yaw).toBeCloseTo(Math.PI / 2, 1);
  });

  it('ignores an enemy behind the character and keeps the camera heading', () => {
    const { game, p } = createRig('vanguard');
    const behind = at(game, 0, -2.2);
    const aim = swing(game, p);
    expect(aim.target).toBeNull();
    expect(aim.x).toBeCloseTo(0, 6);
    expect(aim.z).toBeCloseTo(-1, 6);
    runUntilIdle(game, p);
    expect(lost(behind)).toBe(0);
    expect(p.yaw).toBeCloseTo(0, 6);
  });

  it('only looks within its range and cone', () => {
    const { game, p } = createRig('vanguard');
    // Just outside the range (measured to the edge of the 0.4 wide body).
    const far = at(game, 0, MELEE_ASSIST_RANGE + 0.6);
    expect(swing(game, p).target).toBeNull();
    runUntilIdle(game, p);
    far.pos.z += 0.4;
    expect(swing(game, p).target).toBe(far.id);
    runUntilIdle(game, p);
    far.removed = true;
    game.run(2);

    const edge = MELEE_ASSIST_ANGLE + 0.1;
    const outside = at(game, Math.sin(edge) * 2, Math.cos(edge) * 2);
    expect(swing(game, p).target).toBeNull();
    runUntilIdle(game, p);
    const inside = MELEE_ASSIST_ANGLE - 0.1;
    outside.pos.x = 0.5 - Math.sin(inside) * 2;
    outside.pos.z = 0.5 - Math.cos(inside) * 2;
    expect(swing(game, p).target).toBe(outside.id);
  });

  it('prefers the enemy closest to the crosshair, then the nearer one', () => {
    const { game, p } = createRig('vanguard');
    const nearSide = at(game, 1.4, 0.3);
    const ahead = at(game, -0.8, 3.6);
    expect(swing(game, p).target).toBe(ahead.id);
    runUntilIdle(game, p);
    nearSide.removed = true;
    game.run(ticks(1));

    // Two enemies in line with the crosshair: the nearer one.
    const front = at(game, 0, 1.8);
    expect(swing(game, p).target).toBe(front.id);
  });

  it('follows the camera, not the way the character happens to face', () => {
    const { game, p } = createRig('vanguard');
    const west = at(game, 2.2, 0);
    const east = at(game, -2.2, 0);
    aimAlong(game, p, 1, 0);
    expect(swing(game, p).target).toBe(east.id);
    runUntilIdle(game, p);
    expect(lost(east)).toBeGreaterThan(0);
    expect(lost(west)).toBe(0);
  });

  it('does not reach through a wall', () => {
    const { game, p } = createRig('vanguard');
    at(game, 2.4, 0);
    fill(game, -1, FLOOR, -1, -1, FLOOR + 3, 1, B.STONE);
    expect(swing(game, p).target).toBeNull();
  });

  it('leaves peaceful wildlife alone until it turns on the player', () => {
    const { game, p } = createRig('vanguard');
    const deer = at(game, 2.2, 0.4, { team: 'neutral' });
    const pet = at(game, -2.2, 0.4, { team: 'friendly' });
    expect(swing(game, p).target).toBeNull();
    runUntilIdle(game, p);
    deer.combat!.targetId = p.id;
    pet.combat!.targetId = p.id;
    expect(swing(game, p).target).toBe(deer.id);
  });

  it('a loadout swing checks the way the character faces first, then the camera', () => {
    const { game, p } = createRig('vanguard');
    const started: string[] = [];
    game.events.on('combat:abilityStarted', (e) => started.push(e.ability));
    // Camera east, character still facing north, the only enemy to the east: the bash goes east.
    const east = at(game, -2.4, 0);
    aimAlong(game, p, 1, 0);
    tap(game, 'ability1');
    expect(started).toEqual(['vanguard_bash']);
    expect(p.combat!.action!.targetId).toBe(east.id);
    expect(p.combat!.action!.aim.x).toBeCloseTo(1, 6);
  });

  it('does not bend abilities that are not swings', () => {
    const { game, p } = createRig('runeweaver');
    at(game, 2.2, 0);
    tap(game, 'special');
    const a = p.combat!.action!;
    expect(a.ability).toBe('runeweaver_blink');
    expect(a.targetId).toBeNull();
    expect(a.aim.z).toBeCloseTo(-1, 6);
  });
});

describe('ranged aim assist', () => {
  /** Aim the crosshair `degrees` to the right of a dummy standing 20 blocks ahead, then shoot. */
  function shootNear(game: Game, p: Entity, degrees: number): ReturnType<typeof swing> & { point: { x: number; y: number; z: number } | undefined } {
    const off = (degrees * Math.PI) / 180;
    aimAlong(game, p, Math.sin(off), -Math.cos(off));
    tap(game, 'attack');
    const a = p.combat!.action!;
    return { x: a.aim.x, z: a.aim.z, target: a.targetId, point: a.point };
  }

  it('pulls a near miss onto the chest of the enemy', () => {
    const { game, p } = createRig('wayfarer');
    const d = at(game, 0, 20);
    const degrees = ((RANGED_ASSIST_ANGLE * 180) / Math.PI) * 0.85;
    const shot = shootNear(game, p, degrees);
    expect(shot.target).toBe(d.id);
    expect(shot.point).toBeDefined();
    expect(shot.point!.x).toBeCloseTo(d.pos.x, 6);
    expect(shot.point!.y).toBeCloseTo(chestY(d), 6);
    expect(shot.point!.z).toBeCloseTo(d.pos.z, 6);
    expect(shot.x).toBeCloseTo(0, 6);
    game.run(ticks(1));
    expect(lost(d)).toBeGreaterThan(0);
  });

  it('leaves a clear miss alone, and widens for thumbsticks and touch', () => {
    const { game, p } = createRig('wayfarer');
    const d = at(game, 0, 20);
    const degrees = ((RANGED_ASSIST_ANGLE * 180) / Math.PI) * 1.4;
    const miss = shootNear(game, p, degrees);
    expect(miss.point!.x).toBeGreaterThan(d.pos.x + 0.9);
    game.run(ticks(1.5));
    expect(lost(d)).toBe(0);

    game.input.aimAssist = 1.6;
    const hit = shootNear(game, p, degrees);
    expect(hit.target).toBe(d.id);
    expect(hit.point!.x).toBeCloseTo(d.pos.x, 6);
    runUntilIdle(game, p);

    game.input.aimAssist = 0;
    expect(shootNear(game, p, 2).point!.y).not.toBeCloseTo(chestY(d), 3);
  });

  it('a crosshair resting on the edge of an enemy goes for its chest, unless the assist is off', () => {
    const { game, p } = createRig('wayfarer');
    const d = at(game, 0, 6);
    // 0.55 blocks off centre: outside the 0.4 body, inside the box the crosshair sees.
    aimAlong(game, p, 0, -1);
    game.input.aimOrigin.x += 0.55;
    tap(game, 'attack');
    const a = p.combat!.action!;
    expect(a.targetId).toBe(d.id);
    expect(a.point!.x).toBeCloseTo(d.pos.x, 6);
    expect(a.point!.y).toBeCloseTo(chestY(d), 6);
    game.run(ticks(0.6));
    expect(lost(d)).toBeGreaterThan(0);
    runUntilIdle(game, p);

    game.input.aimAssist = 0;
    tap(game, 'attack');
    expect(p.combat!.action!.point!.x).toBeCloseTo(d.pos.x + 0.55, 6);
  });

  it('needs a line of sight and a hostile', () => {
    const { game, p } = createRig('wayfarer');
    const d = at(game, 0, 20, { team: 'neutral' });
    const degrees = ((RANGED_ASSIST_ANGLE * 180) / Math.PI) * 0.85;
    expect(shootNear(game, p, degrees).point!.x).toBeGreaterThan(d.pos.x + 0.5);
    runUntilIdle(game, p);
    d.combat!.team = 'hostile';
    fill(game, -1, FLOOR, -12, 1, FLOOR + 4, -12, B.STONE);
    const blocked = shootNear(game, p, degrees);
    expect(blocked.target).toBeNull();
    expect(blocked.point!.z).toBeGreaterThan(-12.5);
  });
});

describe('lock-on', () => {
  it('locks the enemy nearest the crosshair and lets go when pressed again', () => {
    const { game, p } = createRig('vanguard');
    at(game, 6, 10);
    const centre = at(game, -1, 12);
    at(game, 0, 5, { team: 'neutral' });
    expect(p.combat!.targetId).toBeNull();
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(centre.id);
    game.run(ticks(0.5));
    expect(p.combat!.targetId).toBe(centre.id);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBeNull();
  });

  it('finds nothing beyond its range, behind a wall or while a menu is open', () => {
    const { game, p } = createRig('vanguard');
    const far = spawnDummy(game, 0.5, 0.5 - 14);
    far.pos.z = 0.5 - (LOCK_RANGE + 2);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBeNull();

    far.pos.z = 0.5 - 14;
    game.run(2);
    fill(game, -2, FLOOR, -6, 3, FLOOR + 4, -6, B.STONE);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBeNull();

    fill(game, -2, FLOOR, -6, 3, FLOOR + 4, -6, B.AIR);
    game.input.blocked = true;
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBeNull();
    game.input.blocked = false;
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(far.id);
  });

  it('aims swings and shots at the locked target wherever the camera looks', () => {
    const { game, p } = createRig('vanguard');
    const target = at(game, -2.2, 0.2);
    const other = at(game, 0, 2);
    aimAlong(game, p, 1, -0.1);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(target.id);
    aimAlong(game, p, 0, -1);
    expect(swing(game, p).target).toBe(target.id);
    runUntilIdle(game, p);
    expect(lost(target)).toBeGreaterThan(0);
    expect(lost(other)).toBe(0);

    const bow = createRig('wayfarer');
    const mark = spawnDummy(bow.game, 10.5, 0.5, { hp: 5000 });
    aimAlong(bow.game, bow.p, 1, 0);
    tap(bow.game, 'lockOn');
    expect(bow.p.combat!.targetId).toBe(mark.id);
    aimAlong(bow.game, bow.p, 0, -1);
    tap(bow.game, 'attack');
    const a = bow.p.combat!.action!;
    expect(a.targetId).toBe(mark.id);
    expect(a.point!.y).toBeCloseTo(chestY(mark), 6);
    expect(a.aim.x).toBeGreaterThan(0.99);
    bow.game.run(ticks(1));
    expect(lost(mark)).toBeGreaterThan(0);
  });

  it('ends when the target dies, leaves the range or the player dies', () => {
    const { game, p } = createRig('vanguard');
    const d = at(game, 0, 6);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(d.id);
    game.combat.kill(d, p);
    game.tick();
    expect(p.combat!.targetId).toBeNull();

    const e = at(game, 0, 8);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(e.id);
    // Past the acquire range the lock still holds, up to the break range.
    e.pos.z = 0.5 - (LOCK_RANGE + 3);
    game.tick();
    expect(p.combat!.targetId).toBe(e.id);
    e.pos.z = 0.5 - (LOCK_BREAK_RANGE + 1);
    game.tick();
    expect(p.combat!.targetId).toBeNull();

    e.pos.z = 0.5 - 8;
    game.run(2);
    tap(game, 'lockOn');
    expect(p.combat!.targetId).toBe(e.id);
    game.combat.kill(p);
    game.tick();
    expect(p.combat!.targetId).toBeNull();
  });

  it('is saved with the player, and a reload drops a lock whose target no longer exists', () => {
    const { game, p } = createRig('vanguard');
    const d = at(game, 0, 6);
    tap(game, 'lockOn');
    const data = game.save();
    expect(data.entities.find((e) => e.id === p.id)!.combat!.targetId).toBe(d.id);

    const again = createArena(game.seed);
    again.flags.ambientSpawnsOff = 1;
    again.load(data);
    expect(again.player!.combat!.targetId).toBe(d.id);
    again.tick();
    expect(again.player!.combat!.targetId).toBeNull();
  });
});
