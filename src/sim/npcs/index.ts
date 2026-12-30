import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { NpcApi } from './types';

/** PLACEHOLDER townsfolk: no NPCs. The townlife module owns and replaces this file. */
export function createNpcSystem(_game: Game): System & NpcApi {
  return {
    name: 'npcs',
    update(): void {},
    addDialogProvider: () => () => {},
    find: () => undefined,
    nameOf: (npcId: string) => npcId,
    idsAt: () => [],
    reputation: () => 0,
    addReputation(): void {},
  };
}
