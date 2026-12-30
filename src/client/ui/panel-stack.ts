/**
 * Window manager state, free of DOM so it can be unit tested: which panels are registered, which are
 * open and in what order. The DOM layer (windows.ts) applies the transitions these methods return.
 */

export interface PanelMeta {
  id: string;
  /** Captures input and the pointer while open. */
  blocking: boolean;
  /** Freezes the simulation while open. */
  pauses: boolean;
  /** Menu panels (pause, settings, help): gameplay hotkeys cannot open panels over them. */
  system: boolean;
}

export type PanelTransition = { type: 'open' | 'close' | 'raise'; id: string };

/** Panel opened by Escape when nothing else is open. */
export const PAUSE_PANEL = 'pause';

export class PanelStack {
  private readonly metas = new Map<string, PanelMeta>();
  /** Open panel ids, bottom to top. */
  private readonly stack: string[] = [];

  register(meta: PanelMeta): void {
    this.metas.set(meta.id, meta);
  }

  has(id: string): boolean {
    return this.metas.has(id);
  }

  isOpen(id: string): boolean {
    return this.stack.includes(id);
  }

  /** Open ids, bottom to top. */
  list(): readonly string[] {
    return this.stack;
  }

  top(): string | null {
    return this.stack.length ? (this.stack[this.stack.length - 1] as string) : null;
  }

  /** The topmost blocking panel: the one that is shown as the active modal. */
  topBlocking(): string | null {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (this.metas.get(this.stack[i] as string)?.blocking) return this.stack[i] as string;
    }
    return null;
  }

  isBlocking(): boolean {
    return this.topBlocking() !== null;
  }

  isPausing(): boolean {
    return this.stack.some((id) => this.metas.get(id)?.pauses);
  }

  hasSystemPanel(): boolean {
    return this.stack.some((id) => this.metas.get(id)?.system);
  }

  /** Open a panel on top of the stack, or raise it when it is already open. Unknown ids do nothing. */
  open(id: string): PanelTransition[] {
    if (!this.metas.has(id)) return [];
    const at = this.stack.indexOf(id);
    if (at === this.stack.length - 1 && at >= 0) return [{ type: 'raise', id }];
    if (at >= 0) {
      this.stack.splice(at, 1);
      this.stack.push(id);
      return [{ type: 'raise', id }];
    }
    this.stack.push(id);
    return [{ type: 'open', id }];
  }

  /** Close one panel (the top one when no id is given). */
  close(id?: string): PanelTransition[] {
    const target = id ?? this.top();
    if (target === null) return [];
    const at = this.stack.indexOf(target);
    if (at < 0) return [];
    this.stack.splice(at, 1);
    return [{ type: 'close', id: target }];
  }

  /** Close everything, top first. */
  closeAll(): PanelTransition[] {
    const out: PanelTransition[] = [];
    while (this.stack.length) out.push({ type: 'close', id: this.stack.pop() as string });
    return out;
  }

  toggle(id: string): PanelTransition[] {
    return this.isOpen(id) ? this.close(id) : this.open(id);
  }

  /**
   * A panel hotkey was pressed during play. An open panel closes; otherwise it replaces the other
   * blocking gameplay panels, so inventory, map and skills swap instead of piling up. Ignored while a
   * menu panel is up.
   */
  hotkey(id: string): PanelTransition[] {
    const meta = this.metas.get(id);
    if (!meta) return [];
    if (this.isOpen(id)) return this.close(id);
    if (this.hasSystemPanel()) return [];
    const out: PanelTransition[] = [];
    if (meta.blocking) {
      for (let i = this.stack.length - 1; i >= 0; i--) {
        const other = this.stack[i] as string;
        if (this.metas.get(other)?.blocking) {
          this.stack.splice(i, 1);
          out.push({ type: 'close', id: other });
        }
      }
    }
    this.stack.push(id);
    out.push({ type: 'open', id });
    return out;
  }

  /** Escape: close the top panel, or open the pause menu when nothing is open and pausing is allowed. */
  escape(canPause: boolean): PanelTransition[] {
    if (this.stack.length) return this.close();
    return canPause ? this.open(PAUSE_PANEL) : [];
  }
}
