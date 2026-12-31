import { button, h, icon } from '../../dom';
import { cssColor } from '../../format';
import type { PanelContext, PanelDef } from '../../types';

export const WORD_PANEL = 'warden-word';

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** What a townsperson has to say about the land's Warden. */
export function wordPanel(): PanelDef {
  return {
    id: WORD_PANEL,
    title: 'The Warden',
    icon: 'skull',
    blocking: true,
    render(container: HTMLElement, ctx: PanelContext): void {
      const data = ctx.data ?? {};
      if (text(data.speaker)) ctx.setTitle(text(data.speaker));
      const done = button('I understand', () => ctx.close(), { variant: 'primary' });
      container.append(h('div', 'ra-wd-word',
        icon(text(data.icon) || 'skull', typeof data.color === 'number' ? cssColor(data.color) : undefined, 44),
        h('p', 'ra-wd-quote', text(data.text))), h('div', 'ra-confirm-actions', done));
      done.focus({ preventScroll: true });
    },
  };
}
