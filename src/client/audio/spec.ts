/**
 * Sounds as plain data. Recipes, instruments and critters all produce layers; `synth.ts` turns them
 * into Web Audio nodes. Keeping the two apart lets the sound design be tested without an AudioContext.
 */

export type NoiseColor = 'white' | 'pink' | 'brown';

/** Values over time as [seconds from the layer's start, value > 0], joined by exponential ramps. */
export type Curve = ReadonlyArray<readonly [number, number]>;

/** Linear attack to `level`, optional hold, then an exponential decay to silence. Seconds. */
export interface Envelope {
  a: number;
  h: number;
  d: number;
  level: number;
}

export interface FilterSpec {
  type: 'lowpass' | 'highpass' | 'bandpass';
  freq: Curve;
  q: number;
}

interface LayerBase {
  /** Seconds after the start of the sound. */
  at: number;
  env: Envelope;
  filter?: FilterSpec;
  /** Amplitude flutter: `depth` 0..1 at `rate` Hz. */
  tremolo?: { rate: number; depth: number };
}

export interface ToneLayer extends LayerBase {
  kind: 'tone';
  wave: 'sine' | 'triangle' | 'sawtooth' | 'square';
  freq: Curve;
  /** Frequency modulation: modulator at `ratio` times the pitch, deviation `index` times it, dying over `decay` seconds. */
  fm?: { ratio: number; index: number; decay: number };
  /** Pitch wobble in cents. */
  vibrato?: { rate: number; cents: number };
}

export interface NoiseLayer extends LayerBase {
  kind: 'noise';
  color: NoiseColor;
}

export type Layer = ToneLayer | NoiseLayer;

export const layerEnd = (l: Layer): number => l.at + l.env.a + l.env.h + l.env.d;

export function soundLength(layers: readonly Layer[]): number {
  let end = 0;
  for (const l of layers) end = Math.max(end, layerEnd(l));
  return end;
}

interface CommonOptions {
  at?: number;
  /** Attack, hold and decay in seconds. */
  a?: number;
  h?: number;
  d: number;
  v: number;
  tremolo?: { rate: number; depth: number };
}

interface ToneOptions extends CommonOptions {
  wave?: ToneLayer['wave'];
  /** Pitch it glides to, over `glide` seconds (the whole sound unless given). */
  to?: number;
  glide?: number;
  /** Low-pass cutoff, and where it closes to by the end. */
  lp?: number;
  lpTo?: number;
  fm?: ToneLayer['fm'];
  vibrato?: ToneLayer['vibrato'];
}

export function tone(freq: number, o: ToneOptions): ToneLayer {
  const a = o.a ?? 0.004;
  const h = o.h ?? 0;
  const length = a + h + o.d;
  const layer: ToneLayer = {
    kind: 'tone', at: o.at ?? 0, wave: o.wave ?? 'sine', env: { a, h, d: o.d, level: o.v },
    freq: o.to === undefined ? [[0, freq]] : [[0, freq], [o.glide ?? length, o.to]],
  };
  if (o.lp !== undefined) layer.filter = { type: 'lowpass', q: 0.7, freq: o.lpTo === undefined ? [[0, o.lp]] : [[0, o.lp], [length, o.lpTo]] };
  if (o.fm) layer.fm = o.fm;
  if (o.vibrato) layer.vibrato = o.vibrato;
  if (o.tremolo) layer.tremolo = o.tremolo;
  return layer;
}

interface NoiseOptions extends CommonOptions {
  color?: NoiseColor;
  type?: FilterSpec['type'];
  /** Filter frequency it sweeps to, over `glide` seconds (the whole sound unless given). */
  to?: number;
  glide?: number;
  q?: number;
}

/** Noise through a filter at `freq` (band-pass unless told otherwise). */
export function noise(freq: number, o: NoiseOptions): NoiseLayer {
  const a = o.a ?? 0.002;
  const h = o.h ?? 0;
  const layer: NoiseLayer = {
    kind: 'noise', at: o.at ?? 0, color: o.color ?? 'white', env: { a, h, d: o.d, level: o.v },
    filter: { type: o.type ?? 'bandpass', q: o.q ?? 0.8, freq: o.to === undefined ? [[0, freq]] : [[0, freq], [o.glide ?? a + h + o.d, o.to]] },
  };
  if (o.tremolo) layer.tremolo = o.tremolo;
  return layer;
}
