import type { Game } from '../../core/game';
import type { System } from '../../core/system';
import { createFixtures } from './fixtures';
import { createRunes } from './lore';
import { type PopulationsSave, createPopulations } from './populations';
import { createPlacesContext } from './shared';
import { createTravel } from './travel';
import type { LoreEntry, PlacesApi } from './types';

interface PlacesSave extends PopulationsSave {
  lore: LoreEntry[];
}

/**
 * Points of interest come alive here: creatures at their markers (populations.ts), waystones
 * (travel.ts), shrines, dungeon keys and sealed doors (fixtures.ts) and rune stones (lore.ts).
 *
 * What belongs to the character (attunements, keys, shrine days) is kept in `player.player.flags`,
 * permanently cleared places in `game.flags`; the rest is this system's save data.
 */
export function createPlacesSystem(game: Game): System & PlacesApi {
  const ctx = createPlacesContext(game);
  const populations = createPopulations(ctx);
  const travel = createTravel(ctx);
  const fixtures = createFixtures(ctx);
  const runes = createRunes(ctx);

  return {
    name: 'places',
    update(dt: number): void {
      populations.update(dt);
      travel.update(dt);
    },
    save: (): PlacesSave => ({ ...populations.save(), lore: runes.save() }),
    load(data: unknown): void {
      const saved = (data ?? {}) as Partial<PlacesSave>;
      populations.load(saved);
      runes.load(saved.lore);
      travel.reset();
    },
    dispose(): void {
      populations.dispose();
      travel.dispose();
      fixtures.dispose();
      runes.dispose();
    },
    isCleared: populations.isCleared,
    tracked: populations.tracked,
    status: populations.status,
    isAttuned: travel.isAttuned,
    travelTargets: travel.travelTargets,
    travelBlocker: travel.travelBlocker,
    travel: travel.travel,
    beginTravel: travel.beginTravel,
    channel: travel.channel,
    waystoneAt: travel.waystoneAt,
    hasKey: fixtures.hasKey,
    blessingAt: fixtures.blessingAt,
    inscriptionAt: runes.inscriptionAt,
    lore: runes.lore,
    loreTotal: runes.loreTotal,
  };
}
