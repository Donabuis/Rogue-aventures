import { describe, expect, it } from 'vitest';
import { findConflicts, setBinding } from './keybinds';
import { DEFAULT_PREFS, COMPACT_WIDTH, computeUiScale, normalizePrefs, UI_SCALE_MAX, UI_SCALE_MIN } from './prefs';

describe('key bindings', () => {
  it('sets, adds and clears slots', () => {
    expect(setBinding(['KeyE'], 0, 'KeyF')).toEqual(['KeyF']);
    expect(setBinding(['KeyE'], 1, 'KeyF')).toEqual(['KeyE', 'KeyF']);
    expect(setBinding([], 1, 'KeyF')).toEqual(['KeyF']);
    expect(setBinding(['KeyE', 'KeyF'], 0, null)).toEqual(['KeyF']);
    expect(setBinding(['KeyE'], 1, null)).toEqual(['KeyE']);
  });

  it('collapses duplicates and keeps at most two bindings', () => {
    expect(setBinding(['KeyE', 'KeyF'], 0, 'KeyF')).toEqual(['KeyF']);
    expect(setBinding(['KeyE', 'KeyF'], 1, 'KeyE')).toEqual(['KeyE']);
    expect(setBinding(['KeyA', 'KeyB', 'KeyC'], 1, 'KeyZ')).toEqual(['KeyA', 'KeyZ']);
  });

  it('does not mutate its input', () => {
    const current = ['KeyE', 'KeyF'];
    setBinding(current, 0, 'KeyG');
    expect(current).toEqual(['KeyE', 'KeyF']);
  });

  it('finds commands that share a key', () => {
    const conflicts = findConflicts(new Map([
      ['jump', ['Space']],
      ['dodge', ['ControlLeft', 'KeyC']],
      ['interact', ['KeyE']],
      ['pet', ['KeyE', 'KeyC']],
      ['panel:map', ['KeyM', 'KeyM']],
      ['place', []],
    ]));
    expect(conflicts.get('interact')).toEqual(['pet']);
    expect(conflicts.get('dodge')).toEqual(['pet']);
    expect(conflicts.get('pet')?.sort()).toEqual(['dodge', 'interact']);
    expect(conflicts.has('jump')).toBe(false);
    expect(conflicts.has('panel:map')).toBe(false);
    expect(conflicts.size).toBe(3);
  });
});

describe('interface preferences', () => {
  it('normalizes stored preferences', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(normalizePrefs('junk')).toEqual(DEFAULT_PREFS);
    expect(normalizePrefs({ uiScale: 99, minimapZoom: 3 })).toEqual({ uiScale: UI_SCALE_MAX, minimapZoom: DEFAULT_PREFS.minimapZoom });
    expect(normalizePrefs({ uiScale: 0, minimapZoom: 4 })).toEqual({ uiScale: UI_SCALE_MIN, minimapZoom: 4 });
    expect(normalizePrefs({ uiScale: Number.NaN })).toEqual(DEFAULT_PREFS);
  });

  it('scales the interface from phones to 4K', () => {
    const hd = computeUiScale(1280, 720, 1);
    const fullHd = computeUiScale(1920, 1080, 1);
    const uhd = computeUiScale(3840, 2160, 1);
    expect(hd).toBeCloseTo(720 / 760);
    expect(fullHd / hd).toBeCloseTo(1.5);
    expect(uhd / fullHd).toBeCloseTo(2);
    // Desktop layouts keep the wide HUD; portrait phones switch to the compact one and still fit.
    for (const [w, h] of [[1280, 720], [1920, 1080], [3840, 2160], [1024, 768]]) expect(w / computeUiScale(w, h, 1)).toBeGreaterThanOrEqual(COMPACT_WIDTH);
    for (const [w, h] of [[360, 640], [390, 844], [412, 915]]) {
      const design = w / computeUiScale(w, h, 1);
      expect(design).toBeLessThan(COMPACT_WIDTH);
      expect(design).toBeGreaterThanOrEqual(400);
    }
  });

  it('applies the user multiplier without breaking narrow screens', () => {
    expect(computeUiScale(1920, 1080, 1.25)).toBeCloseTo(computeUiScale(1920, 1080, 1) * 1.25);
    expect(360 / computeUiScale(360, 640, UI_SCALE_MAX)).toBeGreaterThanOrEqual(400 - 1e-6);
    expect(computeUiScale(200, 200, UI_SCALE_MIN)).toBeGreaterThanOrEqual(0.5);
  });
});
