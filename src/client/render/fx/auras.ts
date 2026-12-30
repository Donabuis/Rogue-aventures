import type { Entity } from '../../../core/entity';
import { statuses } from '../../../content';
import type { StatusDef } from '../../../sim/combat/types';
import { type Emitter, ST } from './emitters';
import type { ParticleRenderer } from './particle-mesh';
import { linB, linG, linR } from './util';

export const AURA_NONE = 0;
export const AURA_BURN = 1;
export const AURA_BLEED = 2;
export const AURA_POISON = 3;
export const AURA_CHILL = 4;
export const AURA_FROZEN = 5;
export const AURA_SHOCK = 6;
export const AURA_STUN = 7;
export const AURA_ROOT = 8;
export const AURA_STEALTH = 9;
export const AURA_FORTIFIED = 10;
export const AURA_SHIELDED = 11;
export const AURA_HASTE = 12;
export const AURA_REGEN = 13;
export const AURA_ENRAGED = 14;
export const AURA_MARKED = 15;

const BY_KEY: Record<string, number> = {
  burn: AURA_BURN, bleed: AURA_BLEED, poison: AURA_POISON, chill: AURA_CHILL, frozen: AURA_FROZEN, shock: AURA_SHOCK, stun: AURA_STUN, root: AURA_ROOT,
  stealth: AURA_STEALTH, fortified: AURA_FORTIFIED, shielded: AURA_SHIELDED, haste: AURA_HASTE, regen: AURA_REGEN, enraged: AURA_ENRAGED,
  marked: AURA_MARKED,
};
type StatusFlag = NonNullable<StatusDef['flags']>[number];
/** Statuses from content packs get the aura of what they do. */
const BY_FLAG: Partial<Record<StatusFlag, number>> = {
  burning: AURA_BURN, frozen: AURA_FROZEN, stun: AURA_STUN, root: AURA_ROOT, stealth: AURA_STEALTH, shielded: AURA_SHIELDED,
};
const cache = new Map<string, number>();

/** The aura drawn for a status key: by name for the built-in statuses, otherwise by the status' flags. */
export function auraOf(key: string): number {
  let aura = cache.get(key);
  if (aura !== undefined) return aura;
  aura = Object.hasOwn(BY_KEY, key) ? (BY_KEY[key] as number) : AURA_NONE;
  if (aura === AURA_NONE) {
    const flags = statuses.find(key)?.flags;
    if (flags) for (const flag of flags) aura = aura || (BY_FLAG[flag] ?? AURA_NONE);
  }
  cache.set(key, aura);
  return aura;
}

const TAU = Math.PI * 2;
/** Entities whose shell is lit up by a recent hit. */
const FLASH_SLOTS = 16;
const FLASH_TIME = 0.28;

const lin = (hex: number): readonly [number, number, number] => [linR(hex), linG(hex), linB(hex)];
const C = {
  flameHot: 0xffd36a, flame: 0xff7a2a, blood: lin(0xe0241c), poison: lin(0x6fdc3c), frost: lin(0xbfeaff), ice: lin(0x9fdcff), shock: lin(0xfff27a),
  star: lin(0xffe45a), vine: lin(0x3f8a3a), vineLeaf: lin(0x6cc04a), shimmer: lin(0xbfc8e8), fortified: lin(0xffd27a), shield: lin(0x7fd8ff),
  haste: lin(0xfff6c0), regen: lin(0x5cf07a), rage: lin(0xff3a2a), mark: lin(0xff4a4a),
};

/**
 * Ongoing status effects shown on the entities that carry them: a few particles per second per
 * status, plus cubes drawn for a single frame for the parts that must stay attached (shells, the
 * stars of a stun, vines, the mark).
 */
export class Auras {
  private readonly flashId = new Int32Array(FLASH_SLOTS).fill(-1);
  private readonly flashLeft = new Float32Array(FLASH_SLOTS);
  private cursor = 0;
  /** The point last picked by `spot`. */
  private sx = 0;
  private sy = 0;
  private sz = 0;

  constructor(private readonly emit: Emitter, private readonly renderer: ParticleRenderer) {}

  /** An entity was hit: its shell, if it has one, flashes. */
  hit(entityId: number): void {
    for (let i = 0; i < FLASH_SLOTS; i++) {
      if (this.flashId[i] === entityId) {
        this.flashLeft[i] = FLASH_TIME;
        return;
      }
    }
    this.flashId[this.cursor] = entityId;
    this.flashLeft[this.cursor] = FLASH_TIME;
    this.cursor = (this.cursor + 1) % FLASH_SLOTS;
  }

  update(dt: number): void {
    for (let i = 0; i < FLASH_SLOTS; i++) {
      if ((this.flashLeft[i] as number) > 0) this.flashLeft[i] = (this.flashLeft[i] as number) - dt;
      else this.flashId[i] = -1;
    }
  }

