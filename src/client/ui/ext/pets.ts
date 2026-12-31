import type { Client } from '../../app';
import { installPetHud } from '../panels/pets/hud';
import '../panels/pets/pets.css';
import { companionsPanel, companionsTab } from '../panels/pets/window';
import type { UiApi } from '../types';

/** Companions: the window opened at a roost or by holding the pet button, the journal tab and the HUD pieces. */
export function registerPetUi(client: Client, ui: UiApi): void {
  ui.registerPanel(companionsPanel(client));
  ui.registerJournalTab(companionsTab);
  installPetHud(client);
}
