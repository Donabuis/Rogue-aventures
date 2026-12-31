import { beforeAll, describe, expect, it } from 'vitest';
import { creatures } from '../../../../content';
import { loadContent } from '../../../../content/load';
import { RIDE } from '../../../../sim/pets/tuning';
import type { PetRecord } from '../../../../sim/pets/types';
import { iconSvg } from '../../icons';
import { ORDER_INFO, ROLE_INFO, buildCompanionBook, petState, sortPets } from './model';

const pet = (over: Partial<PetRecord>): PetRecord => ({ petId: 'a', creatureKey: 'dapplehare', name: 'Nib', level: 1, xp: 0, entityId: null, recover: 0, ...over });

beforeAll(() => loadContent());

describe('companion windows', () => {
  it('knows where a pet is', () => {
    expect(petState(pet({}))).toBe('stabled');
    expect(petState(pet({ entityId: 4 }))).toBe('out');
    expect(petState(pet({ recover: 3 }))).toBe('recovering');
  });

  it('lists the pet that is out first, then by level', () => {
    const list = [pet({ petId: 'a', level: 3 }), pet({ petId: 'b', level: 9 }), pet({ petId: 'c', entityId: 7 })];
    expect(sortPets(list).map((p) => p.petId)).toEqual(['c', 'b', 'a']);
  });

  it('writes down met creatures, and their food only once it is known', () => {
    const met = new Set(['dapplehare', 'mosshorn', 'boneguard']);
    const book = buildCompanionBook(creatures.all(), (k) => met.has(k), (k) => k === 'mosshorn', [pet({ creatureKey: 'russetslink' })], RIDE.sprint);
    expect(book.met.map((e) => [e.def.key, e.food])).toEqual([['mosshorn', 'sweetroot'], ['russetslink', 'raw_meat'], ['dapplehare', null]]);
    expect(book.met[0]!.ride).toBeGreaterThan(1.1);
    expect(book.met[1]!.ride).toBeNull();
    expect(book.unmet).toBe(creatures.all().filter((c) => c.tame).length - 3);
  });

  it('uses icons that exist', () => {
    const missing = iconSvg('no-such-icon', '#fff', 10);
    for (const info of [...Object.values(ROLE_INFO), ...Object.values(ORDER_INFO)]) expect(iconSvg(info.icon, '#fff', 10)).not.toBe(missing);
  });
});
