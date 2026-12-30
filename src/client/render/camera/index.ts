import * as THREE from 'three';
import { isAlive } from '../../../core/entity';
import type { Game } from '../../../core/game';
import { angleDiff, clamp, damp } from '../../../core/math';
import { getStat } from '../../../sim/stats/stats';
import { type RenderContext, entityRenderPos } from '../core';
import { easeOut, insideSolid, sweep } from './collision';
import { createLockMarker } from './lock-marker';
import {
  FOV_DASH, FOV_GLIDE, FOV_SPRINT, SHAKE_PITCH, SHAKE_ROLL, SHAKE_SHIFT, SHAKE_YAW, Shake, createSpring, explosionTrauma, hitTrauma, landingTrauma,
  liftOffset, limitLag, shakeNoise, shoulderOffset, snapSpring, springStep,
} from './math';
import type { CameraApi } from './types';

/** Lag of the camera behind a moving character, seconds: tight sideways, softer up and down so steps and jumps do not bob. */
const FOLLOW_TIME = 0.07;
const FOLLOW_TIME_Y = 0.13;
const FOLLOW_MAX_LAG = 1.1;
const FOLLOW_MAX_LAG_Y = 1.6;
/** The player moved further than this in one frame: a teleport, not travel. */
const TELEPORT_DISTANCE = 8;
/** Rates (per second) at which the camera returns outwards after an obstacle is gone, and follows the zoom wheel. */
const EASE_OUT_RATE = 3.2;
const ZOOM_RATE = 12;
const FOV_IN_RATE = 6;
const FOV_OUT_RATE = 3.5;
/** Lock-on: how fast the camera turns to frame the target (per second), and the pitch it may take doing so. */
const LOCK_TURN_RATE = 9;
const LOCK_PITCH_MIN = -1.0;
const LOCK_PITCH_MAX = 0.6;
/** Closer than this the direction to the target swings too wildly to follow. */
const LOCK_MIN_DISTANCE = 1.4;
const NEAREST = 0.05;

/**
 * Over-the-shoulder third-person camera.
 *
 * The camera looks along the input's yaw and pitch at a point above and to the right of the character's head, so
 * the crosshair in the middle of the screen is clear of the body. That point follows the interpolated player
 * position through a critically damped spring and is itself kept out of terrain; the camera then backs away from
 * it as far as the zoom and the terrain allow. Field of view widens with speed, impacts shake the view, and a
 * locked target is kept in frame. Every frame the crosshair ray goes to `game.input.aimOrigin` / `aimDir`.
 */
