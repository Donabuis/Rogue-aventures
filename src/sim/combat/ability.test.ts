import { describe, expect, it, vi } from 'vitest';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { abilities } from '../../content';
import { B } from '../../content/blocks';
import { FLOOR, fill } from '../physics/test-world';
import { getStat, setBaseStats } from '../stats/stats';
import { createRig, lost, record, refill, runUntilIdle, spawnDummy, ticks } from './test-rig';
import type { AbilityDef, AbilityEffect } from './types';

const FORWARD = { x: 0, y: 0, z: -1 };
const deg = (d: number): number => (d * Math.PI) / 180;

/** Register a throwaway ability that does exactly the given effects. */
function testAbility(key: string, effects: AbilityEffect[], over: Partial<AbilityDef> = {}): string {
  abilities.register({
    key, name: key, description: 'Test ability.', icon: 'star', kind: 'active', cooldown: 0, windup: 0.1, recovery: 0.1, range: 30, anim: 'cast', effects,
    ...over,
  });
  return key;
}

const projectiles = (game: Game): Entity[] => game.entities.ofKind('projectile');

describe('ability pipeline', () => {
  it('runs windup, fires, recovers, and keeps the action for the whole time', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2.5);
    const log: string[] = [];
    game.events.on('combat:abilityStarted', (e) => log.push(`start:${e.ability}`));
    game.events.on('combat:abilityFired', (e) => log.push(`fire:${e.ability}`));
    game.events.on('combat:damage', (e) => log.push(`hit:${e.ability}`));

    expect(game.combat.useAbility(p, 'vanguard_cleave', FORWARD)).toBe(true);
    expect(log).toEqual(['start:vanguard_cleave']);
    expect(p.combat!.action).toMatchObject({ ability: 'vanguard_cleave', phase: 'windup' });
    expect(p.visual!.action).toMatchObject({ name: 'heavy' });
    expect(p.visual!.action!.duration).toBeCloseTo(0.85, 6);
    expect(game.combat.useAbility(p, 'vanguard_slash1', FORWARD)).toBe(false);

    // Windup 0.4 s: nothing lands before it is over, and the user stands still meanwhile.
    game.input.moveX = 1;
    game.run(ticks(0.4) - 1);
    expect(lost(d)).toBe(0);
    expect(p.intent!.x).toBe(0);
    expect(Math.abs(p.pos.x - 0.5)).toBeLessThan(1e-6);
    game.run(2);
    expect(lost(d)).toBeGreaterThan(0);
    expect(log).toEqual(['start:vanguard_cleave', 'fire:vanguard_cleave', 'hit:vanguard_cleave']);
    expect(p.combat!.action).not.toBeNull();
    expect(p.combat!.cooldowns.vanguard_cleave).toBeGreaterThan(8.9);

    game.run(ticks(0.45) - 3);
    expect(p.combat!.action).toMatchObject({ phase: 'recovery' });
    game.run(4);
    expect(p.combat!.action).toBeNull();
    game.run(ticks(0.2));
    expect(p.pos.x).toBeGreaterThan(0.6);
  });

  it('turns the user towards the aim, and mobile abilities allow walking', () => {
    const { game, p } = createRig('wayfarer');
    game.combat.useAbility(p, 'wayfarer_piercer', { x: 1, y: 0, z: 0 });
    game.run(ticks(0.35));
    expect(p.intent!.x).toBe(0);
    expect(p.yaw).toBeCloseTo(-Math.PI / 2, 2);
    runUntilIdle(game, p);

    game.input.moveX = -1;
    game.combat.useAbility(p, 'wayfarer_shot1', FORWARD);
    const x = p.pos.x;
    game.run(ticks(0.3));
    expect(p.pos.x).toBeLessThan(x - 0.5);
  });

  it('gates on cooldown, mana and stamina and spends the costs', () => {
    const { game, p } = createRig('vanguard');
    const c = game.combat;
    const mp = p.vitals!.mp;
    const stamina = p.vitals!.stamina;
    expect(c.canUseAbility(p, 'vanguard_bastion')).toBe(true);
    expect(c.useAbility(p, 'vanguard_bastion', FORWARD)).toBe(true);
    expect(p.vitals!.mp).toBe(mp - 15);
    runUntilIdle(game, p);
    expect(c.canUseAbility(p, 'vanguard_bastion')).toBe(false);
    expect(c.useAbility(p, 'vanguard_bastion', FORWARD)).toBe(false);
    expect(p.vitals!.mp).toBeGreaterThanOrEqual(mp - 15);
    game.run(ticks(17));
    expect(c.canUseAbility(p, 'vanguard_bastion')).toBe(false);
    game.run(ticks(1));
    expect(c.canUseAbility(p, 'vanguard_bastion')).toBe(true);

    p.vitals!.mp = 14;
    expect(c.canUseAbility(p, 'vanguard_bastion')).toBe(false);
    expect(c.useAbility(p, 'vanguard_bastion', FORWARD)).toBe(false);
    expect(p.vitals!.mp).toBe(14);

    expect(c.useAbility(p, 'vanguard_cleave', FORWARD)).toBe(true);
    expect(p.vitals!.stamina).toBe(stamina - 25);
    runUntilIdle(game, p);
    p.combat!.cooldowns = {};
    p.vitals!.stamina = 10;
    expect(c.canUseAbility(p, 'vanguard_cleave')).toBe(false);
    expect(c.useAbility(p, 'vanguard_cleave', FORWARD)).toBe(false);
    expect(c.useAbility(p, 'no_such_ability', FORWARD)).toBe(false);
    expect(c.canUseAbility(p, 'no_such_ability')).toBe(false);
  });

  it('haste shortens windups and cooldowns', () => {
    const { game, p } = createRig('vanguard');
    setBaseStats(p, { haste: 1 });
    game.combat.useAbility(p, 'vanguard_cleave', FORWARD);
    game.run(ticks(0.2) + 1);
    expect(p.combat!.action).toMatchObject({ phase: 'recovery' });
    expect(p.combat!.cooldowns.vanguard_cleave).toBeLessThanOrEqual(4.5);
    expect(p.combat!.cooldowns.vanguard_cleave).toBeGreaterThan(4.4);
  });

  it('a stagger cancels the action before it fires', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2.5);
    const fired = record(game, 'combat:abilityFired');
    game.combat.useAbility(p, 'vanguard_cleave', FORWARD);
    game.run(ticks(0.2));
    game.combat.stagger(p, 0.5);
    expect(p.combat!.action).toBeNull();
    expect(p.visual!.action?.name).toBe('hurt');
    game.run(ticks(1));
    expect(fired).toHaveLength(0);
    expect(lost(d)).toBe(0);
    expect(p.combat!.cooldowns.vanguard_cleave).toBeUndefined();

    game.combat.useAbility(p, 'vanguard_cleave', FORWARD);
    game.combat.cancelAction(p);
    expect(p.combat!.action).toBeNull();
    expect(p.visual!.action).toBeNull();
  });

  it('telegraphs creature attacks with a long windup, not player attacks', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -3);
    const cues = record(game, 'vfx');
    game.combat.useAbility(p, 'vanguard_cleave', FORWARD);
    expect(cues.filter((c) => c.name.startsWith('telegraph'))).toHaveLength(0);
    game.combat.useAbility(d, 'vanguard_cleave', { x: 0, y: 0, z: 1 });
    const cone = cues.find((c) => c.name === 'telegraph_cone');
    expect(cone).toBeDefined();
    expect(cone).toMatchObject({ entityId: d.id, angle: Math.PI });
    expect(cone!.duration).toBeCloseTo(0.4, 6);
    expect(cone!.radius).toBeCloseTo(3.4 + 0.4, 6);
    // Quick attacks are not telegraphed.
    const quick = spawnDummy(game, 6.5, -3);
    cues.length = 0;
    game.combat.useAbility(quick, 'vanguard_slash1', { x: 0, y: 0, z: 1 });
    expect(cues.filter((c) => c.name.startsWith('telegraph'))).toHaveLength(0);
  });

  it('charged abilities run to a full charge when nothing holds them and scale with the charge', () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 0.5, -6);
    const fired = record(game, 'combat:abilityFired');
    game.combat.useAbility(p, 'wayfarer_aimed', FORWARD);
    game.run(ticks(1.1));
    expect(fired).toHaveLength(0);
    expect(p.combat!.action!.charge).toBeGreaterThan(0.8);
    game.run(ticks(0.25));
    expect(fired).toHaveLength(1);
    runUntilIdle(game, p);
    game.run(ticks(0.5));
    const full = lost(d);

    // Let go at once: it still completes its short windup, then fires a weak shot.
    refill(d);
    game.combat.useAbility(p, 'wayfarer_aimed', FORWARD);
    game.combat.releaseAbility(p);
    game.run(ticks(0.15) + 1);
    expect(fired).toHaveLength(2);
    game.run(ticks(0.8));
    const weak = lost(d);
    expect(weak).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(weak * 3);
  });
});

