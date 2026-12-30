import { CHUNK_SIZE } from '../../../core/constants';
import { B, BLOCK_SHAPE, SHAPE_CROSS } from '../../../content/blocks';
import { COL_WET, GRID_MARGIN, GRID_SIZE, type ChunkGrid } from '../gen/grid';
import type { Terrain, TerrainShaper } from '../gen/terrain';
import { ZONE_SIZE, type ZoneField, type ZoneSite } from '../gen/zones';
import type { Poi, PoiDetail, PoiMarker } from '../types';
import { Blueprint } from './blueprint';
import { buildDungeon } from './dungeon';
import { buildLair } from './lair';
import { buildMinor } from './minor';
import { PLAN_REACH, POI_REACH, PROBE, padTop, planZone } from './plan';
import { buildSettlement } from './settlement';
import type { Pad, PlannedPoi, Road, ZonePlan } from './types';

/** Side of the square regions that index pads, roads and structures for chunk generation. A multiple of the chunk size. */
const REGION = 64;
const REGION_SHIFT = 6;
/** Trees keep this far from pads and roads. */
const TREE_CLEARANCE = 3;
const KEY_SPAN = 1 << 21;
const MAX_BLUEPRINTS = 24;

interface Region {
  pads: Pad[];
  roads: Road[];
  pois: PlannedPoi[];
}

const EMPTY: Region = { pads: [], roads: [], pois: [] };
const POI_ID = /^poi:[a-z_]+:(-?\d{1,7}):(-?\d{1,7}):(\d{1,3})$/;

/** What a structure builder may ask about the world around it. */
export interface BuildContext {
  /** The y of the top solid terrain block at a column, pads included. */
  ground(x: number, z: number): number;
}

/**
 * Everything built on the land: plans each zone's points of interest once, reshapes the terrain
 * under them (as the Terrain's shaper), stamps their blocks into chunks and answers the
 * poisInArea and poiDetail queries. A pure function of the seed; all caches can be dropped at any time.
 */
export class StructureField implements TerrainShaper, BuildContext {
  built = false;
  private readonly plans = new Map<number, ZonePlan>();
  private readonly regions = new Map<number, Region>();
  private readonly blueprints = new Map<string, Blueprint>();
  private readonly details = new Map<string, PoiDetail>();
  private region: Region = EMPTY;
  private regionX = NaN;
  private regionZ = NaN;

  constructor(
    readonly seed: number,
    private readonly zones: ZoneField,
    private readonly terrain: Terrain,
  ) {}

  // ---------------------------------------------------------------- terrain shaping

  enter(x: number, z: number): void {
    const rx = x >> REGION_SHIFT;
    const rz = z >> REGION_SHIFT;
    if (rx !== this.regionX || rz !== this.regionZ) {
      this.region = this.regionAt(rx, rz);
      this.regionX = rx;
      this.regionZ = rz;
    }
  }

