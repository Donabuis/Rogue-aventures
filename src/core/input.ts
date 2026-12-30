import type { Vec3 } from './math';

/** Abstract gameplay actions. The client maps keys, mouse buttons, gamepad and touch onto these. */
export const ACTIONS = [
  'jump', 'dodge', 'sprint', 'attack', 'special', 'ability1', 'ability2', 'ability3', 'ultimate', 'interact',
  'quick1', 'quick2', 'quick3', 'quick4', 'pet', 'mount', 'lockOn', 'build', 'place', 'remove',
] as const;
export type Action = (typeof ACTIONS)[number];

/**
 * The local player's input for the next simulation tick. The client writes it every frame;
 * the simulation only reads it, so a replay or a network peer can supply the same structure.
 */
export interface InputState {
  /** Movement relative to the camera: moveX > 0 is right, moveZ > 0 is forward. Length <= 1. */
  moveX: number;
  moveZ: number;
  /** Camera orientation in radians, same yaw convention as entities (see math.ts). */
  cameraYaw: number;
  cameraPitch: number;
  /** World-space ray through the crosshair: used for aiming, block targeting and interaction. */
  aimOrigin: Vec3;
  aimDir: Vec3;
  held: Record<Action, boolean>;
  /** Went down since the previous tick. The game clears these after every tick. */
  pressed: Record<Action, boolean>;
  released: Record<Action, boolean>;
  /** Gameplay input is suppressed (a menu is open). Movement and actions read as neutral. */
  blocked: boolean;
}

const flags = (): Record<Action, boolean> => {
  const out = {} as Record<Action, boolean>;
  for (const a of ACTIONS) out[a] = false;
  return out;
};

export function createInputState(): InputState {
  return {
    moveX: 0, moveZ: 0, cameraYaw: 0, cameraPitch: -0.3,
    aimOrigin: { x: 0, y: 0, z: 0 }, aimDir: { x: 0, y: 0, z: -1 },
    held: flags(), pressed: flags(), released: flags(), blocked: false,
  };
}

/** Clear the edge-triggered flags. Called by the game after each tick. */
export function clearInputEdges(input: InputState): void {
  for (const a of ACTIONS) {
    input.pressed[a] = false;
    input.released[a] = false;
  }
}
