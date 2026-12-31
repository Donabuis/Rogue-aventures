import { clamp01, smoothstep } from '../../core/math';
import type { Rng } from '../../core/rng';
import type { Scene } from './scene';
import { type Layer, noise, tone } from './spec';
import type { NoiseBank } from './synth';

/** Continuous layers, faded in and out with the surroundings. */
export type BedKey = 'wind' | 'gust' | 'rain' | 'downpour' | 'sand' | 'surf' | 'magma' | 'cave' | 'shimmer' | 'murmur' | 'deepwater' | 'leaves';

/** Randomized one-shots, spread sparsely over the beds. */
export type CritterKey =
  | 'bird' | 'cricket' | 'owl' | 'frog' | 'ember' | 'chime' | 'drip' | 'hammer' | 'townbell' | 'bubble' | 'insect' | 'crow';

const FOLIAGE = new Set(['meadow', 'forest', 'swamp', 'fey']);
const BIRDSONG: Readonly<Record<string, number>> = { meadow: 1, forest: 1.2, fey: 0.35, ocean: 0.3, snow: 0.12 };

/** How loud every bed should be in a scene, 0..1. Writes into `out`. */
export function bedLevels(s: Scene, out: Record<BedKey, number>): Record<BedKey, number> {
  const open = s.underwater ? 0 : 1 - s.underground;
  const height = smoothstep(20, 70, s.altitude);
  const rain = s.weather === 'rain' || s.weather === 'storm' ? s.weatherIntensity : 0;
  const breeze = clamp01(s.wind / 1.7);
  out.wind = open * clamp01(0.14 + breeze * 0.5 + height * 0.3);
  out.gust = open * clamp01(smoothstep(0.35, 0.95, breeze) + height * 0.35);
  out.leaves = open * (FOLIAGE.has(s.biomeMood) ? 0.12 + 0.6 * breeze : 0);
  // Under a roof of rock the rain is a distant hush.
  out.rain = s.underwater ? 0 : rain * (1 - 0.92 * s.underground) * (s.weather === 'storm' ? 1 : 0.7);
  out.downpour = open * (s.weather === 'storm' ? s.weatherIntensity : 0);
  out.sand = open * (s.weather === 'sandstorm' ? s.weatherIntensity : s.weather === 'ashfall' || s.weather === 'snow' ? s.weatherIntensity * 0.12 : 0);
  out.surf = open * s.water * (0.6 + 0.4 * breeze);
  out.magma = s.biomeMood === 'volcanic' && !s.underwater ? 0.55 + 0.45 * s.underground : 0;
  out.cave = s.underwater ? 0 : s.underground;
  out.shimmer = s.underwater ? 0 : s.biomeMood === 'crystal' ? 1 : s.biomeMood === 'fey' ? 0.65 : 0;
  out.murmur = open * (s.settlement && !s.night ? 1 - 0.6 * rain : 0);
  out.deepwater = s.underwater ? 1 : 0;
  return out;
}

/** How often every one-shot is heard in a scene, per minute. Writes into `out`. */
export function critterRates(s: Scene, out: Record<CritterKey, number>): Record<CritterKey, number> {
  const open = s.underwater || s.underground > 0.4 ? 0 : 1;
  const rough = s.weather === 'clear' || s.weather === 'fog' ? 0 : s.weatherIntensity;
  const calm = open * (1 - 0.9 * rough);
  const day = s.night ? 0 : 1;
  const night = 1 - day;
  const mood = s.biomeMood;
  const green = mood === 'meadow' || mood === 'forest' ? 1 : 0;
  out.bird = calm * day * 13 * (BIRDSONG[mood] ?? 0);
  out.crow = calm * day * (mood === 'snow' || mood === 'swamp' || mood === 'desert' ? 1.2 : 0);
  out.insect = calm * day * (mood === 'desert' ? 5 : mood === 'swamp' ? 4 : 0);
  out.cricket = calm * night * (green ? 26 : mood === 'desert' || mood === 'swamp' || mood === 'fey' ? 12 : 0);
  out.owl = calm * night * (mood === 'forest' ? 2.2 : mood === 'meadow' ? 1 : 0);
  // Frogs like the rain.
  out.frog = mood === 'swamp' ? open * (night ? 18 : 7) : 0;
  out.ember = mood === 'volcanic' && !s.underwater ? 24 : 0;
  out.chime = s.underwater ? 0 : mood === 'crystal' ? 7 : mood === 'fey' ? 6 : 0;
  out.drip = s.underwater ? 0 : s.underground > 0.4 ? 16 * s.underground : 0;
  out.hammer = s.settlement ? calm * day * 2.6 : 0;
  out.townbell = s.settlement ? calm * day * 0.5 : 0;
  out.bubble = s.underwater ? 20 : 0;
  return out;
}

