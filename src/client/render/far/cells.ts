import { SEA_LEVEL } from '../../../core/constants';
import { Noise } from '../../../core/noise';
import { hash2, hash32 } from '../../../core/rng';
import { Bi } from '../../../sim/world/biomes';
import type { WorldGenerator } from '../../../sim/world/types';
import { type Landmark, landmarkOf } from './landmarks';
import { type CellBox, LAVA_COLOR, biomeIndex, newShade, rockColor, scaleRgb, shadeCell, waterColor } from './palette';

export const KIND_LAND = 0;
export const KIND_WATER = 1;
export const KIND_LAVA = 2;

const SL = SEA_LEVEL;
const CACHE_BITS = 8;
const CACHE_SIZE = 1 << CACHE_BITS;
const CACHE_MASK = CACHE_SIZE - 1;
const NO_TAG = 0x7fffffff;
/** Lava only fills pools well inside the ashlands (the generator keeps it this far from the border). */
const LAVA_BORDER = 15;
/** The horizon is searched on the height grid of this cell size, whichever level asks. */
const HORIZON_CELL = 16;
const HORIZON_STEPS = [16, 26, 40, 58, 82, 114, 156, 212, 288, 390];
/** Where the sun stands when it is low: it rises in the east and sets in the west, a little south of both. */
const SUN_DX = 0.947;
const SUN_DZ = 0.322;
/** Horizon slopes are stored in a byte: 255 is a slope of 2 (63 degrees). */
export const HORIZON_SCALE = 127.5;

/** Raw generator samples of one cell size, addressed toroidally so a level that shifts only samples its new edge. */
interface RawCache {
  tagX: Int32Array;
  tagZ: Int32Array;
  height: Int16Array;
  biome: Uint8Array;
}

/**
 * Samples the world generator on the far landscape's cell grids. A cell of size s at (cx, cz)
 * covers [cx*s, (cx+1)*s) and takes its column from its centre, so it is the same in every level
 * build, on every thread and for every level origin: neighbouring levels agree on shared cells.
 */
export class CellSource {
  /** Results of `cell`. `y` is the height of the top face including what grows on the cell, `ground` without it. */
  kind = KIND_LAND;
  y = 0;
  ground = 0;
  top = 0;
  side = 0;
  rock = 0;
  boxCount = 0;

  /** Generator columns sampled since construction, for statistics. */
  samples = 0;

  private readonly landmarks = new Map<string, Landmark | null>();
  private readonly caches = new Map<number, RawCache>();
  private readonly shade = newShade();
  /** The boxes standing on the cell; the first `boxCount` are valid. Their feet are measured from `ground`. */
  readonly boxes: readonly CellBox[] = this.shade.boxes;
  private readonly hashSeed: number;
  // The generator's own tree patch and grove fields (see Flora), so distant clearings and groves are where the real ones are.
  private readonly patch: Noise;
  private readonly grove: Noise;
  private rawBiome = 0;

  constructor(private readonly gen: WorldGenerator) {
    this.hashSeed = hash32(gen.seed ^ 0xfa57e11a);
    this.patch = new Noise(hash32(gen.seed ^ 0xf10ea001));
    this.grove = new Noise(hash32(gen.seed ^ 0xf10ea002));
  }

  private cacheFor(size: number): RawCache {
    let c = this.caches.get(size);
    if (!c) {
      const n = CACHE_SIZE * CACHE_SIZE;
      c = { tagX: new Int32Array(n).fill(NO_TAG), tagZ: new Int32Array(n).fill(NO_TAG), height: new Int16Array(n), biome: new Uint8Array(n) };
      this.caches.set(size, c);
    }
    return c;
  }

  /** Surface height at the cell centre; leaves the biome index in `rawBiome`. */
  private raw(c: RawCache, size: number, cx: number, cz: number): number {
    const i = (cx & CACHE_MASK) | ((cz & CACHE_MASK) << CACHE_BITS);
    if (c.tagX[i] === cx && c.tagZ[i] === cz) {
      this.rawBiome = c.biome[i] as number;
      return c.height[i] as number;
    }
    const x = cx * size + (size >> 1);
    const z = cz * size + (size >> 1);
    const h = this.gen.surfaceHeight(x, z);
    const b = biomeIndex(this.gen.biomeAt(x, z));
    this.samples++;
    c.tagX[i] = cx;
    c.tagZ[i] = cz;
    c.height[i] = h;
    c.biome[i] = b;
    this.rawBiome = b;
    return h;
  }

  /** Landmarks whose centre lies in a rectangle. */
  landmarksIn(minX: number, minZ: number, maxX: number, maxZ: number, out: Landmark[]): void {
    out.length = 0;
    for (const poi of this.gen.poisInArea(minX, minZ, maxX, maxZ)) {
      let mark = this.landmarks.get(poi.id);
      if (mark === undefined) {
        mark = landmarkOf(this.gen, poi);
        this.landmarks.set(poi.id, mark);
      }
      if (mark) out.push(mark);
    }
  }

