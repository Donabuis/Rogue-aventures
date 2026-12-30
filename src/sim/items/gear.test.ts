import { describe, expect, it } from 'vitest';
import { items, lootTables } from '../../content';
import { loadContent } from '../../content/load';
import { Rng } from '../../core/rng';
import { AFFIX_COUNT, ARMOR_SLOT_WEIGHT, LEVEL_CAP, armorSetArmor, armorSetHp, tierForLevel, weaponPower } from '../balance';
import { AFFIXES, AFFIX_ROLL, UPGRADE_LEVELS, affixPool, buyValue, displayName, gearMods, rarityOf, rollGear, rollRarity, sellValue, upgradeCost, upgradeGear } from './gear';
import { rollLoot } from './loot';
import { ARMOR_CLASS_FACTOR, TIER_INGOT, TIER_KEYS, TWO_HANDED_POWER } from './tiers';
import { GOLD_KEY, type ItemStack, MAX_UPGRADE, RARITIES, type Rarity } from './types';

loadContent();

const LEVELS = [1, 10, 30, 60];
const SLOTS = ['head', 'chest', 'legs', 'feet'] as const;

const make = (key: string, level: number, rarity?: Rarity, seed = 1234): ItemStack => ({ key, count: 1, gear: rollGear(items.get(key), level, rarity, seed) });
const stat = (stack: ItemStack, key: string): number => gearMods(stack).find((m) => m.stat === key)?.add ?? 0;
const tierKey = (level: number): string => TIER_KEYS[tierForLevel(level)] as string;
const within = (actual: number, expected: number, tolerance = 0.15): boolean => Math.abs(actual - expected) <= expected * tolerance;

