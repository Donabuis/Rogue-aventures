/**
 * The geometry of ground telegraphs, free of three.js: the three shapes, where their fill has
 * reached and how they flash. The decal shader repeats `shapeDistance` and `shapeFill` in GLSL;
 * this file is the reference for both and is what the tests check.
 *
 * Shapes live on the XZ plane in metres relative to their origin, with a unit forward direction
 * (dx, dz). A circle has a radius. A cone has a radius and a half angle either side of forward.
 * A line starts at the origin and runs `length` forward with half-width `radius`.
 */

export const SHAPE_CIRCLE = 0;
export const SHAPE_CONE = 1;
export const SHAPE_LINE = 2;
export type DecalShape = typeof SHAPE_CIRCLE | typeof SHAPE_CONE | typeof SHAPE_LINE;

/** Seconds a telegraph stays, flashing and fading, after its fill completes. */
export const TELEGRAPH_FLASH_OUT = 0.22;
/** Seconds before the end over which the flash builds up. */
const FLASH_IN = 0.12;
/** Seconds a telegraph takes to appear. */
const FADE_IN = 0.07;

/**
 * Signed distance from a point to the edge of a shape: negative inside, positive outside.
 * Exact for circles and lines, and close to the edge for cones, which is all the outline needs.
 */
export function shapeDistance(shape: DecalShape, lx: number, lz: number, dx: number, dz: number, radius: number, halfAngle: number, length: number): number {
  if (shape === SHAPE_CIRCLE) return Math.hypot(lx, lz) - radius;
  const along = lx * dx + lz * dz;
  const side = Math.abs(lx * dz - lz * dx);
  if (shape === SHAPE_CONE) {
    const dist = Math.hypot(lx, lz);
    return Math.max(dist - radius, (Math.atan2(side, along) - halfAngle) * dist);
  }
  return Math.max(-along, along - length, side - radius);
}

/** How far through the shape a point is along the way the fill grows: 0 at the origin, 1 at the far edge. */
export function shapeFill(shape: DecalShape, lx: number, lz: number, dx: number, dz: number, radius: number, length: number): number {
  if (shape === SHAPE_LINE) return (lx * dx + lz * dz) / Math.max(length, 1e-4);
  return Math.hypot(lx, lz) / Math.max(radius, 1e-4);
}

/** Half extents of the box around a shape's origin that contains it whichever way it faces (cones and circles), or as it lies (lines). */
export function shapeReach(shape: DecalShape, radius: number, length: number): number {
  return shape === SHAPE_LINE ? Math.hypot(length, radius) : radius;
}

/**
 * Write `n` points evenly spaced around the outline of a shape into `out` as x, z pairs relative
 * to the origin. Returns `n`.
 */
export function shapeOutline(shape: DecalShape, dx: number, dz: number, radius: number, halfAngle: number, length: number, n: number, out: Float32Array): number {
  // The perpendicular to forward: a point at angle a from forward is forward * cos(a) + side * sin(a).
  const sx = -dz;
  const sz = dx;
  if (shape === SHAPE_CIRCLE || (shape === SHAPE_CONE && halfAngle >= Math.PI - 1e-3)) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out[i * 2] = (dx * Math.cos(a) + sx * Math.sin(a)) * radius;
      out[i * 2 + 1] = (dz * Math.cos(a) + sz * Math.sin(a)) * radius;
    }
    return n;
  }
  if (shape === SHAPE_CONE) {
    const arc = 2 * halfAngle * radius;
    const perimeter = 2 * radius + arc;
    for (let i = 0; i < n; i++) {
      const s = (i / n) * perimeter;
      let a: number;
      let d: number;
      if (s < radius) {
        a = -halfAngle;
        d = s;
      } else if (s < radius + arc) {
        a = -halfAngle + (s - radius) / radius;
        d = radius;
      } else {
        a = halfAngle;
        d = perimeter - s;
      }
      out[i * 2] = (dx * Math.cos(a) + sx * Math.sin(a)) * d;
      out[i * 2 + 1] = (dz * Math.cos(a) + sz * Math.sin(a)) * d;
    }
    return n;
  }
  const width = 2 * radius;
  const perimeter = 2 * length + 2 * width;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * perimeter;
    let along: number;
    let side: number;
    if (s < length) {
      along = s;
      side = -radius;
    } else if (s < length + width) {
      along = length;
      side = s - length - radius;
    } else if (s < 2 * length + width) {
      along = 2 * length + width - s;
      side = radius;
    } else {
      along = 0;
      side = radius - (s - 2 * length - width);
    }
    out[i * 2] = dx * along + sx * side;
    out[i * 2 + 1] = dz * along + sz * side;
  }
  return n;
}

/** Share of the shape the fill covers `elapsed` seconds into a telegraph of `duration` seconds: it reaches the edge exactly when the attack lands. */
export function telegraphProgress(elapsed: number, duration: number): number {
  if (duration <= 0) return 1;
  const p = elapsed / duration;
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

/** 0..1 whitening of the telegraph: builds up just before the end, peaks as the attack lands and dies away with the decal. */
export function telegraphFlash(elapsed: number, duration: number): number {
  if (elapsed >= duration) return Math.max(0, 1 - (elapsed - duration) / TELEGRAPH_FLASH_OUT);
  const lead = Math.min(FLASH_IN, duration * 0.5);
  const t = (elapsed - (duration - lead)) / lead;
  return t <= 0 ? 0 : 0.6 * t * t;
}

/** 0..1 overall opacity of a telegraph: a quick fade in, then out while it flashes. */
export function telegraphOpacity(elapsed: number, duration: number): number {
  if (elapsed < 0) return 0;
  if (elapsed < FADE_IN) return elapsed / FADE_IN;
  if (elapsed <= duration) return 1;
  return Math.max(0, 1 - (elapsed - duration) / TELEGRAPH_FLASH_OUT);
}
