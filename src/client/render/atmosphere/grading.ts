/**
 * The look of the finished frame through the day: exposure, contrast, saturation, split toning,
 * vignette and bloom. Pure functions with no three.js, so they are easy to test. The post layer
 * applies them, except for the exposure, which the atmosphere layer builds into its lights; on low
 * quality that is all there is.
 */
import { type Rgb, daylightAt, sunElevation } from './sky-model';

export interface Grading {
  /** Multiplier on all light from the sun, the moon and the sky. */
  exposure: number;
  /** 1 leaves the tone curve alone; above 1 deepens shadows and lifts highlights around mid grey. */
  contrast: number;
  /** 1 leaves colours alone. */
  saturation: number;
  /** Multipliers on the dark and on the bright end of the picture (split toning). */
  shadowTint: Rgb;
  highlightTint: Rgb;
  /** Darkening of the corners, 0..1. */
  vignette: number;
  /** Strength of the glow around bright light sources. */
  bloom: number;
}

export function createGrading(): Grading {
  return { exposure: 1, contrast: 1, saturation: 1, shadowTint: { r: 1, g: 1, b: 1 }, highlightTint: { r: 1, g: 1, b: 1 }, vignette: 0, bloom: 0 };
}

interface Key {
  readonly exposure: number;
  readonly contrast: number;
  readonly saturation: number;
  readonly shadow: readonly [number, number, number];
  readonly highlight: readonly [number, number, number];
  readonly vignette: number;
  readonly bloom: number;
}

/** A clear noon: neutral and bright, shade a touch cool. */
const DAY: Key = { exposure: 0.8, contrast: 1.07, saturation: 1.1, shadow: [0.95, 0.985, 1.07], highlight: [1.03, 1.005, 0.96], vignette: 0.12, bloom: 0.5 };
/** Sunrise and sunset: gold highlights over violet shade. */
const GOLDEN: Key = { exposure: 1.02, contrast: 1.1, saturation: 1.16, shadow: [0.96, 0.95, 1.1], highlight: [1.07, 1.01, 0.88], vignette: 0.2, bloom: 0.8 };
/** Night: the eye has adapted; deep blue shade, warm lights kept warm. */
const NIGHT: Key = { exposure: 1.75, contrast: 1.1, saturation: 0.9, shadow: [0.88, 0.97, 1.16], highlight: [1.06, 1.0, 0.91], vignette: 0.3, bloom: 1.0 };

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

function mixKeys(out: Grading, a: Key, b: Key, t: number): void {
  out.exposure = mix(a.exposure, b.exposure, t);
  out.contrast = mix(a.contrast, b.contrast, t);
  out.saturation = mix(a.saturation, b.saturation, t);
  out.shadowTint.r = mix(a.shadow[0], b.shadow[0], t);
  out.shadowTint.g = mix(a.shadow[1], b.shadow[1], t);
  out.shadowTint.b = mix(a.shadow[2], b.shadow[2], t);
  out.highlightTint.r = mix(a.highlight[0], b.highlight[0], t);
  out.highlightTint.g = mix(a.highlight[1], b.highlight[1], t);
  out.highlightTint.b = mix(a.highlight[2], b.highlight[2], t);
  out.vignette = mix(a.vignette, b.vignette, t);
  out.bloom = mix(a.bloom, b.bloom, t);
}

function towardKey(out: Grading, k: Key, t: number): void {
  out.exposure = mix(out.exposure, k.exposure, t);
  out.contrast = mix(out.contrast, k.contrast, t);
  out.saturation = mix(out.saturation, k.saturation, t);
  out.shadowTint.r = mix(out.shadowTint.r, k.shadow[0], t);
  out.shadowTint.g = mix(out.shadowTint.g, k.shadow[1], t);
  out.shadowTint.b = mix(out.shadowTint.b, k.shadow[2], t);
  out.highlightTint.r = mix(out.highlightTint.r, k.highlight[0], t);
  out.highlightTint.g = mix(out.highlightTint.g, k.highlight[1], t);
  out.highlightTint.b = mix(out.highlightTint.b, k.highlight[2], t);
  out.vignette = mix(out.vignette, k.vignette, t);
  out.bloom = mix(out.bloom, k.bloom, t);
}

