import { biomes, classes } from './index';
import { BIOMES } from '../sim/world/biomes';
import { CLASSES } from '../sim/progression/content/classes';

let loaded = false;

/**
 * Register all built-in content. Idempotent; called by the Game constructor and by workers.
 * Each module keeps its data in its own file and this function wires it into the registries.
 */
export function loadContent(): void {
  if (loaded) return;
  loaded = true;
  biomes.registerAll(BIOMES);
  classes.registerAll(CLASSES);
}
