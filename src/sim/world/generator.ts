import { CHUNK_SIZE, CHUNK_VOLUME, SEA_LEVEL } from '../../core/constants';
import type { Vec3 } from '../../core/math';
import { BIOMES } from './biomes';
import { Flora } from './gen/flora';
import { COL_FROZEN, COL_LAVA, COL_WET, ChunkGrid, GRID_MARGIN, GRID_SIZE } from './gen/grid';
import { TOWN_FLAT_OUTER, Terrain } from './gen/terrain';
import { Underground } from './gen/underground';
import { ZONE_SIZE, ZoneField } from './gen/zones';
import type { Poi, PoiDetail, WorldGenerator, ZoneInfo } from './types';

export { ZONE_SIZE };

/** Rock left between a cave and the surface where caves do not open to the sky, and above caves near water. */
const CAVE_ROOF = 4;
const WET_REACH = 2;

/**
 * The world generator: zones (lands) from a warped Voronoi diagram, one biome per zone, blended
 * terrain, rivers, caves, ores and flora. A pure function of the seed; see WorldGenerator.
 * The pieces live in ./gen: zones.ts (layout, climate, names), terrain.ts (height and materials),
 * underground.ts (caves and ores) and flora.ts (trees and plants).
 */
class LandsGenerator implements WorldGenerator {
  private readonly zones: ZoneField;
  private readonly terrain: Terrain;
  private readonly underground: Underground;
  private readonly flora: Flora;
  private readonly grid = new ChunkGrid();
  private readonly caveTop = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
  private readonly surf = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
  private readonly biomeOf = (x: number, z: number): number => this.zones.siteOf(x, z).biome;
  private spawn: Vec3 | null = null;

  constructor(readonly seed: number) {
    this.zones = new ZoneField(seed);
    this.terrain = new Terrain(seed, this.zones);
    this.underground = new Underground(seed);
    this.flora = new Flora(seed, this.terrain);
  }

