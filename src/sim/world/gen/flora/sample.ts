import { CHUNK_SIZE, WORLD_HEIGHT } from '../../../../core/constants';
import { B, BLOCK_BY_ID } from '../../../../content/blocks';
import { BIOMES } from '../../biomes';
import type { WorldGenerator } from '../../types';

/** Test support: picks chunks that lie wholly inside one biome and clear of structures, and counts what grows in them. */

export interface BiomeChunk {
  cx: number;
  cz: number;
  blocks: Uint8Array;
}

const OFFSETS: Array<[number, number]> = [
  [96, 0], [-96, 32], [0, 128], [32, -128], [96, 96], [-96, -96], [160, -32], [-32, 160], [-160, 0], [0, -96], [128, 64], [-64, -160],
];

/** Up to `perBiome` chunks of every biome near the origin of the given world. */
export function biomeChunks(gen: WorldGenerator, perBiome: number): Map<string, BiomeChunk[]> {
  const out = new Map<string, BiomeChunk[]>();
  for (const b of BIOMES) out.set(b.key, []);
  for (let ring = 0; ring <= 16; ring++) {
    for (let zz = -ring; zz <= ring; zz++) {
      for (let zx = -ring; zx <= ring; zx++) {
        if (Math.max(Math.abs(zx), Math.abs(zz)) !== ring) continue;
        const zone = gen.zoneById(`z:${zx}:${zz}`);
        if (!zone) continue;
        const list = out.get(zone.biome) as BiomeChunk[];
        for (const [dx, dz] of OFFSETS) {
          if (list.length >= perBiome) break;
          const cx = Math.floor((zone.center.x + dx) / CHUNK_SIZE);
          const cz = Math.floor((zone.center.z + dz) / CHUNK_SIZE);
          const x0 = cx * CHUNK_SIZE;
          const z0 = cz * CHUNK_SIZE;
          let inside = true;
          for (const [px, pz] of [[0, 0], [31, 0], [0, 31], [31, 31], [16, 16]]) if (gen.biomeAt(x0 + px, z0 + pz) !== zone.biome) inside = false;
          if (!inside || list.some((c) => c.cx === cx && c.cz === cz)) continue;
          if (gen.poisInArea(x0 - 48, z0 - 48, x0 + 80, z0 + 80).some((p) => Math.hypot(p.x - x0 - 16, p.z - z0 - 16) < p.radius + 30)) continue;
          list.push({ cx, cz, blocks: gen.generateChunk(cx, cz) });
        }
      }
    }
  }
  return out;
}

export interface GrowthCount {
  leaves: number;
  wood: number;
  small: number;
  other: number;
  total: number;
  seen: Uint8Array;
}

/** Counts every block above the natural surface of a chunk (liquid and ice aside): what flora added to the terrain. */
export function countGrowth(gen: WorldGenerator, c: BiomeChunk, into: GrowthCount): void {
  const x0 = c.cx * CHUNK_SIZE;
  const z0 = c.cz * CHUNK_SIZE;
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const col = lx | (lz << 5);
      const ground = gen.surfaceHeight(x0 + lx, z0 + lz);
      for (let y = ground + 1; y < WORLD_HEIGHT; y++) {
        const id = c.blocks[col | (y << 10)];
        if (id === B.AIR || id === B.WATER || id === B.LAVA || id === B.ICE) continue;
        const def = BLOCK_BY_ID[id];
        into.seen[id] = 1;
        into.total++;
        if (def.tags.includes('leaves')) into.leaves++;
        else if (def.tags.includes('wood')) into.wood++;
        else if (def.shape === 'cross') into.small++;
        else into.other++;
      }
    }
  }
}

export const emptyCount = (): GrowthCount => ({ leaves: 0, wood: 0, small: 0, other: 0, total: 0, seen: new Uint8Array(256) });
