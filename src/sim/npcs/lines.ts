import { hash32 } from '../../core/rng';

/** What townsfolk say when spoken to. A greeting is an opener for the role and hour plus a remark on the land, the player or the times. */

interface RoleLines {
  day: readonly string[];
  night: readonly string[];
}

const ROLE_LINES: Record<string, RoleLines> = {
  vendor: {
    day: ['Rope, torches, bandages. The three things nobody buys until it is too late.', 'Have a look around. If it is on the shelf, it is for sale. If it is nailed down, it is the shelf.', 'Fresh crates this morning, and half of them are even what I ordered.'],
    night: ['The shutters are down, friend. Even coin has to sleep.', 'Counting is for the night, selling is for the morning. Come back with the sun.'],
  },
  smith: {
    day: ['Mind the sparks. What are you after: something to hit with, or something to be hit in?', 'Good steel is only patience you can hold. Lucky for you, I was patient all week.', 'If it bends, bring it back. If it breaks, bring back whoever you hit.'],
    night: ['The forge is banked for the night. Hot iron and tired hands make poor friends.', 'I hear the hammer in my sleep, you know. Come back when I am paid to hear it.'],
  },
  alchemist: {
    day: ['Do not lean on that. Or that. The green one is only tea.', 'Every bottle here has been tested. Mostly on me.', 'Red mends, blue wakes the mind, and anything that glows costs extra.'],
    night: ['Some of these only brew in the dark, so you find me awake. Not open, mind you. Awake.', 'Never buy a potion by candlelight. That is how my uncle turned blue.'],
  },
  cook: {
    day: ['Sit, sit. Nobody saves the world on an empty stomach.', 'There is a pot on, there is always a pot on. And the beds are aired.', 'You look like three days of cold rations. Let us see to that.'],
    night: ['Come in out of the dark. The kitchen is cold, but the beds are warm.', 'Late road, was it? I keep a lamp lit for exactly your sort.'],
  },
  trainer: {
    day: ['Stand up straight. There, you are half trained already.', 'Every road to strength is open to you. You only have to walk one at a time.', 'I have broken every bone that matters and learned something from each.'],
    night: ['The dark is good practice. Nothing out there waits for noon.', 'Still on your feet? Good. Then we can still work.'],
  },
  questgiver: {
    day: ['There you are. The board is full, and my knees are not what they were.', 'People come to me with their troubles. I am hoping to pass a few on.', 'A Kindler, by the look of you. We had begun to think the road had none left.'],
    night: ['I sleep little these days. The cold beacon sits badly with me.', 'Speak softly, the little ones are abed. What brings you to me so late?'],
  },
  stablemaster: {
    day: ['Slow hands, low voice, and never come up from behind. That goes for me as well.', 'They know a kind heart at forty paces. An apple helps from forty-one.', 'Feed the beast first and yourself second. That is the whole of the craft.'],
    night: ['Hush now, they are just settled. Feed goes back on sale at sunrise.', 'You hear that? That is the sound of nobody kicking a stall door. Let us keep it so.'],
  },
  guard: {
    day: ['All quiet, and I would thank you to leave it that way.', 'Keep to the road and it will mostly keep to you.', 'I watch the road. The road watches back. We have an understanding.'],
    night: ['Stay near the lamps. Things walk at night that do not care for walls.', 'If you must go out there, make noise. No, on second thought, make none at all.'],
  },
  villager: {
    day: ['Oh! A new face. We were getting tired of the old ones.', 'Fine day to be standing about, and I mean to make the most of it.', 'If you are looking for the well, it is the thing with the bucket.', 'Do not mind me. I am working very hard at resting.'],
    night: ['Is it morning? No? Then why are we talking?', 'Bolt the door, bank the fire, and hope the wind keeps to its own business.'],
  },
};

