import type { SfxName } from '../../core/event-types';
import { clamp, clamp01, lerp } from '../../core/math';
import { type Rng, hashString } from '../../core/rng';
import { type Layer, noise, tone } from './spec';

/** The named members of SfxName, without its open-ended string part. */
type NamedCue<T> = T extends string ? (string extends T ? never : T) : never;
export type KnownSfx = NamedCue<SfxName>;

export interface SfxRecipe {
  /** Layers for one play. `r` varies timbre, `p` is the pitch factor (cue pitch and per-play variation). */
  build(r: Rng, p: number): Layer[];
  /** Mix level, on top of the cue's own volume. */
  gain: number;
  /** Share sent to the reverb. */
  reverb: number;
  /** Shortest time between two plays of this cue, seconds. */
  gap: number;
  /** Interface sounds bypass the underwater filter and go on while the game is paused. */
  ui?: boolean;
  /** Melodic cues keep exact pitch instead of the usual few percent of variation. */
  tuned?: boolean;
}

/** Semitones to a frequency factor. */
const st = (semitones: number): number => Math.pow(2, semitones / 12);

/** A soft struck bar: a pure tone with a quickly dying glassy overtone. */
const bell = (f: number, at: number, d: number, v: number): Layer[] => [
  tone(f, { at, d, v, a: 0.003, fm: { ratio: 3.01, index: 0.9, decay: d * 0.25 } }),
  tone(f * 2.003, { at, d: d * 0.5, v: v * 0.22, a: 0.002 }),
];

/** Bells in sequence, given as semitones above `f`. */
const chime = (f: number, steps: readonly number[], spacing: number, d: number, v: number): Layer[] =>
  steps.flatMap((s, i) => bell(f * st(s), i * spacing, d + (i === steps.length - 1 ? d * 0.7 : 0), v * (0.8 + (0.2 * i) / steps.length)));

/** A warm held chord with a slow attack, under melodic cues. */
const glow = (f: number, steps: readonly number[], at: number, d: number, v: number): Layer[] =>
  steps.map((s) => tone(f * st(s), { at, wave: 'triangle', a: 0.12, h: d * 0.2, d, v: v / steps.length, lp: 1800, lpTo: 500 }));

/** Air moving past a blade or a body. */
const whoosh = (from: number, peak: number, a: number, d: number, v: number): Layer[] => [
  { kind: 'noise', color: 'pink', at: 0, env: { a, h: 0, d, level: v }, filter: { type: 'bandpass', q: 1.1, freq: [[0, from], [a, peak], [a + d, from * 0.8]] } },
];

/** A dull body blow: a falling low tone and a short thud of noise. */
const thud = (f: number, d: number, v: number, at = 0): Layer[] => [
  tone(f, { at, to: f * 0.45, a: 0.002, d, v }),
  noise(f * 6, { at, color: 'pink', type: 'lowpass', d: d * 0.45, v: v * 0.8 }),
];

/** A creature's voice: a rough low tone through a moving mouth-like filter. */
const voice = (f: number, bend: number, a: number, h: number, d: number, v: number, rough: number): Layer[] => {
  const length = a + h + d;
  return [
    {
      kind: 'tone', wave: 'sawtooth', at: 0, env: { a, h, d, level: v }, freq: [[0, f], [a + h * 0.5, f * bend], [length, f * 0.7]],
      fm: { ratio: 0.5, index: rough, decay: length }, filter: { type: 'lowpass', q: 2.2, freq: [[0, f * 3], [a + h * 0.4, f * 7], [length, f * 2.2]] },
      tremolo: { rate: 23 + f * 0.04, depth: 0.35 * rough },
    },
    noise(f * 6, { color: 'pink', q: 1.2, a, h, d: d * 0.8, v: v * 0.5, to: f * 3, tremolo: { rate: 31, depth: 0.5 } }),
  ];
};

