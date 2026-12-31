import * as THREE from 'three';
import type { RenderEnv } from '../core';
import { LIGHT_SCALE, SHORE_SCALE } from './mesher';
import { HEIGHT_SCALE } from './plants';
import { SC } from './surface';
import { SURFACE_PARS } from './surface-glsl';
import type { TerrainLighting } from './types';
import { WATER_OUTPUT, WATER_PARS, WATER_VERTEX_PARS, waveNumber } from './water-glsl';

/**
 * Terrain materials: MeshLambertMaterial (so the atmosphere layer's lights and fog apply) extended
 * with the mesher's baked per-vertex data. One opaque, one blended and one detail material are
 * shared by all chunks.
 *
 * Vertex attributes (see MeshPart): `aColor` = sRGB colour + block variance, `aLight` = sky
 * exposure, block light, packed ambient occlusion / flags / alpha, and glow; `aSurface` = surface class
 * and three class-dependent bytes (opaque and blended only). The patterns of the classes are in
 * surface-glsl.ts, water is in water-glsl.ts. In the detail
 * material (vegetation) the fourth colour byte is the height above the plant's root and the alpha
 * nibble is its sway stiffness: plants bend with the wind and shrink into the ground towards the
 * detail range (ground scatter and leaf sprigs already towards the shorter fine range), so hiding the detail mesh of a distant chunk shows no pop.
 *
 * Self-lit fragments (lanterns, flames, lava, ore flecks, windows at night) write their colour times
 * `lighting.glow` times 1.15 to 2.1, so in a linear HDR target the brightest channel of light sources
 * lies above 1, where a bloom threshold can pick them out.
 *
 * Fog in all three is by distance from the camera, not by view depth, so the fog hides the edge of
 * the loaded terrain at the sides of the screen as well as in its middle.
 */
export interface TerrainMaterials {
  opaque: THREE.MeshLambertMaterial;
  blended: THREE.MeshLambertMaterial;
  detail: THREE.MeshLambertMaterial;
  lighting: TerrainLighting;
  /**
   * `detailRange` is the distance in blocks at which vegetation has shrunk to nothing, `fineRange` the same for
   * ground scatter, leaf sprigs and water plants. `surfaceFade` scales how
   * early the surface patterns fade out: 1 at full quality, more to lose them closer to the camera.
   */
  update(time: number, env: RenderEnv, detailRange: number, fineRange: number, surfaceFade: number): void;
  dispose(): void;
}

const k = waveNumber;

const VERTEX_PARS = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aLight;
varying vec3 vTerrainColor;
varying vec4 vTerrainLight;
varying vec4 vTerrainMisc;
centroid varying vec3 vTerrainCell;
uniform float uTerrainTime;
#ifdef TERRAIN_DETAIL
  uniform float uDetailRange;
  uniform float uFineRange;
  uniform vec2 uDetailWind;
#else
  attribute vec4 aSurface;
  flat varying float vSurfaceClass;
  flat varying vec3 vSurfaceAxis;
  varying vec3 vSurfaceSec;
#endif
#ifdef TERRAIN_BLENDED
  ${WATER_VERTEX_PARS}
