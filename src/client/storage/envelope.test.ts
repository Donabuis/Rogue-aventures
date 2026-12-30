import { describe, expect, it } from 'vitest';
import { SAVE_VERSION } from '../../core/constants';
import { Game } from '../../core/game';
import {
  SAVE_FORMAT, type SaveCodec, SaveError, checksumBytes, checksumText, decodeSave, deriveMeta, encodeSave, encodeSaveSync,
  fromBase64, migrateSave, parseEnvelope, serializeEnvelope, toBase64,
} from './envelope';
import { tinySave } from './test-kit';

const meta = (data = tinySave()) => deriveMeta(data, 'slot-a', 1000, 'Thornmere');

async function failure(run: () => Promise<unknown>): Promise<SaveError> {
  try {
    await run();
  } catch (err) {
    if (err instanceof SaveError) return err;
    throw err;
  }
  throw new Error('expected a SaveError');
}

describe('save envelope', () => {
  it('round-trips a snapshot compressed as binary, as base64 and as plain JSON', async () => {
    const data = tinySave();
    const binary = await encodeSave(data, meta(), { compress: true, binary: true });
    expect(binary).toMatchObject({ format: SAVE_FORMAT, version: 1, savedAt: 1000, encoding: 'gzip' });
    expect(binary.data).toBeInstanceOf(Uint8Array);
    expect(await decodeSave(binary)).toEqual(data);

    const text = await encodeSave(data, meta(), { compress: true, binary: false });
    expect(text.encoding).toBe('gzip-base64');
    expect(typeof text.data).toBe('string');
    expect(await decodeSave(text)).toEqual(data);

    const plain = await encodeSave(data, meta(), { compress: false, binary: true });
    expect(plain.encoding).toBe('json');
    expect(plain.data).toBe(JSON.stringify(data));
    expect(await decodeSave(plain)).toEqual(data);
    expect(await decodeSave(encodeSaveSync(data, meta()))).toEqual(data);
  });

  it('compresses large repetitive world edits well', async () => {
    const data = tinySave();
    for (let c = 0; c < 200; c++) data.edits.push([c, Array.from({ length: 400 }, (_, i) => (i % 2 ? 1 : i * 7))]);
    const env = await encodeSave(data, meta(data), { compress: true, binary: true });
    expect((env.data as Uint8Array).length).toBeLessThan(JSON.stringify(data).length / 3);
    expect(await decodeSave(env)).toEqual(data);
  });

  it('survives being written to a file and read back', async () => {
    const data = tinySave();
    const env = await encodeSave(data, meta(), { compress: true, binary: true });
    const file = serializeEnvelope(env);
    const parsed = parseEnvelope(file);
    expect(parsed.encoding).toBe('gzip-base64');
    expect(parsed.checksum).toBe(env.checksum);
    expect(parsed.meta).toEqual(env.meta);
    expect(await decodeSave(parsed)).toEqual(data);
  });

  it('detects a damaged payload through the checksum', async () => {
    const env = await encodeSave(tinySave(), meta(), { compress: true, binary: true });
    const bytes = (env.data as Uint8Array).slice();
    bytes[bytes.length >> 1] ^= 0x40;
    expect((await failure(() => decodeSave({ ...env, data: bytes }))).code).toBe('corrupt');
    expect((await failure(() => decodeSave({ ...env, data: bytes.subarray(0, bytes.length - 5) }))).code).toBe('corrupt');

    const plain = await encodeSave(tinySave(), meta(), { compress: false, binary: true });
    expect((await failure(() => decodeSave({ ...plain, data: (plain.data as string).replace('Tamsin', 'Tamsim') }))).code).toBe('corrupt');
    expect((await failure(() => decodeSave({ ...env, checksum: '0000000000000000' }))).code).toBe('corrupt');
  });

  it('rejects a payload that is intact but not a complete snapshot', async () => {
    const noPlayer = { ...tinySave(), playerId: 404 };
    const env = await encodeSave(noPlayer, meta(), { compress: false, binary: true });
    expect((await failure(() => decodeSave(env))).code).toBe('corrupt');
    const garbage = 'not json';
    expect((await failure(() => decodeSave({ ...env, data: garbage, checksum: checksumText(garbage) }))).code).toBe('corrupt');
  });

  it('rejects things that are not an envelope', async () => {
    expect(() => parseEnvelope('hello')).toThrow(SaveError);
    expect(() => parseEnvelope('{"format":"something-else"}')).toThrow(SaveError);
    expect((await failure(() => decodeSave(null))).code).toBe('invalid');
    expect((await failure(() => decodeSave({ format: SAVE_FORMAT, version: 1, savedAt: 1, meta: { slot: 'a' }, checksum: 'x', encoding: 'zip', data: '' }))).code).toBe('invalid');
    expect((await failure(() => decodeSave({ format: SAVE_FORMAT, version: 1, savedAt: 1, meta: { slot: 'a' }, checksum: 'x', encoding: 'gzip', data: 'text' }))).code).toBe('invalid');
  });

  it('upgrades an older save through every migration step, in order', async () => {
    const codec: SaveCodec = {
      version: 3,
      migrations: {
        1: (d) => ({ ...d, flags: { ...(d.flags as Record<string, number>), fromV1: 1 } }),
        2: (d) => {
          const time = d.time as Record<string, number>;
          return { ...d, time: { ...time, day: time.day + 10 }, flags: { ...(d.flags as Record<string, number>), sawV1Flag: (d.flags as Record<string, number>).fromV1 ?? 0 } };
        },
      },
    };
    const old = tinySave({ version: 1 });
    const env = await encodeSave(old, meta(old), { compress: true, binary: true });
    const data = await decodeSave(env, codec);
    expect(data.version).toBe(3);
    expect(data.flags).toEqual({ opened: 1, fromV1: 1, sawV1Flag: 1 });
    expect(data.time.day).toBe(11);
    expect(data.entities).toEqual(old.entities);

    const current = tinySave({ version: 3 });
    expect(await decodeSave(await encodeSave(current, meta(current), { compress: true, binary: true }), codec)).toEqual(current);
  });

  it('says so when an old save has no upgrade path', () => {
    expect(() => migrateSave({ ...tinySave({ version: 1 }) }, { version: 3, migrations: { 2: (d) => d } })).toThrow(/old version/);
  });

  it('refuses a save from a newer game instead of loading it blindly', async () => {
    const newer = tinySave({ version: SAVE_VERSION + 1 });
    const env = await encodeSave(newer, meta(newer), { compress: true, binary: true });
    const err = await failure(() => decodeSave(env));
    expect(err.code).toBe('newer');
    expect(err.message).toMatch(/newer version/);
    // The inner version is checked as well, in case the envelope header was edited.
    expect((await failure(() => decodeSave({ ...env, version: SAVE_VERSION }))).code).toBe('newer');
  });

  it('base64 and checksums behave', () => {
    const bytes = new Uint8Array(100_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + (i >> 8)) & 255;
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(checksumBytes(bytes)).toMatch(/^[0-9a-f]{16}$/);
    const other = bytes.slice();
    other[500] ^= 1;
    expect(checksumBytes(other)).not.toBe(checksumBytes(bytes));
    expect(checksumBytes(bytes.subarray(0, bytes.length - 1))).not.toBe(checksumBytes(bytes));
    expect(checksumText('abc')).not.toBe(checksumText('abd'));
    expect(checksumText('')).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('slot summary', () => {
  it('is derived from the payload alone and matches the running game', () => {
    const game = new Game({ seed: 4242 });
    const player = game.spawnPlayer({ name: 'Orla', classKey: 'runeweaver', hardcore: true });
    game.progression.addXp(player, game.progression.xpToNext(1) + game.progression.xpToNext(2), 'test');
    game.run(90);
    const data = game.save();

    const fromPayload = deriveMeta(data, 'slot-x', 5000);
    expect(fromPayload).toEqual({
      slot: 'slot-x', name: 'Orla', classKey: 'runeweaver', level: player.player!.level,
      zone: game.world.generator.zoneAt(player.pos.x, player.pos.z).name,
      seed: 4242, playtime: Math.floor(player.player!.counters.playtime ?? 0), savedAt: 5000, hardcore: true, version: SAVE_VERSION,
    });
    expect(fromPayload.level).toBeGreaterThanOrEqual(3);
    expect(fromPayload.zone.length).toBeGreaterThan(0);
    expect(deriveMeta(data, 'slot-x', 5000, game.world.generator)).toEqual(fromPayload);
    expect(deriveMeta(data, 'slot-y', 5000, 'Somewhere', 'slot-x').origin).toBe('slot-x');
    expect(deriveMeta(data, 'slot-x', 5000, 'Somewhere', 'slot-x').origin).toBeUndefined();
  });
});
