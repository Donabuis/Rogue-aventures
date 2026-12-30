import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../../core/constants';
import { B, BLOCK_BY_ID } from '../../../content/blocks';
import { encodePng } from '../gen/png';
import { createWorldGenerator } from '../generator';
import type { Poi, WorldGenerator } from '../types';
import { MINOR_PLACE_TYPES, landPlaces, structuresOf } from './index';

/**
 * Debug images of generated structures, for judging them by eye. Skipped unless MAP=1:
 *   MAP=1 npx vitest run src/sim/world/structures/images.test.ts
 * Optional: MAP_SEED. Output goes to tests/e2e/out/structures-*.png.
 */
const ENABLED = process.env.MAP === '1';
const SEED = Number(process.env.MAP_SEED ?? 1337);
const OUT = resolve(process.cwd(), 'tests/e2e/out');

/** Real chunk data for a square of the world. */
class Area {
  private readonly chunks = new Map<string, Uint8Array>();

  constructor(private readonly gen: WorldGenerator) {}

  get(x: number, y: number, z: number): number {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    let blocks = this.chunks.get(`${cx},${cz}`);
    if (!blocks) this.chunks.set(`${cx},${cz}`, (blocks = this.gen.generateChunk(cx, cz)));
    return blocks[(x - cx * CHUNK_SIZE) | ((z - cz * CHUNK_SIZE) << 5) | (y << 10)];
  }
}

class Canvas {
  readonly rgb: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    readonly scale: number,
  ) {
    this.rgb = new Uint8Array(width * scale * height * scale * 3);
  }

  put(x: number, y: number, color: number, shade: number): void {
    const s = this.scale;
    const r = Math.max(0, Math.min(255, ((color >> 16) & 255) * shade));
    const g = Math.max(0, Math.min(255, ((color >> 8) & 255) * shade));
    const b = Math.max(0, Math.min(255, (color & 255) * shade));
    for (let sy = 0; sy < s; sy++) {
      for (let sx = 0; sx < s; sx++) {
        const i = ((x * s + sx) + (y * s + sy) * this.width * s) * 3;
        this.rgb[i] = r;
        this.rgb[i + 1] = g;
        this.rgb[i + 2] = b;
      }
    }
  }

  save(name: string): void {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(resolve(OUT, name), encodePng(this.width * this.scale, this.height * this.scale, this.rgb));
  }
}

const top = (id: number): number => BLOCK_BY_ID[id].colorTop ?? BLOCK_BY_ID[id].color;

/** Top-down view: colour of the highest block, shaded by height steps. */
function plan(area: Area, cx: number, cz: number, half: number, scale: number, name: string): void {
  const size = half * 2 + 1;
  const canvas = new Canvas(size, size, scale);
  const height = new Int16Array(size * size);
  const id = new Uint8Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let y = WORLD_HEIGHT - 1;
      while (y > 0 && area.get(cx - half + x, y, cz - half + z) === B.AIR) y--;
      height[x + z * size] = y;
      id[x + z * size] = area.get(cx - half + x, y, cz - half + z);
    }
  }
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = x + z * size;
      const h = height[i];
      const shade = 0.82 + (h - height[x > 0 ? i - 1 : i]) * 0.06 + (h - height[z > 0 ? i - size : i]) * 0.06 + (h - height[size * half + half]) * 0.012;
      canvas.put(x, z, top(id[i]), Math.max(0.4, Math.min(1.4, shade)));
    }
  }
  canvas.save(name);
}

/** Elevation looking north: for each (x, y) the first block met from the south, darker with distance. */
function elevation(area: Area, cx: number, cz: number, half: number, y0: number, y1: number, scale: number, name: string): void {
  const canvas = new Canvas(half * 2 + 1, y1 - y0 + 1, scale);
  for (let y = y0; y <= y1; y++) {
    for (let x = -half; x <= half; x++) {
      let color = 0xbfd8ee;
      let shade = 1;
      for (let z = half; z >= -half; z--) {
        const id = area.get(cx + x, y, cz + z);
        if (id === B.AIR) continue;
        color = BLOCK_BY_ID[id].color;
        shade = 1.05 - ((half - z) / (half * 2)) * 0.55;
        break;
      }
      canvas.put(x + half, y1 - y, color, shade);
    }
  }
  canvas.save(name);
}

/** Horizontal cut through one level: the blocks at head height, with open space dark and floor features on top. */
function cut(area: Area, cx: number, cz: number, half: number, y: number, scale: number, name: string): void {
  const size = half * 2 + 1;
  const canvas = new Canvas(size, size, scale);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const feet = area.get(cx - half + x, y, cz - half + z);
      const head = area.get(cx - half + x, y + 1, cz - half + z);
      if (feet !== B.AIR) canvas.put(x, z, top(feet), head === B.AIR ? 1.15 : 0.8);
      else canvas.put(x, z, head === B.AIR ? 0x17151f : top(head), 0.9);
    }
  }
  canvas.save(name);
}

/**
 * Isometric view from the south-east: every block from y0 to y1 drawn back to front as a top and
 * two side faces. A low y1 cuts the roofs off and shows the interiors.
 */
