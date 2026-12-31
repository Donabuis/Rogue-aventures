import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, CHUNK_VOLUME, SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { Rng } from '../../../core/rng';
import { B, BLOCK_BY_ID, BLOCK_SOLID } from '../../../content/blocks';
import { BIOMES, Bi } from '../biomes';
import { ZONE_SIZE, createWorldGenerator, zoneAnchor } from '../generator';
import type { WorldGenerator } from '../types';

/** CPU time used by this test process, in milliseconds. Budgets use it so a busy machine does not fail them. */
const cpuMs = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

const SEEDS = [1337, 20240611, 77];
const GENTLE = ['meadow', 'forest', 'pinewood', 'savanna'];

/** Natural ground (and the roads painted onto it): what surfaceHeight is allowed to point at. */
const TERRAIN = new Uint8Array(256);
for (const id of [
  B.PATH, B.BEDROCK, B.STONE, B.DIRT, B.GRASS, B.SAND, B.GRAVEL, B.CLAY, B.SNOW, B.ICE, B.SANDSTONE, B.RED_SAND, B.MUD, B.ASH, B.BASALT,
  B.OBSIDIAN, B.MOSSY_STONE, B.LIMESTONE, B.SLATE, B.DRY_GRASS, B.LUSH_GRASS, B.FROST_GRASS, B.SPORETURF, B.SHARDSTONE,
  B.PACKED_SNOW, B.BOG_GRASS, B.EMBER_ROCK, B.COAL_ORE, B.COPPER_ORE, B.IRON_ORE, B.SILVER_ORE, B.GOLD_ORE, B.STARMETAL_ORE,
  B.AETHER_CRYSTAL, B.GEM_ORE, B.SUNSTONE_ORE, B.VOIDGLASS_ORE,
]) {
  TERRAIN[id] = 1;
}
/** What boulders, outcrops, hoodoos and ice hummocks are made of: rock that may stand on the natural surface. */
const OUTCROP = new Uint8Array(256);
for (const id of [
  B.STONE, B.MOSSY_STONE, B.SLATE, B.LIMESTONE, B.SANDSTONE, B.RED_SAND, B.BASALT, B.OBSIDIAN, B.EMBER_ROCK, B.SHARDSTONE, B.ICE, B.PACKED_SNOW,
]) {
  OUTCROP[id] = 1;
}
const LEAFY = new Uint8Array(256);
for (const d of BLOCK_BY_ID) if (d.tags.includes('leaves')) LEAFY[d.id] = 1;

const at = (blocks: Uint8Array, x: number, y: number, z: number): number => blocks[x | (z << 5) | (y << 10)];
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** Chunk coordinates spread over many zones, so every kind of terrain is exercised. */
function scatteredChunks(count: number, seed: number): Array<[number, number]> {
  const rng = new Rng(seed);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) out.push([rng.int(-150, 150), rng.int(-150, 150)]);
  return out;
}

describe('biome table', () => {
  it('lists at least 13 complete, distinct biomes in the order Bi expects', () => {
    expect(BIOMES.length).toBeGreaterThanOrEqual(13);
    expect(new Set(BIOMES.map((b) => b.key)).size).toBe(BIOMES.length);
    for (const [name, index] of Object.entries(Bi)) expect(BIOMES[index].key).toBe(name.toLowerCase());
    for (const b of BIOMES) {
      expect(b.name.length).toBeGreaterThan(0);
      expect(b.temperature).toBeGreaterThanOrEqual(0);
      expect(b.temperature).toBeLessThanOrEqual(1);
      expect(b.humidity).toBeGreaterThanOrEqual(0);
      expect(b.humidity).toBeLessThanOrEqual(1);
      expect(Object.keys(b.weather).length).toBeGreaterThan(0);
      expect(b.mood.length).toBeGreaterThan(0);
      expect(b.tags.length).toBeGreaterThan(0);
    }
    const bonus = (key: string): number => BIOMES.find((b) => b.key === key)?.levelBonus ?? -1;
    expect(bonus('ashlands')).toBe(6);
    expect(bonus('sporewood')).toBe(4);
    expect(bonus('shardlands')).toBe(8);
  });
});

