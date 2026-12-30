import { biomes } from '../../../content';
import type { Game } from '../../../core/game';
import type { World } from '../../../sim/world/world';
import type { Settings } from '../../settings';
import type { RenderEnv } from '../core';
import { type Emitter, ST } from './emitters';
import { P_EMISSIVE, P_PULSE, P_TWINKLE, type ParticleStyle, particleStyle } from './particles';

export const MOTE_FIREFLY = 0;
export const MOTE_SEED = 1;
export const MOTE_PETAL = 2;
export const MOTE_LEAF = 3;
export const MOTE_EMBER = 4;
export const MOTE_ASH = 5;
export const MOTE_SPORE = 6;
export const MOTE_SHARD = 7;
export const MOTE_GLINT = 8;
export const MOTE_MIST = 9;
export const MOTE_DUST = 10;
export const MOTE_BUBBLE = 11;
export const MOTE_KINDS = 12;

/** Motes per second around the camera at full quality, by day and by night, for each biome mood. */
const MOODS: Record<string, ReadonlyArray<readonly [kind: number, day: number, night: number]>> = {
  meadow: [[MOTE_SEED, 2.5, 0.3], [MOTE_PETAL, 1.5, 0], [MOTE_FIREFLY, 0, 7]],
  forest: [[MOTE_SEED, 1.2, 0.2], [MOTE_LEAF, 2, 0.6], [MOTE_FIREFLY, 0, 8]],
  snow: [[MOTE_GLINT, 7, 3]],
  desert: [[MOTE_DUST, 5, 2]],
  swamp: [[MOTE_MIST, 2.5, 3], [MOTE_FIREFLY, 0, 1.5]],
  volcanic: [[MOTE_EMBER, 6, 7], [MOTE_ASH, 4, 3]],
  fey: [[MOTE_SPORE, 6, 8]],
  crystal: [[MOTE_SHARD, 5, 6]],
  ocean: [],
};
const UNDERWATER_BUBBLES = 14;

/**
 * Motes per second of each kind for a biome mood: `daylight` is 0 at night and 1 by day, and
 * `precipitation` (0..1 rain or snow) thins everything out so the motes leave the air to the weather.
 */
export function ambientRates(mood: string, daylight: number, underwater: boolean, precipitation: number, out: Float32Array): void {
  out.fill(0);
  if (underwater) {
    out[MOTE_BUBBLE] = UNDERWATER_BUBBLES;
    return;
  }
  const day = Math.min(1, Math.max(0, daylight));
  const dry = (1 - Math.min(1, Math.max(0, precipitation))) ** 2;
  const table = MOODS[mood];
  if (!table) return;
  for (let i = 0; i < table.length; i++) {
    const entry = table[i] as (typeof table)[number];
    out[entry[0]] = (entry[1] * day + entry[2] * (1 - day)) * dry;
  }
}

const QUALITY: Record<Settings['quality'], number> = { low: 0.35, medium: 0.65, high: 1 };
/** Motes appear between these distances from the camera, over ground found within this many blocks above and below it. */
const NEAR = 2.5;
const FAR = 17;
const BUBBLE_FAR = 8;
const AHEAD_SHARE = 0.65;
const AHEAD_SPREAD = 1.1;
const SEARCH_ABOVE = 3;
const SEARCH_BELOW = 12;
const BIOME_POLL = 0.5;

interface MoteLook {
  style: ParticleStyle;
  colors: readonly number[];
  /** Height above the ground it appears at, in blocks. */
  low: number;
  high: number;
  /** Starting speed: sideways spread and vertical range. */
  drift: number;
  vyMin: number;
  vyMax: number;
}

