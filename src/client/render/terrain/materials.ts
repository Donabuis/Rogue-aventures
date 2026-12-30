import * as THREE from 'three';
import type { RenderEnv } from '../core';
import { LIGHT_SCALE } from './mesher';
import { HEIGHT_SCALE } from './plants';
import type { TerrainLighting } from './types';

/**
 * Terrain materials: MeshLambertMaterial (so the atmosphere layer's lights and fog apply) extended
 * with the mesher's baked per-vertex data. One opaque, one blended and one detail material are
 * shared by all chunks.
 *
 * Vertex attributes (see MeshPart): `aColor` = sRGB colour + block variance, `aLight` = sky
 * exposure, block light, packed ambient occlusion / flags / alpha, and glow. In the detail
 * material (vegetation) the fourth colour byte is the height above the plant's root and the alpha
 * nibble is its sway stiffness: plants bend with the wind and shrink into the ground towards the
 * detail range, so hiding the detail mesh of a distant chunk shows no pop.
 *
 * Fog in all three is by distance from the camera, not by view depth, so the fog hides the edge of
 * the loaded terrain at the sides of the screen as well as in its middle.
 */
export interface TerrainMaterials {
  opaque: THREE.MeshLambertMaterial;
  blended: THREE.MeshLambertMaterial;
  detail: THREE.MeshLambertMaterial;
  lighting: TerrainLighting;
  /** `detailRange` is the distance in blocks at which vegetation has shrunk to nothing. */
  update(time: number, env: RenderEnv, detailRange: number): void;
  dispose(): void;
}

/** Wave number of a wave that repeats `n` times over the 1024-block wrap of vTerrainCell, so it has no seam there. */
const k = (n: number): string => ((2 * Math.PI * n) / 1024).toFixed(7);

const VERTEX_PARS = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aLight;
varying vec3 vTerrainColor;
varying vec4 vTerrainLight;
varying vec4 vTerrainMisc;
varying vec3 vTerrainCell;
varying float vTerrainUp;
#ifdef TERRAIN_DETAIL
  uniform float uTerrainTime;
  uniform float uDetailRange;
  uniform vec2 uDetailWind;