describe('ability effects', () => {
  it('melee hits what is inside the arc, in reach and in sight, nearest first up to the cap', () => {
    const { game, p } = createRig();
    const key = testAbility('test_melee', [{ type: 'melee', range: 3, arc: deg(90), damage: { base: 10 }, maxTargets: 2 }]);
    const near = spawnDummy(game, 0.5, -1.5);
    const mid = spawnDummy(game, 1.2, -2.2);
    const farthest = spawnDummy(game, -0.6, -2.9);
    const side = spawnDummy(game, 3, 0.5);
    const behind = spawnDummy(game, 0.5, 2.5);
    const outOfReach = spawnDummy(game, 0.5, -5);
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(lost(near)).toBe(10);
    expect(lost(mid)).toBe(10);
    expect(lost(farthest)).toBe(0);
    expect(lost(side)).toBe(0);
    expect(lost(behind)).toBe(0);
    expect(lost(outOfReach)).toBe(0);
  });

  it('melee does not reach through walls', () => {
    const { game, p } = createRig();
    const key = testAbility('test_melee_wall', [{ type: 'melee', range: 3, arc: deg(90), damage: { base: 10 } }]);
    const d = spawnDummy(game, 0.5, -2.9);
    fill(game, 0, FLOOR, -2, 0, FLOOR + 3, -2, B.STONE);
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(lost(d)).toBe(0);
    fill(game, 0, FLOOR, -2, 0, FLOOR + 3, -2, B.AIR);
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(lost(d)).toBe(10);
  });

  it('projectiles are entities that fly at their speed and expire', () => {
    const { game, p } = createRig();
    const key = testAbility('test_arrow', [{ type: 'projectile', visual: 'proj:arrow', speed: 20, damage: { base: 10 }, lifetime: 0.8 }]);
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(0.1) + 1);
    const [shot] = projectiles(game);
    expect(shot).toBeDefined();
    expect(shot!.kind).toBe('projectile');
    expect(shot!.def).toBe(key);
    expect(shot!.visual!.model).toBe('proj:arrow');
    expect(shot!.projectile).toMatchObject({ ownerId: p.id, team: 'player', ability: key, damage: 10, dtype: 'physical' });
    expect(shot!.pos.y).toBeCloseTo(FLOOR + 1.8 * 0.72, 3);
    const z = shot!.pos.z;
    game.run(30);
    expect(shot!.pos.z).toBeCloseTo(z - 10, 3);
    expect(shot!.pos.x).toBeCloseTo(0.5, 6);
    expect(shot!.yaw).toBeCloseTo(0, 6);
    game.run(ticks(0.4));
    expect(projectiles(game)).toHaveLength(0);
  });

  it('projectiles stop at terrain', () => {
    const { game, p } = createRig();
    const key = testAbility('test_arrow_wall', [{ type: 'projectile', visual: 'proj:arrow', speed: 30, damage: { base: 10 }, lifetime: 2 }]);
    const d = spawnDummy(game, 0.5, -9);
    fill(game, -2, FLOOR, -6, 2, FLOOR + 4, -6, B.STONE);
    const cues = record(game, 'vfx');
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(1));
    expect(projectiles(game)).toHaveLength(0);
    expect(lost(d)).toBe(0);
    const puff = cues.find((c) => c.name === 'hit_puff');
    expect(puff).toBeDefined();
    expect(puff!.pos.z).toBeGreaterThan(-5.01);
    expect(puff!.pos.z).toBeLessThan(-4.9);
  });

  it('projectiles pierce a set number of extra targets and hit each once', () => {
    const { game, p } = createRig();
    const key = testAbility('test_pierce', [{ type: 'projectile', visual: 'proj:bolt', speed: 30, damage: { base: 10 }, lifetime: 2, pierce: 1, knockback: 0 }]);
    const a = spawnDummy(game, 0.5, -4);
    const b = spawnDummy(game, 0.5, -6);
    const c = spawnDummy(game, 0.5, -8);
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(1));
    expect(lost(a)).toBe(10);
    expect(lost(b)).toBe(10);
    expect(lost(c)).toBe(0);
    expect(projectiles(game)).toHaveLength(0);
  });

  it('projectiles fall under gravity, and a shot at a point compensates for it', () => {
    const { game, p } = createRig();
    const key = testAbility('test_lob', [{ type: 'projectile', visual: 'proj:orb', speed: 14, damage: { base: 10 }, gravity: 20, lifetime: 4 }]);
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(0.1) + 1);
    const [shot] = projectiles(game);
    const y = shot!.pos.y;
    game.run(12);
    expect(shot!.pos.y).toBeLessThan(y - 0.3);
    expect(shot!.pitch).toBeLessThan(0);
    game.run(ticks(1));
    // It came down on the floor a few blocks out.
    expect(projectiles(game)).toHaveLength(0);

    const d = spawnDummy(game, 0.5, -11);
    game.combat.useAbilityAt(p, key, { x: 0.5, y: FLOOR + 0.8, z: -11 });
    game.run(ticks(2));
    expect(lost(d)).toBe(10);
  });

  it('several projectiles fan out across the spread', () => {
    const { game, p } = createRig();
    const key = testAbility('test_fan', [{ type: 'projectile', visual: 'proj:arrow', speed: 20, damage: { base: 10 }, lifetime: 1, count: 5, spread: deg(40) }]);
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(0.1) + 1);
    const yaws = projectiles(game).map((e) => e.yaw).sort((a, b) => a - b);
    expect(yaws).toHaveLength(5);
    expect(yaws[0]).toBeCloseTo(-deg(20), 4);
    expect(yaws[2]).toBeCloseTo(0, 4);
    expect(yaws[4]).toBeCloseTo(deg(20), 4);
  });

  it('homing projectiles turn towards their target', () => {
    const { game, p } = createRig();
    const key = testAbility('test_homing', [{ type: 'projectile', visual: 'proj:orb', speed: 15, damage: { base: 10 }, lifetime: 3, homing: 8 }]);
    const plain = testAbility('test_straight', [{ type: 'projectile', visual: 'proj:orb', speed: 15, damage: { base: 10 }, lifetime: 3 }]);
    const d = spawnDummy(game, 8.5, -2.5);
    game.combat.useAbility(p, plain, FORWARD, d.id);
    game.run(ticks(2));
    expect(lost(d)).toBe(0);
    game.combat.useAbility(p, key, FORWARD, d.id);
    game.run(ticks(2));
    expect(lost(d)).toBe(10);
  });

  it('explosions damage everything around the impact once, with their statuses', () => {
    const { game, p } = createRig();
    const key = testAbility('test_bomb', [{
      type: 'projectile', visual: 'proj:fire', speed: 25, damage: { base: 30 }, dtype: 'fire', lifetime: 2, statuses: [{ key: 'burn' }],
      explode: { radius: 3, damage: { base: 12 } },
    }]);
    const direct = spawnDummy(game, 0.5, -6);
    const beside = spawnDummy(game, 2.7, -6);
    const far = spawnDummy(game, 8.5, -6);
    const cues = record(game, 'vfx');
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(0.6));
    expect(lost(direct)).toBe(30);
    expect(lost(beside)).toBe(12);
    expect(lost(far)).toBe(0);
    expect(game.combat.hasStatus(direct, 'burn')).toBe(true);
    expect(game.combat.hasStatus(beside, 'burn')).toBe(true);
    expect(cues.some((c) => c.name === 'explosion_fire')).toBe(true);
    expect(projectiles(game)).toHaveLength(0);

    // Against terrain it goes off too.
    refill(beside);
    game.combat.removeStatus(beside, 'burn');
    game.combat.useAbilityAt(p, key, { x: 3.5, y: FLOOR, z: -5 });
    game.run(ticks(0.6));
    expect(lost(beside)).toBe(12);
  });

  it('chaining projectiles jump between nearby enemies', () => {
    const { game, p } = createRig('runeweaver');
    const a = spawnDummy(game, 0.5, -6);
    const b = spawnDummy(game, 4.5, -8);
    const c = spawnDummy(game, 8.5, -6);
    const d = spawnDummy(game, 12.5, -8);
    const e = spawnDummy(game, 16.5, -6);
    game.combat.useAbility(p, 'runeweaver_chain', FORWARD);
    game.run(ticks(2));
    for (const hit of [a, b, c, d]) {
      expect(lost(hit)).toBeGreaterThan(0);
      expect(game.combat.hasStatus(hit, 'shock')).toBe(true);
    }
    expect(lost(e)).toBe(0);
  });

  it('areas land on the aimed point, clamped to the range, after a telegraphed delay', () => {
    const { game, p } = createRig();
    const key = testAbility('test_blast', [{ type: 'aoe', at: 'aim', range: 10, radius: 3, delay: 0.5, damage: { base: 25 }, dtype: 'fire' }]);
    const target = spawnDummy(game, 0.5, -7.5);
    const outside = spawnDummy(game, 6.5, -7.5);
    const cues = record(game, 'vfx');
    game.combat.useAbilityAt(p, key, { x: 0.5, y: FLOOR, z: -7.5 });
    game.run(ticks(0.1) + 1);
    const ring = cues.find((c) => c.name === 'telegraph_circle');
    expect(ring).toMatchObject({ radius: 3, duration: 0.5 });
    expect(ring!.pos.z).toBeCloseTo(-7.5, 6);
    expect(ring!.pos.y).toBeCloseTo(FLOOR + 0.05, 6);
    game.run(ticks(0.4));
    expect(lost(target)).toBe(0);
    game.run(ticks(0.2));
    expect(lost(target)).toBe(25);
    expect(lost(outside)).toBe(0);
    expect(cues.some((c) => c.name === 'explosion_fire')).toBe(true);

    // Aimed beyond the range, it lands at the range instead.
    runUntilIdle(game, p);
    cues.length = 0;
    game.combat.useAbilityAt(p, key, { x: 0.5, y: FLOOR, z: -19.5 });
    game.run(ticks(0.1) + 1);
    expect(cues.find((c) => c.name === 'telegraph_circle')!.pos.z).toBeCloseTo(-9.5, 6);
  });

  it('lingering areas tick as damage over time and apply their statuses', () => {
    const { game, p } = createRig();
    const key = testAbility('test_pool', [{ type: 'aoe', at: 'aim', radius: 3, duration: 2, interval: 0.5, damage: { base: 5 }, dtype: 'nature', statuses: [{ key: 'slow', duration: 1 }] }]);
    const d = spawnDummy(game, 0.5, -6);
    const damage = record(game, 'combat:damage');
    game.combat.useAbilityAt(p, key, { x: 0.5, y: FLOOR, z: -6 });
    game.run(ticks(0.1) + 2);
    expect(damage).toHaveLength(1);
    expect(damage[0]).toMatchObject({ dot: true, ability: key, dtype: 'nature', amount: 5 });
    expect(game.combat.hasStatus(d, 'slow')).toBe(true);
    game.run(ticks(3));
    expect(damage).toHaveLength(4);
    expect(lost(d)).toBe(20);
  });

  it('areas can centre on the user or on the target, and can heal allies instead', () => {
    const { game, p } = createRig();
    const nova = testAbility('test_nova', [{ type: 'aoe', at: 'self', radius: 4, damage: { base: 10 }, knockback: 6 }]);
    const smite = testAbility('test_smite', [{ type: 'aoe', at: 'target', radius: 2, damage: { base: 10 } }]);
    const mend = testAbility('test_mend', [{ type: 'aoe', at: 'self', radius: 6, heal: { base: 20 } }]);
    const close = spawnDummy(game, 0.5, -3);
    const far = spawnDummy(game, 9.5, 6.5);
    const friend = spawnDummy(game, 3.5, 0.5, { team: 'friendly' });
    game.run(2);

    game.combat.useAbility(p, nova, FORWARD);
    runUntilIdle(game, p);
    expect(lost(close)).toBe(10);
    expect(close.vel.z).toBeLessThan(-2);
    expect(lost(far)).toBe(0);
    expect(lost(friend)).toBe(0);

    game.combat.useAbility(p, smite, FORWARD, far.id);
    runUntilIdle(game, p);
    expect(lost(far)).toBe(10);
    expect(lost(close)).toBe(10);

    friend.vitals!.hp = 500;
    p.vitals!.hp = 50;
    const hurt = close.vitals!.hp;
    game.combat.useAbility(p, mend, FORWARD);
    runUntilIdle(game, p);
    expect(friend.vitals!.hp).toBe(520);
    expect(p.vitals!.hp).toBeGreaterThanOrEqual(70);
    expect(close.vitals!.hp).toBeLessThanOrEqual(hurt);
  });

  it('line areas run along the aim', () => {
    const { game, p } = createRig();
    const key = testAbility('test_line', [{ type: 'aoe', at: 'self', radius: 1.5, length: 10, damage: { base: 10 } }]);
    const onLine = spawnDummy(game, 0.5, -9);
    const beside = spawnDummy(game, 3.5, -5);
    const past = spawnDummy(game, 0.5, -13);
    const behind = spawnDummy(game, 0.5, 3.5);
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(lost(onLine)).toBe(10);
    expect(lost(beside)).toBe(0);
    expect(lost(past)).toBe(0);
    expect(lost(behind)).toBe(0);
  });

  it('a dash carries the user along the aim, hits what it passes once and grants i-frames', () => {
    const { game, p } = createRig();
    const key = testAbility('test_dash', [{ type: 'dash', distance: 5, duration: 0.25, iframes: 0.3, damage: { base: 10 }, width: 1.4 }]);
    const inPath = spawnDummy(game, 0.5, -2.5);
    const aside = spawnDummy(game, 4.5, -2.5);
    game.combat.useAbility(p, key, FORWARD);
    game.run(ticks(0.1) + 1);
    expect(p.combat!.iframes).toBeGreaterThan(0.25);
    expect(game.combat.dealDamage(inPath, p, { amount: 10, type: 'true' }).evaded).toBe(true);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeCloseTo(0.5 - 5, 1);
    expect(lost(inPath)).toBe(10);
    expect(lost(aside)).toBe(0);
  });

  it('a negative dash goes backwards', () => {
    const { game, p } = createRig();
    const key = testAbility('test_backstep', [{ type: 'dash', distance: -4, duration: 0.2 }]);
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeCloseTo(0.5 + 4, 1);
  });

  it('blink relocates along the aim and stops at walls', () => {
    const { game, p } = createRig('runeweaver');
    game.combat.useAbility(p, 'runeweaver_blink', FORWARD);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeCloseTo(0.5 - 8, 6);
    expect(p.pos.y).toBeCloseTo(FLOOR, 1);

    p.combat!.cooldowns = {};
    refill(p);
    fill(game, -4, FLOOR, -12, 4, FLOOR + 6, -12, B.STONE);
    game.combat.useAbility(p, 'runeweaver_blink', FORWARD);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeLessThan(-9.9);
    expect(p.pos.z).toBeGreaterThanOrEqual(-11 + 0.35);
    expect(game.physics.isBoxFree(p.pos, p.body!.radius, p.body!.height)).toBe(true);
  });

  it('status effects go to the user, to nearby allies or to the target', () => {
    const { game, p } = createRig();
    const self = testAbility('test_buff_self', [{ type: 'status', target: 'self', status: 'haste', duration: 4 }]);
    const group = testAbility('test_buff_allies', [{ type: 'status', target: 'allies', status: 'fortified', radius: 6 }]);
    const curse = testAbility('test_curse', [{ type: 'status', target: 'target', status: 'marked' }]);
    const friend = spawnDummy(game, 3.5, 0.5, { team: 'friendly' });
    const farFriend = spawnDummy(game, 14.5, 0.5, { team: 'friendly' });
    const foe = spawnDummy(game, 0.5, -4);
    const c = game.combat;

    c.useAbility(p, self, FORWARD);
    runUntilIdle(game, p);
    expect(p.combat!.statuses.find((s) => s.key === 'haste')!.t).toBeGreaterThan(3.8);
    expect(c.hasStatus(friend, 'haste')).toBe(false);

    c.useAbility(p, group, FORWARD);
    runUntilIdle(game, p);
    expect(c.hasStatus(p, 'fortified')).toBe(true);
    expect(c.hasStatus(friend, 'fortified')).toBe(true);
    expect(c.hasStatus(farFriend, 'fortified')).toBe(false);
    expect(c.hasStatus(foe, 'fortified')).toBe(false);

    c.useAbility(p, curse, FORWARD, foe.id);
    runUntilIdle(game, p);
    expect(c.hasStatus(foe, 'marked')).toBe(true);
    expect(c.hasStatus(p, 'marked')).toBe(false);
  });

  it('heal effects restore the user or nearby allies', () => {
    const { game, p } = createRig();
    const self = testAbility('test_heal_self', [{ type: 'heal', target: 'self', amount: { base: 10, power: 1 } }]);
    const group = testAbility('test_heal_allies', [{ type: 'heal', target: 'allies', amount: { base: 30 }, radius: 6 }]);
    const friend = spawnDummy(game, 3.5, 0.5, { team: 'friendly' });
    const foe = spawnDummy(game, 0.5, -3);
    setBaseStats(p, { hpRegen: 0 });
    friend.vitals!.hp = 100;
    foe.vitals!.hp = 100;
    p.vitals!.hp = 10;
    const power = getStat(p, 'power');
    game.combat.useAbility(p, self, FORWARD);
    runUntilIdle(game, p);
    expect(p.vitals!.hp).toBeCloseTo(20 + power, 6);
    expect(friend.vitals!.hp).toBe(100);
    game.combat.useAbility(p, group, FORWARD);
    runUntilIdle(game, p);
    expect(friend.vitals!.hp).toBe(130);
    expect(p.vitals!.hp).toBeCloseTo(50 + power, 6);
    expect(foe.vitals!.hp).toBe(100);
  });

  it('summons creatures through the spawner on the user side and dismisses them when their time is up', () => {
    const { game, p } = createRig();
    const key = testAbility('test_summon', [{ type: 'summon', creature: 'test_wisp', count: 2, duration: 3 }]);
    const spawn = vi.spyOn(game.spawner, 'spawnCreature').mockImplementation((_key, pos, opts) => spawnDummy(game, pos.x, pos.z, { ownerId: opts?.ownerId ?? null }));
    game.combat.useAbility(p, key, FORWARD);
    runUntilIdle(game, p);
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(spawn.mock.calls[0]![0]).toBe('test_wisp');
    expect(spawn.mock.calls[0]![2]).toMatchObject({ level: 1, ownerId: p.id });
    const summoned = game.entities.ofKind('creature');
    expect(summoned).toHaveLength(2);
    for (const s of summoned) {
      expect(s.combat!.team).toBe('friendly');
      expect(Math.hypot(s.pos.x - p.pos.x, s.pos.z - p.pos.z)).toBeLessThan(4);
    }
    game.run(ticks(2.5));
    expect(game.entities.ofKind('creature')).toHaveLength(2);
    game.run(ticks(0.8));
    expect(game.entities.ofKind('creature')).toHaveLength(0);
  });

  it('a leap arcs to the aimed point within its reach and strikes where it lands', () => {
    const { game, p } = createRig('vanguard');
    const atLanding = spawnDummy(game, 2.5, -7.5);
    const atStart = spawnDummy(game, 0.5, 3.5);
    game.combat.useAbilityAt(p, 'vanguard_leap', { x: 0.5, y: FLOOR, z: -7.5 });
    let peak = 0;
    let n = 0;
    while (p.combat!.action && n++ < 400) {
      game.tick();
      peak = Math.max(peak, p.pos.y - FLOOR);
    }
    expect(peak).toBeGreaterThan(2.5);
    expect(peak).toBeLessThan(5);
    expect(p.pos.z).toBeCloseTo(-7.5, 0);
    expect(p.pos.x).toBeCloseTo(0.5, 0);
    expect(p.body!.onGround).toBe(true);
    expect(lost(atLanding)).toBeGreaterThan(0);
    expect(lost(atStart)).toBe(0);

    // Aimed far away, it covers its full reach and no more.
    p.combat!.cooldowns = {};
    refill(p);
    const z = p.pos.z;
    game.combat.useAbilityAt(p, 'vanguard_leap', { x: 0.5, y: FLOOR, z: z + 40 });
    runUntilIdle(game, p);
    expect(p.pos.z - z).toBeGreaterThan(9);
    expect(p.pos.z - z).toBeLessThan(10.6);
  });
});
