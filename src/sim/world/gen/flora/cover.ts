import { B } from '../../../../content/blocks';

/** A weighted list of blocks to pick from. */
export interface Mix {
  ids: Uint8Array;
  cdf: Float32Array;
}

type Entries = Array<[number, number]>;

function mix(entries: Entries): Mix {
  const ids = new Uint8Array(entries.length);
  const cdf = new Float32Array(entries.length);
  let total = 0;
  for (const e of entries) total += e[1];
  let acc = 0;
  entries.forEach((e, i) => {
    acc += e[1] / total;
    ids[i] = e[0];
    cdf[i] = acc;
  });
  if (entries.length > 0) cdf[entries.length - 1] = 1;
  return { ids, cdf };
}

export function pickFrom(m: Mix, pick: number): number {
  const cdf = m.cdf;
  let i = 0;
  while (pick >= cdf[i]) i++;
  return m.ids[i];
}

/**
 * Ground cover of one kind of place, in five layers. Densities are the share of columns planted:
 *  - `rare` (herbs, bones, loose rocks) is scattered evenly and thinly: a find, not a carpet;
 *  - `accent` (flowers) grows in occasional drifts, mostly of one kind per drift;
 *  - `carpet` (clover, heather, glow moss) hugs the ground in patches of its own;
 *  - `fill` (grass, ferns) grows in patches with bare ground between them;
 *  - `litter` (fallen leaves, twigs, pebbles) lies evenly wherever nothing else grew.
 */
export interface Cover {
  fillDensity: number;
  fill: Mix;
  carpetDensity: number;
  carpet: Mix;
  accentDensity: number;
  accent: Mix;
  rareDensity: number;
  rare: Mix;
  litterDensity: number;
  litter: Mix;
}

interface CoverSpec {
  fill?: [number, Entries];
  carpet?: [number, Entries];
  accent?: [number, Entries];
  rare?: [number, Entries];
  litter?: [number, Entries];
}

const NONE: [number, Entries] = [0, []];

function cover(spec: CoverSpec): Cover {
  const fill = spec.fill ?? NONE;
  const carpet = spec.carpet ?? NONE;
  const accent = spec.accent ?? NONE;
  const rare = spec.rare ?? NONE;
  const litter = spec.litter ?? NONE;
  return {
    fillDensity: fill[0], fill: mix(fill[1]), carpetDensity: carpet[0], carpet: mix(carpet[1]), accentDensity: accent[0], accent: mix(accent[1]),
    rareDensity: rare[0], rare: mix(rare[1]), litterDensity: litter[0], litter: mix(litter[1]),
  };
}

