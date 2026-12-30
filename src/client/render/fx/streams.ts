import type { Entity } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { type Emitter, ST } from './emitters';
import { linB, linG, linR } from './util';

/** Particles left along the path of a moving entity (dashes, thrown things). */
export const STREAM_TRAIL = 0;
/** A column of light rising around an entity (level up). */
export const STREAM_COLUMN = 1;
/** Plus signs and motes rising around an entity. */
export const STREAM_HEAL = 2;
export const STREAM_FIRE = 3;
export const STREAM_FROST = 4;
export const STREAM_SHOCK = 5;
export const STREAM_NATURE = 6;
export const STREAM_SHADOW = 7;
export const STREAM_RADIANT = 8;
export const STREAM_SMOKE = 9;
export const STREAM_EMBER = 10;
export const STREAM_DUST = 11;
export const STREAM_MAGIC = 12;
export type StreamKind =
  | typeof STREAM_TRAIL | typeof STREAM_COLUMN | typeof STREAM_HEAL | typeof STREAM_FIRE | typeof STREAM_FROST | typeof STREAM_SHOCK
  | typeof STREAM_NATURE | typeof STREAM_SHADOW | typeof STREAM_RADIANT | typeof STREAM_SMOKE | typeof STREAM_EMBER | typeof STREAM_DUST
  | typeof STREAM_MAGIC;

const MAX_STREAMS = 40;
/** Particles per second for one square block of an area stream, and the most a single stream emits. */
const AREA_RATE = 2.2;
const MAX_RATE = 70;
/** A trail does not bridge gaps longer than this (teleports, blinks). */
const TRAIL_MAX_GAP = 8;

interface Stream {
  active: boolean;
  kind: StreamKind;
  x: number;
  y: number;
  z: number;
  /** Where a trail's entity was last frame. */
  lastX: number;
  lastY: number;
  lastZ: number;
  /** Unit direction and length of a line area; length 0 for a disc. */
  dx: number;
  dz: number;
  length: number;
  radius: number;
  /** Height above `y` that particles appear in: an entity's body, or a thin layer over the ground. */
  height: number;
  /** Offset of the stream above its entity's feet. */
  offsetY: number;
  time: number;
  duration: number;
  entityId: number;
  r: number;
  g: number;
  b: number;
  scale: number;
}

const blank = (): Stream => ({
  active: false, kind: STREAM_TRAIL, x: 0, y: 0, z: 0, lastX: 0, lastY: 0, lastZ: 0, dx: 0, dz: -1, length: 0, radius: 0.5, height: 0.3, offsetY: 0,
  time: 0, duration: 0, entityId: -1, r: 1, g: 1, b: 1, scale: 1,
});

/**
 * Effects that keep emitting for a while: trails that follow an entity, the level-up column,
 * healing, and areas that burn, freeze or crackle for their duration.
 */
export class Streams {
  /** Streams running after the last update. */
  active = 0;
  private readonly slots: Stream[] = [];
  private cursor = 0;

  constructor(private readonly emit: Emitter) {
    for (let i = 0; i < MAX_STREAMS; i++) this.slots.push(blank());
  }

  /**
   * Start a stream at a world position. With an entity id it follows that entity and fills its body;
   * otherwise it covers a disc of `radius`, or with `length` a strip that long along (dx, dz).
   */
  add(
    kind: StreamKind, x: number, y: number, z: number, dx: number, dz: number, radius: number, length: number, duration: number, color: number, scale: number,
    entity: Entity | undefined,
  ): void {
    let s: Stream | undefined;
    for (let i = 0; i < MAX_STREAMS; i++) {
      if (!(this.slots[i] as Stream).active) {
        s = this.slots[i] as Stream;
        break;
      }
    }
    if (!s) {
      s = this.slots[this.cursor] as Stream;
      this.cursor = (this.cursor + 1) % MAX_STREAMS;
    }
    s.active = true;
    s.kind = kind;
    s.x = s.lastX = x;
    s.y = s.lastY = y;
    s.z = s.lastZ = z;
    s.dx = dx;
    s.dz = dz;
    s.length = length;
    s.radius = radius;
    s.time = 0;
    s.duration = duration;
    s.r = linR(color);
    s.g = linG(color);
    s.b = linB(color);
    s.scale = scale;
    if (entity) {
      const height = entity.body ? entity.body.height : 1;
      s.entityId = entity.id;
      s.offsetY = kind === STREAM_TRAIL ? Math.min(height, Math.max(0, y - entity.pos.y)) : 0;
      s.height = height;
      s.y = s.lastY = entity.pos.y + s.offsetY;
    } else {
      s.entityId = -1;
      s.offsetY = 0;
      s.height = 0.3;
    }
  }

