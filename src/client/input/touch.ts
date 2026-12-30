import './touch.css';
import type { Entity } from '../../core/entity';
import type { Action } from '../../core/input';
import { abilities, classes, items } from '../../content';
import type { Client } from '../app';
import { iconSvg } from '../ui/icons';
import type { ButtonTracker } from './buttons';

/** Radians of camera turn per CSS pixel dragged, before the sensitivity setting. */
export const TOUCH_LOOK_RATE = 0.006;
/** Dragging the stick this far past its rim (in rim radii) holds sprint. */
export const TOUCH_SPRINT_REACH = 1.45;
/** Stick travel (of the rim radius) that does nothing, so a resting thumb does not creep. */
export const TOUCH_STICK_DEADZONE = 0.12;

export const touchCode = (action: Action): string => `Touch:${action}`;

interface ButtonSpec {
  action: Action;
  /** Fixed icon; ability buttons show the icon of what they trigger instead. */
  icon: string;
  /** Centre, in design pixels from the bottom right corner, and diameter. */
  x: number;
  y: number;
  d: number;
}

/** The cluster: attack in the corner, movement verbs on the inner arc, the loadout on the outer one. */
const BUTTONS: readonly ButtonSpec[] = [
  { action: 'attack', icon: 'sword', x: 62, y: 70, d: 84 },
  { action: 'special', icon: 'guard', x: 148, y: 54, d: 54 },
  { action: 'dodge', icon: 'speed', x: 140, y: 122, d: 54 },
  { action: 'jump', icon: 'leap', x: 82, y: 160, d: 54 },
  { action: 'ability1', icon: 'star', x: 212, y: 36, d: 46 },
  { action: 'ability2', icon: 'star', x: 206, y: 96, d: 46 },
  { action: 'ability3', icon: 'star', x: 192, y: 154, d: 46 },
  { action: 'ultimate', icon: 'crown', x: 142, y: 196, d: 50 },
  { action: 'quick1', icon: 'potion', x: 30, y: 196, d: 46 },
  { action: 'interact', icon: 'info', x: 84, y: 244, d: 56 },
];
/** Actions with an on-screen button, plus sprint, which the stick holds at full reach. */
export const TOUCH_ACTIONS: readonly Action[] = [...BUTTONS.map((b) => b.action), 'sprint'];

const LOADOUT_SLOT: Partial<Record<Action, number>> = { ability1: 0, ability2: 1, ability3: 2, ultimate: 3 };
const CD_STEPS = 24;

interface ButtonView {
  spec: ButtonSpec;
  el: HTMLButtonElement;
  /** What the icon currently shows: an ability or item key, '' for the fixed icon, null before the first sync. */
  shown: string | null;
  cd: number;
  empty: boolean;
}

export interface TouchControls {
  /** The on-screen controls are in use (a touch screen is the device being played on). */
  readonly active: boolean;
  /** Virtual stick: x right, y forward, length 0..1. */
  readonly moveX: number;
  readonly moveY: number;
  /** Take the camera drag (CSS pixels) and pinch zoom factor gathered since the last call. */
  consumeLook(out: { x: number; y: number; zoom: number }): void;
  /** A keyboard, mouse or gamepad was used: put the controls away until the next touch. */
  deactivate(): void;
  /** Once per frame: show or hide, and keep icons and cooldowns current. */
  update(): void;
  dispose(): void;
}

function startsOnTouchScreen(): boolean {
  const nav = globalThis.navigator;
  if (!nav || !(nav.maxTouchPoints > 0) || typeof globalThis.matchMedia !== 'function') return false;
  return globalThis.matchMedia('(pointer: coarse)').matches || !globalThis.matchMedia('(any-pointer: fine)').matches;
}

/**
 * Touch controls: a floating stick on the left half of the canvas, camera drag (and two-finger pinch zoom) on the
 * right half, and round buttons in a container of their own. Buttons feed the shared button tracker as
 * `Touch:<action>` codes; every touch is followed by its identifier, so any number of fingers can be down.
 */
