import { hash32 } from '../../../core/rng';
import { placeWord } from '../gen/names';
import type { PoiType } from '../types';

const SUFFIX: Partial<Record<PoiType, readonly string[]>> = {
  town: ['', ' Crossing', ' Market', ' Hearth', 'stead'],
  village: ['', ' Hollow', ' Rest', ' Green', ' Steading'],
  outpost: [' Lodge', ' Outpost', ' Refuge', ' Post', ' Haven'],
  dungeon: [' Vaults', ' Depths', ' Catacombs', ' Undercroft', ' Warrens', ' Crypts', ' Delve'],
  camp: [' Camp', ' Bivouac', ' Den', ' Hideout'],
  tower: [' Watch', ' Lookout', ' Vigil', ' Spire'],
  landmark: [' Stones', ' Circle', ' Menhirs', ' Teeth'],
  treasure: [' Cache', ' Hoard', ' Stash'],
  mine: [' Mine', ' Diggings', ' Lode', ' Shaft'],
  grove: [' Grove', ' Glade', ' Garden', ' Bower'],
  waystone: [' Waystone'],
};

const LAIR: Record<string, readonly string[]> = {
  ring: [' Ring', ' Crown', ' Circle'],
  pit: [' Pit', ' Bowl', ' Theatre'],
  hall: [' Hall', ' Court', ' Throne'],
};

/** Display name of a point of interest: an invented word in the land's flavour plus a word for what it is. */
export function poiName(seed: number, cx: number, cz: number, n: number, biome: number, type: PoiType, variant: string): string {
  const word = placeWord(seed, cx, cz, n, biome);
  const roll = hash32(hash32(seed ^ 0x6e616d65) + Math.imul(n + 1, 0x85ebca6b) + cx * 7919 + cz * 104729);
  const pick = (items: readonly string[]): string => items[roll % items.length] as string;
  switch (type) {
    case 'boss_lair':
      return variant === 'hall' && (roll & 8) === 0 ? `Hall of ${word}` : `The ${word}${pick(LAIR[variant] ?? (LAIR.ring as readonly string[]))}`;
    case 'ruin':
      return pick([`Ruins of ${word}`, `${word} Remnant`, `Fallen ${word}`]);
    case 'shrine':
      return variant === 'island' ? `${word} Isle Shrine` : pick([`Shrine of ${word}`, `${word} Shrine`]);
    case 'treasure':
      if (variant === 'wreck') return `Wreck of the ${word}`;
      break;
    default:
      break;
  }
  return word + pick(SUFFIX[type] ?? ['']);
}
