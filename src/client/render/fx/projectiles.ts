import type { Entity } from '../../../core/entity';
import type { DamageType } from '../../../sim/combat/types';
import { type Emitter, ST } from './emitters';
import type { ParticleRenderer } from './particle-mesh';
import type { ParticleStyle } from './particles';
import { linB, linG, linR } from './util';

interface ProjectileLook {
  /** Linear-light colour of the trail and glow. */
  r: number;
  g: number;
  b: number;
  /** What the trail is made of, how many pieces per block flown and how large. */
  style: ParticleStyle;
  density: number;
  scale: number;
  /** Sparks or embers shed beside the trail, per second (0 for none). */
  shed: ParticleStyle | null;
  shedRate: number;
  /** Edge of the glow cube around the projectile, 0 for none. */
  glow: number;
}

const look = (color: number, style: ParticleStyle, density: number, scale: number, glow: number, shed: ParticleStyle | null = null, shedRate = 0): ProjectileLook => ({
  r: linR(color), g: linG(color), b: linB(color), style, density, scale, shed, shedRate, glow,
});

const LOOKS: Record<string, ProjectileLook> = {
  'proj:fire': look(0xff8a2a, ST.flame, 4, 0.6, 0.5, ST.ember, 10),
  'proj:frost': look(0x9fdcff, ST.frostMote, 4, 1.4, 0.44, ST.trail, 12),
  'proj:shock': look(0xfff27a, ST.spark, 3.5, 1, 0.44, ST.sparkle, 10),
  'proj:radiant': look(0xfff0b0, ST.mote, 3.5, 1.1, 0.46, ST.sparkle, 8),
  'proj:nature': look(0x7bd44a, ST.mote, 3, 1, 0.4, ST.leaf, 10),
  'proj:shadow': look(0x9a5cff, ST.wisp, 3.5, 0.5, 0.44),
  'proj:orb': look(0xb48cff, ST.trail, 4, 0.8, 0.46, ST.sparkle, 6),
  'proj:arrow': look(0xf2efe6, ST.trail, 2, 0.32, 0),
  'proj:bolt': look(0xf2efe6, ST.trail, 2, 0.38, 0),
};
/** Projectiles with a model this file does not know take the look of their damage type. */
const BY_TYPE: Record<DamageType, string> = {
  physical: 'proj:arrow', fire: 'proj:fire', frost: 'proj:frost', shock: 'proj:shock', nature: 'proj:nature', shadow: 'proj:shadow',
  radiant: 'proj:radiant', true: 'proj:orb',
};

function lookOf(e: Entity): ProjectileLook {
  const byModel = e.visual && Object.hasOwn(LOOKS, e.visual.model) ? LOOKS[e.visual.model] : undefined;
  return byModel ?? (LOOKS[BY_TYPE[e.projectile ? e.projectile.dtype : 'physical']] as ProjectileLook);
}

/** The longest stretch of flight one frame fills with trail, in seconds, and the fewest trail pieces per second for a slow projectile. */
const MAX_BACKFILL = 0.1;
const MIN_RATE = 14;

/** Trails, glows and impact bursts for projectile entities, chosen by their model. They need no cue from the simulation. */
export class Projectiles {
  constructor(private readonly emit: Emitter, private readonly renderer: ParticleRenderer) {}

  /** Draw one flying projectile at its render position: the trail since the last frame and the glow around it. */
  draw(e: Entity, x: number, y: number, z: number, dt: number, time: number): void {
    const l = lookOf(e);
    const emit = this.emit;
    const rng = emit.rng;
    const back = Math.min(dt, MAX_BACKFILL);
    const x0 = x - e.vel.x * back;
    const y0 = y - e.vel.y * back;
    const z0 = z - e.vel.z * back;
    const flown = Math.hypot(e.vel.x, e.vel.y, e.vel.z) * back;
    const n = rng.count(Math.max(MIN_RATE * dt, flown * l.density));
    if (n > 0) emit.line(l.style, x0, y0, z0, x, y, z, n, 0.05, 0.3, l.r, l.g, l.b, l.scale);
    if (l.shed) {
      for (let k = rng.count(l.shedRate * dt); k > 0; k--) {
        const t = rng.next();
        emit.pool.spawn(l.shed, x0 + (x - x0) * t, y0 + (y - y0) * t, z0 + (z - z0) * t, rng.signed() * 1.2, rng.range(0, 1.2), rng.signed() * 1.2, l.r, l.g, l.b, 0.8);
      }
    }
    if (l.glow > 0) {
      const pulse = 1 + 0.15 * Math.sin(time * 22 + e.id);
      this.renderer.cube(x, y, z, l.glow * pulse, l.r, l.g, l.b, 0.45, 0, 0, 0, time * 6 + e.id, 1, 0.85);
      this.renderer.cube(x, y, z, l.glow * 0.45 * pulse, 1, 1, 1, 0.9, 0, 0, 0, -time * 8, 1, 0.5);
    }
  }

  /** A projectile was removed (it hit something or ran out): a small burst in its colour. */
  impact(e: Entity): void {
    const l = lookOf(e);
    const emit = this.emit;
    const { x, y, z } = e.pos;
    emit.sphere(ST.spark, x, y, z, 6, 2, 6, 1, 0.05, l.r, l.g, l.b, 0.9);
    emit.sphere(l.style, x, y, z, 5, 0.6, 2.2, 0.4, 0.1, l.r, l.g, l.b, l.scale * 1.2);
    emit.pool.spawn(ST.flash, x, y, z, 0, 0, 0, l.r, l.g, l.b, 0.7);
  }
}