/** Water thrown up: a burst that darkens, followed by a few rising droplets. */
const splash = (r: Rng, size: number, p: number): Layer[] => {
  const out: Layer[] = [
    noise(2400 * p, { color: 'white', q: 0.6, a: 0.008, d: 0.28 + size * 0.3, v: 0.32, to: 500 * p }),
    noise(420 * p, { color: 'brown', type: 'lowpass', a: 0.01, d: 0.25 + size * 0.25, v: 0.5 * size + 0.15 }),
  ];
  const drops = 2 + Math.round(size * 3);
  for (let i = 0; i < drops; i++) {
    const f = r.range(480, 1100) * p;
    out.push(tone(f, { at: 0.08 + r.range(0, 0.3), to: f * 1.7, a: 0.004, d: 0.07, v: 0.09 }));
  }
  return out;
};

/**
 * Footsteps and landings read the ground from the cue pitch: about 0.62 water, 0.74 snow, 0.8 sand,
 * 0.88 earth and grass, 1 stone, 1.15 wood, 1.35 and up metal, glass and crystal. Neighbouring
 * materials blend, so the small pitch variation of each step never jumps to another material.
 */
interface Ground {
  pitch: number;
  /** Levels of the soft rustle, the gritty crunch, the hard click and the hollow body or ring. */
  rustle: number;
  crunch: number;
  click: number;
  body: number;
  /** Centre of the rustle and pitch of the body, Hz, and how long the body sounds. */
  rustleHz: number;
  bodyHz: number;
  bodyTime: number;
}
const GROUNDS: readonly Ground[] = [
  { pitch: 0.62, rustle: 0.4, crunch: 0, click: 0, body: 0.2, rustleHz: 900, bodyHz: 210, bodyTime: 0.1 },
  { pitch: 0.74, rustle: 0.2, crunch: 0.55, click: 0, body: 0.16, rustleHz: 2100, bodyHz: 95, bodyTime: 0.1 },
  { pitch: 0.8, rustle: 0.55, crunch: 0.12, click: 0, body: 0.12, rustleHz: 2900, bodyHz: 85, bodyTime: 0.08 },
  { pitch: 0.88, rustle: 0.38, crunch: 0.1, click: 0.02, body: 0.32, rustleHz: 1300, bodyHz: 90, bodyTime: 0.1 },
  { pitch: 1, rustle: 0.14, crunch: 0.1, click: 0.42, body: 0.3, rustleHz: 2400, bodyHz: 150, bodyTime: 0.06 },
  { pitch: 1.15, rustle: 0.08, crunch: 0, click: 0.2, body: 0.55, rustleHz: 1500, bodyHz: 205, bodyTime: 0.13 },
  { pitch: 1.35, rustle: 0.05, crunch: 0, click: 0.34, body: 0.2, rustleHz: 3200, bodyHz: 720, bodyTime: 0.24 },
];

export function groundTimbre(pitch: number): Omit<Ground, 'pitch'> {
  let i = 0;
  while (i < GROUNDS.length - 2 && pitch > GROUNDS[i + 1].pitch) i++;
  const lo = GROUNDS[i];
  const hi = GROUNDS[i + 1];
  const t = clamp01((pitch - lo.pitch) / (hi.pitch - lo.pitch));
  return {
    rustle: lerp(lo.rustle, hi.rustle, t), crunch: lerp(lo.crunch, hi.crunch, t), click: lerp(lo.click, hi.click, t), body: lerp(lo.body, hi.body, t),
    rustleHz: lerp(lo.rustleHz, hi.rustleHz, t), bodyHz: lerp(lo.bodyHz, hi.bodyHz, t), bodyTime: lerp(lo.bodyTime, hi.bodyTime, t),
  };
}

function step(r: Rng, pitch: number, weight: number): Layer[] {
  const g = groundTimbre(pitch);
  const vary = r.range(0.9, 1.1);
  const out: Layer[] = [
    noise(g.rustleHz * vary, { color: 'pink', q: 0.7, a: 0.012, d: 0.1 * weight, v: g.rustle, to: g.rustleHz * 0.6 }),
    tone(g.bodyHz * vary, { to: g.bodyHz * vary * (g.bodyHz > 400 ? 0.98 : 0.6), a: 0.003, d: g.bodyTime * weight, v: g.body }),
  ];
  if (g.click > 0.05) out.push(noise(2600 * vary, { q: 1.4, d: 0.028, v: g.click }));
  if (g.crunch > 0.05) {
    for (let i = 0; i < 4; i++) out.push(noise(r.range(1500, 3400), { q: 1.6, at: i * 0.022 + r.range(0, 0.012), a: 0.004, d: 0.045, v: g.crunch * r.range(0.6, 1) }));
  }
  return out;
}

