import { describe, expect, it } from 'vitest';
import { B } from '../../../content/blocks';
import { FLOOR, createArena, fill } from '../../../sim/physics/test-world';
import { CAMERA_PAD, CAMERA_RADIUS, type RayWorld, easeOut, insideSolid, sweep } from './collision';
import {
  EXPLOSION_SHAKE_RANGE, LIFT_MAX, LIFT_MIN, SHAKE_DECAY, SHOULDER_MAX, SHOULDER_MIN, Shake, type Spring, explosionTrauma, hitTrauma, landingTrauma,
  createSpring, liftOffset, limitLag, shakeNoise, shoulderOffset, snapSpring, springStep,
} from './math';

describe('damped follow', () => {
  it('settles on a still target without overshooting', () => {
    const s = createSpring();
    let last = 0;
    for (let i = 0; i < 240; i++) {
      const x = springStep(s, 10, 0.1, 1 / 60);
      expect(x).toBeGreaterThanOrEqual(last);
      expect(x).toBeLessThanOrEqual(10);
      last = x;
    }
    expect(s.x).toBeCloseTo(10, 6);
    expect(s.v).toBeCloseTo(0, 6);
  });

  it('gives the same result however the time is cut into frames', () => {
    const a: Spring = { x: 2, v: -3, target: 7 };
    const b: Spring = { x: 2, v: -3, target: 7 };
    const c: Spring = { x: 2, v: -3, target: 7 };
    springStep(a, 7, 0.12, 0.1);
    for (let i = 0; i < 4; i++) springStep(b, 7, 0.12, 0.025);
    for (const dt of [0.031, 0.007, 0.05, 0.012]) springStep(c, 7, 0.12, dt);
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.v).toBeCloseTo(a.v, 9);
    expect(c.x).toBeCloseTo(a.x, 9);
  });

  it('trails a steadily moving target by speed times the smoothing time, without jitter', () => {
    const s = createSpring();
    const speed = 6;
    const time = 0.07;
    let target = 0;
    let lastStep = 0;
    for (let i = 0; i < 600; i++) {
      // Uneven frames, as on a real display.
      const dt = i % 3 === 0 ? 1 / 45 : 1 / 75;
      target += speed * dt;
      const before = s.x;
      springStep(s, target, time, dt);
      if (i > 300) {
        // The camera moves at the target's speed: its per-second rate does not wobble with the frame length.
        expect((s.x - before) / dt).toBeCloseTo(speed, 6);
      }
      lastStep = target - s.x;
    }
    expect(lastStep).toBeCloseTo(speed * time, 6);
    expect(s.v).toBeCloseTo(speed, 6);

    // The target stops dead: the camera closes the gap without swinging past it.
    for (let i = 0; i < 200; i++) {
      springStep(s, target, time, 1 / 60);
      expect(s.x).toBeLessThanOrEqual(target + 1e-9);
    }
    expect(s.x).toBeCloseTo(target, 6);
  });

  it('does not move when the frame takes no time, and survives a zero smoothing time', () => {
    const s: Spring = { x: 3, v: 5, target: 9 };
    springStep(s, 9, 0.1, 0);
    expect(s).toEqual({ x: 3, v: 5, target: 9 });
    springStep(s, 9, 0, 1 / 60);
    expect(s.x).toBeCloseTo(9, 6);
    expect(Number.isFinite(s.v)).toBe(true);
  });

  it('snaps to rest on a position', () => {
    const s: Spring = { x: 3, v: 5, target: 9 };
    snapSpring(s, -4);
    expect(s).toEqual({ x: -4, v: 0, target: -4 });
    springStep(s, -4, 0.1, 1 / 60);
    expect(s.x).toBeCloseTo(-4, 12);
  });

  it('caps how far the camera may trail', () => {
    const s = createSpring();
    limitLag(s, 10, 1.5);
    expect(s.x).toBe(8.5);
    limitLag(s, 0, 1.5);
    expect(s.x).toBe(1.5);
    limitLag(s, 1, 1.5);
    expect(s.x).toBe(1.5);
  });
});

