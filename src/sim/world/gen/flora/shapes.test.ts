import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, CHUNK_VOLUME } from '../../../../core/constants';
import { hash2, hash32 } from '../../../../core/rng';
import { B } from '../../../../content/blocks';
import { Canvas } from './canvas';
import {
  FEATURE_REACH, F_BONES, F_BOULDER, F_BUSH, F_CRYSTAL_ROCK, F_EMBERS, F_GLOW_PATCH, F_HOODOO, F_ICE, F_LOG, F_PILLARS, F_STUMP, F_THICKET,
  FeatureArt, type FeaturePlan,
} from './features';
import {
  ANCIENT, MATURE, REACH, T_BIRCH, T_CACTUS, T_CHARRED, T_CYPRESS, T_JUNGLE, T_OAK, T_PALM, T_PINE, T_SAVANNA, T_SHROOM, T_SNAG, T_SPIRE,
  T_WILLOW, TreeArt, YOUNG, type TreePlan,
} from './trees';

const BASE = 40;
/** Uneven ground with a pond in it, defined everywhere so any window onto it shows the same land. */
const heightAt = (x: number, z: number): number => BASE + Math.round(Math.sin(x * 0.4) + Math.cos(z * 0.35)) + (hash2(5, x >> 2, z >> 2) % 3 === 0 ? 1 : 0);
const pond = (x: number, z: number): boolean => Math.hypot(x - 20, z - 9) < 3;

/** A chunk-sized window whose corner may lie anywhere, holding only the synthetic ground. */
function land(x0: number, z0: number): Uint8Array {
  const blocks = new Uint8Array(CHUNK_VOLUME);
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const h = heightAt(x0 + lx, z0 + lz);
      const wet = pond(x0 + lx, z0 + lz);
      for (let y = 0; y <= h; y++) blocks[lx | (lz << 5) | (y << 10)] = wet && y > h - 3 ? B.WATER : B.DIRT;
    }
  }
  return blocks;
}

/** Windows that cut the shape at x = z = 16 along every side and corner, and one that holds it whole. */
const WINDOWS: Array<[number, number]> = [[-16, -16], [0, 0], [16, 16], [-16, 0], [0, 16], [16, -16], [13, 0], [0, -14]];

/** Draws one shape through every window and fails if two windows disagree about any column they share. Returns the whole shape. */
function drawEverywhere(draw: (c: Canvas) => void, label: string): Map<string, number> {
  const union = new Map<number, Uint8Array>();
  const out = new Map<string, number>();
  for (const [x0, z0] of WINDOWS) {
    const canvas = new Canvas();
    const blocks = land(x0, z0);
    canvas.begin(blocks, x0, z0);
    draw(canvas);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = x0 + lx;
        const z = z0 + lz;
        const key = (x + 512) * 4096 + z + 512;
        const column = new Uint8Array(64);
        for (let i = 0; i < 64; i++) column[i] = blocks[lx | (lz << 5) | ((BASE - 8 + i) << 10)];
        const known = union.get(key);
        if (!known) {
          union.set(key, column);
          const h = heightAt(x, z);
          for (let i = 0; i < 64; i++) {
            const y = BASE - 8 + i;
            const natural = y <= h ? (pond(x, z) && y > h - 3 ? B.WATER : B.DIRT) : B.AIR;
            if (y <= h && column[i] !== natural) throw new Error(`${label}: replaced ground at ${x},${y},${z}`);
            if (y > h && column[i] !== B.AIR) out.set(`${x},${y},${z}`, column[i]);
          }
        } else {
          for (let i = 0; i < 64; i++) if (known[i] !== column[i]) throw new Error(`${label}: windows disagree at ${x},${BASE - 8 + i},${z}`);
        }
      }
    }
  }
  return out;
}

