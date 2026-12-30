import { type Action, ACTIONS } from '../../core/input';
import { clamp } from '../../core/math';
import type { Client } from '../app';
import type { InputApi } from './types';

/**
 * PLACEHOLDER input: WASD + mouse drag / pointer lock, no gamepad or touch, fixed bindings.
 * The input-and-camera module owns and replaces this file.
 */
const DEFAULT_BINDS: Record<string, string[]> = {
  jump: ['Space'], dodge: ['ControlLeft', 'KeyC'], sprint: ['ShiftLeft'], attack: ['Mouse0'], special: ['Mouse2'],
  ability1: ['Digit1'], ability2: ['Digit2'], ability3: ['Digit3'], ultimate: ['Digit4'], interact: ['KeyE'],
  quick1: ['KeyQ'], quick2: ['KeyZ'], quick3: ['KeyX'], quick4: ['KeyV'], pet: ['KeyF'], mount: ['KeyR'],
  lockOn: ['Mouse1'], build: ['KeyB'], place: [], remove: [],
};

export function createInput(client: Client): InputApi {
  const canvas = client.canvas;
  const down = new Set<string>();
  const pressedQueue = new Set<string>();
  const releasedQueue = new Set<string>();
  const keyHandlers = new Set<(code: string, ev: KeyboardEvent) => void>();
  let dragging = false;

  const binds = (action: string): string[] => client.settings.keybinds[action] ?? DEFAULT_BINDS[action] ?? [];
  const press = (code: string): void => {
    if (!down.has(code)) pressedQueue.add(code);
    down.add(code);
  };
  const release = (code: string): void => {
    if (down.delete(code)) releasedQueue.add(code);
  };

  const onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.repeat) return;
    press(ev.code);
    for (const h of keyHandlers) h(ev.code, ev);
    if (ev.code === 'Space' || ev.code === 'Tab') ev.preventDefault();
  };
  const onKeyUp = (ev: KeyboardEvent): void => release(ev.code);
  const onMouseDown = (ev: MouseEvent): void => {
    press(`Mouse${ev.button}`);
    dragging = true;
  };
  const onMouseUp = (ev: MouseEvent): void => {
    release(`Mouse${ev.button}`);
    dragging = false;
  };
  const onMouseMove = (ev: MouseEvent): void => {
    if (!api.pointerLocked && !dragging) return;
    const s = 0.0025 * client.settings.mouseSensitivity;
    api.yaw -= ev.movementX * s;
    api.pitch = clamp(api.pitch - ev.movementY * s * (client.settings.invertY ? -1 : 1), -1.45, 1.45);
  };
  const onWheel = (ev: WheelEvent): void => {
    api.zoom = clamp(api.zoom + Math.sign(ev.deltaY) * 1.2, 2.5, 22);
  };
  const onBlur = (): void => {
    for (const code of [...down]) release(code);
  };
  const noContext = (ev: Event): void => ev.preventDefault();

  globalThis.addEventListener('keydown', onKeyDown);
  globalThis.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousedown', onMouseDown);
  globalThis.addEventListener('mouseup', onMouseUp);
  globalThis.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('wheel', onWheel, { passive: true });
  canvas.addEventListener('contextmenu', noContext);
  globalThis.addEventListener('blur', onBlur);

  const api: InputApi = {
    zoom: 9,
    yaw: 0,
    pitch: -0.35,
    get pointerLocked(): boolean {
      return document.pointerLockElement === canvas;
    },
    requestPointerLock(): void {
      try {
        void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
      } catch {
        // Pointer lock can be refused (sandboxed iframe). Drag-to-look keeps working.
      }
    },
    exitPointerLock(): void {
      if (document.pointerLockElement) document.exitPointerLock();
    },
    isHeld(action: Action): boolean {
      return binds(action).some((c) => down.has(c));
    },
    onKey(handler) {
      keyHandlers.add(handler);
      return () => keyHandlers.delete(handler);
    },
    bindingsFor: (action: string) => binds(action),
    update(): void {
      const game = client.game;
      if (!game) {
        pressedQueue.clear();
        releasedQueue.clear();
        return;
      }
      const input = game.input;
      input.blocked = client.ui.isBlocking();
      const x = (down.has('KeyD') ? 1 : 0) - (down.has('KeyA') ? 1 : 0);
      const z = (down.has('KeyW') ? 1 : 0) - (down.has('KeyS') ? 1 : 0);
      const len = Math.hypot(x, z) || 1;
      input.moveX = x / len;
      input.moveZ = z / len;
      input.cameraYaw = api.yaw;
      input.cameraPitch = api.pitch;
      for (const a of ACTIONS) {
        const codes = binds(a);
        input.held[a] = codes.some((c) => down.has(c));
        if (codes.some((c) => pressedQueue.has(c))) input.pressed[a] = true;
        if (codes.some((c) => releasedQueue.has(c))) input.released[a] = true;
      }
      pressedQueue.clear();
      releasedQueue.clear();
    },
    dispose(): void {
      globalThis.removeEventListener('keydown', onKeyDown);
      globalThis.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('mousedown', onMouseDown);
      globalThis.removeEventListener('mouseup', onMouseUp);
      globalThis.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', noContext);
      globalThis.removeEventListener('blur', onBlur);
    },
  };
  return api;
}
