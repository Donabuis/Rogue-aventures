/** Global constants shared by simulation, workers and client. Changing these invalidates saves. */

/** Chunk footprint on X and Z, in blocks. Chunks are full-height columns. */
export const CHUNK_SIZE = 32;
export const CHUNK_SHIFT = 5;
export const CHUNK_MASK = CHUNK_SIZE - 1;
/** World height in blocks. Valid block Y is 0 .. WORLD_HEIGHT-1. */
export const WORLD_HEIGHT = 192;
export const CHUNK_AREA = CHUNK_SIZE * CHUNK_SIZE;
export const CHUNK_VOLUME = CHUNK_AREA * WORLD_HEIGHT;
/** Water surface: the top water block sits at SEA_LEVEL - 1, so y < SEA_LEVEL is under water in oceans. */
export const SEA_LEVEL = 64;

/** Fixed simulation rate. Every system updates with dt = TICK_DT. */
export const TICK_RATE = 60;
export const TICK_DT = 1 / TICK_RATE;
export const MAX_TICKS_PER_FRAME = 5;

/** Blocks per second squared. Tuned for snappy action-game jumps rather than realism. */
export const GRAVITY = 30;

/** Real seconds per in-game day (24 game hours). */
export const DAY_LENGTH_SECONDS = 24 * 60;

/** Save format version. Bump when a migration is required. */
export const SAVE_VERSION = 1;

export const GAME_TITLE = 'Rogue Aventures';
