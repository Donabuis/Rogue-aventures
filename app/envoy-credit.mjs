// A court may try the channel that brought back a verified answer.
// The civic record survives succession. It never creates a legal target,
// a promise to accept the terms, or additional random draws.
export const contactWindow=32;
const credit=8;
function connects(r,a,b,tick){
  const q=r?.inquiry;
  return q?.outcome==='answered'&&q.answer&&r.confirmed===q.closed&&
    tick>q.closed&&tick-q.closed<=contactWindow&&r.recipient===a&&
    (b===r.witness||b===r.subject);
}
function unused(w,r,b,stop){
  for(let i=stop-1;i>=0;i--){
    const e=w.events[i];
    if(!e)return false;
    if(e.tick<r.confirmed)break;
    if(e.envoyReport===r.id)return false;
    if((e.kind==='war'||e.kind==='petition')&&e.actors?.includes(r.recipient)&&e.actors.includes(b))return false;
  }
  return true;
}

export function tipOffer(w,a,b,chance,draw){
  if(draw<chance||draw>=Math.min(98,chance+credit))return;
  const reports=w.historyBook?.reports||[];
  for(let i=reports.length-1;i>=0;i--){
    const r=reports[i];
    if(w.tick-r.heard>contactWindow+8)break;
    if(connects(r,a,b,w.tick)&&unused(w,r,b,w.events.length))return r;
  }
}
export function validEnvoyOffer(w,e){
  if(e.envoyReport===undefined)return true;
  if(e.kind!=='petition'||!Number.isSafeInteger(e.envoyReport)||e.actors?.length!==2||
    e.pair?.length!==2||e.pair.some((v,i)=>v!==e.actors[i]))return false;
  const r=w.historyBook?.reports?.[e.envoyReport-1];
  return !!(r&&r.id===e.envoyReport&&connects(r,e.actors[0],e.actors[1],e.tick)&&unused(w,r,e.actors[1],e.id-1));
}
export function channelText(report,other){
  return other===report.witness?'Your court gave our messenger passage':'Your court answered our messenger';
}
