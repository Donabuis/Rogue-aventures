/** Building blocks shared by the game windows: tab rows, confirm dialogs, labelled values. */
import type { UiContext } from '../context';
import { button, h } from '../dom';

export interface TabRow<T extends string> {
  el: HTMLElement;
  select(id: T): void;
}

/** A row of tabs. `onPick` runs when the player changes tab (not for select()). */
export function tabRow<T extends string>(ui: UiContext, tabs: ReadonlyArray<readonly [T, string]>, current: T, onPick: (id: T) => void): TabRow<T> {
  const el = h('div', 'ra-tabs');
  el.setAttribute('role', 'tablist');
  const buttons = new Map<T, HTMLButtonElement>();
  const select = (id: T): void => {
    for (const [key, b] of buttons) {
      b.classList.toggle('ra-selected', key === id);
      b.setAttribute('aria-selected', String(key === id));
    }
  };
  for (const [id, label] of tabs) {
    const b = h('button', 'ra-tab', label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.tab = id;
    b.addEventListener('click', () => {
      ui.sfx('ui_tab');
      select(id);
      onPick(id);
    });
    buttons.set(id, b);
    el.append(b);
  }
  select(current);
  return { el, select };
}

export interface ConfirmOptions {
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
  onConfirm(): void;
}

/**
 * Ask before doing something that cannot be taken back. The dialog covers the window that `anchor` is in
 * and goes away with it. Returns a function that dismisses it.
 */
export function confirmDialog(ui: UiContext, anchor: HTMLElement, opts: ConfirmOptions): () => void {
  const host = anchor.closest<HTMLElement>('.ra-window') ?? anchor;
  host.querySelector('.ra-confirm')?.remove();
  const overlay = h('div', 'ra-confirm');
  const dismiss = (): void => overlay.remove();
  const yes = button(opts.confirm, () => {
    ui.sfx('ui_click');
    dismiss();
    opts.onConfirm();
  }, { variant: opts.danger ? 'danger' : 'primary', className: 'ra-confirm-yes' });
  const no = button(opts.cancel ?? 'Cancel', () => {
    ui.sfx('ui_click');
    dismiss();
  }, { className: 'ra-confirm-no' });
  const box = h('div', 'ra-confirm-box ra-frame', h('div', 'ra-confirm-title', opts.title), h('p', 'ra-confirm-text', opts.text), h('div', 'ra-confirm-actions', no, yes));
  box.setAttribute('role', 'alertdialog');
  box.setAttribute('aria-label', opts.title);
  overlay.append(box);
  overlay.addEventListener('pointerdown', (ev) => {
    if (ev.target === overlay) dismiss();
  });
  host.append(overlay);
  no.focus({ preventScroll: true });
  return dismiss;
}

/** "Label ......... value" row used by sheets and lists. */
export function pair(label: string, value: string | Node, className = ''): HTMLElement {
  return h('div', `ra-pair${className ? ` ${className}` : ''}`, h('span', 'ra-pair-label', label), h('span', 'ra-pair-value', value));
}

/** A small button for toolbars and lists. */
export function smallButton(label: string, onClick: () => void, opts: { icon?: string; variant?: 'primary' | 'ghost' | 'danger'; title?: string } = {}): HTMLButtonElement {
  return button(label, onClick, { ...opts, className: 'ra-btn-small' });
}

/** Message for a window that needs a living character. */
export function emptyNote(text: string): HTMLElement {
  return h('p', 'ra-note ra-center ra-empty', text);
}