  generateChunk(cx: number, cz: number): Uint8Array {
    const blocks = new Uint8Array(CHUNK_VOLUME);
    const terrain = this.terrain;
    const grid = this.grid;
    const x0 = cx * CHUNK_SIZE;
    const z0 = cz * CHUNK_SIZE;
    grid.x0 = x0;
    grid.z0 = z0;

    for (let gz = 0, gi = 0; gz < GRID_SIZE; gz++) {
      for (let gx = 0; gx < GRID_SIZE; gx++, gi++) {
        terrain.sample(x0 + gx - GRID_MARGIN, z0 + gz - GRID_MARGIN);
        grid.ground[gi] = terrain.ground;
        grid.surf[gi] = terrain.surf;
        grid.flags[gi] = (terrain.wet ? COL_WET : 0) | (terrain.lava ? COL_LAVA : 0) | (terrain.frozen ? COL_FROZEN : 0);
        grid.townDist[gi] = terrain.townDist;
        grid.temperature[gi] = terrain.site.temperature;
        grid.mid[gi] = terrain.mid;
        grid.hi[gi] = terrain.hi;
        grid.shift[gi] = terrain.strataShift(terrain.low, terrain.mid);
      }
    }

    const ground = grid.ground;
    const flags = grid.flags;
    const caveTop = this.caveTop;
    let maxGround = 0;
    let maxCave = 0;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const gi = lx + GRID_MARGIN + (lz + GRID_MARGIN) * GRID_SIZE;
        const g = ground[gi];
        const f = flags[gi];
        const slope = Math.max(
          Math.abs(ground[gi - 1] - g), Math.abs(ground[gi + 1] - g), Math.abs(ground[gi - GRID_SIZE] - g), Math.abs(ground[gi + GRID_SIZE] - g),
        );
        const wet = (f & COL_WET) !== 0;
        const lava = (f & COL_LAVA) !== 0;
        const x = x0 + lx;
        const z = z0 + lz;
        const col = lx | (lz << 5);
        terrain.dress(grid.surf[gi], g, slope, wet, lava, grid.mid[gi], grid.hi[gi], x, z);
        terrain.fillColumn(blocks, col, g, wet, lava, (f & COL_FROZEN) !== 0, grid.shift[gi]);
        this.surf[col] = grid.surf[gi];
        if (g > maxGround) maxGround = g;

        // Caves stop short of the surface except where the terrain's openness lets them through, and
        // always keep a roof under (and a wall beside) any liquid within WET_REACH columns.
        let top = g - CAVE_ROOF;
        let lowestWet = 1 << 14;
        for (let dz = -WET_REACH; dz <= WET_REACH; dz++) {
          for (let dx = -WET_REACH; dx <= WET_REACH; dx++) {
            const ni = gi + dx + dz * GRID_SIZE;
            if (flags[ni] & COL_WET && ground[ni] < lowestWet) lowestWet = ground[ni];
          }
        }
        if (lowestWet < 1 << 14) top = Math.min(top, lowestWet - CAVE_ROOF);
        else if (grid.townDist[gi] > TOWN_FLAT_OUTER) top = g - Math.round(CAVE_ROOF * (1 - terrain.openness(x, z)));
        caveTop[col] = top;
        if (top > maxCave) maxCave = top;
      }
    }

    this.underground.ores(blocks, x0, z0, maxGround, this.biomeOf);
    this.underground.carve(blocks, x0, z0, caveTop, maxCave);
    this.underground.decorate(blocks, x0, z0, caveTop, this.surf);
    this.flora.trees(blocks, grid);
    this.flora.plants(blocks, grid);
    return blocks;
  }

  surfaceHeight(x: number, z: number): number {
    this.terrain.sample(Math.floor(x), Math.floor(z));
    return this.terrain.top;
  }

  biomeAt(x: number, z: number): string {
    return (BIOMES[this.zones.siteOf(Math.floor(x), Math.floor(z)).biome] as (typeof BIOMES)[number]).key;
  }

  zoneAt(x: number, z: number): ZoneInfo {
    const zones = this.zones;
    return zones.infoOf(zones.siteOf(Math.floor(x), Math.floor(z)));
  }

  zoneById(id: string): ZoneInfo | undefined {
    return this.zones.zoneById(id);
  }

  poisInArea(): Poi[] {
    return [];
  }

  poiDetail(): PoiDetail | undefined {
    return undefined;
  }

  /** True when a character can stand on the column: dry, above the waterline and level with its neighbours. */
  private standable(x: number, z: number): boolean {
    const t = this.terrain;
    t.sample(x, z);
    if (t.wet || t.ground < SEA_LEVEL) return false;
    const g = t.ground;
    for (let dz = -2; dz <= 2; dz += 2) {
      for (let dx = -2; dx <= 2; dx += 2) {
        t.sample(x + dx, z + dz);
        if (t.wet || Math.abs(t.ground - g) > 1) return false;
      }
    }
    return true;
  }

  findSpawn(): Vec3 {
    if (this.spawn) return { ...this.spawn };
    const anchor = this.zoneAt(0, 0).center;
    let sx = anchor.x;
    let sz = anchor.z;
    // The town site is levelled and kept clear of trees and plants at its very centre, so the anchor
    // itself normally qualifies; the outward search only matters if that ever stops being true.
    search: for (let r = 0; r <= 40; r += 2) {
      for (let a = 0; a < (r === 0 ? 1 : 12); a++) {
        const x = anchor.x + Math.round(Math.cos((a / 12) * Math.PI * 2) * r);
        const z = anchor.z + Math.round(Math.sin((a / 12) * Math.PI * 2) * r);
        if (this.standable(x, z)) {
          sx = x;
          sz = z;
          break search;
        }
      }
    }
    this.spawn = { x: sx + 0.5, y: this.surfaceHeight(sx, sz) + 1, z: sz + 0.5 };
    return { ...this.spawn };
  }
}

export function createWorldGenerator(seed: number): WorldGenerator {
  return new LandsGenerator(seed);
}

/**
 * The buildable centre of a zone: the middle of the levelled ground that world generation keeps
 * around every land zone's centre for a town (about 36 blocks radius, clear of trees, rivers and
 * cave openings). `y` is the standing height (surface + 1). Ocean zones have no such site; for
 * them this returns the sea surface above the zone centre.
 */
export function zoneAnchor(gen: WorldGenerator, zone: ZoneInfo): { x: number; y: number; z: number } {
  const { x, z } = zone.center;
  return { x, y: Math.max(gen.surfaceHeight(x, z) + 1, SEA_LEVEL), z };
}
