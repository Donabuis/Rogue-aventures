/** Tooltip shared by the whole interface: one floating element, positioned next to the pointer or the focused control. */
import { h } from './dom';

export type TooltipContent = string | Node | (() => string | Node | null);

let tip: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;
let shownContent: string | Node | null = null;

/** Create the shared tooltip element inside the UI root. Called once by createUi. */
export function initTooltip(root: HTMLElement): () => void {
  tip = h('div', 'ra-tooltip');
  tip.hidden = true;
  tip.setAttribute('role', 'tooltip');
  root.append(tip);
  const el = tip;
  return () => {
    el.remove();
    if (tip === el) tip = null;
    owner = null;
  };
}

function place(x: number, y: number): void {
  if (!tip) return;
  const pad = 12;
  const w = tip.offsetWidth;
  const hgt = tip.offsetHeight;
  let left = x + pad;
  let top = y + pad;
  if (left + w > innerWidth - 4) left = Math.max(4, x - pad - w);
  if (top + hgt > innerHeight - 4) top = Math.max(4, y - pad - hgt);
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

export function hideTooltip(from?: HTMLElement): void {
  if (!tip || (from && owner !== from)) return;
  tip.hidden = true;
  owner = null;
  shownContent = null;
}

function showFor(el: HTMLElement, content: TooltipContent, x: number, y: number): void {
  if (!tip) return;
  const value = typeof content === 'function' ? content() : content;
  if (value === null || value === '') return hideTooltip();
  if (typeof value === 'string') tip.replaceChildren(h('div', 'ra-tooltip-text', value));
  else tip.replaceChildren(value);
  shownContent = null;
  owner = el;
  tip.hidden = false;
  place(x, y);
}

/**
 * Show a tooltip at a point on behalf of `el`, for surfaces that do their own hit testing (the world map canvas).
 * Calling it again with the same owner and unchanged `content` identity only moves the tooltip.
 */
export function showTooltipAt(el: HTMLElement, content: string | Node, x: number, y: number): void {
  if (owner === el && shownContent === content) place(x, y);
  else {
    showFor(el, content, x, y);
    shownContent = content;
  }
}

/**
 * Show a tooltip while the pointer is over `el` or while it has keyboard focus. Pass a function to
 * build the content lazily each time it opens. Returns a function that detaches the tooltip.
 */
export function attachTooltip(el: HTMLElement, content: TooltipContent): () => void {
  const enter = (ev: PointerEvent): void => showFor(el, content, ev.clientX, ev.clientY);
  const move = (ev: PointerEvent): void => {
    if (owner === el) place(ev.clientX, ev.clientY);
  };
  const leave = (): void => hideTooltip(el);
  const focus = (): void => {
    const r = el.getBoundingClientRect();
    showFor(el, content, r.left + r.width / 2, r.bottom);
  };
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerleave', leave);
  el.addEventListener('pointerdown', leave);
  el.addEventListener('focus', focus);
  el.addEventListener('blur', leave);
  return () => {
    el.removeEventListener('pointerenter', enter);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerleave', leave);
    el.removeEventListener('pointerdown', leave);
    el.removeEventListener('focus', focus);
    el.removeEventListener('blur', leave);
    hideTooltip(el);
  };
}

/** Standard tooltip body: a title line, optional detail text and an optional footer note. */
export function tooltipBody(title: string, detail?: string, note?: string): HTMLElement {
  return h(
    'div',
    'ra-tooltip-body',
    h('div', 'ra-tooltip-title', title),
    detail ? h('div', 'ra-tooltip-text', detail) : null,
    note ? h('div', 'ra-tooltip-note', note) : null,
  );
}
