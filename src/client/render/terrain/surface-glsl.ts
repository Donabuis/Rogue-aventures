import { SC } from './surface';

/**
 * The procedural block surfaces: GLSL for the opaque and blended terrain materials. Everything is
 * drawn from the position on the face, snapped to 16 texels per block (8 for the coarse patterns), so
 * surfaces read as crisp pixel art made of coloured cells.
 *
 * `terrainSurface` is called once per fragment with the block-space position and the face axis. It
 * works on these globals:
 *   sCol   linear base colour, multiplied and mixed by the pattern
 *   sSec   linear secondary colour (mortar, turf, ore flecks, ...)
 *   sGlow  0..1 how self-lit the fragment is (comes in as the block's glow), sHot its brightness
 *   sAlpha opacity factor (only glass uses it)
 *
 * Two fades keep it calm at a distance. `sFine` covers single texels and goes first; `sBold` covers shapes
 * of four texels and more. Both depend on how many texels one screen pixel covers.
 */

const c = (cls: number): string => `case ${cls}:`;

export const SURFACE_PARS = /* glsl */ `
uniform float uSurfaceFade;
flat varying float vSurfaceClass;
flat varying vec3 vSurfaceAxis;
varying vec3 vSurfaceSec;

vec3 sCol;
vec3 sSec;
float sGlow;
float sHot;
float sAlpha;
float sFine;
float sBold;
/** Offset that gives every plane of blocks its own random numbers. */
vec2 sSeed;

float h1(vec2 p) {
  vec3 q = fract(vec3(p.xyx + sSeed.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 h2(vec2 p) {
  vec3 q = fract(vec3(p.xyx + sSeed.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
/** Irregular patches about s texels wide. */
float patchy(vec2 t, float s) {
  return h1(floor((t + 2.0 * floor(h2(floor(t * 0.5)) * 2.0)) / s) + 7.0);
}
/** Smooth noise over whole blocks, for broad colour drifts across a landscape. */
float drift(vec2 b) {
  vec2 i = floor(b);
  vec2 f = fract(b);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1.0, 0.0)), f.x), mix(h1(i + vec2(0.0, 1.0)), h1(i + 1.0), f.x), f.y);
}
/** Cells of rounded stones, s texels wide: x distance to the edge, y random per stone, z, w position in the stone. */
vec4 stones(vec2 t, float s) {
  vec2 p = (t + 0.5) / s;
  vec2 i = floor(p);
  float d1 = 9.0;
  float d2 = 9.0;
  vec2 id = i;
  vec2 to = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 n = i + vec2(float(x), float(y));
    vec2 d = n + 0.2 + 0.6 * h2(n) - p;
    float l = dot(d, d);
    if (l < d1) { d2 = d1; d1 = l; id = n; to = d; }
    else if (l < d2) d2 = l;
  }
  return vec4(sqrt(d2) - sqrt(d1), h1(id + 3.0), -to);
}
void shade(float m) { sCol *= m; }
void fine(float m) { sCol *= 1.0 + (m - 1.0) * sFine; }
void bold(float m) { sCol *= 1.0 + (m - 1.0) * sBold; }
void tint(vec3 to, float k) { sCol = mix(sCol, to, k); }

/** Crack lines that wander across a block, in the blocks picked by the hash. */
float crack(vec2 f, vec2 b, float share) {
  float r = h1(b + 11.0);
  if (r > share) return 0.0;
  float a = r / share;
  float x = a > 0.5 ? f.x : f.y;
  float y = a > 0.5 ? f.y : f.x;
  float path = 3.0 + floor(a * 9.0) + floor(h1(b + floor(x / 3.0)) * 4.0) + floor(x * 0.25);
  return step(abs(y - path), 0.5) * step(1.0 + a * 4.0, x) * step(x, 11.0 + a * 4.0);
}
void rock(vec2 t, vec2 f, vec2 b) {
  bold(0.9 + 0.2 * patchy(t, 4.0));
  float n = h1(t);
  fine(n > 0.93 ? 0.8 : n < 0.06 ? 1.16 : 0.97 + 0.06 * n);
  fine(1.0 - 0.38 * crack(f, b, 0.2));
}
/** Courses of bricks w by h texels, every other one shifted by half a brick. */
void bricks(vec2 t, float w, float h, float vary) {
  float row = floor(t.y / h);
  float x = t.x + mod(row, 2.0) * w * 0.5;
  vec2 id = vec2(floor(x / w), row);
  vec2 l = vec2(x - id.x * w, t.y - row * h);
  float r = h1(id);
  bold(1.0 + vary * (r - 0.5));
  tint(sCol * vec3(1.08, 0.99, 0.9), sBold * step(0.72, r) * 0.7);
  float joint = max(step(l.x, 0.5), step(l.y, 0.5));
  fine(0.95 + 0.1 * h1(t));
  // Light catches the upper edge of each brick, the lower one is in shade.
  fine(1.0 + 0.16 * step(h - 1.5, l.y) - 0.13 * step(abs(l.y - 1.0), 0.5));
  tint(sSec, joint * mix(0.18, 1.0, sFine) * sBold);
}
void turf(vec2 t, vec2 q, vec2 uv) {
  float d = drift(uv * 0.13);
  tint(sCol * vec3(1.22, 1.06, 0.72), smoothstep(0.5, 0.95, d) * 0.55);
  tint(sCol * vec3(0.74, 0.92, 0.94), smoothstep(0.5, 0.1, d) * 0.5);
  float m = patchy(t, 4.0);
  bold(0.88 + 0.24 * m);
  float n = h1(q + 5.0);
  bold(n > 0.86 ? 1.13 : n < 0.12 ? 0.86 : 1.0);
  // Single blades: a light tip with its shade below.
  float a = h1(vec2(t.x, floor(t.y * 0.5)));
  fine(a > 0.86 ? (mod(t.y, 2.0) < 0.5 ? 1.22 : 0.84) : 1.0);
}
void soil(vec2 t, vec2 uv) {
  // Broad seams of lighter and darker earth, then clods, crumbs and pockets of small stones.
  float d = drift(uv * vec2(0.35, 0.9));
  shade(0.84 + 0.32 * d);
  tint(sCol * vec3(1.16, 1.02, 0.8), smoothstep(0.55, 0.9, drift(uv * 0.23 + 40.0)) * 0.6);
  bold(0.82 + 0.36 * patchy(t, 5.0));
  bold(0.92 + 0.16 * patchy(t + 9.0, 3.0));
  vec2 g = floor(t * 0.5);
  vec2 l = t - g * 2.0;
  if (h1(g + 21.0) > 0.988 - 0.035 * step(0.62, d)) tint(sCol * 0.4 + vec3(0.10, 0.085, 0.07) * (l.y > 0.5 ? 1.5 : 0.8), sFine);
  float n = h1(t);
  fine(n < 0.09 ? 0.72 : n > 0.95 ? 1.2 : 1.0);
}
/**
 * Leaves about four texels wide. Every texel shows the front-most of the leaves scattered around it; where none
 * reaches it the dark inside of the crown shows.
 */
void foliage(vec2 t, float tips) {
  bold(0.8 + 0.42 * patchy(t, 7.0));
  vec2 id = floor(t / 4.0);
  float best = -1.0;
  float lit = 0.0;
  float kind = 0.0;
  for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) {
    vec2 n = id - vec2(float(x), float(y));
    vec2 r = h2(n + 17.0);
    vec2 l = t - n * 4.0 - floor(r * 4.0) - 1.5;
    float order = h1(n + 5.0);
    if (order > best && abs(l.x) * 0.8 + abs(l.y) < 2.6) {
      best = order;
      lit = l.y > 0.8 ? 1.24 : l.y < -0.8 ? 0.78 : 1.0;
      kind = r.x;
    }
  }
  if (best < 0.0) {
    fine(0.42);
  } else {
    fine(lit * (0.86 + 0.24 * best));
    tint(sSec, step(1.0 - tips, fract(kind * 7.0)) * 0.75 * max(sFine, 0.4 * sBold));
  }
}
/** Lumps of ore gathered in the middle of the block, with a dark socket around each. */
void nuggets(vec2 t, vec2 f, vec2 b, float glow) {
  vec2 id = floor(t / 5.0);
  vec2 r = h2(id + 31.0);
  vec2 l = t - id * 5.0 - 1.0 - floor(r * 2.99);
  vec2 away = abs(f - 7.5);
  float share = 0.78 - 0.05 * max(away.x, away.y);
  float size = 1.4 + floor(h1(id + 9.0) * 3.0) * 0.55;
  float d = abs(l.x) + abs(l.y) * (0.75 + 0.5 * r.y);
  if (h1(id + 60.0) > share || d > size + 1.1) return;
  float n = step(d, size);
  float keep = max(sFine, sBold * 0.75);
  fine(1.0 - 0.3 * (1.0 - n));
  tint(sSec * (l.y > 0.5 || l.x < -0.5 ? 1.35 : l.y < -0.5 ? 0.66 : 1.0), n * keep);
  sGlow = max(sGlow, n * glow * keep);
  sHot = mix(1.0, 1.6, n);
}

/** Fades for a pattern on 'uv' with n texels per block. */
void surfaceFades(vec2 uv, float n) {
  float lx = length(dFdx(uv)) * n;
  float ly = length(dFdy(uv)) * n;
  float w = mix(max(lx, ly), min(lx, ly), 0.35) * uSurfaceFade;
  sFine = 1.0 - smoothstep(0.5, 1.25, w);
  sBold = 1.0 - smoothstep(1.5, 4.5, w);
}

void terrainSurface(vec3 cell, float time) {
  vec3 an = abs(vSurfaceAxis);
  float up = vSurfaceAxis.y;
  vec2 uv = an.y > 0.5 ? cell.xz : an.x > 0.5 ? cell.zy : cell.xy;
  float plane = floor(an.y > 0.5 ? cell.y : an.x > 0.5 ? cell.x : cell.z);
  sSeed = vec2(plane * 17.0 + an.x * 5.0, plane * 31.0 + an.z * 3.0);
  surfaceFades(uv, 16.0);

  vec2 b = floor(uv);
  vec2 t = floor(uv * 16.0);
  vec2 q = floor(uv * 8.0);
  /** Texel inside the block, 0..15. */
  vec2 f = t - b * 16.0;
  int cls = int(vSurfaceClass + 0.5);
  float emit = sGlow;

  switch (cls) {
    ${c(SC.STONE)} {
      if (an.y < 0.5) shade(0.93 + 0.14 * h1(vec2(5.0, floor(uv.y * 0.6 + drift(uv * 0.1) * 2.0))));
      rock(t, f, b);
      break;
    }
    ${c(SC.STRATA)} {
      float y = an.y > 0.5 ? plane * 16.0 : t.y + floor(2.5 * h1(vec2(floor(t.x / 5.0), 2.0)));
      float band = h1(vec2(floor(y / 3.0), 9.0));
      bold(an.y > 0.5 ? 0.93 + 0.14 * patchy(t, 4.0) : 0.86 + 0.28 * band);
      tint(sCol * vec3(1.06, 0.98, 0.88), band * 0.6);
      float n = h1(t);
      fine(n > 0.95 ? 0.84 : 0.97 + 0.06 * n);
      fine(1.0 - 0.3 * crack(f, b, 0.12));
      break;
    }
    ${c(SC.COBBLE)} {
      vec4 s = stones(t, 5.4);
      bold(0.8 + 0.42 * s.y);
      tint(sCol * vec3(1.1, 1.0, 0.86), step(0.65, s.y) * 0.5 * sBold);
      fine(1.0 + clamp((s.w - s.z) * 0.45, -0.18, 0.22));
      fine(0.95 + 0.1 * h1(t));
      tint(sSec, step(s.x, 0.17) * mix(0.25, 1.0, sFine) * sBold);
      break;
    }
    ${c(SC.BRICK)} { bricks(t, 16.0, 8.0, 0.3); break; }
    ${c(SC.BRICK_SMALL)} { bricks(t, 8.0, 4.0, 0.34); break; }
    ${c(SC.BRICK_MOSSY)} {
      bricks(t, 16.0, 8.0, 0.3);
      float m = patchy(t, 3.0) + 0.22 * drift(uv * 0.7);
      tint(vec3(0.12, 0.24, 0.06) * (0.8 + 0.6 * h1(t)), smoothstep(0.66, 0.7, m) * sBold * 0.9);
      break;
    }
    ${c(SC.BRICK_CRACKED)} {
      bricks(t, 16.0, 8.0, 0.36);
      fine(1.0 - 0.55 * crack(f, b, 0.6));
      tint(sSec * 0.8, step(0.9, patchy(t, 3.0)) * sBold);
      break;
    }
    ${c(SC.MARBLE)} {
      float v = t.x + t.y * 0.6 + 5.0 * h1(floor(t / 5.0)) + 9.0 * drift(uv * 0.45);
      float vein = step(mod(v, 23.0), 0.9);
      tint(sSec, vein * 0.42 * sFine);
      bold(0.96 + 0.07 * patchy(t, 5.0));
      fine(1.0 - 0.14 * max(step(f.x, 0.5), step(f.y, 0.5)) + 0.05 * step(14.5, f.y));
      break;
    }
    ${c(SC.PLANKS)} {
      // Three broad boards per block, the middle one a texel wider.
      float in3 = f.y < 5.0 ? 0.0 : f.y < 11.0 ? 1.0 : 2.0;
      float row = b.y * 3.0 + in3;
      float l = f.y - (in3 < 0.5 ? 0.0 : in3 < 1.5 ? 5.0 : 11.0);
      float shift = floor(h1(vec2(row, 1.0)) * 6.0) * 8.0;
      float board = floor((t.x + shift) / 48.0);
      float x = t.x + shift - board * 48.0;
      float r = h1(vec2(board, row) + 4.0);
      bold(0.86 + 0.28 * r);
      tint(sCol * vec3(1.12, 0.97, 0.8), step(0.6, r) * 0.6 * sBold);
      // Long streaks of grain and the odd knot.
      float g = h1(vec2(floor((t.x + r * 40.0) / (5.0 + 6.0 * h1(vec2(t.y, 2.0)))), t.y));
      fine(g > 0.82 ? 0.91 : 0.97 + 0.06 * g);
      vec2 k = vec2(x - 12.0 - floor(r * 24.0), l - 2.0);
      fine(r > 0.45 && abs(k.x) < 1.6 && abs(k.y) < 0.6 ? 0.72 : 1.0);
      fine(1.0 + 0.1 * step(l, 4.5) * step(3.5, l));
      bold(1.0 - max(step(l, 0.5), step(x, 0.5)) * mix(0.1, 0.42, sFine));
      break;
    }
    ${c(SC.LOG)} {
      float col = floor((t.x + floor(1.5 * h1(vec2(floor(t.x / 5.0), floor(t.y / 6.0))))) / 3.0);
      float x = t.x + floor(1.5 * h1(vec2(floor(t.x / 5.0), floor(t.y / 6.0)))) - col * 3.0;
      float seg = h1(vec2(col, floor((t.y + col * 5.0) / 9.0)));
      bold(0.82 + 0.36 * seg);
      fine(x < 0.5 ? 0.55 : x > 1.5 ? 1.16 : 1.0);
      fine(h1(vec2(col, t.y)) > 0.88 ? 0.7 : 1.0);
      break;
    }
    ${c(SC.LOG_BIRCH)} {
      bold(0.93 + 0.12 * patchy(t, 5.0));
      float dash = h1(vec2(floor((t.x + floor(h1(vec2(t.y, 1.0)) * 6.0)) / 5.0), t.y));
      tint(vec3(0.05, 0.045, 0.04), step(0.87, dash) * sFine * 0.85);
      tint(vec3(0.05, 0.045, 0.04), step(0.95, h1(floor(t / vec2(6.0, 3.0)))) * 0.45 * sBold);
      fine(0.96 + 0.08 * h1(t));
      break;
    }
    ${c(SC.LOG_PALM)} {
      float y = t.y + floor(abs(mod(t.x, 8.0) - 3.5) * 0.5);
      float l = mod(y, 4.0);
      bold(0.88 + 0.24 * h1(vec2(3.0, floor(y * 0.25))));
      fine(l < 0.5 ? 0.6 : l > 2.5 ? 1.18 : 1.0);
      fine(0.94 + 0.12 * h1(vec2(t.x, floor(y * 0.25))));
      break;
    }
    ${c(SC.LOG_END)} {
      vec2 d2 = abs(f - 7.5);
      float d = max(d2.x, d2.y) * 0.72 + min(d2.x, d2.y) * 0.4;
      float ring = floor(d + 0.8 * h1(b));
      fine(mod(ring, 2.0) < 0.5 ? 0.86 : 1.06);
      fine(d < 1.4 ? 0.7 : 1.0);
      fine(f.y < 7.5 && abs(f.x - 7.5 - floor(h1(b) * 2.0)) < 0.6 ? 0.8 : 1.0);
      tint(sSec, step(6.9, max(d2.x, d2.y)) * mix(0.5, 1.0, sFine) * sBold);
      break;
    }
    ${c(SC.DIRT)} { soil(t, uv); break; }
    ${c(SC.GRASS_TOP)} { turf(t, q, uv); break; }
    ${c(SC.SPORE_TOP)} {
      turf(t, q, uv);
      vec2 id = floor(t * 0.25);
      vec2 l = t - id * 4.0;
      float dotted = step(0.86, h1(id + 40.0)) * step(abs(l.x - 1.5) + abs(l.y - 1.5), 1.2);
      tint(sSec, dotted * sFine);
      sGlow = max(sGlow, dotted * sFine * 0.55);
      break;
    }
    ${c(SC.GRASS_SIDE)} {
      vec3 green = sSec;
      soil(t, uv);
      float ragged = 3.0 + floor(h1(vec2(t.x, 3.0)) * 3.0) + floor(h1(vec2(floor(t.x / 3.0), 8.0)) * 3.0);
      float y = 15.0 - f.y;
      float grass = step(y, ragged - 0.5);
      float far = clamp((5.5 - y) * 0.5 + 0.5, 0.0, 1.0);
      float d = drift(uv * vec2(0.13, 0.05));
      green *= 0.9 + 0.2 * h1(vec2(t.x, 1.0)) * sFine + 0.1 * d;
      green *= 1.0 + sFine * (y < 0.5 ? 0.12 : y > ragged - 1.5 ? -0.26 : 0.0);
      fine(1.0 - 0.35 * step(abs(y - ragged - 0.5), 1.0) * (1.0 - grass));
      tint(green, mix(far, grass, sFine));
      break;
    }
    ${c(SC.SAND)} {
      float d = drift(uv * 0.11);
      shade(0.95 + 0.1 * d);
      if (an.y > 0.5) {
        float r = mod(t.y + floor(3.0 * drift(vec2(uv.x * 0.9, uv.y * 0.35)) + 5.0 * d), 7.0);
        bold(r < 0.5 ? 0.9 : r < 1.5 ? 1.06 : 1.0);
      } else {
        bold(0.94 + 0.12 * h1(vec2(floor(t.y / 3.0 + drift(uv * 0.6)), 4.0)));
      }
      float n = h1(t);
      fine(n > 0.94 ? 0.86 : n < 0.05 ? 1.12 : 0.98 + 0.04 * n);
      break;
    }
    ${c(SC.GRAVEL)} {
      vec4 s = stones(t, 3.6);
      bold(0.78 + 0.46 * s.y);
      tint(sCol * vec3(1.14, 1.0, 0.82), step(0.55, s.y) * 0.6);
      fine(1.0 + clamp((s.w - s.z) * 0.5, -0.2, 0.25));
      tint(sSec, step(s.x, 0.16) * mix(0.3, 0.85, sFine) * sBold);
      break;
    }
    ${c(SC.SNOW)} {
      shade(0.97 + 0.05 * drift(uv * 0.12));
      float p = patchy(t, 5.0);
      tint(sCol * vec3(0.8, 0.9, 1.04), (p < 0.22 ? 0.75 : p < 0.5 ? 0.22 : 0.0) * sBold);
      vec2 r = h2(t + 13.0);
      float spark = step(0.985, r.x) * step(0.35, fract(r.y + time * 0.35));
      tint(vec3(1.25), spark * sFine);
      break;
    }
    ${c(SC.ICE)} {
      shade(0.95 + 0.1 * drift(uv * 0.3));
      float s = t.x + t.y;
      float streak = h1(vec2(floor(s / 3.0), floor((t.x - t.y) / 24.0)));
      tint(vec3(0.86, 0.95, 1.0), step(0.8, streak) * 0.55 * sBold);
      bold(1.0 - 0.14 * step(streak, 0.16));
      float k = crack(f, b, 0.55) + crack(f.yx, b + 40.0, 0.35);
      tint(vec3(0.95, 1.0, 1.05), min(k, 1.0) * 0.8 * sFine);
      tint(vec3(0.95, 1.0, 1.05), step(0.93, h1(t)) * 0.3 * sFine);
      break;
    }
    ${c(SC.LEAVES)} { foliage(t, 0.1); break; }
    ${c(SC.LEAVES_MIXED)} { foliage(t, 0.36); break; }
    ${c(SC.LEAVES_NEEDLE)} {
      // Shaggy tiers of hanging needles: every column of texels ends at its own height.
      float y = t.y + floor(h1(vec2(t.x, 1.0)) * 4.0) + floor(h1(vec2(floor(t.x / 4.0), 2.0)) * 6.0);
      float tier = floor(y / 6.0);
      float l = y - tier * 6.0;
      float r = h1(vec2(t.x, tier));
      float clump = h1(vec2(floor(t.x / 4.0), tier));
      bold(0.8 + 0.4 * patchy(t, 7.0));
      bold(0.84 + 0.3 * clump);
      tint(sSec, step(0.86, clump) * sBold * 0.7);
      fine(0.76 + 0.44 * r);
      fine(l < 0.5 ? 0.5 : l < 1.5 ? 0.78 : l > 4.5 ? 1.2 : 1.0);
      break;
    }
    ${c(SC.LEAVES_FROND)} {
      float s = t.y + floor(t.x * 0.5);
      float r = h1(vec2(floor(s / 3.0), floor(t.x / 9.0)));
      bold(0.8 + 0.4 * r);
      tint(sSec, step(0.8, r) * sBold * 0.7);
      fine(mod(s, 3.0) < 0.5 ? 0.52 : 1.05);
      break;
    }
    ${c(SC.LEAVES_SNOWY)} {
      vec3 snow = sSec;
      sSec = sCol * 1.6;
      foliage(t, 0.1);
      float cover = 4.0 + floor(h1(vec2(floor(t.x * 0.5), 3.0)) * 5.0);
      float y = 15.0 - f.y;
      float lying = max(step(y, cover - 0.5), step(0.9, h1(floor(t * 0.25) + 2.0)));
      tint(snow * (y > cover - 1.5 ? 0.82 : 1.0), mix(clamp((7.0 - y) * 0.4, 0.0, 1.0), lying, sFine));
      break;
    }
    ${c(SC.THATCH)} {
      float y = t.y + floor(h1(vec2(floor(t.x * 0.5), 1.0)) * 3.0);
      float layer = floor(y / 8.0);
      float l = y - layer * 8.0;
      float strand = h1(vec2(t.x, layer));
      bold(0.86 + 0.2 * h1(vec2(floor(t.x / 3.0), layer)));
      fine(0.64 + 0.66 * strand);
      tint(sCol * vec3(1.12, 1.0, 0.72), step(0.75, strand) * sFine * 0.8);
      bold(l < 1.5 ? 0.62 : l < 2.5 ? 0.84 : l > 6.5 ? 1.12 : 1.0);
      break;
    }
    ${c(SC.HAY)} {
      float n = h1(vec2(floor((t.x + h1(vec2(t.y, 0.0)) * 9.0) / 6.0), t.y));
      bold(0.92 + 0.16 * patchy(t, 5.0));
      fine(0.76 + 0.46 * n);
      tint(sCol * vec3(1.14, 1.02, 0.6), step(0.8, n) * sFine);
      if (an.y < 0.5) {
        float rope = step(abs(f.x - 4.0), 0.6) + step(abs(f.x - 11.0), 0.6);
        tint(sSec * (0.75 + 0.5 * mod(f.y, 2.0) * sFine), min(rope, 1.0) * max(sFine, 0.5 * sBold));
      }
      break;
    }
    ${c(SC.SHINGLES)} {
      float row = floor(t.y / 4.0);
      float l = t.y - row * 4.0;
      float x = t.x + mod(row, 2.0) * 2.0 + floor(h1(vec2(row, 6.0)) * 2.0) * 4.0;
      float id = floor(x / 4.0);
      float px = x - id * 4.0;
      float r = h1(vec2(id, row));
      bold(0.82 + 0.36 * r);
      tint(sCol * vec3(1.16, 0.96, 0.8), step(0.8, r) * 0.6 * sBold);
      bold(l < 0.5 ? mix(0.75, 0.5, sFine) : l > 2.5 ? 1.12 : 1.0);
      // Rounded lower corners and the slit between two shingles.
      fine((px < 0.5 && l < 2.5) ? 0.62 : 1.0);
      fine(0.95 + 0.1 * h1(t));
      break;
    }
    ${c(SC.CLOTH)} {
      bold(0.94 + 0.12 * h1(vec2(floor(t.x / 4.0), 4.0)));
      fine(mod(t.x + t.y, 2.0) < 0.5 ? 0.92 : 1.05);
      fine(mod(t.y, 4.0) < 0.5 ? 0.95 : 1.0);
      break;
    }
    ${c(SC.GLASS)} {
      float edge = step(min(min(f.x, 15.0 - f.x), min(f.y, 15.0 - f.y)), 0.5);
      float mullion = max(step(abs(f.x - 7.5), 0.6), step(abs(f.y - 7.5), 0.6));
      float frame = max(edge, mullion) * mix(0.35, 1.0, sFine);
      float s = mod(f.x + f.y + 2.0, 32.0);
      float glint = step(abs(s - 13.0), 1.2) + step(abs(s - 17.0), 0.6) + step(abs(s - 25.0), 0.6);
      sGlow = emit * (0.82 + 0.3 * h1(b)) * (1.0 - frame);
      tint(sGlow > 0.02 ? mix(sCol, vec3(1.0, 0.52, 0.16), min(1.0, sGlow * 1.4)) : sCol, 1.0);
      sHot = 1.25;
      tint(vec3(1.05, 1.1, 1.15), min(glint, 1.0) * sFine * 0.42 * (1.0 - sGlow));
      tint(sSec * (0.85 + 0.3 * h1(t)), frame);
      sAlpha = mix(1.0 + 0.5 * min(glint, 1.0) * sFine + 1.5 * sGlow, 10.0, frame);
      break;
    }
    ${c(SC.METAL)} {
      float lo = min(f.x, f.y);
      float hi = max(f.x, f.y);
      fine(0.95 + 0.1 * h1(vec2(floor(t.x / 7.0), t.y)));
      bold(0.93 + 0.14 * h1(b + 2.0));
      bold(lo < 0.5 ? 0.6 : hi > 14.5 ? 1.25 : 1.0);
      vec2 rv = min(abs(f - 2.5), abs(f - 12.5));
      float rivet = step(max(rv.x, rv.y), 0.6);
      fine(1.0 + rivet * (mod(f.y, 2.0) > 0.5 ? 0.35 : -0.35));
      fine(abs(f.x + f.y - 15.0) < 1.6 ? 1.12 : 1.0);
      break;
    }
    ${c(SC.ORE)} {
      sGlow = 0.0;
      if (an.y < 0.5) shade(0.93 + 0.14 * h1(vec2(5.0, floor(uv.y * 0.6 + drift(uv * 0.1) * 2.0))));
      rock(t, f, b + 90.0);
      nuggets(t, f, b, min(1.0, emit * 2.0));
      break;
    }
    ${c(SC.BASALT)} {
      if (an.y > 0.5) {
        vec4 s = stones(t, 6.5);
        bold(0.8 + 0.45 * s.y);
        fine(s.x < 0.14 ? 0.55 : 1.0);
      } else {
        float col = floor((t.x + floor(h1(vec2(floor(t.x / 6.0), 1.0)) * 2.0)) / 5.0);
        float x = t.x + floor(h1(vec2(floor(t.x / 6.0), 1.0)) * 2.0) - col * 5.0;
        bold(0.78 + 0.46 * h1(vec2(col, floor((t.y + col * 7.0) / 19.0))));
        bold(x < 0.5 ? 0.55 : x > 3.5 ? 1.22 : 1.0);
        fine(mod(t.y + col * 7.0, 19.0) < 0.5 ? 0.55 : 1.0);
      }
      fine(h1(t) > 0.94 ? 1.25 : 1.0);
      break;
    }
    ${c(SC.OBSIDIAN)} {
      vec2 id = floor(t / 8.0);
      vec2 l = t - id * 8.0;
      float side = step(l.x, l.y + floor(h1(id) * 3.0) - 1.0);
      bold(0.75 + 0.9 * h1(id + side * 50.0));
      float s = mod(t.x + t.y * 0.5 + 6.0 * h1(id), 17.0);
      tint(sSec, (s < 1.0 ? 0.7 : s < 3.0 ? 0.18 : 0.0) * sFine);
      break;
    }
    ${c(SC.CRYSTAL)} {
      vec2 id = floor(t / 8.0);
      vec2 l = t - id * 8.0;
      float flip = step(0.5, h1(id + 2.0));
      float a = mix(l.x, 7.0 - l.x, flip);
      float side = step(a, l.y);
      float r = h1(id + side * 50.0);
      bold(0.62 + 0.62 * r);
      fine(abs(a - l.y) < 0.5 ? 1.5 : 1.0);
      fine(min(l.x, l.y) < 0.5 ? 0.78 : 1.0);
      tint(vec3(1.0), step(0.965, h1(t)) * 0.7 * sFine);
      sGlow = emit * 0.72;
      sHot = 1.15;
      break;
    }
    ${c(SC.SHARDSTONE)} {
      vec2 id = floor(vec2(t.x + floor(t.y * 0.5), t.y) / vec2(7.0, 9.0));
      vec2 l = vec2(t.x + floor(t.y * 0.5), t.y) - id * vec2(7.0, 9.0);
      float r = h1(id);
      bold(0.72 + 0.6 * r);
      fine(l.x < 0.5 ? 1.5 : l.y < 0.5 ? 0.6 : 1.0);
      tint(sSec, step(0.86, r) * step(abs(l.x - 3.0) + abs(l.y - 4.0) * 0.5, 2.0) * 0.8 * sBold);
      break;
    }
    ${c(SC.BOOKSHELF)} {
      float y = mod(f.y, 8.0);
      float shelf = max(step(y, 0.5), max(step(f.x, 0.5), step(14.5, f.x)));
      float book = floor((f.x - 1.0) * 0.5);
      vec2 r = h2(vec2(b.x * 8.0 + book, b.y * 2.0 + floor(f.y / 8.0)));
      float height = 4.0 + floor(r.y * 3.0);
      vec3 spine = r.x < 0.2 ? vec3(0.42, 0.07, 0.06) : r.x < 0.38 ? vec3(0.06, 0.16, 0.36) : r.x < 0.55 ? vec3(0.07, 0.26, 0.12) :
        r.x < 0.7 ? vec3(0.52, 0.32, 0.07) : r.x < 0.85 ? vec3(0.28, 0.12, 0.34) : vec3(0.55, 0.46, 0.32);
      spine *= mod(f.x, 2.0) > 0.5 ? 1.1 : 0.78;
      spine = mix(spine, vec3(0.75, 0.55, 0.2), step(abs(y - 3.0), 0.5) * step(0.5, r.y) * 0.8);
      vec3 inside = y > height + 0.5 ? sCol * 0.22 : spine;
      fine(0.92 + 0.16 * h1(t));
      tint(mix(sCol * 0.55, inside, sFine), (1.0 - shelf) * sBold);
      break;
    }
    ${c(SC.CRATE)} {
      float edge = min(min(f.x, 15.0 - f.x), min(f.y, 15.0 - f.y));
      float row = floor(f.y / 4.0);
      bold(0.86 + 0.2 * h1(vec2(row, b.x + b.y * 3.0)));
      fine(mod(f.y, 4.0) < 0.5 ? 0.6 : 1.0);
      fine(0.9 + 0.2 * h1(vec2(floor(t.x / 4.0), t.y)));
      float brace = step(abs(f.x - f.y), 1.6);
      bold(1.0 + 0.16 * brace);
      fine(abs(f.x - f.y - 2.0) < 0.5 ? 0.6 : 1.0);
      bold(edge < 1.5 ? 1.18 : 1.0);
      fine(abs(edge - 2.0) < 0.5 ? 0.6 : 1.0);
      break;
    }
    ${c(SC.MOSSY)} {
      rock(t, f, b);
      float m = patchy(t, 4.0) + 0.5 * drift(uv * 0.6) - (up > 0.5 ? 0.12 : 0.0);
      tint(sSec * (0.78 + 0.5 * h1(q)), step(0.72, m) * 0.92 * sBold + 0.3 * (1.0 - sBold));
      break;
    }
    ${c(SC.CORAL)} {
      vec4 s = stones(t, 4.5);
      bold(0.82 + 0.36 * s.y);
      fine(s.x < 0.12 ? 0.62 : s.x > 0.5 ? 1.3 : 1.0);
      break;
    }
    ${c(SC.EMBER)} {
      vec4 s = stones(t, 6.0);
      bold(0.7 + 0.6 * s.y);
      fine(0.9 + 0.2 * h1(t));
      float vein = step(s.x, 0.13) * step(0.28, drift(uv * 0.8));
      float pulse = 0.75 + 0.25 * sin(time * 1.3 + 6.28 * drift(uv * 0.5));
      float keep = mix(0.22 * sBold + 0.12, 1.0, sFine);
      tint(sSec, vein * keep);
      sGlow = vein * keep * pulse;
      sHot = 1.9;
      break;
    }
    ${c(SC.FARMLAND)} {
      float l = mod(t.y, 4.0);
      bold(l < 0.5 ? 0.62 : l > 1.5 && l < 2.5 ? 1.28 : 1.0);
      bold(0.88 + 0.24 * patchy(t, 3.0));
      fine(h1(t) > 0.95 ? 1.4 : 1.0);
      break;
    }
    ${c(SC.PATH)} {
      bold(0.9 + 0.2 * patchy(t, 4.0));
      fine(h1(t) > 0.92 ? 0.82 : 1.0);
      vec4 s = stones(t, 6.0);
      float slab = step(0.56, s.y) * step(0.2, s.x);
      float lip = step(0.56, s.y) * step(0.08, s.x) * (1.0 - step(0.2, s.x));
      tint(sSec * (0.86 + 0.24 * s.y) * (1.0 + clamp((s.w - s.z) * 0.35, -0.14, 0.18)), slab * 0.8 * sBold);
      fine(1.0 - 0.3 * lip);
      break;
    }
    ${c(SC.SHROOM_CAP)} {
      bold(0.92 + 0.16 * patchy(t, 5.0));
      vec2 id = floor(t / 11.0);
      vec2 r = h2(id + 3.0);
      vec2 d = t - id * 11.0 - 2.5 - floor(r * 5.0);
      float size = 1.5 + floor(r.x * 7.0) * 0.4;
      float spot = step(dot(d, d), size * size) * step(0.25, r.y);
      tint(sSec * (d.y > size * 0.4 ? 1.05 : 0.86), spot * max(sFine, sBold * 0.8));
      sGlow = emit * mix(0.35, 0.9, spot);
      sHot = 1.15;
      break;
    }
    ${c(SC.FIBRE)} {
      bold(0.92 + 0.16 * h1(vec2(floor(t.x / 3.0), floor(t.y / 24.0))));
      fine(h1(vec2(t.x, floor(t.y / 5.0))) > 0.8 ? 0.84 : 1.0);
      break;
    }
    ${c(SC.CACTUS)} {
      float l = mod(t.x, 4.0);
      bold(l < 0.5 ? 0.62 : l > 1.5 && l < 2.5 ? 1.22 : 1.0);
      fine(l > 1.5 && l < 2.5 && mod(t.y + floor(t.x / 4.0) * 2.0, 5.0) < 0.5 ? 2.0 : 1.0);
      break;
    }
    ${c(SC.SEALED)} {
      float lo = min(f.x, f.y);
      float hi = max(f.x, f.y);
      bold(0.92 + 0.16 * patchy(t, 4.0));
      bold(lo < 0.5 ? 0.55 : hi > 14.5 ? 1.35 : 1.0);
      float ring = step(abs(max(abs(f.x - 7.5), abs(f.y - 7.5)) - 4.5), 0.6);
      float core = step(abs(f.x - 7.5) + abs(f.y - 7.5), 2.2);
      float gap = step(1.6, min(abs(f.x - 7.5), abs(f.y - 7.5)));
      float rune = max(ring * gap, core) * mix(0.3 * sBold, 1.0, sFine);
      fine(1.0 - 0.45 * ring * (1.0 - gap));
      tint(sSec, rune);
      sGlow = rune * (0.75 + 0.25 * sin(time * 1.7 + h1(b) * 6.28));
      sHot = 1.7;
      break;
    }
    ${c(SC.RUNE)} {
      bold(0.9 + 0.2 * patchy(t, 4.0));
      vec2 id = floor(t / 4.0);
      vec2 l = t - id * 4.0;
      float r = h1(id + floor(l * 0.67) * 3.0 + 60.0);
      float glyph = step(0.5, r) * step(0.5, l.x) * step(0.5, l.y) * step(0.3, h1(id + 8.0));
      tint(sSec, glyph * max(sFine, 0.3 * sBold));
      sGlow = glyph * max(sFine, 0.3 * sBold) * (0.8 + 0.2 * sin(time * 1.4 + id.x + id.y));
      sHot = 1.7;
      break;
    }
    ${c(SC.LAVA)} {
      // Plates of dark crust drift on a bright melt; the cracks between them carry the light.
      vec2 flow = an.y > 0.5 ? vec2(0.22, 0.13) : vec2(0.0, 0.7);
      vec2 p = floor((uv + flow * time * (an.y > 0.5 ? 0.35 : 1.0)) * 8.0);
      vec4 s = stones(p, 7.0);
      float heat = 1.0 - smoothstep(0.08, 0.42, s.x);
      heat = max(heat, 0.55 * step(0.72, s.y));
      heat = floor(heat * 5.0 + 0.5 * h1(p)) / 5.0;
      float breathe = 0.9 + 0.1 * sin(time * 0.8 + drift(uv * 0.3) * 12.0);
      vec3 crust = vec3(0.16, 0.02, 0.008) * (0.8 + 0.6 * s.y);
      vec3 hot = mix(vec3(0.95, 0.13, 0.01), vec3(1.0, 0.62, 0.12), heat * heat);
      vec3 mean = vec3(0.82, 0.19, 0.02);
      sCol = mix(mean, mix(crust, hot, clamp(heat * 1.6, 0.0, 1.0)), max(sFine, sBold)) * breathe;
      sHot = 1.0 + 1.1 * heat * heat;
      break;
    }
    ${c(SC.FLAME)} { sHot = 1.9; break; }
    ${c(SC.FLOAT)} { sHot = 1.5; break; }
    ${c(SC.PLAIN)} { fine(0.95 + 0.1 * h1(t)); sHot = 1.0 + 0.45 * emit; break; }
    default: break;
  }
}
`;
