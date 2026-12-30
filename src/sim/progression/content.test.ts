import { describe, expect, it } from 'vitest';
import { LEVEL_CAP, armorSetHp, expectedPlayerHp, expectedPlayerPower, weaponPower, xpToNext } from '../balance';
import type { StatMod } from '../stats/types';
import { BOONS } from './content/boons';
import { CLASSES } from './content/classes';
import { CAPSTONE_LEVEL, PERKS, ULTIMATE_BRANCH, ULTIMATE_LEVEL } from './content/skills';
import { STAT_LABELS, describeMods } from './describe';
import { classStatsAt, skillPointsForLevel, totalSkillPointsAt } from './growth';
import type { ClassDef, SkillEffect, SkillNodeDef } from './types';

const ICONS = new Set(
  ('sword greatsword axe mace dagger spear bow crossbow staff wand shield tome fists head chest legs feet ring amulet potion food scroll ' +
    'herb ore ingot wood stone gem cloth leather bone essence pickaxe hatchet shovel sickle torch hammer slash thrust spin guard arrow trap ' +
    'fire frost shock nature shadow radiant heal speed poison bleed stun stealth roar leap blink heart star skull coin map bag book gear paw ' +
    'key home flag lock check cross compass quest sun moon alert info dice cube drop treasure tent tower cave pillar portal waystone crown feather').split(' '),
);

/** The class kits of the shared design: what each class must be able to learn, and how. */
const KITS: Record<string, { basic: string; special: string; starter: string; actives: string[]; ultimate: string; branches: string[]; items: Record<string, number> }> = {
  vanguard: {
    basic: 'vanguard_slash1', special: 'vanguard_guard', starter: 'vanguard_bash',
    actives: ['vanguard_bastion', 'vanguard_cleave', 'vanguard_leap', 'vanguard_warcry', 'vanguard_rally'],
    ultimate: 'vanguard_earthsplitter', branches: ['Bulwark', 'Reaver', 'Banner'],
    items: { worn_sword: 1, worn_shield: 1, minor_health_potion: 3, travel_ration: 2, torch: 8 },
  },
  wayfarer: {
    basic: 'wayfarer_shot1', special: 'wayfarer_aimed', starter: 'wayfarer_volley',
    actives: ['wayfarer_piercer', 'wayfarer_snare', 'wayfarer_bramble', 'wayfarer_mark', 'wayfarer_tumble'],
    ultimate: 'wayfarer_stormfall', branches: ['Marksman', 'Trapper', 'Beastbond'],
    items: { worn_bow: 1, minor_health_potion: 3, travel_ration: 2, torch: 8 },
  },
  runeweaver: {
    basic: 'runeweaver_bolt1', special: 'runeweaver_blink', starter: 'runeweaver_fireball',
    actives: ['runeweaver_flamewall', 'runeweaver_frostnova', 'runeweaver_icelance', 'runeweaver_chain', 'runeweaver_surge'],
    ultimate: 'runeweaver_cataclysm', branches: ['Pyre', 'Rime', 'Tempest'],
    items: { worn_staff: 1, minor_health_potion: 3, travel_ration: 2, torch: 8 },
  },
  shade: {
    basic: 'shade_stab1', special: 'shade_shadowstep', starter: 'shade_rend',
    actives: ['shade_flurry', 'shade_vanish', 'shade_smoke', 'shade_envenom', 'shade_fan'],
    ultimate: 'shade_bladestorm', branches: ['Cutthroat', 'Veil', 'Venom'],
    items: { worn_dagger: 1, minor_health_potion: 3, travel_ration: 2, torch: 8 },
  },
};

const effectsOf = (node: SkillNodeDef): SkillEffect[] => [node.effect, ...(node.extraEffects ?? [])];
const abilitiesOf = (node: SkillNodeDef): string[] => effectsOf(node).flatMap((e) => (e.type === 'ability' ? [e.ability] : []));
const within = (value: number, target: number, tolerance: number): boolean => Math.abs(value - target) <= target * tolerance;

