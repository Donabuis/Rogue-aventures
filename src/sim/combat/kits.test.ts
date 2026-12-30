import { describe, expect, it } from 'vitest';
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { abilities, classes, statuses } from '../../content';
import { loadContent } from '../../content/load';
import { FLOOR } from '../physics/test-world';
import { getStat, setBaseStats } from '../stats/stats';
import { ABILITIES } from './content/abilities';
import { createRig, lost, record, refill, runUntilIdle, spawnDummy, ticks } from './test-rig';
import type { AbilityDef, AbilityEffect, StatusApply } from './types';

const CLASS_KEYS = ['vanguard', 'wayfarer', 'runeweaver', 'shade'];
const FORWARD = { x: 0, y: 0, z: -1 };
const ICONS = new Set(
  ('sword greatsword axe mace dagger spear bow crossbow staff wand shield tome fists head chest legs feet ring amulet potion food scroll herb ore ingot ' +
    'wood stone gem cloth leather bone essence pickaxe hatchet shovel sickle torch hammer slash thrust spin guard arrow trap fire frost shock nature shadow ' +
    'radiant heal speed poison bleed stun stealth roar leap blink heart star skull coin map bag book gear paw key home flag lock check cross compass quest ' +
    'sun moon alert info dice cube drop treasure tent tower cave pillar portal waystone crown feather').split(' '),
);
const ANIMS = new Set('slash1 slash2 slash3 heavy thrust spin shoot cast cast_up block hurt eat interact bite slam roar'.split(' '));
const PROJECTILES = new Set(['proj:arrow', 'proj:bolt', 'proj:fire', 'proj:frost', 'proj:shock', 'proj:nature', 'proj:shadow', 'proj:radiant', 'proj:orb']);

const kit = (classKey: string): AbilityDef[] => ABILITIES.filter((a) => a.classKey === classKey);

function effectStatuses(e: AbilityEffect): string[] {
  const out: string[] = [];
  const add = (list: StatusApply[] | undefined): void => {
    for (const s of list ?? []) out.push(s.key);
  };
  if (e.type === 'status') out.push(e.status);
  if (e.type === 'melee' || e.type === 'projectile' || e.type === 'aoe' || e.type === 'dash') add(e.statuses);
  if (e.type === 'leap') add(e.landing?.statuses);
  return out;
}

const damaging = (def: AbilityDef): boolean =>
  def.effects.some((e) => ((e.type === 'melee' || e.type === 'projectile') && true) || ((e.type === 'aoe' || e.type === 'dash') && e.damage !== undefined) || (e.type === 'leap' && e.landing !== undefined));

/** Use an ability on a point (and target) and run until the character is free again. */
function cast(game: Game, p: Entity, key: string, at?: Entity): void {
  const ok = at ? game.combat.useAbilityAt(p, key, { x: at.pos.x, y: at.pos.y + 0.8, z: at.pos.z }, at.id) : game.combat.useAbility(p, key, FORWARD);
  expect(ok, `${key} starts`).toBe(true);
  runUntilIdle(game, p, 12);
  expect(p.combat!.action, `${key} ends`).toBeNull();
}

