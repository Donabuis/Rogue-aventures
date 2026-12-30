/** Loading screen with a progress bar and rotating gameplay tips. */
import { GAME_TITLE } from '../../core/constants';
import type { UiContext } from './context';
import { h, icon } from './dom';
import { TIPS } from './tips';

export interface LoadingScreen {
  set(visible: boolean, progress: number, text: string): void;
  update(dt: number): void;
  readonly visible: boolean;
}

const TIP_SECONDS = 6;

export function createLoadingScreen(ui: UiContext): LoadingScreen {
  const label = h('div', 'ra-loading-label');
  const percent = h('div', 'ra-loading-percent');
  const fill = h('div', 'ra-bar-fill');
  const tip = h('p', 'ra-loading-tip');
  const el = h(
    'div',
    'ra-loading',
    h('div', 'ra-loading-box',
      h('div', 'ra-wordmark ra-wordmark-small', GAME_TITLE),
      h('div', 'ra-loading-row', label, percent),
      h('div', 'ra-bar ra-bar-load', fill),
      h('div', 'ra-loading-tipbox', icon('info', '#ff8b3d', 18), tip)),
  );
  el.hidden = true;
  ui.root.append(el);

  let visible = false;
  let shownPercent = -1;
  let shownText = '';
  let tipIndex = Math.floor(Math.random() * TIPS.length);
  let tipTimer = 0;

  function nextTip(): void {
    tipIndex = (tipIndex + 1) % TIPS.length;
    tip.textContent = TIPS[tipIndex];
    tip.classList.remove('ra-tip-in');
    void tip.offsetWidth;
    tip.classList.add('ra-tip-in');
    tipTimer = TIP_SECONDS;
  }

  return {
    get visible(): boolean {
      return visible;
    },
    set(show: boolean, progress: number, text: string): void {
      if (show !== visible) {
        visible = show;
        el.hidden = !show;
        if (show) {
          shownPercent = -1;
          nextTip();
        }
      }
      if (!show) return;
      const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
      if (pct !== shownPercent) {
        shownPercent = pct;
        fill.style.transform = `scaleX(${pct / 100})`;
        percent.textContent = `${pct}%`;
      }
      if (text !== shownText) {
        shownText = text;
        label.textContent = text;
      }
    },
    update(dt: number): void {
      if (!visible) return;
      tipTimer -= dt;
      if (tipTimer <= 0) nextTip();
    },
  };
}
