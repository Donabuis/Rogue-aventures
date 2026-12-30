import { abilities, biomes, boons, classes, creatures, items, lootTables, recipes, statuses } from './index';
import { BIOMES } from '../sim/world/biomes';
import { CLASSES } from '../sim/progression/content/classes';
import { BOONS } from '../sim/progression/content/boons';
import { ABILITIES } from '../sim/combat/content/abilities';
import { STATUSES } from '../sim/combat/content/statuses';
import { ITEMS } from '../sim/items/content/items';
import { LOOT_TABLES } from '../sim/items/content/loot';
import { RECIPES } from '../sim/items/content/recipes';
import { CREATURES } from '../sim/creatures/content/creatures';
import { CREATURE_ABILITIES } from '../sim/creatures/content/abilities';
import { WARDEN_ABILITIES, WARDEN_CREATURES } from '../sim/wardens/content';

let loaded = false;

/**
 * Register all built-in content. Idempotent; called by the Game constructor, by workers and by the
 * title screen. Each module keeps its data in its own files and this function wires it into the
 * registries, so adding content never means editing another module.
 */
export function loadContent(): void {
  if (loaded) return;
  loaded = true;
  biomes.registerAll(BIOMES);
  classes.registerAll(CLASSES);
  boons.registerAll(BOONS);
  abilities.registerAll(ABILITIES);
  abilities.registerAll(CREATURE_ABILITIES);
  abilities.registerAll(WARDEN_ABILITIES);
  statuses.registerAll(STATUSES);
  items.registerAll(ITEMS);
  lootTables.registerAll(LOOT_TABLES);
  recipes.registerAll(RECIPES);
  creatures.registerAll(CREATURES);
  creatures.registerAll(WARDEN_CREATURES);
}
