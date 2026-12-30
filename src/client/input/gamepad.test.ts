import { describe, expect, it } from 'vitest';
import { ButtonTracker } from './buttons';
import {
  LOOK_CURVE, PAD_BINDS, type PadLike, STICK_DEADZONE, STICK_SATURATION, createPadState, pickPad, readPad, releasePad, shapeStick,
} from './gamepad';

function pad(over: { axes?: number[]; down?: number[]; values?: Record<number, number>; mapping?: string; connected?: boolean } = {}): PadLike {
  const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: over.down?.includes(i) ?? false, value: over.values?.[i] ?? (over.down?.includes(i) ? 1 : 0) }));
  return { axes: over.axes ?? [0, 0, 0, 0], buttons, mapping: over.mapping ?? 'standard', connected: over.connected ?? true };
}

describe('stick shaping', () => {
  const out = { x: 0, y: 0 };

  it('is dead inside the dead zone, in every direction', () => {
    expect(shapeStick(STICK_DEADZONE * 0.99, 0, out)).toBe(0);
    expect(out).toEqual({ x: 0, y: 0 });
    const d = (STICK_DEADZONE * 0.99) / Math.SQRT2;
    expect(shapeStick(d, -d, out)).toBe(0);
    expect(shapeStick(NaN, 0, out)).toBe(0);
  });

  it('starts from zero at the dead zone edge and reaches one at saturation', () => {
    expect(shapeStick(STICK_DEADZONE + 0.001, 0, out)).toBeLessThan(0.01);
    expect(shapeStick(STICK_SATURATION, 0, out)).toBeCloseTo(1, 9);
    expect(shapeStick(1, 0, out)).toBe(1);
    // A corner of a square-gated stick is longer than 1: still clamped.
    expect(shapeStick(1, 1, out)).toBe(1);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 9);
  });

  it('keeps the direction and, for movement, the analog length', () => {
    const half = (STICK_DEADZONE + STICK_SATURATION) / 2;
    const len = shapeStick(half * 0.6, half * 0.8, out);
    expect(len).toBeCloseTo(0.5, 9);
    expect(out.x / out.y).toBeCloseTo(0.75, 9);
    expect(shapeStick(-half, 0, out)).toBeCloseTo(0.5, 9);
    expect(out.x).toBeCloseTo(-0.5, 9);
  });

  it('applies the response curve to looking: finer near the centre, monotonic throughout', () => {
    const half = (STICK_DEADZONE + STICK_SATURATION) / 2;
    expect(shapeStick(half, 0, out, LOOK_CURVE)).toBeCloseTo(Math.pow(0.5, LOOK_CURVE), 9);
    expect(shapeStick(half, 0, out, LOOK_CURVE)).toBeLessThan(0.5);
    let last = 0;
    for (let x = 0; x <= 1.0001; x += 0.05) {
      const v = shapeStick(x, 0, out, LOOK_CURVE);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(last).toBe(1);
  });
});