const SPECIES: Array<[string, number, number, number]> = [
  ['oak', T_OAK, B.OAK_LOG, B.OAK_LEAVES], ['birch', T_BIRCH, B.BIRCH_LOG, B.BIRCH_LEAVES], ['pine', T_PINE, B.PINE_LOG, B.SNOWY_LEAVES],
  ['palm', T_PALM, B.PALM_LOG, B.PALM_LEAVES], ['jungle', T_JUNGLE, B.JUNGLE_LOG, B.JUNGLE_LEAVES], ['savanna', T_SAVANNA, B.OAK_LOG, B.BIRCH_LEAVES],
  ['willow', T_WILLOW, B.OAK_LOG, B.OAK_LEAVES], ['cypress', T_CYPRESS, B.PINE_LOG, B.PINE_LEAVES], ['snag', T_SNAG, B.DEAD_LOG, B.OAK_LEAVES],
  ['charred', T_CHARRED, B.ASHEN_LOG, B.OAK_LEAVES], ['shroom', T_SHROOM, B.OAK_LOG, B.OAK_LEAVES],
  ['spire', T_SPIRE, B.CRYSTAL_VIOLET, B.CRYSTAL_BLUE], ['cactus', T_CACTUS, B.OAK_LOG, B.OAK_LEAVES],
];

const reachOf = (shape: Map<string, number>): number => {
  let r = 0;
  for (const k of shape.keys()) {
    const [x, , z] = k.split(',').map(Number);
    r = Math.max(r, Math.abs(x - 16), Math.abs(z - 16));
  }
  return r;
};

describe('tree templates', () => {
  it.each(SPECIES)('%s: seamless, within reach, leaves the ground alone and differs from tree to tree', (name, species, log, leaf) => {
    const heights = [0, 0, 0];
    for (const size of [YOUNG, MATURE, ANCIENT]) {
      const shapes = new Set<string>();
      for (let k = 0; k < 10; k++) {
        const plan: TreePlan = {
          species, size, x: 16, base: heightAt(16, 16), z: 16, log, leaf, leaf2: B.AUTUMN_LEAVES, blend: 0.3, frosty: true, seed: hash32(k * 977 + species),
        };
        const shape = drawEverywhere((c) => new TreeArt(c).draw(plan), `${name} size ${size} seed ${k}`);
        expect(shape.size).toBeGreaterThan(0);
        expect(reachOf(shape), `${name} size ${size} seed ${k}`).toBeLessThanOrEqual(REACH[size]);
        shapes.add([...shape.keys()].sort().join(' '));
        for (const key of shape.keys()) heights[size] += Math.max(0, Number(key.split(',')[1]) - BASE) / shape.size / 10;
      }
      expect(shapes.size, `${name} size ${size}`).toBeGreaterThan(size === YOUNG ? 3 : 8);
    }
    expect(heights[YOUNG]).toBeLessThan(heights[MATURE]);
    expect(heights[MATURE]).toBeLessThan(heights[ANCIENT]);
  });
});

const FEATURES: Array<[string, number, number, number, number]> = [
  ['boulder', F_BOULDER, B.STONE, B.MOSSY_STONE, B.FERN], ['log', F_LOG, B.DEAD_LOG, 0, B.CLOVER], ['stump', F_STUMP, B.OAK_LOG, 0, B.MUSHROOM_RED],
  ['bush', F_BUSH, B.OAK_LEAVES, 0, B.BERRY_BUSH], ['thicket', F_THICKET, B.DEAD_LOG, 0, B.THORNBUSH], ['bones', F_BONES, 0, 0, 0],
  ['ice', F_ICE, 0, 0, 0], ['pillars', F_PILLARS, B.BASALT, B.OBSIDIAN, 0], ['hoodoo', F_HOODOO, B.SANDSTONE, B.RED_SAND, 0],
  ['crystal rock', F_CRYSTAL_ROCK, B.SHARDSTONE, B.CRYSTAL_BLUE, 0], ['embers', F_EMBERS, 0, 0, 0], ['glow patch', F_GLOW_PATCH, B.GLOW_MOSS, B.GLOWSHROOM, 0],
];

describe('ground features', () => {
  it.each(FEATURES)('%s: seamless, within reach and never a lone cube', (name, kind, main, alt, growth) => {
    for (let size = 0; size < 3; size++) {
      for (let k = 0; k < 16; k++) {
        const plan: FeaturePlan = { kind, size, x: 16, base: heightAt(16, 16), z: 16, main, alt, growth, seed: hash32(k * 613 + kind) };
        const shape = drawEverywhere((c) => new FeatureArt(c, heightAt).draw(plan), `${name} size ${size} seed ${k}`);
        expect(shape.size, `${name} size ${size} seed ${k}`).toBeGreaterThan(kind === F_STUMP ? 0 : 1);
        expect(reachOf(shape), `${name} size ${size} seed ${k}`).toBeLessThanOrEqual(FEATURE_REACH);
      }
    }
  });
});
