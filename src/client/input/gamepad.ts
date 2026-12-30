import type { Action } from '../../core/input';
import type { ButtonTracker } from './buttons';

/** The parts of the Gamepad API this module reads, so tests and replays can supply plain objects. */
export interface PadLike {
  readonly axes: readonly number[];
  readonly buttons: ReadonlyArray<{ readonly pressed: boolean; readonly value: number }>;
  readonly connected?: boolean;
  readonly mapping?: string;
}

/** Stick travel below this (of 1) is ignored, so a worn stick does not drift. */
export const STICK_DEADZONE = 0.18;
/** Stick travel at which the output reaches 1: most sticks never quite reach the corners. */
export const STICK_SATURATION = 0.95;
/** Response curve exponents: movement stays linear (analog walking speed), looking is finer near the centre. */
export const MOVE_CURVE = 1;
export const LOOK_CURVE = 1.8;
/** Analog triggers count as pressed past this value. */
export const TRIGGER_THRESHOLD = 0.35;
/** Camera turn rates at full deflection, radians per second, before the sensitivity setting. */
export const PAD_YAW_RATE = 3.1;
export const PAD_PITCH_RATE = 1.9;

/** Standard mapping button indices. */
const A = 0;
const SELECT = 8;
const START = 9;
const LEFT_STICK = 10;
/** Buttons that map straight onto one tracker code each. */
const DIRECT = [1, 2, 3, 4, 5, 6, 7, 11, 12, 13, 14, 15] as const;
const DIRECT_CODES = DIRECT.map((i) => `Pad${i}`);
const JUMP_CODE = 'Pad0';
const INTERACT_CODE = 'Pad0:focus';
const SPRINT_CODE = 'Pad10:toggle';

/**
 * Tracker codes per action for a standard-mapping pad. Fixed, not rebindable. A is jump, or interact when it goes
 * down while something is in focus; clicking the left stick toggles sprint until the stick is let go.
 * The part before a colon is the physical button.
 */
export const PAD_BINDS: Readonly<Partial<Record<Action, readonly string[]>>> = {
  jump: [JUMP_CODE], interact: [INTERACT_CODE], dodge: ['Pad1'], attack: ['Pad2'], special: ['Pad3'],
  ability1: ['Pad4'], ability2: ['Pad5'], ability3: ['Pad6'], ultimate: ['Pad7'],
  sprint: [SPRINT_CODE], lockOn: ['Pad11'], quick1: ['Pad12'], quick2: ['Pad15'], quick3: ['Pad13'], quick4: ['Pad14'],
};

/**
 * Radial dead zone and response curve. The direction of the stick is kept; its length is remapped so that the
 * dead zone edge is 0 and the saturation point is 1, then raised to `exponent`. Returns the output length.
 */
export function shapeStick(x: number, y: number, out: { x: number; y: number }, exponent = 1): number {
  const m = Math.hypot(x, y);
  if (!(m > STICK_DEADZONE)) {
    out.x = 0;
    out.y = 0;
    return 0;
  }
  const t = Math.min(1, (m - STICK_DEADZONE) / (STICK_SATURATION - STICK_DEADZONE));
  const s = exponent === 1 ? t : Math.pow(t, exponent);
  out.x = (x / m) * s;
  out.y = (y / m) * s;
  return s;
}

/** What a pad contributed this frame, plus the latches that outlive a frame. */
export interface PadState {
  /** Left stick: x right, y forward. Length 0..1. */
  moveX: number;
  moveY: number;
  /** Right stick: x right, y down. Length 0..1. */
  lookX: number;
  lookY: number;
  /** Something on the pad is in use this frame. */
  used: boolean;
  sprint: boolean;
  /** What the A button is doing since it went down: 0 nothing, 1 jump, 2 interact. */
  aRole: 0 | 1 | 2;
  stickClick: boolean;
  start: boolean;
  select: boolean;
}

export const createPadState = (): PadState => ({
  moveX: 0, moveY: 0, lookX: 0, lookY: 0, used: false, sprint: false, aRole: 0, stickClick: false, start: false, select: false,
});

const stick = { x: 0, y: 0 };

function down(b: PadLike['buttons'], i: number): boolean {
  const btn = b[i];
  return btn !== undefined && (btn.pressed || btn.value > TRIGGER_THRESHOLD);
}

/**
 * Read one pad into the button tracker and the pad state. `focus` tells whether the interact prompt is showing;
 * `uiKey` receives 'Escape' when Start goes down and 'KeyM' when Select does.
 */
export function readPad(pad: PadLike, buttons: ButtonTracker, state: PadState, focus: boolean, uiKey: (code: string) => void): void {
  const b = pad.buttons;
  const axes = pad.axes;
  const moved = shapeStick(axes[0] ?? 0, -(axes[1] ?? 0), stick, MOVE_CURVE);
  state.moveX = stick.x;
  state.moveY = stick.y;
  const looked = shapeStick(axes[2] ?? 0, axes[3] ?? 0, stick, LOOK_CURVE);
  state.lookX = stick.x;
  state.lookY = stick.y;

  let any = moved > 0 || looked > 0;
  for (let i = 0; i < DIRECT.length; i++) {
    const d = down(b, DIRECT[i] as number);
    buttons.set(DIRECT_CODES[i] as string, d);
    any = any || d;
  }

  const a = down(b, A);
  if (!a) state.aRole = 0;
  else if (state.aRole === 0) state.aRole = focus ? 2 : 1;
  buttons.set(JUMP_CODE, state.aRole === 1);
  buttons.set(INTERACT_CODE, state.aRole === 2);

  const click = down(b, LEFT_STICK);
  if (click && !state.stickClick) state.sprint = !state.sprint;
  state.stickClick = click;
  if (moved === 0) state.sprint = false;
  buttons.set(SPRINT_CODE, state.sprint);

  const start = down(b, START);
  if (start && !state.start) uiKey('Escape');
  state.start = start;
  const select = down(b, SELECT);
  if (select && !state.select) uiKey('KeyM');
  state.select = select;

  state.used = any || a || click || start || select;
}

/** Forget a pad that went away: nothing stays held. */
export function releasePad(buttons: ButtonTracker, state: PadState): void {
  for (let i = 0; i < DIRECT_CODES.length; i++) buttons.release(DIRECT_CODES[i] as string);
  buttons.release(JUMP_CODE);
  buttons.release(INTERACT_CODE);
  buttons.release(SPRINT_CODE);
  Object.assign(state, createPadState());
}

/** The pad to read when several are connected: the first with the standard mapping, otherwise the first connected. */
export function pickPad(pads: ArrayLike<PadLike | null | undefined>): PadLike | null {
  let first: PadLike | null = null;
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (!pad || pad.connected === false || pad.buttons.length === 0) continue;
    if (pad.mapping === 'standard') return pad;
    first ??= pad;
  }
  return first;
}
