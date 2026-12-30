import { describe, expect, it } from 'vitest';
import type { RecipeDef } from '../../../sim/items/types';
import { filterRecipes, groupRecipes, groupTitle, knownRecipes, maxCrafts, stationName } from './recipes';

const recipe = (key: string, category: string, tier: number, inputs: Array<[string, number]>, extra: Partial<RecipeDef> = {}): RecipeDef => ({
  key, station: 'workbench', category, tier, output: { item: key, count: 1 }, inputs: inputs.map(([item, count]) => ({ item, count })), ...extra,
});

const LIST = [
  recipe('planks', 'materials', 0, [['log', 1]]),
  recipe('torch', 'lighting', 0, [['stick', 1], ['coal', 1]]),
  recipe('iron_sword', 'weapons', 2, [['iron_ingot', 3], ['stick', 1]]),
  recipe('copper_sword', 'weapons', 1, [['copper_ingot', 3], ['stick', 1]]),
  recipe('brazier', 'lighting', 2, [['iron_ingot', 2], ['coal', 2]], { locked: true }),
  recipe('copper_axe', 'weapons', 1, [['copper_ingot', 2], ['stick', 2]]),
];
const pack: Record<string, number> = { log: 7, stick: 5, coal: 1, copper_ingot: 6 };
const countOf = (item: string): number => pack[item] ?? 0;
const nameOf = (item: string): string => item.replace(/_/g, ' ');

describe('recipes', () => {
  it('hides locked recipes until they are learned', () => {
    expect(knownRecipes(LIST, {}).map((r) => r.key)).not.toContain('brazier');
    expect(knownRecipes(LIST, { brazier: 1 }).map((r) => r.key)).toContain('brazier');
  });

  it('counts how many times a recipe can be made', () => {
    expect(maxCrafts(LIST[0]!, countOf)).toBe(7);
    expect(maxCrafts(LIST[1]!, countOf)).toBe(1);
    expect(maxCrafts(LIST[2]!, countOf)).toBe(0);
    expect(maxCrafts(LIST[3]!, countOf)).toBe(2);
    expect(maxCrafts(LIST[5]!, countOf)).toBe(2);
    expect(maxCrafts(recipe('free', 'materials', 0, []), countOf)).toBe(0);
  });

  it('filters by text over output, category and inputs, and by what can be made now', () => {
    const keys = (text: string, craftableOnly = false): string[] => filterRecipes(LIST, { text, craftableOnly }, nameOf, countOf).map((r) => r.key);
    expect(keys('')).toHaveLength(LIST.length);
    expect(keys('SWORD')).toEqual(['iron_sword', 'copper_sword']);
    expect(keys('copper ingot')).toEqual(['copper_sword', 'copper_axe']);
    expect(keys('weapons iron')).toEqual(['iron_sword']);
    expect(keys('', true)).toEqual(['planks', 'torch', 'copper_sword', 'copper_axe']);
    expect(keys('axe', true)).toEqual(['copper_axe']);
    expect(keys('nothing-like-this')).toEqual([]);
  });

  it('groups by category in first-seen order, then by tier', () => {
    const groups = groupRecipes(LIST);
    expect(groups.map((g) => `${g.category}:${g.tier}`)).toEqual(['materials:0', 'lighting:0', 'lighting:2', 'weapons:1', 'weapons:2']);
    expect(groups[3]!.recipes.map((r) => r.key)).toEqual(['copper_sword', 'copper_axe']);
    const tiers = ['Worn', 'Copper', 'Iron'];
    expect(groupTitle(groups[0]!, tiers)).toBe('Materials');
    expect(groupTitle(groups[4]!, tiers)).toBe('Weapons · Iron');
  });

  it('names stations', () => {
    expect(stationName('hand')).toBe('Handcrafting');
    expect(stationName('alchemy')).toBe('Alchemy Table');
    expect(stationName('kiln')).toBe('Kiln');
  });
});
