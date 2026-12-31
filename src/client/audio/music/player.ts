import type { Rng } from '../../../core/rng';
import { crossFade, midiToHz } from '../maths';
import type { MusicChoice } from '../scene';
import { type NoiseBank, renderLayers } from '../synth';
import { type MusicLayer, STINGERS, type StingerKey } from './compose';
import { type BarPlan, MusicDirector } from './director';
import { INSTRUMENTS, isDrum } from './instruments';

const LAYER_GAIN: Record<MusicLayer, number> = { explore: 0.95, combat: 1.5, boss: 1.1 };
const LAYER_REVERB: Record<MusicLayer, number> = { explore: 0.38, combat: 0.12, boss: 0.2 };
const STINGER_GAIN = 0.9;
/** Level the music drops to under a stinger. */
const DUCKED = 0.25;
const FADE_POINTS = 24;

interface Strip {
  gain: GainNode;
  level: number;
}

/** Plays what the MusicDirector plans: one set of layer strips per piece, cross-faded bar by bar. */
export class MusicPlayer {
  readonly director: MusicDirector;
  /** Everything but stingers goes through here, so stingers can duck it. */
  private bed: GainNode;
  private bedSend: GainNode;
  private strips: Record<MusicLayer, Strip> | null = null;
  private piece = 0;
  private stinger: { key: StingerKey; until: number } | null = null;

  constructor(
    private readonly ctx: BaseAudioContext, private readonly bank: NoiseBank, private readonly rng: Rng, private readonly out: AudioNode, private readonly send: AudioNode,
    seed: number,
  ) {
    this.director = new MusicDirector(seed);
    this.bed = this.createBed(out);
    this.bedSend = this.createBed(send);
  }

  private createBed(to: AudioNode): GainNode {
    const node = this.ctx.createGain();
    node.connect(to);
    return node;
  }

  /** Schedule every bar that is due at `now`. */
  advance(now: number, want: MusicChoice): void {
    for (const bar of this.director.advance(now, want)) this.playBar(bar);
  }

  /** Fade out and forget the current piece. */
  reset(delay?: number): void {
    const now = this.ctx.currentTime;
    for (const node of [this.bed, this.bedSend]) {
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(0, now, 0.3);
    }
    this.bed = this.createBed(this.out);
    this.bedSend = this.createBed(this.send);
    this.strips = null;
    this.piece = 0;
    this.director.reset(now, delay);
  }

  /** Play a short musical answer over the lowered music. A running one only yields to something bigger. */
  playStinger(key: StingerKey): void {
    const now = this.ctx.currentTime;
    const def = STINGERS[key];
    const running = this.runningStinger(now);
    if (running && def.priority <= STINGERS[running].priority) return;
    this.stinger = { key, until: now + def.seconds };
    const strip = this.ctx.createGain();
    strip.gain.value = STINGER_GAIN;
    strip.connect(this.out);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.45;
    strip.connect(wet).connect(this.send);
    for (const n of def.notes) renderLayers(this.ctx, this.bank, INSTRUMENTS[n.instrument](midiToHz(n.midi), n.length, n.vel), strip, now + 0.03 + n.at, this.rng);
    for (const node of [this.bed, this.bedSend]) {
      node.gain.cancelScheduledValues(now);
      node.gain.setTargetAtTime(DUCKED, now, 0.12);
      node.gain.setTargetAtTime(1, now + def.seconds * 0.7, 0.9);
    }
  }

  runningStinger(now: number): StingerKey | null {
    return this.stinger && now < this.stinger.until ? this.stinger.key : null;
  }

  private createStrips(): Record<MusicLayer, Strip> {
    const strip = (layer: MusicLayer): Strip => {
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.bed);
      const wet = this.ctx.createGain();
      wet.gain.value = LAYER_REVERB[layer];
      gain.connect(wet).connect(this.bedSend);
      return { gain, level: 0 };
    };
    return { explore: strip('explore'), combat: strip('combat'), boss: strip('boss') };
  }

  private playBar(bar: BarPlan): void {
    if (bar.piece !== this.piece || !this.strips) {
      if (this.strips) for (const strip of Object.values(this.strips)) this.fade(strip, 0, bar.start, bar.seconds);
      this.strips = this.createStrips();
      this.piece = bar.piece;
    }
    for (const layer of ['explore', 'combat', 'boss'] as const) {
      // Fighting layers have to be heard at once; the rest swells over the bar.
      const rising = bar.levels[layer] > this.strips[layer].level && layer !== 'explore';
      this.fade(this.strips[layer], bar.levels[layer] * LAYER_GAIN[layer], bar.start, rising ? bar.beat : bar.seconds * 0.9);
    }
    for (const note of bar.notes) {
      // A little human unevenness, except for the drums, which hold the beat.
      const loose = isDrum(note.instrument) || note.beat === 0 ? 0 : this.rng.range(0, 0.018);
      const layers = INSTRUMENTS[note.instrument](midiToHz(note.midi), note.beats * bar.beat, note.vel);
      renderLayers(this.ctx, this.bank, layers, this.strips[note.layer].gain, bar.start + note.beat * bar.beat + loose, this.rng);
    }
  }

  private fade(strip: Strip, to: number, start: number, seconds: number): void {
    const from = strip.level;
    if (from === to) return;
    strip.level = to;
    const curve = new Float32Array(FADE_POINTS);
    for (let i = 0; i < FADE_POINTS; i++) {
      const x = crossFade(i / (FADE_POINTS - 1));
      curve[i] = to > from ? from + (to - from) * x.in : to + (from - to) * x.out;
    }
    strip.gain.gain.cancelScheduledValues(start);
    strip.gain.gain.setValueCurveAtTime(curve, start, seconds);
  }
}
