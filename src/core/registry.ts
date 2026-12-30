/**
 * Keyed content registry. All game content (items, creatures, abilities, recipes, ...) is plain
 * data registered here, which is what makes JSON content packs (mods) possible.
 */
export class Registry<T extends { key: string }> {
  private readonly map = new Map<string, T>();
  private list: T[] = [];

  constructor(readonly name: string) {}

  /** Register a definition. A later registration with the same key replaces the earlier one (mods override). */
  register(def: T): T {
    if (!def.key) throw new Error(`[${this.name}] definition without key`);
    if (this.map.has(def.key)) this.list = this.list.filter((d) => d.key !== def.key);
    this.map.set(def.key, def);
    this.list.push(def);
    return def;
  }

  registerAll(defs: readonly T[]): void {
    for (const d of defs) this.register(d);
  }

  /** Get a definition or throw. Use `find` when absence is expected. */
  get(key: string): T {
    const d = this.map.get(key);
    if (!d) throw new Error(`[${this.name}] unknown key "${key}"`);
    return d;
  }

  find(key: string | undefined | null): T | undefined {
    return key ? this.map.get(key) : undefined;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  all(): readonly T[] {
    return this.list;
  }

  keys(): string[] {
    return this.list.map((d) => d.key);
  }

  get size(): number {
    return this.list.length;
  }
}
