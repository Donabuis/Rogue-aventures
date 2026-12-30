import './event-types';
import { SAVE_VERSION, TICK_DT } from './constants';
import type { Entity } from './entity';
import type { Focus } from './event-types';
import { EventBus } from './events';
import { type InputState, clearInputEdges, createInputState } from './input';
import { Rng, hash32 } from './rng';
import type { System } from './system';
import { loadContent } from '../content/load';
import { EntityManager } from '../sim/entities/manager';
import { World } from '../sim/world/world';
import { createWorldGenerator } from '../sim/world/generator';
import { installSystems } from '../sim/systems';
import { type NewCharacter, createPlayerEntity } from '../sim/player/factory';
import type { PhysicsApi } from '../sim/physics/types';
import type { CombatApi } from '../sim/combat/types';
import type { ItemsApi } from '../sim/items/types';
import type { ProgressionApi } from '../sim/progression/types';
import type { SpawnApi } from '../sim/creatures/types';
import type { NpcApi } from '../sim/npcs/types';
import type { QuestApi } from '../sim/quests/types';
import type { WardenApi } from '../sim/wardens/types';
import type { PlacesApi } from '../sim/places/types';
import type { BuildingApi } from '../sim/building/types';
import type { PetsApi } from '../sim/pets/types';

export interface GameOptions {
  seed: number;
}

export interface GameTime {
  tick: number;
  /** Simulated seconds since the world was created. */
  elapsed: number;
  /** 0..1 through the day: 0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset. */
  dayTime: number;
  day: number;
  /** Multiplier on the day/night clock only (1 = normal). */
  timeScale: number;
}

export interface SaveData {
  version: number;
  seed: number;
  time: GameTime;
  flags: Record<string, number>;
  rngState: number;
  edits: Array<[number, number[]]>;
  /** Persistent entities (the player, pets, placed objects). */
  entities: Entity[];
  playerId: number | null;
  systems: Record<string, unknown>;
}

/**
 * The simulation: world, entities, systems and module APIs. It has no dependency on the DOM or
 * three.js, so it runs identically in the browser, in a worker and in Node tests.
 */
export class Game {
  readonly seed: number;
  readonly events = new EventBus();
  readonly entities: EntityManager;
  readonly world: World;
  /** Gameplay randomness. Its state is saved, so reloading does not reroll outcomes. */
  readonly rng: Rng;
  /** Input of the local player for the next tick. Written by the client. */
  readonly input: InputState = createInputState();
  readonly time: GameTime = { tick: 0, elapsed: 0, dayTime: 0.32, day: 1, timeScale: 1 };
  /** Persistent world flags shared by systems (opened chests, liberated zones, one-time events). */
  readonly flags: Record<string, number> = {};
  /** The local player character, once spawned. */
  player: Entity | null = null;
  /** What the player is looking at and can interact with. */
  focus: Focus | null = null;
  paused = false;

  // Module APIs, assigned by installSystems.
  physics!: PhysicsApi;
  combat!: CombatApi;
  items!: ItemsApi;
  progression!: ProgressionApi;
  spawner!: SpawnApi;
  npcs!: NpcApi;
  quests!: QuestApi;
  wardens!: WardenApi;
  places!: PlacesApi;
  building!: BuildingApi;
  pets!: PetsApi;

  private readonly systems: System[] = [];
  private readonly systemByName = new Map<string, System>();

  constructor(opts: GameOptions) {
    loadContent();
    this.seed = opts.seed >>> 0;
    this.rng = new Rng(hash32(this.seed ^ 0x5bd1e995));
    this.entities = new EntityManager(this.events);
    this.world = new World(this.seed, createWorldGenerator(this.seed), this.events);
    installSystems(this);
    for (const s of this.systems) s.init?.();
  }

  addSystem<T extends System>(system: T): T {
    if (this.systemByName.has(system.name)) throw new Error(`duplicate system "${system.name}"`);
    this.systems.push(system);
    this.systemByName.set(system.name, system);
    return system;
  }

  getSystem<T extends System = System>(name: string): T | undefined {
    return this.systemByName.get(name) as T | undefined;
  }

  /** Advance the simulation by exactly one fixed step. */
  tick(): void {
    if (this.paused) return;
    this.entities.beginTick(TICK_DT);
    for (let i = 0; i < this.systems.length; i++) (this.systems[i] as System).update(TICK_DT);
    this.entities.endTick();
    this.time.tick++;
    this.time.elapsed += TICK_DT;
    clearInputEdges(this.input);
  }

  /** Run several ticks. For tests and fast-forwarding. */
  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /** Create the local player at the world spawn (or a given position) and announce it. */
  spawnPlayer(character: NewCharacter, at?: { x: number; y: number; z: number }): Entity {
    const pos = at ?? this.world.generator.findSpawn();
    const player = createPlayerEntity(this, pos, character);
    this.player = player;
    this.progression.refresh(player);
    this.events.emit('player:spawned', { player });
    return player;
  }

  /** Snapshot everything needed to resume this world. The result is plain JSON. */
  save(): SaveData {
    const systems: Record<string, unknown> = {};
    for (const s of this.systems) {
      const data = s.save?.();
      if (data !== undefined) systems[s.name] = data;
    }
    const entities = this.entities.all().filter((e) => e.persistent && !e.removed);
    return JSON.parse(
      JSON.stringify({
        version: SAVE_VERSION, seed: this.seed, time: this.time, flags: this.flags, rngState: this.rng.state,
        edits: this.world.serializeEdits(), entities, playerId: this.player?.id ?? null, systems,
      }),
    ) as SaveData;
  }

  /** Restore a snapshot into this (freshly constructed, same seed) game. */
  load(data: SaveData): void {
    if (data.seed >>> 0 !== this.seed) throw new Error('save belongs to a different world seed');
    Object.assign(this.time, data.time);
    for (const k of Object.keys(this.flags)) delete this.flags[k];
    Object.assign(this.flags, data.flags);
    this.rng.state = data.rngState >>> 0;
    this.world.loadEdits(data.edits ?? []);
    this.entities.clear();
    this.player = null;
    for (const e of data.entities ?? []) {
      this.entities.restore(e);
      if (e.id === data.playerId) this.player = e;
    }
    for (const s of this.systems) {
      const d = data.systems?.[s.name];
      if (d !== undefined) s.load?.(d);
    }
    if (this.player) {
      this.progression.refresh(this.player);
      this.events.emit('player:spawned', { player: this.player });
    }
  }

  dispose(): void {
    for (const s of this.systems) s.dispose?.();
    this.events.clear();
  }
}
