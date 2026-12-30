/** Death screen: a respawn prompt, or the end of the journey for hardcore characters. */
import type { Entity } from '../../core/entity';
import type { Game } from '../../core/game';
import { classes } from '../../content';
import type { UiContext } from './context';
import { button, h, icon } from './dom';
import { titleCase } from './format';

export interface DeathScreen {
  show(game: Game, player: Entity, killer: Entity | null): void;
  hide(): void;
  readonly visible: boolean;
}

export function createDeathScreen(ui: UiContext, onQuitToTitle: () => void): DeathScreen {
  const title = h('h1', 'ra-death-title');
  const cause = h('p', 'ra-death-cause');
  const detail = h('p', 'ra-death-detail');
  const actions = h('div', 'ra-death-actions');
  const el = h('div', 'ra-death', h('div', 'ra-death-box', icon('skull', '#ef5a47', 56, 'ra-death-skull'), title, cause, detail, actions));
  el.hidden = true;
  ui.root.append(el);
  let visible = false;

  return {
    get visible(): boolean {
      return visible;
    },
    show(game: Game, player: Entity, killer: Entity | null): void {
      const pc = player.player;
      const hardcore = pc?.hardcore === true;
      title.textContent = hardcore ? 'The ember goes out' : 'You have fallen';
      cause.textContent = killer && killer !== player ? `Slain by ${killer.name}` : 'The wilds claimed you';
      if (hardcore && pc) {
        const cls = classes.find(pc.classKey)?.name ?? titleCase(pc.classKey);
        detail.textContent = `${pc.name}, level ${pc.level} ${cls}, walked a hardcore journey. It ends here and cannot be continued.`;
        actions.replaceChildren(
          button('Return to title', () => {
            ui.sfx('ui_click');
            onQuitToTitle();
          }, { icon: 'home', variant: 'primary' }),
        );
      } else {
        detail.textContent = 'Your levels, gear and unlocks are safe. You will wake at your last resting place.';
        actions.replaceChildren(
          button('Respawn', () => {
            ui.sfx('ui_click');
            game.combat.respawnPlayer(player);
          }, { icon: 'heart', variant: 'primary' }),
        );
      }
      visible = true;
      el.hidden = false;
      (actions.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
    },
    hide(): void {
      visible = false;
      el.hidden = true;
    },
  };
}
