import { CHUNK_SIZE, WORLD_HEIGHT } from '../../../core/constants';
import { B } from '../../../content/blocks';
import type { PoiMarker, PoiMarkerType } from '../types';
import type { Door, DungeonLayout } from './types';

/** Stored for "carve this cell to air"; 0 means the structure leaves the cell alone. */
const CLEAR = B.BARRIER;
/** Loot tier by chest loot table; the chest that holds a dungeon's key has tier 0. */
const CHEST_TIER: Record<string, number> = { 'chest:common': 1, 'chest:rare': 2, 'chest:epic': 3 };

/**
 * The blocks of one structure, built once in world coordinates and then copied into every chunk
 * it touches. Because each chunk copies from the same volume, a structure that crosses chunk
 * borders is identical from both sides by construction.
 */
export class Blueprint {
  readonly data: Uint8Array;
  readonly markers: PoiMarker[] = [];
  readonly doors: Door[] = [];
  dungeon?: DungeonLayout;
  private readonly layer: number;

  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly z0: number,
    readonly sx: number,
    readonly sy: number,
    readonly sz: number,
  ) {
    this.layer = sx * sz;
    this.data = new Uint8Array(this.layer * sy);
  }

  /** Write a block (B.AIR carves). Writes outside the volume are dropped. */
  set(x: number, y: number, z: number, id: number): void {
    const lx = x - this.x0;
    const ly = y - this.y0;
    const lz = z - this.z0;
    if (lx < 0 || lx >= this.sx || ly < 0 || ly >= this.sy || lz < 0 || lz >= this.sz) return;
    this.data[lx + lz * this.sx + ly * this.layer] = id === B.AIR ? CLEAR : id;
  }

  /** The block this structure puts at a position, or -1 where it leaves the world alone. */
  at(x: number, y: number, z: number): number {
    const lx = x - this.x0;
    const ly = y - this.y0;
    const lz = z - this.z0;
    if (lx < 0 || lx >= this.sx || ly < 0 || ly >= this.sy || lz < 0 || lz >= this.sz) return -1;
    const v = this.data[lx + lz * this.sx + ly * this.layer];
    return v === 0 ? -1 : v === CLEAR ? B.AIR : v;
  }

  /** Fill an inclusive box; the corners may be given in any order. */
  fill(xa: number, ya: number, za: number, xb: number, yb: number, zb: number, id: number): void {
    const x0 = Math.max(Math.min(xa, xb), this.x0);
    const x1 = Math.min(Math.max(xa, xb), this.x0 + this.sx - 1);
    const y0 = Math.max(Math.min(ya, yb), this.y0);
    const y1 = Math.min(Math.max(ya, yb), this.y0 + this.sy - 1);
    const z0 = Math.max(Math.min(za, zb), this.z0);
    const z1 = Math.min(Math.max(za, zb), this.z0 + this.sz - 1);
    const v = id === B.AIR ? CLEAR : id;
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        const row = (z - this.z0) * this.sx + (y - this.y0) * this.layer - this.x0;
        for (let x = x0; x <= x1; x++) this.data[row + x] = v;
      }
    }
  }

  /** Record a marker at the centre of a block column; `y` is where feet would stand. */
  mark(type: PoiMarkerType, x: number, y: number, z: number, key?: string, n?: number, yaw?: number): void {
    const m: PoiMarker = { type, x: x + 0.5, y, z: z + 0.5 };
    if (key !== undefined) m.key = key;
    if (n !== undefined) m.n = n;
    if (yaw !== undefined) m.yaw = yaw;
    this.markers.push(m);
  }

  /** Place a functional block and the marker that stands on it. Chest markers carry their loot tier as `n`. */
  feature(type: PoiMarkerType, x: number, y: number, z: number, id: number, key?: string): void {
    this.set(x, y, z, id);
    this.mark(type, x, y + 1, z, key, type === 'chest' ? CHEST_TIER[key ?? ''] ?? 0 : undefined);
  }

  /** Copy the part of the structure that lies in the chunk whose corner is (cx0, cz0) into its blocks. */
  stamp(blocks: Uint8Array, cx0: number, cz0: number): void {
    const xa = Math.max(this.x0, cx0);
    const xb = Math.min(this.x0 + this.sx, cx0 + CHUNK_SIZE);
    const za = Math.max(this.z0, cz0);
    const zb = Math.min(this.z0 + this.sz, cz0 + CHUNK_SIZE);
    if (xa >= xb || za >= zb) return;
    const ya = Math.max(this.y0, 1);
    const yb = Math.min(this.y0 + this.sy, WORLD_HEIGHT - 1);
    const data = this.data;
    for (let y = ya; y < yb; y++) {
      for (let z = za; z < zb; z++) {
        const from = (z - this.z0) * this.sx + (y - this.y0) * this.layer - this.x0;
        const to = ((z - cz0) << 5) + (y << 10) - cx0;
        for (let x = xa; x < xb; x++) {
          const v = data[from + x];
          if (v !== 0) blocks[to + x] = v === CLEAR ? B.AIR : v;
        }
      }
    }
  }
}

/**
 * A local coordinate frame for building things that face a direction: `u` runs sideways, `v`
 * inwards from the origin along (ix, iz), `dy` up from the origin height.
 */
export class Frame {
  constructor(
    readonly bp: Blueprint,
    readonly ox: number,
    readonly oy: number,
    readonly oz: number,
    readonly ix: number,
    readonly iz: number,
  ) {}

  x(u: number, v: number): number {
    return this.ox - u * this.iz + v * this.ix;
  }

  z(u: number, v: number): number {
    return this.oz + u * this.ix + v * this.iz;
  }

  set(u: number, dy: number, v: number, id: number): void {
    this.bp.set(this.x(u, v), this.oy + dy, this.z(u, v), id);
  }

  at(u: number, dy: number, v: number): number {
    return this.bp.at(this.x(u, v), this.oy + dy, this.z(u, v));
  }

  fill(u0: number, dy0: number, v0: number, u1: number, dy1: number, v1: number, id: number): void {
    this.bp.fill(this.x(u0, v0), this.oy + dy0, this.z(u0, v0), this.x(u1, v1), this.oy + dy1, this.z(u1, v1), id);
  }

  mark(type: PoiMarkerType, u: number, dy: number, v: number, key?: string, n?: number): void {
    // Facing back out along the frame: yaw 0 looks towards -Z.
    this.bp.mark(type, this.x(u, v), this.oy + dy, this.z(u, v), key, n, Math.atan2(this.ix, this.iz));
  }

  feature(type: PoiMarkerType, u: number, dy: number, v: number, id: number, key?: string): void {
    this.bp.feature(type, this.x(u, v), this.oy + dy, this.z(u, v), id, key);
  }
}
