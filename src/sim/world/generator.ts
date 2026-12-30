import { CHUNK_SIZE, CHUNK_VOLUME, SEA_LEVEL, WORLD_HEIGHT } from '../../core/constants';
import type { Vec3 } from '../../core/math';
import { Noise } from '../../core/noise';
import { B } from '../../content/blocks';
import { blockIndex } from './chunk';
import type { Poi, PoiDetail, WorldGenerator, ZoneInfo } from './types';

/**
 * PLACEHOLDER terrain: rolling hills, beaches and water, one biome, no structures.
 * The world generation module replaces this file; `createWorldGenerator` is the only export others use.
 */
const ZONE_SIZE = 384;

class PlaceholderGenerator implements WorldGenerator {
  private readonly noise: Noise;

  constructor(readonly seed: number) {
    this.noise = new Noise(seed);
  }

  surfaceHeight(x: number, z: number): number {
    const n = this.noise.fbm2(x * 0.004, z * 0.004, 4);
    const detail = this.noise.fbm2(x * 0.03, z * 0.03, 2) * 2;
    return Math.max(2, Math.min(WORLD_HEIGHT - 2, Math.floor(SEA_LEVEL + 4 + n * 26 + detail)));
  }

  generateChunk(cx: number, cz: number): Uint8Array {
    const blocks = new Uint8Array(CHUNK_VOLUME);
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const h = this.surfaceHeight(cx * CHUNK_SIZE + x, cz * CHUNK_SIZE + z);
        const beach = h <= SEA_LEVEL + 1;
        for (let y = 0; y <= h; y++) {
          let id: number = B.STONE;
          if (y === 0) id = B.BEDROCK;
          else if (y === h) id = beach ? B.SAND : B.GRASS;
          else if (y > h - 4) id = beach ? B.SAND : B.DIRT;
          blocks[blockIndex(x, y, z)] = id;
        }
        for (let y = h + 1; y < SEA_LEVEL; y++) blocks[blockIndex(x, y, z)] = B.WATER;
      }
    }
    return blocks;
  }

  biomeAt(): string {
    return 'meadow';
  }

  zoneAt(x: number, z: number): ZoneInfo {
    return this.zone(Math.floor(x / ZONE_SIZE), Math.floor(z / ZONE_SIZE));
  }

  zoneById(id: string): ZoneInfo | undefined {
    const m = /^z:(-?\d+):(-?\d+)$/.exec(id);
    return m ? this.zone(Number(m[1]), Number(m[2])) : undefined;
  }

  private zone(zx: number, zz: number): ZoneInfo {
    const ring = Math.max(Math.abs(zx), Math.abs(zz));
    return {
      id: `z:${zx}:${zz}`, name: ring === 0 ? 'Hearthvale' : `Wilds ${zx},${zz}`, biome: 'meadow', level: 1 + ring * 3,
      center: { x: (zx + 0.5) * ZONE_SIZE, z: (zz + 0.5) * ZONE_SIZE }, radius: ZONE_SIZE / 2, safe: ring === 0,
    };
  }

  poisInArea(): Poi[] {
    return [];
  }

  poiDetail(): PoiDetail | undefined {
    return undefined;
  }

  findSpawn(): Vec3 {
    for (let r = 0; r < 256; r += 8) {
      for (let a = 0; a < 8; a++) {
        const x = Math.round(Math.cos((a / 8) * Math.PI * 2) * r);
        const z = Math.round(Math.sin((a / 8) * Math.PI * 2) * r);
        const h = this.surfaceHeight(x, z);
        if (h >= SEA_LEVEL + 1) return { x: x + 0.5, y: h + 1, z: z + 0.5 };
      }
    }
    return { x: 0.5, y: this.surfaceHeight(0, 0) + 1, z: 0.5 };
  }
}

export function createWorldGenerator(seed: number): WorldGenerator {
  return new PlaceholderGenerator(seed);
}
