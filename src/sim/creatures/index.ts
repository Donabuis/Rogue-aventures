/**
 * The creatures module: the roster and its abilities (content/), the behaviour system (ai.ts, with
 * terrain-aware steering in steer.ts) and spawning (spawner.ts).
 */
export { AI_ARCHETYPES, AI_TUNING, createAIComponent, createAISystem } from './ai';
export type { AIArchetype } from './ai';
export { ELITE_PREFIXES, SPAWN_TUNING, createSpawnSystem } from './spawner';