  clear(): void {
    this.flashId.fill(-1);
    this.flashLeft.fill(0);
  }

  /** Draw the auras of one entity at its render position (feet centre). `time` drives the attached parts. */
  entity(e: Entity, x: number, y: number, z: number, dt: number, time: number): void {
    const list = e.combat ? e.combat.statuses : null;
    if (!list || list.length === 0) return;
    const radius = e.body ? e.body.radius : 0.4;
    const height = e.body ? e.body.height : 1;
    for (let i = 0; i < list.length; i++) {
      const status = list[i] as (typeof list)[number];
      const aura = auraOf(status.key);
      if (aura !== AURA_NONE) this.draw(aura, e, x, y, z, radius, height, Math.sqrt(Math.min(3, Math.max(1, status.stacks))), dt, time);
    }
  }

  private flash(entityId: number): number {
    for (let i = 0; i < FLASH_SLOTS; i++) if (this.flashId[i] === entityId) return Math.max(0, (this.flashLeft[i] as number) / FLASH_TIME);
    return 0;
  }

  /** A translucent box around the body. */
  private shell(e: Entity, x: number, y: number, z: number, radius: number, height: number, color: readonly [number, number, number], alpha: number, glow: number): void {
    const flash = this.flash(e.id);
    const lift = 1 + flash * 1.5;
    this.renderer.cube(
      x, y + height * 0.5, z, radius * 2 + 0.3, Math.min(1, color[0] * lift), Math.min(1, color[1] * lift), Math.min(1, color[2] * lift),
      Math.min(0.85, alpha + flash * 0.4), 0, height + 0.25, 0, 0, 1, glow,
    );
  }

  /** Pick a random point on the body's surface into `sx`, `sy`, `sz`. */
  private spot(x: number, y: number, z: number, radius: number, height: number): void {
    const rng = this.emit.rng;
    const a = rng.next() * TAU;
    const d = radius * (0.6 + 0.5 * rng.next());
    this.sx = x + Math.cos(a) * d;
    this.sy = y + rng.next() * height * 0.9;
    this.sz = z + Math.sin(a) * d;
  }

