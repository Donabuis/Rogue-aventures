import { describe, expect, it } from 'vitest';
import { type Action, clearInputEdges, createInputState } from '../../core/input';
import { BindingTable } from './bindings';
import { ButtonTracker, combineMove, digitalMove, writeActions } from './buttons';

function rig(overrides: Record<string, string[]> = {}) {
  const buttons = new ButtonTracker();
  const table = new BindingTable();
  table.refresh(overrides);
  const input = createInputState();
  const codesOf = (action: Action): readonly string[] => table.of(action);
  /** One client frame: write the input, run `ticks` simulation ticks (the game clears edges after each), end the frame. */
  const frame = (ticks: number, blocked = false): Array<{ pressed: boolean; held: boolean; released: boolean }> => {
    writeActions(input, buttons, codesOf, blocked);
    const seen = [];
    for (let i = 0; i < ticks; i++) {
      seen.push({ pressed: input.pressed.jump, held: input.held.jump, released: input.released.jump });
      clearInputEdges(input);
    }
    buttons.endFrame();
    return seen;
  };
  return { buttons, input, frame };
}

describe('edge detection', () => {
  it('reports a press once, holds while down and reports the release once', () => {
    const { buttons, frame } = rig();
    buttons.press('Space');
    expect(frame(1)).toEqual([{ pressed: true, held: true, released: false }]);
    expect(frame(1)).toEqual([{ pressed: false, held: true, released: false }]);
    buttons.release('Space');
    expect(frame(1)).toEqual([{ pressed: false, held: false, released: true }]);
    expect(frame(1)).toEqual([{ pressed: false, held: false, released: false }]);
  });

  it('never loses a press and release that both happen between two frames', () => {
    const { buttons, frame } = rig();
    buttons.press('Space');
    buttons.release('Space');
    expect(frame(1)).toEqual([{ pressed: true, held: false, released: true }]);
    expect(frame(1)).toEqual([{ pressed: false, held: false, released: false }]);
  });

  it('delivers a press to only the first of several ticks in one frame', () => {
    const { buttons, frame } = rig();
    buttons.press('Space');
    expect(frame(3).map((t) => t.pressed)).toEqual([true, false, false]);
    expect(frame(2).map((t) => t.pressed)).toEqual([false, false]);
  });

  it('keeps a press for the next tick when a frame runs none', () => {
    const { buttons, frame } = rig();
    buttons.press('Space');
    expect(frame(0)).toEqual([]);
    expect(frame(0)).toEqual([]);
    expect(frame(2).map((t) => t.pressed)).toEqual([true, false]);
  });

  it('ignores key repeats and stray releases', () => {
    const { buttons, frame } = rig();
    buttons.press('Space');
    frame(1);
    buttons.press('Space');
    buttons.release('KeyQ');
    expect(frame(1)).toEqual([{ pressed: false, held: true, released: false }]);
  });

  it('lets go of everything when the window loses focus', () => {
    const { buttons, input, frame } = rig();
    buttons.press('Space');
    buttons.press('Mouse0');
    frame(1);
    buttons.releaseAll();
    writeActions(input, buttons, (a) => (a === 'jump' ? ['Space'] : a === 'attack' ? ['Mouse0'] : []), false);
    expect(input.held.jump).toBe(false);
    expect(input.held.attack).toBe(false);
    expect(input.released.jump).toBe(true);
    expect(input.released.attack).toBe(true);
    expect(buttons.isDown('Space')).toBe(false);
  });

  it('reads neutral while blocked and does not fire afterwards what was pressed meanwhile', () => {
    const { buttons, input, frame } = rig();
    buttons.press('Space');
    // No tick consumed the press before the menu opened.
    frame(0);
    expect(input.pressed.jump).toBe(true);
    expect(frame(1, true)).toEqual([{ pressed: false, held: false, released: false }]);
    buttons.release('Space');
    buttons.press('Mouse0');
    frame(1, true);
    expect(input.pressed.attack).toBe(false);
    // Unblocked: the button that is still down counts as held, but there is no fresh press.
    writeActions(input, buttons, (a) => (a === 'attack' ? ['Mouse0'] : []), false);
    expect(input.held.attack).toBe(true);
    expect(input.pressed.attack).toBe(false);
  });

  it('follows rebinding, with any of several codes driving an action', () => {
    const { buttons, frame } = rig({ jump: ['KeyJ', 'Mouse3'] });
    buttons.press('Space');
    expect(frame(1)[0]!.pressed).toBe(false);
    buttons.press('Mouse3');
    expect(frame(1)[0]).toEqual({ pressed: true, held: true, released: false });
    buttons.press('KeyJ');
    buttons.release('Mouse3');
    expect(frame(1)[0]!.held).toBe(true);
  });

  it('polled devices use the same edges', () => {
    const { buttons, frame } = rig({ jump: ['Pad0'] });
    buttons.set('Pad0', true);
    expect(frame(1)[0]!.pressed).toBe(true);
    buttons.set('Pad0', true);
    expect(frame(1)[0]).toEqual({ pressed: false, held: true, released: false });
    buttons.set('Pad0', false);
    expect(frame(1)[0]).toEqual({ pressed: false, held: false, released: true });
  });
});

describe('movement', () => {
  it('normalizes diagonals and cancels opposite keys', () => {
    const out = { x: 0, y: 0 };
    digitalMove(out, true, false, false, true);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 9);
    expect(out.x).toBeCloseTo(Math.SQRT1_2, 9);
    digitalMove(out, true, true, true, false);
    expect(out).toEqual({ x: -1, y: 0 });
    digitalMove(out, false, false, false, false);
    expect(out).toEqual({ x: 0, y: 0 });
  });

  it('adds devices, keeps analog lengths and never exceeds full speed', () => {
    const out = { x: 0, y: 0 };
    combineMove(out, 0, 0, 0.3, 0.2, 0, 0);
    expect(out.x).toBeCloseTo(0.3, 9);
    expect(out.y).toBeCloseTo(0.2, 9);
    combineMove(out, 0, 1, 0, 1, 1, 0);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 9);
  });
});
