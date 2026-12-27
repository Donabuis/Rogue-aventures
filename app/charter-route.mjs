const label = (w,id) => w.nations.find(n=>n.id===id)?.name || 'an unrecognized council';
export const hasHeritage = (n,rule) => {
  const tags=[n?.culture,...(n?.heritage||[])].filter(x=>typeof x==='string').map(x=>x.toLowerCase());
  return !rule.cultures.length || tags.includes('any') || tags.includes('sandbox') || rule.cultures.some(x=>x.toLowerCase()==='any'||tags.includes(x.toLowerCase()));
};

// Founding a successor and joining it as a partner are different roles.
// Inspect only the path still ahead. A later tier or heritage change must
// never invalidate a stage the council has already earned.
export function routeBlocker(w,n,r){
  if(!r.requires||n.lineage?.includes(r.requires))return null;
  const seen=new Set([r.id]),pending=[];
  for(let stage=r;stage.requires&&!n.lineage?.includes(stage.requires);){
    if(seen.has(stage.requires))return 'The formation path loops back to '+stage.requires+'. Check the charter links.';
    const parent=w.formations.find(p=>p.id===stage.requires);
    if(!parent)return stage.name+' requires a missing charter ('+stage.requires+').';
    seen.add(parent.id);pending.push(parent);stage=parent;
  }
  for(const stage of pending.reverse()){
    const prior=w.formed[stage.id];
    if(prior&&prior.nation!==n.id)return label(w,prior.nation)+' already proclaimed '+stage.name+'.';
    if(stage.sponsor&&stage.sponsor!==n.id)return 'Only '+label(w,stage.sponsor)+' can sponsor the earlier charter, '+stage.name+'.';
    if(!hasHeritage(n,stage))return stage.name+' requires '+stage.cultures.join(' or ')+' heritage. '+n.name+' cannot lead this path.';
    if(!w.enabledTiers.includes(stage.tier))return 'Enable tier '+stage.tier+' to proclaim '+stage.name+' first.';
  }
  return null;
}
