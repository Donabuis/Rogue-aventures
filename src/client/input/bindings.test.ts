import { describe, expect, it } from 'vitest';
import { ACTIONS } from '../../core/input';
import { BindingTable, COMMANDS, DEFAULT_BINDS, MOVE_COMMANDS, bindingsOf } from './bindings';

describe('binding resolution', () => {
  it('has a default entry for every action and for the four movement directions', () => {
    for (const action of ACTIONS) expect(DEFAULT_BINDS[action]).toBeDefined();
    expect(COMMANDS).toHaveLength(ACTIONS.length + 4);
    expect(bindingsOf('moveForward', {})).toEqual(['KeyW', 'ArrowUp']);
    expect(bindingsOf('moveBack', {})).toEqual(['KeyS', 'ArrowDown']);
    expect(bindingsOf('moveLeft', {})).toEqual(['KeyA', 'ArrowLeft']);
    expect(bindingsOf('moveRight', {})).toEqual(['KeyD', 'ArrowRight']);
    expect(bindingsOf('jump', {})).toEqual(['Space']);
    expect(bindingsOf('special', {})).toEqual(['Mouse2']);
  });

  it('uses an override instead of the default, and an empty override unbinds', () => {
    const overrides = { jump: ['KeyJ'], moveForward: ['KeyI'], dodge: [] };
    expect(bindingsOf('jump', overrides)).toEqual(['KeyJ']);
    expect(bindingsOf('moveForward', overrides)).toEqual(['KeyI']);
    expect(bindingsOf('dodge', overrides)).toEqual([]);
    expect(bindingsOf('attack', overrides)).toEqual(['Mouse0']);
  });

  it('survives unknown commands and malformed saved settings', () => {
    expect(bindingsOf('panel:inventory', {})).toEqual([]);
    expect(bindingsOf('toString', {})).toEqual([]);
    expect(bindingsOf('jump', { jump: 'Space' })).toEqual(['Space']);
    expect(bindingsOf('jump', { jump: [1, 2] })).toEqual(['Space']);
    expect(bindingsOf('jump', { jump: null })).toEqual(['Space']);
  });
});

describe('BindingTable', () => {
  it('adds the fixed device codes after the keys', () => {
    const table = new BindingTable((command) => (command === 'jump' ? ['Pad0'] : []));
    table.refresh({});
    expect(table.of('jump')).toEqual(['Space', 'Pad0']);
    expect(table.of('attack')).toEqual(['Mouse0']);
    for (const move of MOVE_COMMANDS) expect(table.of(move)).toHaveLength(2);
  });

  it('rebuilds only when a binding list was replaced', () => {
    const table = new BindingTable();
    const overrides: Record<string, string[]> = {};
    expect(table.refresh(overrides)).toBe(true);
    expect(table.refresh(overrides)).toBe(false);
    overrides.jump = ['KeyJ'];
    expect(table.refresh(overrides)).toBe(true);
    expect(table.of('jump')).toEqual(['KeyJ']);
    expect(table.refresh(overrides)).toBe(false);
    // Reset to defaults deletes the keys.
    delete overrides.jump;
    expect(table.refresh(overrides)).toBe(true);
    expect(table.of('jump')).toEqual(['Space']);
  });

  it('suppresses browser defaults for game keys but never for function keys', () => {
    const table = new BindingTable();
    table.refresh({ quick1: ['F2'], interact: ['KeyG'] });
    for (const code of ['Space', 'Tab', 'ArrowUp', 'ArrowLeft', 'KeyW', 'KeyG', 'ControlLeft']) expect(table.preventsDefault(code)).toBe(true);
    for (const code of ['F2', 'F5', 'F11', 'F12', 'KeyE', 'KeyP', 'Enter']) expect(table.preventsDefault(code)).toBe(false);
  });
});
