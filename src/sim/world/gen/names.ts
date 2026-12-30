import { hash2, hash32 } from '../../../core/rng';
import { Bi } from '../biomes';

/**
 * Zone names are built from three invented syllables plus a feature word. Each biome has its own
 * syllable flavour, so a land's name hints at what it is before the player arrives.
 */
interface Flavor {
  head: readonly string[];
  mid: readonly string[];
  tail: readonly string[];
  feature: readonly string[];
}

const SOFT_MID = ['a', 'e', 'i', 'o', 'la', 'ne', 'ri', 'wy', 'se', 'mi', 'lo', 'va'] as const;

const FLAVORS: Record<number, Flavor> = {
  [Bi.MEADOW]: {
    head: ['Ael', 'Lin', 'Mel', 'Wen', 'Sel', 'Bri', 'Elo', 'Mir', 'Tha', 'Wyl', 'Ano', 'Lor', 'Hael', 'Vey', 'Nim', 'Lys'],
    mid: SOFT_MID,
    tail: ['mere', 'wyn', 'dell', 'lea', 'brook', 'haven', 'mead', 'low', 'glen', 'sward'],
    feature: ['Vale', 'Downs', 'Fields', 'Meadows', 'Green', 'Commons'],
  },
  [Bi.FOREST]: {
    head: ['Thorn', 'Bram', 'Gren', 'Syl', 'Eld', 'Nar', 'Tam', 'Fael', 'Dun', 'Hes', 'Ald', 'Lun', 'Vir', 'Osk'],
    mid: ['a', 'e', 'i', 'o', 'en', 'er', 'ow', 'ha'],
    tail: ['weald', 'holt', 'bough', 'shade', 'root', 'wick', 'den', 'bark', 'frond', 'burr'],
    feature: ['Forest', 'Wood', 'Thicket', 'Hollow', 'Grove', 'Boughs'],
  },
  [Bi.PINEWOOD]: {
    head: ['Pyn', 'Tarn', 'Hur', 'Bor', 'Res', 'Var', 'Grym', 'Ned', 'Stag', 'Kell', 'Dro', 'Fenn', 'Hal', 'Ost'],
    mid: ['a', 'e', 'i', 'o', 'en', 'ar', 'ul', 'be'],
    tail: ['ridge', 'crag', 'fell', 'holt', 'needle', 'run', 'gap', 'rise', 'cone', 'spur'],
    feature: ['Pines', 'Heights', 'Timberland', 'Uplands', 'Firs', 'Slopes'],
  },
  [Bi.TUNDRA]: {
    head: ['Hrim', 'Skol', 'Isk', 'Vald', 'Kald', 'Sva', 'Hvi', 'Yrl', 'Fros', 'Brin', 'Nev', 'Tuil', 'Ber', 'Ghel'],
    mid: ['a', 'e', 'i', 'u', 'en', 'ir', 'ja', 'ko'],
    tail: ['vik', 'nes', 'rime', 'drift', 'floe', 'gard', 'skarn', 'hush', 'pall', 'tharn'],
    feature: ['Waste', 'Reach', 'Snowfields', 'Barrens', 'Expanse', 'Flats'],
  },
  [Bi.ALPINE]: {
    head: ['Hrim', 'Skol', 'Vald', 'Kald', 'Yrl', 'Brin', 'Tuil', 'Ghel', 'Aug', 'Stor', 'Karn', 'Dael', 'Eis', 'Mund'],
    mid: ['a', 'e', 'i', 'u', 'en', 'ir', 'ar', 'ol'],
    tail: ['horn', 'tor', 'crag', 'tind', 'fell', 'scar', 'cairn', 'spire', 'brow', 'fang'],
    feature: ['Peaks', 'Crags', 'Summits', 'Range', 'Teeth', 'Heights'],
  },
  [Bi.DESERT]: {
    head: ['Qar', 'Zeh', 'Kha', 'Rhu', 'Tas', 'Naz', 'Yas', 'Dja', 'Bak', 'Oss', 'Ksa', 'Meh', 'Iru', 'Saf'],
    mid: ['a', 'i', 'u', 'el', 'ir', 'am', 'ou', 'eh'],
    tail: ['dun', 'zir', 'mar', 'hesh', 'rak', 'sir', 'bah', 'qan', 'tum', 'dis'],
    feature: ['Sands', 'Dunes', 'Expanse', 'Wastes', 'Mesas', 'Drylands'],
  },
  [Bi.SAVANNA]: {
    head: ['Zah', 'Kes', 'Tam', 'Oru', 'Bah', 'Sen', 'Imb', 'Kor', 'Yal', 'Ras', 'Ula', 'Dem', 'Wak', 'Nok'],
    mid: ['a', 'e', 'i', 'o', 'u', 'an', 'la', 'bo'],
    tail: ['veld', 'sun', 'gold', 'dust', 'mane', 'run', 'thorn', 'horn', 'sway', 'blaze'],
    feature: ['Plains', 'Steppe', 'Grasslands', 'Plateau', 'Expanse', 'Range'],
  },
  [Bi.JUNGLE]: {
    head: ['Zum', 'Oto', 'Kui', 'Pak', 'Yar', 'Tol', 'Xan', 'Uru', 'Mok', 'Sib', 'Lak', 'Ixi', 'Hua', 'Chab'],
    mid: ['a', 'o', 'u', 'i', 'ax', 'ol', 'ma', 'ta'],
    tail: ['zan', 'nak', 'tun', 'loa', 'qui', 'ru', 'bao', 'kani', 'wei', 'moa'],
    feature: ['Jungle', 'Wilds', 'Tangle', 'Canopy', 'Deeps', 'Overgrowth'],
  },
  [Bi.BOG]: {
    head: ['Mur', 'Sog', 'Glub', 'Dred', 'Mog', 'Slu', 'Bru', 'Gul', 'Dol', 'Wet', 'Squel', 'Nud', 'Olm', 'Rask'],
    mid: ['a', 'e', 'o', 'u', 'er', 'le', 'ga', 'mo'],
    tail: ['mire', 'sump', 'muck', 'slough', 'wick', 'moor', 'reed', 'mold', 'drip', 'wallow'],
    feature: ['Mire', 'Fen', 'Marsh', 'Bog', 'Quag', 'Lowlands'],
  },
  [Bi.ASHLANDS]: {
    head: ['Kra', 'Zag', 'Vrak', 'Urz', 'Skar', 'Drog', 'Khar', 'Grum', 'Vor', 'Ozk', 'Brak', 'Thrag', 'Gez', 'Azk'],
    mid: ['a', 'o', 'u', 'ak', 'ur', 'og', 'az', 'ka'],
    tail: ['grim', 'rend', 'char', 'cind', 'rak', 'zul', 'thar', 'gash', 'kar', 'scald'],
    feature: ['Scar', 'Cinders', 'Furnace', 'Ashes', 'Burn', 'Scorch'],
  },
  [Bi.SPOREWOOD]: {
    head: ['Myc', 'Lum', 'Fae', 'Puff', 'Glim', 'Spor', 'Nyx', 'Umb', 'Lil', 'Ely', 'Wisp', 'Thae', 'Mur', 'Quil'],
    mid: ['e', 'a', 'i', 'o', 'el', 'yn', 'la', 'ma'],
    tail: ['cap', 'glow', 'gleam', 'veil', 'bloom', 'shade', 'whisp', 'mist', 'thrum', 'gill'],
    feature: ['Sporewood', 'Glimmer', 'Sporefall', 'Underbloom', 'Capwood', 'Thicket'],
  },
  [Bi.SHARDLANDS]: {
    head: ['Pris', 'Vit', 'Shar', 'Quar', 'Zir', 'Kry', 'Lux', 'Ame', 'Cael', 'Gla', 'Obs', 'Fra', 'Yth', 'Xer'],
    mid: ['a', 'e', 'i', 'o', 'en', 'ar', 'is', 'ul'],
    tail: ['shard', 'glass', 'facet', 'rift', 'lith', 'crest', 'edge', 'splint', 'chime', 'flare'],
    feature: ['Shards', 'Shatter', 'Spires', 'Fracture', 'Glasslands', 'Rift'],
  },
  [Bi.OCEAN]: {
    head: ['Mar', 'Thal', 'Ner', 'Pel', 'Cor', 'Sae', 'Bry', 'Und', 'Wav', 'Tid', 'Azu', 'Eba', 'Naut', 'Lir'],
    mid: ['a', 'e', 'i', 'o', 'an', 'is', 'ue', 'ro'],
    tail: ['mere', 'wash', 'tide', 'foam', 'swell', 'brine', 'crest', 'surge', 'spray', 'drift'],
    feature: ['Sea', 'Deeps', 'Shoals', 'Sound', 'Waters', 'Expanse'],
  },
};

