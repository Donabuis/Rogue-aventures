import { linB, linG, linR, type FxRandom } from './util';

/** Drawn unlit: keeps its colour at night and in caves. Without it the particle takes the sun and sky light. */
export const P_EMISSIVE = 1;
/** Stops on solid blocks and bounces (debris, drips). */
export const P_COLLIDE = 2;
/** Stretched along its velocity into a streak (sparks, shards). */
export const P_STRETCH = 4;
/** Fades in and out over its life instead of following alpha0..alpha1 alone. */
export const P_PULSE = 8;
/** Blinks while alive (fireflies, glitter). */
export const P_TWINKLE = 16;
/** Stretched along a fixed axis set with `setAxis` (beams, bolt segments, plus signs). */
export const P_AXIS = 32;

/** How one kind of particle looks and moves. Styles are module constants, shared by every particle spawned from them. */
export interface ParticleStyle {
  /** Seconds alive, picked uniformly per particle. */
  lifeMin: number;
  lifeMax: number;
  /** Edge length in blocks at birth and at death. */
  size0: number;
  size1: number;
  /** Size variation per particle, as a fraction (0.3 = between 70% and 130%). */
  sizeJitter: number;
  alpha0: number;
  alpha1: number;
  /** Colour at death as 0xRRGGBB, or -1 to keep the birth colour multiplied by `fade`. */
  endColor: number;
  fade: number;
  /** Downward acceleration in blocks/s^2. Negative values make the particle rise (buoyancy). */
  gravity: number;
  /** Velocity lost per second (1 / (1 + drag * dt) per step). */
  drag: number;
  /** Share of the vertical speed kept after hitting the ground (P_COLLIDE). */
  bounce: number;
  /** Tumbling speed in radians per second, picked in [-spin, spin]. */
  spin: number;
  /** Seconds of travel a P_STRETCH streak covers. */
  stretch: number;
  /** Random steering in blocks/s^2 (motes, fireflies, flames). */
  wander: number;
  /** Share of the wind the particle is carried by, 0..1. */
  wind: number;
  /** 0..1 share drawn additively, so it brightens what is behind it. */
  glow: number;
  flags: number;
}

const DEFAULT_STYLE: ParticleStyle = {
  lifeMin: 0.4, lifeMax: 0.6, size0: 0.12, size1: 0.02, sizeJitter: 0.25, alpha0: 1, alpha1: 1, endColor: -1, fade: 1,
  gravity: 0, drag: 0, bounce: 0.3, spin: 0, stretch: 0, wander: 0, wind: 0, glow: 0, flags: 0,
};

export const particleStyle = (overrides: Partial<ParticleStyle>): ParticleStyle => ({ ...DEFAULT_STYLE, ...overrides });

/** Floats written per drawn cube: position and size, colour and alpha, axis and roll, emissive and glow. */
export const INSTANCE_STRIDE = 14;

export type SolidAt = (x: number, y: number, z: number) => boolean;

/**
 * A fixed pool of particles in typed arrays. Slots are handed out in a ring, so when the pool is
 * full a new particle replaces the oldest one. Nothing here allocates after construction and
 * nothing depends on three.js: `pack` writes the instance data the renderer uploads.
 *
 * Positions are stored relative to `origin` (kept near the camera) so that 32-bit floats stay
 * precise far from the world origin.
 */
export class ParticlePool {
  /** Live particles. */
  count = 0;
  originX = 0;
  originY = 0;
  originZ = 0;
  /** Bounds of the live particles written by the last `pack`, relative to the origin. Valid when it returned > 0. */
  minX = 0;
  minY = 0;
  minZ = 0;
  maxX = 0;
  maxY = 0;
  maxZ = 0;

  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly age: Float32Array;
  /** Total lifetime; 0 marks a free slot. */
  private readonly life: Float32Array;
  private readonly size0: Float32Array;
  private readonly size1: Float32Array;
  private readonly r0: Float32Array;
  private readonly g0: Float32Array;
  private readonly b0: Float32Array;
  private readonly r1: Float32Array;
  private readonly g1: Float32Array;
  private readonly b1: Float32Array;
  private readonly alpha0: Float32Array;
  private readonly alpha1: Float32Array;
  private readonly gravity: Float32Array;
  private readonly drag: Float32Array;
  private readonly bounce: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly stretch: Float32Array;
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly az: Float32Array;
  private readonly wander: Float32Array;
  private readonly wind: Float32Array;
  private readonly glow: Float32Array;
  private readonly flags: Uint8Array;
  /** Next slot to hand out, and the window [tail, tail + span) that holds every live particle. */
  private head = 0;
  private tail = 0;
  private span = 0;

