import type { MasteryBreakdown, PlayerComponent } from './types';

/** Mastery points per bonus step, and the power and max health fraction each step grants. */
export const MASTERY_STEP = 10;
export const MASTERY_BONUS_PER_STEP = 0.01;
export const BESTIARY_PER_POINT = 10;
export const POIS_PER_POINT = 5;

const POI_PREFIX = 'poi:';

/** Mastery: the one number every activity feeds. Class levels, bestiary, exploration and liberated lands. */
export function masteryBreakdown(pc: PlayerComponent): MasteryBreakdown {
  let classLevels = pc.classes[pc.classKey] ? 0 : pc.level;
  for (const key in pc.classes) classLevels += key === pc.classKey ? pc.level : (pc.classes[key]?.level ?? 0);
  let bestiaryEntries = 0;
  for (const key in pc.bestiary) if ((pc.bestiary[key] ?? 0) > 0) bestiaryEntries++;
  let discoveredPois = 0;
  for (const id in pc.discovered) if (id.startsWith(POI_PREFIX)) discoveredPois++;
  let liberated = 0;
  for (const id in pc.liberated) if (pc.liberated[id]) liberated++;

  const bestiary = Math.floor(bestiaryEntries / BESTIARY_PER_POINT);
  const discoveries = Math.floor(discoveredPois / POIS_PER_POINT);
  const total = classLevels + bestiary + discoveries + liberated;
  const bonusSteps = Math.floor(total / MASTERY_STEP);
  return {
    classLevels, bestiary, bestiaryEntries, discoveries, discoveredPois, liberated, total, bonusSteps,
    nextBonusAt: (bonusSteps + 1) * MASTERY_STEP,
  };
}
