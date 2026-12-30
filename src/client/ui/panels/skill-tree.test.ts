import { beforeAll, describe, expect, it } from 'vitest';
import { classes } from '../../../content';
import { loadContent } from '../../../content/load';
import { ULTIMATE_BRANCH } from '../../../sim/progression/content/skills';
import type { SkillNodeDef } from '../../../sim/progression/types';
import { canSpend, layoutTree, nodeState, rankEffect, requirementLines, taughtAbility, unavailableReason } from './skill-tree';

const node = (key: string, branch: string, row: number, col: number, extra: Partial<SkillNodeDef> = {}): SkillNodeDef => ({
  key, name: key.toUpperCase(), description: '', icon: 'star', branch, row, col, maxRank: 1, effect: { type: 'stat', mods: [{ stat: 'armor', pct: 0.04 }] }, ...extra,
});

beforeAll(() => loadContent());

describe('layoutTree', () => {
  const tree = [
    node('a', 'One', 0, 0), node('b', 'One', 0, 1), node('c', 'One', 1, 0, { requires: ['a'] }), node('d', 'One', 1, 1, { requires: ['b'] }),
    node('e', 'One', 2, 0, { requires: ['c'] }), node('f', 'One', 3, 0, { requires: ['e', 'd'] }),
    node('g', 'Two', 0, 0), node('u', 'Ult', 0, 0),
  ];
  const layout = layoutTree(tree, 'Ult');

  it('keeps branches in tree order and splits off the ultimate', () => {
    expect(layout.branches.map((b) => b.name)).toEqual(['One', 'Two']);
    expect(layout.ultimate?.nodes.map((n) => n.node.key)).toEqual(['u']);
  });

  it('places nodes by row and col and centres rows that are not full', () => {
    const one = layout.branches[0]!;
    expect([one.cols, one.rows]).toEqual([2, 4]);
    const at = Object.fromEntries(one.nodes.map((n) => [n.node.key, [n.x, n.y]]));
    expect(at).toEqual({ a: [0.5, 0.5], b: [1.5, 0.5], c: [0.5, 1.5], d: [1.5, 1.5], e: [1, 2.5], f: [1, 3.5] });
    expect(layout.branches[1]!.nodes[0]).toMatchObject({ x: 0.5, y: 0.5 });
  });

  it('joins every node to its prerequisites', () => {
    const links = layout.branches[0]!.links;
    expect(links.map((l) => `${l.from}>${l.to}`).sort()).toEqual(['a>c', 'b>d', 'c>e', 'd>f', 'e>f']);
    expect(links.find((l) => l.from === 'd' && l.to === 'f')).toMatchObject({ x1: 1.5, y1: 1.5, x2: 1, y2: 3.5 });
  });

  it('lays out every real class tree as three branches plus the ultimate, inside the grid', () => {
    for (const cls of classes.all()) {
      const real = layoutTree(cls.skillTree, ULTIMATE_BRANCH);
      expect(real.branches).toHaveLength(3);
      expect(real.ultimate?.nodes).toHaveLength(1);
      const placed = [...real.branches, real.ultimate!].flatMap((b) => b.nodes.map((n) => ({ ...n, b })));
      expect(placed).toHaveLength(cls.skillTree.length);
      for (const p of placed) {
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(p.b.cols);
        expect(p.y).toBeLessThan(p.b.rows);
      }
      // No two nodes of a branch share a position.
      for (const b of real.branches) expect(new Set(b.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(b.nodes.length);
    }
  });
});

describe('node state and reasons', () => {
  const root = node('root', 'One', 0, 0, { maxRank: 3 });
  const child = node('child', 'One', 1, 0, { requires: ['root'], requiresLevel: 4 });
  const nameOf = (key: string): string => (key === 'root' ? 'Root' : key);

  it('moves from locked to available to owned to maxed', () => {
    expect(nodeState(child, { level: 1, skillPoints: 3, skills: {} })).toBe('locked');
    expect(nodeState(child, { level: 4, skillPoints: 3, skills: {} })).toBe('locked');
    expect(nodeState(child, { level: 4, skillPoints: 0, skills: { root: 1 } })).toBe('available');
    expect(nodeState(root, { level: 1, skillPoints: 0, skills: { root: 2 } })).toBe('owned');
    expect(nodeState(root, { level: 1, skillPoints: 0, skills: { root: 3 } })).toBe('maxed');
  });

  it('says why a point cannot be spent', () => {
    expect(unavailableReason(child, { level: 2, skillPoints: 1, skills: {} }, nameOf)).toBe('Requires level 4.');
    expect(unavailableReason(child, { level: 5, skillPoints: 1, skills: {} }, nameOf)).toBe('Requires Root.');
    expect(unavailableReason(child, { level: 5, skillPoints: 0, skills: { root: 1 } }, nameOf)).toMatch(/No skill points/);
    expect(unavailableReason(child, { level: 5, skillPoints: 1, skills: { root: 1 } }, nameOf)).toBeNull();
    expect(unavailableReason(root, { level: 5, skillPoints: 1, skills: { root: 3 } }, nameOf)).toBe('Fully learned.');
    expect(canSpend(child, { level: 5, skillPoints: 1, skills: { root: 1 } })).toBe(true);
    expect(canSpend(child, { level: 5, skillPoints: 0, skills: { root: 1 } })).toBe(false);
    expect(canSpend(root, { level: 5, skillPoints: 2, skills: { root: 3 } })).toBe(false);
  });

  it('lists requirements with whether they are met', () => {
    expect(requirementLines(child, { level: 4, skillPoints: 0, skills: {} }, nameOf)).toEqual([{ text: 'Level 4', met: true }, { text: 'Root', met: false }]);
    expect(requirementLines(root, { level: 1, skillPoints: 0, skills: {} }, nameOf)).toEqual([]);
  });

  it('describes the effect of a rank', () => {
    expect(rankEffect(root, 0, nameOf)).toBe('');
    expect(rankEffect(root, 2, nameOf)).toBe('+8% Armour');
    const teacher = node('t', 'One', 0, 0, { effect: { type: 'ability', ability: 'cleave' }, extraEffects: [{ type: 'perk', perk: 'kill_heal', value: 1 }] });
    expect(rankEffect(teacher, 1, () => 'Cleave')).toBe('Teaches Cleave');
    expect(taughtAbility(teacher)).toBe('cleave');
    expect(taughtAbility(root)).toBeNull();
  });
});
