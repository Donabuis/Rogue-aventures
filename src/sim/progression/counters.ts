import type { MoveMode } from '../physics/types';

/** Keys of the lifetime counters progression maintains in `player.player.counters`. Distances are in blocks. */
export const COUNTERS = {
  kills: 'kills',
  killsElite: 'killsElite',
  killsChampion: 'killsChampion',
  killsBoss: 'killsBoss',
  deaths: 'deaths',
  /** Seconds of simulated play. */
  playtime: 'playtime',
  distance: 'distance',
  jumps: 'jumps',
  /** Tallest fall landed alive, in blocks. */
  highestFall: 'highestFall',
  damageDealt: 'damageDealt',
  damageTaken: 'damageTaken',
  itemsCrafted: 'itemsCrafted',
  blocksPlaced: 'blocksPlaced',
  blocksRemoved: 'blocksRemoved',
} as const;

/** Counter that distance covered in each movement mode is added to (besides the `distance` total). */
export const DISTANCE_COUNTERS: Record<MoveMode, string | null> = {
  walk: 'distanceWalked', swim: 'distanceSwum', climb: 'distanceClimbed', glide: 'distanceGlided',
  mounted: 'distanceRidden', sail: 'distanceSailed', fly: 'distanceFlown', dead: null,
};
