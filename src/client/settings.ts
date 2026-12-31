/** User settings, persisted in localStorage when available. */
export interface Settings {
  /** Chunk radius drawn around the player. */
  viewDistance: number;
  fov: number;
  mouseSensitivity: number;
  invertY: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  quality: 'low' | 'medium' | 'high';
  showFps: boolean;
  /** Real-time sun and moon shadows. */
  shadows: boolean;
  /** Glow around bright light sources. */
  bloom: boolean;
  /** Simplified terrain drawn out to the horizon beyond the detailed chunks. */
  farTerrain: boolean;
  cameraShake: boolean;
  /** Upper bound on devicePixelRatio, to keep high-DPI screens fast. */
  pixelRatioCap: number;
  autosaveMinutes: number;
  /** Action or UI command -> key codes (KeyboardEvent.code, or Mouse0/Mouse1/Mouse2). Empty = defaults. */
  keybinds: Record<string, string[]>;
}

export const DEFAULT_SETTINGS: Settings = {
  viewDistance: 7, fov: 70, mouseSensitivity: 1, invertY: false, masterVolume: 0.8, musicVolume: 0.5, sfxVolume: 0.8,
  quality: 'high', showFps: false, shadows: true, bloom: true, farTerrain: true, cameraShake: true, pixelRatioCap: 2, autosaveMinutes: 3, keybinds: {},
};

const KEY = 'rogue-aventures:settings';

export function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    // Storage can be unavailable (sandboxed iframe, private mode). Fall back to defaults.
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s: Settings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // Ignore: settings simply do not persist.
  }
}
