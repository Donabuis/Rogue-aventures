import type { EventBus } from '../../core/events';
import type { Entity, EntityKind } from '../../core/entity';
import type { Vec3 } from '../../core/math';

const CELL = 16;
const cellKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/**
 * Owns every entity. Removal is deferred to the end of the tick so systems can iterate safely.
 * A coarse XZ grid, rebuilt each tick, makes radius queries cheap.
 */
export class EntityManager {
  private readonly list: Entity[] = [];
  private readonly byId = new Map<number, Entity>();
  private readonly grid = new Map<number, Entity[]>();
  private nextId = 1;
  private pendingRemoval = false;

  constructor(private readonly events: EventBus) {}

  /** Create and register an entity. `init` may supply any components. */
  create(kind: EntityKind, def: string, pos: Vec3, init: Partial<Entity> = {}): Entity {
    const e: Entity = {
      name: def,
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      prevYaw: init.yaw ?? 0,
      pitch: 0,
      age: 0,
      removed: false,
      persistent: false,
      ...init,
      id: this.nextId++,
      kind,
      def,
      pos: { x: pos.x, y: pos.y, z: pos.z },
      prevPos: { x: pos.x, y: pos.y, z: pos.z },
    };
    this.list.push(e);
    this.byId.set(e.id, e);
    this.insert(e);
    this.events.emit('entity:added', { entity: e });
    return e;
  }

  /** Re-insert a saved entity, keeping its id. */
  restore(e: Entity): Entity {
    e.removed = false;
    this.list.push(e);
    this.byId.set(e.id, e);
    if (e.id >= this.nextId) this.nextId = e.id + 1;
    this.insert(e);
    this.events.emit('entity:added', { entity: e });
    return e;
  }

  /** Mark for removal. The entity disappears from queries at the end of the current tick. */
  remove(e: Entity): void {
    if (e.removed) return;
    e.removed = true;
    this.pendingRemoval = true;
    this.events.emit('entity:removed', { entity: e });
  }

  get(id: number | null | undefined): Entity | undefined {
    if (id == null) return undefined;
    const e = this.byId.get(id);
    return e && !e.removed ? e : undefined;
  }

  /** Live array of all entities, including ones marked removed this tick. Do not mutate. */
  all(): readonly Entity[] {
    return this.list;
  }

  ofKind(kind: EntityKind): Entity[] {
    const out: Entity[] = [];
    for (const e of this.list) if (e.kind === kind && !e.removed) out.push(e);
    return out;
  }

  get count(): number {
    return this.list.length;
  }

  /** Entities within `radius` (3D distance) of a point, optionally filtered. Unordered. */
  queryRadius(pos: Vec3, radius: number, filter?: (e: Entity) => boolean, out: Entity[] = []): Entity[] {
    const r2 = radius * radius;
    const c0x = Math.floor((pos.x - radius) / CELL);
    const c1x = Math.floor((pos.x + radius) / CELL);
    const c0z = Math.floor((pos.z - radius) / CELL);
    const c1z = Math.floor((pos.z + radius) / CELL);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const cell = this.grid.get(cellKey(cx, cz));
        if (!cell) continue;
        for (const e of cell) {
          if (e.removed) continue;
          const dx = e.pos.x - pos.x;
          const dy = e.pos.y - pos.y;
          const dz = e.pos.z - pos.z;
          if (dx * dx + dy * dy + dz * dz <= r2 && (!filter || filter(e))) out.push(e);
        }
      }
    }
    return out;
  }

  /** Nearest entity within `radius` passing the filter. */
  nearest(pos: Vec3, radius: number, filter?: (e: Entity) => boolean): Entity | null {
    let best: Entity | null = null;
    let bestD = Infinity;
    for (const e of this.queryRadius(pos, radius, filter)) {
      const dx = e.pos.x - pos.x;
      const dy = e.pos.y - pos.y;
      const dz = e.pos.z - pos.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /** Called by the game at the start of each tick: store previous transforms and rebuild the grid. */
  beginTick(dt: number): void {
    this.grid.clear();
    for (const e of this.list) {
      if (e.removed) continue;
      e.prevPos.x = e.pos.x;
      e.prevPos.y = e.pos.y;
      e.prevPos.z = e.pos.z;
      e.prevYaw = e.yaw;
      e.age += dt;
      this.insert(e);
    }
  }

  /** Called by the game at the end of each tick: drop removed entities. */
  endTick(): void {
    if (!this.pendingRemoval) return;
    this.pendingRemoval = false;
    let w = 0;
    for (let r = 0; r < this.list.length; r++) {
      const e = this.list[r] as Entity;
      if (e.removed) this.byId.delete(e.id);
      else this.list[w++] = e;
    }
    this.list.length = w;
  }

  /** Remove everything without emitting events (used when loading a save). */
  clear(): void {
    this.list.length = 0;
    this.byId.clear();
    this.grid.clear();
  }

  setNextId(id: number): void {
    this.nextId = Math.max(this.nextId, id);
  }

  private insert(e: Entity): void {
    const key = cellKey(Math.floor(e.pos.x / CELL), Math.floor(e.pos.z / CELL));
    const cell = this.grid.get(key);
    if (cell) cell.push(e);
    else this.grid.set(key, [e]);
  }
}