export const BED_KEYS: readonly BedKey[] = ['wind', 'gust', 'leaves', 'rain', 'downpour', 'sand', 'surf', 'magma', 'cave', 'shimmer', 'murmur', 'deepwater'];
export const CRITTER_KEYS: readonly CritterKey[] = ['bird', 'crow', 'insect', 'cricket', 'owl', 'frog', 'ember', 'chime', 'drip', 'hammer', 'townbell', 'bubble'];

export interface CritterDef {
  build(r: Rng): Layer[];
  gain: number;
  reverb: number;
}

/** A few songs, each a different little phrase, so a morning is not one bird. */
function birdsong(r: Rng): Layer[] {
  const out: Layer[] = [];
  const f = r.range(2100, 3300);
  const song = r.int(0, 3);
  if (song === 0) {
    for (let i = 0; i < r.int(3, 6); i++) out.push(tone(f * r.range(0.95, 1.1), { at: i * 0.14, to: f * r.range(1.15, 1.35), a: 0.015, d: 0.1, v: 0.2 }));
  } else if (song === 1) {
    out.push(tone(f, { to: f * 0.78, a: 0.03, h: 0.12, d: 0.16, v: 0.2 }), tone(f * 0.8, { at: 0.36, a: 0.03, h: 0.2, d: 0.2, v: 0.18, vibrato: { rate: 24, cents: 90 } }));
  } else if (song === 2) {
    out.push(tone(f * 1.1, { a: 0.05, h: 0.3, d: 0.2, v: 0.17, vibrato: { rate: r.range(17, 23), cents: 160 } }));
  } else {
    for (let i = 0; i < 3; i++) out.push(tone(f * [1, 1.25, 0.9][i], { at: i * 0.2, to: f * [1.05, 1.18, 0.8][i], a: 0.02, h: 0.05, d: 0.11, v: 0.19 }));
  }
  return out;
}