describe('shoulder offset', () => {
  it('shrinks as the camera zooms in and is widest from the default distance out', () => {
    expect(shoulderOffset(3)).toBe(SHOULDER_MIN);
    expect(shoulderOffset(1)).toBe(SHOULDER_MIN);
    expect(shoulderOffset(9)).toBeCloseTo(SHOULDER_MAX, 9);
    expect(shoulderOffset(20)).toBeCloseTo(SHOULDER_MAX, 9);
    expect(shoulderOffset(5)).toBeGreaterThan(shoulderOffset(4));
    expect(liftOffset(3)).toBe(LIFT_MIN);
    expect(liftOffset(20)).toBeCloseTo(LIFT_MAX, 9);
    // Always to the right of and above the head, so the crosshair is clear of the body.
    expect(SHOULDER_MIN).toBeGreaterThan(0.35);
    expect(LIFT_MIN).toBeGreaterThan(0.2);
  });
});

describe('camera shake', () => {
  it('adds up, clamps at one, and drains at a steady rate', () => {
    const shake = new Shake();
    shake.add(0.5);
    shake.add(0.3);
    expect(shake.trauma).toBeCloseTo(0.8, 9);
    expect(shake.strength).toBeCloseTo(0.64, 9);
    shake.add(5);
    expect(shake.trauma).toBe(1);
    shake.add(-1);
    expect(shake.trauma).toBe(1);
    shake.update(0.2);
    expect(shake.trauma).toBeCloseTo(1 - SHAKE_DECAY * 0.2, 9);
    shake.update(10);
    expect(shake.trauma).toBe(0);
    expect(shake.strength).toBe(0);
  });

  it('noise stays within one, differs per channel and changes smoothly', () => {
    let differs = false;
    for (let t = 0; t < 20; t += 0.013) {
      const a = shakeNoise(t, 1);
      expect(Math.abs(a)).toBeLessThanOrEqual(1);
      expect(Math.abs(shakeNoise(t + 1 / 240, 1) - a)).toBeLessThan(0.5);
      if (Math.abs(a - shakeNoise(t, 2)) > 0.3) differs = true;
    }
    expect(differs).toBe(true);
  });

  it('scales with the share of health a hit took, and ignores scratches', () => {
    expect(hitTrauma(0.01, false)).toBe(0);
    expect(hitTrauma(0.05, false)).toBeGreaterThan(0.15);
    expect(hitTrauma(0.3, false)).toBeGreaterThan(hitTrauma(0.1, false));
    expect(hitTrauma(5, false)).toBe(0.8);
    expect(hitTrauma(0.3, true)).toBeCloseTo(hitTrauma(0.3, false) / 2, 9);
    expect(hitTrauma(NaN, false)).toBe(0);
  });

  it('shakes for big landings and nearby explosions only', () => {
    expect(landingTrauma(2)).toBe(0);
    expect(landingTrauma(5)).toBeGreaterThan(0.1);
    expect(landingTrauma(12)).toBeGreaterThan(landingTrauma(6));
    expect(landingTrauma(500)).toBe(0.6);
    expect(explosionTrauma(0)).toBeCloseTo(0.55, 9);
    expect(explosionTrauma(8)).toBeGreaterThan(explosionTrauma(16));
    expect(explosionTrauma(EXPLOSION_SHAKE_RANGE)).toBe(0);
    expect(explosionTrauma(100)).toBe(0);
  });
});