  /** Evaluate one cell into the result fields. Nothing grows on a `cleared` cell. */
  cell(size: number, cx: number, cz: number, cleared = false): void {
    const c = this.cacheFor(size);
    const floor = SL - 1;
    const hE = Math.max(floor, this.raw(c, size, cx + 1, cz));
    const hW = Math.max(floor, this.raw(c, size, cx - 1, cz));
    const hS = Math.max(floor, this.raw(c, size, cx, cz + 1));
    const hN = Math.max(floor, this.raw(c, size, cx, cz - 1));
    const h = this.raw(c, size, cx, cz);
    const biome = this.rawBiome;
    const r = hash2(this.hashSeed ^ size, cx, cz);
    this.boxCount = 0;

    if (h < floor) {
      const x = cx * size + (size >> 1);
      const z = cz * size + (size >> 1);
      if (biome === Bi.ASHLANDS && this.deepInAshlands(x, z)) {
        this.kind = KIND_LAVA;
        this.y = this.ground = SL;
        this.top = scaleRgb(LAVA_COLOR, 0.9 + (r & 255) / 1275);
        this.side = this.rock = rockColor(biome, SL, r);
      } else {
        // The water surface is flat at sea level; the side faces of the shore reach down to this height.
        this.kind = KIND_WATER;
        this.y = this.ground = floor;
        this.top = waterColor(floor - h, r);
        this.side = this.rock = 0;
      }
      return;
    }

    const hc = Math.max(floor, h);
    const steepest = Math.max(Math.abs(hE - hc), Math.abs(hW - hc), Math.abs(hS - hc), Math.abs(hN - hc));
    const x = cx * size + (size >> 1);
    const z = cz * size + (size >> 1);
    const shade = this.shade;
    shadeCell(shade, biome, h, steepest / size, size, r, this.patch.noise2(x / 75, z / 75), this.grove.noise2(x / 170, z / 170), cleared);
    this.kind = KIND_LAND;
    this.ground = h + 1;
    this.y = h + 1 + shade.raise;
    this.top = shade.top;
    this.side = shade.side;
    this.rock = rockColor(biome, h, r);
    this.boxCount = shade.boxCount;
  }

  /**
   * How high the land rises towards the low morning and evening sun, seen from height `y` on a cell:
   * two slopes (rise over distance) scaled by HORIZON_SCALE, east in the low byte, west in the high
   * byte. The shader compares them with the sun's height, which gives mountains their long shadows.
   */
  horizon(size: number, cx: number, cz: number, y: number): number {
    const x = (cx + 0.5) * size;
    const z = (cz + 0.5) * size;
    let east = 0;
    let west = 0;
    for (let i = 0; i < HORIZON_STEPS.length; i++) {
      const d = HORIZON_STEPS[i] as number;
      if (d < size) continue;
      const pz = z + d * SUN_DZ;
      const e = (this.landHeight(x + d * SUN_DX, pz) - y) / d;
      const w = (this.landHeight(x - d * SUN_DX, pz) - y) / d;
      if (e > east) east = e;
      if (w > west) west = w;
    }
    return Math.min(255, Math.round(east * HORIZON_SCALE)) | (Math.min(255, Math.round(west * HORIZON_SCALE)) << 8);
  }

  /** Terrain height between the centres of the horizon grid. */
  private landHeight(x: number, z: number): number {
    const c = this.cacheFor(HORIZON_CELL);
    const gx = x / HORIZON_CELL - 0.5;
    const gz = z / HORIZON_CELL - 0.5;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const u = gx - ix;
    const v = gz - iz;
    const a = this.raw(c, HORIZON_CELL, ix, iz) * (1 - u) + this.raw(c, HORIZON_CELL, ix + 1, iz) * u;
    const b = this.raw(c, HORIZON_CELL, ix, iz + 1) * (1 - u) + this.raw(c, HORIZON_CELL, ix + 1, iz + 1) * u;
    return Math.max(SL, a * (1 - v) + b * v);
  }

  private deepInAshlands(x: number, z: number): boolean {
    const gen = this.gen;
    return (
      biomeIndex(gen.biomeAt(x + LAVA_BORDER, z)) === Bi.ASHLANDS && biomeIndex(gen.biomeAt(x - LAVA_BORDER, z)) === Bi.ASHLANDS &&
      biomeIndex(gen.biomeAt(x, z + LAVA_BORDER)) === Bi.ASHLANDS && biomeIndex(gen.biomeAt(x, z - LAVA_BORDER)) === Bi.ASHLANDS
    );
  }
}
