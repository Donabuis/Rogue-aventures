import type { BuildRequest, BuiltLevel } from './builder';

/** Messages between the far layer and its worker. One build runs at a time; results come back in order. */
export type FarRequest = { type: 'init'; seed: number } | { type: 'build'; request: BuildRequest };
export type FarResponse = { type: 'built'; level: BuiltLevel } | { type: 'failed'; message: string };