#endif
`;

const VERTEX_MAIN = /* glsl */ `
vTerrainColor = mix(aColor.rgb / 12.92, pow((aColor.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, aColor.rgb));
float tPacked = aLight.z;
float tAlpha = floor(tPacked / 16.0);
tPacked -= tAlpha * 16.0;
float tPulse = floor(tPacked / 8.0);
tPacked -= tPulse * 8.0;
float tLiquid = floor(tPacked / 4.0);
tPacked -= tLiquid * 4.0;
vTerrainLight = vec4(aLight.xy / ${LIGHT_SCALE.toFixed(1)}, tPacked / 3.0, aLight.w / 255.0);
// Block-space position, moved half a block into the face's own block and wrapped so it stays precise far from the origin.
vTerrainCell = position - normal * 0.5 + vec3(mod(modelMatrix[3].x, 1024.0), 0.0, mod(modelMatrix[3].z, 1024.0));
vTerrainUp = normal.y;
#ifdef TERRAIN_DETAIL
  vTerrainMisc = vec4(0.0, 0.0, tPulse, 1.0);
  float tHeight = aColor.a * ${(255 / HEIGHT_SCALE).toFixed(4)};
  // Shrink into the ground towards the detail range.
  vec2 tAway = (modelMatrix * vec4(position, 1.0)).xz - cameraPosition.xz;
  float tKeep = 1.0 - smoothstep(uDetailRange * 0.7, uDetailRange, length(tAway));
  transformed.y -= tHeight * (1.0 - tKeep);
  // Wind: a steady lean plus two travelling waves, growing with the height above the root.
  float tFlex = tAlpha / 15.0 * tKeep;
  float tWind = length(uDetailWind);
  vec2 tP = vTerrainCell.xz;
  float tWave = sin(dot(tP, vec2(${k(40)}, ${k(72)})) + uTerrainTime * 1.9) + 0.6 * sin(dot(tP, vec2(${k(-152)}, ${k(96)})) + uTerrainTime * 3.1);
  float tBend = tFlex * tHeight * (0.35 + 0.65 * tHeight);
  transformed.xz += uDetailWind * tBend * (0.16 + 0.1 * tWave) + vec2(0.7, 0.4) * tBend * tWave * (0.02 + 0.03 * tWind);
#else
  vTerrainMisc = vec4(aColor.a, tLiquid, tPulse, tAlpha / 15.0);
#endif
`;

/** Radial fog: three.js fogs by view depth, which thins out towards the screen edges. */
const VERTEX_FOG = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uTerrainTime;
uniform float uTerrainSky;
uniform float uTerrainDay;
uniform float uTerrainMin;
uniform float uTerrainGlow;
uniform vec3 uTerrainBlock;
uniform vec3 uTerrainTint;
varying vec3 vTerrainColor;
varying vec4 vTerrainLight;
varying vec4 vTerrainMisc;
varying vec3 vTerrainCell;
varying float vTerrainUp;

float terrainHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
`;

/** Per-block brightness jitter from the integer block position, so merged quads still show single blocks. */
const FRAGMENT_COLOR = /* glsl */ `
float tJitter = (terrainHash(floor(vTerrainCell)) - 0.5) * 3.6 * vTerrainMisc.x;
diffuseColor.rgb *= vTerrainColor * max(0.0, 1.0 + tJitter);
#ifdef TERRAIN_BLENDED
  diffuseColor.a *= vTerrainMisc.w;
#endif
`;

/** Liquid surfaces: animated ripples that tilt the shading normal and brighten or darken the surface. */
const FRAGMENT_NORMAL = /* glsl */ `
#ifdef TERRAIN_BLENDED
  float tShimmer = 0.0;
  if (vTerrainMisc.y > 0.5 && abs(vTerrainUp) > 0.5) {
    vec2 tP = vTerrainCell.xz;
    float tT = uTerrainTime;
    vec2 tK = vec2(${k(96)}, ${k(32)});
    vec2 tSlope = tK * cos(dot(tP, tK) + tT * 1.1) * 0.10;
    tK = vec2(${k(-48)}, ${k(144)});
    tSlope += tK * cos(dot(tP, tK) + tT * 1.4) * 0.07;
    tK = vec2(${k(256)}, ${k(224)});
    tSlope += tK * cos(dot(tP, tK) - tT * 2.1) * 0.03;
    tK = vec2(${k(-352)}, ${k(160)});
    tSlope += tK * cos(dot(tP, tK) + tT * 2.6) * 0.02;
    vec3 tRipple = normalize(vec3(-tSlope.x, 1.0, -tSlope.y));
    normal = normalize((viewMatrix * vec4(tRipple, 0.0)).xyz) * sign(vTerrainUp) * faceDirection;
    tShimmer = dot(tSlope, vec2(0.6, 0.8));
  }
#endif
#ifdef TERRAIN_DETAIL
  // Both sides of a leaf are lit like the ground below it.
  normal = normalize(vNormal);
#endif
`;

/** Baked light: sky exposure and occlusion scale the scene lights; block light is added on top. */
const FRAGMENT_LIGHT = /* glsl */ `
float tSky = vTerrainLight.x * sqrt(max(vTerrainLight.x, 0.0));
float tBlock = vTerrainLight.y * sqrt(max(vTerrainLight.y, 0.0));
float tOcclusion = 0.5 + 0.5 * vTerrainLight.z;
float tSkyLight = tSky * uTerrainSky;
reflectedLight.directDiffuse *= tSkyLight * tOcclusion;
reflectedLight.indirectDiffuse *= tSkyLight * tOcclusion;
reflectedLight.indirectDiffuse += diffuseColor.rgb * tOcclusion * (uTerrainBlock * tBlock * (1.0 - 0.6 * tSky * uTerrainDay) + uTerrainMin);
`;

/** Self-lit blocks ignore the lighting above; lava pulses slowly; water gets a sky tint and a sun glint at grazing angles. */
const FRAGMENT_OUTPUT = /* glsl */ `
vec3 tGlow = diffuseColor.rgb * uTerrainGlow;
#ifdef TERRAIN_BLENDED
  if (vTerrainMisc.y > 0.5) {
    outgoingLight *= 1.0 + tShimmer;
    vec3 tView = normalize(vViewPosition);
    float tFresnel = pow(1.0 - saturate(dot(normal, tView)), 3.0);
    outgoingLight = mix(outgoingLight, uTerrainTint * tSkyLight, tFresnel * 0.55);
    diffuseColor.a = mix(diffuseColor.a, 0.96, tFresnel);
    #if NUM_DIR_LIGHTS > 0
      vec3 tHalf = normalize(directionalLights[0].direction + tView);
      outgoingLight += directionalLights[0].color * pow(saturate(dot(normal, tHalf)), 90.0) * 0.35 * tSkyLight;
    #endif
  }
#else
  if (vTerrainMisc.z > 0.5) {
    float tFlow = sin(dot(vTerrainCell, vec3(${k(96)}, 0.9, ${k(64)})) + uTerrainTime * 0.6) * sin(dot(vTerrainCell, vec3(${k(-64)}, 0.5, ${k(128)})) - uTerrainTime * 0.45);
    float tBeat = sin(uTerrainTime * 0.9 + terrainHash(floor(vTerrainCell) + 17.0) * 6.2832);
    tGlow *= 0.82 + 0.3 * tFlow + 0.1 * tBeat;
  }
#endif
outgoingLight = mix(outgoingLight, tGlow, vTerrainLight.w);
`;

function inject(source: string, anchor: string, code: string, before = false): string {
  if (!source.includes(anchor)) throw new Error(`terrain material: shader anchor "${anchor}" not found`);
  return source.replace(anchor, before ? `${code}\n${anchor}` : `${anchor}\n${code}`);
}

export function createTerrainMaterials(): TerrainMaterials {
  const lighting: TerrainLighting = { nightSky: 0.7, minLight: 0.03, glow: 1, blockLight: new THREE.Color(1.0, 0.8, 0.52) };
  const uniforms = {
    uTerrainTime: { value: 0 },
    uTerrainSky: { value: 1 },
    uTerrainDay: { value: 1 },
    uTerrainMin: { value: lighting.minLight },
    uTerrainGlow: { value: lighting.glow },
    uTerrainBlock: { value: lighting.blockLight },
    uTerrainTint: { value: new THREE.Color(0xbfd8ee) },
    uDetailRange: { value: 96 },
    uDetailWind: { value: new THREE.Vector2() },
  };

  const extend = (material: THREE.MeshLambertMaterial, key: string): void => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      let vs = shader.vertexShader;
      vs = inject(vs, '#include <common>', VERTEX_PARS);
      vs = inject(vs, '#include <begin_vertex>', VERTEX_MAIN);
      vs = inject(vs, '#include <fog_vertex>', VERTEX_FOG);
      shader.vertexShader = vs;
      let fs = shader.fragmentShader;
      fs = inject(fs, '#include <common>', FRAGMENT_PARS);
      fs = inject(fs, '#include <color_fragment>', FRAGMENT_COLOR);
      fs = inject(fs, '#include <normal_fragment_maps>', FRAGMENT_NORMAL);
      fs = inject(fs, '#include <lights_fragment_end>', FRAGMENT_LIGHT);
      fs = inject(fs, '#include <envmap_fragment>', FRAGMENT_OUTPUT, true);
      shader.fragmentShader = fs;
    };
    material.customProgramCacheKey = () => key;
  };

  const opaque = new THREE.MeshLambertMaterial({ color: 0xffffff });
  opaque.name = 'terrain-opaque';
  extend(opaque, 'terrain-opaque');

  // Blended faces do not write depth, so nothing behind water or glass is ever cut out; three.js
  // draws them after all opaque geometry. A single double-sided pass keeps it to one draw call per chunk
  // and shows the water surface from below.
  const blended = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  blended.name = 'terrain-blended';
  blended.forceSinglePass = true;
  blended.defines = { TERRAIN_BLENDED: '' };
  extend(blended, 'terrain-blended');

  const detail = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  detail.name = 'terrain-detail';
  detail.defines = { TERRAIN_DETAIL: '' };
  extend(detail, 'terrain-detail');

  return {
    opaque,
    blended,
    detail,
    lighting,
    update(time: number, env: RenderEnv, detailRange: number): void {
      uniforms.uTerrainTime.value = time;
      uniforms.uTerrainDay.value = env.daylight;
      uniforms.uTerrainSky.value = lighting.nightSky + (1 - lighting.nightSky) * env.daylight;
      uniforms.uTerrainMin.value = lighting.minLight;
      uniforms.uTerrainGlow.value = lighting.glow;
      uniforms.uTerrainTint.value.copy(env.fogColor);
      uniforms.uDetailRange.value = detailRange;
      uniforms.uDetailWind.value.copy(env.wind);
    },
    dispose(): void {
      opaque.dispose();
      blended.dispose();
      detail.dispose();
    },
  };
}
