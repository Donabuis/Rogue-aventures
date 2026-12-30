import type { BiomeDef } from './types';

/**
 * The biome list. Every zone ("land") has exactly one of these. World generation owns this file;
 * spawning, weather, music and UI read it through the content registry.
 *
 * `Bi` gives the index of each biome in BIOMES; the order below must not change without updating it.
 */
export const BIOMES: BiomeDef[] = [
  {
    key: 'meadow', name: 'Meadow', temperature: 0.55, humidity: 0.45, mapColor: 0x6fb04a, fogColor: 0xbfd8ee,
    skyTint: 0x7fb4ee, mood: 'meadow', weather: { clear: 7, rain: 2, fog: 1 }, levelBonus: 0,
    tags: ['temperate', 'open', 'gentle'],
  },
  {
    key: 'forest', name: 'Forest', temperature: 0.5, humidity: 0.6, mapColor: 0x3f8a3a, fogColor: 0xa9cdd0,
    skyTint: 0x74a8e0, mood: 'forest', weather: { clear: 5, rain: 3, fog: 2, storm: 1 }, levelBonus: 0,
    tags: ['temperate', 'wooded', 'gentle'],
  },
  {
    key: 'pinewood', name: 'Pinewood', temperature: 0.33, humidity: 0.5, mapColor: 0x2f6b45, fogColor: 0xb5c9d6,
    skyTint: 0x7aa6d6, mood: 'forest', weather: { clear: 5, rain: 2, fog: 2, snow: 1 }, levelBonus: 1,
    tags: ['cool', 'wooded', 'hilly', 'gentle'],
  },
  {
    key: 'tundra', name: 'Tundra', temperature: 0.1, humidity: 0.4, mapColor: 0xe6eef5, fogColor: 0xdfe9f2,
    skyTint: 0xa9c6e6, mood: 'snow', weather: { clear: 4, snow: 4, storm: 1, fog: 1 }, levelBonus: 2,
    tags: ['cold', 'snow', 'open'],
  },
  {
    key: 'alpine', name: 'Alpine Peaks', temperature: 0.2, humidity: 0.4, mapColor: 0xa0a6b0, fogColor: 0xcfdcea,
    skyTint: 0x8fb8ee, mood: 'snow', weather: { clear: 5, snow: 3, storm: 1, fog: 1 }, levelBonus: 3,
    tags: ['cold', 'snow', 'mountain'],
  },
  {
    key: 'desert', name: 'Desert', temperature: 0.92, humidity: 0.08, mapColor: 0xe6d49a, fogColor: 0xf0deb0,
    skyTint: 0x8cc0f0, mood: 'desert', weather: { clear: 9, sandstorm: 2 }, levelBonus: 2,
    tags: ['hot', 'dry', 'open'],
  },
  {
    key: 'savanna', name: 'Savanna', temperature: 0.78, humidity: 0.3, mapColor: 0xc9b458, fogColor: 0xe6d9a8,
    skyTint: 0x86b8ea, mood: 'desert', weather: { clear: 8, rain: 1, storm: 1 }, levelBonus: 1,
    tags: ['hot', 'dry', 'open', 'gentle'],
  },
  {
    key: 'jungle', name: 'Jungle', temperature: 0.85, humidity: 0.9, mapColor: 0x2f8a2f, fogColor: 0x9fcfa8,
    skyTint: 0x6fb0d8, mood: 'forest', weather: { clear: 3, rain: 5, storm: 2, fog: 1 }, levelBonus: 3,
    tags: ['hot', 'wet', 'wooded'],
  },
  {
    key: 'bog', name: 'Bog', temperature: 0.5, humidity: 0.95, mapColor: 0x5f7a3c, fogColor: 0x8a9a7a,
    skyTint: 0x7a9aa0, mood: 'swamp', weather: { clear: 2, rain: 4, fog: 5, storm: 1 }, levelBonus: 2,
    tags: ['temperate', 'wet', 'lowland'],
  },
  {
    key: 'ashlands', name: 'Ashlands', temperature: 1, humidity: 0.05, mapColor: 0x55525a, fogColor: 0x6a4a44,
    skyTint: 0x7a4a3a, mood: 'volcanic', weather: { clear: 4, ashfall: 5, storm: 1 }, levelBonus: 6,
    tags: ['hot', 'volcanic', 'lava', 'harsh'],
  },
  {
    key: 'sporewood', name: 'Sporewood', temperature: 0.55, humidity: 0.8, mapColor: 0x9a6fc0, fogColor: 0xa98ac8,
    skyTint: 0x8a78c8, mood: 'fey', weather: { clear: 4, fog: 5, rain: 2 }, levelBonus: 4,
    tags: ['temperate', 'wet', 'magical', 'wooded'],
  },
  {
    key: 'shardlands', name: 'Shardlands', temperature: 0.4, humidity: 0.2, mapColor: 0x5a4a8a, fogColor: 0x6a5aa8,
    skyTint: 0x5a4ab0, mood: 'crystal', weather: { clear: 6, storm: 3, fog: 1 }, levelBonus: 8,
    tags: ['cool', 'dry', 'magical', 'harsh'],
  },
  {
    key: 'ocean', name: 'Ocean', temperature: 0.5, humidity: 1, mapColor: 0x3d7fd9, fogColor: 0xb8d8f0,
    skyTint: 0x78b4f0, mood: 'ocean', weather: { clear: 6, rain: 2, storm: 2, fog: 1 }, levelBonus: 0,
    tags: ['water'],
  },
];

/** Index of each biome in BIOMES, for the typed-array hot paths of world generation. */
export const Bi = {
  MEADOW: 0, FOREST: 1, PINEWOOD: 2, TUNDRA: 3, ALPINE: 4, DESERT: 5, SAVANNA: 6, JUNGLE: 7, BOG: 8,
  ASHLANDS: 9, SPOREWOOD: 10, SHARDLANDS: 11, OCEAN: 12,
} as const;
