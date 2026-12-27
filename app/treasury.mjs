// Ordinary income corrects legacy balances at the next annual update.
// An award or incoming transfer must never reduce an existing balance.
export const GOLD_LIMIT=100000;
export const validGold=value=>Number.isInteger(value)&&value>=0&&value<=GOLD_LIMIT;
export const roomForGold=n=>Math.max(0,Math.floor(GOLD_LIMIT-n.gold));
export function creditGold(n,amount){
  const received=Math.min(amount,roomForGold(n));
  n.gold+=received;
  return received;
}
export function transferGold(from,to,amount){
  const sent=creditGold(to,Math.max(0,Math.min(amount,Math.floor(from.gold))));
  from.gold-=sent;
  return sent;
}
