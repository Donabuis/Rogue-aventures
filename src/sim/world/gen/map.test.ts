import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, SEA_LEVEL, WORLD_HEIGHT } from '../../../core/constants';
import { B, BLOCK_BY_ID } from '../../../content/blocks';
import { BIOMES } from '../biomes';
import { createWorldGenerator } from '../generator';
import type { WorldGenerator } from '../types';
import { encodePng } from './png';

/**
 * Debug images of the generated world, for judging it by eye. Skipped unless MAP=1:
 *   MAP=1 npx vitest run src/sim/world/gen/map.test.ts
 * Optional: MAP_SEED, and MAP_X / MAP_Z / MAP_SIZE / MAP_SCALE to move, resize and magnify the top-down block map.
 * Output goes to tests/e2e/out/.
 */
const ENABLED = process.env.MAP === '1';
const SEED = Number(process.env.MAP_SEED ?? 1337);
const OUT = resolve(process.cwd(), 'tests/e2e/out');

const env = (name: string, fallback: number): number => {
  const v = Number(process.env[name]);
  return process.env[name] !== undefined && Number.isFinite(v) ? v : fallback;
};

function save(name: string, width: number, height: number, rgb: Uint8Array): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(resolve(OUT, name), encodePng(width, height, rgb));
}

function put(rgb: Uint8Array, i: number, color: number, shade: number): void {
  rgb[i * 3] = Math.max(0, Math.min(255, ((color >> 16) & 255) * shade));
  rgb[i * 3 + 1] = Math.max(0, Math.min(255, ((color >> 8) & 255) * shade));
  rgb[i * 3 + 2] = Math.max(0, Math.min(255, (color & 255) * shade));
}

const topColor = (id: number): number => BLOCK_BY_ID[id].colorTop ?? BLOCK_BY_ID[id].color;

/** Top-down view of real chunk data: top block colour, hill shading, water depth and zone borders. */
function blockMap(gen: WorldGenerator, centerX: number, centerZ: number, size: number): Uint8Array {
  const chunks = size / CHUNK_SIZE;
  const c0x = Math.floor(centerX / CHUNK_SIZE) - chunks / 2;
  const c0z = Math.floor(centerZ / CHUNK_SIZE) - chunks / 2;
  const top = new Uint8Array(size * size);
  const height = new Uint8Array(size * size);
  const depth = new Uint8Array(size * size);
  for (let cz = 0; cz < chunks; cz++) {
    for (let cx = 0; cx < chunks; cx++) {
      const blocks = gen.generateChunk(c0x + cx, c0z + cz);
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const col = lx | (lz << 5);
          let y = WORLD_HEIGHT - 1;
          while (y > 0 && blocks[col | (y << 10)] === B.AIR) y--;
          const i = cx * CHUNK_SIZE + lx + (cz * CHUNK_SIZE + lz) * size;
          const id = blocks[col | (y << 10)];
          top[i] = id;
          height[i] = y;
          if (id === B.WATER || id === B.LAVA) {
            let f = y;
            while (f > 0 && blocks[col | (f << 10)] === id) f--;
            depth[i] = y - f;
          }
        }
      }
    }
  }
  const rgb = new Uint8Array(size * size * 3);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = x + z * size;
      const west = height[x > 0 ? i - 1 : i];
      const north = height[z > 0 ? i - size : i];
      let shade = 0.78 + (height[i] - SEA_LEVEL) * 0.0035 + (height[i] - west) * 0.07 + (height[i] - north) * 0.07;
      if (top[i] === B.WATER) shade = 1.05 - Math.min(0.5, depth[i] * 0.02);
      else if (top[i] === B.LAVA) shade = 1;
      const wx = c0x * CHUNK_SIZE + x;
      const wz = c0z * CHUNK_SIZE + z;
      const id = gen.zoneAt(wx, wz).id;
      if (id !== gen.zoneAt(wx + 1, wz).id || id !== gen.zoneAt(wx, wz + 1).id) put(rgb, i, 0xffffff, 1);
      else put(rgb, i, topColor(top[i]), Math.max(0.35, Math.min(1.35, shade)));
    }
  }
  return rgb;
}