  update(dt: number, game: Game, alpha: number): void {
    let active = 0;
    for (let i = 0; i < MAX_STREAMS; i++) {
      const s = this.slots[i] as Stream;
      if (!s.active) continue;
      s.time += dt;
      if (s.entityId >= 0) {
        const e = game.entities.get(s.entityId);
        if (!e || e.removed) {
          s.active = false;
          continue;
        }
        s.x = e.prevPos.x + (e.pos.x - e.prevPos.x) * alpha;
        s.y = e.prevPos.y + (e.pos.y - e.prevPos.y) * alpha + s.offsetY;
        s.z = e.prevPos.z + (e.pos.z - e.prevPos.z) * alpha;
      }
      if (s.time >= s.duration) {
        s.active = false;
        continue;
      }
      active++;
      if (dt > 0) this.tick(s, dt);
    }
    this.active = active;
  }

  private tick(s: Stream, dt: number): void {
    const emit = this.emit;
    const rng = emit.rng;
    const { r, g, b } = s;
    if (s.kind === STREAM_TRAIL) {
      const gap = Math.hypot(s.x - s.lastX, s.y - s.lastY, s.z - s.lastZ);
      if (gap < TRAIL_MAX_GAP) {
        const n = rng.count(gap * 5 + 6 * dt);
        if (n > 0) emit.line(ST.trail, s.lastX, s.lastY, s.lastZ, s.x, s.y, s.z, n, 0.14 * s.scale, 0.4, r, g, b, s.scale);
      }
      s.lastX = s.x;
      s.lastY = s.y;
      s.lastZ = s.z;
      return;
    }
    if (s.kind === STREAM_COLUMN) {
      // Strong at first, thinning out as the column fades.
      const strength = 1 - s.time / s.duration;
      emit.ring(ST.mote, s.x, s.y + 0.1, s.z, rng.count(110 * strength * dt), 0.75, 0, 4.6, r, g, b, 1.3);
      for (let k = rng.count(12 * strength * dt); k > 0; k--) {
        const a = rng.next() * 6.283;
        const x = s.x + Math.cos(a) * 0.8;
        const z = s.z + Math.sin(a) * 0.8;
        emit.segment(ST.ray, x, s.y, z, x, s.y + rng.range(1.6, 2.8), z, r, g, b, 1.2);
      }
      emit.disc(ST.sparkle, s.x, s.y + 0.4, s.z, rng.count(14 * dt), 0.9, 1.6, 0.5, 2, 1, 1, 0.85);
      return;
    }
    if (s.kind === STREAM_HEAL) {
      for (let k = rng.count(9 * dt); k > 0; k--) {
        const a = rng.next() * 6.283;
        const d = s.radius * (0.5 + 0.5 * rng.next());
        emit.plus(ST.plus, s.x + Math.cos(a) * d, s.y + rng.next() * s.height * 0.8, s.z + Math.sin(a) * d, 0, rng.range(0.6, 1.3), 0, 0.3 * s.scale, r, g, b);
      }
      emit.disc(ST.mote, s.x, s.y, s.z, rng.count(12 * dt), s.radius, s.height * 0.5, 0.8, 2, r, g, b, 0.8);
      return;
    }

    // Area streams: a rate that grows with the ground they cover.
    const area = s.length > 0 ? s.length * s.radius * 2 : Math.PI * s.radius * s.radius;
    let n = rng.count(Math.min(MAX_RATE, 4 + area * AREA_RATE) * dt);
    for (; n > 0; n--) {
      let x: number;
      let z: number;
      if (s.length > 0) {
        const along = rng.next() * s.length;
        const side = rng.signed() * s.radius;
        x = s.x + s.dx * along - s.dz * side;
        z = s.z + s.dz * along + s.dx * side;
      } else {
        const a = rng.next() * 6.283;
        const d = Math.sqrt(rng.next()) * s.radius;
        x = s.x + Math.cos(a) * d;
        z = s.z + Math.sin(a) * d;
      }
      const y = s.y + rng.next() * s.height;
      const pool = emit.pool;
      switch (s.kind) {
        case STREAM_FIRE:
          if (rng.next() < 0.7) emit.hex(ST.flame, x, y, z, 0, rng.range(0.5, 1.6), 0, rng.next() < 0.5 ? 0xffd36a : 0xff7a2a, 0.9 * s.scale);
          else pool.spawn(ST.ember, x, y, z, 0, rng.range(0.5, 1.5), 0, r, g, b, s.scale);
          break;
        case STREAM_FROST:
          pool.spawn(ST.frostMote, x, y + 0.2, z, rng.signed() * 0.4, rng.range(0.1, 0.8), rng.signed() * 0.4, r, g, b, 1.1 * s.scale);
          break;
        case STREAM_SHOCK:
          if (rng.next() < 0.3) emit.bolt(ST.bolt, x, y, z, x + rng.signed() * 0.7, y + rng.range(0.4, 1.1), z + rng.signed() * 0.7, 3, 0.16, r, g, b, 0.7 * s.scale);
          else pool.spawn(ST.spark, x, y, z, rng.signed() * 3, rng.range(1, 4), rng.signed() * 3, r, g, b, s.scale);
          break;
        case STREAM_NATURE:
          if (rng.next() < 0.5) pool.spawn(ST.leaf, x, y + 0.2, z, rng.signed(), rng.range(0.8, 2), rng.signed(), r, g, b, s.scale);
          else emit.hex(ST.mote, x, y, z, 0, rng.range(0.5, 1.5), 0, 0xcfff8a, 0.8 * s.scale);
          break;
        case STREAM_SHADOW:
          pool.spawn(ST.wisp, x, y, z, rng.signed() * 0.5, rng.range(0.3, 1.2), rng.signed() * 0.5, r, g, b, 0.75 * s.scale);
          break;
        case STREAM_RADIANT:
          if (rng.next() < 0.35) emit.segment(ST.ray, x, y, z, x, y + rng.range(0.5, 1.1), z, r, g, b, 0.7 * s.scale);
          else pool.spawn(ST.mote, x, y, z, 0, rng.range(0.6, 1.8), 0, r, g, b, s.scale);
          break;
        case STREAM_SMOKE:
          pool.spawn(ST.smoke, x, y, z, rng.signed() * 0.3, rng.range(0.3, 0.9), rng.signed() * 0.3, r, g, b, 0.8 * s.scale);
          break;
        case STREAM_EMBER:
          if (rng.next() < 0.35) emit.hex(ST.flame, x, y, z, 0, rng.range(0.4, 1.2), 0, 0xffb347, 0.6 * s.scale);
          else pool.spawn(ST.ember, x, y, z, rng.signed() * 0.4, rng.range(0.5, 1.6), rng.signed() * 0.4, r, g, b, s.scale);
          break;
        case STREAM_DUST:
          pool.spawn(ST.dust, x, y, z, rng.signed() * 0.6, rng.range(0.2, 0.8), rng.signed() * 0.6, r, g, b, 0.8 * s.scale);
          break;
        default:
          pool.spawn(ST.sparkle, x, y, z, 0, rng.range(0.4, 1.4), 0, r, g, b, 0.9 * s.scale);
      }
    }
  }

  clear(): void {
    for (let i = 0; i < MAX_STREAMS; i++) (this.slots[i] as Stream).active = false;
    this.active = 0;
  }
}
