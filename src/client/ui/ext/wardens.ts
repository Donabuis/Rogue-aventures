import type { Client } from '../../app';
import type { UiApi } from '../types';
import '../panels/wardens/wardens.css';
import { BOON_PANEL, boonPanel } from '../panels/wardens/boon';
import { wardenJournal } from '../panels/wardens/journal';
import { summonPanel } from '../panels/wardens/summon';
import { wordPanel } from '../panels/wardens/word';

/** How often to look for a boon waiting to be chosen, and how long the victory may be enjoyed first. */
const POLL_MS = 250;
const SAVOUR_MS = 2600;
/** Keys that still work in the boon window besides 1 to 3: moving between the cards and picking one. */
const CARD_KEYS = ['Tab', 'Enter', 'Space', 'NumpadEnter'];

/** The wardens' windows: summoning, boon choice, the elder's word, and the journal tab. */
export function registerWardenUi(client: Client, ui: UiApi): void {
  ui.registerPanel(summonPanel());
  ui.registerPanel(boonPanel());
  ui.registerPanel(wordPanel());
  ui.registerJournalTab(wardenJournal);

  // An offer survives saving, dying and anything else that closes windows, so it is polled rather than tied to an event.
  let waitingSince = 0;
  setInterval(() => {
    const game = client.game;
    const offer = game && client.state === 'playing' ? game.wardens.pendingBoon() : null;
    if (!offer) {
      waitingSince = 0;
      return;
    }
    if (waitingSince === 0) waitingSince = performance.now();
    if (performance.now() - waitingSince < SAVOUR_MS || ui.isBlocking() || (game?.player?.vitals?.hp ?? 0) <= 0) return;
    ui.openPanel(BOON_PANEL);
  }, POLL_MS);

  // The choice cannot be put off: Escape and the window hotkeys are swallowed before the shell sees them.
  window.addEventListener('keydown', (ev) => {
    if (!ui.isOpen(BOON_PANEL) || CARD_KEYS.includes(ev.code)) return;
    ev.stopImmediatePropagation();
    const pick = /^(?:Digit|Numpad)([1-3])$/.exec(ev.code)?.[1];
    if (pick && !ev.repeat) client.uiRoot.querySelectorAll<HTMLButtonElement>('.ra-wd-boon')[Number(pick) - 1]?.click();
  }, true);
}
