import { clamp01, smoothstep } from '../../core/math';
import { SEA_LEVEL } from '../../core/constants';
import type { WeatherKind } from '../render/atmosphere/types';
import { type MoodKey, isMood } from './music/styles';

export type Threat = 'none' | 'combat' | 'boss';

/** Everything about the player's surroundings that ambience and music react to. */
export interface Scene {
  /** BiomeDef.mood of the land the listener is in. */
  biomeMood: string;
  night: boolean;
  settlement: boolean;
  threat: Threat;
  weather: WeatherKind;
  /** 0..1 */
  weatherIntensity: number;
  /** Strength of the wind, about 0.35 on a clear day and 1.5 in a storm. */
  wind: number;
  /** Listener height above sea level in blocks. */
  altitude: number;
  /** 0 in the open .. 1 deep below the surface. */
  underground: number;
  underwater: boolean;
  /** 0..1 how much open water is around. */
  water: number;
}

export const createScene = (): Scene => ({
  biomeMood: 'meadow', night: false, settlement: false, threat: 'none', weather: 'clear', weatherIntensity: 0, wind: 0.35, altitude: 4, underground: 0,
  underwater: false, water: 0,
});

/** How far below the surface of its column the listener has to be to count as underground. */
export const undergroundness = (surfaceY: number, cameraY: number): number => smoothstep(3, 9, surfaceY - cameraY);

/** From the share of nearby columns that are open water and the height above the sea. */
export const waterNearness = (share: number, cameraY: number): number =>
  clamp01(share * 1.6) * (1 - smoothstep(10, 34, Math.abs(cameraY - SEA_LEVEL)));

export interface MusicChoice {
  mood: MoodKey;
  night: boolean;
  threat: Threat;
}

/** Which music fits: caves over settlements over the land's own mood. Threat only adds the fighting layers. */
export function chooseMusic(scene: Scene): MusicChoice {
  const night = scene.night && scene.underground < 0.5;
  if (scene.underground >= 0.5) return { mood: 'deep', night, threat: scene.threat };
  if (scene.settlement) return { mood: 'hearth', night, threat: scene.threat };
  return { mood: isMood(scene.biomeMood) ? scene.biomeMood : 'meadow', night, threat: scene.threat };
}

/** The fight is over this many seconds after the last sign of an engaged enemy. */
export const THREAT_HOLD_SECONDS = 4;

/** Smooths the raw threat reading: rises at once, falls only after it has stayed lower for a few seconds. */
export class ThreatMeter {
  level: Threat = 'none';
  private calm = 0;

  update(raw: Threat, dt: number): Threat {
    if (RANK[raw] >= RANK[this.level]) {
      this.level = raw;
      this.calm = 0;
    } else {
      this.calm += dt;
      if (this.calm >= THREAT_HOLD_SECONDS) {
        this.level = raw;
        this.calm = 0;
      }
    }
    return this.level;
  }

  reset(): void {
    this.level = 'none';
    this.calm = 0;
  }
}
const RANK: Record<Threat, number> = { none: 0, combat: 1, boss: 2 };
