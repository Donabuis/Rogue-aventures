import type { Poi, PoiMarker } from '../types';

/**
 * A levelled patch of ground under a structure. Inside `r` the surface is exactly `y` (minus the
 * optional sunken centre, plus the optional terrace); between `r` and `r + blend` it eases back
 * into the natural terrain.
 */
export interface Pad {
  x: number;
  z: number;
  r: number;
  blend: number;
  /** The y of the top solid block on the pad. */
  y: number;
  /** Sunken centre: columns within `sinkR` lie `sink` blocks lower, rising one block per block of distance outside it. */
  sinkR: number;
  sink: number;
  /**
   * Terrace: columns further than `terraceAt` along (terraceX, terraceZ) from the centre stand two
   * blocks higher, with a one-block step in between. `terraceAt` beyond `r` means no terrace.
   */
  terraceX: number;
  terraceZ: number;
  terraceAt: number;
}

/** A strip of surface repainted as a road: a straight segment of half-width `hw`. Follows the terrain. */
export interface Road {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  hw: number;
  block: number;
}

export type SettlementSize = 'town' | 'village' | 'outpost';

/** A point of interest as planned for its zone: the public Poi plus what is needed to build it. */
export interface PlannedPoi extends Poi {
  /** Seed of everything random about this place. */
  seed: number;
  /** Biome index (Bi) of the land. */
  biome: number;
  pad: Pad;
  /** Horizontal half-extent of the blocks it may write, around (x, z). */
  reach: number;
  /** Unit direction that the place faces: towards the land's settlement (for the settlement: north). */
  faceX: number;
  faceZ: number;
  /** Settlements: directions (radians, atan2(dz, dx)) in which roads leave the plaza. */
  roadAngles: number[];
  /** The starting town of the world. */
  origin: boolean;
}

export interface ZonePlan {
  zoneId: string;
  pois: PlannedPoi[];
  roads: Road[];
}

/** A doorway of a building, recorded so tests can check its clearance. */
export interface Door {
  /** The lower of the two door cells. */
  x: number;
  y: number;
  z: number;
  /** Step from the door to the cell outside it. */
  outX: number;
  outZ: number;
}

/** One room of a dungeon, in world coordinates. `floor` is the y of the floor blocks. */
export interface DungeonRoom {
  x: number;
  z: number;
  floor: number;
  /** Interior half-sizes and height. */
  hx: number;
  hz: number;
  height: number;
  level: number;
  kind: 'entry' | 'hall' | 'stairs' | 'treasure' | 'key' | 'final';
  lit: boolean;
  parent: number;
}

export interface DungeonLayout {
  rooms: DungeonRoom[];
  /** Bottom of the entrance shaft: where a flood fill of the complex starts. */
  entry: { x: number; y: number; z: number };
  /** Number of SEALED_DOOR blocks written. */
  sealed: number;
}

export interface BuiltStructure {
  markers: PoiMarker[];
  doors: Door[];
  dungeon?: DungeonLayout;
}
