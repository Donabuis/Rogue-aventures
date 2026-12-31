/**
 * Decides which model and colours an entity is drawn with. Pure: reads the entity and the content
 * registries, never three.js.
 */
import type { Entity } from '../../../core/entity';
import { hashString } from '../../../core/rng';
import { classes, items } from '../../../content';
import type { GearInstance, ItemDef, ItemStack } from '../../../sim/items/types';
import { findModel } from './catalog';
import { ARMOR_SLOTS, type ArmorSlot, NO_GEAR, type WornLook, gearPalette, heldLook, heldSignature, mixColor, wornLook, wornPiece } from './equipment';
import { BUILD_COUNT, HAIR_STYLE_COUNT, HUMANOID_OUTFITS, humanoidModel } from './models-humanoid';
import { armorDropModel, forgedItemModel } from './models-items';
import type { ModelDef } from './voxel';

export interface ResolvedModel {
  def: ModelDef;
  /** Colour slot overrides, or null for the model's defaults. */
  colors: Record<string, number> | null;
}

const SKIN_TONES = [0xf2c9a0, 0xe8b88a, 0xd59f6f, 0xb9804f, 0x8f5d3a, 0x6b432b];
const HAIR_TONES = [0x2a1e18, 0x4a3222, 0x7a4f2a, 0xb07a3a, 0xd9b45a, 0x8a2f1e, 0x9a9a9a, 0xe6e0d2];
const TUNIC_TONES = [0x7a8f5a, 0x8a6f4a, 0x5f7f9a, 0x9a5f5a, 0x8f8a6a, 0x6a5f8a, 0xa08a4f, 0x4f8a80];
const TROUSER_TONES = [0x5a4a3a, 0x3f3f4a, 0x4a5a4a, 0x6a5a48];

const ROLE_COLORS: Record<string, { primary: number; secondary: number; accent: number }> = {
  vendor: { primary: 0x8a5a3a, secondary: 0x4a4a5a, accent: 0xd9a441 },
  smith: { primary: 0x5a5f6a, secondary: 0x3a332e, accent: 0xb04a2a },
  alchemist: { primary: 0x4a7a6a, secondary: 0x3a3a4a, accent: 0x9adf6a },
  cook: { primary: 0xd8d2c4, secondary: 0x5a4a3a, accent: 0xc2453a },
  trainer: { primary: 0x9a3a2e, secondary: 0x2e2a2a, accent: 0xe8c040 },
  questgiver: { primary: 0x3f5f9a, secondary: 0x6a2a3a, accent: 0xf0d060 },
  guard: { primary: 0x6a7280, secondary: 0x3a3f4a, accent: 0x2f6fb0 },
  stablemaster: { primary: 0x7a6a4a, secondary: 0x4a3a2a, accent: 0xc2453a },
  wanderer: { primary: 0x5a6a4a, secondary: 0x4a4038, accent: 0xb07a3a },
};

const HUMANOID_KEYS = new Set(['player', 'npc', 'humanoid', 'villager']);
const OUTFITS = new Set(HUMANOID_OUTFITS);
const warned = new Set<string>();

