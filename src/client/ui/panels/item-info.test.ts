import { beforeAll, describe, expect, it } from 'vitest';
import { loadContent } from '../../../content/load';
import { displayName, gearMods, rarityOf, rollGear, sellValue } from '../../../sim/items/gear';
import type { ItemStack } from '../../../sim/items/types';
import { items } from '../../../content';
import { abilityCostLine } from './ability-info';
import { type ItemSource, buildItemInfo, compareMods, comparisonScore, describeUse, formatStatAmount, formatStatTotal } from './item-info';
import { buildStatSheet } from './stat-sheet';

const api: ItemSource = { gearMods, displayName, rarityOf, sellValue };
const gear = (key: string, level: number, rarity: 'common' | 'rare' | 'epic', seed: number): ItemStack =>
  ({ key, count: 1, gear: rollGear(items.get(key), level, rarity, seed) });

beforeAll(() => loadContent());

describe('stat formatting', () => {
  it('shows points as numbers and fractions as percentages', () => {
    expect(formatStatAmount('power', 12.94)).toBe('+12.9');
    expect(formatStatAmount('maxHp', -40)).toBe('-40');
    expect(formatStatAmount('critChance', 0.035)).toBe('+3.5%');
    expect(formatStatAmount('haste', -0.1)).toBe('-10%');
    expect(formatStatTotal('critDamage', 1.5)).toBe('150%');
    expect(formatStatTotal('maxHp', 1234)).toBe('1,234');
    expect(formatStatTotal('hpRegen', 1.25)).toBe('1.3');
  });
});

describe('compareMods', () => {
  it('lists stats without deltas when nothing is compared', () => {
    const lines = compareMods([{ stat: 'power', add: 10 }, { stat: 'critChance', add: 0.03 }], null);
    expect(lines.map((l) => l.text)).toEqual(['+10 Power', '+3% Critical Chance']);
    expect(lines.every((l) => l.delta === null && l.deltaText === '' && l.tone === 'same')).toBe(true);
  });

  it('reports gains, losses, equal stats and stats only the worn item has', () => {
    const lines = compareMods(
      [{ stat: 'power', add: 12 }, { stat: 'armor', add: 4 }, { stat: 'haste', add: 0.05 }],
      [{ stat: 'power', add: 9 }, { stat: 'armor', add: 6 }, { stat: 'haste', add: 0.05 }, { stat: 'maxHp', add: 30 }],
    );
    const by = Object.fromEntries(lines.map((l) => [l.stat, l]));
    expect(by.power).toMatchObject({ deltaText: '+3', tone: 'good' });
    expect(by.armor).toMatchObject({ deltaText: '-2', tone: 'bad' });
    expect(by.haste).toMatchObject({ deltaText: '', tone: 'same', delta: 0 });
    expect(by.maxHp).toMatchObject({ value: 0, text: '+0 Max Health', deltaText: '-30', tone: 'bad' });
    expect(lines[lines.length - 1]?.stat).toBe('maxHp');
    expect(comparisonScore(lines)).toEqual({ better: 1, worse: 2 });
  });

  it('adds up several modifiers to the same stat on the worn item', () => {
    const [line] = compareMods([{ stat: 'power', add: 10 }], [{ stat: 'power', add: 4 }, { stat: 'power', add: 3 }]);
    expect(line?.delta).toBeCloseTo(3);
  });
});