export const CRITTERS: Record<CritterKey, CritterDef> = {
  bird: { build: birdsong, gain: 0.5, reverb: 0.4 },
  crow: { build: (r) => {
    const f = r.range(430, 520);
    return Array.from({ length: r.int(2, 3) }, (_, i) => tone(f, { at: i * 0.34, wave: 'sawtooth', to: f * 0.82, a: 0.03, h: 0.06, d: 0.12, v: 0.12, lp: 1500, tremolo: { rate: 55, depth: 0.7 } }));
  }, gain: 0.4, reverb: 0.5 },
  insect: { build: (r) => [tone(r.range(4300, 5200), { a: 0.6, h: r.range(0.5, 1.5), d: 0.9, v: 0.05, tremolo: { rate: r.range(38, 60), depth: 0.9 } })], gain: 0.3, reverb: 0.1 },
  cricket: { build: (r) => {
    const f = r.range(3700, 4400);
    return Array.from({ length: r.int(2, 4) }, (_, i) => tone(f, { at: i * 0.27, a: 0.02, h: 0.06, d: 0.05, v: 0.11, tremolo: { rate: 32, depth: 1 } }));
  }, gain: 0.34, reverb: 0.15 },
  owl: { build: (r) => {
    const f = r.range(330, 390);
    return [0, 0.42, 0.62, 1.05].map((at, i) => tone(f * (i === 3 ? 0.94 : 1), { at, to: f * 0.92, a: 0.05, h: i === 3 ? 0.25 : 0.05, d: 0.18, v: 0.3 }));
  }, gain: 0.45, reverb: 0.7 },
  frog: { build: (r) => {
    const f = r.range(170, 300);
    return Array.from({ length: r.int(1, 3) }, (_, i) => tone(f, { at: i * 0.3, wave: 'triangle', to: f * 1.35, a: 0.02, h: 0.06, d: 0.09, v: 0.3, lp: 1200, tremolo: { rate: r.range(34, 46), depth: 0.85 } }));
  }, gain: 0.42, reverb: 0.2 },
  ember: { build: (r) => Array.from({ length: r.int(2, 6) }, () => noise(r.range(700, 2600), { at: r.range(0, 0.5), q: 2.5, d: r.range(0.02, 0.06), v: r.range(0.15, 0.4) })), gain: 0.4, reverb: 0.15 },
  chime: { build: (r) => {
    const f = 880 * Math.pow(2, r.pick([0, 2, 5, 7, 9, 12]) / 12);
    return [tone(f, { a: 0.02, d: 2.4, v: 0.14 }), tone(f * 1.5, { at: 0.25, a: 0.02, d: 2, v: 0.08 }), tone(f * 2.76, { d: 0.5, v: 0.025 })];
  }, gain: 0.4, reverb: 0.8 },
  drip: { build: (r) => {
    const f = r.range(700, 1300);
    return [tone(f, { to: f * 1.6, a: 0.002, d: 0.09, v: 0.3 }), tone(f * 1.2, { at: 0.12, to: f * 1.7, a: 0.002, d: 0.06, v: 0.1 })];
  }, gain: 0.45, reverb: 0.9 },
  hammer: { build: (r) => {
    const f = r.range(900, 1050);
    return Array.from({ length: r.int(2, 5) }, (_, i) => i * 0.46 + r.range(0, 0.03)).flatMap((at) => [
      tone(f, { at, d: 0.3, v: 0.16, fm: { ratio: 1.41, index: 1, decay: 0.06 } }), noise(2200, { at, d: 0.02, v: 0.15 }),
    ]);
  }, gain: 0.3, reverb: 0.4 },
  townbell: { build: () => [0, 1.9].flatMap((at) => [
    tone(392, { at, d: 3.2, v: 0.22 }), tone(392 * 1.19, { at, d: 1.8, v: 0.09 }), tone(392 * 2, { at, d: 2, v: 0.09 }), tone(196, { at, a: 0.01, d: 3.4, v: 0.12 }),
  ]), gain: 0.32, reverb: 0.7 },
  bubble: { build: (r) => Array.from({ length: r.int(2, 5) }, (_, i) => {
    const f = r.range(240, 520);
    return tone(f, { at: i * r.range(0.05, 0.12), to: f * 1.9, a: 0.01, d: 0.09, v: 0.25 });
  }), gain: 0.5, reverb: 0.3 },
};

interface BedPart {
  color: keyof NoiseBank | 'tone';
  type?: BiquadFilterType;
  /** Filter frequency, or the pitch of a tone. */
  freq: number;
  q?: number;
  gain: number;
  /** Slow movement of the level: rate in Hz and depth 0..1. */
  sway?: readonly [rate: number, depth: number];
  /** Slow movement of the filter frequency: rate in Hz and depth as a share of `freq`. */
  drift?: readonly [rate: number, depth: number];
  pan?: number;
}

