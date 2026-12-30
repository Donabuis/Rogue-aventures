import type { Game } from '../core/game';
import { createPlayerControllerSystem } from './player/controller';
import { createPhysicsSystem } from './physics';
import { createCombatSystem } from './combat';
import { createItemsSystem } from './items';
import { createProgressionSystem } from './progression';
import { createAISystem, createSpawnSystem } from './creatures';
import { createFocusSystem, createTimeSystem, createVitalsSystem, createZoneSystem } from './core-systems';

/**
 * Creates every simulation system in update order and assigns the module APIs on the game.
 * This is the single place where modules are wired together.
 *
 * Order per tick: input -> decisions (AI) -> actions (combat) -> movement -> world reactions -> bookkeeping.
 */
export function installSystems(game: Game): void {
  game.addSystem(createPlayerControllerSystem(game));
  game.addSystem(createAISystem(game));
  game.combat = game.addSystem(createCombatSystem(game));
  game.physics = game.addSystem(createPhysicsSystem(game));
  game.spawner = game.addSystem(createSpawnSystem(game));
  game.items = game.addSystem(createItemsSystem(game));
  game.progression = game.addSystem(createProgressionSystem(game));
  game.addSystem(createVitalsSystem(game));
  game.addSystem(createFocusSystem(game));
  game.addSystem(createZoneSystem(game));
  game.addSystem(createTimeSystem(game));
}