  constructor(readonly capacity: number, private readonly rng: FxRandom) {
    const f = (): Float32Array => new Float32Array(capacity);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.age = f();
    this.life = f();
    this.size0 = f();
    this.size1 = f();
    this.r0 = f();
    this.g0 = f();
    this.b0 = f();
    this.r1 = f();
    this.g1 = f();
    this.b1 = f();
    this.alpha0 = f();
    this.alpha1 = f();
    this.gravity = f();
    this.drag = f();
    this.bounce = f();
    this.rot = f();
    this.spin = f();
    this.stretch = f();
    this.ax = f();
    this.ay = f();
    this.az = f();
    this.wander = f();
    this.wind = f();
    this.glow = f();
    this.flags = new Uint8Array(capacity);
  }

  /**
   * Add one particle at a world position with a velocity in blocks per second and a linear-light
   * colour. `scale` multiplies the style's size. Returns the slot, for `setAxis` and `setLife`.
   */
  spawn(st: ParticleStyle, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, scale = 1): number {
    const i = this.head;
    if (this.life[i] === 0) this.count++;
    this.head = i + 1 === this.capacity ? 0 : i + 1;
    if (this.span === this.capacity) this.tail = this.head;
    else this.span++;

    const rng = this.rng;
    this.px[i] = x - this.originX;
    this.py[i] = y - this.originY;
    this.pz[i] = z - this.originZ;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = Math.max(0.01, st.lifeMin + (st.lifeMax - st.lifeMin) * rng.next());
    const size = scale * (1 + st.sizeJitter * rng.signed());
    this.size0[i] = st.size0 * size;
    this.size1[i] = st.size1 * size;
    this.r0[i] = r;
    this.g0[i] = g;
    this.b0[i] = b;
    if (st.endColor >= 0) {
      this.r1[i] = linR(st.endColor);
      this.g1[i] = linG(st.endColor);
      this.b1[i] = linB(st.endColor);
    } else {
      this.r1[i] = r * st.fade;
      this.g1[i] = g * st.fade;
      this.b1[i] = b * st.fade;
    }
    this.alpha0[i] = st.alpha0;
    this.alpha1[i] = st.alpha1;
    this.gravity[i] = st.gravity;
    this.drag[i] = st.drag;
    this.bounce[i] = st.bounce;
    this.rot[i] = st.spin !== 0 ? rng.next() * 6.283 : 0;
    this.spin[i] = st.spin * rng.signed();
    this.stretch[i] = st.stretch;
    this.ax[i] = 0;
    this.ay[i] = 0;
    this.az[i] = 0;
    this.wander[i] = st.wander;
    this.wind[i] = st.wind;
    this.glow[i] = st.glow;
    this.flags[i] = st.flags;
    return i;
  }

  /** Give a P_AXIS particle its axis: the vector's length is the particle's length along it, in blocks. */
  setAxis(slot: number, ax: number, ay: number, az: number): void {
    this.ax[slot] = ax;
    this.ay[slot] = ay;
    this.az[slot] = az;
  }

  /** Override the lifetime the style picked, for effects whose length comes from a cue. */
  setLife(slot: number, seconds: number): void {
    this.life[slot] = Math.max(0.01, seconds);
  }

  /** Advance every live particle. `solidAt` (world coordinates) is asked only for falling P_COLLIDE particles. */
  update(dt: number, solidAt: SolidAt | null, windX: number, windZ: number): void {
    const cap = this.capacity;
    const { px, py, pz, vx, vy, vz, age, life, flags } = this;
    for (let n = 0, i = this.tail; n < this.span; n++, i = i + 1 === cap ? 0 : i + 1) {
      const total = life[i] as number;
      if (total === 0) continue;
      const a = (age[i] as number) + dt;
      if (a >= total) {
        life[i] = 0;
        this.count--;
        continue;
      }
      age[i] = a;
      let sx = vx[i] as number;
      let sy = vy[i] as number;
      let sz = vz[i] as number;
      const drag = this.drag[i] as number;
      if (drag > 0) {
        const k = 1 / (1 + drag * dt);
        sx *= k;
        sy *= k;
        sz *= k;
      }
      sy -= (this.gravity[i] as number) * dt;
      const wander = this.wander[i] as number;
      if (wander > 0) {
        const phase = a * 2.3 + i * 1.618;
        sx += Math.sin(phase) * wander * dt;
        sy += Math.sin(phase * 1.37 + 1.1) * wander * 0.5 * dt;
        sz += Math.cos(phase * 0.83) * wander * dt;
      }
      const carried = this.wind[i] as number;
      const x = (px[i] as number) + (sx + windX * carried) * dt;
      let y = (py[i] as number) + sy * dt;
      const z = (pz[i] as number) + (sz + windZ * carried) * dt;
      if (sy < 0 && solidAt !== null && ((flags[i] as number) & P_COLLIDE) !== 0) {
        const half = (this.size0[i] as number) * 0.5;
        const bottom = y - half + this.originY;
        if (solidAt(x + this.originX, bottom, z + this.originZ)) {
          y = Math.floor(bottom) + 1 - this.originY + half;
          sy = -sy * (this.bounce[i] as number);
          if (sy < 1) sy = 0;
          sx *= 0.55;
          sz *= 0.55;
          this.spin[i] = (this.spin[i] as number) * 0.4;
        }
      }
      px[i] = x;
      py[i] = y;
      pz[i] = z;
      vx[i] = sx;
      vy[i] = sy;
      vz[i] = sz;
      this.rot[i] = (this.rot[i] as number) + (this.spin[i] as number) * dt;
    }
    while (this.span > 0 && life[this.tail] === 0) {
      this.tail = this.tail + 1 === cap ? 0 : this.tail + 1;
      this.span--;
    }
  }

