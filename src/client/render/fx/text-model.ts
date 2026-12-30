/**
 * Floating combat text without any rendering: which labels exist, what they say, how they merge
 * and how they move. The renderer in text.ts only reads this.
 */

/** A hit on an enemy. */
export const TEXT_HIT = 0;
/** A critical hit: larger, yellow, with a pop. */
export const TEXT_CRIT = 1;
/** Damage taken by the local player. */
export const TEXT_HURT = 2;
export const TEXT_HEAL = 3;
/** A damage-over-time tick: small and muted, merged into a running total. */
export const TEXT_DOT = 4;
/** "Blocked", "Dodged". */
export const TEXT_MUTED = 5;
export const TEXT_XP = 6;
export const TEXT_GOLD = 7;
/** Free text from a 'float_text' cue. */
export const TEXT_LABEL = 8;
export type TextKind =
  | typeof TEXT_HIT | typeof TEXT_CRIT | typeof TEXT_HURT | typeof TEXT_HEAL | typeof TEXT_DOT | typeof TEXT_MUTED | typeof TEXT_XP | typeof TEXT_GOLD
  | typeof TEXT_LABEL;

export interface TextLook {
  /** 0xRRGGBB. */
  color: number;
  /** Glyph height relative to a normal hit. */
  size: number;
  /** Seconds shown. */
  life: number;
  /** Blocks it drifts upwards over its life. */
  rise: number;
  /** Extra size at the moment it appears (1 = twice as large), settling within POP_TIME. */
  pop: number;
  /** A new amount of the same kind on the same target within this many seconds joins the label instead of adding one. 0 = never. */
  merge: number;
  /** Numbers fan out sideways so simultaneous hits stay apart; words and gains stay centred where their caller puts them. */
  fan: boolean;
}

export const TEXT_LOOKS: Record<TextKind, TextLook> = {
  [TEXT_HIT]: { color: 0xffffff, size: 1, life: 0.9, rise: 1.1, pop: 0.25, merge: 0, fan: true },
  [TEXT_CRIT]: { color: 0xffd23a, size: 1.55, life: 1.15, rise: 1.3, pop: 0.9, merge: 0, fan: true },
  [TEXT_HURT]: { color: 0xff4a3c, size: 1.1, life: 1, rise: 1, pop: 0.35, merge: 0, fan: true },
  [TEXT_HEAL]: { color: 0x5cf07a, size: 1, life: 1.1, rise: 1.2, pop: 0.2, merge: 0.8, fan: true },
  [TEXT_DOT]: { color: 0xc9b9a6, size: 0.72, life: 0.9, rise: 0.8, pop: 0.15, merge: 1.2, fan: true },
  [TEXT_MUTED]: { color: 0xb4b8c0, size: 0.8, life: 0.9, rise: 0.9, pop: 0.2, merge: 0, fan: false },
  [TEXT_XP]: { color: 0xc79bff, size: 0.8, life: 1.4, rise: 1.4, pop: 0.2, merge: 1.5, fan: false },
  [TEXT_GOLD]: { color: 0xffd76a, size: 0.8, life: 1.4, rise: 1.4, pop: 0.2, merge: 1.5, fan: false },
  [TEXT_LABEL]: { color: 0xffffff, size: 1, life: 1.4, rise: 1.2, pop: 0.2, merge: 0, fan: false },
};

export const MAX_TEXTS = 40;
export const MAX_CHARS = 24;
const POP_TIME = 0.16;
/** A merged label stops taking new amounts this long after it first appeared, so a long poison shows a new total now and then. */
const MERGE_CHAIN = 3;
/** Sideways slots, in glyph heights, that successive numbers take so that simultaneous hits do not stack. */
const LANES = [0, 0.95, -0.95, 1.9, -1.9];

/** A whole number the way combat text shows it: 7, 1,234, 12.3k, 4.5M. Anything above zero shows as at least 1. */
export function formatAmount(amount: number): string {
  if (!(amount > 0)) return '0';
  const n = Math.max(1, Math.round(amount));
  if (n >= 1e6) return `${trim(n / 1e6)}M`;
  if (n >= 1e4) return `${trim(n / 1e3)}k`;
  if (n >= 1000) return `${Math.floor(n / 1000)},${String(n % 1000).padStart(3, '0')}`;
  return String(n);
}

const trim = (v: number): string => (v >= 100 ? String(Math.floor(v)) : (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, ''));

/** The label for an amount of a kind: heals and gains carry a plus sign and a unit. */
export function amountText(kind: TextKind, amount: number): string {
  const n = formatAmount(amount);
  if (kind === TEXT_HEAL) return `+${n}`;
  if (kind === TEXT_XP) return `+${n} XP`;
  if (kind === TEXT_GOLD) return `+${n} gold`;
  if (kind === TEXT_CRIT) return `${n}!`;
  return n;
}

/** Blocks risen at life fraction `t`: fast at first, easing to a stop. */
export const textRise = (look: TextLook, t: number): number => look.rise * (1 - (1 - t) * (1 - t));
/** Opacity at life fraction `t`: solid, then fading over the last 35%. */
export const textAlpha = (t: number): number => (t < 0.65 ? 1 : Math.max(0, (1 - t) / 0.35));
/** Size multiplier `age` seconds after appearing. */
export const textPop = (look: TextLook, age: number): number => 1 + look.pop * Math.max(0, 1 - age / POP_TIME);

