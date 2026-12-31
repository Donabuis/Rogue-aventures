import type { Vec3 } from '../../core/math';
import type { SfxName } from '../../core/event-types';
import type { Game } from '../../core/game';
import type { StingerKey } from './music/compose';
import type { MusicState } from './music/director';
import type { MoodKey } from './music/styles';
import type { Threat } from './scene';

export interface PlayOptions {
  pos?: Vec3;
  volume?: number;
  pitch?: number;
  /** Who makes the sound (creature key, for example). Voices of one source always share the same pitch. */
  source?: string;
}

/** One requested cue. `played` is false when it was too far away, rate limited, or audio was not running. */
export interface CueLogEntry {
  name: string;
  /** Seconds since the audio module was created. */
  time: number;
  played: boolean;
}

export interface AudioStats {
  /** The AudioContext exists and is running. */
  running: boolean;
  /** Sound effect and ambience one-shot voices sounding now, never more than `maxVoices`. */
  voices: number;
  maxVoices: number;
  music: {
    state: MusicState;
    /** Style of the current or most recent piece ('hearth' in settlements), or null before the first one. */
    mood: MoodKey | null;
    night: boolean;
    /** Bars played since the audio module was created. */
    bars: number;
    /** The short musical answer to a big moment that is playing now, if any. */
    stinger: StingerKey | null;
  };
  /** Target level of every ambience bed that is not silent. */
  ambience: Record<string, number>;
  /** Gains the volume settings (and pausing) ask of the buses right now. */
  buses: { master: number; music: number; effects: number; ambience: number };
  /** The last 50 cue requests, oldest first. */
  cueLog: readonly CueLogEntry[];
}

/** What to render with `renderOffline`: music in a mood, optionally with the ambience and effects on top. */
export interface OfflineRequest {
  seconds: number;
  mood: MoodKey;
  night?: boolean;
  threat?: Threat;
  /** False leaves the music out. */
  music?: boolean;
  /** Also run the ambience of this biome mood. */
  ambience?: boolean;
  cues?: ReadonlyArray<{ name: SfxName; at: number; volume?: number; pitch?: number }>;
  seed?: number;
}

/**
 * Procedural audio (WebAudio synthesis, no audio files). Plays cues from the 'sfx' event, footsteps
 * and ambience from game state, and adaptive music by biome, time of day and combat.
 */
export interface AudioApi {
  /** Create or resume the AudioContext. Must be called from a user gesture at least once. */
  unlock(): void;
  onGameStart(game: Game): void;
  onGameEnd(): void;
  update(dt: number): void;
  play(name: SfxName, opts?: PlayOptions): void;
  /** Re-read volume settings. */
  applySettings(): void;
  dispose(): void;
  /** Diagnostics: a fresh snapshot of what the audio engine is doing. */
  stats(): AudioStats;
  /** Diagnostics: render the engine's full output (all buses and the limiter) faster than real time. */
  renderOffline(request: OfflineRequest): Promise<AudioBuffer>;
}
