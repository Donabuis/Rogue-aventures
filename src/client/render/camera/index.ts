import * as THREE from 'three';
import { dirFromYawPitch } from '../../../core/math';
import type { RenderContext, RenderLayer } from '../core';

/**
 * PLACEHOLDER camera: a third-person orbit around the player with a single terrain ray check.
 * The input-and-camera module owns and replaces this file.
 * Contract: position `ctx.camera` every frame and write the crosshair ray to `game.input.aimOrigin/aimDir`.
 */
export function createCameraLayer(ctx: RenderContext): RenderLayer {
  const target = new THREE.Vector3();
  return {
    name: 'camera',
    update(): void {
      const game = ctx.game;
      const player = game?.player;
      if (!game || !player) return;
      const input = game.input;
      const eye = player.body?.eyeHeight ?? 1.6;
      target.copy(ctx.playerPos);
      target.y += eye;
      const dir = dirFromYawPitch(input.cameraYaw, input.cameraPitch);
      let dist = ctx.client.input.zoom;
      const hit = game.world.raycast(target, { x: -dir.x, y: -dir.y, z: -dir.z }, dist, 'solid');
      if (hit) dist = Math.max(0.6, hit.dist - 0.3);
      ctx.camera.position.set(target.x - dir.x * dist, target.y - dir.y * dist, target.z - dir.z * dist);
      ctx.camera.lookAt(target);
      input.aimOrigin.x = ctx.camera.position.x;
      input.aimOrigin.y = ctx.camera.position.y;
      input.aimOrigin.z = ctx.camera.position.z;
      input.aimDir.x = dir.x;
      input.aimDir.y = dir.y;
      input.aimDir.z = dir.z;
    },
  };
}
