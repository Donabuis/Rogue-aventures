import { wardenInfo } from '../../../../sim/wardens/roster';
import { button, h, icon } from '../../dom';
import { cssColor } from '../../format';
import type { PanelContext, PanelDef } from '../../types';
import { emptyNote } from '../common';
import { difficultyRead } from './read';

export const SUMMON_PANEL = 'warden-summon';

/** Asked at an awake altar: who sleeps here, how dangerous it is, and whether to wake it. */
export function summonPanel(): PanelDef {
  return {
    id: SUMMON_PANEL,
    title: 'Warden Altar',
    icon: 'skull',
    blocking: true,
    render(container: HTMLElement, ctx: PanelContext): void {
      const game = ctx.game;
      const zoneId = typeof ctx.data?.zoneId === 'string' ? ctx.data.zoneId : '';
      const view = game?.wardens.preview(zoneId);
      const info = view && wardenInfo(view.wardenKey);
      if (!game || !view || !info) {
        container.append(emptyNote('The altar is silent.'));
        return;
      }
      const level = game.player?.player?.level ?? 1;
      const read = difficultyRead(view.level, level);
      const color = cssColor(info.color);
      const levels = h('div', 'ra-wd-levels',
        h('div', 'ra-wd-level', h('span', 'ra-wd-levelcap', 'Warden'), h('span', 'ra-wd-levelnum ra-tone', String(view.level))),
        h('div', 'ra-wd-read', h('span', 'ra-wd-readlabel ra-tone', read.label), h('span', 'ra-note', read.text)),
        h('div', 'ra-wd-level', h('span', 'ra-wd-levelcap', 'You'), h('span', 'ra-wd-levelnum', String(level))));
      levels.style.setProperty('--tone', `var(--ra-tone-${read.tone})`);
      const wake = button(view.echo ? 'Call the echo' : 'Wake the Warden', () => {
        ctx.close();
        game.wardens.summon(zoneId);
      }, { icon: 'skull', variant: 'primary', className: 'ra-wd-wake' });
      const portrait = h('div', 'ra-wd-portrait ra-frame', icon(info.icon, color, 72));
      portrait.style.setProperty('--glow', color);
      container.append(h('div', 'ra-wd-summon',
        h('div', 'ra-wd-hero', portrait,
          h('div', 'ra-wd-herotext',
            h('div', 'ra-wd-name', view.echo ? `Echo of ${view.name}` : view.name),
            h('div', 'ra-wd-title', view.title),
            h('p', 'ra-note', view.description))),
        levels,
        h('p', 'ra-note', view.echo
          ? 'The land is already free. The echo hits harder than the Warden did, and leaves loot and a boon behind.'
          : 'Its defeat frees this land for good. If you fall or leave the ring, it returns to its altar and you may try again.'),
        h('div', 'ra-confirm-actions', button('Not yet', () => ctx.close()), wake)));
      wake.focus({ preventScroll: true });
    },
  };
}
