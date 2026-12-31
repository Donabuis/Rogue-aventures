/** HUD pieces of the places module: progress through a populated place, and the travel channel. */
import type { Game } from '../../../../core/game';
import type { PlaceStatus } from '../../../../sim/places/types';
import type { Client } from '../../../app';
import { classBinding, h, icon, retrigger, setChildren, styleBinding } from '../../dom';
import { POI_ICONS } from '../../minimap';
import type { UiApi } from '../../types';

/** Seconds for which a cleared place stays on screen. */
const CLEARED_SECONDS = 5;
const LAYOUT_SECONDS = 0.5;

export interface PlacesHud {
  bind(game: Game): void;
  unbind(): void;
  /** Called every frame. */
  update(dt: number): void;
}

export function createPlacesHud(client: Client, ui: UiApi): PlacesHud {
  const fill = h('div', 'ra-pl-fill');
  const name = h('div', 'ra-pl-name');
  const count = h('div', 'ra-pl-count');
  const mark = h('div', 'ra-pl-mark');
  const tracker = h('div', 'ra-pl-tracker', mark, h('div', 'ra-pl-trackertext', name, count, h('div', 'ra-pl-bar', fill)));
  tracker.setAttribute('aria-live', 'polite');
  const channelFill = h('div', 'ra-pl-fill');
  const channelText = h('div', 'ra-pl-channeltext');
  const channel = h('div', 'ra-pl-channel', channelText, h('div', 'ra-pl-bar', channelFill));
  const root = h('div', 'ra-pl-hud', tracker, channel);
  root.hidden = true;
  // The page gives every child of #ui pointer events, which would take the clicks meant for the game.
  root.style.pointerEvents = 'none';
  client.uiRoot.append(root);

  const showTracker = classBinding(tracker, 'ra-on');
  const setTop = styleBinding(tracker, 'top');
  let layoutTimer = 0;
  const showChannel = classBinding(channel, 'ra-on');
  let offs: Array<() => void> = [];
  let shown: string | null = null;
  /** Seconds until the notice of a cleared place goes away; 0 while the place is still held. */
  let lingering = 0;

  /** Sit below whatever stands in the same corner: the vitals with their status icons, and the companion's frame. */
  function layout(): void {
    const host = client.uiRoot;
    let bottom = 0;
    for (const above of host.querySelectorAll('.ra-hud-tl, .ra-pet-frame')) bottom = Math.max(bottom, above.getBoundingClientRect().bottom);
    if (bottom > 0) setTop(`${Math.round(bottom - host.getBoundingClientRect().top + 12)}px`);
  }

  function show(status: PlaceStatus | null): void {
    if (!status) {
      if (lingering <= 0) showTracker(false);
      return;
    }
    if (status.poiId !== shown) {
      shown = status.poiId;
      const [id, color] = POI_ICONS[status.type];
      setChildren(mark, icon(id, color, 24));
      name.textContent = status.name;
    }
    count.textContent = status.cleared ? 'Cleared' : `${status.defeated} / ${status.total} defeated`;
    fill.style.width = `${Math.round((status.defeated / status.total) * 100)}%`;
    tracker.classList.toggle('ra-pl-done', status.cleared);
    lingering = status.cleared ? CLEARED_SECONDS : 0;
    if (status.defeated > 0) retrigger(tracker, 'ra-pl-bump');
    showTracker(true);
  }

  return {
    bind(game: Game): void {
      offs = [
        game.events.on('place:tracked', ({ status }) => show(status)),
        game.events.on('place:channel', ({ player, to, seconds, state }) => {
          if (player !== game.player) return;
          showChannel(state === 'started');
          if (state !== 'started') return;
          channelText.textContent = `Travelling to ${game.world.generator.poiDetail(to)?.poi.name ?? 'a waystone'}`;
          channelFill.style.animationDuration = `${seconds}s`;
          retrigger(channelFill, 'ra-pl-run');
        }),
      ];
      show(game.places.tracked());
    },
    unbind(): void {
      for (const off of offs) off();
      offs = [];
      shown = null;
      lingering = 0;
      showTracker(false);
      showChannel(false);
    },
    update(dt: number): void {
      const visible = client.game !== null && client.state === 'playing' && !ui.isBlocking();
      if (root.hidden === visible) root.hidden = !visible;
      layoutTimer -= dt;
      if (visible && layoutTimer <= 0) {
        layoutTimer = LAYOUT_SECONDS;
        layout();
      }
      if (lingering > 0) {
        lingering -= dt;
        if (lingering <= 0) showTracker(false);
      }
    },
  };
}
