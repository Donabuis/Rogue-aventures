import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { PetsApi } from './types';

/** PLACEHOLDER companions: nothing can be tamed. The pets module owns and replaces this file. */
export function createPetSystem(_game: Game): System & PetsApi {
  return {
    name: 'pets',
    update(): void {},
    pets: () => [],
    active: () => null,
    call: () => false,
    dismiss(): void {},
    order(): void {},
    tameProgress: () => 0,
    isMounted: () => false,
    toggleMount: () => false,
    rename(): void {},
    release: () => false,
  };
}
