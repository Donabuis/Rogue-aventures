/** Interface preferences that are not part of the shared game settings. Stored under the UI's own key. */
export interface UiPrefs {
  /** Multiplier on the automatic interface scale. */
  uiScale: number;
  /** World blocks per minimap pixel. */
  minimapZoom: number;
}

export const UI_SCALE_MIN = 0.7;
export const UI_SCALE_MAX = 1.5;
export const MINIMAP_ZOOMS: readonly number[] = [1, 2, 4];
export const DEFAULT_PREFS: UiPrefs = { uiScale: 1, minimapZoom: 2 };

const KEY = 'rogue-aventures:ui';

/** Coerce stored data into valid preferences; anything unusable falls back to the default. */
export function normalizePrefs(raw: unknown): UiPrefs {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof UiPrefs, unknown>>;
  const scale = typeof src.uiScale === 'number' && Number.isFinite(src.uiScale) ? src.uiScale : DEFAULT_PREFS.uiScale;
  const zoom = MINIMAP_ZOOMS.includes(src.minimapZoom as number) ? (src.minimapZoom as number) : DEFAULT_PREFS.minimapZoom;
  return { uiScale: Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, scale)), minimapZoom: zoom };
}

export function loadPrefs(): UiPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return normalizePrefs(JSON.parse(raw));
  } catch {
    // Storage can be unavailable or hold junk; defaults are fine.
  }
  return { ...DEFAULT_PREFS };
}

export function savePrefs(prefs: UiPrefs): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Preferences simply do not persist.
  }
}

/** Design-pixel width below which the HUD switches to its compact (phone) layout. */
export const COMPACT_WIDTH = 720;

/**
 * Size of one design pixel in CSS pixels. The interface is laid out for a 760 px tall screen and scales
 * with the viewport height, but never so far that a narrow (portrait phone) screen runs out of width.
 */
export function computeUiScale(width: number, height: number, userScale: number): number {
  const auto = Math.min(height / 760, width / 460);
  const clamped = Math.min(3.2, Math.max(0.72, auto));
  const scaled = clamped * userScale;
  // Never let the user multiplier push the layout below the narrowest supported design width.
  return Math.max(0.5, Math.min(scaled, width / 400));
}
