import { describe, expect, it } from 'vitest';
import { BIOMES } from '../../../sim/world/biomes';
import { isNight } from '../../../sim/core-systems';
import {
  type Rgb, type SkyColors, applyWeatherToSky, celestialDirections, createSkyColors, daylightAt, moonLit, setHex, skyColors, sunElevation, toHex,
} from './sky-model';
import { WEATHER_KINDS, WEATHER_LOOKS } from './weather';

const COLOR_KEYS = ['zenith', 'horizon', 'glow', 'anti', 'light', 'ambientSky', 'ambientGround', 'cloudTop', 'cloudBottom'] as const;
const luma = (c: Rgb): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

function expectValid(sky: SkyColors, label: string): void {
  for (const key of COLOR_KEYS) {
    for (const channel of ['r', 'g', 'b'] as const) {
      const v = sky[key][channel];
      expect(Number.isFinite(v), `${label} ${key}.${channel}`).toBe(true);
      expect(v, `${label} ${key}.${channel}`).toBeGreaterThanOrEqual(0);
      expect(v, `${label} ${key}.${channel}`).toBeLessThanOrEqual(1);
    }
  }
  for (const key of ['glowAmount', 'antiAmount', 'mist', 'daylight', 'stars'] as const) {
    expect(sky[key], `${label} ${key}`).toBeGreaterThanOrEqual(0);
    expect(sky[key], `${label} ${key}`).toBeLessThanOrEqual(1);
  }
  expect(sky.lightIntensity, label).toBeGreaterThanOrEqual(0);
  expect(sky.lightIntensity, label).toBeLessThan(3.5);
  expect(sky.ambientIntensity, label).toBeGreaterThan(0.2);
  expect(sky.ambientIntensity, label).toBeLessThan(1.5);
}

