import type { VfxCue, VfxName } from '../../../core/event-types';
import { type Emitter, ST } from './emitters';
import {
  STREAM_COLUMN, STREAM_DUST, STREAM_EMBER, STREAM_FIRE, STREAM_FROST, STREAM_HEAL, STREAM_MAGIC, STREAM_NATURE, STREAM_RADIANT, STREAM_SHADOW,
  STREAM_SHOCK, STREAM_SMOKE, STREAM_TRAIL, type StreamKind,
} from './streams';
import { type DecalShape, SHAPE_CIRCLE, SHAPE_CONE, SHAPE_LINE } from './telegraph-shape';
import { DECAL_RING, DECAL_TELEGRAPH, DECAL_ZONE, type DecalMode } from './telegraphs';
import { linB, linG, linR, mixHex } from './util';

type Literals<T> = T extends string ? (string extends T ? never : T) : never;
/** The cue names the type lists by name, without the open-ended string member. */
export type KnownVfxName = Literals<VfxName>;

/** A cue with every optional field resolved. One instance is reused for every cue. */
export interface CueParams {
  x: number;
  y: number;
  z: number;
  /** Unit direction; (0, 0, -1) when the cue has none. */
  dx: number;
  dy: number;
  dz: number;
  hasDir: boolean;
  /** The cue's colour or the effect's default, as 0xRRGGBB and as linear channels. */
  color: number;
  r: number;
  g: number;
  b: number;
  /** The cue carried its own colour. */
  tinted: boolean;
  scale: number;
  /** -1 when absent. */
  radius: number;
  angle: number;
  length: number;
  duration: number;
  entityId: number;
  blockId: number;
  text: string;
}

/** Everything a cue can drive besides particles. The layer implements it; tests use a recording stub. */
export interface CueSink {
  readonly emit: Emitter;
  decal(
    mode: DecalMode, shape: DecalShape, x: number, y: number, z: number, dx: number, dz: number, radius: number, halfAngle: number, length: number,
    duration: number, color: number, entityId: number,
  ): void;
  arc(x: number, y: number, z: number, dx: number, dz: number, radius: number, angle: number, color: number, duration: number): void;
  label(x: number, y: number, z: number, text: string, color: number, scale: number): void;
  stream(
    kind: StreamKind, x: number, y: number, z: number, dx: number, dz: number, radius: number, length: number, duration: number, color: number,
    scale: number, entityId: number,
  ): void;
  /** Side and top colour of a block as 0xRRGGBB, or -1 for an unknown id. */
  blockColor(blockId: number, top: boolean): number;
  /** Colour of the ground under a point, or -1 when there is none. */
  groundColor(x: number, y: number, z: number): number;
}

interface CueDef {
  /** Colour when the cue has none. */
  color: number;
  run(s: CueSink, p: CueParams): void;
  /** What the effect keeps emitting when the cue has a duration (a lingering area, or a status on an entity). */
  linger?: StreamKind;
}

/** Default telegraph colour: a warning red-orange. */
export const TELEGRAPH_COLOR = 0xff5a2a;
/** A cue must last longer than this for its effect to linger. */
const LINGER_MIN = 0.3;
const DEFAULT_GROUND = 0xb9a98a;
const WHITE = 0xffffff;

const count = (base: number, p: CueParams): number => Math.max(1, Math.round(base * p.scale));
/** Particle size for a cue's scale: bigger hits throw bigger pieces, but not proportionally. */
const sized = (p: CueParams): number => 0.7 + 0.3 * p.scale;
/** The cue's radius, or the effect's own, limited to what still reads as one burst. */
const reach = (p: CueParams, fallback: number, max = 10): number => Math.min(max, p.radius > 0 ? p.radius : fallback);
const ringDecal = (s: CueSink, p: CueParams, radius: number, duration: number): void =>
  s.decal(DECAL_RING, SHAPE_CIRCLE, p.x, p.y, p.z, 0, -1, radius, Math.PI, 0, duration, p.color, -1);