function expectValidMods(mods: StatMod[], cls: ClassDef | null, where: string): void {
  expect(mods.length, where).toBeGreaterThan(0);
  const base = cls ? classStatsAt(cls, 1) : null;
  for (const m of mods) {
    expect(STAT_LABELS[m.stat], `${where}: stat ${m.stat}`).toBeTruthy();
    expect((m.add ?? 0) !== 0 || (m.pct ?? 0) !== 0, `${where}: ${m.stat} does nothing`).toBe(true);
    expect((m.add ?? 0) >= 0 && (m.pct ?? 0) >= 0, `${where}: ${m.stat} is a penalty`).toBe(true);
    // A percentage of nothing is nothing: pct modifiers need a stat the class actually has.
    if (m.pct && base) expect(base[m.stat] ?? 0, `${where}: pct on ${m.stat}`).toBeGreaterThan(0);
  }
}

describe('xp curve', () => {
  it('rises with level and ends at the cap', () => {
    for (let level = 1; level < LEVEL_CAP - 1; level++) expect(xpToNext(level + 1)).toBeGreaterThan(xpToNext(level));
    expect(xpToNext(1)).toBe(100);
    expect(xpToNext(LEVEL_CAP)).toBe(Infinity);
  });

  it('grants one skill point per level and a second on every fifth', () => {
    let total = 0;
    for (let level = 2; level <= LEVEL_CAP; level++) {
      expect(skillPointsForLevel(level)).toBe(level % 5 === 0 ? 2 : 1);
      total += skillPointsForLevel(level);
      expect(totalSkillPointsAt(level)).toBe(total);
    }
    expect(totalSkillPointsAt(1)).toBe(0);
    expect(totalSkillPointsAt(LEVEL_CAP)).toBe(71);
  });
});

describe('classes', () => {
  it('has the four classes with the kit of the shared design', () => {
    expect(CLASSES.map((c) => c.key)).toEqual(['vanguard', 'wayfarer', 'runeweaver', 'shade']);
    for (const cls of CLASSES) {
      const kit = KITS[cls.key]!;
      expect(cls.basicAbility).toBe(kit.basic);
      expect(cls.specialAbility).toBe(kit.special);
      expect(cls.starterAbility).toBe(kit.starter);
      expect(cls.ultimateAbility).toBe(kit.ultimate);
      expect(cls.startingLoadout).toEqual([kit.starter, null, null, null]);
      expect(Object.fromEntries(cls.startingItems.map((s) => [s.key, s.count]))).toEqual(kit.items);
      expect(ICONS.has(cls.icon)).toBe(true);
    }
  });

  it('grows along the balance targets once common gear is added', () => {
    for (const cls of CLASSES) {
      for (const level of [1, 10, 30, 60]) {
        const stats = classStatsAt(cls, level);
        const power = (stats.power as number) + weaponPower(level, 'common');
        const hp = (stats.maxHp as number) + armorSetHp(level, 'common');
        expect(within(power, expectedPlayerPower(level), 0.2), `${cls.key} power at ${level}: ${power} vs ${expectedPlayerPower(level)}`).toBe(true);
        expect(within(hp, expectedPlayerHp(level), 0.2), `${cls.key} health at ${level}: ${hp} vs ${expectedPlayerHp(level)}`).toBe(true);
      }
      // The class itself carries about half of the power, and from two thirds (early) to half (at the cap) of the health.
      for (const level of [10, 30, 60]) {
        const stats = classStatsAt(cls, level);
        expect(within(stats.power as number, expectedPlayerPower(level) * 0.5, 0.15), `${cls.key} power share at ${level}`).toBe(true);
        const share = (stats.maxHp as number) / expectedPlayerHp(level);
        expect(share, `${cls.key} health share at ${level}`).toBeGreaterThan(0.5);
        expect(share, `${cls.key} health share at ${level}`).toBeLessThan(0.78);
      }
    }
  });

  it('gives every class its identity stats', () => {
    const at1 = Object.fromEntries(CLASSES.map((c) => [c.key, classStatsAt(c, 1)]));
    const at60 = Object.fromEntries(CLASSES.map((c) => [c.key, classStatsAt(c, 60)]));
    const others = (key: string): string[] => CLASSES.map((c) => c.key).filter((k) => k !== key);
    expect(at1.vanguard!.blockPower).toBe(0.7);
    expect(at1.vanguard!.poisePower).toBeGreaterThan(0);
    expect(at1.shade!.backstab).toBe(0.35);
    expect(at1.wayfarer!.physicalPower).toBeGreaterThan(0);
    for (const k of others('vanguard')) {
      expect(at1[k]!.blockPower).toBe(0.5);
      expect(at60.vanguard!.armor).toBeGreaterThan(at60[k]!.armor as number);
      expect(at60.vanguard!.maxHp).toBeGreaterThan(at60[k]!.maxHp as number);
    }
    for (const k of others('shade')) expect(at1.shade!.critChance).toBeGreaterThan(at1[k]!.critChance as number);
    for (const k of others('runeweaver')) {
      expect(at60.runeweaver!.maxMp).toBeGreaterThan(at60[k]!.maxMp as number);
      expect(at60.runeweaver!.mpRegen).toBeGreaterThan(at60[k]!.mpRegen as number);
    }
    for (const k of ['vanguard', 'runeweaver']) expect(at1.wayfarer!.maxStamina).toBeGreaterThan(at1[k]!.maxStamina as number);
  });
});

