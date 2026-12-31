/**
 * The entity material: a standard lit three.js material with three small additions compiled into it.
 *   surface  every face is divided into 1/16 block cells that vary a little in brightness, with a light
 *            top row, so models read as built from fine voxels (see `cells` in voxel.ts)
 *   glow     per-vertex self-illumination for eyes, runes, crystals and magic
 *   rim      a soft sky-coloured edge, or a rank-coloured one on elites, champions and bosses
 * Everything else (lights, shadows, fog, skinning) is stock, so whatever the scene's lighting does
 * applies to entities too. One program serves all of them.
 */
import * as THREE from 'three';

const OPACITY_STEPS = 10;
const FLASH_STEPS = 3;
export const RANK_COUNT = 4;

/** Aura colour and rim strength by rank: normal, elite, champion, boss. */
export const RANK_COLORS: readonly number[] = [0x000000, 0xffc83a, 0xb45cff, 0xff4a2a];
const RANK_RIM = [0, 0.7, 0.9, 1];

const VERTEX_HEAD = `
attribute vec4 cell;
attribute float glow;
varying vec4 vCell;
varying float vGlow;
`;
const FRAGMENT_HEAD = `
varying vec4 vCell;
varying float vGlow;
uniform vec3 uSkyRim;
uniform vec3 uRankRim;
float entityCellHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
`;
const SURFACE = `#include <color_fragment>
{
  // Fades out where a cell is smaller than about a pixel and a half, so distant models stay calm.
  vec2 perPixel = fwidth(vCell.xy);
  float crisp = clamp(1.6 - 2.0 * max(perPixel.x, perPixel.y), 0.0, 1.0);
  vec2 at = floor(vCell.xy);
  float h = entityCellHash(vec3(at, vCell.z)) - 0.5;
  float lip = at.y < 0.5 ? 0.9 : 0.0;
  diffuseColor.rgb *= 1.0 + vCell.w * (2.0 * h + lip) * crisp;
}
vec3 entityGlow = diffuseColor.rgb * vGlow;
diffuseColor.rgb /= 1.0 + vGlow;
`;
const EMISSIVE = `#include <emissivemap_fragment>
{
  float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  float edge = 1.0 - facing;
  edge *= edge;
  totalEmissiveRadiance += entityGlow + uSkyRim * edge * (0.35 + diffuseColor.rgb) + uRankRim * edge * edge * edge;
}
`;

/**
 * A handful of shared materials instead of one per entity: by rank, opacity step and hit-flash
 * step. Entities switch between them when their state changes.
 */
export class EntityMaterials {
  private readonly pool: Array<THREE.MeshLambertMaterial | undefined> = [];
  private readonly skyRim = { value: new THREE.Color(0, 0, 0) };

  static index(rank: number, opacity: number, flash: number): number {
    const o = Math.max(1, Math.min(OPACITY_STEPS, Math.round(opacity * OPACITY_STEPS)));
    const f = flash <= 0 ? 0 : flash > 0.1 ? 3 : flash > 0.05 ? 2 : 1;
    return (rank * (OPACITY_STEPS + 1) + o) * (FLASH_STEPS + 1) + f;
  }

  /** Follow the sky: the rim is a fraction of the ambient light. */
  update(sky: THREE.Color, ambient: number): void {
    this.skyRim.value.copy(sky).multiplyScalar(Math.min(1.5, ambient) * 0.13);
  }

  get(index: number): THREE.Material {
    let m = this.pool[index];
    if (m) return m;
    const flash = (index % (FLASH_STEPS + 1)) / FLASH_STEPS;
    const rest = Math.floor(index / (FLASH_STEPS + 1));
    const opacity = (rest % (OPACITY_STEPS + 1)) / OPACITY_STEPS;
    const rank = Math.floor(rest / (OPACITY_STEPS + 1));
    m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: opacity < 1, opacity });
    m.emissive.setScalar(flash * 0.85);
    const rankRim = { value: new THREE.Color(RANK_COLORS[rank] as number).multiplyScalar(RANK_RIM[rank] as number) };
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uSkyRim = this.skyRim;
      shader.uniforms.uRankRim = rankRim;
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCell = cell;\nvGlow = glow;');
      shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace('#include <color_fragment>', SURFACE).replace('#include <emissivemap_fragment>', EMISSIVE);
    };
    m.customProgramCacheKey = () => 'rogue-entity';
    this.pool[index] = m;
    return m;
  }

  dispose(): void {
    for (const m of this.pool) m?.dispose();
    this.pool.length = 0;
  }
}
