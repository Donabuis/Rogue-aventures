import { describe, expect, it } from 'vitest';
import { BIOMES } from '../../../sim/world/biomes';
import type { WeatherKind, WeatherState } from './types';
import {
  WEATHER_KINDS, WEATHER_LOOKS, WEATHER_SLOTS_PER_DAY, fairCloudCover, isPrecipitation, lightningStrike, weatherAt, weatherKindAt, weatherStream,
} from './weather';

const biome = (key: string) => {
  const def = BIOMES.find((b) => b.key === key);
  if (!def) throw new Error(`no biome ${key}`);
  return def;
};

/** Slots of each kind of weather over many days of one land. */
function tally(stream: number, weights: Record<string, number>, slots: number): Record<string, number> {
  const counts: Record<string, number> = {};
  for (let slot = 0; slot < slots; slot++) {
    const kind = weatherKindAt(stream, weights, slot);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

describe('weather machine', () => {
  it('is deterministic for a seed, a land and a moment', () => {
    const weights = biome('forest').weather;
    const a: WeatherState[] = [];
    const b: WeatherState[] = [];
    for (let i = 0; i < 400; i++) {
      const day = 1 + Math.floor(i / 40);
      const dayTime = (i % 40) / 40;
      a.push({ ...weatherAt(weatherStream(1337, 'z:2:-1'), weights, day, dayTime) });
      b.push({ ...weatherAt(weatherStream(1337, 'z:2:-1'), weights, day, dayTime) });
    }
    expect(a).toEqual(b);
    expect(new Set(a.map((w) => w.kind)).size).toBeGreaterThan(1);
  });

  it('gives different lands and different seeds their own weather', () => {
    const weights = biome('jungle').weather;
    const kinds = (stream: number): string => Array.from({ length: 64 }, (_, slot) => weatherKindAt(stream, weights, slot)).join(',');
    expect(kinds(weatherStream(1, 'z:0:0'))).not.toBe(kinds(weatherStream(1, 'z:1:0')));
    expect(kinds(weatherStream(1, 'z:0:0'))).not.toBe(kinds(weatherStream(2, 'z:0:0')));
  });

  it('only ever draws kinds the biome lists', () => {
    for (const def of BIOMES) {
      for (const seed of [1, 99, 1337]) {
        const counts = tally(weatherStream(seed, `z:${seed}:4`), def.weather, 4000);
        for (const kind of Object.keys(counts)) expect(def.weather[kind] ?? 0, `${def.key} had ${kind}`).toBeGreaterThan(0);
      }
    }
    const desert = tally(weatherStream(7, 'z:5:5'), biome('desert').weather, 8000);
    expect(desert.snow).toBeUndefined();
    expect(desert.rain).toBeUndefined();
    expect(desert.sandstorm).toBeGreaterThan(0);
    const tundra = tally(weatherStream(7, 'z:-3:2'), biome('tundra').weather, 8000);
    expect(tundra.sandstorm).toBeUndefined();
    expect(tundra.ashfall).toBeUndefined();
    expect(tundra.snow).toBeGreaterThan(0);
  });

  it('follows the biome weights', () => {
    const def = biome('bog');
    const slots = 40000;
    const counts = tally(weatherStream(31, 'z:1:1'), def.weather, slots);
    const total = Object.values(def.weather).reduce((sum, w) => sum + w, 0);
    for (const [kind, weight] of Object.entries(def.weather)) {
      expect((counts[kind] ?? 0) / slots, kind).toBeCloseTo(weight / total, 1);
    }
    // The most likely kind really is the most common one.
    expect(counts.fog).toBeGreaterThan(counts.rain as number);
    expect(counts.rain).toBeGreaterThan(counts.clear as number);
    expect(counts.clear).toBeGreaterThan(counts.storm as number);
  });

  it('falls back to clear weather without usable weights', () => {
    expect(weatherAt(5, {}, 3, 0.4)).toEqual({ kind: 'clear', intensity: 0 });
    expect(weatherAt(5, { hail: 3, rain: 0 }, 3, 0.4)).toEqual({ kind: 'clear', intensity: 0 });
  });

  it('keeps the intensity in range and continuous in time', () => {
    const weights = biome('jungle').weather;
    const stream = weatherStream(1337, 'z:0:1');
    const steps = 200 * WEATHER_SLOTS_PER_DAY;
    let previous = weatherAt(stream, weights, 1, 0).intensity;
    let wet = 0;
    for (let i = 1; i < steps * 3; i++) {
      const t = i / steps;
      const w = weatherAt(stream, weights, 1 + Math.floor(t), t % 1);
      expect(w.intensity).toBeGreaterThanOrEqual(0);
      expect(w.intensity).toBeLessThanOrEqual(1);
      if (w.kind === 'clear') expect(w.intensity).toBe(0);
      else wet++;
      // A slot lasts 200 steps and a ramp 24 of them: no step may jump.
      expect(Math.abs(w.intensity - previous)).toBeLessThan(0.12);
      previous = w.intensity;
    }
    expect(wet).toBeGreaterThan(0);
  });

  it('keeps fair-weather cloud cover moderate and continuous', () => {
    let previous = fairCloudCover(77, 1, 0);
    for (let i = 1; i < 2000; i++) {
      const t = i / 500;
      const cover = fairCloudCover(77, 1 + Math.floor(t), t % 1);
      expect(cover).toBeGreaterThanOrEqual(0.08);
      expect(cover).toBeLessThanOrEqual(0.5);
      expect(Math.abs(cover - previous)).toBeLessThan(0.02);
      previous = cover;
    }
  });

  it('strikes lightning deterministically and only as often as the storm is strong', () => {
    const stream = weatherStream(1337, 'z:4:4');
    let strikes = 0;
    for (let slot = 0; slot < 4000; slot++) {
      const at = lightningStrike(stream, slot, 1);
      expect(at).toBe(lightningStrike(stream, slot, 1));
      expect(lightningStrike(stream, slot, 0)).toBe(-1);
      if (at >= 0) {
        expect(at).toBeLessThan(1);
        strikes++;
        // A weaker storm never strikes in a slot where the full storm would not.
      } else {
        expect(lightningStrike(stream, slot, 0.5)).toBe(-1);
      }
    }
    expect(strikes).toBeGreaterThan(600);
    expect(strikes).toBeLessThan(1200);
  });

  it('describes a look for every kind', () => {
    for (const kind of WEATHER_KINDS) {
      const look = WEATHER_LOOKS[kind];
      for (const v of [look.cloud, look.dim, look.fogNear, look.amount, look.tintAmount]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(look.fogFar).toBeGreaterThan(0);
      expect(look.fogFar).toBeLessThanOrEqual(1);
      expect(look.particles === 'none').toBe(look.amount === 0);
    }
    const wet: WeatherKind[] = WEATHER_KINDS.filter(isPrecipitation);
    expect(wet).toEqual(['rain', 'storm', 'snow']);
  });
});