/**
 * At most MAX_TEXTS floating labels. A new label takes a free slot, or replaces the oldest one.
 * Amounts of a mergeable kind that land on the same target in quick succession add up in one label.
 */
export class TextPool {
  readonly capacity = MAX_TEXTS;
  /** Live labels. */
  count = 0;
  readonly kind = new Uint8Array(MAX_TEXTS);
  /** World position the label appeared at. */
  readonly x = new Float64Array(MAX_TEXTS);
  readonly y = new Float64Array(MAX_TEXTS);
  readonly z = new Float64Array(MAX_TEXTS);
  /** Seconds since it appeared or last merged, and its lifetime; life 0 marks a free slot. */
  readonly age = new Float32Array(MAX_TEXTS);
  readonly life = new Float32Array(MAX_TEXTS);
  readonly color = new Int32Array(MAX_TEXTS);
  readonly size = new Float32Array(MAX_TEXTS);
  /** Sideways and upward offset in glyph heights. */
  readonly lane = new Float32Array(MAX_TEXTS);
  readonly raise = new Float32Array(MAX_TEXTS);
  /** ASCII codes of each label, MAX_CHARS per slot, and how many are used. */
  readonly chars = new Uint8Array(MAX_TEXTS * MAX_CHARS);
  readonly length = new Uint8Array(MAX_TEXTS);
  private readonly value = new Float64Array(MAX_TEXTS);
  private readonly target = new Int32Array(MAX_TEXTS);
  /** Seconds since the label first appeared (merging does not reset it). */
  private readonly chain = new Float32Array(MAX_TEXTS);
  private readonly order = new Uint32Array(MAX_TEXTS);
  private sequence = 0;

  /** Show a text. `color` < 0 uses the kind's colour. Returns the slot. */
  add(kind: TextKind, x: number, y: number, z: number, text: string, color = -1, scale = 1): number {
    const look = TEXT_LOOKS[kind];
    let slot = -1;
    let oldest = 0;
    for (let i = 0; i < MAX_TEXTS; i++) {
      if (this.life[i] === 0) {
        slot = i;
        break;
      }
      if ((this.order[i] as number) < (this.order[oldest] as number)) oldest = i;
    }
    if (slot < 0) slot = oldest;
    else this.count++;
    const n = this.sequence++;
    this.order[slot] = n;
    this.kind[slot] = kind;
    this.x[slot] = x;
    this.y[slot] = y;
    this.z[slot] = z;
    this.age[slot] = 0;
    this.chain[slot] = 0;
    this.life[slot] = look.life;
    this.color[slot] = color >= 0 ? color : look.color;
    this.size[slot] = look.size * scale;
    this.lane[slot] = look.fan ? (LANES[n % LANES.length] as number) : 0;
    this.raise[slot] = look.fan ? (n % 3) * 0.35 : 0;
    this.value[slot] = 0;
    this.target[slot] = -1;
    this.write(slot, text);
    return slot;
  }

  /**
   * Show an amount on a target entity. Kinds with a merge window add to the label that target
   * already has instead: it restarts at the new position with the new total.
   */
  addAmount(kind: TextKind, x: number, y: number, z: number, amount: number, targetId: number): number {
    const look = TEXT_LOOKS[kind];
    if (look.merge > 0) {
      for (let i = 0; i < MAX_TEXTS; i++) {
        if (this.life[i] === 0 || this.kind[i] !== kind || this.target[i] !== targetId) continue;
        if ((this.age[i] as number) > look.merge || (this.chain[i] as number) > MERGE_CHAIN) continue;
        this.value[i] = (this.value[i] as number) + amount;
        this.x[i] = x;
        this.y[i] = y;
        this.z[i] = z;
        this.age[i] = 0;
        this.write(i, amountText(kind, this.value[i] as number));
        return i;
      }
    }
    const slot = this.add(kind, x, y, z, amountText(kind, amount));
    this.value[slot] = amount;
    this.target[slot] = targetId;
    return slot;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_TEXTS; i++) {
      if (this.life[i] === 0) continue;
      this.age[i] = (this.age[i] as number) + dt;
      this.chain[i] = (this.chain[i] as number) + dt;
      if ((this.age[i] as number) >= (this.life[i] as number)) {
        this.life[i] = 0;
        this.count--;
      }
    }
  }

  /** The text of a slot, for tests and debugging. */
  textOf(slot: number): string {
    let s = '';
    for (let i = 0; i < (this.length[slot] as number); i++) s += String.fromCharCode(this.chars[slot * MAX_CHARS + i] as number);
    return s;
  }

  clear(): void {
    this.life.fill(0);
    this.count = 0;
  }

  private write(slot: number, text: string): void {
    const n = Math.min(text.length, MAX_CHARS);
    for (let i = 0; i < n; i++) {
      const code = text.charCodeAt(i);
      this.chars[slot * MAX_CHARS + i] = code >= 32 && code <= 126 ? code : 63;
    }
    this.length[slot] = n;
  }
}
