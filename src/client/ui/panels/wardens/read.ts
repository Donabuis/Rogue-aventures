import { type LevelTone, levelTone } from '../../format';

/** An honest one-line judgement of a Warden's level against the player's. */
export interface DifficultyRead {
  tone: LevelTone;
  label: string;
  text: string;
}

const READS: Record<LevelTone, [label: string, text: string]> = {
  trivial: ['Outgrown', 'You are far beyond this Warden. It will still try.'],
  easy: ['Favourable', 'You have the upper hand. Stay awake and you will win.'],
  even: ['A fair fight', 'You are a match for each other. Dodge the big attacks and strike in the openings.'],
  hard: ['Dangerous', 'It is stronger than you. A few mistakes will end the attempt.'],
  deadly: ['Deadly', 'It is far stronger than you. One clean hit may be enough. Consider coming back later.'],
};

export function difficultyRead(wardenLevel: number, playerLevel: number): DifficultyRead {
  const tone = levelTone(wardenLevel, playerLevel);
  const [label, text] = READS[tone];
  return { tone, label, text };
}

/** Permanent rewards by number of freed lands, as shown in the journal. */
export const LADDER: ReadonlyArray<{ at: number; icon: string; name: string }> = [
  { at: 1, icon: 'leap', name: 'Double jump' },
  { at: 2, icon: 'paw', name: 'Riding' },
  { at: 3, icon: 'feather', name: 'Swifter glider' },
  { at: 4, icon: 'crown', name: 'Higher world tier' },
];
/** From the last rung on, the reward repeats every this many lands. */
export const LADDER_REPEAT = 4;

/** Freed lands still missing until the next world tier step, 1 to LADDER_REPEAT. */
export const landsToNextTier = (freed: number): number => LADDER_REPEAT - (freed % LADDER_REPEAT);
