import type { Rng } from '../../core/rng';

const STARTS = [
  'Bram', 'Tum', 'Fen', 'Mosk', 'Pip', 'Rud', 'Wim', 'Sorr', 'Tav', 'Nib', 'Hazz', 'Brin', 'Dop', 'Elm', 'Fizz', 'Gorr',
  'Hush', 'Jun', 'Kest', 'Lum', 'Mar', 'Oll', 'Puck', 'Quin', 'Ros', 'Tarr', 'Umb', 'Vel', 'Wisp', 'Yarr',
] as const;
const ENDS = ['a', 'o', 'le', 'kin', 'wick', 'low', 'ra', 'by', 'ock', 'et', 'ish', 'una', 'ell', 'ard', 'oo', 'is'] as const;

/** A short name for a newly tamed animal, e.g. "Bramkin" or "Lumo". Avoids names in `taken` when it can. */
export function generatePetName(rng: Rng, taken: (name: string) => boolean): string {
  let name = '';
  for (let i = 0; i < 12; i++) {
    name = rng.pick(STARTS) + rng.pick(ENDS);
    if (!taken(name)) break;
  }
  return name;
}

/** Letters, digits, spaces, apostrophes and hyphens, trimmed to `max`. Empty when nothing usable is left. */
export const cleanPetName = (raw: string, max: number): string =>
  raw.replace(/[^\p{L}\p{N} '-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
