import { P_AXIS, P_COLLIDE, P_EMISSIVE, P_PULSE, P_STRETCH, P_TWINKLE, type ParticlePool, type ParticleStyle, particleStyle } from './particles';
import { linB, linG, linR, type FxRandom } from './util';

const TAU = Math.PI * 2;

/** The particle styles of the cue, aura and projectile effects. Sizes are in blocks (one block is one metre). */
export const ST = {
  spark: particleStyle({ lifeMin: 0.16, lifeMax: 0.36, size0: 0.075, size1: 0.02, gravity: 16, drag: 1.6, stretch: 0.05, glow: 0.5, fade: 0.8, flags: P_EMISSIVE | P_STRETCH }),
  flash: particleStyle({ lifeMin: 0.07, lifeMax: 0.1, size0: 0.5, size1: 0.14, sizeJitter: 0, alpha0: 0.9, alpha1: 0, glow: 0.7, spin: 6, flags: P_EMISSIVE }),
  streak: particleStyle({ lifeMin: 0.12, lifeMax: 0.17, size0: 0.11, size1: 0.01, sizeJitter: 0, glow: 0.6, flags: P_EMISSIVE | P_AXIS }),
  puff: particleStyle({ lifeMin: 0.35, lifeMax: 0.6, size0: 0.14, size1: 0.3, alpha0: 0.85, alpha1: 0, gravity: -0.6, drag: 4, spin: 2, wind: 0.3 }),
  dust: particleStyle({ lifeMin: 0.45, lifeMax: 0.9, size0: 0.13, size1: 0.3, alpha0: 0.75, alpha1: 0, gravity: -0.4, drag: 3.2, spin: 1.5, wind: 0.4 }),
  debris: particleStyle({ lifeMin: 0.7, lifeMax: 1.2, size0: 0.17, size1: 0.05, sizeJitter: 0.35, gravity: 24, drag: 0.4, bounce: 0.42, spin: 9, flags: P_COLLIDE }),
  droplet: particleStyle({ lifeMin: 0.5, lifeMax: 0.9, size0: 0.1, size1: 0.05, gravity: 22, drag: 0.3, stretch: 0.03, flags: P_STRETCH }),
  foam: particleStyle({ lifeMin: 0.4, lifeMax: 0.75, size0: 0.12, size1: 0.24, alpha0: 0.85, alpha1: 0, drag: 4, spin: 1 }),
  flame: particleStyle({ lifeMin: 0.3, lifeMax: 0.62, size0: 0.24, size1: 0.06, endColor: 0xc83208, gravity: -5, drag: 2.2, wander: 6, glow: 0.5, spin: 4, flags: P_EMISSIVE }),
  ember: particleStyle({ lifeMin: 0.8, lifeMax: 1.7, size0: 0.07, size1: 0.03, endColor: 0xb02a0a, gravity: -1.6, drag: 1, wander: 5, wind: 0.5, glow: 0.6, flags: P_EMISSIVE | P_TWINKLE }),
  smoke: particleStyle({ lifeMin: 0.9, lifeMax: 1.7, size0: 0.2, size1: 0.5, alpha0: 0.62, alpha1: 0, gravity: -1.4, drag: 1.6, spin: 1.2, wind: 0.6 }),
  shard: particleStyle({ lifeMin: 0.3, lifeMax: 0.55, size0: 0.11, size1: 0.03, gravity: 6, drag: 2.6, stretch: 0.06, glow: 0.35, flags: P_EMISSIVE | P_STRETCH }),
  frostMote: particleStyle({ lifeMin: 0.6, lifeMax: 1.2, size0: 0.07, size1: 0.02, gravity: 1.2, drag: 2, wander: 2, glow: 0.3, flags: P_EMISSIVE | P_TWINKLE }),
  mote: particleStyle({ lifeMin: 0.5, lifeMax: 1, size0: 0.09, size1: 0.02, gravity: -2.2, drag: 1.5, glow: 0.5, flags: P_EMISSIVE }),
  leaf: particleStyle({ lifeMin: 0.8, lifeMax: 1.5, size0: 0.13, size1: 0.08, gravity: 3, drag: 2.4, wander: 7, spin: 6, wind: 0.6 }),
  wisp: particleStyle({ lifeMin: 0.5, lifeMax: 1, size0: 0.24, size1: 0.04, alpha0: 0.92, alpha1: 0, endColor: 0x120620, gravity: -0.8, drag: 3, spin: 2, flags: P_EMISSIVE }),
  ray: particleStyle({ lifeMin: 0.35, lifeMax: 0.55, size0: 0.1, size1: 0.01, alpha0: 0.95, alpha1: 0, gravity: -7, glow: 0.6, flags: P_EMISSIVE | P_AXIS }),
  bolt: particleStyle({ lifeMin: 0.1, lifeMax: 0.2, size0: 0.09, size1: 0.02, sizeJitter: 0.1, glow: 0.6, flags: P_EMISSIVE | P_AXIS }),
  /** A bolt that lingers long enough to be seen crawling over a shocked body. */
  arc: particleStyle({ lifeMin: 0.2, lifeMax: 0.34, size0: 0.08, size1: 0.02, sizeJitter: 0.1, glow: 0.6, flags: P_EMISSIVE | P_AXIS }),
  beam: particleStyle({ lifeMin: 0.2, lifeMax: 0.2, size0: 0.2, size1: 0.02, sizeJitter: 0, glow: 0.6, flags: P_EMISSIVE | P_AXIS }),
  plus: particleStyle({ lifeMin: 0.8, lifeMax: 1.2, size0: 0.075, size1: 0.03, sizeJitter: 0, alpha0: 1, alpha1: 0.15, gravity: -1.1, drag: 1.2, glow: 0.4, flags: P_EMISSIVE | P_AXIS }),
  sparkle: particleStyle({ lifeMin: 0.5, lifeMax: 1, size0: 0.11, size1: 0.04, gravity: -0.8, drag: 1.5, glow: 0.6, spin: 3, flags: P_EMISSIVE | P_TWINKLE | P_PULSE }),
  trail: particleStyle({ lifeMin: 0.25, lifeMax: 0.45, size0: 0.17, size1: 0.02, alpha0: 0.85, alpha1: 0, drag: 3, glow: 0.5, spin: 3, flags: P_EMISSIVE }),
  soul: particleStyle({ lifeMin: 0.8, lifeMax: 1.3, size0: 0.08, size1: 0.05, gravity: -2.5, drag: 1.5, wander: 3, glow: 0.6, flags: P_EMISSIVE | P_PULSE }),
  bubble: particleStyle({ lifeMin: 0.8, lifeMax: 1.6, size0: 0.07, size1: 0.11, alpha0: 0.8, alpha1: 0, gravity: -1.6, drag: 2, wander: 2, flags: P_EMISSIVE }),
  drip: particleStyle({ lifeMin: 0.5, lifeMax: 0.85, size0: 0.075, size1: 0.05, gravity: 20, bounce: 0, flags: P_COLLIDE }),
  steam: particleStyle({ lifeMin: 0.5, lifeMax: 0.9, size0: 0.12, size1: 0.3, alpha0: 0.6, alpha1: 0, gravity: -3, drag: 2, spin: 2, wind: 0.4, flags: P_EMISSIVE }),
  speed: particleStyle({ lifeMin: 0.2, lifeMax: 0.32, size0: 0.05, size1: 0.02, alpha0: 0.85, alpha1: 0, stretch: 0.14, glow: 0.5, flags: P_EMISSIVE | P_STRETCH }),
} satisfies Record<string, ParticleStyle>;