const BEDS: Record<BedKey, readonly BedPart[]> = {
  wind: [
    { color: 'pink', type: 'bandpass', freq: 380, q: 0.6, gain: 0.3, sway: [0.09, 0.5], drift: [0.05, 0.35], pan: -0.35 },
    { color: 'pink', type: 'bandpass', freq: 620, q: 0.8, gain: 0.16, sway: [0.063, 0.6], drift: [0.081, 0.4], pan: 0.4 },
  ],
  gust: [{ color: 'pink', type: 'bandpass', freq: 780, q: 4, gain: 0.34, sway: [0.17, 0.8], drift: [0.11, 0.45] }, { color: 'brown', type: 'lowpass', freq: 240, gain: 0.3, sway: [0.13, 0.7] }],
  leaves: [{ color: 'white', type: 'bandpass', freq: 3400, q: 0.5, gain: 0.035, sway: [0.12, 0.8], pan: 0.3 }, { color: 'white', type: 'bandpass', freq: 2600, q: 0.5, gain: 0.03, sway: [0.087, 0.8], pan: -0.4 }],
  rain: [{ color: 'white', type: 'highpass', freq: 2800, gain: 0.05, pan: -0.25 }, { color: 'pink', type: 'bandpass', freq: 1300, q: 0.4, gain: 0.2, sway: [0.21, 0.15], pan: 0.25 }],
  downpour: [{ color: 'pink', type: 'lowpass', freq: 700, gain: 0.26, sway: [0.15, 0.3] }, { color: 'brown', type: 'lowpass', freq: 130, gain: 0.35, sway: [0.07, 0.6] }],
  sand: [{ color: 'white', type: 'bandpass', freq: 4200, q: 0.7, gain: 0.09, sway: [0.31, 0.5], drift: [0.13, 0.3], pan: 0.2 }, { color: 'pink', type: 'bandpass', freq: 900, q: 1.5, gain: 0.25, sway: [0.19, 0.6], drift: [0.09, 0.4], pan: -0.2 }],
  surf: [
    { color: 'pink', type: 'lowpass', freq: 620, gain: 0.3, sway: [0.11, 0.85], drift: [0.11, 0.5], pan: -0.3 }, { color: 'white', type: 'bandpass', freq: 2300, q: 0.5, gain: 0.045, sway: [0.083, 0.95], pan: 0.35 },
  ],
  magma: [{ color: 'brown', type: 'lowpass', freq: 95, gain: 0.42, sway: [0.13, 0.5] }, { color: 'brown', type: 'bandpass', freq: 210, q: 1.5, gain: 0.22, sway: [0.37, 0.7] }],
  cave: [{ color: 'brown', type: 'lowpass', freq: 170, gain: 0.26, sway: [0.05, 0.4] }, { color: 'pink', type: 'bandpass', freq: 290, q: 7, gain: 0.2, sway: [0.041, 0.8], drift: [0.03, 0.2] }, { color: 'tone', freq: 73.4, gain: 0.02, sway: [0.06, 0.7] }],
  shimmer: [
    { color: 'tone', freq: 880, gain: 0.009, sway: [0.071, 0.95], pan: -0.5 }, { color: 'tone', freq: 1318.5, gain: 0.007, sway: [0.053, 0.95], pan: 0.5 },
    { color: 'tone', freq: 1762, gain: 0.0045, sway: [0.093, 1], pan: 0.1 }, { color: 'tone', freq: 442, gain: 0.009, sway: [0.037, 0.9] },
  ],
  murmur: [
    { color: 'pink', type: 'bandpass', freq: 330, q: 3, gain: 0.16, sway: [2.3, 0.55], drift: [0.7, 0.25], pan: -0.4 }, { color: 'pink', type: 'bandpass', freq: 560, q: 3.5, gain: 0.12, sway: [3.1, 0.6], drift: [0.53, 0.3], pan: 0.45 },
    { color: 'pink', type: 'bandpass', freq: 1050, q: 4, gain: 0.05, sway: [1.7, 0.7], drift: [0.41, 0.3] },
  ],
  deepwater: [{ color: 'brown', type: 'lowpass', freq: 260, gain: 0.7, sway: [0.09, 0.4], drift: [0.07, 0.4] }],
};

interface RunningBed {
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
  level: number;
  /** Audio time at which it was turned down to nothing. */
  silentSince: number;
}

/** Seconds of the fades between surroundings (time constant), and how long a silent bed is kept. */
const FADE_TAU = 0.9;
const KEEP_SILENT_SECONDS = 8;

