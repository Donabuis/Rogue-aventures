/** Toasts (small stacked messages) and banners (large centre-screen announcements). */
import type { ToastKind } from '../../core/event-types';
import type { UiContext } from './context';
import { type Child, h, icon } from './dom';
import type { BannerKind } from './types';

export interface Notices {
  toast(text: string, kind?: ToastKind, iconId?: string): void;
  /** `subtitle` may be text or prepared nodes (used for coloured level hints). */
  banner(title: string, subtitle?: Child | Child[], kind?: BannerKind): void;
  update(dt: number): void;
  /** Drop everything that is showing or queued. */
  clear(): void;
}

const TOAST_ICONS: Record<ToastKind, [icon: string, color: string]> = {
  info: ['info', '#7fc8ff'], good: ['check', '#74d268'], warn: ['alert', '#f2bd3e'], bad: ['cross', '#ef5a47'],
  loot: ['bag', '#ecbb4c'], quest: ['quest', '#7fc8ff'], xp: ['star', '#ff8b3d'],
};
const BANNER_KICKERS: Record<BannerKind, string> = {
  zone: 'Now entering', level: 'Level up', boss: 'Warden', quest: 'Quest', discover: 'Discovered', cleared: 'Victory', death: 'Fallen',
};

const MAX_TOASTS = 5;
const TOAST_SECONDS = 4.2;
const TOAST_FADE = 0.35;
const BANNER_SECONDS = 3.4;
const BANNER_FADE = 0.5;

interface Toast {
  el: HTMLElement;
  countEl: HTMLElement;
  text: string;
  kind: ToastKind;
  count: number;
  /** Seconds left before it starts to fade; negative while fading. */
  life: number;
}

interface BannerRequest {
  title: string;
  subtitle: Child[];
  kind: BannerKind;
}

export function createNotices(ui: UiContext): Notices {
  const toastBox = h('div', 'ra-toasts');
  toastBox.setAttribute('aria-live', 'polite');
  const bannerKicker = h('div', 'ra-banner-kicker');
  const bannerTitle = h('div', 'ra-banner-title');
  const bannerSub = h('div', 'ra-banner-sub');
  const bannerEl = h('div', 'ra-banner', bannerKicker, bannerTitle, h('div', 'ra-banner-rule'), bannerSub);
  bannerEl.hidden = true;
  ui.root.append(toastBox, bannerEl);

  const toasts: Toast[] = [];
  const queue: BannerRequest[] = [];
  let bannerLife = 0;
  let bannerShown = false;

  function dismiss(t: Toast): void {
    if (t.life <= 0) return;
    t.life = 0;
    t.el.classList.add('ra-out');
  }

  function showBanner(req: BannerRequest): void {
    bannerEl.className = `ra-banner ra-banner-${req.kind}`;
    bannerKicker.textContent = BANNER_KICKERS[req.kind];
    bannerTitle.textContent = req.title;
    bannerSub.replaceChildren(...req.subtitle.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
    bannerSub.hidden = bannerSub.childNodes.length === 0;
    bannerEl.hidden = false;
    bannerLife = BANNER_SECONDS;
    bannerShown = true;
  }

  return {
    toast(text: string, kind: ToastKind = 'info', iconId?: string): void {
      const same = toasts.find((t) => t.life > 0 && t.text === text && t.kind === kind);
      if (same) {
        same.count++;
        same.countEl.textContent = `x${same.count}`;
        same.life = TOAST_SECONDS;
        return;
      }
      const [defIcon, color] = TOAST_ICONS[kind] ?? TOAST_ICONS.info;
      const countEl = h('span', 'ra-toast-count');
      const el = h('div', `ra-toast ra-toast-${kind}`, icon(iconId ?? defIcon, color, 18), h('span', 'ra-toast-text', text), countEl);
      toastBox.append(el);
      toasts.push({ el, countEl, text, kind, count: 1, life: TOAST_SECONDS });
      let live = 0;
      for (const t of toasts) if (t.life > 0) live++;
      for (let i = 0; live > MAX_TOASTS && i < toasts.length; i++) {
        if (toasts[i].life > 0) {
          dismiss(toasts[i]);
          live--;
        }
      }
    },
    banner(title: string, subtitle?: Child | Child[], kind: BannerKind = 'zone'): void {
      const sub = Array.isArray(subtitle) ? subtitle : [subtitle];
      if (queue.length >= 4) queue.shift();
      queue.push({ title, subtitle: sub, kind });
    },
    update(dt: number): void {
      for (let i = toasts.length - 1; i >= 0; i--) {
        const t = toasts[i];
        const before = t.life;
        t.life -= dt;
        if (before > 0 && t.life <= 0) t.el.classList.add('ra-out');
        if (t.life <= -TOAST_FADE) {
          t.el.remove();
          toasts.splice(i, 1);
        }
      }
      if (bannerShown) {
        const before = bannerLife;
        bannerLife -= dt;
        if (before > 0 && bannerLife <= 0) bannerEl.classList.add('ra-out');
        if (bannerLife <= -BANNER_FADE) {
          bannerShown = false;
          bannerEl.hidden = true;
        }
      } else if (queue.length) {
        showBanner(queue.shift() as BannerRequest);
      }
    },
    clear(): void {
      for (const t of toasts) t.el.remove();
      toasts.length = 0;
      queue.length = 0;
      bannerShown = false;
      bannerEl.hidden = true;
    },
  };
}
