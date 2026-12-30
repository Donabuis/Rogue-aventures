import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { BuildingApi } from './types';

/** PLACEHOLDER building: the world cannot be edited by play. The building module owns and replaces this file. */
export function createBuildingSystem(_game: Game): System & BuildingApi {
  return {
    name: 'building',
    update(): void {},
    isBuildMode: (player: Entity) => !!player.player?.flags.buildMode,
    setBuildMode(): void {},
    editBlocker: () => 'Building is not available yet.',
    breaking: () => null,
    selected: () => null,
    container: () => null,
  };
}