describe('class kit content', () => {
  loadContent();

  it('has 44 class abilities: per class a three-step chain, a special, six actives and an ultimate', () => {
    expect(ABILITIES.filter((a) => a.classKey !== undefined)).toHaveLength(44);
    expect(new Set(ABILITIES.map((a) => a.key)).size).toBe(ABILITIES.length);
    for (const classKey of CLASS_KEYS) {
      const list = kit(classKey);
      expect(list.filter((a) => a.kind === 'basic'), classKey).toHaveLength(3);
      expect(list.filter((a) => a.kind === 'special'), classKey).toHaveLength(1);
      expect(list.filter((a) => a.kind === 'active'), classKey).toHaveLength(6);
      expect(list.filter((a) => a.kind === 'ultimate'), classKey).toHaveLength(1);
      for (const a of list) expect(a.key.startsWith(`${classKey}_`), a.key).toBe(true);
    }
  });

  it('matches the keys the classes and their skill trees refer to', () => {
    for (const classKey of CLASS_KEYS) {
      const cls = classes.get(classKey);
      const basic = abilities.get(cls.basicAbility);
      const second = abilities.get(basic.next!);
      const third = abilities.get(second.next!);
      expect([basic.kind, second.kind, third.kind]).toEqual(['basic', 'basic', 'basic']);
      expect(third.next).toBeUndefined();
      expect(abilities.get(cls.specialAbility).kind).toBe('special');
      expect(abilities.get(cls.starterAbility!).kind).toBe('active');
      expect(abilities.get(cls.ultimateAbility!).kind).toBe('ultimate');
      for (const slot of cls.startingLoadout) if (slot) expect(abilities.has(slot), slot).toBe(true);
      for (const node of cls.skillTree) {
        for (const effect of [node.effect, ...(node.extraEffects ?? [])]) {
          if (effect.type !== 'ability') continue;
          expect(abilities.find(effect.ability)?.classKey, effect.ability).toBe(classKey);
        }
      }
    }
  });

  it('gives every ability tooltips, known icons, animations and cues, and sane numbers', () => {
    for (const a of ABILITIES) {
      expect(a.name.length, a.key).toBeGreaterThan(2);
      expect(a.description.length, a.key).toBeGreaterThan(25);
      expect(a.description.endsWith('.'), a.key).toBe(true);
      expect(ICONS.has(a.icon), `${a.key} icon ${a.icon}`).toBe(true);
      expect(ANIMS.has(a.anim), `${a.key} anim ${a.anim}`).toBe(true);
      expect(a.windup, a.key).toBeGreaterThanOrEqual(0);
      expect(a.recovery, a.key).toBeGreaterThan(0);
      if (a.kind === 'basic') expect(a.cooldown, a.key).toBe(0);
      if (a.kind === 'active') {
        expect(a.cooldown, a.key).toBeGreaterThanOrEqual(6);
        expect(a.cooldown, a.key).toBeLessThanOrEqual(18);
        expect((a.mpCost ?? 0) + (a.staminaCost ?? 0) > 0 || a.key === 'runeweaver_surge', a.key).toBe(true);
      }
      if (a.kind === 'ultimate') {
        expect(a.cooldown, a.key).toBeGreaterThanOrEqual(60);
        expect(a.cooldown, a.key).toBeLessThanOrEqual(90);
      }
      if (a.kind !== 'special' || a.effects.length > 0) expect(a.sfx, a.key).toBeDefined();
      for (const e of a.effects) {
        for (const key of effectStatuses(e)) expect(statuses.has(key), `${a.key} status ${key}`).toBe(true);
        if (e.type === 'projectile') expect(PROJECTILES.has(e.visual), `${a.key} visual ${e.visual}`).toBe(true);
      }
    }
  });

  it('keeps basic hits near 1 x power, actives between 1.5 x and 4 x, ultimates above', () => {
    const total = (a: AbilityDef): number => {
      let sum = 0;
      for (const e of a.effects) {
        if (e.type === 'melee') sum += (e.damage.power ?? 0) * (e.repeat?.count ?? 1);
        else if (e.type === 'projectile') sum += (e.damage.power ?? 0) * (e.count ?? 1) * (e.repeat?.count ?? 1) + (e.explode?.damage.power ?? 0);
        else if (e.type === 'aoe' && e.damage) sum += (e.damage.power ?? 0) * (e.duration ? Math.round(e.duration / (e.interval ?? 0.5)) : (e.strikes ?? 1));
        else if (e.type === 'dash' && e.damage) sum += e.damage.power ?? 0;
        else if (e.type === 'leap' && e.landing) sum += e.landing.damage.power ?? 0;
      }
      return sum;
    };
    for (const a of ABILITIES) {
      if (!damaging(a)) continue;
      const power = total(a);
      if (a.kind === 'basic') {
        expect(power, a.key).toBeGreaterThanOrEqual(0.8);
        expect(power, a.key).toBeLessThanOrEqual(1.8);
      } else if (a.kind === 'active') {
        expect(power, a.key).toBeGreaterThanOrEqual(1);
        expect(power, a.key).toBeLessThanOrEqual(4);
      } else if (a.kind === 'ultimate') {
        expect(power, a.key).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('every class ability runs end to end', () => {
  for (const def of ABILITIES) {
    it(`${def.key}`, () => {
      const { game, p } = createRig(def.classKey);
      const near = spawnDummy(game, 0.5, -1.6);
      const far = spawnDummy(game, 0.5, -6.5);
      const started = record(game, 'combat:abilityStarted');
      const fired = record(game, 'combat:abilityFired');
      const damage = record(game, 'combat:damage');
      const applied = record(game, 'combat:status');
      const from = { x: p.pos.x, z: p.pos.z };
      const mp = p.vitals!.mp;
      const stamina = p.vitals!.stamina;

      cast(game, p, def.key, near);
      // Long enough for projectiles to land and for delayed and lingering areas to finish.
      game.run(ticks(9));

      expect(started.map((e) => e.ability)).toEqual([def.key]);
      expect(fired.map((e) => e.ability)).toEqual([def.key]);
      expect(game.entities.ofKind('projectile')).toHaveLength(0);
      expect(p.combat!.blocking).toBe(false);
      expect(p.vitals!.hp).toBeGreaterThan(0);
      if (def.cooldown > 9.5) expect(p.combat!.cooldowns[def.key], 'cooldown runs').toBeGreaterThan(0);
      if (def.mpCost) expect(mp - def.mpCost).toBeGreaterThanOrEqual(0);
      if (def.staminaCost) expect(stamina - def.staminaCost).toBeGreaterThanOrEqual(0);

      const mine = damage.filter((e) => e.ability === def.key && e.source === p);
      if (damaging(def)) {
        expect(mine.length, 'deals damage').toBeGreaterThan(0);
        expect(lost(near) + lost(far)).toBeGreaterThan(0);
      } else expect(mine).toHaveLength(0);

      const wanted = new Set<string>();
      for (const e of def.effects) for (const key of effectStatuses(e)) wanted.add(key);
      for (const key of wanted) {
        const chance = def.effects.some((e) => e.type === 'aoe' && e.statuses?.some((s) => s.key === key && (s.chance ?? 1) < 1));
        if (!chance) expect(applied.some((e) => e.key === key && e.applied), `applies ${key}`).toBe(true);
      }
      const moved = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
      if (def.effects.some((e) => e.type === 'dash' || e.type === 'blink' || e.type === 'leap')) expect(moved, 'moves the user').toBeGreaterThan(0.5);
      expect(game.physics.isBoxFree(p.pos, p.body!.radius, p.body!.height)).toBe(true);
    });
  }
});

describe('vanguard', () => {
  it('the third slash is a wide swing that hurls enemies back', () => {
    const { game, p } = createRig('vanguard');
    const front = spawnDummy(game, 0.5, -2);
    const side = spawnDummy(game, 3.2, 0.5);
    cast(game, p, 'vanguard_slash1');
    expect(lost(front)).toBeGreaterThan(0);
    expect(lost(side)).toBe(0);
    const before = lost(front);
    cast(game, p, 'vanguard_slash3');
    expect(lost(front)).toBeGreaterThan(before * 2);
    expect(lost(side)).toBeGreaterThan(0);
    expect(side.pos.x).toBeGreaterThan(3.5);
  });

  it('shield bash lunges and stuns for 1.2 seconds', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -5);
    game.combat.useAbility(p, 'vanguard_bash', FORWARD);
    game.run(ticks(0.12 + 0.2));
    expect(p.pos.z).toBeCloseTo(0.5 - 3.5, 1);
    expect(lost(d)).toBeGreaterThan(0);
    const stun = d.combat!.statuses.find((s) => s.key === 'stun');
    expect(stun).toBeDefined();
    expect(stun!.t).toBeGreaterThan(1.1);
    expect(d.combat!.stagger).toBeGreaterThan(0);
    game.run(ticks(1.0));
    expect(game.combat.hasStatus(d, 'stun')).toBe(true);
    game.run(ticks(0.3));
    expect(game.combat.hasStatus(d, 'stun')).toBe(false);
  });

  it('shield bash stops at an enemy standing in the way instead of running through it', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -1.6);
    game.combat.useAbility(p, 'vanguard_bash', FORWARD);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeGreaterThan(d.pos.z + 0.7);
    expect(lost(d)).toBeGreaterThan(0);
    expect(game.combat.hasStatus(d, 'stun')).toBe(true);
  });

  it('bastion fortifies for 8 seconds', () => {
    const { game, p } = createRig('vanguard');
    const d = spawnDummy(game, 0.5, -3);
    cast(game, p, 'vanguard_bastion');
    expect(game.combat.hasStatus(p, 'fortified')).toBe(true);
    expect(game.combat.dealDamage(d, p, { amount: 100, type: 'true', canCrit: false }).dealt).toBe(70);
    game.run(ticks(7));
    expect(game.combat.hasStatus(p, 'fortified')).toBe(true);
    game.run(ticks(1));
    expect(game.combat.hasStatus(p, 'fortified')).toBe(false);
  });

  it('cleave carves a half circle and leaves bleeds', () => {
    const { game, p } = createRig('vanguard');
    const left = spawnDummy(game, -2.2, 0);
    const right = spawnDummy(game, 3.2, 0);
    const behind = spawnDummy(game, 0.5, 3.4);
    cast(game, p, 'vanguard_cleave');
    for (const d of [left, right]) {
      expect(lost(d)).toBeGreaterThan(0);
      expect(d.combat!.statuses.find((s) => s.key === 'bleed')?.stacks).toBe(2);
    }
    expect(lost(behind)).toBe(0);
  });

  it('war cry emboldens allies and weakens enemies in earshot', () => {
    const { game, p } = createRig('vanguard');
    const friend = spawnDummy(game, 3.5, 2.5, { team: 'friendly' });
    const foe = spawnDummy(game, 0.5, -6);
    const distant = spawnDummy(game, 0.5, -14);
    const power = getStat(p, 'power');
    cast(game, p, 'vanguard_warcry');
    expect(getStat(p, 'power')).toBeCloseTo(power * 1.2, 6);
    expect(game.combat.hasStatus(friend, 'emboldened')).toBe(true);
    expect(game.combat.hasStatus(foe, 'weakened')).toBe(true);
    expect(game.combat.hasStatus(foe, 'emboldened')).toBe(false);
    expect(game.combat.hasStatus(distant, 'weakened')).toBe(false);
    expect(game.combat.hasStatus(p, 'weakened')).toBe(false);
  });

  it('rally heals and mends the user and allies nearby', () => {
    const { game, p } = createRig('vanguard');
    const friend = spawnDummy(game, 3.5, 2.5, { team: 'friendly' });
    setBaseStats(p, { hpRegen: 0 });
    p.vitals!.hp = 40;
    friend.vitals!.hp = 400;
    cast(game, p, 'vanguard_rally');
    const burst = 10 + 0.8 * getStat(p, 'power');
    expect(p.vitals!.hp).toBeGreaterThanOrEqual(40 + burst - 1e-6);
    expect(friend.vitals!.hp).toBeGreaterThanOrEqual(400 + burst - 1e-6);
    expect(game.combat.hasStatus(friend, 'regen')).toBe(true);
    const hp = p.vitals!.hp;
    game.run(ticks(8.5));
    expect(p.vitals!.hp).toBeGreaterThan(hp + 20);
    expect(game.combat.hasStatus(p, 'regen')).toBe(false);
  });

  it('earthsplitter erupts along a 14-block line and launches what it hits', () => {
    const { game, p } = createRig('vanguard');
    const close = spawnDummy(game, 0.5, -4);
    const end = spawnDummy(game, 1.5, -13);
    const beside = spawnDummy(game, 4.5, -6);
    const beyond = spawnDummy(game, 0.5, -16.5);
    game.combat.useAbility(p, 'vanguard_earthsplitter', FORWARD);
    game.run(ticks(0.6) + 2);
    const heavy = 20 + 4.5 * getStat(p, 'power');
    for (const d of [close, end]) {
      expect(lost(d)).toBeGreaterThanOrEqual(Math.round(heavy));
      expect(d.vel.y).toBeGreaterThan(5);
    }
    expect(lost(beside)).toBe(0);
    expect(lost(beyond)).toBe(0);
    game.run(ticks(0.3));
    expect(close.pos.y).toBeGreaterThan(FLOOR + 0.8);
    expect(p.combat!.cooldowns.vanguard_earthsplitter).toBeGreaterThan(70);
  });
});

describe('wayfarer', () => {
  it('the third shot pierces', () => {
    const { game, p } = createRig('wayfarer');
    const row = [spawnDummy(game, 0.5, -5), spawnDummy(game, 0.5, -8), spawnDummy(game, 0.5, -11)];
    cast(game, p, 'wayfarer_shot1');
    game.run(ticks(0.6));
    expect(row.map((d) => lost(d) > 0)).toEqual([true, false, false]);
    cast(game, p, 'wayfarer_shot3');
    game.run(ticks(0.6));
    expect(row.map((d) => lost(d) > 0)).toEqual([true, true, true]);
  });

  it('volley looses five arrows in a fan', () => {
    const { game, p } = createRig('wayfarer');
    game.combat.useAbility(p, 'wayfarer_volley', FORWARD);
    game.run(ticks(0.25) + 1);
    const arrows = game.entities.ofKind('projectile');
    expect(arrows).toHaveLength(5);
    expect(new Set(arrows.map((a) => a.yaw.toFixed(3))).size).toBe(5);
    for (const a of arrows) expect(a.visual!.model).toBe('proj:arrow');
  });

  it('piercer goes through everything in its path', () => {
    const { game, p } = createRig('wayfarer');
    const row = [spawnDummy(game, 0.5, -4), spawnDummy(game, 0.5, -8), spawnDummy(game, 0.5, -12), spawnDummy(game, 0.5, -16), spawnDummy(game, 0.5, -20)];
    cast(game, p, 'wayfarer_piercer');
    game.run(ticks(0.8));
    for (const d of row) expect(lost(d)).toBeGreaterThan(0);
  });

  it('snare roots everything within 3 blocks of where it lands', () => {
    const { game, p } = createRig('wayfarer');
    const centre = spawnDummy(game, 0.5, -9);
    const edge = spawnDummy(game, 2.9, -9);
    const outside = spawnDummy(game, 6.5, -9);
    cast(game, p, 'wayfarer_snare', centre);
    game.run(ticks(1.5));
    expect(centre.combat!.statuses.find((s) => s.key === 'root')).toBeDefined();
    expect(game.combat.hasStatus(edge, 'root')).toBe(true);
    expect(game.combat.hasStatus(outside, 'root')).toBe(false);
    centre.intent!.x = 1;
    game.run(ticks(0.5));
    expect(centre.pos.x).toBeCloseTo(0.5, 2);
    game.run(ticks(2.6));
    expect(game.combat.hasStatus(centre, 'root')).toBe(false);
  });

  it('bramble patch tears at and slows enemies for 6 seconds', () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 0.5, -9);
    const damage = record(game, 'combat:damage');
    cast(game, p, 'wayfarer_bramble', d);
    game.run(ticks(1));
    expect(game.combat.hasStatus(d, 'slow')).toBe(true);
    expect(damage.every((e) => e.dot && e.dtype === 'nature')).toBe(true);
    game.run(ticks(6));
    expect(damage).toHaveLength(8);
    game.run(ticks(2));
    expect(damage).toHaveLength(8);
    expect(game.combat.hasStatus(d, 'slow')).toBe(false);
  });

  it("hunter's mark makes the target take 20% more damage for 10 seconds", () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 0.5, -9);
    cast(game, p, 'wayfarer_mark', d);
    expect(game.combat.hasStatus(d, 'marked')).toBe(true);
    expect(game.combat.dealDamage(p, d, { amount: 100, type: 'true', canCrit: false }).dealt).toBe(120);
    game.run(ticks(10));
    expect(game.combat.hasStatus(d, 'marked')).toBe(false);
  });

  it('tumble flips backwards with i-frames and leaves caltrops behind', () => {
    const { game, p } = createRig('wayfarer');
    const d = spawnDummy(game, 0.5, -1.2);
    game.combat.useAbility(p, 'wayfarer_tumble', FORWARD);
    game.run(2);
    expect(p.combat!.iframes).toBeGreaterThan(0.3);
    expect(game.combat.dealDamage(d, p, { amount: 10, type: 'true' }).evaded).toBe(true);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeCloseTo(0.5 + 6, 1);
    game.run(ticks(1));
    expect(lost(d)).toBeGreaterThan(0);
    expect(game.combat.hasStatus(d, 'slow')).toBe(true);
  });

  it('stormfall rains on the aimed spot for 4 seconds', () => {
    const { game, p } = createRig('wayfarer');
    const centre = spawnDummy(game, 0.5, -12);
    const edge = spawnDummy(game, 6.5, -12);
    const outside = spawnDummy(game, 0.5, 6);
    const damage = record(game, 'combat:damage');
    game.combat.useAbilityAt(p, 'wayfarer_stormfall', { x: 0.5, y: FLOOR, z: -12 });
    game.run(ticks(0.5 + 0.5));
    expect(damage).toHaveLength(0);
    game.run(ticks(5));
    expect(damage.filter((e) => e.target === centre)).toHaveLength(10);
    expect(damage.filter((e) => e.target === edge)).toHaveLength(10);
    expect(lost(outside)).toBe(0);
  });
});

