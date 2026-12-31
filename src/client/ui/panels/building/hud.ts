/** Build mode on the HUD: the build bar with key hints, the break ring, sign texts, the sleep fade and a touch button. */
import type { Game } from '../../../../core/game';
import { items } from '../../../../content';
import { B } from '../../../../content/blocks';
import type { CarriedBlock } from '../../../../sim/building/types';
import type { Client } from '../../../app';
import type { UiApi } from '../../types';
import { classBinding, h, icon, styleBinding, textBinding } from '../../dom';
import { keyLabel } from '../../format';
import { type ItemCell, createItemCell } from '../item-view';
import { barWindow } from './bar';

/** Blocks shown at once; the number keys choose among them. */
const BAR_SLOTS = 9;
/** Wheel travel (pixels) for one step through the blocks. */
const WHEEL_STEP = 50;
const RING_STEPS = 48;

export interface BuildHud {
  start(game: Game): void;
  stop(): void;
  update(): void;
}

export function createBuildHud(client: Client, ui: UiApi): BuildHud {
  let game: Game | null = null;
  let unsubs: Array<() => void> = [];
  /** What the bar shows has to be looked up again. */
  let dirty = true;
  let blocks: CarriedBlock[] = [];
  let first = 0;
  let wheel = 0;
  /** The sign whose text is on the plate, '' for none, null when that has to be looked up again. */
  let signAt: string | null = null;

  // --- build bar ----------------------------------------------------------------------------------
  const name = h('span', 'ra-build-name');
  const setName = textBinding(name);
  const cells: ItemCell[] = [];
  const row = h('div', 'ra-build-row');
  const picks: Array<(on: boolean) => void> = [];
  for (let i = 0; i < BAR_SLOTS; i++) {
    const cell = createItemCell('ra-build-cell');
    cell.el.dataset.build = String(i);
    // pointerdown rather than click: a finger on the bar should choose at once.
    cell.el.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      pick(i);
    });
    picks.push(classBinding(cell.el, 'ra-item-selected'));
    cells.push(cell);
    row.append(cell.el);
  }
  const empty = h('div', 'ra-build-empty', 'You carry no blocks yet. Break some, or craft planks and bricks.');
  const more = [h('span', 'ra-build-more', '‹'), h('span', 'ra-build-more', '›')] as const;
  const hints = h('div', 'ra-build-hints');
  const hint = (label: string): ((key: string) => void) => {
    const key = h('span', 'ra-key');
    const el = h('span', 'ra-build-hint', key, label);
    hints.append(el);
    const setKey = textBinding(key);
    return (text) => {
      setKey(text);
      el.hidden = text === '';
    };
  };
  const hintBreak = hint('Break');
  const hintPlace = hint('Place');
  const hintChoose = hint('Choose');
  const hintLeave = hint('Leave');
  const bar = h('div', 'ra-build-bar', h('div', 'ra-build-head', h('span', 'ra-build-badge', icon('hammer', '#2a1505', 15), 'Build mode'), name),
    h('div', 'ra-build-line', more[0], row, empty, more[1]), hints);
  bar.hidden = true;

  // --- the rest ------------------------------------------------------------------------------------
  const ring = h('div', 'ra-build-ring');
  ring.hidden = true;
  const setRing = styleBinding(ring, '--p');
  const plate = h('div', 'ra-build-plate');
  plate.hidden = true;
  const setPlate = textBinding(plate);
  // Sleep covers the whole interface, so it is an element of its own above the rest.
  const night = h('div', 'ra-ui ra-build-night', 'The night passes...');
  night.hidden = true;
  const setNight = styleBinding(night, 'opacity');
  const toggle = h('button', 'ra-build-toggle', icon('hammer', undefined, 24));
  toggle.type = 'button';
  toggle.title = 'Build mode';
  toggle.setAttribute('aria-label', 'Build mode');
  toggle.hidden = true;
  const setToggled = classBinding(toggle, 'ra-on');
  toggle.addEventListener('click', () => {
    toggle.blur();
    const p = game?.player;
    if (game && p && !ui.isBlocking()) game.building.setBuildMode(p, !game.building.isBuildMode(p));
  });

  const root = h('div', 'ra-ui ra-build', bar, ring, plate, toggle);
  // The page gives every child of #ui pointer events; only the bar and the button want them.
  root.style.pointerEvents = 'none';
  root.hidden = true;
  client.uiRoot.append(root, night);

  const shown = (el: HTMLElement, on: boolean): void => {
    if (el.hidden === on) el.hidden = !on;
  };
  const building = (): boolean => {
    const p = game?.player;
    return !!game && !!p && client.state === 'playing' && !ui.isBlocking() && game.building.isBuildMode(p);
  };

  function pick(index: number): void {
    const block = blocks[first + index];
    const p = game?.player;
    if (game && p && block && building()) game.building.select(p, block.key);
  }

  // In build mode the wheel chooses a block instead of zooming the camera; listening early keeps it from the camera.
  const onWheel = (ev: WheelEvent): void => {
    if (ev.target !== client.canvas || !building()) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    wheel += ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaMode === 2 ? ev.deltaY * 300 : ev.deltaY;
    if (Math.abs(wheel) < WHEEL_STEP) return;
    const p = game?.player;
    if (game && p) game.building.cycle(p, Math.sign(wheel));
    wheel = 0;
  };
  globalThis.addEventListener('wheel', onWheel, { passive: false, capture: true });
  client.input.onKey((code) => {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (digit) pick(Number(digit[1]) - 1);
  });

  const boundKey = (action: string, touch: string): string => {
    if (client.input.touchActive) return touch;
    const pad = client.input.gamepadActive ? client.input.gamepadBindingsFor(action)[0] : undefined;
    const code = pad ?? client.input.bindingsFor(action)[0];
    if (code === 'Mouse0') return 'Left click';
    if (code === 'Mouse2') return 'Right click';
    return code ? keyLabel(code) : '';
  };

  function drawBar(g: Game): void {
    const p = g.player;
    if (!p) return;
    blocks = g.building.carriedBlocks(p);
    const key = g.building.selected(p);
    const at = blocks.findIndex((b) => b.key === key);
    first = barWindow(blocks.length, at, first, BAR_SLOTS);
    for (let i = 0; i < BAR_SLOTS; i++) {
      const block = blocks[first + i];
      const cell = cells[i] as ItemCell;
      shown(cell.el, block !== undefined);
      if (block) cell.set(block, false, String(i + 1));
      picks[i]?.(first + i === at);
    }
    shown(row, blocks.length > 0);
    shown(empty, blocks.length === 0);
    more[0].classList.toggle('ra-on', first > 0);
    more[1].classList.toggle('ra-on', first + BAR_SLOTS < blocks.length);
    setName(items.find(key)?.name ?? '');
    hintBreak(boundKey('attack', 'Attack'));
    hintPlace(blocks.length ? boundKey('special', 'Guard') : '');
    hintChoose(blocks.length > 1 ? (client.input.touchActive ? 'Tap' : 'Wheel, 1-9') : '');
    hintLeave(client.input.touchActive ? '' : boundKey('build', ''));
  }

  const markDirty = (): void => {
    dirty = true;
  };

  return {
    start(g: Game): void {
      game = g;
      dirty = true;
      first = 0;
      const on = g.events;
      unsubs = [on.on('inventory:changed', markDirty), on.on('build:selected', markDirty), on.on('build:mode', markDirty)];
    },
    stop(): void {
      for (const off of unsubs) off();
      unsubs = [];
      game = null;
      root.hidden = true;
      night.hidden = true;
    },
    update(): void {
      const g = game;
      const p = g?.player;
      const live = !!g && !!p && client.state === 'playing' && !ui.isBlocking();
      shown(root, live);
      if (!live || !g || !p) {
        // Whatever covered the game may have been the sign window.
        signAt = null;
        shown(night, false);
        return;
      }

      const on = g.building.isBuildMode(p);
      shown(bar, on);
      if (on && dirty) {
        dirty = false;
        drawBar(g);
      }

      const work = g.building.breaking(p);
      shown(ring, work !== null);
      if (work) setRing(String(Math.ceil(work.progress * RING_STEPS) / RING_STEPS));

      const block = g.focus?.block;
      const sign = block?.id === B.SIGN ? `${block.x},${block.y},${block.z}` : '';
      if (sign !== signAt) {
        signAt = sign;
        const text = block && sign ? g.building.signText(block.x, block.y, block.z) : '';
        setPlate(text);
        shown(plate, text !== '');
      }

      const sleep = g.building.sleeping(p);
      shown(night, sleep !== null);
      if (sleep !== null) setNight(String(Math.round(Math.min(1, (0.5 - Math.abs(sleep - 0.5)) * 3) * 50) / 50));

      shown(toggle, client.input.touchActive);
      setToggled(on);
    },
  };
}
