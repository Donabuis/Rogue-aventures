/** Settings: game, controls (with key rebinding), audio and interface. Changes apply live and persist. */
import { ACTIONS } from '../../../core/input';
import type { Settings } from '../../settings';
import type { UiContext } from '../context';
import { button, h } from '../dom';
import { actionLabel, keyLabel } from '../format';
import { BIND_SLOTS, findConflicts, setBinding } from '../keybinds';
import { MINIMAP_ZOOMS, UI_SCALE_MAX, UI_SCALE_MIN } from '../prefs';
import type { PanelContext, PanelDef } from '../types';
import { type Windows, panelBindKey } from '../windows';

type Tab = 'game' | 'controls' | 'audio' | 'interface';
const TABS: Array<[Tab, string]> = [['game', 'Game'], ['controls', 'Controls'], ['audio', 'Audio'], ['interface', 'Interface']];

type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const percent = (v: number): string => `${Math.round(v * 100)}%`;

export function settingsPanel(ui: UiContext, windows: Windows): PanelDef {
  const { client } = ui;
  const settings = client.settings;
  let tab: Tab = 'game';
  let stopCapture: (() => void) | null = null;

  const save = (): void => client.saveSettings();

  function field(label: string, control: HTMLElement, value?: HTMLElement): HTMLElement {
    return h('div', 'ra-setting', h('span', 'ra-setting-label', label), control, value ?? null);
  }

  function rangeInput(min: number, max: number, step: number, value: number): HTMLInputElement {
    const input = h('input', 'ra-range');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    return input;
  }

  function slider(label: string, key: NumberKey, min: number, max: number, step: number, format: (v: number) => string): HTMLElement {
    const input = rangeInput(min, max, step, settings[key]);
    input.setAttribute('aria-label', label);
    const out = h('span', 'ra-setting-value', format(settings[key]));
    input.addEventListener('input', () => {
      settings[key] = Number(input.value);
      out.textContent = format(settings[key]);
      save();
    });
    return field(label, input, out);
  }

  function toggleControl(label: string, checked: boolean, onChange: (on: boolean) => void): HTMLElement {
    const box = h('input', 'ra-check');
    box.type = 'checkbox';
    box.checked = checked;
    const wrap = h('label', `ra-toggle${checked ? ' ra-on' : ''}`, box, h('span', 'ra-toggle-box'), h('span', 'ra-setting-label', label));
    box.addEventListener('change', () => {
      ui.sfx('ui_click');
      wrap.classList.toggle('ra-on', box.checked);
      onChange(box.checked);
    });
    return h('div', 'ra-setting ra-setting-toggle', wrap);
  }

  const toggle = (label: string, key: BoolKey): HTMLElement =>
    toggleControl(label, settings[key], (on) => {
      settings[key] = on;
      save();
    });

  function segmented<T extends string | number>(label: string, options: Array<[T, string]>, current: T, onPick: (value: T) => void): HTMLElement {
    const row = h('div', 'ra-segment');
    const buttons: HTMLButtonElement[] = [];
    for (const [value, text] of options) {
      const b = h('button', `ra-segment-btn${value === current ? ' ra-selected' : ''}`, text);
      b.type = 'button';
      b.addEventListener('click', () => {
        ui.sfx('ui_click');
        for (const other of buttons) other.classList.toggle('ra-selected', other === b);
        onPick(value);
      });
      buttons.push(b);
      row.append(b);
    }
    return field(label, row);
  }

  function renderGame(box: HTMLElement): void {
    box.append(
      slider('View distance', 'viewDistance', 3, 12, 1, (v) => `${v} chunks`),
      slider('Field of view', 'fov', 50, 110, 1, (v) => `${v}°`),
      segmented<Settings['quality']>('Quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], settings.quality, (value) => {
        settings.quality = value;
        save();
      }),
      toggle('Shadows', 'shadows'),
      toggle('Glow around lights', 'bloom'),
      h('p', 'ra-note', 'Shadows and glow are drawn on medium and high quality only.'),
      toggle('Distant landscape', 'farTerrain'),
      toggle('Camera shake', 'cameraShake'),
      toggle('Show FPS and chunk statistics', 'showFps'),
      slider('Autosave', 'autosaveMinutes', 0, 15, 1, (v) => (v === 0 ? 'Off' : `every ${v} min`)),
    );
  }

  function renderAudio(box: HTMLElement): void {
    box.append(
      slider('Master volume', 'masterVolume', 0, 1, 0.05, percent),
      slider('Music', 'musicVolume', 0, 1, 0.05, percent),
      slider('Effects', 'sfxVolume', 0, 1, 0.05, percent),
    );
  }

  function renderInterface(box: HTMLElement): void {
    const input = rangeInput(UI_SCALE_MIN, UI_SCALE_MAX, 0.05, ui.prefs.uiScale);
    input.setAttribute('aria-label', 'Interface scale');
    const out = h('span', 'ra-setting-value', percent(ui.prefs.uiScale));
    input.addEventListener('input', () => {
      out.textContent = percent(Number(input.value));
    });
    // Applied on release: rescaling while dragging would move the slider under the pointer.
    input.addEventListener('change', () => {
      ui.prefs.uiScale = Number(input.value);
      ui.applyPrefs();
    });
    const zoomNames = ['Near', 'Normal', 'Far'];
    box.append(
      field('Interface scale', input, out),
      segmented<number>('Minimap range', MINIMAP_ZOOMS.map((z, i) => [z, zoomNames[i] ?? `${z}x`]), ui.prefs.minimapZoom, (value) => {
        ui.prefs.minimapZoom = value;
        ui.applyPrefs();
      }),
      h('p', 'ra-note', 'The interface also scales automatically with the size of the window.'),
    );
  }

  function renderControls(box: HTMLElement, ctx: PanelContext): void {
    const commands: Array<{ id: string; label: string; codes: string[] }> = [];
    for (const m of client.input.movementBindings()) commands.push(m);
    for (const action of ACTIONS) commands.push({ id: action, label: actionLabel(action), codes: client.input.bindingsFor(action) });
    for (const def of windows.defs()) {
      if (def.hotkey) commands.push({ id: panelBindKey(def.id), label: `Open ${def.title}`, codes: windows.hotkeyCodes(def) });
    }
    const labels = new Map(commands.map((c) => [c.id, c.label]));
    const conflicts = findConflicts(new Map(commands.map((c) => [c.id, c.codes])));

    const list = h('div', 'ra-binds');
    for (const cmd of commands) {
      const row = h('div', 'ra-bind', h('span', 'ra-bind-label', cmd.label));
      const clash = conflicts.get(cmd.id);
      for (let slot = 0; slot < BIND_SLOTS; slot++) {
        const code = cmd.codes[slot];
        const chip = h('button', `ra-bind-key${code ? '' : ' ra-bind-empty'}`, code ? keyLabel(code) : slot === 0 ? 'Unbound' : 'Add');
        chip.type = 'button';
        chip.title = 'Click, then press a key or mouse button. Backspace clears, Esc cancels.';
        chip.addEventListener('click', () => {
          ui.sfx('ui_click');
          capture(chip, cmd.id, cmd.codes, slot, ctx);
        });
        row.append(chip);
      }
      if (clash) {
        row.classList.add('ra-bind-conflict');
        row.append(h('span', 'ra-bind-warning', `Shared with ${clash.map((id) => labels.get(id) ?? id).join(', ')}`));
      }
      list.append(row);
    }

    const reset = button('Reset to defaults', () => {
      ui.sfx('ui_click');
      for (const key of Object.keys(settings.keybinds)) delete settings.keybinds[key];
      save();
      ctx.rerender();
    }, { icon: 'cross' });

    box.append(
      slider('Mouse sensitivity', 'mouseSensitivity', 0.2, 3, 0.05, (v) => `${v.toFixed(2)}x`),
      toggle('Invert vertical look', 'invertY'),
      h('h3', 'ra-heading', 'Key bindings'),
      conflicts.size
        ? h('p', 'ra-note ra-warn', `${conflicts.size} commands share a key. They will all trigger together.`)
        : h('p', 'ra-note', 'Click a key to rebind it. Each command can have two keys.'),
      list,
      h('div', 'ra-row-end', reset),
    );
  }

  /** Wait for the next key or mouse button and bind it to one slot of a command. */
  function capture(chip: HTMLElement, id: string, codes: string[], slot: number, ctx: PanelContext): void {
    stopCapture?.();
    chip.classList.add('ra-bind-listening');
    chip.textContent = 'Press a key';

    const finish = (code: string | null | undefined): void => {
      stopCapture?.();
      if (code !== undefined) {
        settings.keybinds[id] = setBinding(codes, slot, code);
        save();
      }
      ctx.rerender();
    };
    const onKey = (ev: KeyboardEvent): void => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.code === 'Escape') finish(undefined);
      else if (ev.code === 'Backspace' || ev.code === 'Delete') finish(null);
      else if (ev.code) finish(ev.code);
    };
    const swallow = (ev: Event): void => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const onMouse = (ev: MouseEvent): void => {
      swallow(ev);
      // The click and context menu that follow this press must not reach the panel underneath.
      globalThis.addEventListener('click', swallow, { capture: true, once: true });
      if (ev.button === 2) globalThis.addEventListener('contextmenu', swallow, { capture: true, once: true });
      finish(`Mouse${ev.button}`);
    };
    globalThis.addEventListener('keydown', onKey, true);
    globalThis.addEventListener('mousedown', onMouse, true);
    stopCapture = (): void => {
      globalThis.removeEventListener('keydown', onKey, true);
      globalThis.removeEventListener('mousedown', onMouse, true);
      stopCapture = null;
    };
  }

  return {
    id: 'settings',
    title: 'Settings',
    icon: 'gear',
    blocking: true,
    menu: true,
    width: 'normal',
    render(container, ctx): void {
      stopCapture?.();
      const tabs = h('div', 'ra-tabs');
      for (const [id, label] of TABS) {
        const b = h('button', `ra-tab${id === tab ? ' ra-selected' : ''}`, label);
        b.type = 'button';
        b.addEventListener('click', () => {
          ui.sfx('ui_tab');
          tab = id;
          ctx.rerender();
        });
        tabs.append(b);
      }
      const box = h('div', 'ra-settings');
      if (tab === 'game') renderGame(box);
      else if (tab === 'controls') renderControls(box, ctx);
      else if (tab === 'audio') renderAudio(box);
      else renderInterface(box);
      container.append(tabs, box);
    },
    onClose(): void {
      stopCapture?.();
    },
  };
}
