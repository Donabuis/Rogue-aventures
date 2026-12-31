/** Wording of the generated quests. Every kind has at least six titles and six summaries, combined at random. */

export interface Wording {
  titles: readonly string[];
  summaries: readonly string[];
}

export type WordingKey = 'hunt' | 'camp' | 'dungeon' | 'gather' | 'commission' | 'discover' | 'champion' | 'attune' | 'errand' | 'tame';

export const WORDING: Record<WordingKey, Wording> = {
  hunt: {
    titles: ['Thin Out the {creatures}', 'Too Many {creatures}', '{creature} Trouble', 'Teeth at the Fence', 'Quieter Nights in {town}', 'The {creature} Tally', 'Keep Them Moving'],
    summaries: [
      'The {creatures} have grown bold around {place}. Bring their number down by {n}.',
      'Nobody walks the road past {place} any more. {n} fewer {creatures} would change that.',
      'We lost a cart to {creatures} last week. Settle the account: {n} of them, anywhere in {land}.',
      'The herders are sleeping with their boots on. Drive off {n} {creatures} and let them rest.',
      'Every spring there are more {creatures} in {land}. This year we would like {n} fewer.',
      'A child counted the {creatures} near {place} and stopped at thirty. Start with {n}.',
      'The guard is paid to watch the gate, not the wilds. You are paid for {n} {creatures}.',
    ],
  },
  camp: {
    titles: ['Smoke over {place}', 'Break the Camp', 'Unwelcome Neighbours', 'Put Out Their Fires', 'The Trouble at {place}', 'Clear Ground'],
    summaries: [
      'Something has settled at {place} and it is not friendly. Clear it out, all of it.',
      'There are fires at {place} that none of us lit. See that they go cold.',
      'Whatever holds {place} has started raiding our stores. End it at the source.',
      'The scouts will not go near {place} again. Go in their stead, and leave nothing standing guard.',
      'We could use the ground at {place}, once it stops biting. Clear the camp.',
      'They picked {place} because it overlooks the road. Take it back from them.',
    ],
  },
  dungeon: {
    titles: ['What Was Left in {place}', 'Below {place}', 'The Last Ledger', 'Down the Ladder', 'An Heirloom in the Dark', 'Nobody Came Back Up'],
    summaries: [
      'My brother left a strongbox in {place} when he fled it. Fight your way to the last hall and we will call it ours again.',
      'The old ledgers of {town} lie somewhere under {place}. The way to them runs through everything that lives there.',
      'We sealed {place} once. The seal did not hold. Go down, clear it to the last room, and bring back word.',
      'There is a chest at the bottom of {place} with my family\'s mark on it. What guards it will not hand it over.',
      'Three of ours went into {place} after a lost heirloom. Finish what they started, and come back up.',
      'Something in {place} is knocking on the walls at night. Find the last hall and make it stop.',
    ],
  },
  gather: {
    titles: ['Short on {item}', '{item} for {town}', 'Empty Shelves', 'A Basket to Fill', 'Before the Stores Run Dry', 'Wanted: {item}'],
    summaries: [
      'The stores are down to dust and good intentions. Bring {n} {item}; {source}.',
      'We trade in {item}, and today we have none to trade. {n} would see us through; {source}.',
      'I need {n} {item} and my knees need me to stay here. A hint: {source}.',
      'There is good coin in {item} this week. Bring {n} and it is yours; {source}.',
      'A buyer is coming from the next land and I promised {n} {item}. As for where: {source}.',
      'Winter does not wait for full shelves. Fetch {n} {item}. You will find that {source}.',
    ],
  },
  commission: {
    titles: ['Made to Order: {item}', 'A Steady Hand', 'Work for the {station}', '{item}, and Soon', 'The Order Book', 'Good Work Wanted'],
    summaries: [
      'Our own crafters are behind. Make {n} {item} and bring them to me while they are fresh.',
      'I have an order for {n} {item} and nobody free to fill it. The {station} is yours for the day.',
      'Anyone can buy {item}. I want {n} made by someone who has been out there and knows why they matter.',
      'The guard asked for {n} {item}. Make them well: people will rely on them.',
      'Use the {station}, use what the land gives, and bring me {n} {item}.',
      'My apprentice burned the last batch of {item}. Could you make {n} before anyone asks?',
    ],
  },
  discover: {
    titles: ['A Blank on the Map', 'Find {place}', 'Someone Should Look', 'Old Names, Lost Places', 'The Road to {place}', 'Eyes on {place}'],
    summaries: [
      'The old maps mark {place}, and nobody living has seen it. Go and look.',
      'Grandmother swore by {place}. Find it, so I can tell her she was right.',
      'We want {place} on the new map. For that, someone has to stand in front of it.',
      'A traveller spoke of {place} and then could not say where it was. Can you?',
      'If {place} still stands, we should know. If it does not, we should know that too.',
      'There is a gap in the map where {place} ought to be. Fill it in.',
    ],
  },
  champion: {
    titles: ['The Hunt for {creature}', 'A Name to Fear', '{creature}', 'The One They Whisper About', 'A Price on {creature}', 'Older Than the Fences'],
    summaries: [
      '{creature} has been seen near {place}. Every hunter here has a story about it. Give them a last one.',
      'We do not name beasts lightly. {creature} earned the name. You will find it by {place}.',
      'The purse for {creature} has gone unclaimed for years. Its tracks lead to {place}.',
      '{creature} took the guard captain\'s horse, and nearly the captain. Look around {place}, and look twice.',
      'Three traps, two good spears, and {creature} still walks by {place}. Try something better.',
      'When {creature} is near {place}, even the birds are quiet. End its reign.',
    ],
  },
  attune: {
    titles: ['Wake the {place}', 'A Longer Stride', 'Stones That Remember', 'Shorten the Road', 'One More Stone', 'The Far Marker'],
    summaries: [
      'The {place} has stood silent for years. Lay a hand on it, and the way there will be short for good.',
      'Every waystone woken makes the world a little smaller. The {place} is next.',
      'Our messengers need the {place}. It answers to Kindlers, so it has to be you.',
      'A stone nobody touches forgets its road. Go and remind the {place}.',
      'Find the {place} and attune it. You will thank yourself the next time your feet hurt.',
      'I can see the {place} on the map and not in my mind. Attune it and mend that.',
    ],
  },
  errand: {
    titles: ['A Parcel for {town2}', 'Handle with Care', 'To {npc}', 'The Long Delivery', 'Sealed and Signed For', 'Across the Border'],
    summaries: [
      'This parcel belongs with {npc} in {town2}. Do not shake it, and do not ask.',
      'The last messenger to {town2} stopped for a nap and was robbed of his boots. Bring this to {npc}, and keep yours on.',
      '{npc} in {town2} has waited a month for this. Please make it a month and a day at most.',
      'It is only a small box, but {town2} is a long way. {npc} will pay you on arrival.',
      'Take this to {npc} in {town2}. If it hums on the way, walk faster.',
      'A letter, a jar and a promise, all for {npc} in {town2}. Deliver the first two and I will see to the third.',
    ],
  },
  tame: {
    titles: ['A Friend with {creature} Manners', 'Gentle Hands', 'Earn Its Trust', 'No Rope, No Whip', 'The {creature} Question', 'Better Company'],
    summaries: [
      'The stable wants to know whether a {creature} can be tamed. Offer it {food}, and be patient.',
      'Anyone can fight a {creature}. Befriend one instead. They cannot resist {food}.',
      'My daughter says a {creature} followed her home once. Show me it can be done; bring {food}.',
      'Put your weapon away for an hour and win over a {creature}. Start with {food}.',
      'They say a {creature} never forgets who fed it. Find out, with {food} in your hand.',
      'You have a calm way about you. Go and tame a {creature}. {food} will help.',
    ],
  },
};

/** Replace {name} markers. Unknown markers are left as they are, so a typo shows up in tests. */
export const fill = (text: string, vars: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (whole, key: string) => (vars[key] !== undefined ? String(vars[key]) : whole));

/** Plural of a creature name: "Hedge Prowler" to "Hedge Prowlers". Names that already end in s stay as they are. */
export function plural(name: string): string {
  if (/s$/i.test(name)) return name;
  if (/(x|ch|sh)$/i.test(name)) return `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

const ROLE_NAMES: Record<string, string> = {
  questgiver: 'elder', vendor: 'shopkeeper', smith: 'smith', alchemist: 'alchemist', cook: 'cook', trainer: 'trainer', stablemaster: 'stablemaster',
};
export const roleName = (role: string): string => ROLE_NAMES[role] ?? role;

const STATION_NAMES: Record<string, string> = { alchemy: 'alchemy table', cooking: 'cooking pot' };
export const stationName = (station: string): string => STATION_NAMES[station] ?? station;

const NUMBER_WORDS: Record<number, string> = { 2: 'Two', 4: 'Four', 8: 'Eight', 16: 'Sixteen' };
export const numberWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);
