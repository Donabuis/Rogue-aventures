import { type Layer, noise, tone } from '../spec';

/**
 * The instruments of the music system. Each turns a note (Hz, seconds until the next one, 0..1
 * velocity) into layers. All of them are soft: rounded waves, closed filters, gentle attacks.
 */
type Instrument = (f: number, length: number, vel: number) => Layer[];

const pad = (cutoff: number, level: number, wave: 'triangle' | 'sawtooth', attack: number): Instrument => (f, length, vel) => {
  const a = Math.min(attack, length * 0.4);
  const v = level * vel;
  return [-5, 6].map((cents) => ({
    ...tone(f * Math.pow(2, cents / 1200), { wave, a, h: Math.max(0.05, length - a), d: 1.8, v }),
    filter: { type: 'lowpass' as const, q: 0.4, freq: [[0, cutoff * 0.5], [a + length * 0.3, cutoff * (0.8 + 0.4 * vel)], [length + 1.8, cutoff * 0.4]] as const },
  }));
};

const PITCHED = {
  /** Thumb piano: round body, tiny metallic tick. */
  thumb: (f, _l, v) => [tone(f, { d: 1.1, v: 0.3 * v }), tone(f * 3.02, { d: 0.12, v: 0.05 * v }), tone(f * 2, { d: 0.5, v: 0.05 * v })],
  harp: (f, _l, v) => [tone(f, { wave: 'triangle', d: 1.7, v: 0.26 * v, lp: 900 + f * 3, lpTo: 400 + f }), tone(f * 2, { d: 0.6, v: 0.06 * v })],
  lute: (f, _l, v) => [
    tone(f, { wave: 'sawtooth', a: 0.003, d: 0.95, v: 0.13 * v, lp: 700 + f * 4, lpTo: 300 + f }), tone(f, { d: 0.9, v: 0.17 * v }), noise(f * 5, { d: 0.015, v: 0.06 * v }),
  ],
  /** Glass bowls: slow bloom and a long shimmering tail. */
  glass: (f, _l, v) => [tone(f, { a: 0.03, d: 2.6, v: 0.22 * v }), tone(f * 1.003, { a: 0.05, d: 2.4, v: 0.1 * v }), tone(f * 2.76, { a: 0.004, d: 0.5, v: 0.03 * v })],
  celeste: (f, _l, v) => [tone(f, { a: 0.003, d: 1.3, v: 0.25 * v, fm: { ratio: 4, index: 0.5, decay: 0.12 } }), tone(f * 2, { d: 0.6, v: 0.04 * v })],
  /** Wooden bars. */
  mallet: (f, _l, v) => [tone(f, { d: 0.8, v: 0.34 * v }), tone(f * 3.93, { d: 0.07, v: 0.07 * v }), noise(f * 2, { d: 0.02, v: 0.05 * v })],
  /** A breathy reed that swells into the note. */
  reed: (f, l, v) => {
    const h = Math.min(0.5, l * 0.5);
    return [
      tone(f, { wave: 'triangle', a: 0.05, h, d: 0.6, v: 0.18 * v, lp: 500 + f * 2.5, vibrato: { rate: 5.2, cents: 11 } }),
      tone(f * 2, { a: 0.06, h, d: 0.4, v: 0.035 * v, vibrato: { rate: 5.2, cents: 11 } }), noise(f * 2, { color: 'pink', q: 2, a: 0.03, h, d: 0.2, v: 0.03 * v }),
    ];
  },
  warm: pad(950, 0.062, 'triangle', 1.1),
  air: pad(1900, 0.048, 'triangle', 1.5),
  dark: pad(480, 0.05, 'sawtooth', 1.3),
  round: (f, l, v) => [tone(f, { a: 0.02, h: l * 0.3, d: l * 0.8 + 0.3, v: 0.3 * v }), tone(f * 2, { wave: 'triangle', a: 0.02, d: 0.5, v: 0.07 * v, lp: 500 })],
  deep: (f, l, v) => [tone(f, { a: 0.12, h: l * 0.5, d: l * 0.7 + 0.4, v: 0.32 * v }), tone(f * 1.5, { a: 0.2, d: l, v: 0.04 * v }), tone(f * 2, { a: 0.1, d: l * 0.7, v: 0.07 * v })],
  /** The low repeated notes that drive a fight. */
  pulse: (f, _l, v) => [tone(f, { wave: 'sawtooth', a: 0.008, d: 0.24, v: 0.17 * v, lp: 620, lpTo: 180 }), tone(f, { a: 0.006, d: 0.26, v: 0.22 * v })],
  /** Low horns for bosses. */
  horn: (f, l, v) => [
    tone(f, { wave: 'sawtooth', a: 0.14, h: l * 0.5, d: l * 0.6, v: 0.1 * v, lp: 380 + f * 2, lpTo: 260, vibrato: { rate: 4.5, cents: 6 } }), tone(f * 1.004, { wave: 'triangle', a: 0.16, h: l * 0.5, d: l * 0.6, v: 0.13 * v, lp: 900 }),
  ],
} satisfies Record<string, Instrument>;

/** Percussion ignores the pitch of the note. */
const DRUMS = {
  frame: (_f, _l, v) => [tone(104, { to: 62, glide: 0.12, a: 0.002, d: 0.3, v: 0.4 * v }), noise(420, { color: 'pink', type: 'lowpass', d: 0.05, v: 0.2 * v })],
  boom: (_f, _l, v) => [tone(66, { to: 38, glide: 0.2, a: 0.003, d: 0.62, v: 0.55 * v }), noise(260, { color: 'brown', type: 'lowpass', d: 0.12, v: 0.3 * v })],
  shaker: (_f, _l, v) => [noise(5200, { q: 0.9, a: 0.012, d: 0.055, v: 0.1 * v })],
  clack: (_f, _l, v) => [noise(1700, { q: 3, d: 0.05, v: 0.22 * v }), tone(410, { to: 330, d: 0.06, v: 0.08 * v })],
} satisfies Record<string, Instrument>;

export type InstrumentKey = keyof typeof PITCHED;
export type DrumKey = keyof typeof DRUMS;

export const INSTRUMENTS: Record<InstrumentKey | DrumKey, Instrument> = { ...PITCHED, ...DRUMS };

export const isDrum = (key: InstrumentKey | DrumKey): key is DrumKey => Object.hasOwn(DRUMS, key);
