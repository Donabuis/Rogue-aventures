import * as THREE from 'three';
import { CHUNK_SIZE } from '../../../core/constants';
import type { RenderContext, RenderLayer } from '../core';

/**
 * PLACEHOLDER atmosphere: a flat sky colour, linear fog and two lights following the day clock.
 * The atmosphere module owns and replaces this file. Contract: it owns `scene.background`,
 * `scene.fog` and the scene's global lights, and fills `ctx.env` every frame.
 */
export function createAtmosphereLayer(ctx: RenderContext): RenderLayer {
  const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x8a7a5a, 1.1);
  const sun = new THREE.DirectionalLight(0xfff2d9, 1.6);
  ctx.scene.add(hemi, sun, sun.target);
  const fog = new THREE.Fog(0xbfd8ee, 80, 220);
  ctx.scene.fog = fog;
  const day = new THREE.Color(0x8fc1f0);
  const night = new THREE.Color(0x0b1026);
  const sky = new THREE.Color();
  ctx.scene.background = sky;

  return {
    name: 'atmosphere',
    update(): void {
      const env = ctx.env;
      const t = ctx.game ? ctx.game.time.dayTime : 0.4;
      const angle = (t - 0.25) * Math.PI * 2;
      const elevation = Math.sin(angle);
      env.daylight = THREE.MathUtils.clamp(elevation * 3 + 0.5, 0, 1);
      env.sunDir.set(Math.cos(angle), Math.abs(elevation), 0.35).normalize();
      env.viewRange = ctx.client.settings.viewDistance * CHUNK_SIZE;
      env.fogFar = env.viewRange * 0.95;
      env.fogNear = env.viewRange * 0.45;
      sky.copy(night).lerp(day, env.daylight);
      env.fogColor.copy(sky);
      env.sunIntensity = 0.15 + 1.5 * env.daylight;
      env.ambientIntensity = 0.35 + 0.8 * env.daylight;
      hemi.intensity = env.ambientIntensity;
      sun.intensity = env.sunIntensity;
      sun.position.copy(ctx.playerPos).addScaledVector(env.sunDir, 200);
      sun.target.position.copy(ctx.playerPos);
      fog.color.copy(env.fogColor);
      fog.near = env.fogNear;
      fog.far = env.fogFar;
    },
    dispose(): void {
      ctx.scene.remove(hemi, sun, sun.target);
      ctx.scene.fog = null;
    },
  };
}
