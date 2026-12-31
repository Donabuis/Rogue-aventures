import type { Game } from '../../../core/game';
import type { Client } from '../../app';
import { createPlacesHud } from '../panels/places/hud';
import { inscriptionsTab, readingPanel } from '../panels/places/inscriptions';
import { travelPanel } from '../panels/places/travel';
import '../panels/places/places.css';
import type { UiApi } from '../types';

/** Windows, journal tab, map action and HUD notices for waystones, rune stones and populated places. */
export function registerPlacesUi(client: Client, ui: UiApi): void {
  ui.registerPanel(travelPanel());
  ui.registerPanel(readingPanel());
  ui.registerJournalTab(inscriptionsTab);
  // Travel starts at a waystone: the map offers it only while the player stands at one.
  ui.setMapAction(
    (poi) => {
      const game = client.game;
      const player = game?.player;
      if (!game || !player || !game.places.isAttuned(player, poi.id)) return null;
      const here = game.places.waystoneAt(player);
      return here && here.id !== poi.id ? 'Travel here' : null;
    },
    (poi) => {
      const game = client.game;
      if (!game?.player) return;
      ui.closePanel('map');
      game.places.beginTravel(game.player, poi.id);
    },
  );

  const hud = createPlacesHud(client, ui);
  let bound: Game | null = null;
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (client.game !== bound) {
      if (bound) hud.unbind();
      bound = client.game;
      if (bound) hud.bind(bound);
    }
    hud.update(dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
