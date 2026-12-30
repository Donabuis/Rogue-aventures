import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { forwardFromYaw, rightFromYaw } from '../../core/math';

/**
 * PLACEHOLDER player controller: turns camera-relative input into a world-space move intent.
 * The movement module owns and replaces this file (sprint, dodge roll, glide, climb, swim).
 */
export function createPlayerControllerSystem(game: Game): System {
  return {
    name: 'playerController',
    update(): void {
      const p = game.player;
      if (!p || !p.intent) return;
      const input = game.input;
      const blocked = input.blocked || (p.vitals ? p.vitals.hp <= 0 : false);
      const mx = blocked ? 0 : input.moveX;
      const mz = blocked ? 0 : input.moveZ;
      const f = forwardFromYaw(input.cameraYaw);
      const r = rightFromYaw(input.cameraYaw);
      p.intent.x = r.x * mx + f.x * mz;
      p.intent.z = r.z * mx + f.z * mz;
      p.intent.jump = !blocked && input.pressed.jump;
      p.intent.jumpHeld = !blocked && input.held.jump;
      p.intent.sprint = !blocked && input.held.sprint;
    },
  };
}
