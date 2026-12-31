import '../panels/building/building.css';
import type { Client } from '../../app';
import { createBuildLayer } from '../../render/build';
import { chestPanel } from '../panels/building/chest';
import { createBuildHud } from '../panels/building/hud';
import { signPanel } from '../panels/building/sign';
import type { UiApi } from '../types';

/** Digging and building in the client: the outline and preview in the world, the build bar, and the chest and sign windows. */
export function registerBuildingUi(client: Client, ui: UiApi): void {
  ui.registerPanel(chestPanel(client));
  ui.registerPanel(signPanel());
  ui.addMapMarkers(() => {
    const game = client.game;
    const home = game?.player ? game.building.home(game.player) : null;
    return home ? [{ x: home.x, z: home.z, icon: 'home', color: '#ffc27a', label: 'Home' }] : [];
  });
  client.render.addLayer(createBuildLayer());
  // The HUD pieces live outside the UI shell, so a render layer gives them their frame and game callbacks.
  const hud = createBuildHud(client, ui);
  client.render.addLayer({
    name: 'buildHud',
    onGameStart: (game) => hud.start(game),
    onGameEnd: () => hud.stop(),
    update: () => hud.update(),
  });
}
