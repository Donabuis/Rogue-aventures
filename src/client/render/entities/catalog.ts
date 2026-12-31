/**
 * The model catalogue: every model the renderer can draw, keyed by string. Pure data with no
 * three.js dependency, so content authors and tests can import it freely.
 *
 * Key conventions
 *   <creature>            creature models, e.g. 'hound' (the prefixed form 'creature:hound' also resolves)
 *   humanoid              the character rig; 'humanoid:<outfit>' picks an outfit (class key or NPC role)
 *   item:<name>           held weapons, tools and item drops, e.g. 'item:sword' (tiered gear is built on demand as
 *                         'item:<type>/<look>', see forgedItemModel in models-items.ts)
 *   proj:<name>           projectiles: 'proj:arrow', 'proj:bolt', 'proj:fire', 'proj:frost', ...
 *   attach:<name>         back attachments, e.g. 'attach:glider'
 */
import { CREATURE_BUILDERS } from './models-creatures';
import { HUMANOID_SLOTS, humanoidModel } from './models-humanoid';
import { ITEM_BUILDERS, MISC_BUILDERS, PROJECTILE_BUILDERS } from './models-items';
import type { Archetype, ModelDef, ModelSize } from './voxel';

export type ModelGroup = 'creature' | 'humanoid' | 'item' | 'projectile' | 'misc';

export interface ModelInfo {
  key: string;
  group: ModelGroup;
  /** Rig archetype, which decides the animation set. */
  archetype: Archetype;
  /** Colour slot names that `visual.colors` may override. */
  slots: string[];
  /** Approximate extent in blocks at scale 1. */
  size: ModelSize;
}

const registry = new Map<string, ModelDef>();
const infos: ModelInfo[] = [];

/** Add a model to the catalogue. A later registration with the same key replaces the earlier one. */
export function registerModel(def: ModelDef, group: ModelGroup): void {
  const info: ModelInfo = { key: def.key, group, archetype: def.archetype, slots: Object.keys(def.slots), size: { ...def.size } };
  const at = infos.findIndex((i) => i.key === def.key);
  if (at >= 0) infos[at] = info;
  else infos.push(info);
  registry.set(def.key, def);
}

for (const build of CREATURE_BUILDERS) registerModel(build(), 'creature');
infos.push({
  key: 'humanoid', group: 'humanoid', archetype: 'humanoid', slots: Object.keys(HUMANOID_SLOTS),
  size: { ...humanoidModel({ outfit: 'villager', hairStyle: 0, build: 0 }).size },
});
for (const build of ITEM_BUILDERS) registerModel(build(), 'item');
for (const build of PROJECTILE_BUILDERS) registerModel(build(), 'projectile');
for (const build of MISC_BUILDERS) registerModel(build(), 'misc');

/** Every model key with its colour slots and size. Creature content picks models from this list. */
export const MODEL_KEYS: readonly ModelInfo[] = infos;

/** Keys of the creature models only. */
export const CREATURE_MODEL_KEYS: readonly string[] = infos.filter((i) => i.group === 'creature').map((i) => i.key);

const CREATURE_PREFIX = 'creature:';

/** Look up a registered model. The humanoid is not stored here: see `humanoidModel`. */
export function findModel(key: string | null | undefined): ModelDef | undefined {
  if (!key) return undefined;
  return registry.get(key) ?? (key.startsWith(CREATURE_PREFIX) ? registry.get(key.slice(CREATURE_PREFIX.length)) : undefined);
}

export const modelInfo = (key: string): ModelInfo | undefined => infos.find((i) => i.key === key);
