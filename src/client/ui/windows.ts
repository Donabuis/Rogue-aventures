/** Window manager, DOM side: frames, stacking and lifecycle of panels. State lives in PanelStack. */
import type { UiContext } from './context';
import { h, icon } from './dom';
import { PanelStack, type PanelTransition } from './panel-stack';
import type { PanelContext, PanelDef } from './types';

interface OpenPanel {
  def: PanelDef;
  /** Outermost element: the modal backdrop for blocking panels, the window itself otherwise. */
  el: HTMLElement;
  body: HTMLElement;
  ctx: PanelContext;
}

export interface Windows {
  register(def: PanelDef): void;
  open(id: string, data?: Record<string, unknown>): boolean;
  close(id?: string): void;
  closeAll(): void;
  toggle(id: string): void;
  isOpen(id: string): boolean;
  /** True when a panel with this id is registered. */
  has(id: string): boolean;
  isBlocking(): boolean;
  isPausing(): boolean;
  /** Handle a key press during play: toggles the panel bound to it. True when the key was used. */
  hotkey(code: string): boolean;
  /** Escape: close the top panel or open the pause menu. True when something changed. */
  escape(canPause: boolean): boolean;
  /** Registered panels, in registration order. */
  defs(): PanelDef[];
  /** Key codes that currently toggle a panel. */
  hotkeyCodes(def: PanelDef): string[];
  /** How many times a gameplay (non-menu) panel has been opened since the last reset. */
  gameplayOpens(): number;
  resetGameplayOpens(): void;
  update(dt: number): void;
  dispose(): void;
}

/** Key under which a panel hotkey is stored in settings.keybinds. */
export const panelBindKey = (id: string): string => `panel:${id}`;

export function createWindows(ui: UiContext): Windows {
  const { client } = ui;
  const stack = new PanelStack();
  const defs = new Map<string, PanelDef>();
  const open = new Map<string, OpenPanel>();
  let gameplayOpens = 0;
  const modals = h('div', 'ra-modals');
  const floats = h('div', 'ra-floats');
  ui.root.append(floats, modals);

  function build(def: PanelDef, data: Record<string, unknown> | undefined): OpenPanel {
    const titleText = h('h2', 'ra-window-title', def.title);
    const closeBtn = h('button', 'ra-window-close', icon('cross', undefined, 14));
    closeBtn.type = 'button';
    closeBtn.title = 'Close (Esc)';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.addEventListener('click', () => api.close(def.id));
    const body = h('div', 'ra-window-body');
    const win = h('section', `ra-window ra-frame ra-w-${def.width ?? 'normal'}`, h('header', 'ra-window-head', icon(def.icon, '#ff8b3d', 20), titleText, closeBtn), body);
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', def.title);
    win.tabIndex = -1;
    win.dataset.panel = def.id;
    const el = def.blocking ? h('div', 'ra-modal', win) : win;
    if (!def.blocking) win.classList.add('ra-float');
    const ctx: PanelContext = {
      client,
      get game() {
        return client.game;
      },
      data,
      close: () => api.close(def.id),
      rerender: () => {
        body.replaceChildren();
        def.render(body, ctx);
      },
      setTitle: (title: string) => {
        titleText.textContent = title;
        win.setAttribute('aria-label', title);
      },
    };
    return { def, el, body, ctx };
  }

  function apply(transitions: PanelTransition[], data?: Record<string, unknown>): boolean {
    for (const t of transitions) {
      const def = defs.get(t.id);
      if (!def) continue;
      const existing = open.get(t.id);
      if (t.type === 'close') {
        if (!existing) continue;
        open.delete(t.id);
        existing.el.remove();
        try {
          def.onClose?.();
        } catch (err) {
          console.error(`[ui] panel "${def.id}" onClose failed`, err);
        }
        continue;
      }
      if (existing && data === undefined) {
        existing.el.parentElement?.append(existing.el);
        continue;
      }
      // Opening, or raising with fresh data: build anew so the panel renders from a clean body.
      existing?.el.remove();
      const panel = build(def, data);
      open.set(t.id, panel);
      (def.blocking ? modals : floats).append(panel.el);
      if (t.type === 'open' && !def.pauses && !def.menu) gameplayOpens++;
      try {
        if (t.type === 'open') def.onOpen?.(panel.ctx);
        def.render(panel.body, panel.ctx);
      } catch (err) {
        console.error(`[ui] panel "${def.id}" failed to render`, err);
        panel.body.replaceChildren(h('p', 'ra-note ra-bad', 'This window could not be shown.'));
      }
      if (def.blocking) (panel.el.firstElementChild as HTMLElement).focus({ preventScroll: true });
    }
    if (!transitions.length) return false;
    const top = stack.topBlocking();
    for (const [id, panel] of open) if (panel.def.blocking) panel.el.classList.toggle('ra-under', id !== top);
    const last = transitions[transitions.length - 1] as PanelTransition;
    ui.sfx(last.type === 'close' ? 'ui_close' : 'ui_open');
    return true;
  }

  const allowed = (def: PanelDef): boolean => client.game !== null || def.menu === true;

  const api: Windows = {
    register(def: PanelDef): void {
      if (open.has(def.id)) apply(stack.close(def.id));
      defs.set(def.id, def);
      stack.register({ id: def.id, blocking: def.blocking, pauses: def.pauses === true, system: def.pauses === true || def.menu === true });
    },
    open(id: string, data?: Record<string, unknown>): boolean {
      const def = defs.get(id);
      if (!def || !allowed(def)) return false;
      return apply(stack.open(id), data);
    },
    close(id?: string): void {
      apply(stack.close(id));
    },
    closeAll(): void {
      apply(stack.closeAll());
    },
    toggle(id: string): void {
      if (stack.isOpen(id)) api.close(id);
      else api.open(id);
    },
    isOpen: (id: string) => stack.isOpen(id),
    has: (id: string) => defs.has(id),
    isBlocking: () => stack.isBlocking(),
    isPausing: () => stack.isPausing(),
    hotkey(code: string): boolean {
      // When two panels share a key, the one registered last takes it, so later content can override a built-in window.
      let match: PanelDef | undefined;
      for (const def of defs.values()) if (api.hotkeyCodes(def).includes(code)) match = def;
      if (!match || !allowed(match)) return false;
      return apply(stack.hotkey(match.id));
    },
    escape: (canPause: boolean) => apply(stack.escape(canPause && defs.has('pause'))),
    defs: () => [...defs.values()],
    hotkeyCodes(def: PanelDef): string[] {
      const bound = client.settings.keybinds[panelBindKey(def.id)];
      if (bound) return bound;
      const codes = def.hotkey ? [def.hotkey] : [];
      return def.hotkeys ? codes.concat(def.hotkeys) : codes;
    },
    gameplayOpens: () => gameplayOpens,
    resetGameplayOpens(): void {
      gameplayOpens = 0;
    },
    update(dt: number): void {
      for (const panel of open.values()) panel.def.update?.(dt, panel.ctx);
    },
    dispose(): void {
      apply(stack.closeAll());
      modals.remove();
      floats.remove();
    },
  };
  return api;
}
