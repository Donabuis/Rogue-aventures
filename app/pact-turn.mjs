// Feed in chronological order, with one cursor per pair of national IDs.
// This cursor lives in a reader, never in a save. A second pact without
// another war cannot produce a second account of the same reconciliation.
export function pactTurn(w,e,cursor){
  if(!e.id||!e.actors?.[1]||e.actors[0]===e.actors[1])return;
  const same=t=>t?.actors?.slice(0,2).length===2&&e.actors.slice(0,2).every(id=>t.actors.slice(0,2).includes(id));
  if(e.kind==='war'){cursor.pactWar=e;cursor.pactPeace=null;return;}
  const war=cursor.pactWar;
  if(!war||!same(war)||war.id>=e.id)return;
  if(e.kind==='peace'){
    cursor.pactPeace=(e.conflict?e.conflict===war.id:e.since===war.tick)&&war.tick<=e.tick?e:null;
    return;
  }
  const peace=cursor.pactPeace;
  if(!peace||!same(peace)||peace.id>=e.id||peace.tick>e.tick||
    !(e.kind==='coalition'||e.kind==='alliance'&&['union','sea-charter','alliance'].includes(e.cause)))return;
  cursor.pactWar=cursor.pactPeace=null;
  if(!e.actors.slice(0,2).every(id=>w.historyBook?.civilizations[id]))return;
  return {war,peace,pact:e,key:'pact-'+e.id};
}

// Each thread is already grouped by a pair of immutable nation IDs.
// Keep the treaty's written term distinct from the date of the next war.
export function peaceTurn(w,e,cursor){
  if(!e.id||!e.actors?.[1]||e.actors[0]===e.actors[1])return;
  const prior=cursor.settlement;
  if(e.kind==='war'){
    if(prior)prior.returnWar=e;
    cursor.lastWar=e;
    cursor.settlement=null;
    return;
  }
  if(e.kind==='accord'){
    cursor.settlement=null;
    if(!cursor.lastWar||e.cause!=='settlement'||!Number.isInteger(e.until)||e.until<=e.tick||
      !e.actors.slice(0,2).every(id=>w.historyBook?.civilizations[id]))return;
    const sources=[e];
    let x=e;
    for(const kind of ['counter','petition']){
      const prev=w.events[x.link-1];
      if(prev?.kind===kind&&prev.id<x.id&&prev.id>cursor.lastWar.id&&
        e.actors.every(id=>prev.actors?.includes(id))){sources.unshift(prev);x=prev;}
    }
    return cursor.settlement={key:'peace-'+e.id,war:cursor.lastWar,accord:e,sources,until:e.until,changes:[]};
  }
  if(!prior||!['challenge','renewal','petition','refusal','counter','standdown'].includes(e.kind))return;
  if(e.link!==prior.accord.id&&!prior.changes.some(x=>x.id===e.link))return;
  if(e.kind==='renewal'&&Number.isInteger(e.until))prior.until=Math.max(prior.until,e.until);
  prior.changes.push(e);
}
