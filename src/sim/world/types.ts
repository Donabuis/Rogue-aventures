import type { Vec3 } from '../../core/math';

/**
 * WORLD GENERATION CONTRACT.
 *
 * A generator is a pure function of its seed: any chunk can be generated in any order, on any
 * thread, and always yields the same blocks. Features that cross chunk borders (trees, buildings,
 * dungeons) must therefore be placed from deterministic per-cell hashes, never from generation order.
 */
export interface WorldGenerator {
  readonly seed: number;
  /** Generate the block data of one chunk column: a Uint8Array of CHUNK_VOLUME block ids (see blockIndex). */
  generateChunk(cx: number, cz: number): Uint8Array;
  /**
   * Height of the natural terrain surface at a world column: the y of the top solid block, before
   * trees and structures. Cheap enough to call a few hundred times per frame (minimap, spawning, AI).
   */
  surfaceHeight(x: number, z: number): number;
  /** Biome key at a world column (see BiomeDef). */
  biomeAt(x: number, z: number): string;
  /** The zone containing a world column. Zones are the unit of difficulty, naming and liberation. */
  zoneAt(x: number, z: number): ZoneInfo;
  /** Zone by id, or undefined for a malformed id. */
  zoneById(id: string): ZoneInfo | undefined;
  /** Points of interest whose centre lies in the rectangle (inclusive). Deterministic and order-stable. */
  poisInArea(minX: number, minZ: number, maxX: number, maxZ: number): Poi[];
  /** Detailed layout of one point of interest: NPC stands, chests, spawners, boss arena. */
  poiDetail(poiId: string): PoiDetail | undefined;
  /** Where a new character first appears: a safe standable position near the origin. */
  findSpawn(): Vec3;
}

export interface ZoneInfo {
  /** Stable id, e.g. "z:3:-2". */
  id: string;
  /** Procedurally generated display name, e.g. "Thornmere Hollow". */
  name: string;
  biome: string;
  /** Recommended character level for this zone at world tier 0. Grows with distance from the origin. */
  level: number;
  /** Approximate centre of the zone. */
  center: { x: number; z: number };
  /** Approximate radius in blocks, for map drawing. */
  radius: number;
  /** True for the starting zone: no hostile spawns near the first town. */
  safe: boolean;
}

export type PoiType =
  | 'town' | 'village' | 'outpost' | 'dungeon' | 'camp' | 'ruin' | 'shrine' | 'tower' | 'cave'
  | 'boss_lair' | 'waystone' | 'treasure' | 'landmark' | 'rift' | 'mine' | 'grove';

export interface Poi {
  /** Stable id, e.g. "poi:town:12:-4". */
  id: string;
  type: PoiType;
  name: string;
  /** Centre position; y is the ground level at the centre. */
  x: number;
  y: number;
  z: number;
  /** Footprint radius in blocks. */
  radius: number;
  zoneId: string;
  level: number;
  /** Structure template or variant key used to build it. */
  variant?: string;
}

export type PoiMarkerType = 'npc' | 'chest' | 'spawner' | 'boss' | 'entrance' | 'waystone' | 'questboard' | 'station' | 'bed' | 'lore';

/** A meaningful spot inside a point of interest. The simulation turns markers into entities when the area loads. */
export interface PoiMarker {
  type: PoiMarkerType;
  x: number;
  y: number;
  z: number;
  /** Meaning depends on type: NPC role, creature key, loot table key, station kind... */
  key?: string;
  /** Count for spawners, loot tier for chests. */
  n?: number;
  yaw?: number;
}

export interface PoiDetail {
  poi: Poi;
  markers: PoiMarker[];
}

export interface RaycastHit {
  /** Block coordinates of the block that was hit. */
  x: number;
  y: number;
  z: number;
  id: number;
  /** Outward normal of the face that was entered. */
  nx: number;
  ny: number;
  nz: number;
  /** Distance from the ray origin to the hit point. */
  dist: number;
  /** Exact hit point. */
  px: number;
  py: number;
  pz: number;
}

/** What a raycast stops on. solid = blocks movement; any = every non-air, non-liquid block; liquid = also liquids. */
export type RaycastMode = 'solid' | 'any' | 'liquid';

/** Static description of a biome. Worldgen owns the list; spawning, weather, music and UI read it. */
export interface BiomeDef {
  key: string;
  name: string;
  /** 0 cold .. 1 hot, 0 dry .. 1 wet. Used for weather and for picking the biome. */
  temperature: number;
  humidity: number;
  /** Colours for the map and minimap (0xRRGGBB). */
  mapColor: number;
  /** Atmosphere tint hints for the renderer (0xRRGGBB). */
  fogColor: number;
  skyTint: number;
  /** Ambient/music mood key, e.g. 'meadow', 'forest', 'desert', 'snow', 'swamp', 'volcanic', 'fey', 'crystal', 'ocean'. */
  mood: string;
  /** Weather kinds possible here with relative weights, e.g. { clear: 6, rain: 2, storm: 1 }. */
  weather: Record<string, number>;
  /** Minimum zone level offset: harsher biomes are a few levels above their distance-based level. */
  levelBonus: number;
  tags: string[];
}