const soft = P_PULSE;
const LOOKS: MoteLook[] = [];
LOOKS[MOTE_FIREFLY] = {
  style: particleStyle({ lifeMin: 4, lifeMax: 7, size0: 0.1, size1: 0.1, drag: 1.2, wander: 2.2, glow: 0.8, flags: P_EMISSIVE | P_TWINKLE | soft }),
  colors: [0xe4ff6a, 0xf6ffa0], low: 0.4, high: 2.6, drift: 0.4, vyMin: -0.1, vyMax: 0.2,
};
LOOKS[MOTE_SEED] = {
  style: particleStyle({ lifeMin: 5, lifeMax: 8, size0: 0.05, size1: 0.05, gravity: 0.25, drag: 1, wander: 1.2, wind: 1, flags: soft }),
  colors: [0xf4f1e0, 0xffffff], low: 0.8, high: 4.5, drift: 0.3, vyMin: -0.2, vyMax: 0.3,
};
LOOKS[MOTE_PETAL] = {
  style: particleStyle({ lifeMin: 5, lifeMax: 8, size0: 0.075, size1: 0.075, gravity: 0.5, drag: 1.2, wander: 1.5, wind: 1, spin: 3, flags: soft }),
  colors: [0xffb7d5, 0xfff0f6, 0xffe27a], low: 1.2, high: 5, drift: 0.3, vyMin: -0.3, vyMax: 0.1,
};
LOOKS[MOTE_LEAF] = {
  style: particleStyle({ lifeMin: 4, lifeMax: 7, size0: 0.095, size1: 0.095, gravity: 0.9, drag: 1.2, wander: 2, wind: 0.8, spin: 4, flags: soft }),
  colors: [0x5fa03a, 0x8ab848, 0xc9a23a], low: 3, high: 7, drift: 0.3, vyMin: -0.5, vyMax: 0,
};
LOOKS[MOTE_EMBER] = {
  style: particleStyle({ lifeMin: 3, lifeMax: 5, size0: 0.065, size1: 0.04, endColor: 0x8a1c08, gravity: -0.6, drag: 0.8, wander: 2, wind: 0.6, glow: 0.6, flags: P_EMISSIVE | P_TWINKLE | soft }),
  colors: [0xff8a2a, 0xffc04a], low: 0.1, high: 3, drift: 0.3, vyMin: 0.2, vyMax: 0.9,
};
LOOKS[MOTE_ASH] = {
  style: particleStyle({ lifeMin: 5, lifeMax: 8, size0: 0.06, size1: 0.06, gravity: 0.4, drag: 1, wander: 1, wind: 1, spin: 2, flags: soft }),
  colors: [0x55504e, 0x7a7472], low: 1.5, high: 6, drift: 0.2, vyMin: -0.3, vyMax: 0,
};
LOOKS[MOTE_SPORE] = {
  style: particleStyle({ lifeMin: 5, lifeMax: 8, size0: 0.08, size1: 0.08, gravity: -0.12, drag: 1, wander: 0.9, wind: 0.3, glow: 0.5, flags: P_EMISSIVE | soft }),
  colors: [0xd9a8ff, 0x8affd6, 0xffb0f0], low: 0.3, high: 4, drift: 0.2, vyMin: 0, vyMax: 0.3,
};
LOOKS[MOTE_SHARD] = {
  style: particleStyle({ lifeMin: 2.5, lifeMax: 4, size0: 0.06, size1: 0.06, drag: 1, wander: 0.4, spin: 5, glow: 0.6, flags: P_EMISSIVE | P_TWINKLE | soft }),
  colors: [0xbfa8ff, 0x9fe8ff, 0xffffff], low: 0.3, high: 4, drift: 0.1, vyMin: -0.1, vyMax: 0.2,
};
LOOKS[MOTE_GLINT] = {
  style: particleStyle({ lifeMin: 1.2, lifeMax: 2.2, size0: 0.055, size1: 0.055, glow: 0.5, flags: P_EMISSIVE | P_TWINKLE | soft }),
  colors: [0xffffff, 0xdff2ff], low: 0.04, high: 0.3, drift: 0, vyMin: 0, vyMax: 0,
};
LOOKS[MOTE_MIST] = {
  style: particleStyle({ lifeMin: 5, lifeMax: 8, size0: 0.9, size1: 1.4, alpha0: 0.16, alpha1: 0.16, drag: 1, wind: 0.5, flags: soft }),
  colors: [0xcfd8cf, 0xb8c8c0], low: 0.4, high: 1.3, drift: 0.15, vyMin: 0, vyMax: 0.05,
};
LOOKS[MOTE_DUST] = {
  style: particleStyle({ lifeMin: 3, lifeMax: 5, size0: 0.045, size1: 0.045, alpha0: 0.85, alpha1: 0.85, gravity: 0.1, drag: 0.8, wander: 0.8, wind: 1.5, flags: soft }),
  colors: [0xe2c485, 0xd2b070], low: 0.2, high: 3, drift: 0.5, vyMin: -0.1, vyMax: 0.3,
};
LOOKS[MOTE_BUBBLE] = {
  style: particleStyle({ ...ST.bubble, lifeMin: 1.2, lifeMax: 2.2, size0: 0.09, size1: 0.15 }),
  colors: [0xdff4ff, 0xffffff], low: 0, high: 0, drift: 0.1, vyMin: 0.3, vyMax: 0.9,
};

