/** Key binding edits and conflict detection. Pure, so it is covered by unit tests. */

/** Bindings shown per action in the settings panel. */
export const BIND_SLOTS = 2;

/** Put `code` into a slot of an action's binding list (null clears the slot). Duplicates collapse. */
export function setBinding(current: readonly string[], slot: number, code: string | null): string[] {
  const next = current.slice(0, BIND_SLOTS);
  if (code === null) {
    if (slot < next.length) next.splice(slot, 1);
    return next;
  }
  if (slot < next.length) next[slot] = code;
  else next.push(code);
  return next.filter((c, i) => next.indexOf(c) === i);
}

/**
 * Key codes used by more than one command. `bindings` maps a command id to its codes; the result maps
 * each command id to the ids it shares a key with.
 */
export function findConflicts(bindings: ReadonlyMap<string, readonly string[]>): Map<string, string[]> {
  const users = new Map<string, string[]>();
  for (const [id, codes] of bindings) {
    for (const code of new Set(codes)) {
      const list = users.get(code);
      if (list) list.push(id);
      else users.set(code, [id]);
    }
  }
  const out = new Map<string, string[]>();
  for (const ids of users.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const others = out.get(id) ?? [];
      for (const other of ids) if (other !== id && !others.includes(other)) others.push(other);
      out.set(id, others);
    }
  }
  return out;
}
