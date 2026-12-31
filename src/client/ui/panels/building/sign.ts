/** Sign window: read a sign, or write on one of your own. */
import { SIGN_MAX_LENGTH, SIGN_MAX_LINES } from '../../../../sim/building/types';
import { button, h, textBinding } from '../../dom';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote } from '../common';
import { blockData, inReach } from './chest';

export function signPanel(): PanelDef {
  return {
    id: 'sign',
    title: 'Signpost',
    icon: 'flag',
    blocking: true,
    width: 'narrow',
    render(container: HTMLElement, ctx: PanelContext): void {
      const { game } = ctx;
      const p = game?.player;
      const at = blockData(ctx.data);
      if (!game || !p || !at) {
        container.append(emptyNote('There is no sign here.'));
        return;
      }
      const text = game.building.signText(at.x, at.y, at.z);
      if (game.building.editBlocker(p, at.x, at.y, at.z) !== null) {
        container.append(h('div', 'ra-sign', h('div', 'ra-sign-board', text || 'The writing has worn away.')));
        return;
      }
      const field = h('textarea', 'ra-sign-board ra-sign-field');
      field.value = text;
      field.maxLength = SIGN_MAX_LENGTH;
      field.rows = SIGN_MAX_LINES;
      field.placeholder = 'Write something...';
      field.setAttribute('aria-label', 'Sign text');
      field.spellcheck = false;
      const left = h('span', 'ra-note');
      const setLeft = textBinding(left);
      const count = (): void => {
        const lines = field.value.split('\n');
        if (lines.length > SIGN_MAX_LINES) field.value = lines.slice(0, SIGN_MAX_LINES).join('\n');
        setLeft(`${SIGN_MAX_LENGTH - field.value.length} letters left`);
      };
      field.addEventListener('input', count);
      count();
      const save = button('Write it', () => {
        game.building.setSignText(p, at.x, at.y, at.z, field.value);
        ctx.close();
      }, { variant: 'primary' });
      save.dataset.act = 'write';
      container.append(h('div', 'ra-sign', field, h('div', 'ra-sign-foot', left, save)));
      // The window takes the focus once it is up; the field wants it after that.
      setTimeout(() => {
        if (!field.isConnected) return;
        field.focus({ preventScroll: true });
        field.setSelectionRange(field.value.length, field.value.length);
      }, 0);
    },
    update(_dt: number, ctx: PanelContext): void {
      const p = ctx.game?.player;
      const at = blockData(ctx.data);
      if (!p || !at || !inReach(p, at)) ctx.close();
    },
  };
}