  private draw(aura: number, e: Entity, x: number, y: number, z: number, radius: number, height: number, strength: number, dt: number, time: number): void {
    const emit = this.emit;
    const pool = emit.pool;
    const rng = emit.rng;
    switch (aura) {
      case AURA_BURN:
        for (let n = rng.count(12 * strength * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          emit.hex(ST.flame, this.sx, this.sy, this.sz, 0, rng.range(0.6, 1.6), 0, rng.next() < 0.5 ? C.flameHot : C.flame, 0.9);
        }
        for (let n = rng.count(4 * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          emit.hex(ST.ember, this.sx, y + height * 0.8, this.sz, rng.signed() * 0.5, rng.range(0.8, 1.8), rng.signed() * 0.5, C.flame, 1.3);
        }
        break;
      case AURA_BLEED:
        for (let n = rng.count(7 * strength * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          pool.spawn(ST.drip, this.sx, y + height * rng.range(0.35, 0.8), this.sz, (this.sx - x) * 1.5, 0.5, (this.sz - z) * 1.5, C.blood[0], C.blood[1], C.blood[2], 1.4);
        }
        break;
      case AURA_POISON:
        for (let n = rng.count(8 * strength * dt); n > 0; n--) {
          this.spot(x, y, z, radius * 1.2, height);
          pool.spawn(ST.bubble, this.sx, this.sy, this.sz, 0, rng.range(0.3, 0.9), 0, C.poison[0], C.poison[1], C.poison[2], 1.5);
        }
        break;
      case AURA_CHILL:
        for (let n = rng.count(8 * strength * dt); n > 0; n--) {
          this.spot(x, y, z, radius * 1.2, height);
          pool.spawn(ST.frostMote, this.sx, this.sy + 0.2, this.sz, rng.signed() * 0.3, rng.range(-0.2, 0.3), rng.signed() * 0.3, C.frost[0], C.frost[1], C.frost[2], 1.8);
        }
        break;
      case AURA_FROZEN:
        this.shell(e, x, y, z, radius, height, C.ice, 0.42, 0.15);
        for (let n = rng.count(2.5 * dt); n > 0; n--) {
          this.spot(x, y, z, radius * 1.3, height);
          pool.spawn(ST.sparkle, this.sx, this.sy, this.sz, 0, 0.2, 0, 1, 1, 1, 0.8);
        }
        break;
      case AURA_SHOCK:
        for (let n = rng.count(7 * strength * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          emit.bolt(
            ST.arc, this.sx, this.sy, this.sz, this.sx + rng.signed() * 0.7, this.sy + rng.signed() * 0.7, this.sz + rng.signed() * 0.7, 3, 0.16,
            C.shock[0], C.shock[1], C.shock[2], 0.9,
          );
        }
        for (let n = rng.count(8 * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          pool.spawn(ST.spark, this.sx, this.sy, this.sz, rng.signed() * 3, rng.range(0, 3), rng.signed() * 3, C.shock[0], C.shock[1], C.shock[2], 1.2);
        }
        break;
      case AURA_STUN: {
        const orbit = Math.max(0.35, radius * 0.8);
        for (let k = 0; k < 3; k++) {
          const ang = time * 4 + (k * TAU) / 3;
          this.renderer.cube(
            x + Math.cos(ang) * orbit, y + height + 0.35 + Math.sin(time * 6 + k * 2) * 0.05, z + Math.sin(ang) * orbit, 0.14,
            C.star[0], C.star[1], C.star[2], 1, 0, 0, 0, time * 5 + k, 1, 0.3,
          );
        }
        break;
      }
      case AURA_ROOT: {
        const ring = radius + 0.15;
        for (let k = 0; k < 6; k++) {
          const ang = (k * TAU) / 6 + 0.4;
          const cx = Math.cos(ang);
          const cz = Math.sin(ang);
          // Each vine leans in over the feet and sways a little.
          const lean = 0.28 + 0.06 * Math.sin(time * 2.6 + k * 1.7);
          const tall = 0.5 + 0.12 * Math.sin(time * 1.9 + k);
          this.renderer.cube(
            x + cx * (ring - lean * 0.5), y + tall * 0.5, z + cz * (ring - lean * 0.5), 0.1,
            C.vine[0], C.vine[1], C.vine[2], 1, -cx * lean, tall, -cz * lean, 0, 0, 0,
          );
          this.renderer.cube(x + cx * (ring - lean), y + tall, z + cz * (ring - lean), 0.13, C.vineLeaf[0], C.vineLeaf[1], C.vineLeaf[2], 1, 0, 0, 0, k, 0, 0);
        }
        break;
      }
      case AURA_STEALTH:
        for (let n = rng.count(4 * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          pool.spawn(ST.sparkle, this.sx, this.sy, this.sz, 0, 0.1, 0, C.shimmer[0], C.shimmer[1], C.shimmer[2], 0.5);
        }
        break;
      case AURA_FORTIFIED:
        this.shell(e, x, y, z, radius, height, C.fortified, 0.16, 0.3);
        break;
      case AURA_SHIELDED:
        this.shell(e, x, y, z, radius, height, C.shield, 0.2, 0.45);
        break;
      case AURA_HASTE: {
        const moving = Math.hypot(e.vel.x, e.vel.z) > 1;
        for (let n = rng.count((moving ? 14 : 6) * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          // On the move the streaks fall back along the path; at rest they shoot up from the feet.
          if (moving) pool.spawn(ST.speed, this.sx, this.sy, this.sz, -e.vel.x * 0.35, 0, -e.vel.z * 0.35, C.haste[0], C.haste[1], C.haste[2], 1.6);
          else pool.spawn(ST.speed, this.sx, y + 0.1, this.sz, 0, 3.2, 0, C.haste[0], C.haste[1], C.haste[2], 1.6);
        }
        break;
      }
      case AURA_REGEN:
        for (let n = rng.count(3 * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          emit.plus(ST.plus, this.sx, this.sy, this.sz, 0, rng.range(0.5, 1), 0, 0.24, C.regen[0], C.regen[1], C.regen[2]);
        }
        break;
      case AURA_ENRAGED:
        for (let n = rng.count(9 * dt); n > 0; n--) {
          this.spot(x, y, z, radius, height);
          pool.spawn(ST.steam, this.sx, y + height * rng.range(0.6, 1), this.sz, 0, rng.range(0.8, 1.8), 0, C.rage[0], C.rage[1], C.rage[2], 0.9);
        }
        break;
      case AURA_MARKED: {
        // A chevron pointing down at the target, turning so it reads from every side.
        const tip = y + height + 0.45 + Math.sin(time * 3) * 0.06;
        const cx = Math.cos(time * 2) * 0.2;
        const cz = Math.sin(time * 2) * 0.2;
        this.renderer.cube(x + cx * 0.5, tip + 0.13, z + cz * 0.5, 0.09, C.mark[0], C.mark[1], C.mark[2], 1, cx, 0.26, cz, 0, 1, 0.3);
        this.renderer.cube(x - cx * 0.5, tip + 0.13, z - cz * 0.5, 0.09, C.mark[0], C.mark[1], C.mark[2], 1, -cx, 0.26, -cz, 0, 1, 0.3);
      }
    }
  }
}