const BIOME_LINES: Record<string, readonly string[]> = {
  meadow: ['The grass is high this year; you could lose a cow in it. We did.', 'When the wind crosses the meadow it sounds like the sea, or so sailors tell me.'],
  forest: ['The trees creep closer every winter. I have started counting them.', 'Leave the old oaks a kind word. It costs nothing, and you never know.'],
  pinewood: ['You will smell of resin for a week. There are worse things to smell of.', 'Snow comes early under the pines, and it stays for supper.'],
  tundra: ['Keep moving out there. The cold takes those who stop to admire it.', 'Our word for spring is the same as our word for rumour.'],
  alpine: ['Watch your step. The mountain only ever teaches that lesson once.', 'The air is thin up here, so we try not to waste it on small talk.'],
  desert: ['Drink before you are thirsty, walk before it is hot, and never trust a flat horizon.', 'Sand gets into everything. The bread, the beds, the conversation.'],
  savanna: ['If the grazers lift their heads all at once, climb something.', 'The sun paints the grass gold every evening. It is the only gold most of us see.'],
  jungle: ['Shake out your boots. Every time. I will not say it twice.', 'Whatever you hang up to dry here will be a garden by morning.'],
  bog: ['Follow the reeds. Reeds need ground, and so do you.', 'If the mud asks for your boot, let it have the boot.'],
  ashlands: ['The ground is warm all year. It is less of a comfort than you would think.', 'We sweep the ash each morning, and each morning it thanks us by coming back.'],
  sporewood: ['Do not eat the ones that hum.', 'The spores make for strange dreams. Last night I was a teapot.'],
  shardlands: ['The crystals ring before a storm. When they stop ringing, get indoors.', 'Walk softly. The ground here remembers every footstep and repeats it.'],
};

const LOST_LINES = ['Folk say the beacon could burn again. Folk say a lot of things, but I would like to see that one.', 'Ever since the beacon went cold, the nights have felt longer. Perhaps they are.'];
const FREED_LINES = ['The beacon burns, and that is your doing. Do not think we will forget it.', 'My grandmother used to talk about the beacon\'s light. Now I can tell her she undersold it.', 'Children play outside the lamps again. That is worth more than any speech I could make you.'];
const KNOWN_LINES = ['Good to see you again. People here have started to use your name.', 'You are becoming a regular. We may have to start being honest with you.'];
const FRIEND_LINES = ['For a friend I would open even the good cupboard.', 'You are always welcome here. I mean it, and I do not say it to everyone.'];
const CHAMPION_LINES = ['Our champion! Stand here a moment, I want the neighbours to see.', 'They are arguing about where to put your statue. I voted for the shade.'];

export interface GreetingContext {
  role: string;
  biome: string;
  night: boolean;
  liberated: boolean;
  /** Index into STANDINGS. */
  standing: number;
  /** Any number; different rolls give different greetings. */
  roll: number;
}

export function greeting(c: GreetingContext): string {
  const role = ROLE_LINES[c.role] ?? (ROLE_LINES.villager as RoleLines);
  let h = hash32(c.roll);
  const pick = (lines: readonly string[]): string => {
    h = hash32(h + 0x9e3779b9);
    return lines[h % lines.length] as string;
  };
  const opener = pick(c.night ? role.night : role.day);
  const remarks: Array<readonly string[]> = [];
  const biome = BIOME_LINES[c.biome];
  if (biome) remarks.push(biome);
  if (c.liberated) remarks.push(FREED_LINES, FREED_LINES);
  else remarks.push(LOST_LINES);
  if (c.standing === 1) remarks.push(KNOWN_LINES);
  else if (c.standing === 2) remarks.push(FRIEND_LINES, FRIEND_LINES);
  else if (c.standing >= 3) remarks.push(CHAMPION_LINES, CHAMPION_LINES);
  h = hash32(h + 0x9e3779b9);
  return `${opener} ${pick(remarks[h % remarks.length] as readonly string[])}`;
}

/** Every greeting line, for tests. */
export const ALL_LINES: readonly string[] = [
  ...Object.values(ROLE_LINES).flatMap((r) => [...r.day, ...r.night]), ...Object.values(BIOME_LINES).flat(), ...LOST_LINES, ...FREED_LINES, ...KNOWN_LINES, ...FRIEND_LINES,
  ...CHAMPION_LINES,
];
