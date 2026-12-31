import { DEPTH_SCALE, SHORE_SCALE, WAVE_GRID } from './mesher';

/** Wave number of a wave that repeats `n` times over the 1024-block wrap of vTerrainCell, so it has no seam there. */
export const waveNumber = (n: number): string => ((2 * Math.PI * n) / 1024).toFixed(7);
const k = waveNumber;

/** Highest rise of the open surface in blocks; it stays below the top of the water block. */
export const WAVE_HEIGHT = 0.085;

/**
 * Swell of the water surface. The height is computed on the corners of the wave grid and interpolated
 * between them, because the mesher cuts surface quads along that grid: a long edge and the short edges
 * next to it then stay on one line and no cracks open.
 */
export const WATER_VERTEX_PARS = /* glsl */ `
float waterSwell(vec2 p, float t) {
  return 0.6 * sin(dot(p, vec2(${k(24)}, ${k(40)})) + t * 0.9) + 0.4 * sin(dot(p, vec2(${k(-72)}, ${k(48)})) + t * 1.35);
}
float waterHeight(vec2 p, float shore, float t) {
  vec2 g = floor(p / ${WAVE_GRID}.0) * ${WAVE_GRID}.0;
  vec2 f = (p - g) / ${WAVE_GRID}.0;
  float a = mix(waterSwell(g, t), waterSwell(g + vec2(${WAVE_GRID}.0, 0.0), t), f.x);
  float b = mix(waterSwell(g + vec2(0.0, ${WAVE_GRID}.0), t), waterSwell(g + ${WAVE_GRID}.0, t), f.x);
  return mix(a, b, f.y) * ${WAVE_HEIGHT} * clamp(shore * 0.36, 0.12, 1.0);
}
`;

/**
 * Colour of water: turquoise over shallows to deep blue, a drifting net of light over the shallows,
 * and foam that laps along shores and rocks. vSurfaceSec carries depth, shore distance and the wave flag.
 */
export const WATER_PARS = /* glsl */ `
uniform float uWaterRain;
uniform vec3 uWaterSky;
float wFoam = 0.0;
float wDepth = 0.0;
/** Ripple slope of the surface, snapped to texels near the camera. */
vec2 wSlope = vec2(0.0);
/** 0..1 random per texel, for the sun glitter. */
vec2 wGrain = vec2(0.5);

void terrainWater(vec3 cell, float time) {
  sSeed = vec2(0.0);
  bool top = abs(vSurfaceAxis.y) > 0.5;
  vec2 uv = top ? cell.xz : vec2(abs(vSurfaceAxis.x) > 0.5 ? cell.z : cell.x, cell.y + time * 1.6);
  surfaceFades(uv, 8.0);
  vec2 t = floor(uv * 8.0);
  vec2 centre = mix(uv, (t + 0.5) / 8.0, sFine);
  wDepth = vSurfaceSec.x * ${(255 / DEPTH_SCALE).toFixed(4)};
  float shore = vSurfaceSec.y * ${(255 / SHORE_SCALE).toFixed(4)};
  // Shore distance at the centre of the texel, from its screen-space gradient.
  vec2 ux = dFdx(uv);
  vec2 uy = dFdy(uv);
  vec2 ds = vec2(dFdx(shore), dFdy(shore));
  float det = ux.x * uy.y - ux.y * uy.x;
  // In a channel one block wide the shore is equally near everywhere: no slope, and no foam or it would be all foam.
  float bank = 0.0;
  if (abs(det) > 1e-9) {
    vec2 g = vec2(ds.x * uy.y - ds.y * ux.y, ds.y * ux.x - ds.x * uy.x) / det;
    shore += clamp(dot(g, centre - uv), -0.12, 0.12);
    bank = smoothstep(0.15, 0.4, length(g));
  }

  vec3 shallow = vec3(0.06, 0.56, 0.50);
  vec3 middle = sCol * vec3(0.6, 1.4, 0.82);
  vec3 deep = vec3(0.010, 0.10, 0.32);
  float d = floor(wDepth * 4.0 + h1(t) * 0.8 * sFine) * 0.25;
  sCol = mix(shallow, middle, smoothstep(0.5, 2.6, d));
  sCol = mix(sCol, deep, smoothstep(2.6, 7.0, d));
  sAlpha = mix(0.42, 0.93, smoothstep(0.2, 5.0, wDepth));

  if (top) {
    vec2 p = centre;
    vec2 q = vec2(${k(96)}, ${k(32)});
    wSlope = q * cos(dot(p, q) + time * 1.1) * 0.10;
    q = vec2(${k(-48)}, ${k(144)});
    wSlope += q * cos(dot(p, q) + time * 1.4) * 0.07;
    q = vec2(${k(256)}, ${k(224)});
    wSlope += q * cos(dot(p, q) - time * 2.1) * 0.03;
    q = vec2(${k(-352)}, ${k(160)});
    wSlope += q * cos(dot(p, q) + time * 2.6) * 0.02;
    // Far away the ripples are smaller than a pixel and only blur into bands, so they calm down.
    wSlope *= 0.25 + 0.75 * sBold;
    sCol *= 1.0 + dot(wSlope, vec2(1.4, 1.8));

    float shallows = 1.0 - smoothstep(0.8, 3.2, wDepth);
    // Light net: the borders of slowly drifting cells.
    vec2 warp = floor(vec2(2.0 * sin(t.y * 0.21 + time * 0.7), 2.0 * sin(t.x * 0.19 - time * 0.6)));
    vec4 net = stones(t + warp + floor(vec2(time * 1.1, time * 0.7)), 9.0);
    sCol += vec3(0.10, 0.20, 0.17) * step(net.x, 0.12) * sFine * (0.18 + 0.82 * shallows);

    // Foam: a band that breathes along the shore, and a thin line that rolls in and dissolves.
    float near = shore - 0.5;
    float drifting = drift(uv * 0.6);
    float grain = h1(floor(t * 0.5) + floor(time * 1.7) * 0.37);
    float reach = 0.15 + 0.09 * sin(time * 0.9 + drifting * 9.0) + 0.16 * (grain - 0.5);
    float edge = step(near, reach) * bank;
    float roll = fract(time * 0.13 + drifting * 0.8);
    float line = step(abs(near - 0.25 - 1.15 * (1.0 - roll)), 0.065) * step(0.3 + 0.5 * roll, h1(floor(t * 0.5) + 77.0));
    float foamKeep = mix(0.45 * sBold, 1.0, sFine);
    wFoam = max(edge * foamKeep, line * 0.6 * sin(roll * 3.1416) * sFine);
    // Open water: a few short crests.
    float crest = dot(wSlope, vec2(1.0)) + 0.12 * drift(uv * vec2(0.8, 1.6) + time * 0.12);
    wFoam = max(wFoam, step(0.175, crest) * step(0.6, h1(vec2(floor(t.x / 3.0), t.y))) * 0.3 * sFine * smoothstep(1.5, 3.0, shore));
    wFoam = max(wFoam, step(1.0 - 0.02 * uWaterRain, h1(t + floor(time * 9.0) * 3.1)) * 0.6 * sFine);
    wGrain = h2(t + floor(time * 3.0) * 5.0);
  } else {
    // Falling water: streaks with white heads.
    float s = h1(vec2(t.x, floor(t.y / 6.0)));
    sCol *= 0.85 + 0.4 * s;
    wFoam = step(0.86, s) * 0.55 * sFine;
  }
  sCol = mix(sCol, vec3(0.86, 0.95, 0.97), wFoam);
  sAlpha = max(sAlpha, wFoam * 0.95);
}
`;

