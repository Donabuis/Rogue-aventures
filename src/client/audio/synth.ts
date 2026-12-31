import { clamp } from '../../core/math';
import { Rng } from '../../core/rng';
import { type Curve, type Layer, type NoiseColor, soundLength } from './spec';

const NOISE_SECONDS = 5;
/** Overlap that hides the seam of the looped noise. */
const NOISE_SEAM_SECONDS = 0.25;
const SILENCE = 0.001;

export type NoiseBank = Record<NoiseColor, AudioBuffer>;

function fillNoise(color: NoiseColor, out: Float32Array, rng: Rng): void {
  if (color === 'white') {
    for (let i = 0; i < out.length; i++) out[i] = rng.next() * 2 - 1;
  } else if (color === 'pink') {
    // Paul Kellet's economy filter: white noise through three one-pole low-passes.
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < out.length; i++) {
      const w = rng.next() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    }
  } else {
    let last = 0;
    for (let i = 0; i < out.length; i++) {
      last = (last + 0.02 * (rng.next() * 2 - 1)) / 1.02;
      out[i] = last * 3.5;
    }
  }
}

/** Seamless loops of the three noise colours that every noisy sound reads from. */
export function createNoiseBank(ctx: BaseAudioContext, rng: Rng): NoiseBank {
  const make = (color: NoiseColor): AudioBuffer => {
    const length = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    const seam = Math.floor(ctx.sampleRate * NOISE_SEAM_SECONDS);
    const raw = new Float32Array(length + seam);
    fillNoise(color, raw, rng);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    data.set(raw.subarray(0, length));
    let mean = 0;
    for (let i = 0; i < seam; i++) {
      const x = i / seam;
      data[i] = raw[i] * Math.sqrt(x) + raw[length + i] * Math.sqrt(1 - x);
    }
    for (let i = 0; i < length; i++) mean += data[i];
    mean /= length;
    for (let i = 0; i < length; i++) data[i] -= mean;
    return buffer;
  };
  return { white: make('white'), pink: make('pink'), brown: make('brown') };
}

/** A soft room: stereo noise that decays and darkens over `seconds`, after a few early reflections. */
export function createImpulse(ctx: BaseAudioContext, seconds: number, rng: Rng): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const x = i / length;
      const k = 0.5 - 0.42 * Math.min(1, x * 1.6);
      low += (rng.next() * 2 - 1 - low) * k;
      data[i] = low * Math.pow(1 - x, 2.6) * Math.min(1, i / (ctx.sampleRate * 0.012));
    }
    for (let n = 0; n < 5; n++) data[Math.floor(ctx.sampleRate * rng.range(0.011, 0.06))] += rng.range(-0.5, 0.5);
  }
  return buffer;
}

function applyCurve(param: AudioParam, curve: Curve, start: number, lo: number, hi: number, scale = 1): void {
  param.setValueAtTime(clamp(curve[0][1] * scale, lo, hi), start + curve[0][0]);
  for (let i = 1; i < curve.length; i++) param.exponentialRampToValueAtTime(clamp(curve[i][1] * scale, lo, hi), start + curve[i][0]);
}

/** Schedule layers into `out` starting at `when`. Every node stops by itself. Returns the end time. */
export function renderLayers(ctx: BaseAudioContext, bank: NoiseBank, layers: readonly Layer[], out: AudioNode, when: number, rng: Rng): number {
  const top = Math.min(18000, ctx.sampleRate * 0.45);
  for (const layer of layers) {
    const start = when + layer.at;
    const { a, h, d, level } = layer.env;
    const stop = start + a + h + d + 0.02;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, start);
    amp.gain.linearRampToValueAtTime(level, start + a);
    if (h > 0) amp.gain.setValueAtTime(level, start + a + h);
    amp.gain.exponentialRampToValueAtTime(level * SILENCE, start + a + h + d);
    amp.gain.linearRampToValueAtTime(0, stop);

    let source: AudioScheduledSourceNode;
    if (layer.kind === 'tone') {
      const osc = ctx.createOscillator();
      osc.type = layer.wave;
      applyCurve(osc.frequency, layer.freq, start, 16, top);
      if (layer.fm) {
        const mod = ctx.createOscillator();
        const depth = ctx.createGain();
        applyCurve(mod.frequency, layer.freq, start, 1, top, layer.fm.ratio);
        const deviation = layer.freq[0][1] * layer.fm.index;
        depth.gain.setValueAtTime(deviation, start);
        depth.gain.exponentialRampToValueAtTime(Math.max(0.01, deviation * 0.01), start + layer.fm.decay);
        mod.connect(depth).connect(osc.frequency);
        mod.start(start);
        mod.stop(stop);
      }
      if (layer.vibrato) {
        const lfo = ctx.createOscillator();
        const depth = ctx.createGain();
        lfo.frequency.value = layer.vibrato.rate;
        depth.gain.value = layer.vibrato.cents;
        lfo.connect(depth).connect(osc.detune);
        lfo.start(start);
        lfo.stop(stop);
      }
      osc.start(start);
      source = osc;
    } else {
      const noise = ctx.createBufferSource();
      noise.buffer = bank[layer.color];
      noise.loop = true;
      noise.start(start, rng.next() * (NOISE_SECONDS - 0.1));
      source = noise;
    }
    source.stop(stop);

    let node: AudioNode = source;
    if (layer.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter.type;
      filter.Q.value = layer.filter.q;
      applyCurve(filter.frequency, layer.filter.freq, start, 20, top);
      node = node.connect(filter);
    }
    if (layer.tremolo) {
      const flutter = ctx.createGain();
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      flutter.gain.value = 1 - layer.tremolo.depth * 0.5;
      depth.gain.value = layer.tremolo.depth * 0.5;
      lfo.frequency.value = layer.tremolo.rate;
      lfo.connect(depth).connect(flutter.gain);
      lfo.start(start);
      lfo.stop(stop);
      node = node.connect(flutter);
    }
    node.connect(amp).connect(out);
  }
  return when + soundLength(layers) + 0.02;
}
