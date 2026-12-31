import { describe, expect, it } from 'vitest';
import type { QuestInstance } from '../../../../sim/quests/types';
import { arrowAngle, describeWay, questTarget, resolveHint, turnInLine } from './guide';

const origin = { x: 0, z: 0 };
const quest = (over: Partial<QuestInstance>): QuestInstance => ({
  id: 'q', key: 'k', title: 'T', summary: 'S', kind: 'side', level: 1, giverNpcId: null, poiId: null, objectives: [], ready: false,
  rewards: { xp: 0, gold: 0, items: [], reputation: 0 }, turnIn: { mode: 'auto' }, subject: 's', ...over,
});

describe('quest guidance', () => {
  it('names distance and direction', () => {
    expect(describeWay(origin, { x: 0, z: -320 })).toBe('320 m north');
    expect(describeWay(origin, { x: 226, z: -226 })).toBe('320 m north-east');
    expect(describeWay(origin, { x: 0, z: 63 })).toBe('65 m south');
    expect(describeWay(origin, { x: -40, z: 0 })).toBe('40 m west');
    expect(describeWay(origin, { x: 3, z: 4 })).toBe('Close by');
  });

  it('turns the arrow against the view', () => {
    expect(arrowAngle(origin, { x: 0, z: -50 }, 0)).toBe(0);
    expect(arrowAngle(origin, { x: 50, z: 0 }, 0)).toBe(90);
    expect(arrowAngle(origin, { x: -50, z: 0 }, 0)).toBe(-90);
    // Looking east, something in the east is straight ahead.
    expect(arrowAngle(origin, { x: 50, z: 0 }, -Math.PI / 2)).toBe(0);
  });

  it('points at the first unfinished objective, then at whoever takes the quest', () => {
    const spec = { type: 'tame' } as const;
    const q = quest({
      objectives: [
        { label: 'a', progress: 1, goal: 1, spec, target: { x: 1, z: 1 } },
        { label: 'b', progress: 0, goal: 1, spec },
        { label: 'c', progress: 0, goal: 1, spec, target: { x: 3, z: 3 } },
      ],
      turnIn: { mode: 'npc', poiId: 'p', role: 'questgiver', label: 'the elder of Somewhere', x: 9, z: 9 },
    });
    expect(questTarget(q)).toEqual({ x: 3, z: 3 });
    q.ready = true;
    expect(questTarget(q)).toMatchObject({ x: 9, z: 9 });
    expect(turnInLine(q)).toBe('Return to the elder of Somewhere');
    expect(questTarget(quest({}))).toBeNull();
  });

  it('writes the player\'s keys into hints', () => {
    expect(resolveHint('Roll with {action:dodge}, map on {panel:map}.', (kind, id) => `<${kind} ${id}>`)).toBe('Roll with <action dodge>, map on <panel map>.');
  });
});
