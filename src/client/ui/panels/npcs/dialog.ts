/** Conversation window: who is speaking, what they say, and the answers as large buttons (also on keys 1 to 9). */
import type { Client } from '../../../app';
import type { Conversation } from '../../../../sim/npcs/types';
import { h, icon } from '../../dom';
import type { PanelContext, PanelDef, UiApi } from '../../types';
import { rolePortrait, standingBar } from './parts';

export function dialogPanel(client: Client, ui: UiApi): PanelDef {
  let subs: Array<() => void> = [];
  /** Context of the window as last built: talking to someone else while it is open builds it anew. */
  let shown: PanelContext | null = null;

  function choose(ctx: PanelContext, id: string): void {
    const game = ctx.game;
    if (!game) return;
    game.events.emit('sfx', { name: 'ui_click' });
    game.npcs.choose(id);
  }

  function options(ctx: PanelContext, talk: Conversation): HTMLElement {
    const list = h('div', 'ra-npc-options');
    talk.options.forEach((o, i) => {
      const b = h('button', 'ra-btn ra-npc-option', h('span', 'ra-npc-option-icon', icon(o.icon ?? 'arrow', o.disabled ? '#857d6b' : '#ffc27a')),
        h('span', 'ra-npc-option-text', h('span', 'ra-npc-option-label', o.label), o.disabled ? h('span', 'ra-npc-option-why', o.disabled) : null),
        i < 9 ? h('span', 'ra-npc-option-key', String(i + 1)) : null);
      b.type = 'button';
      b.dataset.option = o.id;
      b.disabled = !!o.disabled;
      b.addEventListener('click', () => choose(ctx, o.id));
      list.append(b);
    });
    return list;
  }

  return {
    id: 'dialog',
    title: 'Conversation',
    icon: 'info',
    blocking: true,
    onOpen(ctx): void {
      const game = ctx.game;
      if (!game) return;
      subs = [
        game.events.on('npc:dialog', ({ conversation }) => {
          if (conversation) shown?.rerender();
          else ui.closePanel('dialog');
        }),
        client.input.onKey((code) => {
          const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
          const option = digit ? game.npcs.conversation()?.options[Number(digit[1]) - 1] : undefined;
          if (option && !option.disabled) choose(ctx, option.id);
        }),
      ];
    },
    render(container, ctx): void {
      shown = ctx;
      const game = ctx.game;
      const player = game?.player;
      const talk = game?.npcs.conversation();
      if (!game || !player || !talk) {
        container.append(h('p', 'ra-note ra-center ra-empty', 'There is nobody here to talk to.'));
        return;
      }
      ctx.setTitle(talk.name);
      const text = h('p', 'ra-npc-text', talk.text);
      text.setAttribute('aria-live', 'polite');
      container.append(h('div', 'ra-npc-dialog',
        h('div', 'ra-npc-speaker', rolePortrait(talk.role), h('div', 'ra-npc-who', h('div', 'ra-npc-title', `${talk.title} of ${talk.place}`), standingBar(game, player, talk.poiId, talk.place).el)),
        text, options(ctx, talk)));
    },
    onClose(): void {
      for (const off of subs) off();
      subs = [];
      shown = null;
      client.game?.npcs.endConversation();
    },
  };
}
