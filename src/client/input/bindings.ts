import { type Action, ACTIONS } from '../../core/input';

/** Movement directions. Rebindable like actions, under these ids in `settings.keybinds`. */
export const MOVE_COMMANDS = ['moveForward', 'moveBack', 'moveLeft', 'moveRight'] as const;
export type MoveCommand = (typeof MOVE_COMMANDS)[number];
export type Command = MoveCommand | Action;
export const COMMANDS: readonly Command[] = [...MOVE_COMMANDS, ...ACTIONS];

export const MOVE_LABELS: Record<MoveCommand, string> = {
  moveForward: 'Move forward', moveBack: 'Move back', moveLeft: 'Move left', moveRight: 'Move right',
};

/** Keyboard and mouse defaults. Codes are KeyboardEvent.code values, or Mouse0 (left), Mouse1 (middle), Mouse2 (right). */
export const DEFAULT_BINDS: Record<Command, readonly string[]> = {
  moveForward: ['KeyW', 'ArrowUp'], moveBack: ['KeyS', 'ArrowDown'], moveLeft: ['KeyA', 'ArrowLeft'], moveRight: ['KeyD', 'ArrowRight'],
  jump: ['Space'], dodge: ['ControlLeft', 'AltLeft'], sprint: ['ShiftLeft'], attack: ['Mouse0'], special: ['Mouse2'],
  ability1: ['Digit1'], ability2: ['Digit2'], ability3: ['Digit3'], ultimate: ['Digit4'], interact: ['KeyE'],
  quick1: ['KeyQ'], quick2: ['KeyZ'], quick3: ['KeyX'], quick4: ['KeyV'], pet: ['KeyF'], mount: ['KeyR'],
  lockOn: ['Mouse1', 'Tab'], build: ['KeyB'], place: [], remove: [],
};

/** Keys whose browser default (scrolling, focus change) is always suppressed during play, bound or not. */
const ALWAYS_PREVENT: ReadonlySet<string> = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const NONE: readonly string[] = [];
const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Key codes bound to a command: the player's override from `settings.keybinds` when there is one (an empty
 * list means "unbound"), otherwise the default. Unknown commands and malformed overrides resolve safely.
 */
export function bindingsOf(command: string, overrides: Readonly<Record<string, unknown>>): readonly string[] {
  const own = hasOwn(overrides, command) ? overrides[command] : undefined;
  if (Array.isArray(own) && own.every((c) => typeof c === 'string')) return own as string[];
  return hasOwn(DEFAULT_BINDS, command) ? DEFAULT_BINDS[command as Command] : NONE;
}

/**
 * The resolved codes of every command, rebuilt only when `settings.keybinds` changed. The settings UI replaces
 * the list of a command when it is rebound, so comparing list identities each frame is enough and allocates nothing.
 */
export class BindingTable {
  private readonly codes = new Map<string, readonly string[]>();
  private readonly seen: unknown[] = [];
  private readonly used = new Set<string>();

  constructor(private readonly extra: (command: Command) => readonly string[] = () => NONE) {}

  /** Bring the table up to date with the overrides. Returns true when something changed. */
  refresh(overrides: Readonly<Record<string, unknown>>): boolean {
    let dirty = this.codes.size === 0;
    for (let i = 0; i < COMMANDS.length && !dirty; i++) dirty = overrides[COMMANDS[i] as Command] !== this.seen[i];
    if (!dirty) return false;
    this.used.clear();
    for (let i = 0; i < COMMANDS.length; i++) {
      const command = COMMANDS[i] as Command;
      this.seen[i] = overrides[command];
      const keys = bindingsOf(command, overrides);
      for (const code of keys) this.used.add(code);
      const more = this.extra(command);
      this.codes.set(command, more.length > 0 ? [...keys, ...more] : keys);
    }
    return true;
  }

  /** Every code that drives a command: keys and mouse buttons, then the fixed gamepad and touch codes. */
  of(command: Command): readonly string[] {
    return this.codes.get(command) ?? NONE;
  }

  /** The browser's default action for this key must not happen while the game has the input. Function keys always pass. */
  preventsDefault(code: string): boolean {
    if (/^F\d{1,2}$/.test(code)) return false;
    return ALWAYS_PREVENT.has(code) || this.used.has(code);
  }
}
