import type { AbilityDef } from '../combat/types';
import type { CreatureDef } from '../creatures/types';
import { WARDEN_ABILITIES as ABILITIES } from './abilities';
import { WARDENS } from './roster';

/** Warden bosses and their abilities (keys prefixed "w_"), registered by src/content/load.ts. */
export const WARDEN_CREATURES: CreatureDef[] = WARDENS.map((w) => w.creature);
export const WARDEN_ABILITIES: AbilityDef[] = ABILITIES;