describe('gear generation', () => {
  it('is deterministic for a seed and differs between seeds', () => {
    const a = rollGear(items.get('iron_sword'), 14, undefined, 99);
    const b = rollGear(items.get('iron_sword'), 14, undefined, 99);
    expect(a).toEqual(b);
    const epicA = rollGear(items.get('iron_sword'), 14, 'epic', 5);
    expect(epicA).toEqual(rollGear(items.get('iron_sword'), 14, 'epic', 5));
    const others = [6, 7, 8, 9].map((seed) => JSON.stringify(rollGear(items.get('iron_sword'), 14, 'epic', seed).affixes));
    expect(others.some((o) => o !== JSON.stringify(epicA.affixes))).toBe(true);
  });

  it('keeps common weapons within 15% of the weapon power curve', () => {
    for (const level of LEVELS) {
      const t = tierKey(level);
      const target = weaponPower(level, 'common');
      expect(within(stat(make(`${t}_sword`, level, 'common'), 'power'), target), `sword ${level}`).toBe(true);
      for (const type of ['axe', 'mace', 'dagger', 'wand']) expect(within(stat(make(`${t}_${type}`, level, 'common'), 'power'), target), `${type} ${level}`).toBe(true);
      for (const type of ['greatsword', 'bow', 'staff', 'crossbow', 'spear']) {
        expect(within(stat(make(`${t}_${type}`, level, 'common'), 'power'), target * TWO_HANDED_POWER), `${type} ${level}`).toBe(true);
      }
    }
  });

  it('keeps common armour sets within 15% of the armour and health curves', () => {
    for (const level of LEVELS) {
      const t = tierKey(level);
      for (const line of ['plate', 'leather', 'cloth'] as const) {
        let armor = 0;
        let hp = 0;
        for (const slot of SLOTS) {
          const piece = make(`${t}_${line}_${slot}`, level, 'common');
          armor += stat(piece, 'armor');
          hp += stat(piece, 'maxHp');
          expect(within(stat(piece, 'armor'), armorSetArmor(level, 'common') * ARMOR_CLASS_FACTOR[line] * ARMOR_SLOT_WEIGHT[slot]), `${line} ${slot} ${level}`).toBe(true);
        }
        expect(within(armor, armorSetArmor(level, 'common') * ARMOR_CLASS_FACTOR[line]), `${line} armour ${level}`).toBe(true);
        expect(within(hp, armorSetHp(level, 'common')), `${line} health ${level}`).toBe(true);
      }
    }
  });

  it('scales base stats with rarity and gives common gear no affixes', () => {
    const common = make('silver_sword', 25, 'common');
    const legendary = make('silver_sword', 25, 'legendary');
    expect(common.gear!.affixes).toHaveLength(0);
    expect(common.gear!.name).toBeUndefined();
    expect(within(stat(make('silver_axe', 25, 'epic'), 'power'), weaponPower(25, 'epic') * 1.05, 0.2)).toBe(true);
    expect(stat(legendary, 'power')).toBeGreaterThan(stat(common, 'power') * 1.4);
  });

  it('rolls the right number of distinct affixes from the pool of the item', () => {
    const keys = ['iron_sword', 'iron_bow', 'iron_staff', 'iron_shield', 'iron_tome', 'iron_plate_chest', 'iron_leather_feet', 'iron_cloth_head', 'iron_ring', 'iron_amulet'];
    for (const key of keys) {
      const def = items.get(key);
      const pool = new Set(affixPool(def).map((a) => a.stat));
      expect(pool.size, key).toBeGreaterThanOrEqual(AFFIX_COUNT.mythic);
      for (const rarity of RARITIES) {
        for (let seed = 1; seed <= 40; seed++) {
          const gear = rollGear(def, 15, rarity, seed);
          const stats = gear.affixes.map((a) => a.stat);
          expect(stats, `${key} ${rarity}`).toHaveLength(AFFIX_COUNT[rarity]);
          expect(new Set(stats).size, `${key} ${rarity} repeats an affix`).toBe(stats.length);
          for (const s of stats) expect(pool.has(s), `${key} rolled ${s}`).toBe(true);
        }
      }
    }
  });

  it('scales affix values with level inside the roll range', () => {
    const power = AFFIXES.find((a) => a.stat === 'power')!;
    for (const level of [5, 40]) {
      const nominal = power.base + power.perLevel * level;
      for (let seed = 1; seed <= 200; seed++) {
        const rolled = rollGear(items.get(`${tierKey(level)}_sword`), level, 'mythic', seed).affixes.find((a) => a.stat === 'power');
        if (!rolled) continue;
        expect(rolled.value).toBeGreaterThanOrEqual(nominal * AFFIX_ROLL[0] - 0.06);
        expect(rolled.value).toBeLessThanOrEqual(nominal * AFFIX_ROLL[1] + 0.06);
        expect(rolled.pct).toBeUndefined();
      }
    }
    const crit = rollGear(items.get('iron_ring'), 15, 'mythic', 3).affixes.find((a) => a.pct);
    expect(crit).toBeDefined();
  });

  it('covers the affix stats the design calls for', () => {
    const stats = new Set(AFFIXES.map((a) => a.stat));
    for (const s of [
      'power', 'maxHp', 'armor', 'resist', 'critChance', 'critDamage', 'haste', 'moveSpeed', 'maxMp', 'mpRegen', 'maxStamina', 'staminaRegen', 'lifesteal',
      'luck', 'physicalPower', 'firePower', 'frostPower', 'shockPower', 'naturePower', 'shadowPower', 'radiantPower', 'backstab', 'blockPower',
    ]) expect(stats.has(s), s).toBe(true);
    expect(stats.size).toBe(AFFIXES.length);
  });

  it('names gear by rarity and upgrade', () => {
    const def = items.get('iron_sword');
    expect(displayName(make('iron_sword', 15, 'common'))).toBe(def.name);
    const uncommon = make('iron_sword', 15, 'uncommon');
    expect(displayName(uncommon)).toMatch(new RegExp(`^\\w+ ${def.name}$`));
    const rare = make('iron_sword', 15, 'rare');
    expect(displayName(rare)).toContain(def.name);
    expect(displayName(rare)).toContain(' of ');
    const epic = make('iron_sword', 15, 'epic');
    expect(displayName(epic)).toMatch(new RegExp(`^\\w+, ${def.name}$`));
    expect(rarityOf(epic)).toBe('epic');
    upgradeGear(epic);
    expect(displayName(epic).endsWith(' +1')).toBe(true);
    expect(displayName({ key: 'sunleaf', count: 3 })).toBe('Sunleaf');
    expect(rarityOf({ key: 'polished_gem', count: 1 })).toBe('rare');
    expect(rarityOf({ key: 'stick', count: 1 })).toBe('common');
  });

  it('rolls unique items as legendaries with their fixed affixes at any level', () => {
    const uniques = items.all().filter((d) => d.uniqueAffixes);
    for (const def of uniques) {
      for (const level of [8, 45]) {
        const a = rollGear(def, level, 'common', 1);
        const b = rollGear(def, level, undefined, 777);
        expect(a.rarity).toBe('legendary');
        expect(a.affixes.map((x) => x.stat)).toEqual(def.uniqueAffixes);
        expect(a.affixes).toEqual(b.affixes);
        expect(displayName({ key: def.key, count: 1, gear: a })).toBe(def.name);
      }
    }
  });

  it('prices gear by level, rarity and upgrades, and vendors pay less than they charge', () => {
    const low = make('iron_sword', 12, 'common');
    const high = make('iron_sword', 19, 'common');
    const epic = make('iron_sword', 19, 'epic');
    expect(buyValue(high)).toBeGreaterThan(buyValue(low));
    expect(buyValue(epic)).toBeGreaterThan(buyValue(high) * 2);
    expect(sellValue(epic)).toBeLessThan(buyValue(epic));
    expect(sellValue(low)).toBeGreaterThanOrEqual(1);
    expect(buyValue({ key: 'iron_ingot', count: 5 })).toBe(items.get('iron_ingot').value * 5);
  });
});

