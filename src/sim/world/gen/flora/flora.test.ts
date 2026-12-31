import { beforeAll, describe, expect, it } from 'vitest';
import { CHUNK_SIZE, CHUNK_VOLUME, SEA_LEVEL, WORLD_HEIGHT } from '../../../../core/constants';
import { B, BLOCK_BY_ID } from '../../../../content/blocks';
import { BIOMES } from '../../biomes';
import { createWorldGenerator } from '../../generator';
import type { WorldGenerator } from '../../types';
import { biomeChunks, countGrowth, emptyCount, type BiomeChunk, type GrowthCount } from './sample';

const SEED = 1337;
const HANGING = new Set<number>([B.HANGING_MOSS, B.ICICLE]);
const UNDERWATER = new Set<number>([B.SEAWEED, B.CORAL_FAN]);
/** Plants with a stalk or a foot: they need something under them. */
const ROOTLESS = new Set<number>([B.VINES, B.HANGING_MOSS, B.ICICLE, B.LILY_PAD, B.SEAWEED, B.CORAL_FAN, B.TORCH, B.LADDER, B.DOOR_OPEN, B.RIFT_PORTAL, B.SIGN]);

/** What a traveller should be able to find in each land. */
const EXPECTED: Record<string, number[]> = {
  meadow: [B.OAK_LOG, B.BIRCH_LOG, B.TALL_GRASS, B.CLOVER, B.LAVENDER, B.DAWNCUP, B.FLOWER_RED, B.FLOWER_YELLOW, B.SUNLEAF, B.STONE, B.DEAD_LOG, B.FALLEN_LEAVES, B.TWIGS],
  forest: [B.OAK_LOG, B.BIRCH_LOG, B.DEAD_LOG, B.AUTUMN_LEAVES, B.BLOSSOM_LEAVES, B.FERN, B.FALLEN_LEAVES, B.TWIGS, B.MUSHROOM_RED, B.BERRY_BUSH, B.THORNBUSH, B.MOSSY_STONE, B.LAVENDER],
  pinewood: [B.PINE_LOG, B.PINE_LEAVES, B.DEAD_LOG, B.SLATE, B.TWIGS, B.PEBBLES, B.SMALL_ROCK, B.HEATHER, B.MUSHROOM_RED, B.BERRY_BUSH],
  tundra: [B.PINE_LOG, B.SNOWY_LEAVES, B.DEAD_LOG, B.HEATHER, B.SNOW_TUFT, B.FROSTCAP, B.ICICLE, B.PACKED_SNOW, B.STONE],
  alpine: [B.PINE_LOG, B.STONE, B.SLATE, B.LIMESTONE, B.PEBBLES, B.SMALL_ROCK, B.HEATHER, B.SNOW_TUFT],
  desert: [B.CACTUS, B.DEAD_BUSH, B.DRY_TUFT, B.THORNBUSH, B.SANDSTONE, B.BONES, B.BONE_BLOCK, B.DEAD_LOG],
  savanna: [B.OAK_LOG, B.BIRCH_LEAVES, B.DRY_TUFT, B.SUNSPIRE, B.THORNBUSH, B.SANDSTONE, B.DEAD_LOG, B.BONES],
  jungle: [B.JUNGLE_LOG, B.JUNGLE_LEAVES, B.OAK_LEAVES, B.VINES, B.BROADLEAF, B.FERN, B.PALM_LOG, B.MOSSY_STONE, B.DEAD_LOG, B.DAWNCUP],
  bog: [B.OAK_LOG, B.PINE_LOG, B.DEAD_LOG, B.VINES, B.HANGING_MOSS, B.CATTAIL, B.REEDS, B.LILY_PAD, B.MUSHROOM_RED, B.MOSSY_STONE],
  ashlands: [B.ASHEN_LOG, B.EMBER_VENT, B.EMBER_ROCK, B.BASALT, B.OBSIDIAN, B.BONES, B.FIREBLOOM, B.THORNBUSH, B.SMALL_ROCK],
  sporewood: [B.SHROOM_STEM, B.SHROOM_CAP_RED, B.SHROOM_CAP_BLUE, B.GLOWSHROOM, B.GLOW_MOSS, B.MOSSY_STONE, B.MUSHROOM_RED],
  shardlands: [B.CRYSTAL_BLUE, B.CRYSTAL_VIOLET, B.CRYSTAL_CLUSTER, B.SHARDSTONE, B.PEBBLES],
  ocean: [B.SEAWEED],
};

