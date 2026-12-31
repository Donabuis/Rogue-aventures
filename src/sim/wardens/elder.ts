import type { Poi } from '../world/types';
import type { WardenInfo } from './roster';

export type LandState = 'occupied' | 'awake' | 'liberated';

/** What a settlement's elder says about the Warden of the land. */
export function elderLine(info: WardenInfo, lair: Poi, state: LandState): { label: string; text: string } {
  switch (state) {
    case 'occupied':
      return {
        label: 'What holds this land?',
        text: `${info.name}. We say ${info.title} when we have to say it at all. It sleeps at ${lair.name}, and its altar will not answer anyone yet. Its strength is rooted in the deep places here. Empty one of the dungeons and it will feel that, believe me.`,
      };
    case 'awake':
      return {
        label: 'The altar is awake. What now?',
        text: `So that was you. The dogs have not stopped barking since. Go to ${lair.name}, Kindler, and put your hand on the stone. ${info.name} will come. Eat first, bring something for the wounds, and watch the ground: it always shows you where the next blow falls.`,
      };
    case 'liberated':
      return {
        label: `How is life without ${info.name}?`,
        text: 'Quiet. The good sort. You can see the beacon from every doorstep, and people have started building with windows on that side. Go and stand by it when you are tired. It remembers who lit it.',
      };
  }
}
