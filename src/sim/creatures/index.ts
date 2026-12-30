import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { SpawnApi } from './types';

/** PLACEHOLDER AI: creatures do nothing. The creatures module owns and replaces this file. */
export function createAISystem(_game: Game): System {
  return { name: 'ai', update(): void {} };
}

/** PLACEHOLDER spawner: no creatures. The creatures module owns and replaces this file. */
export function createSpawnSystem(game: Game): System & SpawnApi {
  return {
    name: 'spawner',
    update(): void {},
    spawnCreature: () => null,
    levelAt: (x: number, z: number) => game.world.generator.zoneAt(x, z).level,
    clearCreatures(): void {
      for (const e of game.entities.ofKind('creature')) if (!e.persistent) game.entities.remove(e);
    },
  };
}
