/** Crafting list logic without DOM: which recipes are shown, how many times each can be made, grouping and filtering. */
import type { RecipeDef } from '../../../sim/items/types';
import { titleCase } from '../format';

export const STATION_NAMES: Record<string, string> = {
  hand: 'Handcrafting', workbench: 'Workbench', forge: 'Forge', anvil: 'Anvil', alchemy: 'Alchemy Table', cooking: 'Cooking Pot', loom: 'Loom',
};

/** Block interaction kinds that open the crafting window. */
export const CRAFTING_STATIONS: readonly string[] = ['workbench', 'forge', 'anvil', 'alchemy', 'cooking', 'loom'];
/** Stations where gear can be upgraded. */
export const UPGRADE_STATIONS: readonly string[] = ['forge', 'anvil'];

export const stationName = (station: string): string => STATION_NAMES[station] ?? titleCase(station);

/** Locked recipes stay hidden until the character has learned them. */
export function knownRecipes(list: readonly RecipeDef[], learned: Readonly<Record<string, 1>>): RecipeDef[] {
  return list.filter((r) => !r.locked || learned[r.key] === 1);
}

/** How many times a recipe can be made from what is owned. `countOf` returns the amount of an item in the pack. */
export function maxCrafts(recipe: RecipeDef, countOf: (item: string) => number): number {
  let times = Infinity;
  for (const input of recipe.inputs) {
    if (input.count <= 0) continue;
    times = Math.min(times, Math.floor(countOf(input.item) / input.count));
    if (times <= 0) return 0;
  }
  return Number.isFinite(times) ? times : 0;
}

export interface RecipeFilter {
  /** Case-insensitive text matched against the output name, the category and the input names. */
  text: string;
  craftableOnly: boolean;
}

export function filterRecipes(
  list: readonly RecipeDef[], filter: RecipeFilter, nameOf: (item: string) => string, countOf: (item: string) => number,
): RecipeDef[] {
  const words = filter.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((r) => {
    if (filter.craftableOnly && maxCrafts(r, countOf) < 1) return false;
    if (!words.length) return true;
    const haystack = `${nameOf(r.output.item)} ${r.category} ${r.inputs.map((i) => nameOf(i.item)).join(' ')}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

export interface RecipeGroup {
  category: string;
  tier: number;
  recipes: RecipeDef[];
}

/** Group by category, then by tier, keeping the catalogue order inside a group. Categories keep their first-seen order. */
export function groupRecipes(list: readonly RecipeDef[]): RecipeGroup[] {
  const order: string[] = [];
  const groups = new Map<string, RecipeGroup>();
  for (const r of list) {
    if (!order.includes(r.category)) order.push(r.category);
    const id = `${r.category}:${r.tier}`;
    const group = groups.get(id);
    if (group) group.recipes.push(r);
    else groups.set(id, { category: r.category, tier: r.tier, recipes: [r] });
  }
  return [...groups.values()].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category) || a.tier - b.tier);
}

/** Heading of a group: "Weapons · Iron", or just the category for tier 0. */
export function groupTitle(group: RecipeGroup, tierNames: readonly string[]): string {
  const tier = group.tier > 0 ? tierNames[group.tier] : undefined;
  return tier ? `${titleCase(group.category)} · ${tier}` : titleCase(group.category);
}