#endif
vec3 terrainLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
`;

const VERTEX_MAIN = /* glsl */ `
vTerrainColor = terrainLinear(aColor.rgb);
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
#ifdef TERRAIN_DETAIL
  vTerrainMisc = vec4(0.0, 0.0, tPulse, 1.0);
  float tRange = tPacked < 2.5 ? uFineRange : uDetailRange;
  vTerrainLight.z = 1.0;
  float tHeight = aColor.a * ${(255 / HEIGHT_SCALE).toFixed(4)};
  // Shrink into the ground towards the detail range; hanging plants (liquid bit) shrink up into their ceiling.
  vec2 tAway = (modelMatrix * vec4(position, 1.0)).xz - cameraPosition.xz;
  float tKeep = 1.0 - smoothstep(tRange * 0.7, tRange, length(tAway));
  transformed.y -= tHeight * (1.0 - tKeep) * (1.0 - 2.0 * tLiquid);
  // Wind: a steady lean plus two travelling waves, growing with the height above the root.
  float tFlex = tAlpha / 15.0 * tKeep;
  float tWind = length(uDetailWind);
  vec2 tP = vTerrainCell.xz;
  float tWave = sin(dot(tP, vec2(${k(40)}, ${k(72)})) + uTerrainTime * 1.9) + 0.6 * sin(dot(tP, vec2(${k(-152)}, ${k(96)})) + uTerrainTime * 3.1);
  float tBend = tFlex * tHeight * (0.35 + 0.65 * tHeight);
  transformed.xz += uDetailWind * tBend * (0.16 + 0.1 * tWave) + vec2(0.7, 0.4) * tBend * tWave * (0.02 + 0.03 * tWind);
#else
  vTerrainMisc = vec4(aColor.a, tLiquid, tPulse, tAlpha / 15.0);
  vSurfaceClass = aSurface.x;
  vSurfaceAxis = normal;
  vSurfaceSec = aSurface.yzw / 255.0;
  #ifdef TERRAIN_BLENDED
    if (tLiquid > 0.5) {
      if (aSurface.w > 128.0) transformed.y += waterHeight(vTerrainCell.xz, vSurfaceSec.y * ${(255 / SHORE_SCALE).toFixed(4)}, uTerrainTime);
    } else {
      vSurfaceSec = terrainLinear(vSurfaceSec);
    }
  #else
    vSurfaceSec = terrainLinear(vSurfaceSec);
    if (aSurface.x > ${SC.FLAME - 0.5} && aSurface.x < ${SC.FLOAT + 0.5}) {
      // The second byte is how far this vertex moves, the third tells the moving parts apart.
      float tAmount = aSurface.y / 255.0;
      float tPart = aSurface.z;
      if (aSurface.x > ${SC.FLAME + 0.5}) {
        transformed.y += tAmount * 0.09 * sin(uTerrainTime * 1.4 + tPart);
      } else {
        // Flames jump between poses instead of sliding, like the rest of the pixel art.
        float tPose = floor(uTerrainTime * 7.0 + tPart * 0.37);
        vec3 tJump = fract(sin(vec3(tPose * 12.9 + tPart, tPose * 7.3 + tPart * 1.7, tPose * 3.1 + tPart * 2.3)) * 43.5453) - 0.5;
        transformed += tJump * vec3(0.10, 0.26, 0.10) * tAmount;
      }
    }
  #endif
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
centroid varying vec3 vTerrainCell;

float terrainHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
#ifdef TERRAIN_DETAIL
  float sGlow;
  const float sHot = 1.35;
#else
  ${SURFACE_PARS}
#endif
#ifdef TERRAIN_BLENDED
  ${WATER_PARS}
#endif
`;

/** Per-block brightness jitter from the integer block position, so merged quads still show single blocks, then the surface pattern. */
const FRAGMENT_COLOR = /* glsl */ `
sGlow = vTerrainLight.w;
#ifdef TERRAIN_DETAIL
  // Plants are speckled in the same small cells as the ground, which fade with distance.
  vec3 tVoxel = floor(vTerrainCell * 16.0 + 0.03);
  float tNear = 1.0 - smoothstep(14.0, 34.0, length(vViewPosition));
  diffuseColor.rgb *= vTerrainColor * (1.0 + (terrainHash(tVoxel) - 0.5) * 0.34 * tNear);
