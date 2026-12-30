/** Original fantasy name generator for the character creation screen. Pure: pass any 0..1 random source. */

const STARTS = [
  'Bren', 'Cal', 'Dor', 'El', 'Fen', 'Gar', 'Hal', 'Isk', 'Jor', 'Kae', 'Lor', 'Mar', 'Nyr', 'Or', 'Per', 'Quil', 'Ras',
  'Sel', 'Tor', 'Ul', 'Vey', 'Wren', 'Yor', 'Zan', 'Ash', 'Bryn', 'Cor', 'Dav', 'Em', 'Fa', 'Gwen', 'Hes', 'Il', 'Kes',
  'Lu', 'Mi', 'No', 'Os', 'Py', 'Ro', 'Sy', 'Ta', 'Va', 'Wil', 'Th', 'Sh', 'Br', 'Dr',
];
const MIDS = ['a', 'e', 'i', 'o', 'u', 'ae', 'ia', 'an', 'el', 'ir', 'or', 'en', 'al', 'is', 'ar', 'eo', 'y'];
const ENDS = [
  'dric', 'wyn', 'mar', 'th', 'ren', 'lis', 'dor', 'vane', 'ric', 'sa', 'na', 'mir', 'gard', 'las', 'eth', 'ion', 'ara',
  'is', 'wick', 'len', 'ra', 'rin', 'dis', 'bel', 'ke', 'ley', 'mond', 'ne', 'ros', 'tha', 'vyn', 'well',
];

const VOWELS = 'aeiouy';
const isVowel = (c: string): boolean => VOWELS.includes(c.toLowerCase());

const pick = (list: readonly string[], rand: () => number): string =>
  list[Math.min(list.length - 1, Math.floor(rand() * list.length))] as string;

/** True when the name has no run of three vowels or three consonants and no doubled-up awkward joins. */
function pronounceable(name: string): boolean {
  let run = 1;
  for (let i = 1; i < name.length; i++) {
    const a = name.charAt(i - 1).toLowerCase();
    const b = name.charAt(i).toLowerCase();
    run = isVowel(a) === isVowel(b) ? run + 1 : 1;
    if (run > (isVowel(b) ? 2 : 3)) return false;
    if (i >= 2 && b === a && a === name.charAt(i - 2).toLowerCase()) return false;
  }
  return true;
}

/** A capitalized name of 3 to 12 letters, e.g. "Kaelis", "Torendric", "Wrenara". */
export function generateName(rand: () => number): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    const start = pick(STARTS, rand);
    const needsVowel = !isVowel(start.charAt(start.length - 1));
    const long = rand() < 0.3;
    let name = start;
    if (needsVowel || long) name += pick(MIDS, rand);
    if (long) name += pick(MIDS, rand).replace(/^[aeiouy]+/, '') || 'r';
    let end = pick(ENDS, rand);
    if (isVowel(name.charAt(name.length - 1)) && isVowel(end.charAt(0))) end = end.slice(1);
    name += end;
    if (name.length >= 3 && name.length <= 12 && pronounceable(name)) return name;
  }
  return 'Kindler';
}
