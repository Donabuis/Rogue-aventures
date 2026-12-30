/** How to Play: the game loop in a few lines and a controls table built from the current bindings. */
import { ACTIONS } from '../../../core/input';
import type { UiContext } from '../context';
import { h, icon } from '../dom';
import { actionLabel, keyLabel } from '../format';
import type { PanelDef } from '../types';
import type { Windows } from '../windows';

const LOOP: Array<[icon: string, color: string, title: string, text: string]> = [
  ['compass', '#7fc8ff', 'Explore', 'The world is endless and grown from a seed. It is split into lands, each with its own biome, level, town, dungeons and a Warden.'],
  ['sword', '#c5ccd8', 'Fight', 'Combat is about timing. Enemies wind up before they strike: read the tell, roll through it, then punish. Abilities and your ultimate sit on the action bar.'],
  ['star', '#ff8b3d', 'Grow', 'Levels, skill points, gear and traversal unlocks such as climbing, the glider, double jump, boat and mounts are permanent and work in every land.'],
  ['pickaxe', '#ecbb4c', 'Dig and build', 'Every block can be broken and placed. Gather materials, craft at stations in towns, and reshape the land to reach what you want.'],
  ['crown', '#b76bff', 'Liberate', 'Clear a land\'s dungeons, defeat its Warden and the land is freed for good, granting a boon that never fades.'],
];

const keys = (codes: readonly string[]): HTMLElement => {
  const cell = h('span', 'ra-keys');
  if (!codes.length) cell.append(h('span', 'ra-key ra-key-none', 'Unbound'));
  for (const code of codes) cell.append(h('span', 'ra-key', keyLabel(code)));
  return cell;
};
const fixed = (...labels: string[]): HTMLElement => h('span', 'ra-keys', ...labels.map((l) => h('span', 'ra-key', l)));

export function helpPanel(ui: UiContext, windows: Windows): PanelDef {
  return {
    id: 'help',
    title: 'How to Play',
    icon: 'book',
    blocking: true,
    menu: true,
    width: 'wide',
    render(container): void {
      const loop = h('div', 'ra-help-loop');
      for (const [id, color, title, text] of LOOP) {
        loop.append(h('div', 'ra-help-step', icon(id, color, 30), h('div', null, h('div', 'ra-help-step-title', title), h('p', 'ra-help-step-text', text))));
      }
      const table = h('div', 'ra-controls');
      const row = (label: string, value: HTMLElement): void => {
        table.append(h('div', 'ra-control', h('span', 'ra-control-label', label), value));
      };
      for (const m of ui.client.input.movementBindings()) row(m.label, keys(m.codes));
      row('Look around', fixed('Mouse'));
      row('Camera distance', fixed('Wheel'));
      for (const action of ACTIONS) row(actionLabel(action), keys(ui.client.input.bindingsFor(action)));
      for (const def of windows.defs()) {
        const codes = windows.hotkeyCodes(def);
        if (codes.length) row(def.title, keys(codes));
      }
      row('Pause / close window', fixed('Esc'));
      container.append(
        h('h3', 'ra-heading', 'The journey'),
        loop,
        h('h3', 'ra-heading', 'Controls'),
        table,
        h('p', 'ra-note', 'Every binding can be changed under Settings, Controls.'),
      );
    },
  };
}
