/**
 * The "Journeys" window: export a journey to a file, import one, and remember fallen hardcore
 * heroes. It is registered with the window manager as panel 'journeys' and may be opened on the
 * title screen and during play.
 */
import { classes } from '../../content';
import type { PanelDef } from '../ui/types';
import { MAX_SLOTS } from './store';
import type { FallenHero, SaveMeta, StorageInfo } from './types';

export const JOURNEYS_PANEL = 'journeys';

export interface JourneysSource {
  list(): SaveMeta[];
  fallen(): FallenHero[];
  info(): StorageInfo;
  exportSlot(slot: string): Promise<boolean>;
  importFromPicker(): Promise<SaveMeta | null>;
}

export interface JourneysPanel {
  def: PanelDef;
  /** Redraw the window if it is open (the slot list changed). */
  refresh(): void;
}

type Child = Node | string | null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const c of children) if (c !== null) node.append(c);
  return node;
}

function button(label: string, onClick: () => void, variant = ''): HTMLButtonElement {
  const b = el('button', `ra-btn${variant ? ` ra-btn-${variant}` : ''}`, el('span', 'ra-btn-label', label));
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

const className = (key: string): string => classes.find(key)?.name ?? key;

function playtime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

const WHERE: Record<NonNullable<StorageInfo['backend']>, string> = {
  indexeddb: 'Journeys are kept in this browser, on this device. Export a journey to a file to back it up or move it to another device.',
  localstorage: 'Journeys are kept in this browser\'s small local storage. Export large journeys to a file to keep them safe.',
  memory: 'This browser is blocking storage: journeys are lost when the tab closes. Export a journey to a file to keep it.',
};

export function createJourneysPanel(source: JourneysSource): JourneysPanel {
  let rerender: (() => void) | null = null;

  const def: PanelDef = {
    id: JOURNEYS_PANEL,
    title: 'Journeys',
    icon: 'book',
    blocking: true,
    menu: true,
    onOpen(ctx): void {
      rerender = () => ctx.rerender();
    },
    onClose(): void {
      rerender = null;
    },
    render(container): void {
      const info = source.info();
      const saves = source.list();
      const list = el('div', 'ra-save-list');
      for (const save of saves) {
        const name = el('div', 'ra-save-name', save.name, save.hardcore ? el('span', 'ra-chip ra-chip-bad', 'Hardcore') : null);
        const detail = [`Level ${save.level} ${className(save.classKey)}`, save.zone, playtime(save.playtime)].filter(Boolean).join('  ·  ');
        list.append(el('div', 'ra-save ra-frame',
          el('div', 'ra-save-text', name, el('div', 'ra-save-meta', detail)),
          button('Export', () => void source.exportSlot(save.slot))));
      }
      if (!saves.length) list.append(el('p', 'ra-note', 'No saved journeys yet.'));

      const full = saves.length >= info.maxSlots;
      const importButton = button('Import a journey file', () => void source.importFromPicker(), 'primary');
      importButton.disabled = full;
      const slots = el('p', 'ra-note ra-center', full
        ? `All ${MAX_SLOTS} journey slots are in use. Delete a journey on the title screen to import another.`
        : `${saves.length} of ${info.maxSlots} journey slots in use.`);

      container.append(
        el('div', 'ra-menu',
          el('p', `ra-note${info.persistent ? '' : ' ra-warn'}`, info.backend ? WHERE[info.backend] : 'Opening storage...'),
          list, importButton, slots));

      const heroes = source.fallen();
      if (heroes.length) {
        const fallen = el('div', 'ra-save-list');
        for (const hero of heroes) {
          const how = [hero.cause ? `Slain by ${hero.cause}` : 'Claimed by the wilds', hero.zone, playtime(hero.playtime), new Date(hero.diedAt).toLocaleDateString()];
          fallen.append(el('div', 'ra-save ra-frame',
            el('div', 'ra-save-text',
              el('div', 'ra-save-name', hero.name),
              el('div', 'ra-save-meta', `Level ${hero.level} ${className(hero.classKey)}`),
              el('div', 'ra-save-meta', how.filter(Boolean).join('  ·  ')))));
        }
        container.append(el('div', 'ra-menu', el('p', 'ra-note', 'Fallen hardcore heroes. Their journeys are over, but they are remembered.'), fallen));
      }
    },
  };

  return {
    def,
    refresh(): void {
      rerender?.();
    },
  };
}