export function createCameraLayer(ctx: RenderContext): CameraApi {
  const followX = createSpring();
  const followY = createSpring();
  const followZ = createSpring();
  const lastTarget = new THREE.Vector3();
  const targetPos = new THREE.Vector3();
  const eye = { x: 0, y: 0, z: 0 };
  const lifted = { x: 0, y: 0, z: 0 };
  const lookAt = { x: 0, y: 0, z: 0 };
  const shake = new Shake();
  const marker = createLockMarker();
  ctx.scene.add(marker.object);

  let snapNext = true;
  // The input module does not exist yet when the layers are created: these are set on the first frame, which snaps.
  let zoom = 0;
  let dist = 0;
  let side = 0;
  let lift = 0;
  let fovKick = 0;
  let unsubs: Array<() => void> = [];

  function bind(game: Game): void {
    const ev = game.events;
    const snap = (e: { player: unknown }): void => {
      if (e.player === game.player) snapNext = true;
    };
    unsubs = [
      ev.on('player:spawned', snap),
      ev.on('player:respawned', snap),
      ev.on('combat:damage', (e) => {
        if (e.target !== game.player || e.dot || e.amount <= 0) return;
        shake.add(hitTrauma(e.amount / Math.max(1, getStat(e.target, 'maxHp')), e.blocked));
      }),
      ev.on('player:landed', (e) => {
        if (e.player === game.player) shake.add(landingTrauma(e.fallDistance));
      }),
      ev.on('vfx', (cue) => {
        if (!cue.name.startsWith('explosion_')) return;
        const p = ctx.camera.position;
        shake.add(explosionTrauma(Math.hypot(cue.pos.x - p.x, cue.pos.y - p.y, cue.pos.z - p.z)));
      }),
    ];
  }

  /** Turn the input's camera angles towards a locked target so that it sits under the crosshair. */
  function frameLock(game: Game, dt: number): boolean {
    const player = game.player;
    const id = player?.combat?.targetId;
    if (!player || id == null) return false;
    const target = game.entities.get(id);
    if (!target || !isAlive(target)) return false;
    entityRenderPos(target, ctx.alpha, targetPos);
    const chest = targetPos.y + (target.body ? target.body.height : 1) * 0.6;
    marker.place(targetPos.x, chest, targetPos.z);
    if (game.paused || game.input.blocked) return true;

    const input = ctx.client.input;
    const dx = targetPos.x - followX.x;
    const dz = targetPos.z - followZ.x;
    const flat = Math.hypot(dx, dz);
    if (flat < LOCK_MIN_DISTANCE) return true;
    // The crosshair ray starts a shoulder's width to the right of the character: lead the turn by that much.
    const yaw = Math.atan2(-dx, -dz) + Math.atan2(side, flat);
    const pitch = clamp(Math.atan2(chest - lookAt.y, flat), LOCK_PITCH_MIN, LOCK_PITCH_MAX);
    const k = damp(LOCK_TURN_RATE, dt);
    input.yaw += angleDiff(input.yaw, yaw) * k;
    input.pitch += (pitch - input.pitch) * k;
    game.input.cameraYaw = input.yaw;
    game.input.cameraPitch = input.pitch;
    return true;
  }

  return {
    name: 'camera',
    onGameStart(game: Game): void {
      bind(game);
      snapNext = true;
      shake.trauma = 0;
      fovKick = 0;
    },
    onGameEnd(): void {
      for (const off of unsubs) off();
      unsubs = [];
      marker.object.visible = false;
    },
    shake(amount: number): void {
      shake.add(amount);
    },
    snap(): void {
      snapNext = true;
    },
    update(dt: number): void {
      const game = ctx.game;
      const player = game?.player;
      if (!game || !player) return;
      const world = game.world;
      const input = game.input;
      const camera = ctx.camera;
      const body = player.body;

      // --- follow the character ---
      const tx = ctx.playerPos.x;
      const ty = ctx.playerPos.y + (body ? body.eyeHeight : 1.6);
      const tz = ctx.playerPos.z;
      const snap = snapNext || Math.hypot(tx - lastTarget.x, ty - lastTarget.y, tz - lastTarget.z) > TELEPORT_DISTANCE;
      lastTarget.set(tx, ty, tz);
      if (snap) {
        snapSpring(followX, tx);
        snapSpring(followY, ty);
        snapSpring(followZ, tz);
      } else {
        springStep(followX, tx, FOLLOW_TIME, dt);
        springStep(followY, ty, FOLLOW_TIME_Y, dt);
        springStep(followZ, tz, FOLLOW_TIME, dt);
        limitLag(followX, tx, FOLLOW_MAX_LAG);
        limitLag(followY, ty, FOLLOW_MAX_LAG_Y);
        limitLag(followZ, tz, FOLLOW_MAX_LAG);
      }
      eye.x = followX.x;
      eye.y = followY.x;
      eye.z = followZ.x;
      // The eased point can lag into a wall the character just rounded: the true head position is always free.
      if (insideSolid(world, eye.x, eye.y, eye.z)) {
        eye.x = tx;
        eye.y = ty;
        eye.z = tz;
      }

      marker.object.visible = frameLock(game, dt);
      if (marker.object.visible) marker.spin(ctx.time);

      const yaw = input.cameraYaw;
      const pitch = input.cameraPitch;
      const cosP = Math.cos(pitch);
      const dirX = -Math.sin(yaw) * cosP;
      const dirY = Math.sin(pitch);
      const dirZ = -Math.cos(yaw) * cosP;
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);

      // --- the look-at point: up from the eyes, then out over the right shoulder, each as far as terrain allows ---
      zoom = snap ? ctx.client.input.zoom : zoom + (ctx.client.input.zoom - zoom) * damp(ZOOM_RATE, dt);
      // The offsets go by how far away the camera really is, so one pushed in by a wall also moves in behind the character.
      const range = snap ? zoom : Math.min(zoom, dist);
      const liftFree = sweep(world, eye, 0, 1, 0, liftOffset(range));
      lift = snap ? liftFree : easeOut(lift, liftFree, EASE_OUT_RATE, dt);
      lifted.x = eye.x;
      lifted.y = eye.y + lift;
      lifted.z = eye.z;
      const sideFree = sweep(world, lifted, rightX, 0, rightZ, shoulderOffset(range));
      side = snap ? sideFree : easeOut(side, sideFree, EASE_OUT_RATE, dt);
      lookAt.x = lifted.x + rightX * side;
      lookAt.y = lifted.y;
      lookAt.z = lifted.z + rightZ * side;

      // --- back away from it: in at once when something is in the way, out again slowly ---
      const backFree = sweep(world, lookAt, -dirX, -dirY, -dirZ, zoom);
      dist = snap ? backFree : easeOut(dist, backFree, EASE_OUT_RATE, dt);
      let cx = lookAt.x - dirX * dist;
      let cy = lookAt.y - dirY * dist;
      let cz = lookAt.z - dirZ * dist;
      if (insideSolid(world, cx, cy, cz)) {
        dist = NEAREST;
        cx = lookAt.x - dirX * dist;
        cy = lookAt.y - dirY * dist;
        cz = lookAt.z - dirZ * dist;
      }
      snapNext = false;

      // The crosshair ray: from the camera through the middle of the screen, without the shake.
      input.aimOrigin.x = cx;
      input.aimOrigin.y = cy;
      input.aimOrigin.z = cz;
      input.aimDir.x = dirX;
      input.aimDir.y = dirY;
      input.aimDir.z = dirZ;

      // --- shake ---
      shake.update(dt);
      const s = ctx.client.settings.cameraShake ? shake.strength : 0;
      let roll = 0;
      let shakeYaw = 0;
      let shakePitch = 0;
      if (s > 0) {
        const t = ctx.time;
        shakeYaw = shakeNoise(t, 1) * SHAKE_YAW * s;
        shakePitch = shakeNoise(t, 2) * SHAKE_PITCH * s;
        roll = shakeNoise(t, 3) * SHAKE_ROLL * s;
        // Sideways and vertical only, and less than the margin the sweep keeps, so the shake cannot push the view into a wall.
        const shift = SHAKE_SHIFT * s;
        cx += rightX * shakeNoise(t, 4) * shift;
        cy += shakeNoise(t, 5) * shift;
        cz += rightZ * shakeNoise(t, 4) * shift;
      }
      camera.position.set(cx, cy, cz);
      camera.rotation.set(pitch + shakePitch, yaw + shakeYaw, roll, 'YXZ');

      // --- field of view: wider while moving fast ---
      let want = 0;
      if (body) {
        if (body.dashTime > 0) want = FOV_DASH;
        else if (body.mode === 'glide') want = FOV_GLIDE;
        else if (body.rt?.sprinting && Math.hypot(player.vel.x, player.vel.z) > 1) want = FOV_SPRINT;
      }
      fovKick = snap ? 0 : fovKick + (want - fovKick) * damp(want > fovKick ? FOV_IN_RATE : FOV_OUT_RATE, dt);
      const fov = ctx.client.settings.fov + (fovKick > 0.01 ? fovKick : 0);
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
    dispose(): void {
      for (const off of unsubs) off();
      unsubs = [];
      ctx.scene.remove(marker.object);
      marker.dispose();
    },
  };
}