describe('determinism', () => {
  it('gives byte-identical chunks regardless of generation order, and different worlds for different seeds', () => {
    const coords: Array<[number, number]> = [[0, 0], [1, 0], [0, 1], [-1, -1], [7, -3], [40, 22], [-63, 15], [100, -100], [13, 13]];
    const a = createWorldGenerator(4242);
    const forward = coords.map(([cx, cz]) => a.generateChunk(cx, cz));
    const b = createWorldGenerator(4242);
    b.findSpawn();
    b.surfaceHeight(900, -3000);
    b.zoneAt(-5000, 5000);
    const backward = [...coords].reverse().map(([cx, cz]) => b.generateChunk(cx, cz)).reverse();
    for (let i = 0; i < coords.length; i++) {
      expect(forward[i].length).toBe(CHUNK_VOLUME);
      expect(same(forward[i], backward[i])).toBe(true);
    }
    expect(same(a.generateChunk(7, -3), forward[4])).toBe(true);
    const other = createWorldGenerator(4243);
    expect(same(other.generateChunk(0, 0), forward[0])).toBe(false);
    expect(other.zoneAt(3000, 3000).name === a.zoneAt(3000, 3000).name && other.surfaceHeight(3000, 3000) === a.surfaceHeight(3000, 3000)).toBe(false);
  });
});

describe('chunk borders', () => {
  it('continues trees, caves and terrain across independently generated neighbours', () => {
    // If a feature were cut off at chunk edges, a block of it on the last column of one chunk would
    // rarely have a partner on the first column of the next. Compare that rate with the same
    // measurement one column pair further in, where no border is involved.
    let leafEdge = 0, leafEdgePair = 0, leafInner = 0, leafInnerPair = 0;
    let caveEdge = 0, caveEdgePair = 0, caveInner = 0, caveInnerPair = 0;
    let worstStep = 0;
    for (const seed of SEEDS) {
      for (const [cx, cz] of scatteredChunks(36, seed + 5)) {
        const west = createWorldGenerator(seed).generateChunk(cx, cz);
        const gen = createWorldGenerator(seed);
        const east = gen.generateChunk(cx + 1, cz);
        for (let z = 0; z < CHUNK_SIZE; z++) {
          const hw = gen.surfaceHeight(cx * CHUNK_SIZE + 31, cz * CHUNK_SIZE + z);
          const he = gen.surfaceHeight(cx * CHUNK_SIZE + 32, cz * CHUNK_SIZE + z);
          worstStep = Math.max(worstStep, Math.abs(hw - he));
          for (let y = 1; y < WORLD_HEIGHT; y++) {
            const edge = at(west, 31, y, z);
            const inner = at(west, 30, y, z);
            if (LEAFY[edge]) {
              leafEdge++;
              if (LEAFY[at(east, 0, y, z)]) leafEdgePair++;
            }
            if (LEAFY[inner]) {
              leafInner++;
              if (LEAFY[edge]) leafInnerPair++;
            }
            if (y < Math.min(hw, he) - 6 && y >= 10) {
              if (edge === B.AIR) {
                caveEdge++;
                if (at(east, 0, y, z) === B.AIR) caveEdgePair++;
              }
              if (inner === B.AIR) {
                caveInner++;
                if (edge === B.AIR) caveInnerPair++;
              }
            }
          }
        }
      }
    }
    expect(leafEdge).toBeGreaterThan(500);
    expect(caveEdge).toBeGreaterThan(200);
    expect(leafEdgePair / leafEdge).toBeGreaterThan(leafInnerPair / leafInner - 0.06);
    expect(caveEdgePair / caveEdge).toBeGreaterThan(caveInnerPair / caveInner - 0.06);
    // Terraces and mesas make real cliffs, but a seam between chunks would show up as far larger steps.
    expect(worstStep).toBeLessThanOrEqual(14);
  });

  it('reports the surface height that generated chunks actually have', () => {
    let checked = 0;
    let built = 0;
    let caveOpenings = 0;
    let outcrops = 0;
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      const rng = new Rng(seed);
      const cache = new Map<string, Uint8Array>();
      for (let i = 0; i < 200; i++) {
        const x = rng.int(-6000, 6000);
        const z = rng.int(-6000, 6000);
        const cx = Math.floor(x / CHUNK_SIZE);
        const cz = Math.floor(z / CHUNK_SIZE);
        let blocks = cache.get(`${cx},${cz}`);
        if (!blocks) cache.set(`${cx},${cz}`, (blocks = gen.generateChunk(cx, cz)));
        const lx = x - cx * CHUNK_SIZE;
        const lz = z - cz * CHUNK_SIZE;
        const h = gen.surfaceHeight(x, z);
        expect(h).toBeGreaterThanOrEqual(1);
        expect(h).toBeLessThanOrEqual(WORLD_HEIGHT - 2);
        // Columns inside a structure's footprint are judged by the structure tests, not as natural ground.
        if (gen.poisInArea(x - 60, z - 60, x + 60, z + 60).some((p) => Math.hypot(p.x - x, p.z - z) <= p.radius + 2)) {
          built++;
          continue;
        }
        const surface = at(blocks, lx, h, lz);
        // Nothing natural lies above the reported surface, except the odd low outcrop of rock or ice...
        let rocky = false;
        for (let y = h + 1; y < WORLD_HEIGHT; y++) {
          const id = at(blocks, lx, y, lz);
          if (!TERRAIN[id]) continue;
          expect(OUTCROP[id], `${BLOCK_BY_ID[id].key} above the surface`).toBe(1);
          expect(y - h).toBeLessThanOrEqual(10);
          rocky = true;
        }
        if (rocky) outcrops++;
        // ...and the surface block itself is ground, unless a cave mouth has eaten it.
        if (!TERRAIN[surface]) {
          expect(BLOCK_SOLID[surface]).toBe(0);
          caveOpenings++;
        }
        if (h < SEA_LEVEL - 1) expect([B.WATER, B.LAVA, B.SEAWEED, B.CORAL, B.CORAL_FAN]).toContain(at(blocks, lx, h + 1, lz));
        checked++;
      }
    }
    expect(checked + built).toBe(600);
    expect(built).toBeLessThan(90);
    expect(caveOpenings).toBeLessThan(40);
    expect(outcrops).toBeLessThan(24);
  });
});

