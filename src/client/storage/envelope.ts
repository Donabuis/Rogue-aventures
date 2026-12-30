/**
 * The save envelope: what is actually written to a slot and to a .rasave file.
 *
 *   { format, version, savedAt, meta, checksum, encoding, data }
 *
 * `data` is the SaveData as JSON text, gzip-compressed when the platform can ('gzip': raw bytes for
 * stores that hold binary values, 'gzip-base64': text for localStorage and files) and plain JSON
 * text otherwise ('json'). `checksum` covers the stored payload, so damage is noticed before
 * anything is decompressed or parsed.
 */
import { SAVE_VERSION } from '../../core/constants';
import type { Entity } from '../../core/entity';
import type { SaveData } from '../../core/game';
import { loadContent } from '../../content/load';
import { createWorldGenerator } from '../../sim/world/generator';
import type { SaveMeta } from './types';

export const SAVE_FORMAT = 'rogue-aventures-save';
export const SAVE_FILE_EXTENSION = '.rasave';

export type SaveEncoding = 'gzip' | 'gzip-base64' | 'json';

export interface SaveEnvelope {
  format: typeof SAVE_FORMAT;
  /** SAVE_VERSION of the game that wrote `data`. */
  version: number;
  /** Milliseconds since the epoch. */
  savedAt: number;
  meta: SaveMeta;
  checksum: string;
  encoding: SaveEncoding;
  data: Uint8Array | string;
}

export type SaveErrorCode = 'invalid' | 'corrupt' | 'newer' | 'unsupported' | 'missing' | 'full' | 'ended';

/** A save that cannot be read or stored. `message` is written for the player. */
export class SaveError extends Error {
  constructor(readonly code: SaveErrorCode, message: string) {
    super(message);
    this.name = 'SaveError';
  }
}

/** Upgrades a save by exactly one version. May change the object it is given. */
export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

/**
 * Upgrades keyed by the version they start from: MIGRATIONS[n] turns a version n save into
 * version n + 1. When SAVE_VERSION is raised, add the step for the previous version here and
 * older saves keep loading.
 */
export const MIGRATIONS: Record<number, Migration> = {};

export interface SaveCodec {
  /** Version the running game reads and writes. */
  version: number;
  migrations: Record<number, Migration>;
}

export const DEFAULT_CODEC: SaveCodec = { version: SAVE_VERSION, migrations: MIGRATIONS };

export interface EncodeOptions {
  /** Try gzip. False forces plain JSON. */
  compress: boolean;
  /** The destination holds binary values; otherwise compressed data is base64 text. */
  binary: boolean;
}

type ZoneLookup = { zoneAt(x: number, z: number): { name: string } };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

/** 64 bits from two independent multiplicative passes, as 16 hex digits. Not cryptographic: it detects damage, not tampering. */
export function checksumBytes(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i] as number;
    a = Math.imul(a ^ v, 0x01000193);
    b = Math.imul(b + v, 0x85ebca6b);
    b ^= b >>> 15;
  }
  return hex8(a ^ bytes.length) + hex8(b);
}

/** The same checksum over the UTF-16 code units of a string. */
export function checksumText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const v = text.charCodeAt(i);
    a = Math.imul(a ^ v, 0x01000193);
    b = Math.imul(b + v, 0x85ebca6b);
    b ^= b >>> 15;
  }
  return hex8(a ^ text.length) + hex8(b);
}

const BASE64_CHUNK = 0x8000;

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + BASE64_CHUNK) as unknown as number[]);
  }
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const canCompress = (): boolean =>
  typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof Response === 'function';