describe('buildItemInfo', () => {
  it('describes gear: level, tier, slot, stats, affixes, upgrade and value', () => {
    const sword = gear('copper_sword', 4, 'rare', 7);
    const info = buildItemInfo(sword, api);
    expect(info.name).toBe(displayName(sword));
    expect(info.rarity).toBe('rare');
    expect(info.meta[0]).toBe('Rare · Item level 4 · Copper tier');
    expect(info.meta[1]).toBe('Main Hand · Sword');
    expect(info.stats.length).toBe(gearMods(sword).length);
    expect(info.stats.some((s) => s.stat === 'power')).toBe(true);
    expect(info.affixes.length).toBe(sword.gear?.affixes.length);
    expect(info.upgrade).toBe('Upgrade 0 / 10');
    expect(info.sell).toBe(`Sells for ${sellValue(sword)} gold`);
    expect(info.comparedWith).toBeNull();
    expect(info.blocker).toBeNull();
  });

  it('compares with the equipped piece and carries the reason it cannot be worn', () => {
    const worn = gear('worn_sword', 1, 'common', 3);
    const better = gear('copper_greatsword', 5, 'epic', 9);
    const info = buildItemInfo(better, api, { equipped: worn, blocker: 'Requires level 9.' });
    expect(info.comparedWith).toBe(displayName(worn));
    expect(info.meta[1]).toBe('Main Hand · Greatsword · Two-handed');
    expect(info.stats.find((s) => s.stat === 'power')).toMatchObject({ tone: 'good' });
    expect(info.blocker).toBe('Requires level 9.');
    // An item is never compared with itself.
    expect(buildItemInfo(worn, api, { equipped: worn }).comparedWith).toBeNull();
  });

  it('describes consumables and materials without gear lines', () => {
    const potion = buildItemInfo({ key: 'minor_health_potion', count: 3 }, api, { blocker: 'ignored' });
    expect(potion.name).toBe('Minor Health Potion x3');
    expect(potion.use).toBe('Restores 30% of your health.');
    expect(potion.stats).toEqual([]);
    expect(potion.upgrade).toBeNull();
    expect(potion.blocker).toBeNull();
    expect(buildItemInfo({ key: 'oak_log', count: 1 }, api).use).toBeNull();
  });
});

describe('describeUse', () => {
  it('covers every effect type', () => {
    expect(describeUse({ type: 'heal', hp: 40, mp: 20 })).toBe('Restores 40 health and 20 mana.');
    expect(describeUse({ type: 'heal', hp: 0.5, pct: true, over: 8 })).toBe('Restores 50% of your health over 8s.');
    expect(describeUse({ type: 'food', hp: 0.4, duration: 600, mods: [{ stat: 'power', pct: 0.05 }] })).toBe('Restores 40% of your health over 10s. Well fed for 10m: +5% Power.');
    expect(describeUse({ type: 'recall' })).toMatch(/return/);
    expect(describeUse({ type: 'tame', power: 1 })).toMatch(/creature/);
    expect(describeUse({ type: 'unlock', key: 'doubleJump', tier: 2 })).toBe('Grants Double Jump (tier 2), for good.');
    expect(describeUse({ type: 'learnRecipe', recipe: 'brazier' })).toMatch(/^Teaches the recipe for /);
  });
});

describe('stat sheet and ability costs', () => {
  it('lists the standing stats with help text and adds specialities only when present', () => {
    const plain = buildStatSheet({ maxHp: 200, power: 20, critChance: 0.08, moveSpeed: 1 });
    expect(plain.map((g) => g.title)).toEqual(['Vitals', 'Offence', 'Defence', 'Travel and fortune']);
    const rows = plain.flatMap((g) => g.rows);
    expect(rows.find((r) => r.stat === 'critChance')).toMatchObject({ label: 'Critical Chance', value: '8%' });
    expect(rows.every((r) => r.help.length > 10)).toBe(true);
    const fiery = buildStatSheet({ firePower: 0.12 });
    expect(fiery[fiery.length - 1]).toMatchObject({ title: 'Specialities', rows: [{ stat: 'firePower', value: '12%' }] });
  });

  it('summarises cooldown and costs', () => {
    expect(abilityCostLine({ cooldown: 8, staminaCost: 20 })).toBe('Cooldown 8s · 20 stamina');
    expect(abilityCostLine({ cooldown: 0 })).toBe('No cooldown');
    expect(abilityCostLine({ cooldown: 12.5, mpCost: 30, charge: { time: 1.5, minMul: 1, maxMul: 2 } })).toBe('Cooldown 12.5s · 30 mana · hold to charge up to 1.5s');
  });
});
