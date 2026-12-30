import { beforeEach, describe, expect, it } from 'vitest';
import { PAUSE_PANEL, PanelStack } from './panel-stack';

describe('panel stack', () => {
  let stack: PanelStack;
  beforeEach(() => {
    stack = new PanelStack();
    stack.register({ id: 'pause', blocking: true, pauses: true, system: true });
    stack.register({ id: 'settings', blocking: true, pauses: false, system: true });
    stack.register({ id: 'inventory', blocking: true, pauses: false, system: false });
    stack.register({ id: 'map', blocking: true, pauses: false, system: false });
    stack.register({ id: 'tracker', blocking: false, pauses: false, system: false });
  });

  it('opens, raises and closes panels', () => {
    expect(stack.open('inventory')).toEqual([{ type: 'open', id: 'inventory' }]);
    expect(stack.open('map')).toEqual([{ type: 'open', id: 'map' }]);
    expect(stack.list()).toEqual(['inventory', 'map']);
    expect(stack.open('inventory')).toEqual([{ type: 'raise', id: 'inventory' }]);
    expect(stack.list()).toEqual(['map', 'inventory']);
    expect(stack.open('inventory')).toEqual([{ type: 'raise', id: 'inventory' }]);
    expect(stack.top()).toBe('inventory');
    expect(stack.close()).toEqual([{ type: 'close', id: 'inventory' }]);
    expect(stack.close('map')).toEqual([{ type: 'close', id: 'map' }]);
    expect(stack.close()).toEqual([]);
    expect(stack.close('map')).toEqual([]);
  });

  it('ignores unknown panels', () => {
    expect(stack.open('nope')).toEqual([]);
    expect(stack.hotkey('nope')).toEqual([]);
    expect(stack.has('nope')).toBe(false);
    expect(stack.isOpen('nope')).toBe(false);
  });

  it('reports blocking and pausing from what is open', () => {
    expect(stack.isBlocking()).toBe(false);
    stack.open('tracker');
    expect(stack.isBlocking()).toBe(false);
    expect(stack.topBlocking()).toBeNull();
    stack.open('inventory');
    expect(stack.isBlocking()).toBe(true);
    expect(stack.isPausing()).toBe(false);
    stack.open('tracker');
    expect(stack.top()).toBe('tracker');
    expect(stack.topBlocking()).toBe('inventory');
    stack.closeAll();
    stack.open('pause');
    stack.open('settings');
    expect(stack.isPausing()).toBe(true);
    expect(stack.topBlocking()).toBe('settings');
    stack.close('pause');
    expect(stack.isPausing()).toBe(false);
  });

  it('toggles', () => {
    expect(stack.toggle('map')).toEqual([{ type: 'open', id: 'map' }]);
    expect(stack.toggle('map')).toEqual([{ type: 'close', id: 'map' }]);
  });

  it('swaps gameplay panels on hotkeys but leaves non-blocking ones alone', () => {
    stack.open('tracker');
    expect(stack.hotkey('inventory')).toEqual([{ type: 'open', id: 'inventory' }]);
    expect(stack.hotkey('map')).toEqual([{ type: 'close', id: 'inventory' }, { type: 'open', id: 'map' }]);
    expect(stack.list()).toEqual(['tracker', 'map']);
    expect(stack.hotkey('map')).toEqual([{ type: 'close', id: 'map' }]);
    expect(stack.hotkey('tracker')).toEqual([{ type: 'close', id: 'tracker' }]);
    expect(stack.hotkey('tracker')).toEqual([{ type: 'open', id: 'tracker' }]);
  });

  it('does not open gameplay panels over a menu', () => {
    stack.open('pause');
    expect(stack.hotkey('inventory')).toEqual([]);
    expect(stack.list()).toEqual(['pause']);
    stack.open('settings');
    expect(stack.hotkey('map')).toEqual([]);
  });

  it('escape closes the top panel, then opens the pause menu when allowed', () => {
    stack.open('pause');
    stack.open('settings');
    expect(stack.escape(true)).toEqual([{ type: 'close', id: 'settings' }]);
    expect(stack.escape(true)).toEqual([{ type: 'close', id: 'pause' }]);
    expect(stack.escape(false)).toEqual([]);
    expect(stack.escape(true)).toEqual([{ type: 'open', id: PAUSE_PANEL }]);
    expect(stack.isPausing()).toBe(true);
  });

  it('closes everything top first', () => {
    stack.open('inventory');
    stack.open('tracker');
    stack.open('map');
    expect(stack.closeAll().map((t) => t.id)).toEqual(['map', 'tracker', 'inventory']);
    expect(stack.list()).toEqual([]);
    expect(stack.closeAll()).toEqual([]);
  });

  it('re-registering replaces the metadata', () => {
    stack.register({ id: 'map', blocking: false, pauses: false, system: false });
    stack.open('map');
    expect(stack.isBlocking()).toBe(false);
  });
});
