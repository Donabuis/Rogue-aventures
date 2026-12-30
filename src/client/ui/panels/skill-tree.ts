/**
 * Skill tree logic without DOM: where nodes sit (from their branch, row and col), which lines join them,
 * what state each node is in and why a node cannot be taken. Covered by unit tests.
 */
import { describeMods } from '../../../sim/progression/describe';
import type { SkillEffect, SkillNodeDef } from '../../../sim/progression/types';

export interface PlacedNode {
  node: SkillNodeDef;
  /** Centre of the node in grid units: 0.5 is the middle of the first column or row. */
  x: number;
  y: number;
}

export interface TreeLink {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface BranchLayout {
  name: string;
  cols: number;
  rows: number;
  nodes: PlacedNode[];
  links: TreeLink[];
}

export interface TreeLayout {
  /** The class's branches in the order they first appear in the tree. */
  branches: BranchLayout[];
  /** The ultimate's own branch, when the class has one. */
  ultimate: BranchLayout | null;
}

/**
 * Lay out a class tree. Each branch is a grid `cols` wide; a row holding fewer nodes than the branch has
 * columns is centred, so late nodes and capstones sit on the branch's spine.
 */
export function layoutTree(tree: readonly SkillNodeDef[], ultimateBranch: string): TreeLayout {
  const byBranch = new Map<string, SkillNodeDef[]>();
  for (const node of tree) {
    const list = byBranch.get(node.branch);
    if (list) list.push(node);
    else byBranch.set(node.branch, [node]);
  }
  const branches: BranchLayout[] = [];
  let ultimate: BranchLayout | null = null;
  for (const [name, nodes] of byBranch) {
    let cols = 1;
    let rows = 1;
    const perRow = new Map<number, number>();
    for (const n of nodes) {
      cols = Math.max(cols, n.col + 1);
      rows = Math.max(rows, n.row + 1);
      perRow.set(n.row, (perRow.get(n.row) ?? 0) + 1);
    }
    const placed: PlacedNode[] = nodes.map((node) => {
      const inRow = perRow.get(node.row) ?? 1;
      return { node, x: node.col + 0.5 + (cols - Math.min(cols, inRow)) / 2, y: node.row + 0.5 };
    });
    const at = new Map(placed.map((p) => [p.node.key, p]));
    const links: TreeLink[] = [];
    for (const p of placed) {
      for (const req of p.node.requires ?? []) {
        const from = at.get(req);
        if (from) links.push({ from: req, to: p.node.key, x1: from.x, y1: from.y, x2: p.x, y2: p.y });
      }
    }
    const layout: BranchLayout = { name, cols, rows, nodes: placed, links };
    if (name === ultimateBranch) ultimate = layout;
    else branches.push(layout);
  }
  return { branches, ultimate };
}

export type NodeState = 'locked' | 'available' | 'owned' | 'maxed';

/** What the tree needs to know about the character. */
export interface SkillProgress {
  level: number;
  skillPoints: number;
  skills: Readonly<Record<string, number>>;
}

const rankOf = (p: SkillProgress, key: string): number => p.skills[key] ?? 0;

/** True when level and prerequisite requirements are met (points and rank aside). */
export function requirementsMet(node: SkillNodeDef, p: SkillProgress): boolean {
  if (p.level < (node.requiresLevel ?? 1)) return false;
  for (const req of node.requires ?? []) if (rankOf(p, req) < 1) return false;
  return true;
}

export function nodeState(node: SkillNodeDef, p: SkillProgress): NodeState {
  const rank = rankOf(p, node.key);
  if (rank >= node.maxRank) return 'maxed';
  if (rank > 0) return 'owned';
  return requirementsMet(node, p) ? 'available' : 'locked';
}

/** True when a click would spend a point on the node. Mirrors progression.canUnlockSkill. */
export function canSpend(node: SkillNodeDef, p: SkillProgress): boolean {
  return p.skillPoints >= 1 && rankOf(p, node.key) < node.maxRank && requirementsMet(node, p);
}

/** Why a point cannot be spent on the node right now, or null when it can. `nameOf` resolves prerequisite names. */
export function unavailableReason(node: SkillNodeDef, p: SkillProgress, nameOf: (key: string) => string): string | null {
  if (rankOf(p, node.key) >= node.maxRank) return 'Fully learned.';
  const level = node.requiresLevel ?? 1;
  if (p.level < level) return `Requires level ${level}.`;
  const missing = (node.requires ?? []).filter((req) => rankOf(p, req) < 1);
  if (missing.length) return `Requires ${missing.map(nameOf).join(' and ')}.`;
  if (p.skillPoints < 1) return 'No skill points to spend. You earn them by levelling up.';
  return null;
}

/** Requirement lines for the tooltip, each with whether it is met. */
export function requirementLines(node: SkillNodeDef, p: SkillProgress, nameOf: (key: string) => string): Array<{ text: string; met: boolean }> {
  const lines: Array<{ text: string; met: boolean }> = [];
  if (node.requiresLevel && node.requiresLevel > 1) lines.push({ text: `Level ${node.requiresLevel}`, met: p.level >= node.requiresLevel });
  for (const req of node.requires ?? []) lines.push({ text: nameOf(req), met: rankOf(p, req) >= 1 });
  return lines;
}

function effectText(effect: SkillEffect, rank: number, abilityName: (key: string) => string): string {
  switch (effect.type) {
    case 'stat':
      return describeMods(effect.mods, rank);
    case 'ability':
      return `Teaches ${abilityName(effect.ability)}`;
    case 'unlock':
      return `Unlocks ${effect.key}${effect.tier > 1 ? ` tier ${effect.tier}` : ''}`;
    case 'perk':
      return '';
  }
}

/** The effect of a node at a rank as one line ("+8% Armour, +4% Max Health"), or '' when the rank grants nothing describable. */
export function rankEffect(node: SkillNodeDef, rank: number, abilityName: (key: string) => string): string {
  if (rank < 1) return '';
  const parts = [effectText(node.effect, rank, abilityName)];
  for (const e of node.extraEffects ?? []) parts.push(effectText(e, rank, abilityName));
  return parts.filter(Boolean).join(', ');
}

/** Ability a node teaches, if any. */
export function taughtAbility(node: SkillNodeDef): string | null {
  if (node.effect.type === 'ability') return node.effect.ability;
  for (const e of node.extraEffects ?? []) if (e.type === 'ability') return e.ability;
  return null;
}
