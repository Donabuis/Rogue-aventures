import * as THREE from 'three';

/**
 * Aerial perspective for every fogged material in the game.
 *
 * three.js fog is one colour mixed in by view depth. This module replaces the fog shader chunks
 * (before any material compiles) so that every material with `fog: true` instead fades towards the
 * colour the sky has in the direction of the fragment: warm towards the sun, cool away from it,
 * and exactly what the sky dome draws behind it, so a fully hazed hill cannot be told from the sky.
 * The amount is a thin haze that grows with distance, a ground mist that is denser low down, and a
 * closing wall between `near` and `far` that hides the end of the drawn terrain.
 *
 * The state lives in one Float32Array shared by reference by all materials (see `aerialUniform`):
 *   [0] horizon rgb (linear), wall near        [1] zenith rgb, wall far
 *   [2] sun glow rgb (premultiplied), 1 / haze distance
 *   [3] sun direction xyz, 1 when the state is live (0 falls back to plain three.js fog)
 *   [4] anti-solar horizon rgb, its amount     [5] mist density, 1 / mist height, mist base y, unused
 *
 * Built-in materials pick the uniform up automatically. A custom ShaderMaterial takes part by
 * setting `fog: true`, merging `THREE.UniformsLib.fog` into its uniforms after this module is
 * installed (the merge carries `aerial` along), and including the four fog chunks as usual; its
 * vertex shader must define `mvPosition` before `#include <fog_vertex>`.
 */
export const AERIAL_VECTORS = 6;

export const aerialData = new Float32Array(AERIAL_VECTORS * 4);

/** The uniform to add to a custom material under the name `aerial`. */
export const aerialUniform: { value: Float32Array } = { value: aerialData };

/** Declares the state and the colour of the sky in a world direction, without the sun, the moon and the stars. */
export const AERIAL_SKY_GLSL = /* glsl */ `
uniform vec4 aerial[${AERIAL_VECTORS}];

vec3 aerialSky(vec3 dir) {
  // The horizon colour holds a little above the horizon, where distant hills stand against it.
  float h = clamp((dir.y - 0.02) / 0.98, 0.0, 1.0);
  float low = 1.0 - h;
  vec3 col = mix(aerial[0].rgb, aerial[1].rgb, 1.0 - pow(low, 2.8));
  float sunward = dot(dir, aerial[3].xyz);
  float away = max(-sunward, 0.0);
  float toward = max(sunward, 0.0);
  float band = low * low;
  col = mix(col, aerial[4].rgb, aerial[4].a * away * away * band * low);
  col += aerial[2].rgb * (0.42 * toward * toward * toward * band + 0.34 * pow(toward, 24.0));
  return col;
}
`;

const AERIAL_FOG_GLSL = /* glsl */ `
float aerialFog(vec3 ray, float dist) {
  float wall = smoothstep(aerial[0].a, aerial[1].a, dist);
  float depth = pow(dist * aerial[2].a, 1.3);
  // Mist: density falls off exponentially above its base; this is its integral along the ray.
  float k = aerial[5].y;
  float ya = max(cameraPosition.y, aerial[5].z);
  float yb = max(cameraPosition.y + ray.y, aerial[5].z);
  float t = (yb - ya) * k;
  float slab = abs(t) > 0.02 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t;
  depth += aerial[5].x * dist * exp(-(ya - aerial[5].z) * k) * slab;
  return max(wall, 1.0 - exp(-depth));
}
`;

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;

/** vFogWorld is the vector from the camera to the vertex in world space: the view vector turned back by the camera's rotation. */
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = mvPosition.xyz * mat3( viewMatrix );
#endif
`;

const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${AERIAL_SKY_GLSL}
  ${AERIAL_FOG_GLSL}
#endif
`;