/** Glittering grains spread over `span` seconds. */
const sparkle = (r: Rng, lo: number, hi: number, count: number, span: number, v: number): Layer[] => {
  const out: Layer[] = [];
  for (let i = 0; i < count; i++) out.push(tone(r.range(lo, hi), { at: (i / count) * span + r.range(0, span / count), a: 0.003, d: 0.16, v: v * r.range(0.5, 1) }));
  return out;
};

const crackle = (r: Rng, count: number, span: number, v: number, at = 0): Layer[] => {
  const out: Layer[] = [];
  for (let i = 0; i < count; i++) out.push(noise(r.range(900, 3600), { at: at + r.range(0, span), q: 2.5, a: 0.001, d: r.range(0.015, 0.05), v: v * r.range(0.4, 1) }));
  return out;
};

const ui = (gain: number, gap: number, build: SfxRecipe['build'], tuned = false): SfxRecipe => ({ build, gain, gap, reverb: 0.03, ui: true, tuned });
const world = (gain: number, gap: number, reverb: number, build: SfxRecipe['build']): SfxRecipe => ({ build, gain, gap, reverb });
const melody = (gain: number, gap: number, build: SfxRecipe['build']): SfxRecipe => ({ build, gain, gap, reverb: 0.3, ui: true, tuned: true });

