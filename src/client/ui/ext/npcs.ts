import type { Client } from '../../app';
import type { UiApi } from '../types';
import '../panels/npcs/npcs.css';
import { dialogPanel } from '../panels/npcs/dialog';
import { shopPanel } from '../panels/npcs/shop';

/** Windows of the townsfolk: conversations and shops. Both are opened by the simulation through 'ui:open'. */
export function registerNpcUi(client: Client, ui: UiApi): void {
  ui.registerPanel(dialogPanel(client, ui));
  ui.registerPanel(shopPanel());
}