/**
 * The haze colour takes the same road to the screen as the sky dome: tone mapped and encoded when
 * drawing straight to the canvas, left linear inside the effect pipeline.
 */
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  vec3 fogMix = fogColor;
  if ( aerial[3].w > 0.5 ) {
    float aerialDist = length( vFogWorld );
    fogFactor = aerialFog( vFogWorld, aerialDist );
    fogMix = aerialSky( vFogWorld / max( aerialDist, 1e-4 ) );
    #ifdef TONE_MAPPING
      fogMix = toneMapping( fogMix );
    #endif
    fogMix = linearToOutputTexel( vec4( fogMix, 1.0 ) ).rgb;
  }
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogMix, fogFactor );
#endif
`;

let installed = false;

/**
 * Replace the fog chunks of three.js and hand the shared state to every material that has fog.
 * Must run before the first material compiles; calling it again does nothing.
 */
export function installAerialPerspective(): void {
  if (installed) return;
  installed = true;
  const chunks = THREE.ShaderChunk as Record<string, string>;
  chunks.fog_pars_vertex = FOG_PARS_VERTEX;
  chunks.fog_vertex = FOG_VERTEX;
  chunks.fog_pars_fragment = FOG_PARS_FRAGMENT;
  chunks.fog_fragment = FOG_FRAGMENT;
  // Uniform values that are typed arrays are shared, not copied, when three.js clones a uniform set.
  (THREE.UniformsLib.fog as Record<string, THREE.IUniform>).aerial = aerialUniform;
  for (const lib of Object.values(THREE.ShaderLib)) {
    const uniforms = lib.uniforms as Record<string, THREE.IUniform>;
    if (uniforms.fogColor) uniforms.aerial = aerialUniform;
  }
}

export interface AerialState {
  /** Linear colours. */
  horizon: THREE.Color;
  zenith: THREE.Color;
  glow: THREE.Color;
  anti: THREE.Color;
  antiAmount: number;
  /** Direction towards the sun. */
  sunDir: THREE.Vector3;
  wallNear: number;
  wallFar: number;
  /** Distance in blocks at which the thin haze alone hides about two thirds. */
  hazeDistance: number;
  /** Mist: density per block at its base height, the height over which it thins out by 1/e, and the base. */
  mistDensity: number;
  mistHeight: number;
  mistBase: number;
}

/** Write a frame's state into the shared array. `scale` multiplies the colours (the inverse of the exposure the sky was authored for). */
export function writeAerial(s: AerialState, scale: number): void {
  const d = aerialData;
  d[0] = s.horizon.r * scale;
  d[1] = s.horizon.g * scale;
  d[2] = s.horizon.b * scale;
  d[3] = s.wallNear;
  d[4] = s.zenith.r * scale;
  d[5] = s.zenith.g * scale;
  d[6] = s.zenith.b * scale;
  d[7] = s.wallFar;
  d[8] = s.glow.r * scale;
  d[9] = s.glow.g * scale;
  d[10] = s.glow.b * scale;
  d[11] = 1 / Math.max(1, s.hazeDistance);
  d[12] = s.sunDir.x;
  d[13] = s.sunDir.y;
  d[14] = s.sunDir.z;
  d[15] = 1;
  d[16] = s.anti.r * scale;
  d[17] = s.anti.g * scale;
  d[18] = s.anti.b * scale;
  d[19] = s.antiAmount;
  d[20] = s.mistDensity;
  d[21] = 1 / Math.max(0.5, s.mistHeight);
  d[22] = s.mistBase;
  d[23] = 0;
}

/**
 * The CPU twin of the shader's fog amount for a point at `dist` blocks on a level ray, for layers
 * that cull or fade by fog on their own.
 */
export function aerialAmountAt(dist: number): number {
  const d = aerialData;
  const near = d[3] as number;
  const far = d[7] as number;
  const x = far > near ? Math.min(1, Math.max(0, (dist - near) / (far - near))) : dist >= far ? 1 : 0;
  const wall = x * x * (3 - 2 * x);
  return Math.max(wall, 1 - Math.exp(-Math.pow(dist * (d[11] as number), 1.3)));
}
