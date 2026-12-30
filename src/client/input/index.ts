import type { Action } from '../../core/input';
import { clamp, wrapAngle } from '../../core/math';
import type { Client } from '../app';
import { isTyping } from '../ui/dom';
import { BindingTable, type Command, MOVE_COMMANDS, MOVE_LABELS, bindingsOf } from './bindings';
import { ButtonTracker, combineMove, digitalMove, writeActions } from './buttons';
import { PAD_BINDS, PAD_PITCH_RATE, PAD_YAW_RATE, createPadState, pickPad, readPad, releasePad } from './gamepad';
import { LockPolicy } from './pointer-lock';
import { TOUCH_ACTIONS, TOUCH_LOOK_RATE, createTouchControls, touchCode } from './touch';
import type { InputApi, MovementBinding } from './types';

export const ZOOM_MIN = 3;
export const ZOOM_MAX = 20;
export const ZOOM_DEFAULT = 9;
/** Near level, looking very slightly down. */
export const PITCH_DEFAULT = -0.12;
export const PITCH_LIMIT = 1.45;
/** Radians of camera turn per pixel of mouse travel, before the sensitivity setting. */
export const MOUSE_LOOK_RATE = 0.0025;
/** Zoom change per wheel notch (100 px of scroll), as a factor. */
const WHEEL_ZOOM = 1.12;
/** Multiplier on the simulation's ranged aim-assist angle per device: thumbs are less precise than a mouse. */
export const AIM_ASSIST_SCALE = { mouse: 1, gamepad: 1.5, touch: 1.8 } as const;
/** Mouse events this soon after a touch are the browser's compatibility events for that touch. */
const TOUCH_MOUSE_GUARD_MS = 800;
/** A context menu event this soon after the right button was released on a canvas drag belongs to that drag. */
const CONTEXT_MENU_GUARD_MS = 400;
/** Seconds between looks for a newly connected gamepad while none is in use. */
const PAD_PROBE = 0.5;

type Device = 'mouse' | 'gamepad' | 'touch';

/**
 * Client input. Keyboard, mouse buttons, gamepad buttons and touch buttons all feed one button tracker as codes;
 * the binding table says which codes drive which action, and once per frame the result is written to `game.input`
 * together with movement, the camera angles and the device's aim-assist scale. The mouse turns the camera through
 * pointer lock, or by dragging where the browser will not grant it.
 */
