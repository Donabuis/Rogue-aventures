/** Small DOM helpers used across the interface. */
import { iconSvg } from './icons';

export type Child = Node | string | null | undefined | false;

/** Create an element with a class name and children. Strings become text nodes, never markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** Replace an element's children; null, undefined and false entries are skipped, as in h(). */
export function setChildren(el: Element, ...children: Child[]): void {
  el.replaceChildren(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
}

/** An icon wrapped in a span. `size` is in design pixels; omit to follow the font size. */
export function icon(id: string, color?: string | number, size?: number, className = 'ra-ico'): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = className;
  span.innerHTML = iconSvg(id, color, size);
  return span;
}

export function setIcon(el: Element, id: string, color?: string | number, size?: number): void {
  el.innerHTML = iconSvg(id, color, size);
}

export interface ButtonOptions {
  icon?: string;
  variant?: 'primary' | 'ghost' | 'danger';
  title?: string;
  className?: string;
}

/** A framed button. `onClick` runs after the shared click sound hook. */
export function button(label: string, onClick: (ev: MouseEvent) => void, opts: ButtonOptions = {}): HTMLButtonElement {
  const b = h('button', `ra-btn${opts.variant ? ` ra-btn-${opts.variant}` : ''}${opts.className ? ` ${opts.className}` : ''}`);
  b.type = 'button';
  if (opts.icon) b.append(icon(opts.icon, opts.variant === 'primary' ? '#2a1505' : undefined));
  if (label) b.append(h('span', 'ra-btn-label', label));
  if (opts.title) b.title = opts.title;
  b.addEventListener('click', onClick);
  return b;
}

/** Returns a setter that writes textContent only when the value changed. */
export function textBinding(el: Element): (value: string) => void {
  let last: string | null = null;
  return (value) => {
    if (value === last) return;
    last = value;
    el.textContent = value;
  };
}

/** Like textBinding for numeric values: `format` only runs when the number changed. */
export function numberBinding(el: Element, format: (value: number) => string): (value: number) => void {
  let last = Number.NaN;
  let shown: string | null = null;
  return (value) => {
    if (value === last) return;
    last = value;
    const text = format(value);
    if (text === shown) return;
    shown = text;
    el.textContent = text;
  };
}

/** Returns a setter for one inline style property (or CSS custom property) that skips unchanged values. */
export function styleBinding(el: HTMLElement, prop: string): (value: string) => void {
  let last: string | null = null;
  return (value) => {
    if (value === last) return;
    last = value;
    el.style.setProperty(prop, value);
  };
}

/** Returns a setter that toggles a class only when the state changed. */
export function classBinding(el: Element, className: string): (on: boolean) => void {
  let last: boolean | null = null;
  return (on) => {
    if (on === last) return;
    last = on;
    el.classList.toggle(className, on);
  };
}

/** Restart a CSS animation that is tied to a class. */
export function retrigger(el: HTMLElement, className: string): void {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

/** True when keyboard input is going into a text field. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(target.type);
}
