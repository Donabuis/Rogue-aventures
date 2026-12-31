/**
 * The HUD tracker: the followed quest, its objectives and the way there, under the minimap. The text is
 * rebuilt on quest events only; the way is refreshed a few times a second and written when it changed.
 */
import type { Game } from '../../../../core/game';
import type { QuestInstance } from '../../../../sim/quests/types';
import type { Client } from '../../../app';
import { classBinding, h, icon, retrigger, setChildren, styleBinding, textBinding } from '../../dom';
import { KIND_LOOK, countText, hintText, objectiveLine } from './card';
import { arrowAngle, describeWay, questTarget, turnInLine } from './guide';

const WAY_SECONDS = 0.2;
const LAYOUT_SECONDS = 0.5;
/** CSS pixels: a screen lower than this is a phone. */
const SHORT_SCREEN = 480;

export interface Tracker {
  /** Draw the followed quest again. `pulse` draws the eye to it. */
  refresh(pulse?: boolean): void;
  update(dt: number): void;
}

export function createTracker(client: Client): Tracker {
  const host = client.uiRoot;
  const title = h('span', 'qt-tr-title');
  const kindIcon = h('span', 'qt-tr-icon');
  const objectives = h('div', 'qt-objs');
  const arrow = h('span', 'qt-arrow');
  const wayText = h('span', 'qt-way-text');
  const way = h('div', 'qt-way', arrow, wayText);
  const hint = h('div', 'qt-tr-hint');
  const el = h('aside', 'qt-tracker', h('div', 'qt-tr-head', kindIcon, title), objectives, way, hint);
  el.setAttribute('aria-label', 'Tracked quest');
  el.hidden = true;
  const layer = h('div', 'ra-ui qt-layer', el);
  layer.style.pointerEvents = 'none';
  host.append(layer);

  const setWay = textBinding(wayText);
  const setTurn = styleBinding(arrow, 'transform');
  const setTop = styleBinding(el, 'top');
  const setRight = styleBinding(el, 'right');
  const setShort = classBinding(el, 'qt-short');
  const setBelow = styleBinding(host, '--ra-toast-top');
  let quest: QuestInstance | null = null;
  let game: Game | null = null;
  let visible = false;
  let wayTimer = 0;
  let layoutTimer = 0;

  function refresh(pulse = false): void {
    game = client.game;
    const player = game?.player;
    quest = game && player ? game.quests.tracked(player) : null;
    wayTimer = layoutTimer = 0;
    if (!quest) return;
    const [iconId, color] = KIND_LOOK[quest.kind];
    setChildren(kindIcon, icon(iconId, color, 16));
    title.textContent = quest.title;
    setChildren(objectives,
      ...quest.objectives.map((o) => objectiveLine(o.label, o.progress >= o.goal, countText(o))),
      quest.ready ? objectiveLine(turnInLine(quest), false) : null);
    // The story teaches the game as it goes, so its hints belong on screen.
    hint.hidden = quest.kind !== 'main' || !quest.hint || quest.ready;
    hint.textContent = hint.hidden || !quest.hint ? '' : hintText(client, quest.hint);
    if (pulse) retrigger(el, 'qt-pulse');
  }

  function updateWay(): void {
    const player = game?.player;
    const target = quest && questTarget(quest);
    way.hidden = !target || !player;
    if (!target || !player) return;
    setWay(describeWay(player.pos, target));
    setTurn(`rotate(${arrowAngle(player.pos, target, client.input.yaw)}deg)`);
  }

  /**
   * Sit below the minimap block and, on narrow screens, below the compass that shares the space. On a phone held
   * sideways the thumb buttons are there: sit beside the minimap instead.
   */
  function layout(): void {
    const frame = host.getBoundingClientRect();
    const map = host.querySelector('.ra-mapwrap')?.getBoundingClientRect();
    const beside = map !== undefined && client.input.touchActive && frame.height < SHORT_SCREEN && frame.width > frame.height;
    const gap = 12 * (Number.parseFloat(host.style.getPropertyValue('--u')) || 1);
    setRight(beside ? `${Math.round(frame.right - map.left + gap)}px` : '');
    setShort(beside);
    let bottom = beside || !map ? frame.top : map.bottom;
    const mine = el.getBoundingClientRect();
    const centre = host.querySelector('.ra-hud-tc')?.getBoundingClientRect();
    if (centre && centre.right > mine.left && centre.bottom > bottom) bottom = centre.bottom;
    const top = Math.round(bottom - frame.top + gap);
    setTop(`${top}px`);
    setBelow(`${Math.round((beside ? map.bottom - frame.top : top + mine.height) + gap)}px`);
  }

  return {
    refresh,
    update(dt: number): void {
      const show = quest !== null && client.game === game && client.state === 'playing' && !client.ui.isBlocking();
      if (show !== visible) {
        visible = show;
        el.hidden = !show;
        // Notices use the same corner: they line up below the tracker while it is there.
        if (!show) setBelow('');
        wayTimer = layoutTimer = 0;
      }
      if (!show) return;
      wayTimer -= dt;
      if (wayTimer <= 0) {
        wayTimer = WAY_SECONDS;
        updateWay();
      }
      layoutTimer -= dt;
      if (layoutTimer <= 0) {
        layoutTimer = LAYOUT_SECONDS;
        layout();
      }
    },
  };
}