describe('skill trees', () => {
  it('lays out three branches of six nodes and an ultimate per class', () => {
    const allKeys = new Set<string>();
    for (const cls of CLASSES) {
      const kit = KITS[cls.key]!;
      expect(cls.skillTree.length).toBe(19);
      const byKey = new Map(cls.skillTree.map((n) => [n.key, n]));
      for (const node of cls.skillTree) {
        expect(allKeys.has(node.key), `duplicate node ${node.key}`).toBe(false);
        allKeys.add(node.key);
        expect(ICONS.has(node.icon), `${node.key}: icon ${node.icon}`).toBe(true);
        expect(node.name.length).toBeGreaterThan(2);
        expect(node.description.length).toBeGreaterThan(20);
        for (const req of node.requires ?? []) {
          const parent = byKey.get(req);
          expect(parent, `${node.key} requires unknown ${req}`).toBeTruthy();
          expect(parent!.branch).toBe(node.branch);
          expect(parent!.row).toBeLessThan(node.row);
        }
      }
      expect([...new Set(cls.skillTree.map((n) => n.branch))].sort()).toEqual([...kit.branches, ULTIMATE_BRANCH].sort());

      for (const branch of kit.branches) {
        const nodes = cls.skillTree.filter((n) => n.branch === branch);
        expect(nodes.length, `${cls.key}/${branch}`).toBe(6);
        expect(new Set(nodes.map((n) => `${n.row}:${n.col}`)).size).toBe(6);
        const capstones = nodes.filter((n) => n.row === 3);
        expect(capstones.length).toBe(1);
        const cap = capstones[0]!;
        expect(cap.requiresLevel).toBe(CAPSTONE_LEVEL);
        expect(cap.requires!.length).toBeGreaterThanOrEqual(1);
        expect(nodes.every((n) => n === cap || n.row < cap.row)).toBe(true);
        expect(nodes.some((n) => n.row === 0 && !n.requires)).toBe(true);

        const abilityNodes = nodes.filter((n) => n.effect.type === 'ability');
        const passives = nodes.filter((n) => n !== cap && n.effect.type === 'stat');
        // The branch of the starter active has one ability node and a fourth passive instead.
        expect([1, 2]).toContain(abilityNodes.length);
        expect(passives.length).toBe(5 - abilityNodes.length);
        for (const n of abilityNodes) expect(n.maxRank).toBe(1);
        for (const n of passives) {
          expect(n.maxRank).toBeGreaterThanOrEqual(3);
          expect(n.maxRank).toBeLessThanOrEqual(5);
          expect(n.description).toMatch(/\d/);
        }
      }

      const ultimates = cls.skillTree.filter((n) => n.branch === ULTIMATE_BRANCH);
      expect(ultimates.length).toBe(1);
      expect(ultimates[0]!.requiresLevel).toBe(ULTIMATE_LEVEL);
      expect(abilitiesOf(ultimates[0]!)).toEqual([kit.ultimate]);

      // The whole tree can be completed before the cap, but not early.
      const cost = cls.skillTree.reduce((sum, n) => sum + n.maxRank, 0);
      expect(cost).toBeLessThanOrEqual(totalSkillPointsAt(LEVEL_CAP));
      expect(cost).toBeGreaterThan(totalSkillPointsAt(40));
    }
  });

  it('teaches every ability of the class kits through exactly one node, or as the starter', () => {
    for (const cls of CLASSES) {
      const kit = KITS[cls.key]!;
      const taught = cls.skillTree.flatMap(abilitiesOf);
      for (const ability of [...kit.actives, kit.ultimate]) {
        expect(taught.filter((a) => a === ability).length, ability).toBe(1);
      }
      expect(taught.includes(kit.starter)).toBe(false);
      expect(taught.length).toBe(kit.actives.length + 1);
      expect(taught.every((a) => a.startsWith(`${cls.key}_`))).toBe(true);
    }
  });

  it('has only valid effects', () => {
    const perks = new Set<string>(Object.values(PERKS));
    for (const cls of CLASSES) {
      for (const node of cls.skillTree) {
        for (const effect of effectsOf(node)) {
          if (effect.type === 'stat') expectValidMods(effect.mods, cls, node.key);
          else if (effect.type === 'perk') {
            expect(perks.has(effect.perk), `${node.key}: perk ${effect.perk}`).toBe(true);
            expect(effect.value ?? 1).toBeGreaterThan(0);
          } else if (effect.type === 'unlock') expect(effect.tier).toBeGreaterThan(0);
          else expect(effect.ability.length).toBeGreaterThan(0);
        }
        if (node.effect.type === 'stat') expect(node.description).toContain(describeMods(node.effect.mods));
      }
    }
  });
});

