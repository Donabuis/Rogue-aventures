/** Pieces the conversation and shop windows share. */
import type { Entity } from '../../../../core/entity';
import type { Game } from '../../../../core/game';
import { STANDINGS } from '../../../../sim/npcs/types';
import { h, icon } from '../../dom';

const ROLE_LOOK: Record<string, [icon: string, color: string]> = {
  vendor: ['bag', '#d9a441'], smith: ['hammer', '#e07a4a'], alchemist: ['potion', '#9adf6a'], cook: ['food', '#e8b06a'], trainer: ['star', '#e8c040'],
  questgiver: ['scroll', '#f0d060'], stablemaster: ['paw', '#d08a5a'], guard: ['shield', '#7fb0e8'], villager: ['home', '#c9b48a'], wanderer: ['compass', '#b0c08a'],
};

export function rolePortrait(role: string): HTMLElement {
  const [id, color] = ROLE_LOOK[role] ?? (ROLE_LOOK.villager as [string, string]);
  const el = h('span', 'ra-npc-portrait', icon(id, color));
  el.style.setProperty('--tone', color);
  return el;
}

export interface StandingBar {
  el: HTMLElement;
  update(): void;
}

/** "Known in Brilow Crossing" with progress towards the next rank. */
export function standingBar(game: Game, player: Entity, poiId: string, place: string): StandingBar {
  const label = h('span', 'ra-npc-standing-label');
  const count = h('span', 'ra-npc-standing-count');
  const fill = h('span', 'ra-npc-standing-fill');
  const el = h('div', 'ra-npc-standing', h('div', 'ra-npc-standing-row', icon('heart', '#ff8b3d', 13), label, count), h('div', 'ra-npc-standing-track', fill));
  let shown = '';
  const update = (): void => {
    const s = game.npcs.standing(player, poiId);
    const key = `${s.value}`;
    if (key === shown) return;
    shown = key;
    const from = STANDINGS[s.index]?.at ?? 0;
    label.textContent = `${s.name} in ${place}`;
    count.textContent = s.nextAt === null ? String(s.value) : `${s.value} / ${s.nextAt}`;
    fill.style.width = `${s.nextAt === null ? 100 : Math.round(((s.value - from) / (s.nextAt - from)) * 100)}%`;
  };
  update();
  return { el, update };
}
