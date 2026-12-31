/** What the companion windows show, without DOM. */
import type { CreatureDef } from '../../../../sim/creatures/types';
import { type PetRole, rideSpeed, roleOf } from '../../../../sim/pets/tuning';
import type { PetOrder, PetRecord } from '../../../../sim/pets/types';

export const ROLE_INFO: Record<PetRole, { label: string; icon: string; color: string; text: string }> = {
  fighter: { label: 'Fighter', icon: 'sword', color: '#ef7a5a', text: 'Quick to join a fight, and starts some of its own.' },
  guardian: { label: 'Guardian', icon: 'shield', color: '#ffc27a', text: 'Stays close and draws attackers away from you.' },
  healer: { label: 'Healer', icon: 'heal', color: '#74d268', text: 'Avoids fights and mends your wounds.' },
  gatherer: { label: 'Gatherer', icon: 'bag', color: '#7fc8ff', text: 'Brings you what lies around nearby.' },
  mount: { label: 'Mount', icon: 'boots', color: '#d8c9a8', text: 'Carries you faster than you could ever run.' },
};

export const ORDER_INFO: Record<PetOrder, { label: string; icon: string }> = {
  follow: { label: 'Following', icon: 'boots' },
  stay: { label: 'Waiting', icon: 'flag' },
  attack: { label: 'Attacking', icon: 'sword' },
};

export type PetState = 'out' | 'stabled' | 'recovering';
export const petState = (record: PetRecord): PetState => (record.recover > 0 ? 'recovering' : record.entityId !== null ? 'out' : 'stabled');

/** The pet that is out first, then by level, then by name. */
export const sortPets = (records: readonly PetRecord[]): PetRecord[] =>
  [...records].sort((a, b) => Number(b.entityId !== null) - Number(a.entityId !== null) || b.level - a.level || a.name.localeCompare(b.name));

export interface CompanionEntry {
  def: CreatureDef;
  role: PetRole;
  /** Item key of the favourite food, or null until it is known. */
  food: string | null;
  owned: number;
  /** Gallop speed relative to a sprint on foot, for creatures that can be ridden. */
  ride: number | null;
}

export interface CompanionBook {
  met: CompanionEntry[];
  unmet: number;
}

/** Every tameable creature met so far, known foods first, then by name. */
export function buildCompanionBook(all: readonly CreatureDef[], hasMet: (key: string) => boolean, foodKnown: (key: string) => boolean, records: readonly PetRecord[], sprint: number): CompanionBook {
  const met: CompanionEntry[] = [];
  let unmet = 0;
  for (const def of all) {
    if (!def.tame) continue;
    const owned = records.filter((r) => r.creatureKey === def.key).length;
    if (!hasMet(def.key) && owned === 0) {
      unmet++;
      continue;
    }
    met.push({ def, role: roleOf(def), food: foodKnown(def.key) || owned > 0 ? def.tame.food : null, owned, ride: def.tame.mountable ? rideSpeed(def) / sprint : null });
  }
  met.sort((a, b) => Number(b.food !== null) - Number(a.food !== null) || a.def.name.localeCompare(b.def.name));
  return { met, unmet };
}