describe('boons', () => {
  it('defines at least 16 valid, original ember and beacon boons', () => {
    expect(BOONS.length).toBeGreaterThanOrEqual(16);
    expect(new Set(BOONS.map((b) => b.key)).size).toBe(BOONS.length);
    expect(new Set(BOONS.map((b) => b.name)).size).toBe(BOONS.length);
    for (const b of BOONS) {
      expect(b.key).toMatch(/^(ember|beacon)_[a-z_]+$/);
      expect(b.name).toMatch(/Ember|Beacon/);
      expect(ICONS.has(b.icon), `${b.key}: icon ${b.icon}`).toBe(true);
      expect(b.maxStacks ?? 1).toBeGreaterThanOrEqual(1);
      expect(b.description).toContain(describeMods(b.mods));
      expectValidMods(b.mods, null, b.key);
      // Boons apply to every class, so a percentage must target a stat everyone has.
      for (const m of b.mods) if (m.pct) for (const cls of CLASSES) expect(classStatsAt(cls, 1)[m.stat] ?? 0).toBeGreaterThan(0);
    }
  });

  it('covers every kind of bonus that matters everywhere', () => {
    const touched = new Set(BOONS.flatMap((b) => b.mods.map((m) => m.stat)));
    for (const stat of ['maxHp', 'power', 'maxStamina', 'climbSpeed', 'glideSpeed', 'swimSpeed', 'jumpPower', 'luck', 'xpGain', 'gatherSpeed', 'moveSpeed']) {
      expect(touched.has(stat), stat).toBe(true);
    }
  });
});

describe('describeMods', () => {
  it('formats points and fractions', () => {
    expect(describeMods([{ stat: 'armor', pct: 0.04 }, { stat: 'hpRegen', add: 0.5 }])).toBe('+4% Armour, +0.5 Health Regen');
    expect(describeMods([{ stat: 'critChance', add: 0.02 }], 5)).toBe('+10% Critical Chance');
    expect(describeMods([{ stat: 'maxHp', add: 25 }], 2)).toBe('+50 Max Health');
    expect(describeMods([{ stat: 'moveSpeed', pct: -0.3 }])).toBe('-30% Move Speed');
  });
});
