import * as THREE from 'three';
import { CHUNK_SIZE } from '../../../core/constants';
import type { RenderEnv } from '../core';
import type { TerrainLighting } from '../terrain/types';
import { CODE_GLOW, CODE_WIDTH_SHIFT, FACE_EAST, FACE_SOUTH, FACE_WATER, FACE_WEST, WATER_SKIRT_HEIGHT } from './builder';
import { HORIZON_SCALE } from './cells';
import { COVERAGE_REACH, COVERAGE_SIZE } from './coverage';

/**
 * Material of the distant landscape: a MeshLambertMaterial, so the scene's lights and whatever fog
 * the atmosphere layer installs apply as to all other terrain. The vertex shader expands the
 * builder's instances into quads. The fragment shader cuts the landscape out where the detailed
 * chunks or a finer level already show it, and adds block-grid colour detail and long shadows.
 */
export interface FarMaterials {
  /** One material per level; they share a program and all uniforms but the level's own. */
  readonly levels: readonly LevelMaterial[];
  readonly coverage: THREE.DataTexture;
  update(time: number, env: RenderEnv, lighting: TerrainLighting, playerX: number, playerZ: number): void;
  dispose(): void;
}

export interface LevelMaterial {
  readonly material: THREE.MeshLambertMaterial;
  readonly cell: { value: number };
  /** minX, minZ, maxX, maxZ of the finer level shown inside this one; min > max when there is none. */
  readonly inner: { value: THREE.Vector4 };
}

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : String(n));

/** 0..1: how far the detailed terrain of a chunk has taken over. */
const CHUNK_SHOWN = /* glsl */ `
float farChunkShown(vec2 chunk) {
  vec2 off = abs(chunk - uFarPlayer);
  return max(off.x, off.y) > ${f(COVERAGE_REACH)} ? 0.0 : texture2D(uFarCoverage, (chunk + 0.5) / ${f(COVERAGE_SIZE)}).r;
}
`;

const VERTEX_PARS = /* glsl */ `
attribute vec4 aCell;
attribute vec4 aTint;
attribute vec4 aShade;
uniform float uFarCell;
uniform sampler2D uFarCoverage;
uniform vec2 uFarPlayer;
${CHUNK_SHOWN}
varying vec3 vFarColor;
varying vec4 vFarShade;
varying vec3 vFarWorld;
varying vec3 vFarNormal;
varying vec2 vFarRise;
`;

const VERTEX_NORMAL = /* glsl */ `
float farCode = aTint.w;
float farWidth = floor(farCode / ${f(1 << CODE_WIDTH_SHIFT)});
farCode -= farWidth * ${f(1 << CODE_WIDTH_SHIFT)};
// The same bit marks lava on top faces and skirts on side faces.
float farGlow = step(${f(CODE_GLOW)}, farCode);
float farFace = farCode - farGlow * ${f(CODE_GLOW)};
if (farWidth < 0.5) farWidth = uFarCell;
float farSkirt = 0.0;
vec3 farLocal = aCell.xyz;
float farWater = step(${f(FACE_WATER - 0.5)}, farFace);
if (farFace < 0.5 || farWater > 0.5) {
  objectNormal = vec3(0.0, 1.0, 0.0);
  farLocal.xz += position.yx * farWidth;
  farLocal.y -= farWater * 0.125;
} else {
  farSkirt = farGlow;
  farGlow = 0.0;
  farLocal.y += position.y * aCell.w;
  // The sea ends a little below a full block.
  farLocal.y -= 0.125 * farSkirt * step(${f(WATER_SKIRT_HEIGHT - 0.5)}, aCell.w);
  if (farFace < ${f(FACE_EAST + 0.5)}) {
    objectNormal = vec3(1.0, 0.0, 0.0);
    farLocal.z += (1.0 - position.x) * farWidth;
  } else if (farFace < ${f(FACE_WEST + 0.5)}) {
    objectNormal = vec3(-1.0, 0.0, 0.0);
    farLocal.z += position.x * farWidth;
  } else if (farFace < ${f(FACE_SOUTH + 0.5)}) {
    objectNormal = vec3(0.0, 0.0, 1.0);
    farLocal.x += position.x * farWidth;
  } else {
    objectNormal = vec3(0.0, 0.0, -1.0);
    farLocal.x += (1.0 - position.x) * farWidth;
  }
}
`;