/** How golden the hour is, 0..1: 1 with the sun just above the horizon, 0 by mid-morning and in deep night. */
export function goldenHour(dayTime: number): number {
  const t = 1 - Math.abs(sunElevation(dayTime) - 0.08) / 0.4;
  return t <= 0 ? 0 : t * t * (3 - 2 * t);
}

/** The grading of a clear sky at a time of day (0 midnight, 0.5 noon). Continuous around the clock. */
export function gradingAt(dayTime: number, out: Grading = createGrading()): Grading {
  mixKeys(out, NIGHT, DAY, daylightAt(dayTime));
  towardKey(out, GOLDEN, goldenHour(dayTime));
  return out;
}

/**
 * Heavy weather over the grading: `dim` 0..1 is how much the weather darkens the sky. Colours drain,
 * the toning cools and the corners close in, while the exposure opens a little so the ground stays readable.
 */
export function applyWeatherToGrading(g: Grading, dim: number): Grading {
  g.saturation *= 1 - 0.24 * dim;
  g.contrast *= 1 + 0.05 * dim;
  g.exposure *= 1 + 0.06 * dim;
  g.vignette += 0.14 * dim;
  g.shadowTint.r *= 1 - 0.06 * dim;
  g.shadowTint.b *= 1 + 0.04 * dim;
  g.highlightTint.r += (1 - g.highlightTint.r) * dim;
  g.highlightTint.b += (1 - g.highlightTint.b) * dim;
  return g;
}

/** Limits of the automatic exposure relative to the grading's own. */
export const EXPOSURE_BRIGHT_LAND = 0.84;
export const EXPOSURE_COVERED_DAY = 1.6;
export const EXPOSURE_COVERED_NIGHT = 1.2;

/**
 * The exposure for the situation of the camera. `brightLand` 0..1 is how much the land around is
 * snow or sand (the eye closes a little in daylight); `cover` 0..1 is how much of the sky above the
 * camera is hidden by a roof, a canopy or rock (the eye opens, more by day than at night, when it is
 * open already).
 */
export function exposureFor(base: number, brightLand: number, cover: number, daylight: number): number {
  const land = 1 + (EXPOSURE_BRIGHT_LAND - 1) * brightLand * daylight;
  const covered = 1 + ((EXPOSURE_COVERED_NIGHT + (EXPOSURE_COVERED_DAY - EXPOSURE_COVERED_NIGHT) * daylight) - 1) * cover;
  return base * land * covered;
}

/** Move the exposure towards its target, closing most of the gap in `seconds`. Never overshoots. */
export function easeExposure(current: number, target: number, dt: number, seconds = 1): number {
  if (dt <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-(dt * 3) / seconds));
}

/** Columns sampled around the camera for the cover estimate, as offsets in blocks. */
export const COVER_SAMPLES: ReadonlyArray<readonly [number, number]> = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [5, 5], [-5, 5], [5, -5], [-5, -5]];

/**
 * Share of the sky above a point that is hidden: the fraction of sampled columns whose highest solid
 * block is above `y`. `topSolidY` returns the y of the highest solid block of a column, or a negative
 * number where there is none or the column is not loaded.
 */
export function skyCover(x: number, y: number, z: number, topSolidY: (x: number, z: number) => number): number {
  let covered = 0;
  for (const [dx, dz] of COVER_SAMPLES) {
    if (topSolidY(Math.floor(x + dx), Math.floor(z + dz)) > y + 0.5) covered++;
  }
  return covered / COVER_SAMPLES.length;
}
