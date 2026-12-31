import { hash2, hash32 } from '../../core/rng';
import { creatures } from '../../content';
import type { CreatureDef } from '../creatures/types';

/**
 * Which creatures hold a place. All choices are pure functions of a hash, so a place keeps its
 * inhabitants (and its champion's name) from visit to visit.
 */

type Setting = 'surface' | 'cave';

/** Lives wherever people once did: stands in where a biome has no land creatures of its own. */
const FALLBACK = 'hollowwalker';

function pickWeighted(pool: readonly CreatureDef[], biome: string, roll: number): CreatureDef | null {
  let total = 0;
  for (const def of pool) total += def.biomes[biome] ?? 0;
  if (total <= 0) return null;
  let r = (roll / 4294967296) * total;
  for (const def of pool) {
    r -= def.biomes[biome] ?? 0;
    if (r < 0) return def;
  }
  return pool[pool.length - 1] as CreatureDef;
}

/** Hostile creatures of a biome that can hold ground in a setting: no fish, and no champions among the rank and file. */
function hostileNatives(biome: string, setting: Setting, level: number): CreatureDef[] {
  const kin = creatures.all().filter((d) =>
    (d.biomes[biome] ?? 0) > 0 && d.temperament === 'aggressive' && !d.rank && d.locomotion !== 'swimming' && (d.habitat ?? 'surface') === setting);
  const suited = kin.filter((d) => (d.minLevel ?? 1) <= level);
  return suited.length ? suited : kin;
}

/** The creature a nameless ('') spawner brings forth. */
export function nativeCreature(biome: string, underground: boolean, level: number, roll: number): string {
  const def = (underground ? pickWeighted(hostileNatives(biome, 'cave', level), biome, roll) : null)
    ?? pickWeighted(hostileNatives(biome, 'surface', level), biome, roll);
  return def?.key ?? FALLBACK;
}

export interface Champion {
  key: string;
  name: string;
  /** Size relative to its kin: champions raised from ordinary creatures are bigger. */
  size: number;
}

const HEADS = ['Mor', 'Vask', 'Ghar', 'Ul', 'Sker', 'Droth', 'Ny', 'Ozz', 'Thul', 'Bral', 'Ish', 'Kroz', 'Vel', 'Agh'] as const;
const TAILS = ['rag', 'une', 'eth', 'mok', 'ira', 'gor', 'ash', 'ulk', 'enna', 'dram', 'oth', 'iss'] as const;
const TITLES = [
  'the Lampless', 'the Cinder-Eater', 'Who Waits Below', 'the Unlit', 'the Wick-Biter', 'Keeper of the Cold Hearth', 'the Hollow Crown',
  'the Door-Warden', 'the Ash-Tongued', 'Last of the Deep Watch', 'the Many-Scarred', 'the Beacon-Breaker', 'the Patient', 'the Ember-Thief',
] as const;

const CHAMPION_GROWTH = 1.3;
/** The final chamber of a dungeon is six blocks high with pillars around its middle. */
const MAX_HEIGHT = 4;

/** The champion of a dungeon: a born champion of the land, or one of its common creatures grown huge. */
export function championOf(biome: string, level: number, roll: number): Champion {
  const kin = creatures.all().filter((d) =>
    (d.biomes[biome] ?? 0) > 0 && d.temperament === 'aggressive' && (d.locomotion === 'ground' || d.locomotion === 'hopping')
    && d.body.height <= MAX_HEIGHT && (d.minLevel ?? 1) <= level);
  const born = kin.filter((d) => d.rank === 'champion');
  // A dormant ambusher makes a poor last stand, so it is never raised to champion.
  const raised = kin.filter((d) => !d.rank && d.behavior !== 'ambusher' && d.behavior !== 'swarm');
  const r = hash32(roll ^ 0x43484d50);
  const pool = born.length && (r % 100 < 55 || !raised.length) ? born : raised;
  const def = pickWeighted(pool, biome, hash32(r + 1)) ?? creatures.get(FALLBACK);
  const pick = (items: readonly string[], salt: number): string => items[hash2(roll, salt, items.length) % items.length] as string;
  return {
    key: def.key,
    name: `${pick(HEADS, 1)}${pick(TAILS, 2)} ${pick(TITLES, 3)}`,
    size: def.rank === 'champion' ? 1 : CHAMPION_GROWTH,
  };
}