const VERTEX_MAIN = /* glsl */ `
vFarWorld = farLocal + vec3(modelMatrix[3].x, 0.0, modelMatrix[3].z);
vec3 farSrgb = aTint.rgb / 255.0;
vFarColor = mix(farSrgb / 12.92, pow((farSrgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, farSrgb));
vFarShade = vec4(aShade.xy / ${f(HORIZON_SCALE)}, aShade.z / 255.0, farGlow + 2.0 * farWater);
vFarNormal = objectNormal;
vFarRise = vec2(position.y * aCell.w, aCell.w);
// Lie just below the detailed surface wherever that is present. A side face moves with the top it hangs from.
vec2 farAt = aCell.xz + modelMatrix[3].xz + 0.5 * farWidth * (farFace < 0.5 || farWater > 0.5 ? vec2(1.0) : abs(objectNormal.zx)) - objectNormal.xz;
farLocal.y -= 1.25 * step(0.01, farChunkShown(floor(farAt / ${f(CHUNK_SIZE)})));
// Elsewhere a skirt would only show as a dark line along the chunk border: fold it away.
if (farSkirt > 0.5 && farChunkShown(floor((farAt + 2.0 * objectNormal.xz) / ${f(CHUNK_SIZE)})) == 0.0) farLocal.y = aCell.y;
transformed = farLocal;
`;

const FOG_RADIAL = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uFarCell;
uniform vec4 uFarInner;
uniform sampler2D uFarCoverage;
uniform vec2 uFarPlayer;
uniform float uFarTime;
uniform float uFarSky;
uniform float uFarMin;
uniform float uFarGlow;
uniform float uFarView;
uniform vec3 uFarSun;
uniform vec3 uFarTint;
uniform vec3 uFarZenith;
varying vec3 vFarColor;
varying vec4 vFarShade;
varying vec3 vFarWorld;
varying vec3 vFarNormal;
varying vec2 vFarRise;

float farHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
${CHUNK_SHOWN}`;

/**
 * Cut-outs. A face on a border belongs to the side it looks at. Inside a covered chunk the landscape
 * dissolves in small blocks over half a chunk from the edge of the detailed terrain inwards.
 */
const FRAGMENT_CUT = /* glsl */ `
vec2 farSide = vFarWorld.xz + vFarNormal.xz * 0.5;
// Run on under the finer level for a pixel's footprint, or antialiasing leaves a dotted crack along its edge.
vec2 farSlack = min(vec2(0.5) + 1.5 * fwidth(vFarWorld.xz), vec2(uFarCell * 2.0));
if (all(greaterThan(farSide, uFarInner.xy + farSlack)) && all(lessThan(farSide, uFarInner.zw - farSlack))) discard;
vec2 farChunk = floor(farSide / ${f(CHUNK_SIZE)});
float farShown = farChunkShown(farChunk);
if (farShown > 0.0) {
  vec2 farIn = farSide - farChunk * ${f(CHUNK_SIZE)};
  vec4 farBand = clamp(vec4(farIn, ${f(CHUNK_SIZE)} - farIn) / ${f(CHUNK_SIZE / 2)}, 0.0, 1.0);
  vec4 farNext = vec4(
    farChunkShown(farChunk - vec2(1.0, 0.0)), farChunkShown(farChunk - vec2(0.0, 1.0)),
    farChunkShown(farChunk + vec2(1.0, 0.0)), farChunkShown(farChunk + vec2(0.0, 1.0)));
  vec4 farKeep = max(farBand, farNext);
  float farGone = farShown * min(min(farKeep.x, farKeep.y), min(farKeep.z, farKeep.w));
  if (farHash(floor(vFarWorld - vFarNormal * 0.25)) < farGone) discard;
}
`;

/** Colour detail on a grid of half a cell, so a large flat face still reads as many blocks. */
const FRAGMENT_COLOR = /* glsl */ `
bool farIsWater = vFarShade.w > 1.5;
vec3 farTexel = floor((vFarWorld - vFarNormal * 0.25) / (uFarCell * 0.5));
float farGrain = floor(farHash(farTexel) * 4.0) / 3.0 - 0.5;
diffuseColor.rgb *= vFarColor * (1.0 + farGrain * (farIsWater ? 0.03 : 0.13));
`;

/** Water: slow swells tilt the normal of each texel, for a broken sparkle towards the light. */
const FRAGMENT_NORMAL = /* glsl */ `
if (farIsWater) {
  vec2 farP = floor(vFarWorld.xz / 2.0) * 2.0;
  float farWave = farHash(vec3(farP, 3.0)) * 6.2832;
  vec2 farTilt = 0.035 * vec2(sin(uFarTime * 0.9 + farWave + farP.x * 0.03), cos(uFarTime * 0.7 + farWave * 1.7 + farP.y * 0.04));
  normal = normalize((viewMatrix * vec4(normalize(vec3(farTilt.x, 1.0, farTilt.y)), 0.0)).xyz);
}
`;

const FRAGMENT_LIGHT = /* glsl */ `
float farSlope = uFarSun.y / max(length(uFarSun.xz), 0.05);
float farHorizon = uFarSun.x > 0.0 ? vFarShade.x : vFarShade.y;
float farLit = smoothstep(-0.05, 0.07, farSlope - farHorizon);
// The detailed terrain has no such shadows, so they come in beyond its edge.
farLit = mix(1.0, farLit, smoothstep(uFarView * 0.9, uFarView * 1.7, length(vFarWorld.xz - cameraPosition.xz)));
// Side faces darken towards their foot.
float farOpen = vFarShade.z;
if (vFarRise.y > 0.0) farOpen *= 0.62 + 0.38 * clamp(vFarRise.x / min(vFarRise.y, uFarCell * 1.5), 0.0, 1.0);
reflectedLight.directDiffuse *= uFarSky * farLit * (0.4 + 0.6 * farOpen);
reflectedLight.indirectDiffuse *= uFarSky * farOpen;
reflectedLight.indirectDiffuse += diffuseColor.rgb * uFarMin;
`;

const FRAGMENT_OUTPUT = /* glsl */ `
if (farIsWater) {
  vec3 farView = normalize(vViewPosition);
  float farFacing = saturate(dot(normal, farView));
  vec3 farMirror = mix(uFarTint, uFarZenith, smoothstep(0.1, 0.7, farFacing));
  outgoingLight = mix(outgoingLight, farMirror * uFarSky, 0.03 + 0.55 * pow(1.0 - farFacing, 4.0));
  #if NUM_DIR_LIGHTS > 0
    vec3 farHalf = normalize(directionalLights[0].direction + farView);
    outgoingLight += directionalLights[0].color * floor(pow(saturate(dot(normal, farHalf)), 160.0) * 4.0 + 0.3) * 0.16 * farLit;
  #endif
} else if (vFarShade.w > 0.5) {
  float farBeat = 0.9 + 0.25 * sin(uFarTime * 0.7 + farHash(farTexel + 5.0) * 6.2832);
  outgoingLight = diffuseColor.rgb * uFarGlow * farBeat;
}
`;

function inject(source: string, anchor: string, code: string, before = false): string {
  if (!source.includes(anchor)) throw new Error(`far material: shader anchor "${anchor}" not found`);
  return source.replace(anchor, before ? `${code}\n${anchor}` : `${anchor}\n${code}`);
}

export function createFarMaterials(levels: number): FarMaterials {
  const coverage = new THREE.DataTexture(new Uint8Array(COVERAGE_SIZE * COVERAGE_SIZE), COVERAGE_SIZE, COVERAGE_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  coverage.wrapS = coverage.wrapT = THREE.RepeatWrapping;
  coverage.magFilter = coverage.minFilter = THREE.NearestFilter;
  coverage.unpackAlignment = 1;
  coverage.needsUpdate = true;

  const shared = {
    uFarCoverage: { value: coverage },
    uFarPlayer: { value: new THREE.Vector2() },
    uFarTime: { value: 0 },
    uFarSky: { value: 1 },
    uFarMin: { value: 0 },
    uFarGlow: { value: 1 },
    uFarView: { value: 224 },
    uFarSun: { value: new THREE.Vector3(0, 1, 0) },
    uFarTint: { value: new THREE.Color() },
    uFarZenith: { value: new THREE.Color() },
  };

  const make = (index: number): LevelMaterial => {
    const cell = { value: 4 };
    const inner = { value: new THREE.Vector4(1, 1, 0, 0) };
    const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
    material.name = `far-${index}`;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, { uFarCell: cell, uFarInner: inner });
      let vs = shader.vertexShader;
      vs = inject(vs, '#include <common>', VERTEX_PARS);
      vs = inject(vs, '#include <beginnormal_vertex>', VERTEX_NORMAL);
      vs = inject(vs, '#include <begin_vertex>', VERTEX_MAIN);
      vs = inject(vs, '#include <fog_vertex>', FOG_RADIAL);
      shader.vertexShader = vs;
      let fs = shader.fragmentShader;
      fs = inject(fs, '#include <common>', FRAGMENT_PARS);
      fs = inject(fs, '#include <clipping_planes_fragment>', FRAGMENT_CUT);
      fs = inject(fs, '#include <color_fragment>', FRAGMENT_COLOR);
      fs = inject(fs, '#include <normal_fragment_maps>', FRAGMENT_NORMAL);
      fs = inject(fs, '#include <lights_fragment_end>', FRAGMENT_LIGHT);
      fs = inject(fs, '#include <envmap_fragment>', FRAGMENT_OUTPUT, true);
      shader.fragmentShader = fs;
    };
    material.customProgramCacheKey = () => 'far-terrain';
    return { material, cell, inner };
  };
  const list = Array.from({ length: levels }, (_, i) => make(i));

  return {
    levels: list,
    coverage,
    update(time, env, lighting, playerX, playerZ): void {
      shared.uFarTime.value = time;
      shared.uFarSky.value = lighting.nightSky + (1 - lighting.nightSky) * env.daylight;
      shared.uFarMin.value = lighting.minLight;
      shared.uFarGlow.value = lighting.glow;
      shared.uFarView.value = env.viewRange;
      shared.uFarSun.value.copy(env.sunDir);
      shared.uFarTint.value.copy(env.fogColor);
      shared.uFarZenith.value.copy(env.skyColor);
      shared.uFarPlayer.value.set(Math.floor(playerX / CHUNK_SIZE), Math.floor(playerZ / CHUNK_SIZE));
    },
    dispose(): void {
      for (const l of list) l.material.dispose();
      coverage.dispose();
    },
  };
}