describe('performance', () => {
  it('generates a chunk in well under a frame budget', () => {
    const gen = createWorldGenerator(1337);
    const coords = scatteredChunks(64, 99);
    gen.generateChunk(0, 0);
    const t0 = cpuMs();
    for (const [cx, cz] of coords) gen.generateChunk(cx, cz);
    const avg = (cpuMs() - t0) / coords.length;
    console.log(`generateChunk: ${avg.toFixed(2)} ms average over ${coords.length} chunks (target 30 ms)`);
    expect(avg).toBeLessThan(70);

    const t1 = cpuMs();
    let sum = 0;
    for (let i = 0; i < 20000; i++) sum += gen.surfaceHeight(i * 7 - 70000, i * 3) + gen.zoneAt(i * 7 - 70000, i * 3).level;
    const each = ((cpuMs() - t1) / 20000) * 1000;
    console.log(`surfaceHeight + zoneAt: ${each.toFixed(2)} us per column`);
    expect(sum).toBeGreaterThan(0);
    expect(each).toBeLessThan(100);
  });
});

describe('world sanity', () => {
  it('has every biome near the origin, a sensible land fraction and bounded heights', () => {
    const seedsWithBiome = new Map<string, number>();
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      const found = new Set<string>();
      const reach = Math.ceil(5000 / ZONE_SIZE) + 1;
      for (let cz = -reach; cz <= reach; cz++) {
        for (let cx = -reach; cx <= reach; cx++) {
          const zone = gen.zoneById(`z:${cx}:${cz}`);
          if (zone && Math.hypot(zone.center.x, zone.center.z) <= 5000 && gen.biomeAt(zone.center.x, zone.center.z) === zone.biome) found.add(zone.biome);
        }
      }
      for (const key of found) seedsWithBiome.set(key, (seedsWithBiome.get(key) ?? 0) + 1);

      let land = 0;
      let total = 0;
      let highest = 0;
      for (let z = -5000; z <= 5000; z += 41) {
        for (let x = -5000; x <= 5000; x += 41) {
          const h = gen.surfaceHeight(x, z);
          expect(h).toBeGreaterThanOrEqual(1);
          expect(h).toBeLessThanOrEqual(WORLD_HEIGHT - 2);
          if (h >= SEA_LEVEL - 1) land++;
          if (h > highest) highest = h;
          total++;
        }
      }
      console.log(`seed ${seed}: land ${((land / total) * 100).toFixed(1)}%, highest ${highest}, biomes ${[...found].sort().join(' ')}`);
      expect(land / total).toBeGreaterThan(0.5);
      expect(land / total).toBeLessThan(0.88);
    }
    for (const b of BIOMES) expect(seedsWithBiome.get(b.key) ?? 0, `biome ${b.key}`).toBeGreaterThanOrEqual(2);
  });

  it('builds mountains that reach y 170 in alpine lands', () => {
    let highest = 0;
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      for (let cz = -12; cz <= 12; cz++) {
        for (let cx = -12; cx <= 12; cx++) {
          const zone = gen.zoneById(`z:${cx}:${cz}`);
          if (!zone || zone.biome !== 'alpine') continue;
          for (let dz = -150; dz <= 150; dz += 10) {
            for (let dx = -150; dx <= 150; dx += 10) highest = Math.max(highest, gen.surfaceHeight(zone.center.x + dx, zone.center.z + dz));
          }
        }
      }
    }
    expect(highest).toBeGreaterThanOrEqual(170);
  });

  it('fills chunks with bedrock, ores, caves and flora that obey the rules', () => {
    const count = new Uint32Array(256);
    let missingBedrock = 0;
    let leaks = 0;
    let misplacedOre = 0;
    let trunksInLiquid = 0;
    for (const seed of SEEDS) {
      const gen = createWorldGenerator(seed);
      for (const [cx, cz] of scatteredChunks(40, seed)) {
        const blocks = gen.generateChunk(cx, cz);
        const ashlands = nearBiome(gen, cx, cz, 'ashlands');
        const shardlands = nearBiome(gen, cx, cz, 'shardlands');
        for (let z = 0; z < CHUNK_SIZE; z++) {
          for (let x = 0; x < CHUNK_SIZE; x++) {
            if (at(blocks, x, 0, z) !== B.BEDROCK || at(blocks, x, WORLD_HEIGHT - 1, z) !== B.AIR) missingBedrock++;
            for (let y = 1; y < WORLD_HEIGHT - 1; y++) {
              const id = at(blocks, x, y, z);
              count[id]++;
              if (id === B.AIR) continue;
              if (id === B.WATER || (id === B.LAVA && y >= 10)) {
                // Liquid is always contained: caves keep a roof and walls around it.
                if (
                  at(blocks, x, y - 1, z) === B.AIR ||
                  (x > 0 && at(blocks, x - 1, y, z) === B.AIR) ||
                  (x < 31 && at(blocks, x + 1, y, z) === B.AIR) ||
                  (z > 0 && at(blocks, x, y, z - 1) === B.AIR) ||
                  (z < 31 && at(blocks, x, y, z + 1) === B.AIR)
                ) {
                  leaks++;
                }
              } else if ((id === B.SUNSTONE_ORE && !ashlands) || (id === B.VOIDGLASS_ORE && !shardlands)) {
                misplacedOre++;
              } else if (BLOCK_BY_ID[id].tags.includes('wood') && id !== B.SHROOM_CAP_RED && id !== B.SHROOM_CAP_BLUE) {
                const below = at(blocks, x, y - 1, z);
                if (below === B.WATER || below === B.LAVA) trunksInLiquid++;
              }
            }
          }
        }
      }
    }
    expect(missingBedrock).toBe(0);
    expect(leaks).toBe(0);
    expect(misplacedOre).toBe(0);
    expect(trunksInLiquid).toBe(0);
    for (const id of [
      B.COAL_ORE, B.COPPER_ORE, B.IRON_ORE, B.SILVER_ORE, B.GOLD_ORE, B.GEM_ORE, B.STARMETAL_ORE, B.GLOWSHROOM, B.AETHER_CRYSTAL,
      B.CRYSTAL_BLUE, B.SLATE, B.LIMESTONE, B.LAVA, B.WATER, B.TALL_GRASS, B.OAK_LOG, B.PINE_LOG, B.CORAL, B.PALM_LOG,
    ]) {
      expect(count[id], BLOCK_BY_ID[id].key).toBeGreaterThan(0);
    }
    expect(count[B.COAL_ORE]).toBeGreaterThan(count[B.GOLD_ORE]);
    expect(count[B.GOLD_ORE]).toBeGreaterThan(count[B.GEM_ORE]);
  });

  it('dresses each biome with its own blocks', () => {
    const expected: Record<string, number[]> = {
      meadow: [B.GRASS, B.TALL_GRASS, B.SUNLEAF], forest: [B.OAK_LOG, B.BIRCH_LOG, B.FERN], pinewood: [B.PINE_LOG, B.PINE_LEAVES],
      tundra: [B.SNOW, B.SNOWY_LEAVES, B.ICE], alpine: [B.SNOW, B.SLATE, B.LIMESTONE], desert: [B.SAND, B.SANDSTONE, B.RED_SAND, B.CACTUS],
      savanna: [B.DRY_GRASS, B.DRY_TUFT, B.BIRCH_LEAVES], jungle: [B.LUSH_GRASS, B.JUNGLE_LOG, B.VINES, B.BROADLEAF],
      bog: [B.MUD, B.BOG_GRASS, B.REEDS, B.DEAD_LOG], ashlands: [B.BASALT, B.ASH, B.LAVA, B.EMBER_ROCK, B.ASHEN_LOG, B.FIREBLOOM, B.SUNSTONE_ORE],
      sporewood: [B.SPORETURF, B.SHROOM_STEM, B.SHROOM_CAP_RED, B.SHROOM_CAP_BLUE, B.GLOWSHROOM, B.SPORE_BLOOM],
      shardlands: [B.SHARDSTONE, B.CRYSTAL_VIOLET, B.CRYSTAL_BLUE, B.VOIDGLASS_ORE], ocean: [B.WATER, B.SAND, B.SEAWEED],
    };
    const gen = createWorldGenerator(SEEDS[0]);
    const zones = new Map<string, { x: number; z: number }[]>();
    for (let cz = -14; cz <= 14; cz++) {
      for (let cx = -14; cx <= 14; cx++) {
        const zone = gen.zoneById(`z:${cx}:${cz}`);
        if (!zone) continue;
        const list = zones.get(zone.biome) ?? [];
        if (list.length < 3) list.push(zone.center);
        zones.set(zone.biome, list);
      }
    }
    for (const b of BIOMES) {
      const seen = new Uint8Array(256);
      for (const c of zones.get(b.key) ?? []) {
        for (const [dx, dz] of [[100, 0], [-100, 30], [0, 110], [30, -100], [70, 70], [-70, -70], [130, -40], [-40, 130]]) {
          const blocks = gen.generateChunk(Math.floor((c.x + dx) / CHUNK_SIZE), Math.floor((c.z + dz) / CHUNK_SIZE));
          for (let i = 0; i < blocks.length; i++) seen[blocks[i]] = 1;
        }
      }
      for (const id of expected[b.key] ?? []) expect(seen[id], `${b.key} should contain ${BLOCK_BY_ID[id].key}`).toBe(1);
    }
  });
});