/** Deterministic display name for the zone in cell (cx, cz) of a world seed. */
export function zoneName(seed: number, cx: number, cz: number, biome: number): string {
  const f = FLAVORS[biome] ?? (FLAVORS[Bi.MEADOW] as Flavor);
  let h = hash2(seed ^ 0x7a6f6e65, cx, cz);
  const pick = (items: readonly string[]): string => {
    h = hash32(h + 0x9e3779b9);
    return items[h % items.length] as string;
  };
  const tail = pick(f.tail);
  const word = pick(f.head) + pick(f.mid) + tail;
  let feature = pick(f.feature);
  if (feature.toLowerCase().startsWith(tail)) feature = f.feature[(f.feature.indexOf(feature) + 1) % f.feature.length] as string;
  return `${word} ${feature}`;
}

/**
 * An invented word in the flavour of a biome, for naming the places inside a land. `salt` tells the
 * places of one zone apart; about half the words drop the middle syllable so they read shorter than land names.
 */
export function placeWord(seed: number, cx: number, cz: number, salt: number, biome: number): string {
  const f = FLAVORS[biome] ?? (FLAVORS[Bi.MEADOW] as Flavor);
  let h = hash2(hash32((seed ^ 0x706c6163) + Math.imul(salt + 1, 0x9e3779b1)), cx, cz);
  const pick = (items: readonly string[]): string => {
    h = hash32(h + 0x9e3779b9);
    return items[h % items.length] as string;
  };
  const head = pick(f.head);
  const mid = pick(f.mid);
  const tail = pick(f.tail);
  return (hash32(h ^ 0x51) & 1) === 0 ? head + tail : head + mid + tail;
}
