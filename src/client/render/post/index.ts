import * as THREE from 'three';
import type { RenderContext, RenderLayer } from '../core';
import { aerialData } from '../atmosphere/aerial';
import type { AtmosphereApi } from '../atmosphere/types';
import { Bloom } from './bloom';
import { createEdgeMaterial, createGradeMaterial } from './grade';
import { PassRunner } from './pass';
import { LightShafts } from './shafts';
import { type PostTier, postTier, shaftStrength } from './tiers';
import { installToneMapping } from './tonemap';

/** What the pipeline did for the last frame, for tests, tuning and the performance overlay. */
export interface PostStats {
  /** The frame went through the pipeline (false on low quality). */
  pipeline: boolean;
  bloom: boolean;
  shafts: boolean;
  shadows: boolean;
  /** Samples per pixel of the scene target. */
  samples: number;
  /** Full-screen passes drawn after the scene. */
  passes: number;
  width: number;
  height: number;
}

/** Reach it with `client.render.getLayer<PostApi>('post')`. */
export interface PostApi extends RenderLayer {
  stats(): Readonly<PostStats>;
}

/** Strength of the glow and of the light shafts at the grading's own level of 1. */
const BLOOM_LEVEL = 0.34;
const SHAFT_LEVEL = 0.5;

/**
 * The effect pipeline. The scene is drawn into a multisampled half-float target in linear, already
 * exposed light; bloom and light shafts are taken from it at reduced size; one grading pass brings
 * everything to the screen. It is installed as `ctx.present`. On low quality it steps aside and the
 * renderer draws straight to the canvas with the same tone curve.
 *
 * `renderer.info` is reset once per frame here, so its render totals cover the whole frame:
 * shadow maps, the scene and the passes.
 */
export function createPostLayer(ctx: RenderContext): PostApi {
  const renderer = ctx.renderer;
  installToneMapping(renderer);
  renderer.info.autoReset = false;

  const passes = new PassRunner(renderer);
  const bloom = new Bloom();
  const shafts = new LightShafts();
  const grade = createGradeMaterial();
  const edges = createEdgeMaterial();
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const size = new THREE.Vector2();
  const forward = new THREE.Vector3();
  const sunPoint = new THREE.Vector3();
  const stats: PostStats = { pipeline: false, bloom: false, shafts: false, shadows: false, samples: 0, passes: 0, width: 0, height: 0 };

  let tier: PostTier | null = null;
  let scene: THREE.WebGLRenderTarget | null = null;
  /** The graded frame, waiting for edge smoothing. */
  let frame: THREE.WebGLRenderTarget | null = null;

  function releaseTargets(): void {
    scene?.depthTexture?.dispose();
    scene?.dispose();
    frame?.dispose();
    scene = null;
    frame = null;
    bloom.release();
    shafts.release();
  }

  function createTargets(t: PostTier): void {
    scene = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: t.samples, depthBuffer: true });
    scene.texture.name = 'scene';
    scene.texture.generateMipmaps = false;
    if (t.shafts) scene.depthTexture = new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType);
    if (t.fxaa) {
      frame = new THREE.WebGLRenderTarget(size.x, size.y, { depthBuffer: false });
      frame.texture.generateMipmaps = false;
    }
  }

  /** Strength of the light shafts this frame, and the place of the sun on the screen. */
  function aimShafts(): number {
    const sx = aerialData[12] as number;
    const sy = aerialData[13] as number;
    const sz = aerialData[14] as number;
    ctx.camera.getWorldDirection(forward);
    // The glow of the sky around the sun already fades with cloud, weather and water.
    const glow = Math.max(aerialData[8] as number, aerialData[9] as number, aerialData[10] as number);
    const amount = shaftStrength(sy, forward.x * sx + forward.y * sy + forward.z * sz, glow);
    if (amount > 0.01) {
      sunPoint.set(sx, sy, sz).multiplyScalar(100).add(ctx.camera.position).project(ctx.camera);
      shafts.sun.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5);
    }
    return amount;
  }

  function present(): void {
    const t = tier as PostTier;
    renderer.getDrawingBufferSize(size);
    if (!scene) createTargets(t);
    const target = scene as unknown as THREE.WebGLRenderTarget;
    if (target.width !== size.x || target.height !== size.y) {
      target.setSize(size.x, size.y);
      frame?.setSize(size.x, size.y);
    }

    renderer.setRenderTarget(target);
    renderer.render(ctx.scene, ctx.camera);

    const u = grade.uniforms;
    const look = ctx.client.render.getLayer<AtmosphereApi>('atmosphere')?.look();
    let count = 1;
    stats.bloom = ctx.client.settings.bloom && !!look && look.bloom > 0;
    if (stats.bloom) {
      bloom.setSize(size.x, size.y, t.bloomScale, t.bloomLevels);
      bloom.render(passes, target.texture);
      count += t.bloomLevels * 2 - 1;
    }
    const beams = t.shafts ? aimShafts() : 0;
    stats.shafts = beams > 0.01;
    if (stats.shafts) {
      shafts.setSize(size.x, size.y);
      shafts.render(passes, target.depthTexture as THREE.DepthTexture);
      count += 2;
    }

    u.tScene.value = target.texture;
    u.tBloom.value = stats.bloom ? bloom.texture : black;
    u.tShafts.value = stats.shafts ? shafts.texture : black;
    u.uBloom.value = stats.bloom && look ? look.bloom * BLOOM_LEVEL : 0;
    u.uShafts.value.set(aerialData[8] as number, aerialData[9] as number, aerialData[10] as number).multiplyScalar(beams * SHAFT_LEVEL);
    if (look) {
      u.uContrast.value = look.contrast;
      u.uSaturation.value = look.saturation;
      u.uShadowTint.value.set(look.shadowTint.r, look.shadowTint.g, look.shadowTint.b);
      u.uHighlightTint.value.set(look.highlightTint.r, look.highlightTint.g, look.highlightTint.b);
      u.uVignette.value = look.vignette;
      u.uLiquid.value.set(look.liquid.r, look.liquid.g, look.liquid.b);
      u.uSubmerged.value = look.submerged;
    }
    u.uTime.value = ctx.time % 1000;
    u.uAspect.value = size.x / size.y;
    if (frame) {
      passes.run(grade.material, frame);
      edges.frame.value = frame.texture;
      edges.texel.value.set(1 / size.x, 1 / size.y);
      passes.run(edges.material, null);
      count++;
    } else {
      passes.run(grade.material, null);
    }
    stats.passes = count;
    stats.width = size.x;
    stats.height = size.y;
  }

  return {
    name: 'post',

    update(): void {
      renderer.info.reset();
      const wanted = postTier(ctx.client.settings.quality);
      if (wanted !== tier) {
        releaseTargets();
        tier = wanted;
        ctx.present = wanted ? present : null;
        if (!wanted) renderer.setRenderTarget(null);
      }
      stats.pipeline = tier !== null;
      stats.samples = tier?.samples ?? 0;
      stats.shadows = renderer.shadowMap.enabled;
      if (!tier) {
        stats.bloom = false;
        stats.shafts = false;
        stats.passes = 0;
      }
    },

    stats(): Readonly<PostStats> {
      return stats;
    },

    dispose(): void {
      ctx.present = null;
      releaseTargets();
      bloom.dispose();
      shafts.dispose();
      passes.dispose();
      grade.material.dispose();
      edges.material.dispose();
      black.dispose();
    },
  };
}
