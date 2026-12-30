import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { PlacesApi } from './types';

/** PLACEHOLDER places: points of interest stay empty. The places module owns and replaces this file. */
export function createPlacesSystem(_game: Game): System & PlacesApi {
  return {
    name: 'places',
    update(): void {},
    isCleared: () => false,
    isAttuned: () => false,
    travelTargets: () => [],
    travelBlocker: () => 'Travel is not available yet.',
    travel: () => false,
  };
}
