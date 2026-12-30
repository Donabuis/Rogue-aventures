import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { clamp01 } from '../../core/math';
import type { MoveIntent } from '../physics/types';

/** A dodge pressed slightly too early (end of a roll, mid mantle) still comes out. */
const DODGE_BUFFER = 0.15;
/** Camera pitch (radians, negative looks down) at which a glide starts to dive or to pull up. */
const GLIDE_DIVE_PITCH = -0.45;
const GLIDE_PULL_PITCH = -0.05;
const GLIDE_PITCH_RANGE = 0.45;

function neutral(intent: MoveIntent): void {
  intent.x = 0;
  intent.z = 0;
  intent.jump = false;
  intent.jumpHeld = false;
  intent.sprint = false;
  intent.vertical = 0;
  intent.glide = false;
  intent.climb = false;
  intent.faceYaw = null;
}

/**
 * Turns the local player's input into a movement intent for the physics system and triggers dodge rolls.
 * Movement is relative to the camera; on a wall it is relative to the wall (forward climbs).
 * Attacks and abilities belong to the combat module.
 */
export function createPlayerControllerSystem(game: Game): System {
  let dodgeBuffer = 0;

  return {
    name: 'playerController',
    update(dt: number): void {
      const p = game.player;
      if (!p || !p.intent || !p.body) return;
      const input = game.input;
      const intent = p.intent;
      const body = p.body;
      if (input.blocked || (p.vitals !== undefined && p.vitals.hp <= 0)) {
        neutral(intent);
        dodgeBuffer = 0;
        return;
      }

      let mx = input.moveX;
      let mz = input.moveZ;
      const len = Math.hypot(mx, mz);
      if (len > 1) {
        mx /= len;
        mz /= len;
      }
      const sin = Math.sin(input.cameraYaw);
      const cos = Math.cos(input.cameraYaw);
      // Camera right is (cos, -sin) and camera forward is (-sin, -cos) on the XZ plane.
      const worldX = cos * mx - sin * mz;
      const worldZ = -sin * mx - cos * mz;
      const moving = len > 0.15;

      const mode = body.mode;
      const onWall = mode === 'climb' && body.rt !== undefined && body.rt.wallClimb;
      intent.vertical = 0;
      intent.faceYaw = input.held.attack || input.held.special ? input.cameraYaw : null;
      if (onWall && body.rt) {
        // Forward and back climb; left and right shuffle along the wall.
        intent.x = -body.rt.wallZ * mx;
        intent.z = body.rt.wallX * mx;
        intent.vertical = mz;
        intent.faceYaw = null;
      } else {
        intent.x = worldX;
        intent.z = worldZ;
        if (mode === 'glide') {
          // The glider follows the camera: look down to dive, level out or up to pull up.
          intent.faceYaw = input.cameraYaw;
          intent.vertical =
            clamp01((input.cameraPitch - GLIDE_PULL_PITCH) / GLIDE_PITCH_RANGE) - clamp01((GLIDE_DIVE_PITCH - input.cameraPitch) / GLIDE_PITCH_RANGE);
        } else if (mode === 'swim' && input.held.dodge) {
          intent.vertical = -1;
        }
      }
      intent.jump = input.pressed.jump;
      intent.jumpHeld = input.held.jump;
      intent.sprint = input.held.sprint;
      intent.glide = false;
      // Falling against a wall while pushing forward catches it, so a jump that comes up short is not a death sentence.
      intent.climb = !body.onGround && body.airTime > 0.25 && p.vel.y < -3 && mz > 0.5;

      if (input.pressed.dodge) dodgeBuffer = DODGE_BUFFER;
      if (dodgeBuffer > 0) {
        dodgeBuffer -= dt;
        // Standing still: hop back, away from where the camera looks.
        let dirX = sin;
        let dirZ = cos;
        if (onWall && body.rt) {
          dirX = -body.rt.wallX;
          dirZ = -body.rt.wallZ;
        } else if (moving) {
          dirX = worldX;
          dirZ = worldZ;
        }
        if (mode === 'swim' || game.physics.dodge(p, dirX, dirZ)) dodgeBuffer = 0;
      }
    },
  };
}