/** Every cue in SfxName. The Record type makes a missing one a compile error. */
export const SFX: Record<KnownSfx, SfxRecipe> = {
  // Interface
  ui_click: ui(0.5, 0.03, (_r, p) => [tone(920 * p, { to: 700 * p, d: 0.05, v: 0.35 }), noise(3200, { d: 0.012, v: 0.12 })]),
  ui_tab: ui(0.45, 0.04, (_r, p) => [tone(620 * p, { d: 0.05, v: 0.3 }), tone(830 * p, { at: 0.035, d: 0.06, v: 0.26 })]),
  ui_open: ui(0.5, 0.08, (_r, p) => [noise(700, { color: 'pink', a: 0.05, d: 0.12, v: 0.2, to: 2200 }), tone(392 * p, { wave: 'triangle', to: 587 * p, glide: 0.09, a: 0.01, d: 0.16, v: 0.25, lp: 2400 })]),
  ui_close: ui(0.5, 0.08, (_r, p) => [noise(2000, { color: 'pink', a: 0.02, d: 0.13, v: 0.18, to: 600 }), tone(523 * p, { wave: 'triangle', to: 349 * p, glide: 0.09, a: 0.01, d: 0.14, v: 0.24, lp: 2000 })]),
  ui_error: ui(0.5, 0.15, (_r, p) => [tone(196 * p, { wave: 'triangle', d: 0.1, v: 0.4, lp: 900 }), tone(165 * p, { at: 0.09, wave: 'triangle', d: 0.17, v: 0.42, lp: 800 })]),
  ui_equip: ui(0.55, 0.06, (_r, p) => [
    noise(1100, { color: 'pink', a: 0.02, d: 0.09, v: 0.3, to: 500 }), tone(1480 * p, { at: 0.07, d: 0.16, v: 0.12, fm: { ratio: 1.41, index: 0.8, decay: 0.05 } }), ...thud(150 * p, 0.09, 0.3, 0.06),
  ]),

  // Rewards
  pickup: ui(0.5, 0.05, (_r, p) => [tone(660 * p, { to: 990 * p, glide: 0.06, a: 0.005, d: 0.13, v: 0.32 }), tone(1980 * p, { at: 0.03, d: 0.08, v: 0.06 })]),
  coin: ui(0.45, 0.06, (r, p) => [...bell(1568 * p, 0, 0.16, 0.2), ...bell(2093 * p * r.range(0.99, 1.01), 0.055, 0.26, 0.2)]),
  levelup: melody(0.55, 1, (_r, p) => [...chime(293.7 * p, [0, 4, 7, 12, 16, 19, 24], 0.085, 0.7, 0.26), ...glow(146.8 * p, [0, 7, 12, 16], 0.5, 1.5, 0.5)]),
  quest_accept: melody(0.5, 0.4, (_r, p) => chime(440 * p, [0, 5, 7], 0.11, 0.5, 0.3)),
  quest_complete: melody(0.55, 0.6, (_r, p) => [...chime(392 * p, [0, 4, 7, 12, 11, 12], 0.12, 0.6, 0.27), ...glow(196 * p, [0, 4, 7], 0.3, 1.1, 0.4)]),
  discover: melody(0.5, 0.8, (_r, p) => [...chime(329.6 * p, [0, 7, 14], 0.2, 1, 0.26), ...glow(164.8 * p, [0, 7, 14], 0.1, 1.4, 0.4)]),
  unlock: melody(0.5, 0.3, (_r, p) => [noise(2600, { d: 0.02, v: 0.25 }), noise(1700, { at: 0.07, d: 0.03, v: 0.28 }), ...bell(784 * p, 0.12, 0.5, 0.24), ...bell(1175 * p, 0.2, 0.8, 0.24)]),

  // Movement
  footstep: { build: (r, p) => step(r, p, 1), gain: 0.62, reverb: 0.05, gap: 0.09, tuned: true },
  land: { build: (r, p) => [...step(r, p, 1.7), ...thud(95, 0.16, 0.5)], gain: 0.75, reverb: 0.07, gap: 0.08, tuned: true },
  jump: world(0.45, 0.08, 0.04, (_r, p) => [...whoosh(420 * p, 1000 * p, 0.05, 0.13, 0.4), tone(170 * p, { to: 260 * p, a: 0.01, d: 0.1, v: 0.16 })]),
  splash: world(0.7, 0.12, 0.12, (r, p) => splash(r, 1, p)),
  swim: world(0.6, 0.12, 0.08, (r, p) => [noise(650 * p, { color: 'pink', q: 0.8, a: 0.09, d: 0.3, v: 0.4, to: 1300 * p }), tone(r.range(420, 640) * p, { at: 0.14, to: 900 * p, d: 0.07, v: 0.07 })]),
  glide_open: world(0.6, 0.2, 0.06, (_r, p) => [
    noise(500 * p, { color: 'pink', a: 0.04, d: 0.35, v: 0.5, to: 1500 * p }), noise(900, { at: 0.05, d: 0.06, v: 0.35, color: 'pink' }), ...thud(120 * p, 0.12, 0.25, 0.06),
  ]),
  glide_close: world(0.55, 0.2, 0.05, (_r, p) => [noise(1500 * p, { color: 'pink', a: 0.02, d: 0.2, v: 0.45, to: 450 * p }), noise(800, { at: 0.1, d: 0.05, v: 0.3, color: 'pink' })]),
  roll: world(0.6, 0.15, 0.04, (_r, p) => [...whoosh(260 * p, 850 * p, 0.12, 0.2, 0.55), ...thud(85 * p, 0.12, 0.35, 0.12)]),
  climb: world(0.5, 0.12, 0.05, (r, p) => [noise(1300 * p, { color: 'pink', a: 0.02, d: 0.09, v: 0.4, to: 800 }), noise(r.range(1800, 2600), { at: 0.05, d: 0.025, v: 0.16 }), tone(140 * p, { to: 95, d: 0.07, v: 0.2 })]),

  // Weapons
  swing_light: world(0.55, 0.05, 0.04, (r, p) => whoosh(700 * p, r.range(2000, 2600) * p, 0.055, 0.11, 0.5)),
  swing_heavy: world(0.7, 0.08, 0.06, (r, p) => [...whoosh(300 * p, r.range(1050, 1350) * p, 0.11, 0.2, 0.7), tone(95 * p, { to: 60, a: 0.06, d: 0.2, v: 0.2 })]),
  hit_flesh: world(0.7, 0.045, 0.04, (r, p) => [...thud(r.range(125, 150) * p, 0.13, 0.6), noise(1100 * p, { color: 'pink', d: 0.06, v: 0.4, to: 500 })]),
  hit_armor: world(0.55, 0.045, 0.09, (r, p) => {
    const f = r.range(620, 760) * p;
    return [...thud(150 * p, 0.09, 0.4), noise(3000, { d: 0.03, v: 0.35 }), tone(f, { d: 0.22, v: 0.2, fm: { ratio: 1.47, index: 1.6, decay: 0.07 } }), tone(f * 2.76, { d: 0.12, v: 0.08 })];
  }),
  hit_crit: world(0.75, 0.06, 0.12, (r, p) => [...thud(115 * p, 0.2, 0.7), noise(2400, { d: 0.05, v: 0.4, to: 900 }), ...bell(r.range(1150, 1250) * p, 0.01, 0.28, 0.17), tone(1760 * p, { at: 0.03, d: 0.2, v: 0.07 })]),
  block: world(0.6, 0.06, 0.08, (r, p) => [...thud(180 * p, 0.12, 0.5), tone(r.range(300, 340) * p, { wave: 'triangle', d: 0.14, v: 0.25, lp: 1600 }), noise(1500, { d: 0.05, v: 0.3 })]),
  parry: world(0.55, 0.1, 0.25, (r, p) => {
    const f = r.range(1180, 1260) * p;
    return [noise(4200, { d: 0.03, v: 0.3 }), tone(f, { d: 0.6, v: 0.24, fm: { ratio: 1.41, index: 1.1, decay: 0.2 } }), tone(f * 1.5, { d: 0.45, v: 0.13 }), tone(f * 2.71, { d: 0.25, v: 0.06 })];
  }),
  bow_draw: world(0.45, 0.1, 0.02, (r, p) => [
    noise(520 * p, { color: 'pink', q: 3, a: 0.2, d: 0.18, v: 0.5, to: 950 * p, tremolo: { rate: r.range(26, 34), depth: 0.7 } }), tone(150 * p, { to: 230 * p, a: 0.2, d: 0.15, v: 0.12, wave: 'triangle', lp: 700 }),
  ]),
  bow_release: world(0.6, 0.05, 0.05, (r, p) => [tone(r.range(190, 215) * p, { wave: 'triangle', to: 130 * p, d: 0.16, v: 0.5, lp: 1500, vibrato: { rate: 34, cents: 60 } }), ...whoosh(1300 * p, 2800 * p, 0.02, 0.14, 0.35)]),
  arrow_hit: world(0.6, 0.05, 0.05, (r, p) => [noise(1900 * p, { d: 0.03, v: 0.4 }), ...thud(r.range(210, 250) * p, 0.09, 0.45), tone(330 * p, { d: 0.12, v: 0.1, vibrato: { rate: 28, cents: 120 } })]),

  // Magic
  cast_fire: world(0.65, 0.07, 0.12, (r, p) => [
    noise(320 * p, { color: 'pink', a: 0.06, d: 0.45, v: 0.7, to: 1400 * p, glide: 0.2, tremolo: { rate: r.range(17, 23), depth: 0.45 } }), tone(110 * p, { to: 70, a: 0.03, d: 0.3, v: 0.3 }), ...crackle(r, 6, 0.4, 0.22, 0.05),
  ]),
  cast_frost: world(0.55, 0.07, 0.3, (r, p) => [
    noise(5200, { color: 'white', q: 0.9, a: 0.05, d: 0.4, v: 0.12, to: 2600 }), tone(1320 * p, { to: 1180 * p, a: 0.01, d: 0.5, v: 0.16, fm: { ratio: 2.76, index: 0.5, decay: 0.2 } }), ...sparkle(r, 1900 * p, 3300 * p, 6, 0.3, 0.11),
  ]),
  cast_shock: world(0.5, 0.07, 0.12, (r, p) => [
    noise(2600 * p, { q: 1.2, d: 0.26, v: 0.5, to: 1100, tremolo: { rate: r.range(48, 62), depth: 0.9 } }), tone(240 * p, { wave: 'sawtooth', to: 90 * p, d: 0.2, v: 0.22, lp: 1500, lpTo: 400, vibrato: { rate: 45, cents: 300 } }), ...crackle(r, 5, 0.25, 0.3),
  ]),
  cast_nature: world(0.6, 0.07, 0.16, (r, p) => [
    noise(900 * p, { color: 'pink', a: 0.09, d: 0.32, v: 0.4, to: 1900 }), tone(294 * p, { wave: 'triangle', to: 440 * p, glide: 0.18, a: 0.03, d: 0.35, v: 0.28, lp: 1600 }), ...sparkle(r, 700 * p, 1200 * p, 4, 0.22, 0.1),
  ]),
  cast_shadow: world(0.65, 0.07, 0.28, (r, p) => [
    tone(155 * p, { to: 82 * p, a: 0.08, d: 0.5, v: 0.4, wave: 'triangle', lp: 700, vibrato: { rate: r.range(5, 7), cents: 70 } }), tone(164 * p, { to: 77 * p, a: 0.1, d: 0.5, v: 0.28 }),
    noise(1300, { color: 'pink', q: 2, a: 0.16, d: 0.3, v: 0.4, to: 260 }),
  ]),
  cast_radiant: world(0.55, 0.07, 0.35, (r, p) => [
    ...[0, 7, 12].flatMap((s, i) => bell(523.3 * p * st(s), i * 0.025, 0.6, 0.15)), noise(3800, { q: 0.8, a: 0.12, d: 0.35, v: 0.09 }), ...sparkle(r, 1500 * p, 2500 * p, 3, 0.2, 0.07),
  ]),
  explosion: world(0.85, 0.09, 0.22, (r, p) => [
    noise(1300 * p, { color: 'brown', type: 'lowpass', a: 0.004, d: 0.75, v: 1, to: 110 }), tone(82 * p, { to: 32, a: 0.004, d: 0.5, v: 0.6 }), noise(1500, { color: 'pink', d: 0.12, v: 0.4, to: 400 }), ...crackle(r, 5, 0.5, 0.14, 0.1),
  ]),
  heal: world(0.5, 0.15, 0.35, (r, p) => [...glow(261.6 * p, [0, 4, 7], 0, 0.7, 0.55), ...chime(523.3 * p, [0, 4, 9], 0.09, 0.5, 0.16), ...sparkle(r, 1500 * p, 2300 * p, 3, 0.35, 0.05)]),
  buff: world(0.5, 0.15, 0.2, (_r, p) => [tone(330 * p, { wave: 'triangle', to: 495 * p, glide: 0.22, a: 0.04, d: 0.35, v: 0.3, lp: 1800 }), tone(495 * p, { to: 742 * p, glide: 0.22, a: 0.06, d: 0.35, v: 0.16 })]),
  debuff: world(0.5, 0.15, 0.2, (_r, p) => [tone(311 * p, { wave: 'triangle', to: 196 * p, glide: 0.3, a: 0.03, d: 0.4, v: 0.32, lp: 1200, vibrato: { rate: 9, cents: 50 } }), tone(329 * p, { to: 208 * p, glide: 0.3, a: 0.03, d: 0.4, v: 0.18 })]),

  // Life and death
  hurt: world(0.65, 0.18, 0.05, (r, p) => [...thud(130 * p, 0.16, 0.5), tone(r.range(250, 280) * p, { wave: 'triangle', to: 165 * p, a: 0.01, d: 0.16, v: 0.35, lp: 900 }), noise(700, { color: 'pink', d: 0.08, v: 0.25 })]),
  death: { build: (_r, p) => [...[0, -4, -9, -12].map((s, i) => tone(293.7 * p * st(s), { at: i * 0.22, wave: 'triangle', a: 0.03, d: 0.9, v: 0.25, lp: 1100, lpTo: 300 })), tone(73.4 * p, { a: 0.2, h: 0.4, d: 1.4, v: 0.4 })], gain: 0.7, reverb: 0.4, gap: 1, ui: true, tuned: true },
  respawn: { build: (r, p) => [noise(400, { color: 'pink', a: 0.6, d: 0.7, v: 0.25, to: 2400 }), ...glow(220 * p, [0, 7, 12, 16], 0.2, 1.4, 0.6), ...sparkle(r, 900, 1800, 6, 1, 0.07)], gain: 0.6, reverb: 0.45, gap: 0.5, ui: true, tuned: true },

  // Creatures
  creature_growl: world(0.55, 0.25, 0.08, (r, p) => voice(r.range(82, 98) * p, 1.25, 0.09, 0.22, 0.32, 0.45, 0.9)),
  creature_hurt: world(0.5, 0.3, 0.06, (r, p) => voice(r.range(210, 250) * p, 1.35, 0.012, 0.04, 0.15, 0.4, 0.5)),
  creature_death: world(0.6, 0.08, 0.12, (r, p) => [...voice(r.range(170, 195) * p, 0.8, 0.02, 0.08, 0.5, 0.42, 0.7), ...thud(80, 0.2, 0.3, 0.28)]),
  boss_roar: world(0.95, 1.2, 0.35, (r, p) => [...voice(r.range(52, 58) * p, 1.5, 0.18, 0.7, 0.9, 0.6, 1.2), ...voice(79 * p, 1.3, 0.25, 0.5, 0.8, 0.3, 0.9), noise(180, { color: 'brown', type: 'lowpass', a: 0.2, h: 0.5, d: 1, v: 0.7 })]),
  boss_defeat: { build: (r, p) => [
    noise(600, { color: 'brown', type: 'lowpass', a: 0.01, d: 1.6, v: 0.9, to: 60 }), tone(65 * p, { to: 30, d: 1.2, v: 0.5 }), ...glow(146.8 * p, [0, 7, 12, 16, 19], 0.5, 2.2, 0.7),
    ...chime(293.7 * p, [0, 7, 12, 16], 0.16, 1, 0.2).map((l) => ({ ...l, at: l.at + 0.6 })), ...sparkle(r, 1200, 2400, 6, 1.6, 0.05),
  ], gain: 0.8, reverb: 0.45, gap: 2, ui: true, tuned: true },

  // Blocks and objects
  block_hit: world(0.5, 0.07, 0.05, (r, p) => [noise(r.range(1300, 1700) * p, { d: 0.035, v: 0.35 }), tone(230 * p, { to: 150 * p, d: 0.06, v: 0.35 })]),
  block_break: world(0.65, 0.05, 0.08, (r, p) => {
    const out: Layer[] = [...thud(140 * p, 0.12, 0.5), noise(1000 * p, { color: 'pink', d: 0.14, v: 0.45, to: 450 })];
    for (let i = 0; i < 4; i++) out.push(noise(r.range(1200, 2800) * p, { at: 0.05 + i * 0.035 + r.range(0, 0.02), q: 2, d: 0.035, v: 0.24 }));
    return out;
  }),
  block_place: world(0.6, 0.05, 0.05, (r, p) => [...thud(r.range(190, 215) * p, 0.09, 0.6), noise(1600 * p, { d: 0.025, v: 0.25 })]),
  chest_open: world(0.6, 0.2, 0.15, (r, p) => [
    noise(1900, { d: 0.025, v: 0.3 }), tone(180 * p, { wave: 'sawtooth', at: 0.08, to: 310 * p, a: 0.08, d: 0.3, v: 0.13, lp: 900, tremolo: { rate: r.range(24, 30), depth: 0.8 } }),
    ...thud(125 * p, 0.14, 0.4, 0.4), ...chime(784, [0, 5, 9], 0.07, 0.5, 0.09).map((l) => ({ ...l, at: l.at + 0.42 })),
  ]),
  door: world(0.6, 0.15, 0.12, (r, p) => [
    noise(1500, { d: 0.03, v: 0.3 }), tone(120 * p, { wave: 'sawtooth', at: 0.05, to: 165 * p, a: 0.06, d: 0.25, v: 0.12, lp: 700, tremolo: { rate: r.range(18, 24), depth: 0.8 } }), ...thud(98 * p, 0.16, 0.55, 0.26),
  ]),
  craft: world(0.55, 0.2, 0.15, (r, p) => [0, 0.17, 0.34].flatMap((at, i) => [
    noise(2700, { at, d: 0.025, v: 0.25 }), ...thud(200 * p, 0.06, 0.3, at), tone(r.range(870, 900) * p * (i === 2 ? 1.33 : 1), { at, d: i === 2 ? 0.5 : 0.18, v: 0.16, fm: { ratio: 1.41, index: 0.9, decay: 0.08 } }),
  ])),
  eat: world(0.6, 0.2, 0.02, (r, p) => [0, 0.16, 0.31].flatMap((at) => [
    noise(r.range(1100, 1700) * p, { at, color: 'pink', q: 1.5, a: 0.006, d: 0.06, v: 0.5 }), noise(r.range(1800, 2600), { at: at + 0.03, q: 2, d: 0.03, v: 0.18 }),
  ])),
  drink: world(0.6, 0.2, 0.03, (r, p) => [0, 0.17, 0.34].flatMap((at) => {
    const f = r.range(260, 320) * p;
    return [tone(f, { at, to: f * 1.8, a: 0.015, d: 0.1, v: 0.4 }), noise(600, { at, color: 'pink', a: 0.01, d: 0.07, v: 0.2 })];
  })),
  tame: { build: (r, p) => [...chime(349.2 * p, [0, 4, 9, 12], 0.13, 0.6, 0.26), ...glow(174.6 * p, [0, 7, 16], 0.2, 1, 0.4), ...sparkle(r, 1300, 2200, 4, 0.7, 0.05)], gain: 0.55, reverb: 0.3, gap: 0.5, ui: true, tuned: true },
  pet_call: world(0.5, 0.3, 0.2, (_r, p) => [tone(1050 * p, { to: 1570 * p, glide: 0.16, a: 0.03, h: 0.1, d: 0.12, v: 0.22 }), tone(1480 * p, { at: 0.3, to: 1180 * p, glide: 0.15, a: 0.02, h: 0.08, d: 0.16, v: 0.22 })]),
  waystone: world(0.65, 0.4, 0.5, (r, p) => [
    tone(110 * p, { to: 220 * p, a: 0.25, h: 0.2, d: 1, v: 0.35 }), ...glow(220 * p, [0, 7, 14], 0.1, 1.3, 0.5), noise(500, { color: 'pink', a: 0.35, d: 0.7, v: 0.3, to: 3000 }), ...sparkle(r, 900, 2000, 5, 0.9, 0.07),
  ]),
  shrine: world(0.6, 0.4, 0.5, (_r, p) => [...bell(220 * p, 0, 2.2, 0.32), ...bell(330 * p, 0.12, 1.8, 0.18), ...bell(554.4 * p, 0.3, 1.5, 0.13), ...glow(110 * p, [0, 7, 12], 0.1, 1.8, 0.45)]),
  thunder: { build: (r, p) => {
    const out: Layer[] = [
      noise(520 * p, { color: 'brown', type: 'lowpass', a: 0.05, h: 0.2, d: 2.4, v: 1, to: 70 }),
      tone(46 * p, { to: 31, a: 0.08, h: 0.3, d: 1.6, v: 0.22 }),
    ];
    // The roll: ever weaker, duller swells after the first burst.
    let at = 0.5;
    for (let i = 0; i < 4; i++) {
      at += r.range(0.3, 0.75);
      out.push(noise((300 - i * 45) * p, { at, color: 'brown', type: 'lowpass', a: r.range(0.12, 0.3), d: 1.5, v: 0.8 - i * 0.16, to: 60 }));
    }
    return out;
  }, gain: 0.85, reverb: 0.35, gap: 0.8 },
  error: ui(0.45, 0.15, (_r, p) => [tone(233 * p, { wave: 'triangle', d: 0.12, v: 0.35, lp: 900 }), tone(220 * p, { wave: 'triangle', d: 0.14, v: 0.35, lp: 900 })]),
};

/** What unknown cue names play. */
export const NEUTRAL_BLIP: SfxRecipe = ui(0.35, 0.08, (_r, p) => [tone(520 * p, { a: 0.008, d: 0.09, v: 0.3 })]);

export const isKnownSfx = (name: string): name is KnownSfx => Object.hasOwn(SFX, name);

/** Per-play pitch variation of cues that are not melodic. */
export const PITCH_VARIATION = 0.035;

/** Build one play of a cue: the recipe's layers with the cue pitch and a little random variation. */
export function buildCue(recipe: SfxRecipe, pitch: number, r: Rng): Layer[] {
  const p = Math.min(4, Math.max(0.25, pitch));
  return recipe.build(r, recipe.tuned ? p : p * (1 + r.range(-PITCH_VARIATION, PITCH_VARIATION)));
}

/** The voice pitch of a source: every creature kind keeps its own voice (0.8 .. 1.25), and big bodies sound deeper. */
export function sourcePitch(source: string, height = 1.4): number {
  const own = 0.8 * Math.pow(1.5625, ((hashString(source) >>> 7) % 1000) / 1000);
  return own * clamp(Math.pow(1.4 / Math.max(0.1, height), 0.3), 0.7, 1.45);
}