export function createTouchControls(client: Client, buttons: ButtonTracker, uiKey: (code: string) => void, onTouch: () => void): TouchControls {
  const canvas = client.canvas;
  const root = document.createElement('div');
  root.className = 'ra-touch';
  // The page gives every child of #ui pointer events; only the buttons want them.
  root.style.pointerEvents = 'none';
  root.hidden = true;

  const stickEl = document.createElement('div');
  stickEl.className = 'ra-touch-stick';
  const knobEl = document.createElement('div');
  knobEl.className = 'ra-touch-knob';
  stickEl.append(knobEl);
  const pad = document.createElement('div');
  pad.className = 'ra-touch-pad';
  root.append(stickEl, pad);

  let active = startsOnTouchScreen();
  let shown = false;
  let focusShown = false;
  let moveX = 0;
  let moveY = 0;
  let lookX = 0;
  let lookY = 0;
  let zoom = 1;
  let stickId = -1;
  let stickX = 0;
  let stickY = 0;
  let stickRadius = 60;
  let sprinting = false;
  let lookId = -1;
  let lookLastX = 0;
  let lookLastY = 0;
  let pinchId = -1;
  let pinchX = 0;
  let pinchY = 0;
  let pinchDist = 0;

  const unit = (): number => parseFloat(getComputedStyle(client.uiRoot).getPropertyValue('--u')) || 1;

  function placeStick(x: number, y: number, on: boolean): void {
    stickEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    stickEl.classList.toggle('ra-on', on);
  }

  function restStick(): void {
    const u = unit();
    // Upright screens have the action bar across the bottom; the stick rests above it.
    const up = innerHeight > innerWidth ? 250 * u : Math.max(130 * u, innerHeight * 0.22);
    placeStick(Math.max(96 * u, innerWidth * 0.2), innerHeight - up, false);
    knobEl.style.transform = '';
    stickEl.classList.remove('ra-sprint');
  }

  function endStick(): void {
    stickId = -1;
    moveX = 0;
    moveY = 0;
    if (sprinting) buttons.release(touchCode('sprint'));
    sprinting = false;
    restStick();
  }

  function moveStick(x: number, y: number): void {
    const dx = x - stickX;
    const dy = y - stickY;
    const dist = Math.hypot(dx, dy);
    const reach = dist / stickRadius;
    const len = reach <= TOUCH_STICK_DEADZONE ? 0 : Math.min(1, (reach - TOUCH_STICK_DEADZONE) / (1 - TOUCH_STICK_DEADZONE));
    moveX = dist > 0 ? (dx / dist) * len : 0;
    moveY = dist > 0 ? (-dy / dist) * len : 0;
    const clamp = dist > stickRadius ? stickRadius / dist : 1;
    knobEl.style.transform = `translate(${Math.round(dx * clamp)}px, ${Math.round(dy * clamp)}px)`;
    const sprint = reach >= TOUCH_SPRINT_REACH;
    if (sprint !== sprinting) {
      sprinting = sprint;
      buttons.set(touchCode('sprint'), sprint);
      stickEl.classList.toggle('ra-sprint', sprint);
    }
  }

  function reset(): void {
    endStick();
    lookId = -1;
    pinchId = -1;
    lookX = 0;
    lookY = 0;
    zoom = 1;
    for (const v of views) {
      buttons.release(touchCode(v.spec.action));
      v.el.classList.remove('ra-on');
    }
    menuEl.classList.remove('ra-on');
  }

  const seen = (): void => {
    active = true;
    onTouch();
  };

  // --- canvas zones: stick on the left half, camera on the right ---
  const onCanvasStart = (ev: TouchEvent): void => {
    seen();
    ev.preventDefault();
    if (!shown) return;
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const t = ev.changedTouches[i] as Touch;
      if (t.clientX < innerWidth * 0.5 && stickId < 0) {
        stickId = t.identifier;
        stickX = t.clientX;
        stickY = t.clientY;
        stickRadius = 62 * unit();
        placeStick(stickX, stickY, true);
        moveStick(stickX, stickY);
      } else if (lookId < 0) {
        lookId = t.identifier;
        lookLastX = t.clientX;
        lookLastY = t.clientY;
      } else if (pinchId < 0) {
        pinchId = t.identifier;
        pinchX = t.clientX;
        pinchY = t.clientY;
        pinchDist = Math.hypot(pinchX - lookLastX, pinchY - lookLastY);
      }
    }
  };
  const onCanvasMove = (ev: TouchEvent): void => {
    ev.preventDefault();
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const t = ev.changedTouches[i] as Touch;
      if (t.identifier === stickId) moveStick(t.clientX, t.clientY);
      else if (t.identifier === lookId) {
        if (pinchId < 0) {
          lookX += t.clientX - lookLastX;
          lookY += t.clientY - lookLastY;
        }
        lookLastX = t.clientX;
        lookLastY = t.clientY;
      } else if (t.identifier === pinchId) {
        pinchX = t.clientX;
        pinchY = t.clientY;
      } else continue;
      if (pinchId >= 0 && t.identifier !== stickId) {
        const dist = Math.hypot(pinchX - lookLastX, pinchY - lookLastY);
        // Fingers moving apart zoom in.
        if (dist > 8 && pinchDist > 8) zoom *= pinchDist / dist;
        pinchDist = dist;
      }
    }
  };
  const onCanvasEnd = (ev: TouchEvent): void => {
    for (let i = 0; i < ev.changedTouches.length; i++) {
      const id = (ev.changedTouches[i] as Touch).identifier;
      if (id === stickId) endStick();
      else if (id === pinchId) pinchId = -1;
      else if (id === lookId) {
        // The other pinch finger carries on as the camera finger.
        lookId = pinchId;
        lookLastX = pinchX;
        lookLastY = pinchY;
        pinchId = -1;
      }
    }
  };

  // --- buttons ---
  function makeButton(className: string, icon: string, press: () => void, release: () => void): HTMLButtonElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `ra-tb ${className}`;
    el.tabIndex = -1;
    el.innerHTML = iconSvg(icon);
    const start = (ev: TouchEvent): void => {
      seen();
      ev.preventDefault();
      if (el.classList.contains('ra-on')) return;
      el.classList.add('ra-on');
      press();
    };
    const end = (ev: TouchEvent): void => {
      ev.preventDefault();
      // Touch events go to the element the finger went down on, so this counts only this button's fingers.
      if (ev.targetTouches.length > 0) return;
      el.classList.remove('ra-on');
      release();
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end, { passive: false });
    return el;
  }

  const views: ButtonView[] = BUTTONS.map((spec) => {
    const code = touchCode(spec.action);
    const el = makeButton(`ra-tb-${spec.action}`, spec.icon, () => buttons.press(code), () => buttons.release(code));
    el.style.setProperty('--x', String(spec.x));
    el.style.setProperty('--y', String(spec.y));
    el.style.setProperty('--d', String(spec.d));
    el.setAttribute('aria-label', spec.action);
    if (spec.action === 'interact') el.hidden = true;
    pad.append(el);
    return { spec, el, shown: null, cd: 0, empty: false };
  });
  const menuEl = makeButton('ra-tb-menu', 'pause', () => uiKey('Escape'), () => {});
  menuEl.style.setProperty('--d', '40');
  menuEl.setAttribute('aria-label', 'menu');
  root.append(menuEl);

  /** Key of the ability (or, for the quick slot, the item) a button would trigger right now; '' for none. */
  function keyOf(p: Entity, action: Action): string {
    const pc = p.player;
    if (!pc) return '';
    if (action === 'attack') return items.find(p.inventory?.equipment.mainhand?.key)?.basicAbility ?? classes.find(pc.classKey)?.basicAbility ?? '';
    if (action === 'special') return classes.find(pc.classKey)?.specialAbility ?? '';
    if (action === 'quick1') {
      const slot = p.inventory?.quick[0];
      return (slot == null ? undefined : p.inventory?.slots[slot]?.key) ?? '';
    }
    const slot = LOADOUT_SLOT[action];
    return slot === undefined ? '' : pc.loadout[slot] ?? '';
  }

  function syncButtons(p: Entity): void {
    const cooldowns = p.combat?.cooldowns;
    for (let i = 0; i < views.length; i++) {
      const v = views[i] as ButtonView;
      const action = v.spec.action;
      if (action === 'jump' || action === 'dodge' || action === 'interact') continue;
      const key = keyOf(p, action);
      if (key !== v.shown) {
        v.shown = key;
        const icon = action === 'quick1' ? items.find(key)?.icon : abilities.find(key)?.icon;
        v.el.innerHTML = iconSvg(icon ?? v.spec.icon);
      }
      const empty = key === '' && action !== 'attack';
      if (empty !== v.empty) {
        v.empty = empty;
        v.el.classList.toggle('ra-empty', empty);
      }
      const left = key !== '' && cooldowns ? cooldowns[key] ?? 0 : 0;
      const total = left > 0 ? abilities.find(key)?.cooldown ?? 0 : 0;
      const cd = left > 0 ? Math.max(1, Math.ceil(Math.min(1, total > 0 ? left / total : 1) * CD_STEPS)) : 0;
      if (cd !== v.cd) {
        if (cd > 0 !== v.cd > 0) v.el.classList.toggle('ra-cd', cd > 0);
        v.cd = cd;
        if (cd > 0) v.el.style.setProperty('--cd', String(cd / CD_STEPS));
      }
    }
  }

  const interact = views.find((v) => v.spec.action === 'interact') as ButtonView;

  const onAnyTouch = (): void => {
    if (!active) seen();
    else onTouch();
  };
  const onResize = (): void => {
    if (stickId < 0) restStick();
  };

  canvas.addEventListener('touchstart', onCanvasStart, { passive: false });
  canvas.addEventListener('touchmove', onCanvasMove, { passive: false });
  canvas.addEventListener('touchend', onCanvasEnd);
  canvas.addEventListener('touchcancel', onCanvasEnd);
  globalThis.addEventListener('touchstart', onAnyTouch, { passive: true, capture: true });
  globalThis.addEventListener('resize', onResize);
  client.uiRoot.append(root);

  return {
    get active(): boolean {
      return active;
    },
    get moveX(): number {
      return moveX;
    },
    get moveY(): number {
      return moveY;
    },
    consumeLook(out): void {
      out.x = lookX;
      out.y = lookY;
      out.zoom = zoom;
      lookX = 0;
      lookY = 0;
      zoom = 1;
    },
    deactivate(): void {
      active = false;
    },
    update(): void {
      const game = client.game;
      const show = active && game !== null && client.state === 'playing' && !client.ui.isBlocking();
      if (show !== shown) {
        shown = show;
        root.hidden = !show;
        reset();
      }
      if (!show || !game) return;
      const focus = game.focus !== null;
      if (focus !== focusShown) {
        focusShown = focus;
        interact.el.hidden = !focus;
        if (!focus) {
          buttons.release(touchCode('interact'));
          interact.el.classList.remove('ra-on');
        }
      }
      if (game.player) syncButtons(game.player);
    },
    dispose(): void {
      canvas.removeEventListener('touchstart', onCanvasStart);
      canvas.removeEventListener('touchmove', onCanvasMove);
      canvas.removeEventListener('touchend', onCanvasEnd);
      canvas.removeEventListener('touchcancel', onCanvasEnd);
      globalThis.removeEventListener('touchstart', onAnyTouch, { capture: true });
      globalThis.removeEventListener('resize', onResize);
      root.remove();
    },
  };
}