/** Sky mirrored at grazing angles, sun glitter, and the surface as seen from below. */
export const WATER_OUTPUT = /* glsl */ `
if (vTerrainMisc.y > 0.5) {
  vec3 tView = normalize(vViewPosition);
  float tFacing = saturate(dot(normal, tView));
  if (faceDirection < 0.0 && abs(vSurfaceAxis.y) > 0.5) {
    // From below: a bright window overhead, a dim mirror of the deep around it.
    float tWindow = smoothstep(0.5, 0.78, tFacing + 0.9 * wSlope.x + (wGrain.x - 0.5) * 0.08 * sFine);
    tWindow = floor(tWindow * 5.0 + 0.5) / 5.0;
    vec3 tDeep = vec3(0.03, 0.17, 0.27);
    outgoingLight = mix(tDeep, uWaterSky * 1.05, tWindow) * (0.12 + 0.88 * tSkyLight) + outgoingLight * 0.15;
    diffuseColor.a = mix(0.92, 0.55, tWindow);
  } else {
    float tFresnel = pow(1.0 - tFacing, 4.0) * (1.0 - wFoam);
    vec3 tMirror = mix(uTerrainTint, uWaterSky, smoothstep(0.1, 0.7, tFacing));
    outgoingLight = mix(outgoingLight, tMirror * tSkyLight, 0.03 + tFresnel * 0.55);
    diffuseColor.a = mix(diffuseColor.a, 0.97, tFresnel);
    #if NUM_DIR_LIGHTS > 0
      vec3 tHalf = normalize(directionalLights[0].direction + tView);
      vec3 tTilt = normalize(normal + (wGrain.x - 0.5) * 0.16 * sFine * vec3(1.0, 0.0, 0.0) + (wGrain.y - 0.5) * 0.16 * sFine * vec3(0.0, 0.0, 1.0));
      float tGlint = pow(saturate(dot(tTilt, tHalf)), 420.0) * 1.6 + pow(saturate(dot(normal, tHalf)), 60.0) * 0.12;
      outgoingLight += directionalLights[0].color * tGlint * tSkyLight * (1.0 - wFoam);
      diffuseColor.a = min(1.0, diffuseColor.a + tGlint * 0.5);
    #endif
  }
}
`;
