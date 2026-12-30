/**
 * Typed event bus. Modules communicate through events instead of importing each other.
 *
 * `GameEvents` is the map of event name -> payload. The base events live in
 * `src/core/event-types.ts`. A module that needs a new event adds it from its own
 * `types.ts` by declaration merging, so no shared file has to be edited:
 *
 *   declare module '../../core/events' {
 *     interface GameEvents { 'mymodule:thing': { value: number } }
 *   }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface GameEvents {}

export type EventName = keyof GameEvents;
export type EventHandler<K extends EventName> = (payload: GameEvents[K]) => void;

export class EventBus {
  private readonly handlers = new Map<string, Array<(payload: never) => void>>();

  /** Subscribe. Returns an unsubscribe function. */
  on<K extends EventName>(type: K, handler: EventHandler<K>): () => void {
    const key = type as string;
    const list = this.handlers.get(key);
    // Copy-on-write so emitting while (un)subscribing is safe.
    this.handlers.set(key, list ? [...list, handler as (payload: never) => void] : [handler as (payload: never) => void]);
    return () => this.off(type, handler);
  }

  once<K extends EventName>(type: K, handler: EventHandler<K>): () => void {
    const off = this.on(type, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off<K extends EventName>(type: K, handler: EventHandler<K>): void {
    const key = type as string;
    const list = this.handlers.get(key);
    if (!list) return;
    const next = list.filter((h) => h !== (handler as unknown));
    if (next.length) this.handlers.set(key, next);
    else this.handlers.delete(key);
  }

  emit<K extends EventName>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers.get(type as string);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      try {
        (list[i] as unknown as EventHandler<K>)(payload);
      } catch (err) {
        // One faulty listener must not break the simulation tick.
        console.error(`[events] handler for "${String(type)}" threw`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}