/**
 * Emitter recipes: every way the effects layer places a group of particles. Positions are world
 * coordinates, speeds are blocks per second and colours are linear-light channels. Nothing here
 * allocates, so recipes are safe to call every frame.
 */
export class Emitter {
  constructor(readonly pool: ParticlePool, readonly rng: FxRandom) {}

  /** One particle with a 0xRRGGBB colour. */
  hex(st: ParticleStyle, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, scale = 1): number {
    return this.pool.spawn(st, x, y, z, vx, vy, vz, linR(color), linG(color), linB(color), scale);
  }

  /** `n` particles thrown in every direction from a point, with extra upward speed `lift`, starting within `spread` of it. */
  sphere(
    st: ParticleStyle, x: number, y: number, z: number, n: number, speedMin: number, speedMax: number, lift: number, spread: number,
    r: number, g: number, b: number, scale = 1,
  ): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      const cy = rng.signed();
      const a = rng.next() * TAU;
      const s = Math.sqrt(1 - cy * cy);
      const cx = Math.cos(a) * s;
      const cz = Math.sin(a) * s;
      const speed = rng.range(speedMin, speedMax);
      const off = spread * rng.next();
      this.pool.spawn(st, x + cx * off, y + cy * off, z + cz * off, cx * speed, cy * speed + lift, cz * speed, r, g, b, scale);
    }
  }

  /** `n` particles on a horizontal circle, moving outwards at about `out` and upwards at about `up`. */
  ring(st: ParticleStyle, x: number, y: number, z: number, n: number, radius: number, out: number, up: number, r: number, g: number, b: number, scale = 1): void {
    const rng = this.rng;
    const start = rng.next() * TAU;
    for (let i = 0; i < n; i++) {
      const a = start + ((i + rng.next() * 0.7) / n) * TAU;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      const speed = out * rng.range(0.7, 1.3);
      this.pool.spawn(st, x + cx * radius, y, z + cz * radius, cx * speed, up * rng.range(0.6, 1.4), cz * speed, r, g, b, scale);
    }
  }

  /** `n` particles scattered over a horizontal disc and up to `height` above it, with a vertical speed in [vyMin, vyMax]. */
  disc(
    st: ParticleStyle, x: number, y: number, z: number, n: number, radius: number, height: number, vyMin: number, vyMax: number,
    r: number, g: number, b: number, scale = 1,
  ): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      const a = rng.next() * TAU;
      const d = Math.sqrt(rng.next()) * radius;
      this.pool.spawn(st, x + Math.cos(a) * d, y + rng.next() * height, z + Math.sin(a) * d, 0, rng.range(vyMin, vyMax), 0, r, g, b, scale);
    }
  }

  /** `n` particles thrown along a unit direction, each deflected by up to `spread` (0 = a jet, 1 = a wide fan). */
  cone(
    st: ParticleStyle, x: number, y: number, z: number, dx: number, dy: number, dz: number, n: number, speedMin: number, speedMax: number, spread: number,
    r: number, g: number, b: number, scale = 1,
  ): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      let vx = dx + rng.signed() * spread;
      let vy = dy + rng.signed() * spread;
      let vz = dz + rng.signed() * spread;
      const len = Math.hypot(vx, vy, vz) || 1;
      const speed = rng.range(speedMin, speedMax) / len;
      vx *= speed;
      vy *= speed;
      vz *= speed;
      this.pool.spawn(st, x, y, z, vx, vy, vz, r, g, b, scale);
    }
  }

  /** `n` particles spread along a segment, each within `jitter` of it, drifting at up to `speed`. */
  line(
    st: ParticleStyle, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, n: number, jitter: number, speed: number,
    r: number, g: number, b: number, scale = 1,
  ): void {
    const rng = this.rng;
    for (let i = 0; i < n; i++) {
      const t = (i + rng.next()) / n;
      this.pool.spawn(
        st, x0 + (x1 - x0) * t + rng.signed() * jitter, y0 + (y1 - y0) * t + rng.signed() * jitter, z0 + (z1 - z0) * t + rng.signed() * jitter,
        rng.signed() * speed, rng.signed() * speed, rng.signed() * speed, r, g, b, scale,
      );
    }
  }

  /** One box-shaped particle (a P_AXIS style) spanning a segment. `life` > 0 overrides the style's lifetime. */
  segment(
    st: ParticleStyle, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g: number, b: number, scale = 1, life = 0,
  ): void {
    const slot = this.pool.spawn(st, (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5, 0, 0, 0, r, g, b, scale);
    this.pool.setAxis(slot, x1 - x0, y1 - y0, z1 - z0);
    if (life > 0) this.pool.setLife(slot, life);
  }

  /** A jagged bolt from one point to another: `segments` straight pieces whose joints stray up to `jitter` from the line. */
  bolt(
    st: ParticleStyle, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, segments: number, jitter: number,
    r: number, g: number, b: number, scale = 1,
  ): void {
    const rng = this.rng;
    let px = x0;
    let py = y0;
    let pz = z0;
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const stray = i === segments ? 0 : jitter;
      const nx = x0 + (x1 - x0) * t + rng.signed() * stray;
      const ny = y0 + (y1 - y0) * t + rng.signed() * stray;
      const nz = z0 + (z1 - z0) * t + rng.signed() * stray;
      this.segment(st, px, py, pz, nx, ny, nz, r, g, b, scale);
      px = nx;
      py = ny;
      pz = nz;
    }
  }

  /** A plus sign that reads from every side: three crossed bars of length `size` moving together. */
  plus(st: ParticleStyle, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, r: number, g: number, b: number): void {
    const pool = this.pool;
    const scale = size / (st.size0 * 3);
    const life = this.rng.range(st.lifeMin, st.lifeMax);
    for (let axis = 0; axis < 3; axis++) {
      const slot = pool.spawn(st, x, y, z, vx, vy, vz, r, g, b, scale);
      pool.setAxis(slot, axis === 0 ? size : 0, axis === 1 ? size : 0, axis === 2 ? size : 0);
      pool.setLife(slot, life);
    }
  }
}
