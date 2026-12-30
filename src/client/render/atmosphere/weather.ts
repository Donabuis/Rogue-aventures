/**
 * The weather machine. Pure and deterministic: the weather of a land is a function of the world
 * seed, the land's id and the game clock, so it is the same after a reload and for every observer.
 *
 * The day is cut into slots. Each slot has one kind of weather, drawn from the biome's weights;
 * a spell often carries over into the next slot. Intensity ramps in and out at the ends of a
 * spell, so the state is continuous in time.
 */
import { hash2, hash32, hashString } from '../../../core/rng';
import type { WeatherKind, WeatherState } from './types';

export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'rain', 'storm', 'snow', 'fog', 'sandstorm', 'ashfall'];
/** Weather slots per game day: with a 24-minute day a slot lasts three minutes. */
export const WEATHER_SLOTS_PER_DAY = 8;
/** Part of a slot over which a spell of weather builds up or dies down (about 20 seconds). */
const RAMP = 0.12;
/** Chance that the second slot of a pair repeats the first, making longer spells. */
const CARRY = 0.6;

const unit = (h: number): number => (h >>> 0) / 4294967296;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = x <= e0 ? 0 : x >= e1 ? 1 : (x - e0) / (e1 - e0);
  return t * t * (3 - 2 * t);
};

/** Hash that identifies a land's weather stream. */
export const weatherStream = (seed: number, zoneId: string): number => hash32((seed ^ hashString(zoneId) ^ 0x3ea7b1c5) >>> 0);

function drawKind(stream: number, weights: Readonly<Record<string, number>>, slot: number): WeatherKind {
  let total = 0;
  for (const kind of WEATHER_KINDS) {
    const w = weights[kind];
    if (w !== undefined && w > 0) total += w;
  }
  if (total <= 0) return 'clear';
  let pick = unit(hash2(stream, slot, 0x51)) * total;
  for (const kind of WEATHER_KINDS) {
    const w = weights[kind];
    if (w === undefined || w <= 0) continue;
    pick -= w;
    if (pick < 0) return kind;
  }
  return 'clear';
}

/** The kind of weather of a land during one slot. Only kinds with a positive weight ever come up. */
export function weatherKindAt(stream: number, weights: Readonly<Record<string, number>>, slot: number): WeatherKind {
  if ((slot & 1) !== 0 && unit(hash2(stream, slot, 0x52)) < CARRY) return drawKind(stream, weights, slot - 1);
  return drawKind(stream, weights, slot);
}

const peakAt = (stream: number, slot: number): number => 0.55 + 0.45 * unit(hash2(stream, slot, 0x53));

/**
 * The weather of a land at a moment of the game clock (`day` counts whole days, `dayTime` is 0..1
 * through the day). Writes into `out` and returns it.
 */
export function weatherAt(
  stream: number, weights: Readonly<Record<string, number>>, day: number, dayTime: number, out: WeatherState = { kind: 'clear', intensity: 0 },
): WeatherState {
  const t = (day + dayTime) * WEATHER_SLOTS_PER_DAY;
  const slot = Math.floor(t);
  const f = t - slot;
  const kind = weatherKindAt(stream, weights, slot);
  out.kind = kind;
  if (kind === 'clear') {
    out.intensity = 0;
    return out;
  }
  const peak = peakAt(stream, slot);
  const rise = smooth(0, RAMP, f);
  let intensity = weatherKindAt(stream, weights, slot - 1) === kind ? peakAt(stream, slot - 1) + (peak - peakAt(stream, slot - 1)) * rise : peak * rise;
  if (weatherKindAt(stream, weights, slot + 1) !== kind) intensity *= 1 - smooth(1 - RAMP, 1, f);
  out.intensity = intensity;
  return out;
}

/** Share of the sky covered by clouds in clear weather, 0.08..0.5, drifting smoothly from slot to slot. */
export function fairCloudCover(stream: number, day: number, dayTime: number): number {
  const t = (day + dayTime) * WEATHER_SLOTS_PER_DAY;
  const slot = Math.floor(t);
  const a = unit(hash2(stream, slot, 0x54));
  const b = unit(hash2(stream, slot + 1, 0x54));
  return 0.08 + 0.42 * (a + (b - a) * smooth(0, 1, t - slot));
}

/** Length of a lightning slot in seconds of the game clock; a slot has at most one strike. */
export const LIGHTNING_SLOT_SECONDS = 1.5;
/** Chance of a strike per slot in a storm at full intensity (one every seven seconds or so). */
const STRIKE_CHANCE = 0.22;

/**
 * Lightning of a land during a storm: the moment within a slot (0..1) at which lightning strikes,
 * or -1 when the slot has none. Deterministic, like the weather itself.
 */
export function lightningStrike(stream: number, slot: number, intensity: number): number {
  if (unit(hash2(stream, slot, 0x55)) >= STRIKE_CHANCE * intensity) return -1;
  return unit(hash2(stream, slot, 0x56));
}

export type ParticleKind = 'none' | 'rain' | 'snow' | 'sand' | 'ash';

/** How a kind of weather looks at full intensity. Clear weather is the reference the others blend from. */
export interface WeatherLook {
  /** Cloud cover 0..1. */
  cloud: number;
  /** How much the sky and the light are darkened, 0..1. */
  dim: number;
  /** Fog distance as a multiple of the clear-weather distance. */
  fogFar: number;
  /** Where the fog starts, as a fraction of where it ends. */
  fogNear: number;
  /** Wind strength; 1 is a stiff breeze. */
  wind: number;
  particles: ParticleKind;
  /** Share of the particle budget in use, 0..1. */
  amount: number;
  /** Colour the fog and the sky drift towards (0xRRGGBB) and how far, 0..1. */
  tint: number;
  tintAmount: number;
}

export const WEATHER_LOOKS: Readonly<Record<WeatherKind, WeatherLook>> = {
  clear: { cloud: 0.3, dim: 0, fogFar: 1, fogNear: 0.42, wind: 0.35, particles: 'none', amount: 0, tint: 0xffffff, tintAmount: 0 },
  rain: { cloud: 0.92, dim: 0.42, fogFar: 0.72, fogNear: 0.2, wind: 0.75, particles: 'rain', amount: 0.7, tint: 0x8794a3, tintAmount: 0.45 },
  storm: { cloud: 1, dim: 0.66, fogFar: 0.55, fogNear: 0.12, wind: 1.45, particles: 'rain', amount: 1, tint: 0x5f6876, tintAmount: 0.6 },
  snow: { cloud: 0.9, dim: 0.14, fogFar: 0.5, fogNear: 0.1, wind: 0.55, particles: 'snow', amount: 0.85, tint: 0xe6edf4, tintAmount: 0.6 },
  fog: { cloud: 0.7, dim: 0.12, fogFar: 0.24, fogNear: 0.02, wind: 0.15, particles: 'none', amount: 0, tint: 0xc9d0d4, tintAmount: 0.5 },
  sandstorm: { cloud: 0.35, dim: 0.28, fogFar: 0.26, fogNear: 0.03, wind: 1.7, particles: 'sand', amount: 1, tint: 0xd9b877, tintAmount: 0.8 },
  ashfall: { cloud: 0.85, dim: 0.42, fogFar: 0.5, fogNear: 0.1, wind: 0.4, particles: 'ash', amount: 0.8, tint: 0x5a3f3a, tintAmount: 0.55 },
};

/** True for the kinds that count as rain or snow for `RenderEnv.precipitation`. */
export const isPrecipitation = (kind: WeatherKind): boolean => kind === 'rain' || kind === 'storm' || kind === 'snow';
