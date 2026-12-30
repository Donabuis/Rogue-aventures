/**
 * A simulation system. Systems are created once per game by `installSystems` (src/sim/systems.ts),
 * updated in a fixed order every tick with dt = TICK_DT, and may persist state in the save file.
 */
export interface System {
  /** Unique name; also the key of this system's data in the save file. */
  readonly name: string;
  /** Called once after every system has been constructed and the module APIs are assigned. */
  init?(): void;
  update(dt: number): void;
  /** JSON-serializable state to store in the save file, or undefined for none. */
  save?(): unknown;
  /** Restore state produced by `save`. Called after `init`, before the first update. */
  load?(data: unknown): void;
  dispose?(): void;
}