let gen: WorldGenerator;
let chunks: Map<string, BiomeChunk[]>;
let growth: Map<string, GrowthCount>;

beforeAll(() => {
  gen = createWorldGenerator(SEED);
  chunks = biomeChunks(gen, 16);
  growth = new Map();
  for (const [key, list] of chunks) {
    const n = emptyCount();
    for (const c of list) countGrowth(gen, c, n);
    growth.set(key, n);
  }
}, 120_000);

describe('biome dressing', () => {
  it('places its expected set of features in every land', () => {
    for (const b of BIOMES) {
      const seen = (growth.get(b.key) as GrowthCount).seen;
      expect((chunks.get(b.key) as BiomeChunk[]).length, b.key).toBeGreaterThanOrEqual(8);
      const missing = EXPECTED[b.key].filter((id) => !seen[id]).map((id) => BLOCK_BY_ID[id].key);
      expect(missing, b.key).toEqual([]);
    }
  });

  it('keeps the amount of growth sensible for rendering and the lands in proportion', () => {
    const per = (key: string): GrowthCount => {
      const n = growth.get(key) as GrowthCount;
      const k = (chunks.get(key) as BiomeChunk[]).length;
      return { ...n, leaves: n.leaves / k, wood: n.wood / k, small: n.small / k, other: n.other / k, total: n.total / k };
    };
    for (const b of BIOMES) {
      const n = per(b.key);
      console.log(
        `${b.key.padEnd(10)} blocks/chunk ${n.total.toFixed(0).padStart(5)}  leaves ${n.leaves.toFixed(0).padStart(5)}  wood ${n.wood.toFixed(0).padStart(4)}  small ${n.small.toFixed(0).padStart(4)}  rock and other ${n.other.toFixed(0).padStart(4)}`,
      );
      expect(n.total, b.key).toBeLessThan(4000);
      expect(n.leaves, b.key).toBeLessThan(2600);
      expect(n.small, b.key).toBeGreaterThan(8);
      expect(n.small, b.key).toBeLessThan(700);
    }
    expect(per('jungle').leaves).toBeGreaterThan(per('forest').leaves);
    expect(per('forest').leaves).toBeGreaterThan(per('meadow').leaves * 3);
    expect(per('desert').total).toBeLessThan(per('savanna').total);
  });

  it('leaves forests and jungles walkable', () => {
    for (const key of ['forest', 'pinewood', 'jungle', 'bog', 'sporewood']) {
      let open = 0;
      let land = 0;
      for (const c of chunks.get(key) as BiomeChunk[]) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
          for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const h = gen.surfaceHeight(c.cx * CHUNK_SIZE + lx, c.cz * CHUNK_SIZE + lz);
            if (h < SEA_LEVEL - 1) continue;
            land++;
            const col = lx | (lz << 5);
            if (!BLOCK_BY_ID[c.blocks[col | ((h + 1) << 10)]].solid && !BLOCK_BY_ID[c.blocks[col | ((h + 2) << 10)]].solid) open++;
          }
        }
      }
      expect(open / land, key).toBeGreaterThan(0.72);
    }
  });
});

