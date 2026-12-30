import type { BiomeDef } from './types';

/** PLACEHOLDER biome list. The world generation module owns and replaces this file. */
export const BIOMES: BiomeDef[] = [
  {
    key: 'meadow', name: 'Meadow', temperature: 0.55, humidity: 0.5, mapColor: 0x6fb04a, fogColor: 0xbfd8ee,
    skyTint: 0x7fb4ee, mood: 'meadow', weather: { clear: 6, rain: 2 }, levelBonus: 0, tags: [],
  },
];
