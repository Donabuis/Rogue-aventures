/** Where the next thing to do lies, and how it is told: pure functions for the tracker, the journal and tests. */
import type { QuestInstance } from '../../../../sim/quests/types';
import { angleDiff, yawFromDir } from '../../../../core/math';

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
/** Closer than this there is nothing to point at. */
const NEARBY = 12;

interface Point {
  x: number;
  z: number;
}

/** The spot the quest sends the player to: the first unfinished objective with a place, or whoever takes it. */
export function questTarget(q: QuestInstance): Point | null {
  if (q.ready) return q.turnIn.mode === 'auto' ? null : q.turnIn;
  return q.objectives.find((o) => o.progress < o.goal && o.target)?.target ?? null;
}

/** "320 m north-east", or "Close by". Steps are coarse so that the text settles while walking. */
export function describeWay(from: Point, to: Point): string {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < NEARBY) return 'Close by';
  const step = d < 100 ? 5 : 10;
  // Clockwise from north, which lies towards -Z.
  const sector = Math.round((Math.atan2(dx, -dz) / (Math.PI * 2)) * 8);
  return `${Math.round(d / step) * step} m ${COMPASS[((sector % 8) + 8) % 8]}`;
}

/** Degrees to turn an upward arrow so that it points at the target as seen by a camera with this yaw. */
export function arrowAngle(from: Point, to: Point, viewYaw: number): number {
  return Math.round((-angleDiff(viewYaw, yawFromDir(to.x - from.x, to.z - from.z)) * 180) / Math.PI / 5) * 5 + 0;
}

/** What finishes a ready quest, as a line in the objective list. */
export function turnInLine(q: QuestInstance): string {
  return q.turnIn.mode === 'npc' ? `Return to ${q.turnIn.label}` : q.turnIn.mode === 'board' ? 'Hand it in at the notice board' : 'Done';
}

/** Fill `{action:dodge}` and `{panel:map}` in a hint with the labels of the player's controls. */
export const resolveHint = (hint: string, label: (kind: 'action' | 'panel', id: string) => string): string =>
  hint.replace(/\{(action|panel):(\w+)\}/g, (_whole, kind: 'action' | 'panel', id: string) => label(kind, id));
