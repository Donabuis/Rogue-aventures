import { Rng, hash2 } from '../../core/rng';
import { Ambience, type CritterDef } from './ambience';
import { type BusLevels, type Mixer, createMixer } from './bus';
import { FAR_DISTANCE, airCutoff } from './maths';
import { MusicPlayer } from './music/player';
import { type MusicChoice, type Scene, chooseMusic } from './scene';
import { type SfxRecipe, buildCue } from './sfx';
import type { Layer } from './spec';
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
  readonly voices = new VoicePool<VoiceHandle>(MAX_VOICES, (handle, now) => this.release(handle, now));
  private readonly bank: NoiseBank;
  private readonly rng: Rng;
  private choice: MusicChoice | null = null;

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

  /**
   * Follow the surroundings (null is the silence of a loading screen). Call a few times per second;
   * `dt` is the time since the last call, during which ambience one-shots may start.
   */
  follow(scene: Scene | null, now: number, dt: number): void {
    this.ambience.update(scene, now, dt);
    if (scene) this.mixer.setSpace(scene.underwater, ECHO_OPEN + (ECHO_CAVE - ECHO_OPEN) * scene.underground);
    this.choice = scene ? chooseMusic(scene) : null;
  }

  /** Schedule the music that is due. Call every frame. */
  advance(now: number): void {
    this.voices.sweep(now);
    if (this.choice) this.music.advance(now, this.choice);
  }

  /** Play a cue. False when it is inaudible or every voice is busy with something louder. */
  playCue(recipe: SfxRecipe, volume: number, pitch: number, place: Placement, when = this.ctx.currentTime): boolean {
    const gain = recipe.gain * volume * place.gain;
    if (gain < 0.004) return false;
    return this.start(buildCue(recipe, pitch, this.rng), gain, recipe.reverb, place, when, recipe.ui ? this.mixer.ui : this.mixer.world, recipe.ui === true);
  }

  /** Stop the effects of the game world, for a pause. */
  stopWorldVoices(): void {
    this.voices.stop((handle) => !handle.ui, this.ctx.currentTime);
  }

  private playCritter(def: CritterDef, at: number): void {
    const place = { gain: this.rng.range(0.35, 1), pan: this.rng.range(-0.75, 0.75), distance: this.rng.range(4, FAR_DISTANCE * 0.7) };
    this.start(def.build(this.rng), def.gain * place.gain, def.reverb, place, at, this.mixer.ambience, false);
  }

  private start(layers: Layer[], gain: number, reverb: number, place: Placement, when: number, bus: AudioNode, ui: boolean): boolean {
    const { ctx } = this;
    if (!this.voices.reserve(gain, when)) return false;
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

  private release(handle: VoiceHandle, now: number): void {
    handle.amp.gain.setTargetAtTime(0, now, RELEASE_SECONDS / 3);
  }
}
