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
}
