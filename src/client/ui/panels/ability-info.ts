/** Ability tooltips shared by the action bar, the skill tree and the loadout editor. */
import type { AbilityDef } from '../../../sim/combat/types';
import { h } from '../dom';

const KIND_LABELS: Record<string, string> = {
  basic: 'Basic attack', special: 'Class special', active: 'Ability', ultimate: 'Ultimate', creature: 'Creature ability',
};

const seconds = (v: number): string => `${Math.round(v * 10) / 10}s`;

/** "Cooldown 8s · 20 stamina · 15 mana", or "No cooldown" for free actions. Pure. */
export function abilityCostLine(def: Pick<AbilityDef, 'cooldown' | 'mpCost' | 'staminaCost' | 'charge' | 'hold'>): string {
  const parts: string[] = [def.cooldown > 0 ? `Cooldown ${seconds(def.cooldown)}` : 'No cooldown'];
  if (def.mpCost) parts.push(`${def.mpCost} mana`);
  if (def.staminaCost) parts.push(`${def.staminaCost} stamina`);
  if (def.charge) parts.push(`hold to charge up to ${seconds(def.charge.time)}`);
  else if (def.hold) parts.push('hold to sustain');
  return parts.join(' · ');
}

export const abilityKindLabel = (kind: string): string => KIND_LABELS[kind] ?? 'Ability';

/** Tooltip body for an ability: name, kind, description, cooldown and cost. */
export function abilityInfoNode(def: AbilityDef, note?: string): HTMLElement {
  return h(
    'div',
    'ra-tooltip-body',
    h('div', 'ra-tooltip-title', def.name),
    h('div', 'ra-iteminfo-meta', abilityKindLabel(def.kind)),
    def.description ? h('div', 'ra-tooltip-text', def.description) : null,
    h('div', 'ra-ability-cost', abilityCostLine(def)),
    note ? h('div', 'ra-tooltip-note', note) : null,
  );
}