function warnOnce(key: string, what: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[entities] unknown ${what} "${key}", drawing a fallback`);
}

const pick = <T>(list: readonly T[], h: number): T => list[h % list.length] as T;

/** Outfit named by a model key, or null when the key does not ask for the humanoid rig. */
function humanoidOutfit(key: string, e: Entity): string | null {
  const colon = key.indexOf(':');
  const head = colon < 0 ? key : key.slice(0, colon);
  const tail = colon < 0 ? '' : key.slice(colon + 1);
  if (HUMANOID_KEYS.has(head)) return tail || e.player?.classKey || e.npc?.role || e.def;
  if (OUTFITS.has(key)) return key;
  return null;
}

/** Lips and cheeks follow the skin. */
const lipTone = (skin: number): number => mixColor(skin, 0x9a2f34, 0.42);

/** The irises a character is born with, from its identity. */
const EYE_TONES = [0x2a1c14, 0x1d2f45, 0x1f3a2a, 0x3a2814, 0x2b2436];

function resolveHumanoid(e: Entity, outfit: string): ResolvedModel {
  const over = e.visual?.colors;
  const worn: WornLook = e.inventory ? wornLook(e.inventory.equipment) : NO_GEAR;
  if (e.player) {
    const a = e.player.appearance;
    const cls = classes.find(e.player.classKey);
    const colors: Record<string, number> = {
      skin: a.skin, hair: a.hair, primary: a.primary, secondary: a.secondary, lip: lipTone(a.skin), eyes: pick(EYE_TONES, (a.hair ^ (a.hair >>> 9)) >>> 0),
    };
    if (cls) colors.accent = cls.color;
    return { def: humanoidModel({ outfit, hairStyle: a.hairStyle, build: a.build, worn }), colors: over ? Object.assign(colors, over) : colors };
  }
  // Everyone else gets a stable look derived from their identity.
  const h = hashString(e.npc?.npcId || e.name || e.def);
  const role = ROLE_COLORS[outfit];
  const skin = pick(SKIN_TONES, h);
  const colors: Record<string, number> = {
    skin,
    lip: lipTone(skin),
    eyes: pick(EYE_TONES, h >>> 6),
    hair: pick(HAIR_TONES, h >>> 4),
    primary: role ? role.primary : pick(TUNIC_TONES, h >>> 8),
    secondary: role ? role.secondary : pick(TROUSER_TONES, h >>> 12),
  };
  if (role) colors.accent = role.accent;
  const build = outfit === 'smith' ? 1 : (h >>> 16) % BUILD_COUNT;
  return { def: humanoidModel({ outfit, hairStyle: (h >>> 20) % HAIR_STYLE_COUNT, build, worn }), colors: over ? Object.assign(colors, over) : colors };
}

const TOOL_MODELS: Record<string, string> = { pick: 'item:pickaxe', axe: 'item:hatchet', shovel: 'item:shovel', sickle: 'item:sickle' };
const KIND_MODELS: Record<string, string> = {
  consumable: 'item:potion', food: 'item:food', material: 'item:material', block: 'item:block', key: 'item:key', quest: 'item:scroll',
  accessory: 'item:ring', armor: 'item:armor',
};
/** Checked in order, so longer names win over the names they contain. */
const NAME_HINTS: ReadonlyArray<[string, string]> = [
  ['greatsword', 'greatsword'], ['crossbow', 'crossbow'], ['pickaxe', 'pickaxe'], ['hatchet', 'hatchet'], ['sword', 'sword'], ['blade', 'sword'],
  ['axe', 'axe'], ['mace', 'mace'], ['hammer', 'mace'], ['dagger', 'dagger'], ['knife', 'dagger'], ['spear', 'spear'], ['bow', 'bow'],
  ['staff', 'staff'], ['wand', 'wand'], ['shield', 'shield'], ['tome', 'tome'], ['book', 'tome'], ['shovel', 'shovel'], ['sickle', 'sickle'],
  ['torch', 'torch'], ['potion', 'potion'], ['coin', 'coin'], ['gold', 'coin'], ['gem', 'gem'], ['crystal', 'gem'], ['key', 'key'],
  ['scroll', 'scroll'], ['ring', 'ring'],
];

function modelKeyForItem(def: ItemDef): string | undefined {
  if (def.weaponType && def.weaponType !== 'fists') return `item:${def.weaponType}`;
  if (def.tool) return TOOL_MODELS[def.tool.kind];
  if (def.slot === 'offhand') return 'item:shield';
  return KIND_MODELS[def.kind];
}

const itemCache = new Map<string, ResolvedModel>();

/** Tiered look of a stack's model: weapons and tools as held, armour pieces and trinkets as they lie on the ground. */
function gearModel(itemKey: string, itemDef: ItemDef, gear: GearInstance | undefined): ResolvedModel | null {
  const held = heldLook(itemKey, gear);
  if (held) {
    const key = heldSignature(held);
    let known = gearCache.get(key);
    if (!known) {
      const def = forgedItemModel(held);
      if (!def) return null;
      gearCache.set(key, (known = { def, colors: null }));
    }
    return known;
  }
  const slot = itemDef.slot;
  if (!slot) return null;
  const piece = wornPiece({ key: itemKey, count: 1, gear });
  if (!piece) return null;
  if ((ARMOR_SLOTS as readonly string[]).includes(slot)) return { def: armorDropModel(slot as ArmorSlot, piece), colors: null };
  if (slot === 'ring' || slot === 'amulet') {
    const p = gearPalette('plate', piece.tier, piece.tint);
    return { def: findModel(`item:${slot}`) as ModelDef, colors: { main: p.main, accent: p.light, gem: p.spark } };
  }
  return null;
}
const gearCache = new Map<string, ResolvedModel>();

/** Model of a stack, with the tier and rarity of its gear showing. */
export const resolveStackModel = (stack: ItemStack): ResolvedModel => resolveItemModel(stack.key, stack.gear);

/**
 * Model for an item key (as stored in `visual.heldMain`, `visual.heldOff` and drop stacks).
 * Known weapons, tools, armour and trinkets are drawn by tier (with `gear`, also by rarity).
 * Otherwise, in order: an explicit 'item:<name>' key, the item definition's `model`, its weapon type / tool
 * kind / item kind, a guess from the key's name, and finally 'item:generic'.
 */
export function resolveItemModel(itemKey: string, gear?: GearInstance): ResolvedModel {
  const itemDefinition = itemKey.startsWith('item:') ? undefined : items.find(itemKey);
  const tiered = itemDefinition ? gearModel(itemKey, itemDefinition, gear) : null;
  if (tiered) return tiered;
  const cached = itemCache.get(itemKey);
  if (cached) return cached;
  let def = itemKey.startsWith('item:') ? findModel(itemKey) : undefined;
  let colors: Record<string, number> | null = null;
  if (!def) {
    const itemDef = itemDefinition;
    if (itemDef) {
      if (itemDef.model) def = findModel(itemDef.model) ?? findModel(`item:${itemDef.model}`);
      def ??= findModel(modelKeyForItem(itemDef));
      colors = { main: itemDef.color };
    }
  }
  if (!def) {
    const lower = itemKey.toLowerCase();
    for (const [hint, name] of NAME_HINTS) {
      if (lower.includes(hint)) {
        def = findModel(`item:${name}`);
        break;
      }
    }
  }
  def ??= findModel('item:generic') as ModelDef;
  const resolved: ResolvedModel = { def, colors: colors && 'main' in def.slots ? colors : null };
  itemCache.set(itemKey, resolved);
  return resolved;
}

/** Model and colours for an entity, from `visual.model` and what the entity is. */
export function resolveEntityModel(e: Entity): ResolvedModel {
  const key = e.visual?.model ?? '';
  const over = e.visual?.colors ?? null;
  const direct = findModel(key);
  if (direct) return { def: direct, colors: over };
  if (e.kind === 'drop') {
    const item = e.drop ? resolveStackModel(e.drop.stack) : resolveItemModel(key || e.def);
    return over ? { def: item.def, colors: item.colors ? { ...item.colors, ...over } : over } : item;
  }
  if (e.kind === 'projectile') {
    const byType = e.projectile ? findModel(`proj:${e.projectile.dtype}`) : undefined;
    return { def: byType ?? (findModel(e.projectile?.dtype === 'physical' ? 'proj:arrow' : 'proj:orb') as ModelDef), colors: over };
  }
  const outfit = humanoidOutfit(key, e);
  if (outfit !== null) return resolveHumanoid(e, outfit);
  if (e.kind === 'player' || e.kind === 'npc') {
    if (key) warnOnce(key, 'character model');
    return resolveHumanoid(e, e.player?.classKey ?? e.npc?.role ?? 'villager');
  }
  if (e.kind === 'object' && !key) return { def: findModel('object:generic') as ModelDef, colors: over };
  warnOnce(key || `(${e.kind} ${e.def})`, 'model');
  return { def: findModel('placeholder') as ModelDef, colors: null };
}