function nearBiome(gen: WorldGenerator, cx: number, cz: number, key: string): boolean {
  for (let dz = -8; dz <= CHUNK_SIZE + 8; dz += 8) {
    for (let dx = -8; dx <= CHUNK_SIZE + 8; dx += 8) if (gen.biomeAt(cx * CHUNK_SIZE + dx, cz * CHUNK_SIZE + dz) === key) return true;
  }
  return false;
}

describe('zones', () => {
  it('round-trips between zoneAt and zoneById and matches biomeAt', () => {
    const gen = createWorldGenerator(SEEDS[1]);
    const rng = new Rng(5);
    for (let i = 0; i < 400; i++) {
      const x = rng.range(-20000, 20000);
      const z = rng.range(-20000, 20000);
      const zone = gen.zoneAt(x, z);
      expect(zone.id).toMatch(/^z:-?\d+:-?\d+$/);
      expect(gen.zoneById(zone.id)).toEqual(zone);
      expect(gen.biomeAt(x, z)).toBe(zone.biome);
      expect(BIOMES.some((b) => b.key === zone.biome)).toBe(true);
      expect(zone.name.length).toBeGreaterThan(3);
      expect(Math.hypot(zone.center.x - x, zone.center.z - z)).toBeLessThan(ZONE_SIZE * 1.6);
      // The centre of a zone is inside that zone.
      expect(gen.zoneAt(zone.center.x, zone.center.z).id).toBe(zone.id);
    }
    for (const bad of ['', 'z:1', 'z:a:b', 'zone:1:2', 'z:1:2:3', 'z:1.5:2', 'z:99999999999:0']) expect(gen.zoneById(bad)).toBeUndefined();
    expect(createWorldGenerator(SEEDS[1]).zoneAt(1234, -4321)).toEqual(gen.zoneAt(1234, -4321));
  });

  it('starts in a safe level 1 meadow ringed by gentle lands, with levels rising outwards', () => {
    for (const seed of [...SEEDS, 1, 2, 3, 4, 5]) {
      const gen = createWorldGenerator(seed);
      const origin = gen.zoneAt(0, 0);
      expect(origin).toMatchObject({ id: 'z:0:0', biome: 'meadow', level: 1, safe: true });
      for (let cz = -1; cz <= 1; cz++) {
        for (let cx = -1; cx <= 1; cx++) {
          const zone = gen.zoneById(`z:${cx}:${cz}`);
          expect(zone).toBeDefined();
          if (!zone || (cx === 0 && cz === 0)) continue;
          expect(GENTLE).toContain(zone.biome);
          expect(zone.safe).toBe(false);
        }
      }
      const ringLevel = (ring: number): number => {
        let sum = 0;
        let n = 0;
        for (let c = -ring; c <= ring; c++) {
          for (const [cx, cz] of [[c, -ring], [c, ring], [-ring, c], [ring, c]]) {
            const zone = gen.zoneById(`z:${cx}:${cz}`);
            if (!zone) continue;
            const bonus = BIOMES.find((b) => b.key === zone.biome)?.levelBonus ?? 0;
            expect(zone.level).toBe(Math.max(1, 1 + Math.round(2.5 * Math.hypot(cx + (cz & 1) * 0.5, cz)) + bonus));
            sum += zone.level;
            n++;
          }
        }
        return sum / n;
      };
      expect(ringLevel(1)).toBeGreaterThan(1);
      expect(ringLevel(3)).toBeGreaterThan(ringLevel(1));
      expect(ringLevel(6)).toBeGreaterThan(ringLevel(3));
      expect(ringLevel(12)).toBeGreaterThan(ringLevel(6));
    }
  });

  it('names lands deterministically and with variety', () => {
    const gen = createWorldGenerator(SEEDS[0]);
    const names = new Set<string>();
    for (let cz = -10; cz <= 10; cz++) {
      for (let cx = -10; cx <= 10; cx++) {
        const name = gen.zoneById(`z:${cx}:${cz}`)?.name ?? '';
        expect(name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
        names.add(name);
      }
    }
    expect(names.size).toBeGreaterThan(400);
    expect(createWorldGenerator(SEEDS[0]).zoneById('z:4:-7')?.name).toBe(gen.zoneById('z:4:-7')?.name);
  });

  it('keeps level, dry, open ground at every land zone anchor', () => {
    const gen = createWorldGenerator(SEEDS[2]);
    let land = 0;
    for (let cz = -6; cz <= 6; cz++) {
      for (let cx = -6; cx <= 6; cx++) {
        const zone = gen.zoneById(`z:${cx}:${cz}`);
        if (!zone) continue;
        const anchor = zoneAnchor(gen, zone);
        expect(anchor.x).toBe(zone.center.x);
        expect(anchor.z).toBe(zone.center.z);
        if (zone.biome === 'ocean') {
          expect(anchor.y).toBeGreaterThanOrEqual(SEA_LEVEL);
          continue;
        }
        land++;
        expect(anchor.y).toBeGreaterThan(SEA_LEVEL);
        for (let dz = -30; dz <= 30; dz += 6) {
          for (let dx = -30; dx <= 30; dx += 6) {
            if (Math.hypot(dx, dz) > 30) continue;
            const h = gen.surfaceHeight(anchor.x + dx, anchor.z + dz);
            expect(Math.abs(h + 1 - anchor.y)).toBeLessThanOrEqual(2);
          }
        }
      }
    }
    expect(land).toBeGreaterThan(80);
  });
});

describe('spawn', () => {
  it('is a dry, flat, open place to stand near the origin', () => {
    for (const seed of [...SEEDS, 11, 12, 13, 14, 15, 16]) {
      const gen = createWorldGenerator(seed);
      const spawn = gen.findSpawn();
      expect(spawn).toEqual(gen.findSpawn());
      const anchor = zoneAnchor(gen, gen.zoneAt(0, 0));
      expect(Math.hypot(spawn.x - anchor.x, spawn.z - anchor.z)).toBeLessThanOrEqual(41);
      expect(Math.hypot(spawn.x, spawn.z)).toBeLessThan(60);
      const x = Math.floor(spawn.x);
      const z = Math.floor(spawn.z);
      const blocks = gen.generateChunk(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE));
      const lx = x & 31;
      const lz = z & 31;
      expect(spawn.y).toBeGreaterThan(SEA_LEVEL);
      expect(BLOCK_SOLID[at(blocks, lx, spawn.y - 1, lz)]).toBe(1);
      for (let y = spawn.y; y < WORLD_HEIGHT; y++) expect(at(blocks, lx, y, lz)).toBe(B.AIR);
      for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3], [8, 8], [-8, 8], [12, 0], [0, -12]]) {
        expect(Math.abs(gen.surfaceHeight(x + dx, z + dz) + 1 - spawn.y)).toBeLessThanOrEqual(1);
      }
    }
  });
});