describe('camera collision', () => {
  const game = createArena();
  const world: RayWorld = game.world;
  /** A head position in the middle of the arena. */
  const head = { x: 0.5, y: FLOOR + 1.6, z: 0.5 };
  // A wall across the arena three blocks south of the head (its near face at z = 4), and a low ceiling slab to the east.
  fill(game, -6, FLOOR, 4, 6, FLOOR + 6, 4, B.STONE);
  fill(game, 8, FLOOR + 2, -3, 12, FLOOR + 2, 3, B.STONE);

  it('goes the whole distance in the open', () => {
    expect(sweep(world, head, 0, 0, -1, 9)).toBe(9);
    expect(sweep(world, head, -1, 0, 0, 12)).toBe(12);
    expect(sweep(world, head, 0, 1, 0, 20)).toBe(20);
    expect(sweep(world, head, 0, 0, 1, 0)).toBe(0);
  });

  it('stops short of a wall behind the character by the padding', () => {
    const d = sweep(world, head, 0, 0, 1, 9);
    expect(d).toBeCloseTo(3.5 - CAMERA_PAD, 6);
    expect(insideSolid(world, head.x, head.y, head.z + d)).toBe(false);
    // Backed right up against it there is no room at all, and the result is never negative.
    const close = { x: 0.5, y: FLOOR + 1.6, z: 3.9 };
    expect(sweep(world, close, 0, 0, 1, 9)).toBe(0);
  });

  it('stops at the floor when looking up from below the horizon', () => {
    // Camera behind and below: the ray runs down into the floor.
    const len = Math.hypot(1, 1);
    const d = sweep(world, head, 0, -1 / len, -1 / len, 9);
    expect(d).toBeLessThan(1.6 * len);
    expect(d).toBeGreaterThan(1.2);
    expect(insideSolid(world, head.x, head.y - (d / len), head.z - (d / len))).toBe(false);
  });

  it('feels for blocks beside the path, not only on its centre line', () => {
    // The wall ends at x = 6 (its end face at x = 7). A path just past the corner clears it on the centre line...
    const from = { x: 7 + CAMERA_RADIUS * 0.5, y: FLOOR + 1.6, z: 0.5 };
    expect(world.raycast(from, { x: 0, y: 0, z: 1 }, 9, 'solid')).toBeNull();
    // ...but the camera's own width does not fit past it.
    const d = sweep(world, from, 0, 0, 1, 9);
    expect(d).toBeLessThan(9);
    expect(d).toBeGreaterThan(1);
    // A path a full radius further out is clear.
    expect(sweep(world, { x: 7 + CAMERA_RADIUS * 1.2, y: FLOOR + 1.6, z: 0.5 }, 0, 0, 1, 9)).toBe(9);
  });

  it('keeps the look-at point under a low ceiling', () => {
    const under = { x: 10.5, y: FLOOR + 1.6, z: 0.5 };
    const lift = sweep(world, under, 0, 1, 0, 0.55);
    expect(lift).toBeCloseTo(0.4 - CAMERA_PAD, 6);
    expect(insideSolid(world, under.x, under.y + lift, under.z)).toBe(false);
  });

  it('never ends inside a block, whatever the direction', () => {
    const start = { x: 0.5, y: FLOOR + 1.6, z: 2.6 };
    for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.37) {
      for (const pitch of [-1.2, -0.5, -0.1, 0.3, 0.9]) {
        const c = Math.cos(pitch);
        const dx = -Math.sin(yaw) * c;
        const dy = Math.sin(pitch);
        const dz = -Math.cos(yaw) * c;
        // The camera sits opposite the view direction.
        const d = sweep(world, start, -dx, -dy, -dz, 14);
        const cx = start.x - dx * d;
        const cy = start.y - dy * d;
        const cz = start.z - dz * d;
        expect(insideSolid(world, cx, cy, cz)).toBe(false);
        // Nor do the corners of the view plane, a little way around the camera point.
        for (const [ox, oy, oz] of [[0.15, 0, 0], [-0.15, 0, 0], [0, 0.15, 0], [0, -0.15, 0], [0, 0, 0.15], [0, 0, -0.15]] as const) {
          expect(insideSolid(world, cx + ox, cy + oy, cz + oz)).toBe(false);
        }
      }
    }
  });

  it('detects being inside a block', () => {
    expect(insideSolid(world, 0.5, FLOOR - 0.5, 0.5)).toBe(true);
    expect(insideSolid(world, 0.5, FLOOR + 0.005, 0.5)).toBe(false);
    expect(insideSolid(world, 0.5, FLOOR + 1, 4.5)).toBe(true);
  });

  it('pulls in at once and eases back out', () => {
    expect(easeOut(9, 2, 3, 1 / 60)).toBe(2);
    const out = easeOut(2, 9, 3, 1 / 60);
    expect(out).toBeGreaterThan(2);
    expect(out).toBeLessThan(2.5);
    let d = 2;
    for (let i = 0; i < 300; i++) d = easeOut(d, 9, 3, 1 / 60);
    expect(d).toBeCloseTo(9, 3);
    // Frame-rate independent.
    let a = 2;
    a = easeOut(a, 9, 3, 0.1);
    let b = 2;
    for (let i = 0; i < 10; i++) b = easeOut(b, 9, 3, 0.01);
    expect(b).toBeCloseTo(a, 9);
  });
});