describe('rarity rolls', () => {
  const histogram = (luck: number, floor?: Rarity): Record<string, number> => {
    const rng = new Rng(42);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 20000; i++) {
      const r = rollRarity(rng, luck, floor);
      counts[r] = (counts[r] ?? 0) + 1;
    }
    return counts;
  };

  it('is weighted towards common and improved by luck', () => {
    const plain = histogram(0);
    const lucky = histogram(1);
    expect(plain.common).toBeGreaterThan(plain.uncommon!);
    expect(plain.uncommon).toBeGreaterThan(plain.rare!);
    expect(plain.rare).toBeGreaterThan(plain.epic!);
    expect(lucky.common).toBeLessThan(plain.common!);
    expect((lucky.epic ?? 0) + (lucky.legendary ?? 0)).toBeGreaterThan((plain.epic ?? 0) + (plain.legendary ?? 0));
  });

  it('never rolls below the floor', () => {
    const floored = histogram(0, 'rare');
    expect(floored.common).toBeUndefined();
    expect(floored.uncommon).toBeUndefined();
    expect(floored.rare).toBeGreaterThan(0);
  });
});

describe('forge upgrades', () => {
  it('adds about two item levels of stats per step and stops at the cap', () => {
    const sword = make('iron_sword', 15, 'common');
    const base = stat(sword, 'power');
    expect(upgradeGear(sword)).toBe(true);
    expect(sword.gear!.upgrade).toBe(1);
    expect(stat(sword, 'power')).toBeCloseTo(stat(make('iron_sword', 15 + UPGRADE_LEVELS, 'common'), 'power'), 5);
    expect(stat(sword, 'power')).toBeGreaterThan(base);
    while (upgradeGear(sword)) { /* to the cap */ }
    expect(sword.gear!.upgrade).toBe(MAX_UPGRADE);
    expect(upgradeCost(sword)).toBeNull();
    expect(stat(sword, 'power')).toBeCloseTo(weaponPower(15 + UPGRADE_LEVELS * MAX_UPGRADE, 'common'), 0);
  });

  it('costs more gold and ingots of the item tier with every step', () => {
    const chest = make('silver_plate_chest', 22, 'rare');
    let lastGold = 0;
    let lastIngots = 0;
    for (let step = 1; step <= MAX_UPGRADE; step++) {
      const cost = upgradeCost(chest)!;
      const ingots = cost.items.find((i) => i.item === TIER_INGOT[3])!;
      expect(cost.gold).toBeGreaterThan(lastGold);
      expect(ingots.count).toBeGreaterThanOrEqual(lastIngots);
      for (const need of cost.items) expect(items.has(need.item), need.item).toBe(true);
      lastGold = cost.gold;
      lastIngots = ingots.count;
      upgradeGear(chest);
    }
    expect(lastIngots).toBeGreaterThan(1);
    expect(upgradeCost({ key: 'stick', count: 1 })).toBeNull();
  });
});