describe('reading a pad', () => {
  const noKey = (): void => {};

  it('maps the sticks: left moves (up is forward), right looks', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    readPad(pad({ axes: [0, -1, 0.6, 0] }), buttons, state, false, noKey);
    expect(state.moveX).toBeCloseTo(0, 9);
    expect(state.moveY).toBe(1);
    expect(state.lookX).toBeGreaterThan(0);
    expect(state.lookY).toBeCloseTo(0, 9);
    expect(state.used).toBe(true);
    readPad(pad({ axes: [0.05, 0.05, -0.05, 0.1] }), buttons, state, false, noKey);
    expect(state).toMatchObject({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, used: false });
  });

  it('maps face buttons, bumpers, triggers, d-pad and the right stick click', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    // B, X, right bumper, a half-pulled left trigger that does not report `pressed`, d-pad up, right stick click.
    readPad(pad({ down: [1, 2, 5, 12, 11], values: { 6: 0.6 } }), buttons, state, false, noKey);
    const down = (action: keyof typeof PAD_BINDS): boolean => buttons.anyDown(PAD_BINDS[action]!);
    expect(down('dodge')).toBe(true);
    expect(down('attack')).toBe(true);
    expect(down('ability2')).toBe(true);
    expect(down('ability3')).toBe(true);
    expect(down('quick1')).toBe(true);
    expect(down('lockOn')).toBe(true);
    expect(down('special')).toBe(false);
    expect(down('ability1')).toBe(false);
    expect(down('ultimate')).toBe(false);
    expect(down('jump')).toBe(false);
    readPad(pad({ values: { 6: 0.2 } }), buttons, state, false, noKey);
    expect(down('ability3')).toBe(false);
    expect(down('attack')).toBe(false);
  });

  it('A jumps, or interacts when it goes down with something in focus, and keeps that role until released', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    readPad(pad({ down: [0] }), buttons, state, false, noKey);
    expect(buttons.anyDown(PAD_BINDS.jump!)).toBe(true);
    expect(buttons.anyDown(PAD_BINDS.interact!)).toBe(false);
    // Walking up to something while still holding the jump does not interact.
    readPad(pad({ down: [0] }), buttons, state, true, noKey);
    expect(buttons.anyDown(PAD_BINDS.interact!)).toBe(false);
    readPad(pad(), buttons, state, true, noKey);
    readPad(pad({ down: [0] }), buttons, state, true, noKey);
    expect(buttons.anyDown(PAD_BINDS.interact!)).toBe(true);
    expect(buttons.anyDown(PAD_BINDS.jump!)).toBe(false);
  });

  it('the left stick click toggles sprint until the stick is released', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    const sprint = (): boolean => buttons.anyDown(PAD_BINDS.sprint!);
    readPad(pad({ axes: [0, -1, 0, 0], down: [10] }), buttons, state, false, noKey);
    expect(sprint()).toBe(true);
    readPad(pad({ axes: [0, -1, 0, 0] }), buttons, state, false, noKey);
    expect(sprint()).toBe(true);
    readPad(pad({ axes: [0, -1, 0, 0], down: [10] }), buttons, state, false, noKey);
    expect(sprint()).toBe(false);
    readPad(pad({ axes: [0, -1, 0, 0] }), buttons, state, false, noKey);
    readPad(pad({ axes: [0, -1, 0, 0], down: [10] }), buttons, state, false, noKey);
    expect(sprint()).toBe(true);
    readPad(pad({ axes: [0, 0, 0, 0] }), buttons, state, false, noKey);
    expect(sprint()).toBe(false);
  });

  it('Start reports Escape and Select reports KeyM, once per press', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    const keys: string[] = [];
    const key = (code: string): void => void keys.push(code);
    readPad(pad({ down: [9] }), buttons, state, false, key);
    readPad(pad({ down: [9] }), buttons, state, false, key);
    readPad(pad(), buttons, state, false, key);
    readPad(pad({ down: [8, 9] }), buttons, state, false, key);
    expect(keys).toEqual(['Escape', 'Escape', 'KeyM']);
  });

  it('releases everything when the pad goes away', () => {
    const buttons = new ButtonTracker();
    const state = createPadState();
    readPad(pad({ axes: [1, 0, 0, 0], down: [0, 2, 7, 10] }), buttons, state, false, noKey);
    releasePad(buttons, state);
    for (const codes of Object.values(PAD_BINDS)) expect(buttons.anyDown(codes)).toBe(false);
    expect(state).toEqual(createPadState());
  });

  it('picks the standard-mapping pad among the connected ones', () => {
    const odd = pad({ mapping: '' });
    const standard = pad();
    expect(pickPad([null, odd, standard])).toBe(standard);
    expect(pickPad([null, odd])).toBe(odd);
    expect(pickPad([null, pad({ connected: false })])).toBeNull();
    expect(pickPad([])).toBeNull();
  });
});
