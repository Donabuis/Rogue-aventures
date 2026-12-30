import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { QuestApi } from './types';

/** PLACEHOLDER quests: none. The quests module owns and replaces this file. */
export function createQuestSystem(_game: Game): System & QuestApi {
  return {
    name: 'quests',
    update(): void {},
    active: () => [],
    isCompleted: () => false,
    tracked: () => null,
    track(): void {},
    abandon: () => false,
  };
}
