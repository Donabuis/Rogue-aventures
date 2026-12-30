import { describe, expect, it } from 'vitest';
import { statuses } from '../../content';
import { getStat, setBaseStats } from '../stats/stats';
import { STATUSES } from './content/statuses';
import { createRig, lost, record, spawnDummy, ticks } from './test-rig';

const REQUIRED = [
  'bleed', 'burn', 'poison', 'chill', 'frozen', 'shock', 'stun', 'root', 'slow', 'weakened', 'marked', 'fortified', 'haste', 'regen', 'stealth',
  'wellfed', 'enraged', 'shielded',
];

describe('status content', () => {
  it('defines every shared status with a name, an icon and a description', () => {
    for (const key of REQUIRED) {
      const def = statuses.find(key) ?? STATUSES.find((s) => s.key === key);
      expect(def, key).toBeDefined();
      expect(def!.name.length, key).toBeGreaterThan(2);
      expect(def!.description.length, key).toBeGreaterThan(10);
      expect(def!.icon.length, key).toBeGreaterThan(0);
      expect(def!.duration, key).toBeGreaterThan(0);
      expect(def!.maxStacks, key).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(STATUSES.map((s) => s.key)).size).toBe(STATUSES.length);
  });
});

describe('statuses', () => {
  it('stacks up to the limit, refreshes the duration and announces apply and expiry', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    const events = record(game, 'combat:status');
    expect(game.combat.applyStatus(p, d, 'bleed')).toBe(true);
    expect(game.combat.hasStatus(d, 'bleed')).toBe(true);
    game.run(ticks(3));
    game.combat.applyStatus(p, d, 'bleed', { stacks: 2 });
    const inst = d.combat!.statuses[0]!;
    expect(inst.stacks).toBe(3);
    expect(inst.t).toBeCloseTo(6, 6);
    game.combat.applyStatus(p, d, 'bleed', { stacks: 9 });
    expect(inst.stacks).toBe(5);
    expect(events.filter((e) => e.applied)).toHaveLength(3);

    game.run(ticks(6) + 2);
    expect(game.combat.hasStatus(d, 'bleed')).toBe(false);
    expect(events[events.length - 1]).toMatchObject({ target: d, key: 'bleed', applied: false });
    expect(game.combat.applyStatus(p, d, 'no_such_status')).toBe(false);
  });

  it('ticks damage over time per stack, scaled by the power of whoever applied it', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    setBaseStats(p, { power: 50, physicalPower: 0 });
    const damage = record(game, 'combat:damage');
    game.combat.applyStatus(p, d, 'bleed', { stacks: 2 });
    game.run(ticks(1) + 1);
    // 0.12 x 50 power x 2 stacks.
    expect(lost(d)).toBe(12);
    expect(damage).toHaveLength(1);
    expect(damage[0]).toMatchObject({ source: p, target: d, amount: 12, dot: true, crit: false, dtype: 'physical', ability: 'status:bleed' });
    game.run(ticks(6));
    expect(damage).toHaveLength(6);
    expect(lost(d)).toBe(72);
    expect(d.combat!.lastHitBy).toBe(p.id);
  });

  it('heals over time', () => {
    const { game, p } = createRig();
    setBaseStats(p, { power: 20, hpRegen: 0 });
    p.vitals!.hp = 30;
    game.combat.applyStatus(p, p, 'regen');
    game.run(ticks(8) + 2);
    // (2 + 0.25 x 20) per second for 8 seconds.
    expect(p.vitals!.hp).toBeCloseTo(30 + 7 * 8, 6);
    expect(game.combat.hasStatus(p, 'regen')).toBe(false);
  });

  it('writes stat modifiers under its own source and removes them cleanly', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    const power = getStat(d, 'power');
    game.combat.applyStatus(p, d, 'weakened');
    game.combat.applyStatus(p, d, 'shock', { stacks: 2 });
    expect(d.stats!.mods['status:weakened']).toBeDefined();
    expect(getStat(d, 'power')).toBeCloseTo(power * 0.75, 6);
    expect(getStat(d, 'damageTaken')).toBeCloseTo(0.12, 6);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false }).dealt).toBe(112);
    game.combat.removeStatus(d, 'weakened');
    game.combat.removeStatus(d, 'shock');
    expect(d.stats!.mods['status:weakened']).toBeUndefined();
    expect(d.stats!.mods['status:shock']).toBeUndefined();
    expect(getStat(d, 'power')).toBeCloseTo(power, 6);
    expect(getStat(d, 'damageTaken')).toBe(0);
  });

  it('marks a target to take 20% more damage and fortifies one to take less', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    game.combat.applyStatus(p, d, 'marked');
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false }).dealt).toBe(120);
    game.combat.removeStatus(d, 'marked');
    game.combat.applyStatus(d, d, 'fortified');
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false, knockback: 10 }).dealt).toBe(70);
    expect(Math.hypot(d.vel.x, d.vel.z)).toBeCloseTo(3, 6);
  });

  it('stuns: the target is staggered, loses its action and cannot act until it ends', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    expect(game.combat.useAbility(d, 'vanguard_cleave', { x: 0, y: 0, z: 1 })).toBe(true);
    game.combat.applyStatus(p, d, 'stun', { duration: 1 });
    expect(d.combat!.action).toBeNull();
    expect(d.combat!.stagger).toBeGreaterThan(0);
    d.intent!.x = 1;
    game.run(ticks(0.9));
    expect(d.combat!.stagger).toBeGreaterThan(0);
    expect(game.combat.canUseAbility(d, 'vanguard_slash1')).toBe(false);
    expect(game.combat.useAbility(d, 'vanguard_slash1', { x: 0, y: 0, z: 1 })).toBe(false);
    expect(d.pos.x).toBeCloseTo(0.5, 6);
    game.run(ticks(0.2));
    expect(game.combat.hasStatus(d, 'stun')).toBe(false);
    expect(d.combat!.stagger).toBe(0);
    expect(game.combat.canUseAbility(d, 'vanguard_slash1')).toBe(true);
  });

  it('roots: no walking, dashing or leaping, but attacks still come out', () => {
    const { game, p } = createRig('vanguard');
    spawnDummy(game, 0.5, -2.5);
    game.combat.applyStatus(null, p, 'root', { duration: 2 });
    game.input.moveZ = 1;
    game.run(ticks(0.5));
    expect(Math.hypot(p.pos.x - 0.5, p.pos.z - 0.5)).toBeLessThan(0.01);
    expect(game.combat.canUseAbility(p, 'vanguard_bash')).toBe(false);
    expect(game.combat.canUseAbility(p, 'vanguard_leap')).toBe(false);
    expect(game.combat.canUseAbility(p, 'vanguard_slash1')).toBe(true);
    game.run(ticks(1.6));
    expect(game.combat.hasStatus(p, 'root')).toBe(false);
    game.run(ticks(0.5));
    expect(p.pos.z).toBeLessThan(-0.5);
    expect(game.combat.canUseAbility(p, 'vanguard_bash')).toBe(true);
  });

  it('shortens control on tougher ranks and never controls a boss', () => {
    const { game, p } = createRig();
    const elite = spawnDummy(game, 0.5, -3, { rank: 'elite' });
    const boss = spawnDummy(game, 3.5, -3, { rank: 'boss' });
    game.combat.applyStatus(p, elite, 'stun', { duration: 2 });
    expect(elite.combat!.statuses[0]!.t).toBeCloseTo(1.5, 6);
    expect(game.combat.applyStatus(p, boss, 'stun')).toBe(false);
    expect(game.combat.applyStatus(p, boss, 'root')).toBe(false);
    expect(game.combat.applyStatus(p, boss, 'frozen')).toBe(false);
    expect(game.combat.applyStatus(p, boss, 'bleed')).toBe(true);
  });

  it('silence and invulnerable flags work for statuses that carry them', () => {
    statuses.register({ key: 'test_silence', name: 'Hushed', description: 'Cannot use abilities.', icon: 'cross', kind: 'debuff', duration: 3, maxStacks: 1, flags: ['silence'] });
    statuses.register({ key: 'test_ward', name: 'Warded', description: 'Cannot be harmed.', icon: 'shield', kind: 'buff', duration: 3, maxStacks: 1, flags: ['invulnerable'] });
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -3);
    game.combat.applyStatus(d, p, 'test_silence');
    expect(game.combat.canUseAbility(p, 'vanguard_bash')).toBe(false);
    expect(game.combat.canUseAbility(p, 'vanguard_guard')).toBe(false);
    expect(game.combat.canUseAbility(p, 'vanguard_slash1')).toBe(true);
    game.combat.removeStatus(p, 'test_silence');
    expect(game.combat.canUseAbility(p, 'vanguard_bash')).toBe(true);

    game.combat.applyStatus(p, p, 'test_ward');
    const evades = record(game, 'combat:evade');
    expect(game.combat.dealDamage(d, p, { amount: 50, type: 'true' })).toMatchObject({ dealt: 0, evaded: true });
    expect(game.combat.dealDamage(d, p, { amount: 50, type: 'true', dot: true }).dealt).toBe(0);
    expect(evades).toHaveLength(1);
    expect(game.combat.applyStatus(d, p, 'bleed')).toBe(false);
  });

  it('chill slows, and a third stack turns into frozen', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    game.combat.applyStatus(p, d, 'chill');
    expect(getStat(d, 'moveSpeed')).toBeCloseTo(0.88, 6);
    game.combat.applyStatus(p, d, 'chill');
    expect(getStat(d, 'moveSpeed')).toBeCloseTo(0.76, 6);
    expect(game.combat.hasStatus(d, 'frozen')).toBe(false);
    game.combat.applyStatus(p, d, 'chill');
    expect(game.combat.hasStatus(d, 'chill')).toBe(false);
    expect(game.combat.hasStatus(d, 'frozen')).toBe(true);
    expect(getStat(d, 'moveSpeed')).toBeCloseTo(1, 6);
    expect(d.combat!.stagger).toBeGreaterThan(0);
    // Frozen targets cannot be chilled again until they thaw.
    expect(game.combat.applyStatus(p, d, 'chill')).toBe(false);
    game.run(ticks(1));
    expect(game.combat.canUseAbility(d, 'vanguard_slash1')).toBe(false);
    game.run(ticks(1.7));
    expect(game.combat.hasStatus(d, 'frozen')).toBe(false);
    expect(game.combat.canUseAbility(d, 'vanguard_slash1')).toBe(true);
  });

  it('fire thaws and frost douses', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    game.combat.applyStatus(p, d, 'chill', { stacks: 2 });
    game.combat.applyStatus(p, d, 'burn');
    expect(game.combat.hasStatus(d, 'chill')).toBe(false);
    expect(game.combat.hasStatus(d, 'burn')).toBe(true);
    game.combat.applyStatus(p, d, 'chill');
    expect(game.combat.hasStatus(d, 'burn')).toBe(false);
    expect(d.combat!.statuses.map((s) => s.key)).toEqual(['chill']);
  });

  it('stealth hides the bearer: enemies drop it, cannot find it, and a hit taken breaks it', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -4);
    d.combat!.targetId = p.id;
    d.ai = { archetype: 'melee', state: 'chase', timer: 0, home: { x: 0, y: 0, z: 0 }, targetId: p.id, aggroRange: 12, leashRange: 30, goal: null, data: {} };
    expect(game.combat.findTargets(d, 12)).toEqual([p]);
    game.combat.applyStatus(p, p, 'stealth');
    expect(d.combat!.targetId).toBeNull();
    expect(d.ai.targetId).toBeNull();
    expect(game.combat.findTargets(d, 12)).toEqual([]);
    expect(p.visual!.opacity).toBeLessThan(0.5);
    // A target picked while the bearer is hidden is dropped again on the next tick.
    d.combat!.targetId = p.id;
    game.run(1);
    expect(d.combat!.targetId).toBeNull();

    game.combat.dealDamage(d, p, { amount: 5, type: 'true' });
    expect(game.combat.hasStatus(p, 'stealth')).toBe(false);
    expect(p.visual!.opacity).toBe(1);
    expect(game.combat.findTargets(d, 12)).toEqual([p]);
  });

  it('stealth doubles the next hit and is spent by it', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -3, { yaw: Math.PI });
    game.combat.applyStatus(p, p, 'stealth');
    expect(game.combat.dealDamage(p, d, { amount: 50, type: 'true', canCrit: false }).dealt).toBe(100);
    expect(game.combat.hasStatus(p, 'stealth')).toBe(false);
    expect(game.combat.dealDamage(p, d, { amount: 50, type: 'true', canCrit: false }).dealt).toBe(50);
  });

  it('a shield absorbs a quarter of maximum health and then breaks', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3, { hp: 400 });
    game.combat.applyStatus(d, d, 'shielded');
    expect(d.combat!.statuses[0]!.value).toBe(100);
    expect(game.combat.dealDamage(p, d, { amount: 60, type: 'true', canCrit: false }).dealt).toBe(0);
    expect(d.vitals!.hp).toBe(400);
    expect(game.combat.hasStatus(d, 'shielded')).toBe(true);
    expect(game.combat.dealDamage(p, d, { amount: 60, type: 'true', canCrit: false }).dealt).toBe(20);
    expect(d.vitals!.hp).toBe(380);
    expect(game.combat.hasStatus(d, 'shielded')).toBe(false);
  });

  it('debuffs do not land during i-frames, buffs do', () => {
    const { game, p } = createRig();
    p.combat!.iframes = 0.3;
    expect(game.combat.applyStatus(null, p, 'slow')).toBe(false);
    expect(game.combat.applyStatus(p, p, 'haste')).toBe(true);
    expect(getStat(p, 'haste')).toBeCloseTo(0.3, 6);
  });
});
