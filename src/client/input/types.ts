import type { Action } from '../../core/input';

/**
 * Client input: reads keyboard, mouse, gamepad and touch, owns the camera angles and zoom, and
 * writes the local InputState into `game.input` once per frame.
 */
export interface InputApi {
  /** Called once per frame before the simulation ticks. */
  update(dt: number): void;
  isHeld(action: Action): boolean;
  /** The pointer is captured for camera control. */
  readonly pointerLocked: boolean;
  requestPointerLock(): void;
  exitPointerLock(): void;
  /**
   * Subscribe to non-gameplay key presses (menus). `code` is a KeyboardEvent.code such as 'Escape' or 'KeyI'.
   * Returns an unsubscribe function.
   */
  onKey(handler: (code: string, ev: KeyboardEvent) => void): () => void;
  /** Third-person camera distance in blocks. */
  zoom: number;
  /** Camera angles (radians). The camera layer reads them through game.input; menus may set them. */
  yaw: number;
  pitch: number;
  /** Key codes currently bound to an action or UI command, for control hints. */
  bindingsFor(action: string): string[];
  dispose(): void;

  // --- additions of the input-and-camera module ---
  /** The on-screen touch controls are in use: the game is being played on a touch screen. */
  readonly touchActive: boolean;
  /** A gamepad is the device that was used last. */
  readonly gamepadActive: boolean;
  /**
   * How the mouse turns the camera: 'lock' captures the pointer on a canvas click; 'drag' (pointer lock is
   * unavailable or was refused) turns while a mouse button is held on the canvas.
   */
  readonly lookMode: 'lock' | 'drag';
  /**
   * The four movement directions as rebindable commands, for the controls settings. `id` is the key under which
   * the binding is stored in `settings.keybinds` (moveForward, moveBack, moveLeft, moveRight); `bindingsFor(id)`
   * works for these ids too.
   */
  movementBindings(): MovementBinding[];
  /** Gamepad buttons (standard mapping) that trigger an action, as 'Pad<index>' codes. The pad mapping is fixed. */
  gamepadBindingsFor(action: string): string[];
}

export interface MovementBinding {
  id: string;
  label: string;
  codes: string[];
}
