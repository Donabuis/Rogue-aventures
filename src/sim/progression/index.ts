import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import type { ProgressionApi } from './types';

/** PLACEHOLDER progression module. The progression module owns and replaces this file. */
export function createProgressionSystem(_game: Game): System & ProgressionApi {
  return {
    name: 'progression',
    update(): void {},
    addXp: () => {},
    xpToNext: (level: number) => 50 + level * 50,
    canUnlockSkill: () => false,
    unlockSkill: () => false,
    respec: () => {},
    setLoadout: () => false,
    knownAbilities: () => [],
    perk: () => 0,
    grantUnlock(player: Entity, key: string, tier: number): void {
      if (player.player) player.player.unlocks[key] = Math.max(player.player.unlocks[key] ?? 0, tier);
    },
    unlockTier: (player: Entity, key: string) => player.player?.unlocks[key] ?? 0,
    grantBoon: () => false,
    switchClass: () => false,
    refresh: () => {},
    mastery: (player: Entity) => player.player?.level ?? 0,
    setWorldTier: () => false,
  };
}
