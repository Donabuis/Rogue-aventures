import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { WardenApi } from './types';

/** PLACEHOLDER wardens: no bosses, nothing can be liberated. The wardens module owns and replaces this file. */
export function createWardenSystem(game: Game): System & WardenApi {
  return {
    name: 'wardens',
    update(): void {},
    isLiberated: (zoneId: string) => !!game.player?.player?.liberated[zoneId],
    liberatedCount: () => Object.keys(game.player?.player?.liberated ?? {}).length,
    wardenOf: () => '',
    activeWarden: () => undefined,
  };
}