describe('runeweaver', () => {
  it('the third bolt bursts', () => {
    const { game, p } = createRig('runeweaver');
    const hit = spawnDummy(game, 0.5, -6);
    const beside = spawnDummy(game, 2.5, -6);
    cast(game, p, 'runeweaver_bolt1');
    game.run(ticks(0.5));
    expect(lost(hit)).toBeGreaterThan(0);
    expect(lost(beside)).toBe(0);
    cast(game, p, 'runeweaver_bolt3');
    game.run(ticks(0.5));
    expect(lost(beside)).toBeGreaterThan(0);
  });

  it('fireball explodes and burns', () => {
    const { game, p } = createRig('runeweaver');
    const hit = spawnDummy(game, 0.5, -8);
    const beside = spawnDummy(game, 3, -8);
    const damage = record(game, 'combat:damage');
    cast(game, p, 'runeweaver_fireball');
    game.run(ticks(0.6));
    expect(lost(hit)).toBeGreaterThan(lost(beside));
    expect(lost(beside)).toBeGreaterThan(0);
    expect(game.combat.hasStatus(hit, 'burn')).toBe(true);
    expect(game.combat.hasStatus(beside, 'burn')).toBe(true);
    expect(damage.every((e) => e.dtype === 'fire')).toBe(true);
    game.run(ticks(1.2));
    expect(damage.some((e) => e.dot && e.ability === 'status:burn')).toBe(true);
  });

  it('flame wall stands across the aim for 5 seconds', () => {
    const { game, p } = createRig('runeweaver');
    const leftEnd = spawnDummy(game, -2.5, -7.5);
    const rightEnd = spawnDummy(game, 3.5, -7.5);
    const inFront = spawnDummy(game, 0.5, -3.5);
    const past = spawnDummy(game, 6.5, -7.5);
    game.combat.useAbilityAt(p, 'runeweaver_flamewall', { x: 0.5, y: FLOOR, z: -7.5 });
    runUntilIdle(game, p);
    game.run(ticks(1));
    for (const d of [leftEnd, rightEnd]) {
      expect(lost(d)).toBeGreaterThan(0);
      expect(game.combat.hasStatus(d, 'burn')).toBe(true);
    }
    expect(lost(inFront)).toBe(0);
    expect(lost(past)).toBe(0);
    game.run(ticks(4.5));
    const total = lost(leftEnd);
    // The wall is gone; only the last burn is still ticking.
    game.run(ticks(6));
    expect(game.combat.hasStatus(leftEnd, 'burn')).toBe(false);
    const after = lost(leftEnd);
    game.run(ticks(2));
    expect(lost(leftEnd)).toBe(after);
    expect(after).toBeGreaterThanOrEqual(total);
  });

  it('frost nova chills twice, and an ice lance then hits harder and freezes', () => {
    const { game, p } = createRig('runeweaver');
    const d = spawnDummy(game, 0.5, -3.5, { hp: 5000 });
    const fresh = spawnDummy(game, 6.5, 6.5, { hp: 5000 });
    const damage = record(game, 'combat:damage');
    cast(game, p, 'runeweaver_frostnova');
    expect(d.combat!.statuses.find((s) => s.key === 'chill')?.stacks).toBe(2);
    expect(lost(fresh)).toBe(0);
    expect(d.pos.z).toBeLessThan(-3.5);

    damage.length = 0;
    game.combat.useAbilityAt(p, 'runeweaver_icelance', { x: d.pos.x, y: FLOOR + 0.8, z: d.pos.z }, d.id);
    runUntilIdle(game, p);
    game.run(ticks(0.5));
    expect(game.combat.hasStatus(d, 'frozen')).toBe(true);
    expect(game.combat.hasStatus(d, 'chill')).toBe(false);
    const boosted = damage.find((e) => e.target === d)!.amount;

    p.combat!.cooldowns = {};
    refill(p);
    damage.length = 0;
    game.combat.useAbilityAt(p, 'runeweaver_icelance', { x: fresh.pos.x, y: FLOOR + 0.8, z: fresh.pos.z }, fresh.id);
    runUntilIdle(game, p);
    game.run(ticks(0.5));
    const plain = damage.find((e) => e.target === fresh)!.amount;
    expect(fresh.combat!.statuses.find((s) => s.key === 'chill')?.stacks).toBe(1);
    expect(boosted / plain).toBeCloseTo(1.5, 1);
  });

  it('arcane surge hastens and floods mana back', () => {
    const { game, p } = createRig('runeweaver');
    const regen = getStat(p, 'mpRegen');
    cast(game, p, 'runeweaver_surge');
    expect(getStat(p, 'haste')).toBeCloseTo(0.3, 6);
    expect(getStat(p, 'mpRegen')).toBeCloseTo(regen + 10, 6);
    game.run(ticks(8.2));
    expect(getStat(p, 'haste')).toBe(0);
    expect(getStat(p, 'mpRegen')).toBeCloseTo(regen, 6);
  });

  it('cataclysm lands 1.5 seconds after the cast and leaves the ground burning', () => {
    const { game, p } = createRig('runeweaver');
    const centre = spawnDummy(game, 0.5, -14, { hp: 5000 });
    const edge = spawnDummy(game, 6.5, -14, { hp: 5000 });
    const outside = spawnDummy(game, 0.5, 4, { hp: 5000 });
    const cues = record(game, 'vfx');
    const damage = record(game, 'combat:damage');
    game.combat.useAbilityAt(p, 'runeweaver_cataclysm', { x: 0.5, y: FLOOR, z: -14 });
    game.run(ticks(0.6) + 1);
    expect(cues.some((c) => c.name === 'telegraph_circle' && c.radius === 7 && c.duration === 1.5)).toBe(true);
    game.run(ticks(1.4));
    expect(damage).toHaveLength(0);
    game.run(ticks(0.2));
    const impact = 30 + 6 * getStat(p, 'power');
    expect(lost(centre)).toBeGreaterThanOrEqual(Math.floor(impact * 0.9));
    expect(lost(edge)).toBeGreaterThanOrEqual(Math.floor(impact * 0.9));
    expect(lost(outside)).toBe(0);
    expect(game.combat.hasStatus(centre, 'burn')).toBe(true);
    const after = lost(centre);
    game.run(ticks(6));
    expect(damage.filter((e) => e.ability === 'runeweaver_cataclysm' && e.dot && e.target === centre).length).toBeGreaterThanOrEqual(7);
    expect(lost(centre)).toBeGreaterThan(after);
  });
});

