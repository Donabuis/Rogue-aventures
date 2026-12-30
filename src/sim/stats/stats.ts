import type { Entity } from '../../core/entity';
import { clamp } from '../../core/math';
import type { StatKey, StatMod, StatsComponent, Vitals } from './types';

/** Baseline for every stat a combatant may read. Missing stats read as 0. */
export const STAT_DEFAULTS: Record<string, number> = {
  maxHp: 100, maxMp: 50, maxStamina: 100, power: 10, armor: 0, resist: 0, critChance: 0.05, critDamage: 1.5,
  haste: 0, moveSpeed: 1, hpRegen: 0.5, mpRegen: 2, staminaRegen: 22, lifesteal: 0, luck: 0, xpGain: 0, goldFind: 0,
  jumpPower: 1, glideSpeed: 1, climbSpeed: 1, swimSpeed: 1, gatherSpeed: 1, tamePower: 0,
};

export function createStats(base: Partial<Record<StatKey, number>> = {}): StatsComponent {
  const s: StatsComponent = { base: { ...STAT_DEFAULTS, ...(base as Record<string, number>) }, mods: {}, final: {}, dirty: true };
  recomputeStatsComponent(s);
  return s;
}

export function createVitals(stats: StatsComponent): Vitals {
  return { hp: stats.final.maxHp ?? 1, mp: stats.final.maxMp ?? 0, stamina: stats.final.maxStamina ?? 0, hpDelay: 0, mpDelay: 0, staminaDelay: 0 };
}

export function recomputeStatsComponent(s: StatsComponent): void {
  const flat: Record<string, number> = { ...s.base };
  const pct: Record<string, number> = {};
  for (const source in s.mods) {
    const list = s.mods[source];
    if (!list) continue;
    for (const m of list) {
      if (m.add) flat[m.stat] = (flat[m.stat] ?? 0) + m.add;
      if (m.pct) pct[m.stat] = (pct[m.stat] ?? 0) + m.pct;
    }
  }
  const out: Record<string, number> = {};
  for (const k in flat) out[k] = (flat[k] as number) * (1 + (pct[k] ?? 0));
  for (const k in pct) if (!(k in out)) out[k] = 0;
  out.maxHp = Math.max(1, Math.round(out.maxHp ?? 1));
  out.maxMp = Math.max(0, Math.round(out.maxMp ?? 0));
  out.maxStamina = Math.max(0, Math.round(out.maxStamina ?? 0));
  out.critChance = clamp(out.critChance ?? 0, 0, 1);
  out.moveSpeed = Math.max(0.1, out.moveSpeed ?? 1);
  s.final = out;
  s.dirty = false;
}

/** Final value of a stat, 0 when the entity has no stats or the stat is unknown. */
export function getStat(e: Entity, key: StatKey): number {
  const s = e.stats;
  if (!s) return STAT_DEFAULTS[key] ?? 0;
  if (s.dirty) recomputeStats(e);
  return s.final[key] ?? 0;
}

/** Recompute `final` and clamp vitals to the new maximums. */
export function recomputeStats(e: Entity): void {
  const s = e.stats;
  if (!s) return;
  const oldMaxHp = s.final.maxHp ?? 0;
  recomputeStatsComponent(s);
  const v = e.vitals;
  if (v) {
    // Gaining max health also grants the difference, so equipping armour never leaves you "wounded".
    const gained = (s.final.maxHp ?? 0) - oldMaxHp;
    if (gained > 0 && oldMaxHp > 0 && v.hp > 0) v.hp += gained;
    v.hp = Math.min(v.hp, s.final.maxHp ?? v.hp);
    v.mp = Math.min(v.mp, s.final.maxMp ?? v.mp);
    v.stamina = Math.min(v.stamina, s.final.maxStamina ?? v.stamina);
  }
}

/** Replace all modifiers from one source. An empty list removes the source. */
export function setStatMods(e: Entity, source: string, mods: StatMod[]): void {
  const s = e.stats;
  if (!s) return;
  if (mods.length) s.mods[source] = mods;
  else delete s.mods[source];
  s.dirty = true;
}

export function removeStatMods(e: Entity, source: string): void {
  setStatMods(e, source, []);
}

/** Remove every modifier source whose id starts with a prefix (e.g. all "gear:" sources). */
export function removeStatModsByPrefix(e: Entity, prefix: string): void {
  const s = e.stats;
  if (!s) return;
  for (const k of Object.keys(s.mods)) if (k.startsWith(prefix)) delete s.mods[k];
  s.dirty = true;
}

export function setBaseStats(e: Entity, base: Partial<Record<StatKey, number>>): void {
  const s = e.stats;
  if (!s) return;
  Object.assign(s.base, base);
  s.dirty = true;
}

/** Spend stamina if available. Starts the regeneration delay. */
export function spendStamina(e: Entity, amount: number, delay = 0.8): boolean {
  const v = e.vitals;
  if (!v) return true;
  if (v.stamina < amount) return false;
  v.stamina -= amount;
  v.staminaDelay = Math.max(v.staminaDelay, delay);
  return true;
}

/** Drain stamina continuously (sprinting, climbing). Returns false once it is exhausted. */
export function drainStamina(e: Entity, perSecond: number, dt: number, delay = 0.6): boolean {
  const v = e.vitals;
  if (!v) return true;
  v.stamina = Math.max(0, v.stamina - perSecond * dt);
  v.staminaDelay = Math.max(v.staminaDelay, delay);
  return v.stamina > 0;
}

export function spendMana(e: Entity, amount: number, delay = 1.5): boolean {
  const v = e.vitals;
  if (!v) return true;
  if (v.mp < amount) return false;
  v.mp -= amount;
  v.mpDelay = Math.max(v.mpDelay, delay);
  return true;
}