async function through(input: BlobPart, transform: GenericTransformStream): Promise<Uint8Array> {
  const stream = new Blob([input]).stream().pipeThrough(transform as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function playerOf(data: SaveData): Entity | undefined {
  return data.entities.find((e) => e.id === data.playerId && e.player !== undefined);
}

/**
 * The slot summary of a save. Everything in it comes from the payload. `zones` names the land the
 * character stands in: pass the running game's generator (or the name itself, when it is already
 * known) to avoid building a generator just for that.
 */
export function deriveMeta(data: SaveData, slot: string, savedAt: number, zones?: ZoneLookup | string, origin?: string): SaveMeta {
  const entity = playerOf(data);
  const pc = entity?.player;
  let zone = '';
  if (typeof zones === 'string') {
    zone = zones;
  } else if (entity) {
    let lookup = zones;
    if (!lookup) {
      loadContent();
      lookup = createWorldGenerator(data.seed);
    }
    zone = lookup.zoneAt(entity.pos.x, entity.pos.z).name;
  }
  const meta: SaveMeta = {
    slot,
    name: pc?.name ?? 'Unknown',
    classKey: pc?.classKey ?? '',
    level: pc?.level ?? 1,
    zone,
    seed: data.seed >>> 0,
    playtime: Math.floor(pc?.counters.playtime ?? 0),
    savedAt,
    hardcore: pc?.hardcore === true,
    version: data.version,
  };
  if (origin && origin !== slot) meta.origin = origin;
  return meta;
}

/** Slot the journey was first saved in. */
export const originOf = (meta: SaveMeta): string => meta.origin ?? meta.slot;

/** Wrap a snapshot for storage. Compression failures fall back to plain JSON instead of failing the save. */
export async function encodeSave(data: SaveData, meta: SaveMeta, opts: EncodeOptions): Promise<SaveEnvelope> {
  const text = JSON.stringify(data);
  const head = { format: SAVE_FORMAT, version: data.version, savedAt: meta.savedAt, meta } as const;
  if (opts.compress && canCompress()) {
    try {
      const bytes = await through(text, new CompressionStream('gzip'));
      const checksum = checksumBytes(bytes);
      return opts.binary ? { ...head, checksum, encoding: 'gzip', data: bytes } : { ...head, checksum, encoding: 'gzip-base64', data: toBase64(bytes) };
    } catch (err) {
      console.warn('[storage] compression failed, saving uncompressed', err);
    }
  }
  return { ...head, checksum: checksumText(text), encoding: 'json', data: text };
}

/** An uncompressed envelope built without awaiting anything, for the emergency copy written while the page is closing. */
export function encodeSaveSync(data: SaveData, meta: SaveMeta): SaveEnvelope {
  const text = JSON.stringify(data);
  return { format: SAVE_FORMAT, version: data.version, savedAt: meta.savedAt, meta, checksum: checksumText(text), encoding: 'json', data: text };
}

/** Check that a stored or imported value has the shape of an envelope. Throws SaveError('invalid'). */
export function asEnvelope(value: unknown): SaveEnvelope {
  const bad = (): never => {
    throw new SaveError('invalid', 'This is not a Rogue Aventures save.');
  };
  if (!isRecord(value) || value.format !== SAVE_FORMAT) return bad();
  const { version, savedAt, meta, checksum, encoding, data } = value;
  if (!Number.isInteger(version) || typeof savedAt !== 'number' || typeof checksum !== 'string') return bad();
  if (!isRecord(meta) || typeof meta.slot !== 'string') return bad();
  if (encoding === 'gzip' ? !(data instanceof Uint8Array) : (encoding !== 'gzip-base64' && encoding !== 'json') || typeof data !== 'string') return bad();
  return value as unknown as SaveEnvelope;
}

/** Bring an older save up to the codec's version, one step at a time. Refuses newer saves. */
export function migrateSave(raw: Record<string, unknown>, codec: SaveCodec = DEFAULT_CODEC): Record<string, unknown> {
  let data = raw;
  let version = data.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) throw new SaveError('corrupt', 'This save is damaged and cannot be read.');
  if (version > codec.version) {
    throw new SaveError('newer', 'This journey was saved by a newer version of the game. Update the game to continue it.');
  }
  while (version < codec.version) {
    const step = codec.migrations[version];
    if (!step) throw new SaveError('unsupported', `This journey is from an old version of the game (save format ${version}) that can no longer be upgraded.`);
    data = step(data);
    version += 1;
    data.version = version;
  }
  return data;
}

function assertSaveData(value: Record<string, unknown>): asserts value is Record<string, unknown> & SaveData {
  const ok =
    typeof value.seed === 'number' && isRecord(value.time) && isRecord(value.flags) && isRecord(value.systems) &&
    Array.isArray(value.edits) && Array.isArray(value.entities) && typeof value.rngState === 'number';
  if (!ok || !playerOf(value as unknown as SaveData)) throw new SaveError('corrupt', 'This save is damaged and cannot be read.');
}

/**
 * Open an envelope: verify the checksum, decompress, parse, upgrade old versions and check the
 * result is a complete snapshot. Throws a SaveError that says what is wrong.
 */
export async function decodeSave(value: unknown, codec: SaveCodec = DEFAULT_CODEC): Promise<SaveData> {
  const env = asEnvelope(value);
  if (env.version > codec.version) {
    throw new SaveError('newer', 'This journey was saved by a newer version of the game. Update the game to continue it.');
  }
  const damaged = (): SaveError => new SaveError('corrupt', 'This save is damaged and cannot be read.');
  let text: string;
  if (env.encoding === 'json') {
    text = env.data as string;
    if (checksumText(text) !== env.checksum) throw damaged();
  } else {
    let bytes: Uint8Array;
    try {
      bytes = env.encoding === 'gzip' ? (env.data as Uint8Array) : fromBase64(env.data as string);
    } catch {
      throw damaged();
    }
    if (checksumBytes(bytes) !== env.checksum) throw damaged();
    if (!canCompress()) throw new SaveError('unsupported', 'This browser cannot open compressed saves.');
    try {
      text = new TextDecoder().decode(await through(bytes as Uint8Array<ArrayBuffer>, new DecompressionStream('gzip')));
    } catch {
      throw damaged();
    }
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw damaged();
  }
  if (!isRecord(parsed)) throw damaged();
  const data = migrateSave(parsed, codec);
  assertSaveData(data);
  return data;
}

/** The text of a .rasave file: the envelope as JSON, with compressed data as base64. */
export function serializeEnvelope(env: SaveEnvelope): string {
  return JSON.stringify(env.encoding === 'gzip' ? { ...env, encoding: 'gzip-base64', data: toBase64(env.data as Uint8Array) } : env);
}

/** Parse the text of a .rasave file. Throws SaveError('invalid') for anything that is not an envelope. */
export function parseEnvelope(text: string): SaveEnvelope {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new SaveError('invalid', 'This is not a Rogue Aventures save.');
  }
  return asEnvelope(value);
}