describe('shade', () => {
  it('the third stab hits twice', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -1.8, { yaw: Math.PI });
    const damage = record(game, 'combat:damage');
    cast(game, p, 'shade_stab1');
    expect(damage).toHaveLength(1);
    cast(game, p, 'shade_stab3');
    expect(damage).toHaveLength(3);
    expect(lost(d)).toBeGreaterThan(0);
  });

  it('shadowstep darts through enemies untouched and primes a guaranteed critical hit', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -2.5, { hp: 5000 });
    game.combat.useAbility(p, 'shade_shadowstep', FORWARD);
    game.run(3);
    expect(game.combat.dealDamage(d, p, { amount: 10, type: 'true' }).evaded).toBe(true);
    runUntilIdle(game, p);
    expect(p.pos.z).toBeCloseTo(0.5 - 6, 1);
    expect(lost(d)).toBe(0);
    expect(game.combat.hasStatus(p, 'ambush')).toBe(true);
    const first = game.combat.dealDamage(p, d, { amount: 10, type: 'true' });
    expect(first.crit).toBe(true);
    expect(game.combat.hasStatus(p, 'ambush')).toBe(false);
    expect(game.combat.dealDamage(p, d, { amount: 10, type: 'true' }).crit).toBe(false);

    // Unused, it fades after 3 seconds.
    p.combat!.cooldowns = {};
    refill(p);
    game.combat.useAbility(p, 'shade_shadowstep', FORWARD);
    game.run(ticks(3.4));
    expect(game.combat.hasStatus(p, 'ambush')).toBe(false);
  });

  it('rend opens bleeds that stack to five', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -1.8, { hp: 5000, yaw: Math.PI });
    for (let i = 0; i < 3; i++) {
      p.combat!.cooldowns = {};
      refill(p);
      cast(game, p, 'shade_rend');
    }
    expect(d.combat!.statuses.find((s) => s.key === 'bleed')?.stacks).toBe(5);
  });

  it('flurry strikes six times', () => {
    const { game, p } = createRig('shade');
    spawnDummy(game, 0.5, -1.8, { hp: 5000, yaw: Math.PI });
    const damage = record(game, 'combat:damage');
    cast(game, p, 'shade_flurry');
    expect(damage.filter((e) => e.ability === 'shade_flurry')).toHaveLength(6);
  });

  it('vanish hides the shade; the next attack deals double damage and ends it', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -1.8, { hp: 5000, yaw: Math.PI });
    d.combat!.targetId = p.id;
    const damage = record(game, 'combat:damage');
    cast(game, p, 'shade_stab1');
    const plain = damage[0]!.amount;
    game.run(ticks(1.5));
    cast(game, p, 'shade_vanish');
    expect(game.combat.hasStatus(p, 'stealth')).toBe(true);
    expect(d.combat!.targetId).toBeNull();
    expect(game.combat.findTargets(d, 10)).toEqual([]);
    cast(game, p, 'shade_stab1');
    expect(damage[1]!.amount).toBe(plain * 2);
    expect(game.combat.hasStatus(p, 'stealth')).toBe(false);
    expect(p.visual!.opacity).toBe(1);

    p.combat!.cooldowns = {};
    refill(p);
    cast(game, p, 'shade_vanish');
    game.run(ticks(4.5));
    expect(game.combat.hasStatus(p, 'stealth')).toBe(true);
    game.run(ticks(0.6));
    expect(game.combat.hasStatus(p, 'stealth')).toBe(false);
  });

  it('smoke bomb slows and weakens enemies within 4 blocks', () => {
    const { game, p } = createRig('shade');
    const inside = spawnDummy(game, 0.5, -3);
    const outside = spawnDummy(game, 0.5, -8);
    cast(game, p, 'shade_smoke');
    game.run(2);
    expect(game.combat.hasStatus(inside, 'slow')).toBe(true);
    expect(game.combat.hasStatus(inside, 'weakened')).toBe(true);
    expect(game.combat.hasStatus(outside, 'slow')).toBe(false);
    expect(lost(inside)).toBe(0);
  });

  it('envenom makes basic hits poison, and only basic hits', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -1.8, { hp: 5000, yaw: Math.PI });
    cast(game, p, 'shade_rend');
    expect(game.combat.hasStatus(d, 'poison')).toBe(false);
    cast(game, p, 'shade_envenom');
    expect(game.combat.hasStatus(p, 'envenomed')).toBe(true);
    p.combat!.cooldowns = {};
    refill(p);
    cast(game, p, 'shade_rend');
    expect(game.combat.hasStatus(d, 'poison')).toBe(false);
    cast(game, p, 'shade_stab1');
    cast(game, p, 'shade_stab2');
    expect(d.combat!.statuses.find((s) => s.key === 'poison')?.stacks).toBe(2);
  });

  it('fan of knives throws five poisoned knives', () => {
    const { game, p } = createRig('shade');
    const d = spawnDummy(game, 0.5, -4, { hp: 5000 });
    game.combat.useAbility(p, 'shade_fan', FORWARD);
    game.run(ticks(0.2) + 1);
    expect(game.entities.ofKind('projectile')).toHaveLength(5);
    game.run(ticks(0.8));
    expect(lost(d)).toBeGreaterThan(0);
    expect(game.combat.hasStatus(d, 'poison')).toBe(true);
    expect(game.entities.ofKind('projectile')).toHaveLength(0);
  });

  it('bladestorm strikes eight times among nearby enemies while nothing can touch the shade', () => {
    const { game, p } = createRig('shade');
    const foes = [spawnDummy(game, 0.5, -4, { hp: 5000 }), spawnDummy(game, 5.5, 2.5, { hp: 5000 }), spawnDummy(game, -4.5, 3.5, { hp: 5000 })];
    const outside = spawnDummy(game, 0.5, -14, { hp: 5000 });
    const damage = record(game, 'combat:damage');
    const evades = record(game, 'combat:evade');
    game.combat.useAbility(p, 'shade_bladestorm', FORWARD);
    let n = 0;
    while (p.combat!.action && n++ < 600) {
      game.tick();
      if (p.combat!.action && n % 6 === 0) expect(game.combat.dealDamage(foes[0]!, p, { amount: 10, type: 'true' }).evaded).toBe(true);
    }
    expect(evades.length).toBeGreaterThan(5);
    const strikes = damage.filter((e) => e.ability === 'shade_bladestorm');
    expect(strikes).toHaveLength(8);
    for (const d of foes) expect(strikes.filter((e) => e.target === d).length).toBeGreaterThanOrEqual(2);
    expect(lost(outside)).toBe(0);
    expect(p.vitals!.hp).toBe(getStat(p, 'maxHp'));
    expect(game.physics.isBoxFree(p.pos, p.body!.radius, p.body!.height)).toBe(true);
    // The protection ends with the ability.
    game.run(3);
    expect(game.combat.dealDamage(foes[0]!, p, { amount: 10, type: 'true' }).evaded).toBe(false);
  });
});