  shape(x: number, z: number, h: number): number {
    const region = this.region;
    let built = false;
    const pads = region.pads;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i] as Pad;
      const dx = x - p.x;
      const dz = z - p.z;
      const reach = p.r + p.blend;
      const d2 = dx * dx + dz * dz;
      if (d2 >= reach * reach) continue;
      const d = Math.sqrt(d2);
      if (d <= p.r) {
        h = padTop(p, x, z) + 0.5;
      } else {
        const t = (d - p.r) / p.blend;
        h += (p.y + 0.5 - h) * (1 - t * t * (3 - 2 * t));
      }
      if (d <= p.r + TREE_CLEARANCE) built = true;
    }
    const roads = region.roads;
    for (let i = 0; i < roads.length && !built; i++) {
      const r = roads[i] as Road;
      if (roadDistance(r, x, z) <= r.hw + TREE_CLEARANCE - 1) built = true;
    }
    this.built = built;
    return h;
  }

  ground(x: number, z: number): number {
    this.terrain.sample(x, z);
    return this.terrain.ground;
  }

  // ---------------------------------------------------------------- planning and indexing

  planOf(site: ZoneSite): ZonePlan {
    const key = (site.cx + KEY_SPAN / 2) * KEY_SPAN + (site.cz + KEY_SPAN / 2);
    let plan = this.plans.get(key);
    if (plan) return plan;
    if (this.plans.size >= 256) this.plans.clear();
    // Planning looks at the natural terrain: with the shaper detached, sampling cannot re-enter this class.
    const terrain = this.terrain;
    terrain.shaper = null;
    try {
      plan = planZone(this.seed, this.zones, terrain, site);
    } finally {
      terrain.shaper = this;
    }
    this.plans.set(key, plan);
    return plan;
  }

  private regionAt(rx: number, rz: number): Region {
    const key = (rx + KEY_SPAN / 2) * KEY_SPAN + (rz + KEY_SPAN / 2);
    let region = this.regions.get(key);
    if (region) return region;
    if (this.regions.size >= 4096) this.regions.clear();
    const x0 = rx * REGION;
    const z0 = rz * REGION;
    const zones = this.zones;
    // Planning keeps every place on a PROBE grid cell that its zone owns entirely, so these probes
    // find the zone of every place that can reach into the region.
    const sites: ZoneSite[] = [];
    for (let z = z0 - POI_REACH; z <= z0 + REGION + POI_REACH; z += PROBE) {
      for (let x = x0 - POI_REACH; x <= x0 + REGION + POI_REACH; x += PROBE) {
        const site = zones.siteOf(x, z);
        if (!sites.includes(site)) sites.push(site);
      }
    }
    region = { pads: [], roads: [], pois: [] };
    const x1 = x0 + REGION - 1;
    const z1 = z0 + REGION - 1;
    for (const site of sites) {
      const plan = this.planOf(site);
      for (const poi of plan.pois) {
        const p = poi.pad;
        const padReach = p.r + p.blend;
        if (p.x + padReach >= x0 && p.x - padReach <= x1 && p.z + padReach >= z0 && p.z - padReach <= z1) region.pads.push(p);
        if (poi.x + poi.reach >= x0 && poi.x - poi.reach <= x1 && poi.z + poi.reach >= z0 && poi.z - poi.reach <= z1) region.pois.push(poi);
      }
      for (const r of plan.roads) {
        const m = r.hw + TREE_CLEARANCE;
        if (Math.max(r.x1, r.x2) + m >= x0 && Math.min(r.x1, r.x2) - m <= x1 && Math.max(r.z1, r.z2) + m >= z0 && Math.min(r.z1, r.z2) - m <= z1) {
          region.roads.push(r);
        }
      }
    }
    // A canonical order, so that overlapping pads and structures combine the same way in every region.
    region.pads.sort((a, b) => a.x - b.x || a.z - b.z);
    region.pois.sort((a, b) => a.x - b.x || a.z - b.z);
    region.roads.sort((a, b) => a.x1 - b.x1 || a.z1 - b.z1);
    if (region.pads.length + region.roads.length + region.pois.length === 0) region = EMPTY;
    this.regions.set(key, region);
    return region;
  }

  // ---------------------------------------------------------------- chunk stamping

  /** Paint roads and copy every structure that reaches into the chunk. `grid` holds the chunk's final terrain. */
  stamp(blocks: Uint8Array, grid: ChunkGrid): void {
    const x0 = grid.x0;
    const z0 = grid.z0;
    const region = this.regionAt(x0 >> REGION_SHIFT, z0 >> REGION_SHIFT);
    if (region === EMPTY) return;
    for (const r of region.roads) this.paintRoad(blocks, grid, r);
    for (const poi of region.pois) {
      if (poi.x + poi.reach < x0 || poi.x - poi.reach >= x0 + CHUNK_SIZE || poi.z + poi.reach < z0 || poi.z - poi.reach >= z0 + CHUNK_SIZE) continue;
      this.blueprint(poi).stamp(blocks, x0, z0);
    }
  }

  private paintRoad(blocks: Uint8Array, grid: ChunkGrid, r: Road): void {
    const x0 = grid.x0;
    const z0 = grid.z0;
    const lx0 = Math.max(0, Math.floor(Math.min(r.x1, r.x2) - r.hw) - x0);
    const lx1 = Math.min(CHUNK_SIZE - 1, Math.ceil(Math.max(r.x1, r.x2) + r.hw) - x0);
    const lz0 = Math.max(0, Math.floor(Math.min(r.z1, r.z2) - r.hw) - z0);
    const lz1 = Math.min(CHUNK_SIZE - 1, Math.ceil(Math.max(r.z1, r.z2) + r.hw) - z0);
    for (let lz = lz0; lz <= lz1; lz++) {
      for (let lx = lx0; lx <= lx1; lx++) {
        if (roadDistance(r, x0 + lx, z0 + lz) > r.hw) continue;
        const gi = lx + GRID_MARGIN + (lz + GRID_MARGIN) * GRID_SIZE;
        if (grid.flags[gi] & COL_WET) continue;
        const at = lx | (lz << 5) | (grid.ground[gi] << 10);
        // Cave mouths stay open: a road only repaints ground that is there.
        if (blocks[at] === B.AIR) continue;
        blocks[at] = r.block;
        for (let k = 1; k <= 2; k++) {
          if (BLOCK_SHAPE[blocks[at + k * 1024]] === SHAPE_CROSS) blocks[at + k * 1024] = B.AIR;
        }
      }
    }
  }

  /** The built blocks of a place. Kept for the most recently used places only; rebuilding is cheap and exact. */
  blueprint(poi: PlannedPoi): Blueprint {
    const cache = this.blueprints;
    let bp = cache.get(poi.id);
    if (bp) {
      cache.delete(poi.id);
      cache.set(poi.id, bp);
      return bp;
    }
    switch (poi.type) {
      case 'town':
      case 'village':
      case 'outpost':
        bp = buildSettlement(poi);
        break;
      case 'boss_lair':
        bp = buildLair(poi);
        break;
      case 'dungeon':
        bp = buildDungeon(poi, this);
        break;
      default:
        bp = buildMinor(poi);
        break;
    }
    if (cache.size >= MAX_BLUEPRINTS) cache.delete(cache.keys().next().value as string);
    cache.set(poi.id, bp);
    return bp;
  }

  // ---------------------------------------------------------------- queries

  poisInArea(minX: number, minZ: number, maxX: number, maxZ: number): Poi[] {
    const out: Poi[] = [];
    // Anchors sit within about half a zone of their grid position, and places within PLAN_REACH of their anchor.
    const margin = PLAN_REACH + ZONE_SIZE * 0.5;
    const cz0 = Math.floor((minZ - margin) / ZONE_SIZE);
    const cz1 = Math.ceil((maxZ + margin) / ZONE_SIZE);
    const cx0 = Math.floor((minX - margin) / ZONE_SIZE) - 1;
    const cx1 = Math.ceil((maxX + margin) / ZONE_SIZE);
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const site = this.zones.siteAt(cx, cz);
        if (site.ax < minX - PLAN_REACH || site.ax > maxX + PLAN_REACH || site.az < minZ - PLAN_REACH || site.az > maxZ + PLAN_REACH) continue;
        for (const poi of this.planOf(site).pois) {
          if (poi.x >= minX && poi.x <= maxX && poi.z >= minZ && poi.z <= maxZ) out.push(publicPoi(poi));
        }
      }
    }
    return out;
  }

  /** The planned place with an id, or undefined when the id is malformed or names nothing. */
  find(poiId: string): PlannedPoi | undefined {
    const m = POI_ID.exec(poiId);
    if (!m) return undefined;
    const poi = this.planOf(this.zones.siteAt(Number(m[1]), Number(m[2]))).pois[Number(m[3])];
    return poi && poi.id === poiId ? poi : undefined;
  }

  poiDetail(poiId: string): PoiDetail | undefined {
    const cached = this.details.get(poiId);
    if (cached) return { poi: { ...cached.poi }, markers: cached.markers.map(copyMarker) };
    const poi = this.find(poiId);
    if (!poi) return undefined;
    const detail: PoiDetail = { poi: publicPoi(poi), markers: this.blueprint(poi).markers.map(copyMarker) };
    if (this.details.size >= 512) this.details.clear();
    this.details.set(poiId, detail);
    return { poi: { ...detail.poi }, markers: detail.markers.map(copyMarker) };
  }
}

const copyMarker = (m: PoiMarker): PoiMarker => ({ ...m });

function publicPoi(p: PlannedPoi): Poi {
  return { id: p.id, type: p.type, name: p.name, x: p.x, y: p.y, z: p.z, radius: p.radius, zoneId: p.zoneId, level: p.level, variant: p.variant };
}

/** Distance from a column to a road's centre line. */
function roadDistance(r: Road, x: number, z: number): number {
  const ex = r.x2 - r.x1;
  const ez = r.z2 - r.z1;
  const len2 = ex * ex + ez * ez;
  let t = len2 > 0 ? ((x - r.x1) * ex + (z - r.z1) * ez) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - r.x1 - ex * t, z - r.z1 - ez * t);
}