/**
 * The y to stand at in a column, looking down from a little above the camera: under a tree this is
 * the forest floor rather than the canopy. -1 when the column is a wall or has no ground in reach.
 */
function groundNear(world: World, x: number, camY: number, z: number): number {
  let y = Math.floor(camY) + SEARCH_ABOVE;
  if (world.isSolid(x, y, z)) return -1;
  for (const end = y - SEARCH_ABOVE - SEARCH_BELOW; y > end; y--) if (world.isSolid(x, y - 1, z)) return y;
  return -1;
}

/**
 * Sparse life in the air around the camera, chosen by the biome the player stands in, the time of
 * day and whether the camera is under water. Counts follow the quality setting and drop when it
 * rains or snows.
 */
export class Ambient {
  private readonly rates = new Float32Array(MOTE_KINDS);
  private mood = '';
  private poll = 0;

  constructor(private readonly emit: Emitter) {}

  /** `facing` is the camera's heading on the XZ plane, in radians from +X. */
  update(dt: number, game: Game, env: RenderEnv, quality: Settings['quality'], camX: number, camY: number, camZ: number, facing: number): void {
    this.poll -= dt;
    if (this.poll <= 0 && game.player) {
      this.poll = BIOME_POLL;
      this.mood = biomes.find(game.world.generator.biomeAt(Math.floor(game.player.pos.x), Math.floor(game.player.pos.z)))?.mood ?? '';
    }
    ambientRates(this.mood, env.daylight, env.underwater, env.precipitation, this.rates);
    const rng = this.emit.rng;
    const world = game.world;
    const scale = QUALITY[quality] * dt;
    for (let kind = 0; kind < MOTE_KINDS; kind++) {
      const rate = this.rates[kind] as number;
      if (rate <= 0) continue;
      const look = LOOKS[kind] as MoteLook;
      for (let n = rng.count(rate * scale); n > 0; n--) {
        // Most motes appear where the camera is looking; the rest all around, so turning never finds empty air.
        const a = rng.next() < AHEAD_SHARE ? facing + rng.signed() * AHEAD_SPREAD : rng.next() * Math.PI * 2;
        // Water hides everything a few blocks away, so bubbles rise close by.
        const far = kind === MOTE_BUBBLE ? BUBBLE_FAR : FAR;
        const d = NEAR + (far - NEAR) * Math.sqrt(rng.next());
        const x = camX + Math.cos(a) * d;
        const z = camZ + Math.sin(a) * d;
        let y: number;
        if (kind === MOTE_BUBBLE) {
          y = camY + rng.range(-3, 1.5);
          if (!world.isLiquid(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
        } else {
          const ground = groundNear(world, Math.floor(x), camY, Math.floor(z));
          if (ground < 0) continue;
          y = ground + rng.range(look.low, look.high);
          if (world.isLiquid(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
        }
        this.emit.hex(
          look.style, x, y, z, rng.signed() * look.drift, rng.range(look.vyMin, look.vyMax), rng.signed() * look.drift,
          look.colors[Math.floor(rng.next() * look.colors.length)] as number,
        );
      }
    }
  }
}
