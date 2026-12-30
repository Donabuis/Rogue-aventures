import { type Action, type InputState, ACTIONS, clearInputEdges } from '../../core/input';

/**
 * Button state by code (keys, mouse buttons, gamepad buttons, touch buttons) with edges collected between frames.
 * Events arrive at any time; `endFrame` is called once the frame has consumed them, so a press and release that
 * both happen between two frames still produce one press and one release.
 */
export class ButtonTracker {
  private readonly down = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly released = new Set<string>();

  press(code: string): void {
    if (this.down.has(code)) return;
    this.down.add(code);
    this.pressed.add(code);
  }

  release(code: string): void {
    if (this.down.delete(code)) this.released.add(code);
  }

  /** For devices that are polled instead of sending events. */
  set(code: string, down: boolean): void {
    if (down) this.press(code);
    else this.release(code);
  }

  /** Let go of everything (the window lost focus, so the key-up events will never arrive). */
  releaseAll(): void {
    for (const code of this.down) this.released.add(code);
    this.down.clear();
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  anyDown(codes: readonly string[]): boolean {
    for (let i = 0; i < codes.length; i++) if (this.down.has(codes[i] as string)) return true;
    return false;
  }

  anyPressed(codes: readonly string[]): boolean {
    for (let i = 0; i < codes.length; i++) if (this.pressed.has(codes[i] as string)) return true;
    return false;
  }

  anyReleased(codes: readonly string[]): boolean {
    for (let i = 0; i < codes.length; i++) if (this.released.has(codes[i] as string)) return true;
    return false;
  }

  endFrame(): void {
    this.pressed.clear();
    this.released.clear();
  }
}

/**
 * Write one frame of button state into the simulation's input.
 *
 * Edges are only ever switched on here: the game switches them off after each tick. A frame that runs several
 * ticks therefore delivers a press to the first one only, and a frame that runs none keeps it for the next.
 * While blocked (a menu has the input) everything reads neutral and pending edges are dropped, so nothing
 * pressed in a menu fires when it closes.
 */
export function writeActions(input: InputState, buttons: ButtonTracker, codesOf: (action: Action) => readonly string[], blocked: boolean): void {
  if (blocked) {
    for (let i = 0; i < ACTIONS.length; i++) input.held[ACTIONS[i] as Action] = false;
    clearInputEdges(input);
    return;
  }
  for (let i = 0; i < ACTIONS.length; i++) {
    const action = ACTIONS[i] as Action;
    const codes = codesOf(action);
    input.held[action] = buttons.anyDown(codes);
    if (buttons.anyPressed(codes)) input.pressed[action] = true;
    if (buttons.anyReleased(codes)) input.released[action] = true;
  }
}

/** Digital movement from four directions, normalized so diagonals are not faster. Writes moveX / moveZ. */
export function digitalMove(out: { x: number; y: number }, forward: boolean, back: boolean, left: boolean, right: boolean): void {
  const x = (right ? 1 : 0) - (left ? 1 : 0);
  const y = (forward ? 1 : 0) - (back ? 1 : 0);
  const len = Math.hypot(x, y);
  out.x = len > 0 ? x / len : 0;
  out.y = len > 0 ? y / len : 0;
}

/** Add movement sources and clamp the result to the unit circle, keeping analog lengths below 1. */
export function combineMove(out: { x: number; y: number }, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): void {
  let x = ax + bx + cx;
  let y = ay + by + cy;
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  out.x = x;
  out.y = y;
}
