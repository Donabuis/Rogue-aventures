import type { ItemDef } from '../types';
import { CONSUMABLE_ITEMS } from './consumables';
import { GEAR_ITEMS } from './gear';
import { MATERIAL_ITEMS } from './materials';
import { RECIPES } from './recipes';
import { UNIQUE_ITEMS } from './uniques';

/** Key of the scroll that teaches a locked recipe. */
export const recipeScrollKey = (recipeKey: string): string => `recipe_${recipeKey}`;

const baseItems: ItemDef[] = [...GEAR_ITEMS, ...UNIQUE_ITEMS, ...MATERIAL_ITEMS, ...CONSUMABLE_ITEMS];
const nameOf = new Map(baseItems.map((d) => [d.key, d.name]));

/** One scroll per locked recipe. Reading it teaches the recipe for good. */
const RECIPE_SCROLLS: ItemDef[] = RECIPES.filter((r) => r.locked).map((r) => {
  const made = nameOf.get(r.output.item) ?? r.output.item;
  return {
    key: recipeScrollKey(r.key), name: `Recipe: ${made}`, description: `Read to learn how to make ${made}.`, kind: 'consumable', icon: 'scroll',
    color: 0xe8d8a0, model: 'item:scroll', stack: 10, value: 40 + 30 * r.tier, rarity: 'uncommon', use: { type: 'learnRecipe', recipe: r.key },
    tags: ['recipe'],
  };
});

/**
 * Every item in the game. Split by theme: gear.ts (tiered weapons, armour, accessories and tools),
 * uniques.ts (named legendaries), materials.ts (materials and block items), consumables.ts
 * (potions, scrolls, food), plus the recipe scrolls generated above.
 */
export const ITEMS: ItemDef[] = [...baseItems, ...RECIPE_SCROLLS];