describe('loot rolls', () => {
  it('never throw and only yield real items for every table at levels 1 to 60', () => {
    const rng = new Rng(2024);
    for (const table of lootTables.all()) {
      for (let level = 1; level <= LEVEL_CAP; level++) {
        for (let i = 0; i < 6; i++) {
          for (const stack of rollLoot(table.key, { level, luck: i * 0.2, rng })) {
            expect(stack.count, `${table.key} ${stack.key}`).toBeGreaterThan(0);
            if (stack.key === GOLD_KEY) continue;
            const def = items.find(stack.key);
            expect(def, `${table.key} dropped ${stack.key}`).toBeDefined();
            expect(!!stack.gear, `${table.key} ${stack.key}`).toBe(!!def?.slot);
          }
        }
      }
    }
  });

  it('drops gear of the tier and level of the roll', () => {
    const rng = new Rng(7);
    let seen = 0;
    for (let level = 1; level <= LEVEL_CAP; level++) {
      for (let i = 0; i < 30; i++) {
        for (const stack of rollLoot('creature:boss', { level, luck: 0, rng })) {
          if (!stack.gear) continue;
          seen++;
          expect(Math.abs(stack.gear.level - level), `${stack.key} at ${level}`).toBeLessThanOrEqual(1);
          const def = items.get(stack.key);
          if (def.uniqueAffixes) expect(stack.gear.rarity).toBe('legendary');
          else {
            expect(def.tier, `${stack.key} at ${level}`).toBe(tierForLevel(level));
            expect(stack.gear.affixes).toHaveLength(AFFIX_COUNT[stack.gear.rarity]);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(LEVEL_CAP * 30 * 3);
  });

  it('honours rarity floors, and luck improves what drops', () => {
    const rarityIndex = (level: number, luck: number): number => {
      const rng = new Rng(11);
      let total = 0;
      let n = 0;
      for (let i = 0; i < 600; i++) {
        for (const stack of rollLoot('chest:rare', { level, luck, rng })) {
          if (!stack.gear) continue;
          expect(RARITIES.indexOf(stack.gear.rarity)).toBeGreaterThanOrEqual(1);
          total += RARITIES.indexOf(stack.gear.rarity);
          n++;
        }
      }
      return total / n;
    };
    expect(rarityIndex(20, 1.5)).toBeGreaterThan(rarityIndex(20, 0) + 0.2);
  });

  it('rolls level-appropriate gold, potions and ingots, and stays level-capped above 60', () => {
    const rng = new Rng(5);
    const gold = (level: number): number => {
      let sum = 0;
      for (let i = 0; i < 300; i++) for (const s of rollLoot('chest:common', { level, luck: 0, rng })) if (s.key === GOLD_KEY) sum += s.count;
      return sum;
    };
    expect(gold(40)).toBeGreaterThan(gold(5) * 3);
    const keysAt = (level: number): Set<string> => {
      const keys = new Set<string>();
      for (let i = 0; i < 300; i++) for (const s of rollLoot('creature:boss', { level, luck: 0, rng })) keys.add(s.key);
      return keys;
    };
    expect(keysAt(2).has('minor_health_potion')).toBe(true);
    expect(keysAt(2).has('copper_ingot')).toBe(true);
    expect(keysAt(45).has('greater_health_potion')).toBe(true);
    expect(keysAt(45).has('sunstone_ingot')).toBe(true);
    for (const stack of rollLoot('creature:boss', { level: 105, luck: 0, rng })) if (stack.gear) expect(stack.gear.level).toBeLessThanOrEqual(LEVEL_CAP);
    expect(rollLoot('no_such_table', { level: 5, luck: 0, rng })).toEqual([]);
  });

  it('is deterministic for a given rng state', () => {
    const roll = (): ItemStack[] => rollLoot('chest:epic', { level: 33, luck: 0.4, rng: new Rng(123) });
    expect(roll()).toEqual(roll());
  });
});
