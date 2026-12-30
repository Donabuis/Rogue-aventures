import { describe, expect, it } from 'vitest';
import { armorReduction, resistReduction } from '../balance';
import { getStat, setBaseStats, setStatMods } from '../stats/stats';
import { GUARD_BREAK_STAGGER, HP_REGEN_DELAY, IN_COMBAT_TIME, PARRY_STAGGER, POISE_MAX } from './shared';
import { createRig, lost, record, spawnDummy, ticks } from './test-rig';

describe('damage', () => {
  it('reduces physical damage by armour and other damage by resist, at the attacker level', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3, { stats: { armor: 54, resist: 18 } });
    expect(armorReduction(54, 1)).toBeCloseTo(0.5, 9);
    const events = record(game, 'combat:damage');

    const phys = game.combat.dealDamage(p, d, { amount: 100, type: 'physical', canCrit: false });
    expect(phys.dealt).toBe(50);
    expect(d.vitals!.hp).toBe(950);
    const fire = game.combat.dealDamage(p, d, { amount: 100, type: 'fire', canCrit: false });
    expect(fire.dealt).toBe(Math.round(100 * (1 - resistReduction(18, 1))));
    const pure = game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false });
    expect(pure.dealt).toBe(100);

    // A higher-level attacker cuts through the same armour more easily.
    p.player!.level = 20;
    const later = game.combat.dealDamage(p, d, { amount: 100, type: 'physical', canCrit: false });
    expect(later.dealt).toBe(Math.round(100 * (1 - armorReduction(54, 20))));
    expect(later.dealt).toBeGreaterThan(80);

    expect(events).toHaveLength(4);
    expect(events[0]).toMatchObject({ source: p, target: d, amount: 50, crit: false, dtype: 'physical', killed: false, blocked: false, dot: false });
    expect(events[1]!.dtype).toBe('fire');
  });

  it('rolls critical hits from the source stats', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    setBaseStats(p, { critChance: 1, critDamage: 2 });
    const crit = game.combat.dealDamage(p, d, { amount: 100, type: 'physical' });
    expect(crit).toMatchObject({ dealt: 200, crit: true });
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'physical', canCrit: false })).toMatchObject({ dealt: 100, crit: false });

    setBaseStats(p, { critChance: 0 });
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'physical' }).crit).toBe(false);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'physical', critBonus: 1 }).crit).toBe(true);
  });

  it('adds type power, damage over time power and the backstab bonus', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    setBaseStats(p, { firePower: 0.2, physicalPower: 0.1, backstab: 0.5, dotPower: 0.3 });
    // The dummy faces -Z and the player stands at +Z of it: behind.
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'fire', canCrit: false }).dealt).toBe(180);
    d.yaw = Math.PI;
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'fire', canCrit: false }).dealt).toBe(120);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'physical', canCrit: false }).dealt).toBe(110);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'frost', canCrit: false }).dealt).toBe(100);
    // Damage over time uses dotPower and never the backstab bonus.
    d.yaw = 0;
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'frost', dot: true }).dealt).toBe(130);
  });

  it('evades direct hits during i-frames, which count down every tick', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -3);
    const evades = record(game, 'combat:evade');
    const damage = record(game, 'combat:damage');
    d.combat!.iframes = 0.3;
    const res = game.combat.dealDamage(p, d, { amount: 50, type: 'physical' });
    expect(res).toMatchObject({ dealt: 0, evaded: true, killed: false });
    expect(evades).toHaveLength(1);
    expect(evades[0]!.entity).toBe(d);
    expect(damage).toHaveLength(0);
    expect(d.vitals!.hp).toBe(1000);

    game.run(ticks(0.2));
    expect(d.combat!.iframes).toBeGreaterThan(0);
    game.run(ticks(0.15));
    expect(d.combat!.iframes).toBe(0);
    expect(game.combat.dealDamage(p, d, { amount: 50, type: 'physical', canCrit: false }).dealt).toBe(50);
    expect(evades).toHaveLength(1);
  });

  it('blocks frontal hits for stamina and lets hits from behind through', () => {
    const { game, p } = createRig('vanguard');
    const front = spawnDummy(game, 0.5, -2.5);
    const behind = spawnDummy(game, 0.5, 3.5);
    const sounds = record(game, 'sfx');
    expect(getStat(p, 'blockPower')).toBeCloseTo(0.7, 9);
    expect(game.combat.useAbility(p, 'vanguard_guard', { x: 0, y: 0, z: -1 })).toBe(true);
    game.run(ticks(0.4));
    expect(p.combat!.blocking).toBe(true);
    expect(p.visual!.action?.name).toBe('block');
    expect(getStat(p, 'moveSpeed')).toBeCloseTo(0.6, 6);

    const stamina = p.vitals!.stamina;
    const hp = p.vitals!.hp;
    const res = game.combat.dealDamage(front, p, { amount: 40, type: 'true', canCrit: false });
    expect(res).toMatchObject({ blocked: true, dealt: 12 });
    expect(p.vitals!.hp).toBe(hp - 12);
    expect(p.vitals!.stamina).toBeLessThan(stamina);
    expect(sounds.some((s) => s.name === 'block')).toBe(true);

    const back = game.combat.dealDamage(behind, p, { amount: 40, type: 'true', canCrit: false });
    expect(back).toMatchObject({ blocked: false, dealt: 40 });

    // Out of stamina the guard breaks: full damage and a stagger.
    p.vitals!.stamina = 1;
    const broken = game.combat.dealDamage(front, p, { amount: 40, type: 'true', canCrit: false });
    expect(broken).toMatchObject({ blocked: false, dealt: 40 });
    expect(p.combat!.stagger).toBeCloseTo(GUARD_BREAK_STAGGER, 6);
    expect(p.combat!.blocking).toBe(false);
    expect(p.combat!.action).toBeNull();
    expect(getStat(p, 'moveSpeed')).toBeCloseTo(1, 6);
  });

  it('guards at half strength without a block power stat, and the stance ends by itself', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2.5, { yaw: Math.PI });
    d.combat!.blocking = true;
    d.combat!.blockTime = 1;
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false })).toMatchObject({ blocked: true, dealt: 50 });
    setStatMods(d, 'gear:offhand', [{ stat: 'blockPower', add: 0.2 }]);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false }).dealt).toBe(30);

    // Nothing holds the stance, so it lasts its default time.
    game.combat.useAbility(p, 'vanguard_guard', { x: 0, y: 0, z: -1 });
    game.run(ticks(1));
    expect(p.combat!.blocking).toBe(true);
    game.run(ticks(1));
    expect(p.combat!.blocking).toBe(false);
    expect(p.combat!.action).toBeNull();
  });

  it('parries a hit taken just after raising the guard and staggers the attacker', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -2.5);
    const sounds = record(game, 'sfx');
    game.combat.useAbility(p, 'vanguard_guard', { x: 0, y: 0, z: -1 });
    game.run(ticks(0.1));
    const stamina = p.vitals!.stamina;
    const res = game.combat.dealDamage(d, p, { amount: 40, type: 'physical' });
    expect(res).toMatchObject({ blocked: true, dealt: 0, evaded: false });
    expect(p.vitals!.stamina).toBe(stamina);
    expect(d.combat!.stagger).toBeCloseTo(PARRY_STAGGER, 6);
    expect(d.visual!.action?.name).toBe('hurt');
    expect(sounds.some((s) => s.name === 'parry')).toBe(true);
  });

  it('returns lifesteal to the attacker and thorns from the target', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -2.5, { stats: { thorns: 0.25 } });
    const heals = record(game, 'combat:heal');
    setBaseStats(p, { lifesteal: 0.1 });
    p.vitals!.hp = 50;
    game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false });
    // +10 stolen, -25 reflected (physical, through the player's armour).
    const reflected = Math.round(25 * (1 - armorReduction(getStat(p, 'armor'), 1)));
    expect(p.vitals!.hp).toBeCloseTo(50 + 10 - reflected, 6);
    expect(heals).toHaveLength(1);
    expect(heals[0]).toMatchObject({ source: p, target: p, amount: 10 });

    // Damage over time triggers neither.
    const hp = p.vitals!.hp;
    game.combat.dealDamage(p, d, { amount: 100, type: 'true', dot: true });
    expect(p.vitals!.hp).toBe(hp);
  });

  it('knocks targets back less the higher their rank and never moves a boss', () => {
    const { game, p } = createRig();
    const normal = spawnDummy(game, 0.5, -2.5);
    const elite = spawnDummy(game, 3.5, -2.5, { rank: 'elite' });
    const boss = spawnDummy(game, -3.5, -2.5, { rank: 'boss' });
    game.run(3);
    for (const d of [normal, elite, boss]) game.combat.dealDamage(p, d, { amount: 10, type: 'physical', knockback: 8, dir: { x: 0, y: 0, z: -1 }, canCrit: false });
    expect(normal.vel.z).toBeCloseTo(-8, 6);
    expect(normal.vel.y).toBeGreaterThan(0);
    expect(elite.vel.z).toBeCloseTo(-8 * 0.6, 6);
    expect(boss.vel.z).toBe(0);
    game.run(ticks(0.5));
    expect(normal.pos.z).toBeLessThan(-3.5);
    expect(boss.pos.z).toBeCloseTo(-2.5, 6);
  });

  it('wears poise down to a stagger, scaled by rank, and refills it out of combat', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -2.5);
    const elite = spawnDummy(game, 3.5, -2.5, { rank: 'elite' });
    setBaseStats(p, { poisePower: 0 });
    game.combat.dealDamage(p, d, { amount: 5, type: 'physical', poise: 60, canCrit: false });
    expect(d.combat!.poise).toBe(POISE_MAX - 60);
    expect(d.combat!.stagger).toBe(0);
    d.combat!.action = { ability: 'vanguard_slash1', phase: 'windup', t: 0, aim: { x: 0, y: 0, z: 1 }, targetId: null, hitIds: [], charge: 0 };
    game.combat.dealDamage(p, d, { amount: 5, type: 'physical', poise: 60, canCrit: false });
    expect(d.combat!.stagger).toBeGreaterThan(0.3);
    expect(d.combat!.action).toBeNull();
    expect(d.visual!.action?.name).toBe('hurt');
    expect(d.combat!.poise).toBe(POISE_MAX);
    expect(game.combat.canUseAbility(d, 'vanguard_slash1')).toBe(false);

    game.combat.dealDamage(p, elite, { amount: 5, type: 'physical', poise: 120, canCrit: false });
    expect(elite.combat!.poise).toBe(POISE_MAX - 60);
    expect(elite.combat!.stagger).toBe(0);
    setBaseStats(p, { poisePower: 0.5 });
    game.combat.dealDamage(p, elite, { amount: 5, type: 'physical', poise: 40, canCrit: false });
    expect(elite.combat!.poise).toBe(POISE_MAX - 90);
    expect(game.combat.inCombat(elite)).toBe(true);
    game.run(ticks(IN_COMBAT_TIME - 0.5));
    expect(elite.combat!.poise).toBe(POISE_MAX - 90);
    game.run(ticks(2.5));
    expect(game.combat.inCombat(elite)).toBe(false);
    expect(elite.combat!.poise).toBe(POISE_MAX);
  });

  it('applies on-hit statuses by chance and skips every extra for damage over time', () => {
    const { game, p } = createRig();
    const d = spawnDummy(game, 0.5, -2.5);
    game.combat.dealDamage(p, d, { amount: 5, type: 'physical', canCrit: false, statuses: [{ key: 'bleed', chance: 0 }, { key: 'slow', chance: 1 }] });
    expect(game.combat.hasStatus(d, 'slow')).toBe(true);
    expect(game.combat.hasStatus(d, 'bleed')).toBe(false);
    expect(d.visual!.flash).toBeGreaterThan(0);
    expect(d.combat!.lastHitBy).toBe(p.id);
    expect(d.combat!.combatTimer).toBe(0);
    expect(p.combat!.combatTimer).toBe(0);
    expect(d.vitals!.hpDelay).toBe(HP_REGEN_DELAY);

    const other = spawnDummy(game, 3.5, -2.5);
    const cues = record(game, 'vfx');
    const res = game.combat.dealDamage(p, other, { amount: 5, type: 'fire', dot: true, knockback: 9, poise: 500, statuses: [{ key: 'burn' }] });
    expect(res.dealt).toBe(5);
    expect(other.visual!.flash).toBe(0);
    expect(other.vel.x).toBe(0);
    expect(other.vel.z).toBe(0);
    expect(other.combat!.stagger).toBe(0);
    expect(game.combat.hasStatus(other, 'burn')).toBe(false);
    expect(cues).toHaveLength(0);
  });

  it('emits hit cues by name', () => {
    const { game, p } = createRig();
    const soft = spawnDummy(game, 0.5, -2.5);
    const hard = spawnDummy(game, 3.5, -2.5, { stats: { armor: 200 } });
    const sounds = record(game, 'sfx');
    const cues = record(game, 'vfx');
    game.combat.dealDamage(p, soft, { amount: 10, type: 'physical', canCrit: false });
    game.combat.dealDamage(p, hard, { amount: 10, type: 'physical', canCrit: false });
    game.combat.dealDamage(p, soft, { amount: 10, type: 'physical', critBonus: 1 });
    expect(sounds.map((s) => s.name)).toEqual(['hit_flesh', 'hit_armor', 'hit_crit']);
    expect(cues.map((c) => c.name)).toEqual(['hit_spark', 'hit_spark', 'hit_crit']);
  });

  it('heals up to the maximum, scaled by the healer', () => {
    const { game, p } = createRig();
    const heals = record(game, 'combat:heal');
    const max = getStat(p, 'maxHp');
    p.vitals!.hp = 20;
    setBaseStats(p, { healPower: 0.5 });
    expect(game.combat.heal(p, p, 10)).toBe(15);
    expect(p.vitals!.hp).toBe(35);
    expect(game.combat.heal(null, p, 9999)).toBe(max - 35);
    expect(p.vitals!.hp).toBe(max);
    expect(game.combat.heal(p, p, 10)).toBe(0);
    expect(heals).toHaveLength(2);
  });

  it('tells friend from foe', () => {
    const { game, p } = createRig();
    const hostile = spawnDummy(game, 0.5, -3);
    const neutral = spawnDummy(game, 3.5, -3, { team: 'neutral' });
    const pet = spawnDummy(game, -3.5, -3, { team: 'friendly', ownerId: p.id });
    const c = game.combat;
    expect(c.isHostile(p, hostile)).toBe(true);
    expect(c.isHostile(hostile, pet)).toBe(true);
    expect(c.isHostile(p, neutral)).toBe(false);
    expect(c.isHostile(p, pet)).toBe(false);
    expect(c.isHostile(p, p)).toBe(false);
    // The player may hunt neutral wildlife, never its own side; a creature only hits neutrals it has singled out.
    expect(c.canHit(p, neutral)).toBe(true);
    expect(c.canHit(p, pet)).toBe(false);
    expect(c.canHit(p, pet, pet.id)).toBe(false);
    expect(c.canHit(hostile, neutral)).toBe(false);
    expect(c.canHit(hostile, neutral, neutral.id)).toBe(true);
    expect(lost(hostile)).toBe(0);
  });

  it('finds targets nearest first, living, in sight', () => {
    const { game, p } = createRig();
    const far = spawnDummy(game, 0.5, -9);
    const near = spawnDummy(game, 0.5, -4);
    const dead = spawnDummy(game, 3.5, -3);
    spawnDummy(game, -3.5, -3, { team: 'neutral' });
    const outside = spawnDummy(game, 0.5, 18);
    game.combat.kill(dead);
    game.run(1);
    expect(game.combat.findTargets(p, 12)).toEqual([near, far]);
    expect(game.combat.findTargets(p, 30)).toEqual([near, far, outside]);
    expect(game.combat.findTargets(near, 12)).toEqual([p]);
  });
});