const CUES: Record<KnownVfxName, CueDef> = {
  hit_spark: {
    color: 0xfff2c0,
    run(s, p) {
      if (p.hasDir) s.emit.cone(ST.spark, p.x, p.y, p.z, p.dx, p.dy + 0.3, p.dz, count(9, p), 3, 8, 0.9, p.r, p.g, p.b, sized(p));
      else s.emit.sphere(ST.spark, p.x, p.y, p.z, count(9, p), 3, 8, 1.5, 0.05, p.r, p.g, p.b, sized(p));
      s.emit.hex(ST.flash, p.x, p.y, p.z, 0, 0, 0, WHITE, 0.8 * sized(p));
    },
  },
  hit_crit: {
    color: 0xffd84a,
    run(s, p) {
      const e = s.emit;
      const size = sized(p);
      e.sphere(ST.spark, p.x, p.y, p.z, count(14, p), 5, 11, 2, 0.05, p.r, p.g, p.b, size * 1.2);
      e.sphere(ST.spark, p.x, p.y, p.z, count(5, p), 4, 9, 2, 0.05, 1, 1, 1, size);
      e.hex(ST.flash, p.x, p.y, p.z, 0, 0, 0, WHITE, 1.4 * size);
      // A three-armed star that reads as a cross-flash from any side.
      const a = e.rng.next() * Math.PI;
      const arm = 0.8 * size;
      const cx = Math.cos(a) * arm;
      const cz = Math.sin(a) * arm;
      e.segment(ST.streak, p.x - cx, p.y, p.z - cz, p.x + cx, p.y, p.z + cz, p.r, p.g, p.b, size);
      e.segment(ST.streak, p.x + cz, p.y, p.z - cx, p.x - cz, p.y, p.z + cx, p.r, p.g, p.b, size);
      e.segment(ST.streak, p.x, p.y - arm, p.z, p.x, p.y + arm, p.z, 1, 1, 1, size);
    },
  },
  hit_puff: {
    color: 0xd8d2c4,
    run(s, p) {
      s.emit.sphere(ST.puff, p.x, p.y, p.z, count(7, p), 0.6, 2, 0.6, 0.1, p.r, p.g, p.b, sized(p));
    },
  },
  dust: {
    color: DEFAULT_GROUND,
    linger: STREAM_DUST,
    run(s, p) {
      const e = s.emit;
      const color = p.tinted ? p.color : groundTint(s, p);
      const r = linR(color);
      const g = linG(color);
      const b = linB(color);
      const radius = reach(p, 0.5, 9);
      const size = sized(p);
      e.ring(ST.dust, p.x, p.y + 0.1, p.z, Math.min(40, count(8, p) + Math.round(radius * 3)), radius * 0.35, 1.5 + radius * 0.9, 0.8, r, g, b, size);
      if (radius >= 2) {
        e.disc(ST.dust, p.x, p.y + 0.05, p.z, Math.round(radius * 3), radius * 0.8, 0.2, 0.3, 1.2, r, g, b, size);
        e.sphere(ST.debris, p.x, p.y + 0.2, p.z, Math.min(12, Math.round(radius * 1.5)), 2, 5, 4, radius * 0.4, r * 0.7, g * 0.7, b * 0.7, 0.8);
      }
    },
  },
  footstep_dust: {
    color: DEFAULT_GROUND,
    run(s, p) {
      const color = p.tinted ? p.color : groundTint(s, p);
      s.emit.sphere(ST.dust, p.x, p.y + 0.05, p.z, count(3, p), 0.3, 1, 0.5, 0.15, linR(color), linG(color), linB(color), 0.55);
    },
  },
  splash: {
    color: 0xcfeaff,
    run(s, p) {
      const e = s.emit;
      e.sphere(ST.droplet, p.x, p.y, p.z, count(12, p), 1.5, 4, 4.5 * sized(p), 0.2, p.r, p.g, p.b, sized(p));
      e.ring(ST.foam, p.x, p.y + 0.03, p.z, count(10, p), 0.25 * p.scale, 1.8, 0.1, 1, 1, 1, sized(p));
    },
  },
  block_break: {
    color: 0x9a9a9a,
    run(s, p) {
      const e = s.emit;
      const side = s.blockColor(p.blockId, false);
      const top = s.blockColor(p.blockId, true);
      const n = count(14, p);
      for (let i = 0; i < n; i++) {
        // Mostly the block's side colour with some of its top, each piece a little lighter or darker.
        const color = side < 0 ? p.color : i % 4 === 0 ? top : side;
        const shade = 0.72 + 0.5 * e.rng.next();
        e.pool.spawn(
          ST.debris, p.x + e.rng.signed() * 0.35, p.y + e.rng.signed() * 0.35, p.z + e.rng.signed() * 0.35,
          e.rng.signed() * 3, e.rng.range(1.5, 5), e.rng.signed() * 3, linR(color) * shade, linG(color) * shade, linB(color) * shade, sized(p),
        );
      }
      const dust = mixHex(side < 0 ? p.color : side, WHITE, 0.25);
      e.sphere(ST.dust, p.x, p.y, p.z, 5, 0.4, 1.4, 0.4, 0.3, linR(dust), linG(dust), linB(dust), 0.9);
    },
  },
  levelup: {
    color: 0xffe07a,
    run(s, p) {
      const e = s.emit;
      e.ring(ST.spark, p.x, p.y + 0.2, p.z, 26, 0.5, 6, 2, p.r, p.g, p.b, 1.3);
      e.sphere(ST.sparkle, p.x, p.y + 1, p.z, 14, 1, 3, 2, 0.6, 1, 1, 1, 1.1);
      e.disc(ST.mote, p.x, p.y, p.z, 36, 0.8, 0.4, 3, 7, p.r, p.g, p.b, 1.4);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const x = p.x + Math.cos(a) * 0.8;
        const z = p.z + Math.sin(a) * 0.8;
        e.segment(ST.ray, x, p.y, z, x, p.y + e.rng.range(2.4, 3.8), z, p.r, p.g, p.b, 1.4);
      }
      e.hex(ST.flash, p.x, p.y + 1, p.z, 0, 0, 0, WHITE, 3);
      s.decal(DECAL_RING, SHAPE_CIRCLE, p.x, p.y, p.z, 0, -1, reach(p, 3.2), Math.PI, 0, 0.7, p.color, p.entityId);
      s.stream(STREAM_COLUMN, p.x, p.y, p.z, 0, -1, 0.75, 0, p.duration > 0 ? p.duration : 1.4, p.color, p.scale, p.entityId);
    },
  },
  heal: {
    color: 0x6dff8a,
    run(s, p) {
      s.emit.disc(ST.mote, p.x, p.y, p.z, count(8, p), 0.55, 0.6, 0.8, 2, p.r, p.g, p.b, sized(p));
      s.stream(STREAM_HEAL, p.x, p.y, p.z, 0, -1, reach(p, 0.55, 6), 0, Math.max(0.7, p.duration), p.color, p.scale, p.entityId);
    },
  },
  pickup: {
    color: 0xfff3a0,
    run(s, p) {
      s.emit.ring(ST.sparkle, p.x, p.y + 0.3, p.z, count(7, p), 0.25, 0.6, 2.4, p.r, p.g, p.b, sized(p));
      s.emit.hex(ST.flash, p.x, p.y + 0.3, p.z, 0, 0, 0, p.color, 0.5);
    },
  },
  spawn_poof: {
    color: 0xe8e4f4,
    run(s, p) {
      s.emit.sphere(ST.puff, p.x, p.y, p.z, count(14, p), 1, 3, 0.8, 0.25, p.r, p.g, p.b, 1.2 * sized(p));
      s.emit.ring(ST.sparkle, p.x, p.y, p.z, 6, 0.4, 1.5, 1.5, 1, 1, 1, 1);
    },
  },
  death_poof: {
    color: 0x8a8494,
    run(s, p) {
      const e = s.emit;
      e.sphere(ST.smoke, p.x, p.y, p.z, count(12, p), 0.8, 2.4, 1, 0.3, p.r, p.g, p.b, 0.9 * sized(p));
      e.sphere(ST.puff, p.x, p.y, p.z, count(8, p), 1.5, 3.5, 0.6, 0.2, Math.min(1, p.r * 1.6), Math.min(1, p.g * 1.6), Math.min(1, p.b * 1.6), sized(p));
      e.disc(ST.soul, p.x, p.y, p.z, 7, 0.4, 0.6, 1.2, 2.6, linR(0xe6f0ff), linG(0xe6f0ff), linB(0xe6f0ff));
      e.sphere(ST.debris, p.x, p.y, p.z, 5, 2, 4, 3, 0.2, linR(0xe8e2d0), linG(0xe8e2d0), linB(0xe8e2d0), 0.6);
    },
  },
  slash_arc: {
    color: 0xf2efe6,
    run(s, p) {
      const radius = reach(p, 2.2, 8);
      s.arc(p.x, p.y, p.z, p.dx, p.dz, radius * 0.92, p.angle > 0 ? p.angle : 2.1, p.color, p.duration > 0 ? p.duration : 0.2);
      s.emit.cone(ST.spark, p.x + p.dx * radius * 0.8, p.y, p.z + p.dz * radius * 0.8, p.dx, 0.1, p.dz, 3, 2, 5, 0.8, p.r, p.g, p.b, 0.8);
    },
  },
  sparkle: {
    color: 0xfff6c8,
    linger: STREAM_MAGIC,
    run(s, p) {
      s.emit.sphere(ST.sparkle, p.x, p.y, p.z, count(9, p), 0.3, 1.2, 0.6, p.radius > 0 ? p.radius : 0.45 * p.scale, p.r, p.g, p.b, sized(p));
    },
  },
  ember: {
    color: 0xff8a2a,
    linger: STREAM_EMBER,
    run(s, p) {
      const spread = p.radius > 0 ? p.radius * 0.7 : 0.35;
      s.emit.sphere(ST.ember, p.x, p.y, p.z, count(9, p), 0.4, 1.6, 1.2, spread, p.r, p.g, p.b, sized(p));
      s.emit.sphere(ST.flame, p.x, p.y, p.z, count(3, p), 0.2, 0.8, 0.8, spread, linR(0xffc44a), linG(0xffc44a), linB(0xffc44a), 0.7 * sized(p));
    },
  },
  smoke: {
    color: 0x6c6c72,
    linger: STREAM_SMOKE,
    run(s, p) {
      s.emit.sphere(ST.smoke, p.x, p.y, p.z, count(9, p), 0.3, 1.2, 0.8, p.radius > 0 ? p.radius * 0.6 : 0.3, p.r, p.g, p.b, sized(p));
    },
  },
  explosion_fire: {
    color: 0xff7a2a,
    linger: STREAM_FIRE,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      const flames = Math.min(48, Math.round((14 + radius * 5) * p.scale));
      e.hex(ST.flash, p.x, p.y + 0.3, p.z, 0, 0, 0, 0xfff4c8, Math.min(6, radius * 1.6));
      e.sphere(ST.flame, p.x, p.y + 0.2, p.z, flames >> 1, radius * 1.2, radius * 3.6, 1, 0.2, linR(0xffd36a), linG(0xffd36a), linB(0xffd36a), 1.2);
      e.sphere(ST.flame, p.x, p.y + 0.2, p.z, flames - (flames >> 1), radius * 1.2, radius * 3.6, 1, 0.2, p.r, p.g, p.b, 1.4);
      e.sphere(ST.smoke, p.x, p.y + 0.4, p.z, Math.min(20, Math.round(6 + radius * 2)), radius * 0.6, radius * 1.4, 1.5, 0.3, linR(0x3a3432), linG(0x3a3432), linB(0x3a3432), 1.2);
      e.sphere(ST.spark, p.x, p.y + 0.2, p.z, Math.min(26, Math.round(8 + radius * 2)), 5, 10, 3, 0.1, p.r, p.g, p.b, 1.1);
      ringDecal(s, p, radius, 0.35);
    },
  },
  explosion_frost: {
    color: 0x8fd8ff,
    linger: STREAM_FROST,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      e.hex(ST.flash, p.x, p.y + 0.3, p.z, 0, 0, 0, 0xeaf8ff, Math.min(5, radius * 1.3));
      e.sphere(ST.shard, p.x, p.y + 0.3, p.z, Math.min(40, Math.round((16 + radius * 4) * p.scale)), radius * 2, radius * 4.5, 1.5, 0.2, p.r, p.g, p.b, 1.3);
      e.sphere(ST.puff, p.x, p.y + 0.2, p.z, Math.min(20, Math.round(8 + radius * 2)), radius * 0.8, radius * 2, 0.3, 0.2, linR(0xf2fbff), linG(0xf2fbff), linB(0xf2fbff), 1.1);
      e.ring(ST.frostMote, p.x, p.y + 0.1, p.z, Math.min(40, Math.round(12 + radius * 3)), radius * 0.85, 0.5, 0.8, p.r, p.g, p.b, 1.3);
      ringDecal(s, p, radius, 0.4);
    },
  },
  shock_burst: {
    color: 0xfff27a,
    linger: STREAM_SHOCK,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      const bolts = Math.min(10, 5 + Math.round(radius));
      const y = p.y + 0.4;
      for (let i = 0; i < bolts; i++) {
        const a = ((i + e.rng.next() * 0.6) / bolts) * Math.PI * 2;
        e.bolt(ST.bolt, p.x, y, p.z, p.x + Math.cos(a) * radius, y + e.rng.range(-0.3, 0.9), p.z + Math.sin(a) * radius, 4, radius * 0.16, p.r, p.g, p.b, 1.1);
      }
      e.bolt(ST.bolt, p.x, y, p.z, p.x, y + radius * 0.9, p.z, 4, radius * 0.14, 1, 1, 1, 0.9);
      e.sphere(ST.spark, p.x, y, p.z, count(12, p), 4, 9, 2, 0.1, p.r, p.g, p.b, 1);
      e.hex(ST.flash, p.x, y, p.z, 0, 0, 0, WHITE, Math.min(4, radius));
      ringDecal(s, p, radius, 0.25);
    },
  },
  nature_burst: {
    color: 0x7bd44a,
    linger: STREAM_NATURE,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      const leaves = Math.min(36, Math.round((14 + radius * 3) * p.scale));
      e.sphere(ST.leaf, p.x, p.y + 0.3, p.z, leaves >> 1, radius, radius * 2.6, 2.5, 0.2, p.r, p.g, p.b, 1.1);
      e.sphere(ST.leaf, p.x, p.y + 0.3, p.z, leaves - (leaves >> 1), radius, radius * 2.6, 2.5, 0.2, linR(0xb8e86a), linG(0xb8e86a), linB(0xb8e86a), 1.1);
      e.disc(ST.mote, p.x, p.y, p.z, Math.min(34, Math.round(12 + radius * 3)), radius * 0.9, 0.3, 1, 3, linR(0xcfff8a), linG(0xcfff8a), linB(0xcfff8a), 1.2);
      ringDecal(s, p, radius, 0.45);
    },
  },
  shadow_burst: {
    color: 0x9a5cff,
    linger: STREAM_SHADOW,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      e.sphere(ST.wisp, p.x, p.y + 0.3, p.z, Math.min(36, Math.round((14 + radius * 3) * p.scale)), radius * 0.9, radius * 2.4, 0.4, 0.2, p.r, p.g, p.b, 1.1);
      e.sphere(ST.wisp, p.x, p.y + 0.3, p.z, 8, radius * 0.4, radius * 1.2, 0.2, 0.2, linR(0x2a1040), linG(0x2a1040), linB(0x2a1040), 1.4);
      // Motes drawn in from the rim: the burst reads as a collapse rather than a blast.
      e.ring(ST.mote, p.x, p.y + 0.1, p.z, Math.min(30, Math.round(10 + radius * 2)), radius * 0.8, -radius * 0.8, 1.5, p.r, p.g, p.b, 1);
      ringDecal(s, p, radius, 0.4);
    },
  },
  radiant_burst: {
    color: 0xfff0b0,
    linger: STREAM_RADIANT,
    run(s, p) {
      const e = s.emit;
      const radius = reach(p, 2.5);
      const rays = Math.min(16, 8 + Math.round(radius));
      for (let i = 0; i < rays; i++) {
        const a = ((i + e.rng.next() * 0.5) / rays) * Math.PI * 2;
        const x = p.x + Math.cos(a) * radius * 0.6;
        const z = p.z + Math.sin(a) * radius * 0.6;
        e.segment(ST.ray, x, p.y, z, x, p.y + e.rng.range(1.4, 2.4), z, p.r, p.g, p.b, 1.2);
      }
      e.ring(ST.mote, p.x, p.y + 0.3, p.z, Math.min(34, Math.round(14 + radius * 2)), radius * 0.2, radius * 1.6, 1.2, p.r, p.g, p.b, 1.1);
      e.sphere(ST.sparkle, p.x, p.y + 0.6, p.z, count(8, p), 0.5, 2, 1, radius * 0.5, 1, 1, 1, 1);
      e.hex(ST.flash, p.x, p.y + 0.4, p.z, 0, 0, 0, WHITE, Math.min(5, radius * 0.9));
      ringDecal(s, p, radius, 0.45);
    },
  },
  magic_ring: {
    color: 0x9fd0ff,
    linger: STREAM_MAGIC,
    run(s, p) {
      const radius = reach(p, 1.4, 14);
      s.decal(DECAL_RING, SHAPE_CIRCLE, p.x, p.y, p.z, 0, -1, radius, Math.PI, 0, p.duration > 0 ? p.duration : 0.5, p.color, p.entityId);
      s.emit.ring(ST.mote, p.x, p.y + 0.1, p.z, Math.min(40, Math.round(10 + radius * 4)), radius * 0.7, radius * 0.6, 1.6, p.r, p.g, p.b, sized(p));
    },
  },
  telegraph_circle: {
    color: TELEGRAPH_COLOR,
    run(s, p) {
      s.decal(DECAL_TELEGRAPH, SHAPE_CIRCLE, p.x, p.y, p.z, p.dx, p.dz, p.radius > 0 ? p.radius : 2, Math.PI, 0, p.duration > 0 ? p.duration : 0.6, p.color, p.entityId);
    },
  },
  telegraph_cone: {
    color: TELEGRAPH_COLOR,
    run(s, p) {
      const half = Math.min(Math.PI, (p.angle > 0 ? p.angle : Math.PI / 2) / 2);
      s.decal(DECAL_TELEGRAPH, SHAPE_CONE, p.x, p.y, p.z, p.dx, p.dz, p.radius > 0 ? p.radius : 2.5, half, 0, p.duration > 0 ? p.duration : 0.6, p.color, p.entityId);
    },
  },
  telegraph_line: {
    color: TELEGRAPH_COLOR,
    run(s, p) {
      s.decal(
        DECAL_TELEGRAPH, SHAPE_LINE, p.x, p.y, p.z, p.dx, p.dz, p.radius > 0 ? p.radius : 0.5, 0, p.length > 0 ? p.length : 6,
        p.duration > 0 ? p.duration : 0.6, p.color, p.entityId,
      );
    },
  },
  trail: {
    color: 0xdff3ff,
    run(s, p) {
      if (p.entityId >= 0) {
        s.stream(STREAM_TRAIL, p.x, p.y, p.z, p.dx, p.dz, 0, 0, p.duration > 0 ? p.duration : 0.35, p.color, p.scale, p.entityId);
        return;
      }
      const length = p.length > 0 ? p.length : 3;
      s.emit.line(
        ST.trail, p.x, p.y, p.z, p.x + p.dx * length, p.y + p.dy * length, p.z + p.dz * length, Math.min(60, Math.ceil(length * 5)), 0.12 * p.scale, 0.4,
        p.r, p.g, p.b, sized(p),
      );
    },
  },
  float_text: {
    color: WHITE,
    run(s, p) {
      if (p.text) s.label(p.x, p.y, p.z, p.text, p.tinted ? p.color : -1, p.scale);
    },
  },
  beam: {
    color: 0xfff0b0,
    run(s, p) {
      const e = s.emit;
      const length = p.length > 0 ? p.length : p.radius > 0 ? p.radius : 6;
      const life = p.duration > 0 ? p.duration : 0.2;
      const ex = p.x + p.dx * length;
      const ey = p.y + p.dy * length;
      const ez = p.z + p.dz * length;
      e.segment(ST.beam, p.x, p.y, p.z, ex, ey, ez, p.r, p.g, p.b, sized(p), life);
      e.segment(ST.beam, p.x, p.y, p.z, ex, ey, ez, 1, 1, 1, 0.45 * sized(p), life);
      e.line(ST.mote, p.x, p.y, p.z, ex, ey, ez, Math.min(40, Math.ceil(length * 2)), 0.12, 0.8, p.r, p.g, p.b, 0.9);
      e.hex(ST.flash, p.x, p.y, p.z, 0, 0, 0, p.color, 0.9);
      e.hex(ST.flash, ex, ey, ez, 0, 0, 0, p.color, 1.2);
    },
  },
};

