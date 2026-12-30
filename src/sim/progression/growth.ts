import { LEVEL_CAP } from '../balance';
import { STAT_DEFAULTS } from '../stats/stats';
import type { ClassDef } from './types';

export const clampLevel = (level: number): number => Math.min(LEVEL_CAP, Math.max(1, Math.floor(level) || 1));

/** Base stats of a class at a level: the stat defaults, the class's level 1 stats, and its growth. Fills and returns `out`. */
export function classStatsAt(cls: ClassDef, level: number, out: Record<string, number> = {}): Record<string, number> {
  const base = cls.baseStats as Record<string, number>;
  const growth = cls.perLevel as Record<string, number>;
  const steps = clampLevel(level) - 1;
  for (const k in STAT_DEFAULTS) out[k] = STAT_DEFAULTS[k] as number;
  for (const k in base) out[k] = base[k] as number;
  for (const k in growth) out[k] = (out[k] ?? 0) + (growth[k] as number) * steps;
  return out;
}

/** Skill points granted on reaching `level`: one, plus a bonus point on every fifth level. */
export const skillPointsForLevel = (level: number): number => (level % 5 === 0 ? 2 : 1);

/** Skill points a class has earned in total by `level`. */
export const totalSkillPointsAt = (level: number): number => level - 1 + Math.floor(level / 5);
