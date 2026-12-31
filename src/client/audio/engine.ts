import { Rng, hash2 } from '../../core/rng';
import { Ambience, type CritterDef } from './ambience';
import { type BusLevels, type Mixer, createMixer } from './bus';
import { FAR_DISTANCE, airCutoff } from './maths';
import { MusicPlayer } from './music/player';
import { type Scene, chooseMusic } from './scene';
import { type SfxRecipe, buildCue } from './sfx';
import { type Layer } from './spec';
import { type NoiseBank, createNoiseBank, renderLayers } from './synth';
import { MAX_VOICES, VoicePool } from './voices';

/** Where a sound is relative to the listener. */
export interface Placement {
  gain: number;
  pan: number;
  distance: number;
}
export const CENTRED: Placement = { gain: 1, pan: 0, distance: 0 };

interface VoiceHandle {
  amp: GainNode;
  /** Interface voices survive a pause. */
  ui: boolean;
}

const RELEASE_SECONDS = 0.03;
/** Echo outdoors and deep underground. */
const ECHO_OPEN = 0.8;
const ECHO_CAVE = 1.9;

/**
 * Everything that makes sound for one AudioContext: mixer, effect voices, ambience and music. It
 * knows nothing about the game, so the same code runs live and in an OfflineAudioContext.
 */
export class AudioEngine {
  readonly mixer: Mixer;
  readonly music: MusicPlayer;
  readonly ambience: Ambience;
  readonly voices = new VoicePool<VoiceHandle>(MAX_VOICES, (handle) => this.release(handle));
  private readonly bank: NoiseBank;
  private readonly rng: Rng;

  constructor(readonly ctx: BaseAudioContext, seed: number) {
    this.rng = new Rng(hash2(seed, 11, 0x5f));
    this.bank = createNoiseBank(ctx, this.rng);
    this.mixer = createMixer(ctx, this.rng);
    this.music = new MusicPlayer(ctx, this.bank, this.rng, this.mixer.music, this.mixer.musicSend, seed);
    this.ambience = new Ambience(ctx, this.bank, this.rng, this.mixer.ambience, (def, at) => this.playCritter(def, at));
  }

  setLevels(levels: BusLevels, seconds: number): void {
    this.mixer.setLevels(levels, seconds);
  }

  /** Follow the surroundings. `scene` null is the silence of a loading screen. */
  update(scene: Scene | null, dt: number, music: boolean): void {
    const now = this.ctx.currentTime;
    this.voices.sweep(now);
    this.ambience.update(scene, now, dt);
    if (!scene) return;
    this.mixer.setSpace(scene.underwater, ECHO_OPEN + (ECHO_CAVE - ECHO_OPEN) * scene.underground);
    if (music) this.music.advance(now, chooseMusic(scene));
  }

  /** Play a cue. False when it is inaudible or every voice is busy with something louder. */
  playCue(recipe: SfxRecipe, volume: number, pitch: number, place: Placement, when = this.ctx.currentTime): boolean {
    const gain = recipe.gain * volume * place.gain;
    if (gain < 0.004) return false;
    return this.start(buildCue(recipe, pitch, this.rng), gain, recipe.reverb, place, when, recipe.ui ? this.mixer.ui : this.mixer.world, recipe.ui === true);
  }

  /** Stop the effects of the game world, for a pause. */
  stopWorldVoices(): void {
    const { voices } = this.voices;
    for (let i = voices.length - 1; i >= 0; i--) {
      if (voices[i].handle.ui) continue;
      this.release(voices[i].handle);
      voices.splice(i, 1);
    }
  }

  private playCritter(def: CritterDef, at: number): void {
    const place = { gain: this.rng.range(0.35, 1), pan: this.rng.range(-0.75, 0.75), distance: this.rng.range(4, FAR_DISTANCE * 0.7) };
    this.start(def.build(this.rng), def.gain * place.gain, def.reverb, place, at, this.mixer.ambience, false);
  }

  private start(layers: Layer[], gain: number, reverb: number, place: Placement, when: number, bus: AudioNode, ui: boolean): boolean {
    const { ctx } = this;
    if (!this.voices.reserve(gain, ctx.currentTime)) return false;
    const amp = ctx.createGain();
    amp.gain.value = gain;
    const end = renderLayers(ctx, this.bank, layers, amp, when, this.rng);
    let node: AudioNode = amp;
    if (place.distance > 12) {
      const air = ctx.createBiquadFilter();
      air.type = 'lowpass';
      air.Q.value = 0.4;
      air.frequency.value = airCutoff(place.distance);
      node = node.connect(air);
    }
    if (reverb > 0) {
      const send = ctx.createGain();
      // Far sounds lose their direct part faster than their echo.
      send.gain.value = reverb * (1 + place.distance / FAR_DISTANCE);
      node.connect(send).connect(this.mixer.effectsSend);
    }
    if (place.pan !== 0) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = place.pan;
      node = node.connect(pan);
    }
    node.connect(bus);
    this.voices.add(gain, when, end, { amp, ui });
    return true;
  }

  private release(handle: VoiceHandle): void {
    const now = this.ctx.currentTime;
    handle.amp.gain.setTargetAtTime(0, now, RELEASE_SECONDS / 3);
    // The sources stop by themselves; cutting the voice loose lets the graph drop them early.
    if (this.ctx instanceof AudioContext) globalThis.setTimeout(() => handle.amp.disconnect(), RELEASE_SECONDS * 2000);
  }
}