describe('sky colours', () => {
  it('returns valid colours for every time of day in every biome and weather', () => {
    const sky = createSkyColors();
    const tint = { r: 0, g: 0, b: 0 };
    for (const biome of BIOMES) {
      for (let i = 0; i <= 96; i++) {
        const dayTime = i / 96;
        expectValid(skyColors(dayTime, biome.skyTint, biome.fogColor, sky), `${biome.key} at ${dayTime}`);
        for (const kind of WEATHER_KINDS) {
          const look = WEATHER_LOOKS[kind];
          skyColors(dayTime, biome.skyTint, biome.fogColor, sky);
          expectValid(applyWeatherToSky(sky, look.dim, setHex(tint, look.tint), look.tintAmount), `${biome.key} at ${dayTime} in ${kind}`);
        }
      }
    }
  });

  it('is blue at noon, warm at the horizon at sunrise and sunset, and dark at night', () => {
    const meadow = BIOMES[0]!;
    const noon = skyColors(0.5, meadow.skyTint, meadow.fogColor, createSkyColors());
    expect(noon.zenith.b).toBeGreaterThan(noon.zenith.r + 0.25);
    expect(luma(noon.horizon)).toBeGreaterThan(luma(noon.zenith));
    expect(noon.daylight).toBe(1);
    expect(noon.stars).toBe(0);
    expect(noon.moonlight).toBe(false);

    for (const dayTime of [0.25, 0.75]) {
      const dusk = skyColors(dayTime, meadow.skyTint, meadow.fogColor, createSkyColors());
      expect(dusk.horizon.r, `horizon at ${dayTime}`).toBeGreaterThan(dusk.horizon.b + 0.1);
      expect(dusk.zenith.b, `zenith at ${dayTime}`).toBeGreaterThan(dusk.zenith.r);
      expect(dusk.glowAmount).toBeGreaterThan(0.5);
    }

    const night = skyColors(0, meadow.skyTint, meadow.fogColor, createSkyColors());
    expect(luma(night.zenith)).toBeLessThan(0.06);
    expect(luma(night.horizon)).toBeLessThan(0.17);
    expect(night.zenith.b).toBeGreaterThan(night.zenith.r);
    expect(night.daylight).toBe(0);
    expect(night.stars).toBe(1);
    expect(night.moonlight).toBe(true);
    // Moonlight is bluish and much weaker than the sun, but nights are not black.
    expect(night.light.b).toBeGreaterThan(night.light.r);
    expect(night.lightIntensity).toBeGreaterThan(0.2);
    expect(night.lightIntensity).toBeLessThan(noon.lightIntensity * 0.4);
    expect(night.ambientIntensity).toBeGreaterThan(0.4);
    expect(night.ambientIntensity).toBeLessThan(noon.ambientIntensity);
  });

  it('changes smoothly through the day, also where the moon takes over from the sun', () => {
    const meadow = BIOMES[0]!;
    const steps = 2400;
    let previous = skyColors(0, meadow.skyTint, meadow.fogColor, createSkyColors());
    for (let i = 1; i <= steps; i++) {
      const now = skyColors(i / steps, meadow.skyTint, meadow.fogColor, createSkyColors());
      for (const key of COLOR_KEYS) {
        // The light's colour may switch between sun and moon only while it is dark.
        if (key === 'light' && now.moonlight !== previous.moonlight) continue;
        expect(Math.abs(luma(now[key]) - luma(previous[key])), `${key} at step ${i}`).toBeLessThan(0.02);
      }
      expect(Math.abs(now.lightIntensity - previous.lightIntensity)).toBeLessThan(0.035);
      if (now.moonlight !== previous.moonlight) expect(now.lightIntensity + previous.lightIntensity).toBeLessThan(0.02);
      previous = now;
    }
  });

  it('leans the sky towards the tints of the biome', () => {
    const meadow = BIOMES.find((b) => b.key === 'meadow')!;
    const ashlands = BIOMES.find((b) => b.key === 'ashlands')!;
    const blue = skyColors(0.5, meadow.skyTint, meadow.fogColor, createSkyColors());
    const red = skyColors(0.5, ashlands.skyTint, ashlands.fogColor, createSkyColors());
    expect(red.zenith.r - red.zenith.b).toBeGreaterThan(blue.zenith.r - blue.zenith.b + 0.2);
    expect(red.horizon.r).toBeGreaterThan(red.horizon.b);
    expect(blue.horizon.b).toBeGreaterThan(blue.horizon.r);
  });

  it('darkens the sky and the light under rain and storm', () => {
    const meadow = BIOMES[0]!;
    const tint = { r: 0, g: 0, b: 0 };
    const fair = skyColors(0.5, meadow.skyTint, meadow.fogColor, createSkyColors());
    const levels = ['rain', 'storm'].map((kind) => {
      const look = WEATHER_LOOKS[kind as 'rain' | 'storm'];
      const sky = applyWeatherToSky(skyColors(0.5, meadow.skyTint, meadow.fogColor, createSkyColors()), look.dim, setHex(tint, look.tint), look.tintAmount);
      expect(luma(sky.zenith)).toBeLessThan(luma(fair.zenith) + 0.05);
      expect(luma(sky.horizon)).toBeLessThan(luma(fair.horizon));
      expect(sky.lightIntensity).toBeLessThan(fair.lightIntensity * 0.75);
      expect(luma(sky.cloudBottom)).toBeLessThan(luma(fair.cloudBottom));
      return sky.lightIntensity;
    });
    expect(levels[1]).toBeLessThan(levels[0] as number);
    // No weather leaves the sky as it was.
    const same = applyWeatherToSky(skyColors(0.5, meadow.skyTint, meadow.fogColor, createSkyColors()), 0, setHex(tint, 0xffffff), 0);
    expect(same).toEqual(fair);
  });

  it('matches the day clock of the simulation', () => {
    expect(sunElevation(0.25)).toBeCloseTo(0, 6);
    expect(sunElevation(0.5)).toBeCloseTo(1, 6);
    expect(sunElevation(0.75)).toBeCloseTo(0, 6);
    expect(sunElevation(0)).toBeCloseTo(-1, 6);
    for (let i = 0; i < 200; i++) {
      const dayTime = i / 200;
      const day = daylightAt(dayTime);
      expect(day).toBeGreaterThanOrEqual(0);
      expect(day).toBeLessThanOrEqual(1);
      if (dayTime > 0.32 && dayTime < 0.68) expect(day).toBeGreaterThan(0.75);
      if (isNight(dayTime) && (dayTime < 0.2 || dayTime > 0.8)) expect(day).toBeLessThan(0.05);
    }
  });

  it('moves the sun and the moon across the sky on opposite sides', () => {
    const d = new Float32Array(6);
    for (let i = 0; i < 100; i++) {
      const dayTime = i / 100;
      celestialDirections(dayTime, d);
      expect(Math.hypot(d[0]!, d[1]!, d[2]!)).toBeCloseTo(1, 5);
      expect(Math.hypot(d[3]!, d[4]!, d[5]!)).toBeCloseTo(1, 5);
      if (Math.abs(sunElevation(dayTime)) > 1e-6) expect(Math.sign(d[1]!)).toBe(Math.sign(sunElevation(dayTime)));
      expect(d[1]! * d[4]!).toBeLessThanOrEqual(0);
    }
    celestialDirections(0.26, d);
    expect(d[0]).toBeGreaterThan(0.9);
    celestialDirections(0.5, d);
    expect(d[1]).toBeGreaterThan(0.9);
    celestialDirections(0.74, d);
    expect(d[0]).toBeLessThan(-0.9);
    celestialDirections(0, d);
    expect(d[4]).toBeGreaterThan(0.9);
  });

  it('cycles the moon through its phases without a new moon', () => {
    const lit = Array.from({ length: 16 }, (_, day) => moonLit(day));
    expect(Math.max(...lit)).toBeCloseTo(1, 6);
    expect(Math.min(...lit)).toBeCloseTo(0.25, 6);
    expect(lit.slice(0, 8)).toEqual(lit.slice(8));
  });

  it('packs colours into hex', () => {
    expect(toHex({ r: 1, g: 0.5, b: 0 })).toBe(0xff8000);
    expect(toHex({ r: 2, g: -1, b: 0.2 })).toBe(0xff0033);
    expect(toHex(setHex({ r: 0, g: 0, b: 0 }, 0x6a4a44))).toBe(0x6a4a44);
  });
});
