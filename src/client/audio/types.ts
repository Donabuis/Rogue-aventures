import type { Vec3 } from '../../core/math';
import type { SfxName } from '../../core/event-types';
import type { Game } from '../../core/game';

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
  play(name: SfxName, opts?: { pos?: Vec3; volume?: number; pitch?: number }): void;
  /** Re-read volume settings. */
  applySettings(): void;
  dispose(): void;
}