function iso(area: Area, cx: number, cz: number, half: number, y0: number, y1: number, name: string): void {
  const size = half * 2 + 1;
  const width = size * 8 + 8;
  const height = size * 4 + (y1 - y0 + 1) * 4 + 8;
  const canvas = new Canvas(width, height, 1);
  for (let i = 0; i < width * height; i++) canvas.put(i % width, Math.floor(i / width), 0xbfd8ee, 1);
  const dot = (x: number, y: number, color: number, shade: number): void => {
    if (x >= 0 && x < width && y >= 0 && y < height) canvas.put(x, y, color, shade);
  };
  for (let s = 0; s <= size * 2 - 2; s++) {
    for (let x = Math.max(0, s - size + 1); x <= Math.min(size - 1, s); x++) {
      const z = s - x;
      for (let y = y0; y <= y1; y++) {
        const id = area.get(cx - half + x, y, cz - half + z);
        if (id === B.AIR) continue;
        const def = BLOCK_BY_ID[id];
        const px = (x - z) * 4 + size * 4;
        const py = (x + z) * 2 - (y - y0) * 4 + (y1 - y0) * 4 + 2;
        if (def.shape === 'cross') {
          for (let k = 0; k < 4; k++) dot(px + 3 + (k & 1), py + 2 + (k >> 1) * 2, def.color, 1);
          continue;
        }
        const glow = def.emissive >= 10 ? 1.25 : 1;
        for (let k = 0; k < 4; k++) {
          const inset = k === 0 || k === 3 ? 3 : 1;
          for (let i = inset; i < 8 - inset; i++) dot(px + i, py + k, def.colorTop ?? def.color, 1.02 * glow);
        }
        for (let i = 0; i < 4; i++) {
          for (let k = 0; k < 4; k++) {
            dot(px + i, py + 2 + (i >> 1) + k, def.color, 0.8 * glow);
            dot(px + 4 + i, py + 3 - (i >> 1) + k, def.color, 0.62 * glow);
          }
        }
      }
    }
  }
  canvas.save(name);
}

describe.skipIf(!ENABLED)('structure images', () => {
  it('draws the starting town, other settlement styles, lairs and a dungeon', () => {
    const gen = createWorldGenerator(SEED);
    const area = new Area(gen);
    const origin = landPlaces(gen, gen.zoneAt(0, 0));
    const town = origin.settlement as Poi;
    plan(area, town.x, town.z, 64, 6, `structures-town-${SEED}.png`);
    iso(area, town.x, town.z, 50, town.y - 2, town.y + 20, `structures-town-iso-${SEED}.png`);
    iso(area, town.x, town.z, 50, town.y - 2, town.y + 2, `structures-town-inside-${SEED}.png`);

    const seen = new Set<string>(['meadow']);
    const lairs = new Set<string>();
    for (let r = 1; r <= 5; r++) {
      for (let cz = -r; cz <= r; cz++) {
        for (let cx = -r; cx <= r; cx++) {
          if (Math.max(Math.abs(cx), Math.abs(cz)) !== r) continue;
          const zone = gen.zoneById(`z:${cx}:${cz}`);
          if (!zone || zone.biome === 'ocean') continue;
          const land = landPlaces(gen, zone);
          if (land.settlement && !seen.has(zone.biome)) {
            seen.add(zone.biome);
            const s = land.settlement;
            plan(area, s.x, s.z, 50, 6, `structures-settlement-${zone.biome}-${SEED}.png`);
            iso(area, s.x, s.z, 46, s.y - 2, s.y + 22, `structures-settlement-${zone.biome}-iso-${SEED}.png`);
          }
          if (land.lair && !lairs.has(land.lair.variant ?? '')) {
            lairs.add(land.lair.variant ?? '');
            const l = land.lair;
            plan(area, l.x, l.z, 34, 8, `structures-lair-${l.variant}-${SEED}.png`);
            iso(area, l.x, l.z, 30, l.y - 5, l.y + 12, `structures-lair-${l.variant}-iso-${SEED}.png`);
          }
        }
      }
    }
    const lair = origin.lair as Poi;
    plan(area, lair.x, lair.z, 34, 8, `structures-lair-origin-${SEED}.png`);

    const dungeon = origin.dungeons[0] as Poi;
    const layout = structuresOf(gen).blueprint(structuresOf(gen).find(dungeon.id)!).dungeon!;
    const floors = [...new Set(layout.rooms.map((r) => r.floor))];
    floors.forEach((floor, i) => cut(area, dungeon.x, dungeon.z, 38, floor + 1, 8, `structures-dungeon-level${i + 1}-${SEED}.png`));
    elevation(area, dungeon.x, dungeon.z, 12, dungeon.y - 3, dungeon.y + 8, 8, `structures-dungeon-entrance-${SEED}.png`);
    for (const p of gen.poisInArea(-900, -900, 900, 900)) {
      if (!MINOR_PLACE_TYPES.includes(p.type) && p.type !== 'waystone') continue;
      if (seen.has(`${p.type}/${p.variant}`)) continue;
      seen.add(`${p.type}/${p.variant}`);
      iso(area, p.x, p.z, 14, p.y - 2, p.y + 15, `structures-minor-${p.type}-${p.variant}-${SEED}.png`);
    }
    expect(floors.length).toBeGreaterThan(0);
  }, 900_000);
});
