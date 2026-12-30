/** Pure formatting helpers shared by the HUD and the windows. No DOM access, so they run in Node tests. */
import { hashString } from '../../core/rng';

/** Compact number for bars and counters: 950, 1,250, 12.5k, 3.4M. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value < 0 ? '-' : '';
  const n = Math.abs(Math.round(value));
  if (n < 1000) return sign + n;
  if (n < 10000) return `${sign}${Math.floor(n / 1000)},${String(n % 1000).padStart(3, '0')}`;
  if (n < 1e6) return sign + trimDecimal(n / 1e3) + 'k';
  if (n < 1e9) return sign + trimDecimal(n / 1e6) + 'M';
  return sign + trimDecimal(n / 1e9) + 'B';
}

/** One decimal below 100 (truncated so 999,999 never reads "1000k"), none above. */
function trimDecimal(v: number): string {
  if (v >= 100) return String(Math.floor(v));
  const t = Math.floor(v * 10) / 10;
  return t % 1 === 0 ? String(t) : t.toFixed(1);
}

/** Remaining cooldown on an action slot: "" when ready, "0.4", "7.5", "12", "2m". */
export function formatCooldown(seconds: number): string {
  if (!(seconds > 0)) return '';
  if (seconds >= 60) return `${Math.ceil(seconds / 60)}m`;
  if (seconds >= 9.95) return String(Math.ceil(seconds));
  return (Math.ceil(seconds * 10) / 10).toFixed(1);
}

/** Remaining time of a status effect or buff: "8s", "2m", "1h". Empty for permanent effects. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  return `${Math.ceil(seconds / 3600)}h`;
}

/** Game clock from dayTime (0 midnight .. 0.5 noon .. 1), rounded down to `stepMinutes`. */
export function formatClock(dayTime: number, stepMinutes = 5): string {
  const t = ((dayTime % 1) + 1) % 1;
  const total = Math.floor((t * 1440) / stepMinutes) * stepMinutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Play time for save cards: "3h 12m", "12m". */
export function formatPlaytime(seconds: number): string {
  const m = Math.max(0, Math.floor(seconds / 60));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

const KEY_NAMES: Record<string, string> = {
  Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Mouse3: 'M4', Mouse4: 'M5', Space: 'Space', Escape: 'Esc', Enter: 'Enter',
  Tab: 'Tab', Backspace: 'Bksp', Delete: 'Del', Insert: 'Ins', CapsLock: 'Caps', ShiftLeft: 'Shift', ShiftRight: 'R Shift',
  ControlLeft: 'Ctrl', ControlRight: 'R Ctrl', AltLeft: 'Alt', AltRight: 'R Alt', MetaLeft: 'Meta', MetaRight: 'R Meta',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'PgUp', PageDown: 'PgDn', Home: 'Home',
  End: 'End', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /', NumpadEnter: 'Num Enter', NumpadDecimal: 'Num .',
};

/** Short label for a KeyboardEvent.code or MouseN pseudo-code: KeyE -> "E", Digit1 -> "1", Mouse0 -> "LMB". */
export function keyLabel(code: string): string {
  const named = KEY_NAMES[code];
  if (named) return named;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  if (/^F\d{1,2}$/.test(code)) return code;
  if (/^Mouse\d+$/.test(code)) return `M${Number(code.slice(5)) + 1}`;
  if (/^Pad\d+$/.test(code)) return `Pad ${code.slice(3)}`;
  return code.replace(/([a-z])([A-Z])/g, '$1 $2');
}

const ACTION_LABELS: Record<string, string> = {
  jump: 'Jump', dodge: 'Dodge roll', sprint: 'Sprint', attack: 'Attack', special: 'Class special', ability1: 'Ability 1',
  ability2: 'Ability 2', ability3: 'Ability 3', ultimate: 'Ultimate', interact: 'Interact', quick1: 'Quick item 1',
  quick2: 'Quick item 2', quick3: 'Quick item 3', quick4: 'Quick item 4', pet: 'Pet command', mount: 'Mount / dismount',
  lockOn: 'Lock on target', build: 'Build mode', place: 'Place block', remove: 'Remove block',
};

/** Human label for an input action; unknown actions are title-cased from their id. */
export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? titleCase(action);
}

/** "vanguard_slash1" -> "Vanguard Slash", "lockOn" -> "Lock On". */
export function titleCase(id: string): string {
  const words = id
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-:.]+/g, ' ')
    .replace(/\d+$/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/** Display name for an ability that is not in the registry yet: drops the class prefix. "vanguard_slash1" -> "Slash". */
export function abilityFallbackName(key: string, classKey?: string): string {
  const stripped = classKey && key.startsWith(`${classKey}_`) ? key.slice(classKey.length + 1) : key;
  return titleCase(stripped) || titleCase(key);
}

/** 0xRRGGBB -> "#rrggbb". */
export function cssColor(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

export type LevelTone = 'trivial' | 'easy' | 'even' | 'hard' | 'deadly';

/** How a recommended level compares with the player's level; drives the colour of level labels. */
export function levelTone(targetLevel: number, playerLevel: number): LevelTone {
  const d = targetLevel - playerLevel;
  if (d >= 6) return 'deadly';
  if (d >= 3) return 'hard';
  if (d >= -2) return 'even';
  if (d >= -6) return 'easy';
  return 'trivial';
}

/** A world seed from free text: digits are used as-is, anything else is hashed. Always an unsigned 31-bit integer > 0. */
export function parseSeed(text: string): number {
  const t = text.trim();
  if (!t) return 1;
  const n = /^\d{1,10}$/.test(t) ? Number(t) % 0x80000000 : hashString(t) % 0x80000000;
  return n === 0 ? 1 : n;
}

export const NAME_MAX = 16;

/** Trim, collapse whitespace, drop characters that are not letters, digits, spaces, apostrophes or hyphens. */
export function sanitizeName(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N} '\-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** Compass bearing in degrees (0 = north, clockwise) for a yaw (0 = north, counter-clockwise positive). */
export function bearingFromYaw(yaw: number): number {
  const deg = (-yaw * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function compassPoint(bearing: number): string {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] as string;
}

/** Quantize a 0..1 fraction so tiny changes do not cause DOM writes. */
export function quantize(fraction: number, steps: number): number {
  const f = fraction < 0 ? 0 : fraction > 1 ? 1 : fraction;
  return Math.round(f * steps) / steps;
}