/** The ground's colour under a cue, lightened towards dust. */
function groundTint(s: CueSink, p: CueParams): number {
  const ground = s.groundColor(p.x, p.y, p.z);
  return ground < 0 ? DEFAULT_GROUND : mixHex(ground, 0xd8ccb4, 0.35);
}

/** Every cue name with an effect of its own. */
export const CUE_NAMES = Object.keys(CUES) as KnownVfxName[];

const UNKNOWN: CueDef = {
  color: 0xcfcfcf,
  run(s, p) {
    s.emit.sphere(ST.puff, p.x, p.y, p.z, 5, 0.5, 1.5, 0.5, 0.1, p.r, p.g, p.b, 0.9);
  },
};

const params: CueParams = {
  x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: -1, hasDir: false, color: 0, r: 1, g: 1, b: 1, tinted: false, scale: 1, radius: -1, angle: -1, length: -1,
  duration: -1, entityId: -1, blockId: -1, text: '',
};
const warned = new Set<string>();

/**
 * Play a cue on a sink. Names without an effect of their own give a small neutral puff and one
 * console warning per name.
 */
export function playCue(sink: CueSink, cue: VfxCue): void {
  let def: CueDef;
  if (Object.hasOwn(CUES, cue.name)) {
    def = CUES[cue.name as KnownVfxName];
  } else {
    def = UNKNOWN;
    if (!warned.has(cue.name)) {
      warned.add(cue.name);
      console.warn(`[fx] unknown vfx cue "${cue.name}"`);
    }
  }
  const p = params;
  p.x = cue.pos.x;
  p.y = cue.pos.y;
  p.z = cue.pos.z;
  const dir = cue.dir;
  const len = dir ? Math.hypot(dir.x, dir.y, dir.z) : 0;
  p.hasDir = len > 1e-5;
  p.dx = dir && p.hasDir ? dir.x / len : 0;
  p.dy = dir && p.hasDir ? dir.y / len : 0;
  p.dz = dir && p.hasDir ? dir.z / len : -1;
  p.tinted = cue.color !== undefined;
  p.color = cue.color ?? def.color;
  p.r = linR(p.color);
  p.g = linG(p.color);
  p.b = linB(p.color);
  p.scale = cue.scale !== undefined && cue.scale > 0 ? Math.min(cue.scale, 4) : 1;
  p.radius = cue.radius !== undefined && cue.radius > 0 ? cue.radius : -1;
  p.angle = cue.angle !== undefined && cue.angle > 0 ? cue.angle : -1;
  p.length = cue.length !== undefined && cue.length > 0 ? cue.length : -1;
  p.duration = cue.duration !== undefined && cue.duration > 0 ? cue.duration : -1;
  p.entityId = cue.entityId ?? -1;
  p.blockId = cue.blockId ?? -1;
  p.text = cue.text ?? '';

  const lingers = def.linger !== undefined && p.duration > LINGER_MIN;
  if (def.linger !== undefined && p.length > 0) {
    // A strip: the burst repeats along it.
    const half = p.radius > 0 ? p.radius : 0.5;
    const steps = Math.min(6, Math.max(1, Math.round(p.length / (2 * half))));
    const x0 = p.x;
    const z0 = p.z;
    for (let i = 0; i < steps; i++) {
      const along = ((i + 0.5) / steps) * p.length;
      p.x = x0 + p.dx * along;
      p.z = z0 + p.dz * along;
      def.run(sink, p);
    }
    p.x = x0;
    p.z = z0;
  } else {
    def.run(sink, p);
  }
  if (!lingers) return;
  const following = p.entityId >= 0;
  const radius = p.radius > 0 ? p.radius : 0.5;
  const length = p.length > 0 ? p.length : 0;
  sink.stream(def.linger as StreamKind, p.x, p.y, p.z, p.dx, p.dz, radius, length, p.duration, p.color, p.scale, p.entityId);
  // An area that stays: mark its edge on the ground for as long as it lasts.
  if (!following && p.radius > 0 && cue.name !== 'magic_ring') {
    sink.decal(DECAL_ZONE, length > 0 ? SHAPE_LINE : SHAPE_CIRCLE, p.x, p.y, p.z, p.dx, p.dz, radius, Math.PI, length, p.duration, p.color, -1);
  }
}
