import type { Rng } from '../../core/rng';
import { createImpulse } from './synth';

/** Nothing that leaves the master bus is louder than this. */
export const OUTPUT_CEILING = 0.96;
const LIMITER_THRESHOLD_DB = -9;
const LIMITER_RATIO = 14;
/** The compressor node adds make-up gain by itself; this takes it back so quiet passages keep their level. */
const LIMITER_TRIM = Math.pow(10, (LIMITER_THRESHOLD_DB * (1 - 1 / LIMITER_RATIO) * 0.6) / 20);
/** Lifts the limited signal towards the ceiling. */
const OUTPUT_GAIN = 1.6;
const REVERB_SECONDS = 2.4;
const OPEN_CUTOFF = 20000;
const UNDERWATER_CUTOFF = 520;
const UNDERWATER_MUSIC_CUTOFF = 1500;

/** Transfer curve of the safety stage: straight up to 0.7, then bending over so that it never passes the ceiling. */
export function ceilingCurve(points: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(new ArrayBuffer(points * 4));
  const knee = 0.7;
  const room = OUTPUT_CEILING - knee;
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;
    const m = Math.abs(x);
    out[i] = Math.sign(x) * (m <= knee ? m : knee + room * Math.tanh((m - knee) / room));
  }
  return out;
}

export interface BusLevels {
  master: number;
  music: number;
  effects: number;
  ambience: number;
}

/**
 * The mixer:
 *
 *   world effects --+-> [muffle] -> effects volume --+
 *   ambience -------+                                |
 *   interface ------------------> effects volume ----+--> master -> DC filter -> limiter -> ceiling -> out
 *   music -> [muffle] ----------> music volume ------+
 *   sends (from each bus after its volume) -> reverb-+
 *
 * Volumes sit before the reverb sends, so turning a bus down also silences its reverb.
 */
export interface Mixer {
  /** Connect dry signals here. */
  readonly world: AudioNode;
  readonly ui: AudioNode;
  readonly music: AudioNode;
  readonly ambience: AudioNode;
  /** Connect reverb sends here. */
  readonly effectsSend: AudioNode;
  readonly musicSend: AudioNode;
  setLevels(levels: BusLevels, seconds: number): void;
  /** Muffle everything but the interface, and set how much the surroundings echo (1 = outdoors). */
  setSpace(underwater: boolean, echo: number): void;
}

export function createMixer(ctx: BaseAudioContext, rng: Rng): Mixer {
  const gain = (value: number, to?: AudioNode): GainNode => {
    const node = ctx.createGain();
    node.gain.value = value;
    if (to) node.connect(to);
    return node;
  };
  const lowpass = (to: AudioNode): BiquadFilterNode => {
    const node = ctx.createBiquadFilter();
    node.type = 'lowpass';
    node.Q.value = 0.5;
    node.frequency.value = OPEN_CUTOFF;
    node.connect(to);
    return node;
  };

  const ceiling = ctx.createWaveShaper();
  ceiling.curve = ceilingCurve(4097);
  ceiling.connect(ctx.destination);
  const trim = gain(LIMITER_TRIM * OUTPUT_GAIN, ceiling);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = LIMITER_THRESHOLD_DB;
  limiter.ratio.value = LIMITER_RATIO;
  limiter.knee.value = 6;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.18;
  limiter.connect(trim);
  const dcFilter = ctx.createBiquadFilter();
  dcFilter.type = 'highpass';
  dcFilter.frequency.value = 26;
  dcFilter.connect(limiter);
  const master = gain(1, dcFilter);

  const reverb = ctx.createConvolver();
  reverb.buffer = createImpulse(ctx, REVERB_SECONDS, rng);
  const reverbReturn = gain(1, master);
  reverb.connect(reverbReturn);

  const ui = gain(1, master);
  const worldOut = gain(1, master);
  const worldMuffle = lowpass(worldOut);
  const world = gain(1, worldMuffle);
  const ambience = gain(1, worldMuffle);
  const musicOut = gain(1, master);
  const musicMuffle = lowpass(musicOut);
  const music = gain(1, musicMuffle);
  const effectsSend = gain(1, reverb);
  const musicSend = gain(1, reverb);

  let space = '';
  return {
    world, ui, music, ambience, effectsSend, musicSend,
    setLevels(levels, seconds): void {
      const now = ctx.currentTime;
      const tau = Math.max(0.001, seconds / 3);
      const glide = (param: AudioParam, value: number): void => {
        param.setTargetAtTime(value, now, tau);
      };
      glide(master.gain, levels.master);
      glide(musicOut.gain, levels.music);
      glide(musicSend.gain, levels.music);
      glide(ui.gain, levels.effects);
      glide(worldOut.gain, levels.effects);
      glide(effectsSend.gain, levels.effects);
      glide(ambience.gain, levels.ambience);
    },
    setSpace(underwater, echo): void {
      const key = `${underwater}:${echo.toFixed(2)}`;
      if (key === space) return;
      space = key;
      const now = ctx.currentTime;
      worldMuffle.frequency.setTargetAtTime(underwater ? UNDERWATER_CUTOFF : OPEN_CUTOFF, now, 0.12);
      musicMuffle.frequency.setTargetAtTime(underwater ? UNDERWATER_MUSIC_CUTOFF : OPEN_CUTOFF, now, 0.2);
      reverbReturn.gain.setTargetAtTime(echo, now, 0.6);
    },
  };
}
