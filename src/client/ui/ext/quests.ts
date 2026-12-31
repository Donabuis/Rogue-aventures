import '../panels/quests/quests.css';
import type { Game } from '../../../core/game';
import type { Client } from '../../app';
import { questTab } from '../panels/quests/journal-tab';
import { offersPanel } from '../panels/quests/offers';
import { createTracker } from '../panels/quests/tracker';
import type { UiApi } from '../types';

/** Quests in the interface: the journal tab, the window of offers and the tracker on the HUD. */
export function registerQuestUi(client: Client, ui: UiApi): void {
  const tab = questTab();
  ui.registerPanel(offersPanel());
  ui.registerJournalTab(tab.def);
  const tracker = createTracker(client);

  let bound: Game | null = null;
  function bind(game: Game): void {
    const changed = (pulse: boolean) => (e: { player: unknown }): void => {
      if (e.player !== game.player) return;
      tracker.refresh(pulse);
      tab.refresh();
    };
    game.events.on('quest:accepted', changed(false));
    game.events.on('quest:progress', changed(true));
    game.events.on('quest:ready', changed(true));
    game.events.on('quest:completed', changed(false));
    game.events.on('quest:abandoned', changed(false));
    game.events.on('quest:tracked', changed(true));
    tracker.refresh();
  }

  let last = performance.now();
  const frame = (now: number): void => {
    // The game a client runs changes when a journey is started or left; its event bus dies with it.
    if (client.game !== bound) {
      bound = client.game;
      if (bound) bind(bound);
      else tracker.refresh();
    }
    tracker.update(Math.min(0.1, (now - last) / 1000));
    last = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

