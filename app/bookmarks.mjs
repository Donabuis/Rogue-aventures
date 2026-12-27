// Offline snapshots stop at the same tick as the seeded preview. Only the
// past travels in the bundle. The next season always runs the real engine.
import {importCampaign} from './save-book.mjs';
import {restore} from './engine.mjs';
import {initStudio} from './studio.mjs';
import {startHistory} from './living-history.mjs';
import {createReplay} from './watch-replay.mjs';

const starts={
  'turin-vote':['Atlas',263,()=>fetch('./turin-vote.json')],
  market:['Atlas',395,()=>fetch('./venice.json')],
  feast:['Parliament',123,()=>fetch('./dijon.json')],
  prague:['Lakes',83,()=>fetch('./prague.json')],
  dresden:['Autumn',280,()=>fetch('./dresden.json')],
  stettin:['Aster',560,()=>fetch('./stettin.json')],
  hanse:['1648',965,()=>fetch('./hanse-talks.json')],
  passage:['1648',276,()=>fetch('./sea-meeting.json')],
  aragon:['1648',1324,()=>fetch('./aragon-crossing.json')],
  returning:['Aster',528,()=>fetch('./third-crossing.json')],
  homecoming:['Odyssey',627,()=>fetch('./road-home.json')],
  bordeaux:['Aster',125,()=>fetch('./bordeaux-talks.json')],
  innsbruck:['1648',63,()=>fetch('./innsbruck-reply.json')],
  turin:['Aster',211,()=>fetch('./turin-peace.json')],
  chapter:['Aster',200,()=>fetch('./zagreb.json')]
};

export async function readOpening(kind,source){
  const [seed,tick,request]=starts[kind];
  const record=source??await (await request()).json();
  const {world,replay,...meta}=await importCampaign(JSON.stringify(record));
  const w=initStudio(restore(world));
  if(w.player||w.mapId!=='europe'||w.tick!==tick||w.seed!==seed)throw Error('The story date does not match.');
  if(kind==='turin-vote'&&(!w.concord?.votes.some(v=>v.source===meta.union?.source&&v.due===264&&v.a===3&&v.b===4)||
     meta.union.owner!==3||w.events[meta.union.source-1]?.cell!==meta.union.cell))throw Error('The proposed union cannot be located.');
  startHistory(w);
  const reel=createReplay(replay);reel.sample(w);
  return {w,replay:reel.serialize(),...meta};
}