/** Runs the beds that are audible and decides when one-shots sound. */
export class Ambience {
  readonly levels = Object.fromEntries(BED_KEYS.map((k) => [k, 0])) as Record<BedKey, number>;
  readonly rates = Object.fromEntries(CRITTER_KEYS.map((k) => [k, 0])) as Record<CritterKey, number>;
  private readonly running = new Map<BedKey, RunningBed>();

  constructor(
    private readonly ctx: BaseAudioContext, private readonly bank: NoiseBank, private readonly rng: Rng, private readonly out: AudioNode,
    private readonly critter: (def: CritterDef, at: number) => void,
  ) {}

  /** Follow the scene. `dt` is the time since the last call; one-shots due in it start at `now`. */
  update(scene: Scene | null, now: number, dt: number): void {
    if (scene) {
      bedLevels(scene, this.levels);
      critterRates(scene, this.rates);
    } else {
      for (const k of BED_KEYS) this.levels[k] = 0;
      for (const k of CRITTER_KEYS) this.rates[k] = 0;
    }
    for (const key of BED_KEYS) this.updateBed(key, this.levels[key], now);
    for (const key of CRITTER_KEYS) {
      if (this.rates[key] > 0 && this.rng.chance(1 - Math.exp((-this.rates[key] / 60) * dt))) this.critter(CRITTERS[key], now + this.rng.range(0.02, 0.4));
    }
  }

  private updateBed(key: BedKey, target: number, now: number): void {
    const level = target < 0.004 ? 0 : target;
    let bed = this.running.get(key);
    if (!bed) {
      if (level === 0) return;
      bed = this.start(key, now);
      this.running.set(key, bed);
    }
    if (Math.abs(level - bed.level) > 0.01 || (level === 0 && bed.level !== 0)) {
      if (level === 0) bed.silentSince = now;
      bed.level = level;
      bed.gain.gain.setTargetAtTime(level, now, FADE_TAU);
    }
    if (level === 0 && now - bed.silentSince > KEEP_SILENT_SECONDS) {
      for (const s of bed.sources) s.stop();
      bed.gain.disconnect();
      this.running.delete(key);
    }
  }

  private start(key: BedKey, now: number): RunningBed {
    const { ctx, rng } = this;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.out);
    const sources: AudioScheduledSourceNode[] = [];
    const lfo = (rate: number, depth: number, param: AudioParam): void => {
      const osc = ctx.createOscillator();
      const amount = ctx.createGain();
      osc.frequency.value = rate * rng.range(0.9, 1.1);
      amount.gain.value = depth;
      osc.connect(amount).connect(param);
      osc.start(now);
      sources.push(osc);
    };
    for (const part of BEDS[key]) {
      const amp = ctx.createGain();
      const [swayRate, swayDepth] = part.sway ?? [0, 0];
      amp.gain.value = part.gain * (1 - swayDepth * 0.5);
      if (swayRate > 0) lfo(swayRate, part.gain * swayDepth * 0.5, amp.gain);
      let node: AudioNode;
      if (part.color === 'tone') {
        const osc = ctx.createOscillator();
        osc.frequency.value = part.freq;
        osc.start(now);
        sources.push(osc);
        node = osc;
      } else {
        const source = ctx.createBufferSource();
        source.buffer = this.bank[part.color];
        source.loop = true;
        source.start(now, rng.range(0, 4));
        sources.push(source);
        const filter = ctx.createBiquadFilter();
        filter.type = part.type ?? 'lowpass';
        filter.frequency.value = part.freq;
        filter.Q.value = part.q ?? 0.5;
        if (part.drift) lfo(part.drift[0], part.freq * part.drift[1], filter.frequency);
        node = source.connect(filter);
      }
      node = node.connect(amp);
      if (part.pan !== undefined) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = part.pan;
        node = node.connect(pan);
      }
      node.connect(gain);
    }
    return { gain, sources, level: 0, silentSince: 0 };
  }
}