describe('placement rules', () => {
  it('hangs moss and ice from solid blocks, floats pads on water, keeps sea plants under water and stands the rest on something', () => {
    let hanging = 0;
    let pads = 0;
    let sea = 0;
    const wrong: string[] = [];
    for (const [key, list] of chunks) {
      for (const c of list) {
        for (let i = 1024; i < CHUNK_VOLUME - 1024; i++) {
          const id = c.blocks[i];
          if (id === B.AIR || BLOCK_BY_ID[id].shape !== 'cross') continue;
          const above = c.blocks[i + 1024];
          const below = c.blocks[i - 1024];
          let ok = true;
          if (HANGING.has(id)) {
            hanging++;
            ok = BLOCK_BY_ID[above].shape === 'cube' && BLOCK_BY_ID[above].solid;
          } else if (id === B.LILY_PAD) {
            pads++;
            ok = below === B.WATER && (above === B.AIR || above === B.VINES) && i >> 10 === SEA_LEVEL;
          } else if (UNDERWATER.has(id)) {
            sea++;
            ok = above === B.WATER || above === B.SEAWEED || above === B.CORAL_FAN;
            ok = ok && below !== B.AIR && below !== B.WATER;
          } else if (!ROOTLESS.has(id)) {
            ok = BLOCK_BY_ID[below].shape === 'cube' || (id === B.REEDS && below === B.REEDS);
          }
          if (!ok) wrong.push(`${BLOCK_BY_ID[id].key} in ${key} between ${BLOCK_BY_ID[below].key} and ${BLOCK_BY_ID[above].key}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(hanging).toBeGreaterThan(50);
    expect(pads).toBeGreaterThan(50);
    expect(sea).toBeGreaterThan(200);
  });

  it('decorates caves everywhere but keeps glowing ones rare', () => {
    const count = new Uint32Array(256);
    let floors = 0;
    let glowing = 0;
    for (const list of chunks.values()) {
      for (const c of list) {
        for (let i = 10 << 10; i < 44 << 10; i++) {
          const id = c.blocks[i];
          count[id]++;
          const under = c.blocks[i - 1024];
          if (BLOCK_BY_ID[id].solid || BLOCK_BY_ID[id].liquid || under === B.AIR || BLOCK_BY_ID[under].shape !== 'cube') continue;
          floors++;
          if (BLOCK_BY_ID[id].emissive > 0) glowing++;
        }
      }
    }
    for (const id of [B.STALAGMITE, B.ICICLE, B.HANGING_MOSS, B.GLOW_MOSS, B.GLOWSHROOM, B.MUSHROOM_RED, B.CRYSTAL_CLUSTER, B.EMBER_VENT, B.PEBBLES]) {
      expect(count[id], BLOCK_BY_ID[id].key).toBeGreaterThan(0);
    }
    expect(glowing / floors).toBeGreaterThan(0.01);
    expect(glowing / floors).toBeLessThan(0.09);
  });

  it('keeps growth off roads and out of the rooms of buildings', () => {
    let roads = 0;
    const grown = new Set<number>();
    for (let id = 0; id < 256; id++) if (BLOCK_BY_ID[id].tags.includes('leaves')) grown.add(id);
    for (const id of [B.DEAD_LOG, B.MOSSY_STONE, B.CACTUS, B.SHROOM_STEM, B.CRYSTAL_BLUE, B.CRYSTAL_VIOLET]) grown.add(id);
    for (let cz = -6; cz < 6; cz++) {
      for (let cx = -6; cx < 6; cx++) {
        const blocks = gen.generateChunk(cx, cz);
        const x0 = cx * CHUNK_SIZE;
        const z0 = cz * CHUNK_SIZE;
        for (let col = 0; col < CHUNK_SIZE * CHUNK_SIZE; col++) {
          const x = x0 + (col & 31);
          const z = z0 + (col >> 5);
          const h = gen.surfaceHeight(x, z);
          if (blocks[col | (h << 10)] !== B.PATH) continue;
          // Settlements plant their own hedges beside their paths; the roads between them carry nothing.
          if (gen.poisInArea(x - 60, z - 60, x + 60, z + 60).some((p) => Math.hypot(p.x - x, p.z - z) <= p.radius + 2)) continue;
          roads++;
          for (let y = h + 1; y <= h + 4 && y < WORLD_HEIGHT; y++) {
            const id = blocks[col | (y << 10)];
            if (grown.has(id)) expect.fail(`${BLOCK_BY_ID[id].key} on the road at ${x},${y},${z}`);
          }
        }
      }
    }
    expect(roads).toBeGreaterThan(100);
  });
});