/** Biome map from the cheap API only (biomeAt, surfaceHeight, zoneAt), `step` blocks per pixel. */
function biomeMap(gen: WorldGenerator, span: number, step: number): { size: number; rgb: Uint8Array } {
  const size = Math.floor(span / step);
  const rgb = new Uint8Array(size * size * 3);
  const colors = new Map(BIOMES.map((b) => [b.key, b.mapColor]));
  const heights = new Float32Array(size * size);
  for (let pz = 0; pz < size; pz++) {
    for (let px = 0; px < size; px++) heights[px + pz * size] = gen.surfaceHeight(px * step - span / 2, pz * step - span / 2);
  }
  for (let pz = 0; pz < size; pz++) {
    for (let px = 0; px < size; px++) {
      const i = px + pz * size;
      const x = px * step - span / 2;
      const z = pz * step - span / 2;
      const h = heights[i];
      const biome = gen.biomeAt(x, z);
      const zone = gen.zoneAt(x, z);
      const border = zone.id !== gen.zoneAt(x + step, z).id || zone.id !== gen.zoneAt(x, z + step).id;
      let color = colors.get(biome) ?? 0xff00ff;
      let shade = 0.8 + (h - SEA_LEVEL) * 0.004 + (h - heights[px > 0 ? i - 1 : i]) * 0.03;
      if (h < SEA_LEVEL - 1 && biome !== 'ocean') {
        color = biome === 'ashlands' ? 0xff6a1a : biome === 'tundra' ? 0xa9d8f0 : 0x4f97e8;
        shade = 1;
      } else if (biome === 'ocean' && h < SEA_LEVEL - 1) {
        shade = 1 - Math.min(0.45, (SEA_LEVEL - h) * 0.014);
      } else if (biome === 'ocean') {
        color = 0xe6d49a;
      }
      if (border) shade *= 0.55;
      if (Math.hypot(x - zone.center.x, z - zone.center.z) < step * 1.5) color = zone.safe ? 0xffffff : 0x202020;
      put(rgb, i, color, Math.max(0.3, Math.min(1.3, shade)));
    }
  }
  return { size, rgb };
}

/** Vertical slice along +X at a fixed z, `scale` pixels per block. Cave air is drawn dark, sky light. */
function crossSection(gen: WorldGenerator, x0: number, z: number, length: number, scale: number): { width: number; height: number; rgb: Uint8Array } {
  const width = length * scale;
  const height = WORLD_HEIGHT * scale;
  const rgb = new Uint8Array(width * height * 3);
  const lz = ((z % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
  const cz = Math.floor(z / CHUNK_SIZE);
  for (let c = 0; c < length / CHUNK_SIZE; c++) {
    const blocks = gen.generateChunk(Math.floor(x0 / CHUNK_SIZE) + c, cz);
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const col = lx | (lz << 5);
      const surface = gen.surfaceHeight(Math.floor(x0 / CHUNK_SIZE) * CHUNK_SIZE + c * CHUNK_SIZE + lx, z);
      for (let y = 0; y < WORLD_HEIGHT; y++) {
        const id = blocks[col | (y << 10)];
        const color = id === B.AIR ? (y <= surface ? 0x15131c : 0xbfd8ee) : BLOCK_BY_ID[id].color;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) put(rgb, (c * CHUNK_SIZE + lx) * scale + sx + ((WORLD_HEIGHT - 1 - y) * scale + sy) * width, color, 1);
        }
      }
    }
  }
  return { width, height, rgb };
}

describe.skipIf(!ENABLED)('world maps', () => {
  it('writes a top-down block map', () => {
    const gen = createWorldGenerator(SEED);
    const size = env('MAP_SIZE', 2048);
    const x = env('MAP_X', 0);
    const z = env('MAP_Z', 0);
    const scale = env('MAP_SCALE', 1);
    expect(size % (CHUNK_SIZE * 2)).toBe(0);
    const rgb = blockMap(gen, x, z, size);
    const out = new Uint8Array(size * scale * size * scale * 3);
    for (let py = 0; py < size * scale; py++) {
      for (let px = 0; px < size * scale; px++) {
        const from = (Math.floor(px / scale) + Math.floor(py / scale) * size) * 3;
        out.set(rgb.subarray(from, from + 3), (px + py * size * scale) * 3);
      }
    }
    save(`worldgen-blocks-${SEED}-${x}-${z}-${size}.png`, size * scale, size * scale, out);
  }, 900_000);

  it('writes a zone and biome map', () => {
    const gen = createWorldGenerator(SEED);
    const { size, rgb } = biomeMap(gen, 8000, 8);
    save(`worldgen-biomes-${SEED}.png`, size, size, rgb);
    expect(size).toBe(1000);
  }, 900_000);

  it('writes two vertical cross-sections', () => {
    const gen = createWorldGenerator(SEED);
    const a = crossSection(gen, -192, 8, 384, 3);
    save(`worldgen-section-origin-${SEED}.png`, a.width, a.height, a.rgb);
    // The second slice runs through the highest ground found in the nearest alpine zones, to show peaks, ores and deep caves.
    let peak = { x: 0, z: 0, y: 0 };
    for (let cz = -8; cz <= 8; cz++) {
      for (let cx = -8; cx <= 8; cx++) {
        const zone = gen.zoneById(`z:${cx}:${cz}`);
        if (!zone || zone.biome !== 'alpine') continue;
        for (let dz = -160; dz <= 160; dz += 16) {
          for (let dx = -160; dx <= 160; dx += 16) {
            const y = gen.surfaceHeight(zone.center.x + dx, zone.center.z + dz);
            if (y > peak.y) peak = { x: zone.center.x + dx, z: zone.center.z + dz, y };
          }
        }
      }
    }
    const b = crossSection(gen, peak.x - 192, peak.z, 384, 3);
    save(`worldgen-section-alpine-${SEED}.png`, b.width, b.height, b.rgb);
    expect(a.width).toBe(1152);
  }, 900_000);
});