#else
  float tJitter = (terrainHash(floor(vTerrainCell)) - 0.5) * 2.6 * vTerrainMisc.x;
  sCol = vTerrainColor * max(0.0, 1.0 + tJitter);
  sSec = vSurfaceSec;
  sHot = 1.0;
  sAlpha = 1.0;
  #ifdef TERRAIN_BLENDED
    if (vTerrainMisc.y > 0.5) {
      terrainWater(vTerrainCell, uTerrainTime);
      diffuseColor.a *= sAlpha;
    } else {
      // Windows of rooms light up as the day fades (the mesher marks the panes that have a room behind them).
      sGlow *= 1.0 - smoothstep(0.2, 0.75, uTerrainDay);
      terrainSurface(vTerrainCell, uTerrainTime);
      diffuseColor.a = min(1.0, diffuseColor.a * vTerrainMisc.w * sAlpha);
    }
  #else
    terrainSurface(vTerrainCell, uTerrainTime);
  #endif
  diffuseColor.rgb *= sCol;
#endif
`;

const FRAGMENT_NORMAL = /* glsl */ `
#ifdef TERRAIN_BLENDED
  // Ripples tilt the shading normal of the water surface.
  if (vTerrainMisc.y > 0.5 && abs(vSurfaceAxis.y) > 0.5) {
    vec3 tRipple = normalize(vec3(-wSlope.x, 1.0, -wSlope.y));
    normal = normalize((viewMatrix * vec4(tRipple, 0.0)).xyz) * sign(vSurfaceAxis.y) * faceDirection;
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
float tOcclusion = 0.44 + 0.56 * vTerrainLight.z;
float tSkyLight = tSky * uTerrainSky;
reflectedLight.directDiffuse *= tSkyLight * (0.25 + 0.75 * tOcclusion);
reflectedLight.indirectDiffuse *= tSkyLight * tOcclusion;
reflectedLight.indirectDiffuse += diffuseColor.rgb * tOcclusion * (uTerrainBlock * tBlock * (1.0 - 0.6 * tSky * uTerrainDay) + uTerrainMin);
`;

/** Self-lit parts ignore the lighting above; the ones marked with the pulse bit throb slowly. */
const FRAGMENT_OUTPUT = /* glsl */ `
#ifdef TERRAIN_BLENDED
  ${WATER_OUTPUT}
#endif
vec3 tGlow = diffuseColor.rgb * uTerrainGlow * sHot;
#ifndef TERRAIN_BLENDED
  if (vTerrainMisc.z > 0.5) tGlow *= 0.9 + 0.14 * sin(uTerrainTime * 1.1 + terrainHash(floor(vTerrainCell) + 17.0) * 6.2832);
#endif
outgoingLight = mix(outgoingLight, tGlow, sGlow);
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
    uSurfaceFade: { value: 1 },
    uWaterRain: { value: 0 },
    uWaterSky: { value: new THREE.Color(0xbfd8ff) },
    uDetailRange: { value: 96 },
    uFineRange: { value: 64 },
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
  // Both sides cast: with the far sides alone, as three.js has it, light leaks in along the foot of cave and house walls.
  opaque.shadowSide = THREE.DoubleSide;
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
    update(time: number, env: RenderEnv, detailRange: number, fineRange: number, surfaceFade: number): void {
      uniforms.uTerrainTime.value = time;
      uniforms.uTerrainDay.value = env.daylight;
      uniforms.uTerrainSky.value = lighting.nightSky + (1 - lighting.nightSky) * env.daylight;
      uniforms.uTerrainMin.value = lighting.minLight;
      uniforms.uTerrainGlow.value = lighting.glow;
      uniforms.uTerrainTint.value.copy(env.fogColor);
      uniforms.uSurfaceFade.value = surfaceFade;
      uniforms.uWaterRain.value = env.precipitation;
      uniforms.uWaterSky.value.copy(env.skyColor);
      uniforms.uDetailRange.value = detailRange;
      uniforms.uFineRange.value = fineRange;
      uniforms.uDetailWind.value.copy(env.wind);
    },
    dispose(): void {
      opaque.dispose();
      blended.dispose();
      detail.dispose();
    },
  };
}
