import { clamp01, lerp } from '../../../core/math';

/** One axis of a critically damped spring: position, velocity and the target it last chased. */
export interface Spring {
  x: number;
  v: number;
  target: number;
}

export const createSpring = (at = 0): Spring => ({ x: at, v: 0, target: at });

/** Put a spring at rest on a position. */
export function snapSpring(s: Spring, at: number): void {
  s.x = at;
  s.v = 0;
  s.target = at;
}

/**
 * Advance a critically damped spring towards `target`. The target is taken to have moved in a straight line since
 * the previous step, and the step is the exact solution of the spring equation for that motion. So the result does
 * not depend on how the time is cut into frames: behind a target moving at constant speed the spring trails by
 * exactly speed * smoothTime at exactly that speed (no jitter from uneven frames), and it never overshoots a
 * target that stands still.
 */
export function springStep(s: Spring, target: number, smoothTime: number, dt: number): number {
  if (!(dt > 0)) return s.x;
  const omega = 2 / Math.max(1e-4, smoothTime);
  const speed = (target - s.target) / dt;
  const lag = (2 * speed) / omega;
  const decay = Math.exp(-omega * dt);
  const offset = s.x - (s.target - lag);
  const relative = s.v - speed;
  const drift = (relative + omega * offset) * dt;
  s.x = target - lag + (offset + drift) * decay;
  s.v = speed + (relative - omega * drift) * decay;
  s.target = target;
  return s.x;
}

/** Keep a spring within `maxLag` of its target (a long fall must not leave the character out of view). */
export function limitLag(s: Spring, target: number, maxLag: number): void {
  if (s.x > target + maxLag) s.x = target + maxLag;
  else if (s.x < target - maxLag) s.x = target - maxLag;
}

/** Camera distance at which the shoulder offset is at its widest. */
const SHOULDER_FULL_ZOOM = 9;
const SHOULDER_NEAR_ZOOM = 3;
export const SHOULDER_MIN = 0.32;
export const SHOULDER_MAX = 0.6;
export const LIFT_MIN = 0.3;
export const LIFT_MAX = 0.55;

const zoomT = (zoom: number): number => clamp01((zoom - SHOULDER_NEAR_ZOOM) / (SHOULDER_FULL_ZOOM - SHOULDER_NEAR_ZOOM));
/**
 * Blocks the look-at point sits to the right of the character's head: less when zoomed in, where it would push the
 * character off screen. Kept small, so that what stands straight ahead of the character is still close to the crosshair.
 */
export const shoulderOffset = (zoom: number): number => lerp(SHOULDER_MIN, SHOULDER_MAX, zoomT(zoom));
/** Blocks the look-at point sits above the character's eyes. */
export const liftOffset = (zoom: number): number => lerp(LIFT_MIN, LIFT_MAX, zoomT(zoom));

/** Trauma lost per second. */
export const SHAKE_DECAY = 1.5;
/** Largest shake rotations (radians) and offset (blocks), reached at full trauma. */
export const SHAKE_YAW = 0.035;
export const SHAKE_PITCH = 0.03;
export const SHAKE_ROLL = 0.045;
export const SHAKE_SHIFT = 0.12;

/**
 * Camera shake by trauma: impacts add trauma, it drains at a steady rate, and the shake is its square, so small
 * knocks barely register while big ones kick hard and settle smoothly.
 */
export class Shake {
  trauma = 0;

  add(amount: number): void {
    if (amount > 0) this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number): void {
    this.trauma = Math.max(0, this.trauma - SHAKE_DECAY * dt);
  }

  get strength(): number {
    return this.trauma * this.trauma;
  }
}

/** Smooth pseudo-noise in [-1, 1]: three sines that never line up. `channel` separates the axes. */
export function shakeNoise(t: number, channel: number): number {
  const p = channel * 12.9898;
  return (Math.sin(t * 31.7 + p) + Math.sin(t * 47.3 + p * 2.3) * 0.7 + Math.sin(t * 71.9 + p * 0.7) * 0.4) / 2.1;
}

/** Trauma for a hit that took `share` (0..1) of the player's maximum health. Scratches do not shake. */
export function hitTrauma(share: number, blocked: boolean): number {
  if (!(share >= 0.03)) return 0;
  return Math.min(0.8, 0.12 + share * 2.2) * (blocked ? 0.5 : 1);
}

/** Trauma for landing after falling `fallDistance` blocks. */
export function landingTrauma(fallDistance: number): number {
  return fallDistance >= 4 ? Math.min(0.6, 0.1 + (fallDistance - 4) * 0.045) : 0;
}

/** Blocks within which an explosion shakes the camera. */
export const EXPLOSION_SHAKE_RANGE = 26;
/** Trauma for an explosion `distance` blocks from the camera. */
export function explosionTrauma(distance: number): number {
  if (!(distance < EXPLOSION_SHAKE_RANGE)) return 0;
  const near = 1 - distance / EXPLOSION_SHAKE_RANGE;
  return 0.55 * near * near;
}

/** Extra degrees of field of view while moving fast. */
export const FOV_SPRINT = 5;
export const FOV_GLIDE = 7;
export const FOV_DASH = 9;