export function createInput(client: Client): InputApi {
  const canvas = client.canvas;
  const buttons = new ButtonTracker();
  const keyHandlers = new Set<(code: string, ev: KeyboardEvent) => void>();
  const pad = createPadState();
  const move = { x: 0, y: 0 };
  const look = { x: 0, y: 0, zoom: 1 };
  const lock = new LockPolicy(typeof canvas.requestPointerLock === 'function' && typeof document.exitPointerLock === 'function');

  const table = new BindingTable((command: Command): readonly string[] => {
    if ((MOVE_COMMANDS as readonly string[]).includes(command)) return [];
    const action = command as Action;
    const extra = [...(PAD_BINDS[action] ?? [])];
    if (TOUCH_ACTIONS.includes(action)) extra.push(touchCode(action));
    return extra;
  });
  const codesOf = (action: Action): readonly string[] => table.of(action);

  let device: Device = 'mouse';
  let mouseX = 0;
  let mouseY = 0;
  /** The first movement report after the pointer is captured can carry a stale jump. */
  let skipMouseMove = false;
  let lastTouchAt = -Infinity;
  let rightReleasedAt = -Infinity;
  let padProbe = 0;
  let padPresent = false;
  let padsBroken = false;

  const gameHasInput = (): boolean => client.game !== null && client.state === 'playing' && !client.ui.isBlocking();
  const locked = (): boolean => document.pointerLockElement === canvas;
  const afterTouch = (): boolean => performance.now() - lastTouchAt < TOUCH_MOUSE_GUARD_MS;

  /** Report a key to the menu handlers on behalf of a device that has no keyboard. */
  const uiKey = (code: string): void => {
    const ev = new KeyboardEvent('keydown', { code, key: code });
    for (const h of keyHandlers) h(code, ev);
  };

  const touch = createTouchControls(client, buttons, uiKey, () => {
    lastTouchAt = performance.now();
    device = 'touch';
  });

  function useMouse(): void {
    if (afterTouch()) return;
    device = 'mouse';
    touch.deactivate();
  }

  function requestLock(fromGesture: boolean): void {
    if (lock.mode !== 'lock' || locked()) return;
    lock.requested(fromGesture);
    try {
      const result = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      // Newer browsers answer with a promise, older ones only with a 'pointerlockerror' event.
      result?.catch?.((err: unknown) => lock.refused((err as { name?: string } | null)?.name));
    } catch (err) {
      lock.refused((err as { name?: string } | null)?.name);
    }
  }

  const onKeyDown = (ev: KeyboardEvent): void => {
    const typing = isTyping(ev.target);
    if (!typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && gameHasInput() && table.preventsDefault(ev.code)) ev.preventDefault();
    if (ev.repeat) return;
    if (!typing) {
      buttons.press(ev.code);
      useMouse();
    }
    for (const h of keyHandlers) h(ev.code, ev);
  };
  const onKeyUp = (ev: KeyboardEvent): void => buttons.release(ev.code);
  const onMouseDown = (ev: MouseEvent): void => {
    if (afterTouch()) return;
    useMouse();
    buttons.press(`Mouse${ev.button}`);
    // The middle button would start the browser's auto-scroll.
    if (ev.button === 1) ev.preventDefault();
    if (gameHasInput()) requestLock(true);
  };
  const onMouseUp = (ev: MouseEvent): void => {
    if (ev.button === 2 && buttons.isDown('Mouse2')) rightReleasedAt = performance.now();
    buttons.release(`Mouse${ev.button}`);
  };
  const onMouseMove = (ev: MouseEvent): void => {
    if (skipMouseMove) {
      skipMouseMove = false;
      return;
    }
    // Captured, the mouse always turns the camera; otherwise only while a button that went down on the canvas is held.
    if (!locked() && !(buttons.isDown('Mouse0') || buttons.isDown('Mouse1') || buttons.isDown('Mouse2'))) return;
    mouseX += ev.movementX;
    mouseY += ev.movementY;
  };
  const onWheel = (ev: WheelEvent): void => {
    ev.preventDefault();
    if (!gameHasInput()) return;
    const pixels = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaMode === 2 ? ev.deltaY * 300 : ev.deltaY;
    api.zoom = clamp(api.zoom * Math.pow(WHEEL_ZOOM, clamp(pixels, -300, 300) / 100), ZOOM_MIN, ZOOM_MAX);
  };
  const onBlur = (): void => {
    buttons.releaseAll();
    mouseX = 0;
    mouseY = 0;
  };
  const onLockChange = (): void => {
    if (locked()) {
      lock.granted();
      skipMouseMove = true;
    }
  };
  const onLockError = (): void => lock.refused(undefined);
  const onPadConnected = (): void => {
    padProbe = 0;
  };
  // A right-button drag can end over the interface: the menu that some systems open on release must not appear there either.
  const noContext = (ev: Event): void => {
    if (ev.currentTarget === canvas || buttons.isDown('Mouse2') || performance.now() - rightReleasedAt < CONTEXT_MENU_GUARD_MS) ev.preventDefault();
  };

  globalThis.addEventListener('keydown', onKeyDown);
  globalThis.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  globalThis.addEventListener('mouseup', onMouseUp);
  globalThis.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', noContext);
  globalThis.addEventListener('contextmenu', noContext);
  globalThis.addEventListener('blur', onBlur);
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('pointerlockerror', onLockError);
  globalThis.addEventListener('gamepadconnected', onPadConnected);

  /** Read the gamepad, if there is one. While none is in use this only looks for one twice a second. */
  function pollPad(dt: number, focus: boolean): void {
    if (padsBroken || typeof navigator.getGamepads !== 'function') return;
    if (!padPresent) {
      padProbe -= dt;
      if (padProbe > 0) return;
      padProbe = PAD_PROBE;
    }
    let found = null;
    try {
      found = pickPad(navigator.getGamepads());
    } catch {
      // A permissions policy can forbid the Gamepad API (embedded frames): stop asking.
      padsBroken = true;
    }
    if (!found) {
      if (padPresent) releasePad(buttons, pad);
      padPresent = false;
      return;
    }
    padPresent = true;
    readPad(found, buttons, pad, focus, uiKey);
    if (pad.used) {
      device = 'gamepad';
      touch.deactivate();
    }
  }

  const api: InputApi = {
    zoom: ZOOM_DEFAULT,
    yaw: 0,
    pitch: PITCH_DEFAULT,
    get pointerLocked(): boolean {
      return locked();
    },
    get touchActive(): boolean {
      return touch.active;
    },
    get gamepadActive(): boolean {
      return device === 'gamepad';
    },
    get lookMode(): 'lock' | 'drag' {
      return lock.mode;
    },
    requestPointerLock(): void {
      if (!touch.active) requestLock(false);
    },
    exitPointerLock(): void {
      if (locked()) document.exitPointerLock();
    },
    isHeld(action: Action): boolean {
      return buttons.anyDown(table.of(action));
    },
    onKey(handler) {
      keyHandlers.add(handler);
      return () => keyHandlers.delete(handler);
    },
    bindingsFor: (action: string): string[] => [...bindingsOf(action, client.settings.keybinds)],
    gamepadBindingsFor: (action: string): string[] => (PAD_BINDS[action as Action] ?? []).map((code) => code.split(':')[0] as string),
    movementBindings(): MovementBinding[] {
      return MOVE_COMMANDS.map((id) => ({ id, label: MOVE_LABELS[id], codes: [...bindingsOf(id, client.settings.keybinds)] }));
    },
    update(dt: number): void {
      const game = client.game;
      table.refresh(client.settings.keybinds);
      pollPad(dt, game !== null && game.focus !== null);
      touch.update();
      touch.consumeLook(look);
      if (!game) {
        buttons.endFrame();
        mouseX = 0;
        mouseY = 0;
        return;
      }
      const input = game.input;
      const blocked = !gameHasInput();
      input.blocked = blocked;
      if (blocked) {
        input.moveX = 0;
        input.moveZ = 0;
      } else {
        const sens = client.settings.mouseSensitivity;
        const invert = client.settings.invertY ? -1 : 1;
        const yaw = (mouseX * MOUSE_LOOK_RATE + look.x * TOUCH_LOOK_RATE) * sens + pad.lookX * PAD_YAW_RATE * sens * dt;
        const pitch = (mouseY * MOUSE_LOOK_RATE + look.y * TOUCH_LOOK_RATE) * sens + pad.lookY * PAD_PITCH_RATE * sens * dt;
        api.yaw -= yaw;
        api.pitch -= pitch * invert;
        if (look.zoom !== 1) api.zoom *= look.zoom;

        digitalMove(
          move, buttons.anyDown(table.of('moveForward')), buttons.anyDown(table.of('moveBack')),
          buttons.anyDown(table.of('moveLeft')), buttons.anyDown(table.of('moveRight')),
        );
        combineMove(move, move.x, move.y, pad.moveX, pad.moveY, touch.moveX, touch.moveY);
        input.moveX = move.x;
        input.moveZ = move.y;
      }
      mouseX = 0;
      mouseY = 0;
      // Menus may set the angles and the zoom directly: keep whatever is there in range.
      api.yaw = wrapAngle(api.yaw);
      api.pitch = clamp(api.pitch, -PITCH_LIMIT, PITCH_LIMIT);
      api.zoom = clamp(api.zoom, ZOOM_MIN, ZOOM_MAX);
      input.cameraYaw = api.yaw;
      input.cameraPitch = api.pitch;
      input.aimAssist = AIM_ASSIST_SCALE[device];
      writeActions(input, buttons, codesOf, blocked);
      buttons.endFrame();
    },
    dispose(): void {
      globalThis.removeEventListener('keydown', onKeyDown);
      globalThis.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousedown', onMouseDown);
      globalThis.removeEventListener('mouseup', onMouseUp);
      globalThis.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', noContext);
      globalThis.removeEventListener('contextmenu', noContext);
      globalThis.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerlockerror', onLockError);
      globalThis.removeEventListener('gamepadconnected', onPadConnected);
      touch.dispose();
      keyHandlers.clear();
    },
  };
  return api;
}
