import type { Client } from '../../app';
import type { UiApi } from '../types';
import { registerNpcUi } from './npcs';
import { registerQuestUi } from './quests';
import { registerWardenUi } from './wardens';
import { registerPlacesUi } from './places';
import { registerBuildingUi } from './building';
import { registerPetUi } from './pets';

/**
 * UI contributed by gameplay modules. Each module owns one file in this folder (plus its own
 * folder under ../panels/<module>/) and registers its windows, journal tabs and HUD pieces there,
 * so adding a module's interface never means editing the UI shell.
 */
export function installUiExtensions(client: Client, ui: UiApi): void {
  registerNpcUi(client, ui);
  registerQuestUi(client, ui);
  registerWardenUi(client, ui);
  registerPlacesUi(client, ui);
  registerBuildingUi(client, ui);
  registerPetUi(client, ui);
}