export const C_MEADOW = cover({
  fill: [0.44, [[B.TALL_GRASS, 1]]],
  carpet: [0.55, [[B.CLOVER, 1]]],
  accent: [0.34, [[B.FLOWER_RED, 6], [B.FLOWER_YELLOW, 8], [B.FLOWER_BLUE, 5], [B.FLOWER_WHITE, 5], [B.LAVENDER, 6], [B.DAWNCUP, 5]]],
  rare: [0.006, [[B.SUNLEAF, 1.6], [B.FLAX, 1.6], [B.WHEAT, 1.6], [B.BERRY_BUSH, 1], [B.PUMPKIN, 0.06], [B.SMALL_ROCK, 0.8]]],
});
export const C_MEADOW_SHADE = cover({
  fill: [0.22, [[B.TALL_GRASS, 3], [B.FERN, 2]]],
  rare: [0.01, [[B.MUSHROOM_RED, 2], [B.BERRY_BUSH, 1], [B.SUNLEAF, 1]]],
  litter: [0.07, [[B.FALLEN_LEAVES, 3], [B.TWIGS, 2]]],
});
export const C_FOREST = cover({
  fill: [0.34, [[B.TALL_GRASS, 40], [B.FERN, 22]]],
  carpet: [0.5, [[B.CLOVER, 1]]],
  accent: [0.2, [[B.FLOWER_WHITE, 3], [B.FLOWER_BLUE, 2], [B.LAVENDER, 2], [B.DAWNCUP, 1.5]]],
  rare: [0.008, [[B.BERRY_BUSH, 3], [B.MOONPETAL, 0.3], [B.PUMPKIN, 0.1], [B.THORNBUSH, 0.6], [B.FLAX, 1]]],
});
export const C_FOREST_SHADE = cover({
  fill: [0.34, [[B.FERN, 34], [B.TALL_GRASS, 14]]],
  rare: [0.022, [[B.MUSHROOM_RED, 5], [B.BERRY_BUSH, 2], [B.MOONPETAL, 0.3], [B.PUMPKIN, 0.1], [B.THORNBUSH, 0.6]]],
  litter: [0.12, [[B.FALLEN_LEAVES, 5], [B.TWIGS, 3]]],
});
/** Under autumn crowns the floor is thick with fallen leaves. */
export const C_AUTUMN_SHADE = cover({
  fill: [0.16, [[B.FERN, 2], [B.TALL_GRASS, 1]]],
  rare: [0.02, [[B.MUSHROOM_RED, 5], [B.PUMPKIN, 1]]],
  litter: [0.38, [[B.FALLEN_LEAVES, 9], [B.TWIGS, 1]]],
});
export const C_BLOSSOM = cover({
  fill: [0.3, [[B.TALL_GRASS, 30], [B.FERN, 10]]],
  carpet: [0.5, [[B.CLOVER, 1]]],
  accent: [0.36, [[B.FLOWER_WHITE, 20], [B.FLOWER_RED, 10], [B.DAWNCUP, 12], [B.FLOWER_BLUE, 6]]],
  rare: [0.003, [[B.MOONPETAL, 1]]],
});
export const C_PINEWOOD = cover({
  fill: [0.24, [[B.TALL_GRASS, 30], [B.FERN, 38]]],
  accent: [0.1, [[B.FLOWER_BLUE, 2], [B.LAVENDER, 3], [B.HEATHER, 3]]],
  rare: [0.008, [[B.BERRY_BUSH, 3], [B.THORNBUSH, 1.5], [B.SMALL_ROCK, 2]]],
  litter: [0.012, [[B.PEBBLES, 1]]],
});
export const C_PINEWOOD_SHADE = cover({
  fill: [0.17, [[B.FERN, 5], [B.TALL_GRASS, 1]]],
  rare: [0.018, [[B.MUSHROOM_RED, 4], [B.BERRY_BUSH, 3], [B.THORNBUSH, 1.5]]],
  litter: [0.09, [[B.TWIGS, 5], [B.PEBBLES, 2]]],
});
export const C_FROST = cover({
  fill: [0.2, [[B.SNOW_TUFT, 40], [B.TALL_GRASS, 25], [B.FERN, 10]]],
  carpet: [0.5, [[B.HEATHER, 1]]],
  accent: [0.08, [[B.FLOWER_WHITE, 1]]],
  rare: [0.004, [[B.FROSTCAP, 2], [B.SMALL_ROCK, 1]]],
  litter: [0.01, [[B.PEBBLES, 1]]],
});
export const C_SNOW = cover({
  fill: [0.12, [[B.SNOW_TUFT, 1]]],
  carpet: [0.16, [[B.HEATHER, 2], [B.SNOW_TUFT, 1]]],
  rare: [0.007, [[B.FROSTCAP, 5], [B.DEAD_BUSH, 5], [B.SMALL_ROCK, 3]]],
});
export const C_ALPINE = cover({
  fill: [0.3, [[B.TALL_GRASS, 55], [B.FERN, 8]]],
  carpet: [0.45, [[B.HEATHER, 3], [B.CLOVER, 1]]],
  accent: [0.16, [[B.FLOWER_WHITE, 10], [B.FLOWER_BLUE, 10], [B.LAVENDER, 5]]],
  rare: [0.006, [[B.BERRY_BUSH, 1], [B.SMALL_ROCK, 1]]],
  litter: [0.015, [[B.PEBBLES, 1]]],
});
/** Bare rock and gravel: slopes, summits and scree. */
export const C_SCREE = cover({ rare: [0.004, [[B.DEAD_BUSH, 1]]], litter: [0.07, [[B.PEBBLES, 3], [B.SMALL_ROCK, 2]]] });
export const C_DESERT = cover({
  fill: [0.04, [[B.DEAD_BUSH, 45], [B.DRY_TUFT, 45]]],
  rare: [0.006, [[B.THORNBUSH, 2], [B.BONES, 1.5], [B.SMALL_ROCK, 1.5], [B.PEBBLES, 2]]],
});
export const C_OASIS = cover({
  fill: [0.42, [[B.TALL_GRASS, 60], [B.REEDS, 15]]],
  accent: [0.14, [[B.FLOWER_YELLOW, 2], [B.DAWNCUP, 3]]],
  rare: [0.03, [[B.FLAX, 4], [B.WHEAT, 4], [B.BERRY_BUSH, 3]]],
});
export const C_SAVANNA = cover({
  fill: [0.34, [[B.DRY_TUFT, 74], [B.TALL_GRASS, 8]]],
  accent: [0.16, [[B.SUNSPIRE, 6], [B.FLOWER_YELLOW, 2], [B.DAWNCUP, 1]]],
  rare: [0.012, [[B.THORNBUSH, 4], [B.DEAD_BUSH, 4], [B.WHEAT, 3], [B.PUMPKIN, 0.4], [B.BONES, 0.7], [B.SMALL_ROCK, 1.5]]],
  litter: [0.008, [[B.PEBBLES, 1]]],
});
export const C_JUNGLE = cover({
  fill: [0.54, [[B.BROADLEAF, 40], [B.FERN, 28], [B.TALL_GRASS, 20]]],
  accent: [0.12, [[B.FLOWER_RED, 3], [B.FLOWER_YELLOW, 1.5], [B.DAWNCUP, 2.5]]],
  rare: [0.012, [[B.BERRY_BUSH, 2], [B.PUMPKIN, 0.8], [B.MUSHROOM_RED, 1.5]]],
  litter: [0.02, [[B.TWIGS, 1]]],
});
export const C_BOG = cover({
  fill: [0.4, [[B.REEDS, 28], [B.TALL_GRASS, 28], [B.FERN, 12], [B.CATTAIL, 12]]],
  carpet: [0.3, [[B.CLOVER, 1]]],
  rare: [0.03, [[B.MUSHROOM_RED, 7], [B.FLAX, 3], [B.THORNBUSH, 2.5], [B.DEAD_BUSH, 3]]],
  litter: [0.02, [[B.TWIGS, 2], [B.PEBBLES, 1]]],
});
export const C_ASH = cover({
  fill: [0.022, [[B.DEAD_BUSH, 1]]],
  rare: [0.013, [[B.FIREBLOOM, 28], [B.THORNBUSH, 12], [B.EMBER_VENT, 9], [B.BONES, 8], [B.SMALL_ROCK, 8]]],
});
/** Bare basalt in the ashlands. */
export const C_BASALT = cover({ rare: [0.006, [[B.EMBER_VENT, 3], [B.FIREBLOOM, 1]]], litter: [0.025, [[B.SMALL_ROCK, 1], [B.PEBBLES, 1]]] });
export const C_SPORE = cover({
  fill: [0.3, [[B.FERN, 22], [B.TALL_GRASS, 18], [B.MUSHROOM_RED, 14]]],
  carpet: [0.45, [[B.GLOW_MOSS, 1]]],
  accent: [0.3, [[B.GLOWSHROOM, 22], [B.MUSHROOM_RED, 6]]],
  rare: [0.006, [[B.SPORE_BLOOM, 1]]],
});
export const C_SHARD = cover({
  fill: [0.035, [[B.DRY_TUFT, 40], [B.DEAD_BUSH, 30]]],
  rare: [0.014, [[B.GLOWSHROOM, 1], [B.CRYSTAL_CLUSTER, 4], [B.SMALL_ROCK, 2]]],
  litter: [0.02, [[B.PEBBLES, 1]]],
});
export const C_BEACH = cover({
  fill: [0.04, [[B.DRY_TUFT, 70], [B.DEAD_BUSH, 30]]],
  rare: [0.012, [[B.SMALL_ROCK, 1], [B.TWIGS, 1]]],
  litter: [0.045, [[B.SHELL, 3], [B.PEBBLES, 2]]],
});
export const C_GRAVEL_SHORE = cover({ fill: [0.03, [[B.DRY_TUFT, 1]]], litter: [0.1, [[B.PEBBLES, 4], [B.SMALL_ROCK, 1]]] });

/** Fill between patches, and accents outside drifts, as a fraction of the density inside. */
export const FILL_FLOOR = 0.2;
export const ACCENT_FLOOR = 0.02;