  /**
   * Write one instance per live particle into `out` starting at instance `first`, and record their
   * bounds. Returns the number written.
   */
  pack(out: Float32Array, first: number): number {
    const cap = this.capacity;
    let o = first * INSTANCE_STRIDE;
    let written = 0;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let n = 0, i = this.tail; n < this.span; n++, i = i + 1 === cap ? 0 : i + 1) {
      const total = this.life[i] as number;
      if (total === 0) continue;
      const age = this.age[i] as number;
      const t = age / total;
      const f = this.flags[i] as number;
      const x = this.px[i] as number;
      const y = this.py[i] as number;
      const z = this.pz[i] as number;
      let alpha = (this.alpha0[i] as number) + ((this.alpha1[i] as number) - (this.alpha0[i] as number)) * t;
      if ((f & P_PULSE) !== 0) alpha *= Math.sin(Math.PI * t);
      if ((f & P_TWINKLE) !== 0) alpha *= 0.55 + 0.45 * Math.sin(age * 9 + i * 2.4);
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = z;
      out[o + 3] = (this.size0[i] as number) + ((this.size1[i] as number) - (this.size0[i] as number)) * t;
      out[o + 4] = (this.r0[i] as number) + ((this.r1[i] as number) - (this.r0[i] as number)) * t;
      out[o + 5] = (this.g0[i] as number) + ((this.g1[i] as number) - (this.g0[i] as number)) * t;
      out[o + 6] = (this.b0[i] as number) + ((this.b1[i] as number) - (this.b0[i] as number)) * t;
      out[o + 7] = alpha;
      if ((f & P_STRETCH) !== 0) {
        const s = this.stretch[i] as number;
        out[o + 8] = (this.vx[i] as number) * s;
        out[o + 9] = (this.vy[i] as number) * s;
        out[o + 10] = (this.vz[i] as number) * s;
      } else if ((f & P_AXIS) !== 0) {
        out[o + 8] = this.ax[i] as number;
        out[o + 9] = this.ay[i] as number;
        out[o + 10] = this.az[i] as number;
      } else {
        out[o + 8] = 0;
        out[o + 9] = 0;
        out[o + 10] = 0;
      }
      out[o + 11] = this.rot[i] as number;
      out[o + 12] = f & P_EMISSIVE;
      out[o + 13] = this.glow[i] as number;
      o += INSTANCE_STRIDE;
      written++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    this.minX = minX;
    this.minY = minY;
    this.minZ = minZ;
    this.maxX = maxX;
    this.maxY = maxY;
    this.maxZ = maxZ;
    return written;
  }

  /** Move the origin, keeping every particle where it is in the world. */
  rebase(x: number, y: number, z: number): void {
    const dx = this.originX - x;
    const dy = this.originY - y;
    const dz = this.originZ - z;
    this.originX = x;
    this.originY = y;
    this.originZ = z;
    const cap = this.capacity;
    for (let n = 0, i = this.tail; n < this.span; n++, i = i + 1 === cap ? 0 : i + 1) {
      this.px[i] = (this.px[i] as number) + dx;
      this.py[i] = (this.py[i] as number) + dy;
      this.pz[i] = (this.pz[i] as number) + dz;
    }
  }

  clear(): void {
    this.life.fill(0);
    this.count = 0;
    this.head = 0;
    this.tail = 0;
    this.span = 0;
  }
}
