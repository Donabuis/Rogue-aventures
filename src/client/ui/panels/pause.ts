/** Pause menu. Opening it freezes the simulation (PanelDef.pauses). */
import type { UiContext } from '../context';
import { button, h } from '../dom';
import type { PanelDef } from '../types';

export function pausePanel(ui: UiContext, quitToTitle: () => void): PanelDef {
  const click = (fn: () => void) => (): void => {
    ui.sfx('ui_click');
    fn();
  };
  return {
    id: 'pause',
    title: 'Paused',
    icon: 'pause',
    blocking: true,
    pauses: true,
    width: 'narrow',
    render(container, ctx): void {
      const player = ctx.game?.player?.player;
      let confirmQuit = false;
      const quit = button('Quit to Title', () => {
        ui.sfx('ui_click');
        if (!confirmQuit) {
          confirmQuit = true;
          quit.classList.add('ra-btn-danger');
          (quit.querySelector('.ra-btn-label') as HTMLElement).textContent = 'Save and quit?';
          return;
        }
        quitToTitle();
      }, { icon: 'home' });
      container.append(
        h('div', 'ra-menu',
          player ? h('p', 'ra-note ra-center', `${player.name}, level ${player.level}. The world waits while you rest.`) : null,
          button('Resume', click(() => ctx.close()), { icon: 'play', variant: 'primary' }),
          button('Save Journey', click(() => ctx.game?.events.emit('game:saveRequest', {})), { icon: 'check' }),
          button('Journeys', click(() => ui.api.openPanel('journeys')), { icon: 'book' }),
          button('Settings', click(() => ui.api.openPanel('settings')), { icon: 'gear' }),
          button('How to Play', click(() => ui.api.openPanel('help')), { icon: 'book' }),
          quit),
      );
    },
  };
}
