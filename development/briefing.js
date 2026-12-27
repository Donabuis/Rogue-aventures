/* Atlas 2.10: read-only observer briefing. No simulation writes. */
function briefingData110(world,archive,span,decode){
 const end=world.tick, target=Math.max(0,end-span),size=world.owner.length;
 const frames=archive?.width>0&&archive?.height>0?archive.frames||[]:[];
 let index=frames.findLastIndex(f=>f[0]<=target&&f[0]<end);
 if(index<0)index=frames.findIndex(f=>f[0]<end);
 let before=null,start=target,palette=[],error=false,oldTotals=null,mw=world.w,mh=world.h;
 if(index>=0)try{
  const frame=frames[index];palette=frame[1].map(i=>archive.palette[i]);
  if(palette.some(p=>!p||!Number.isInteger(p[0])))throw Error('Invalid palette');
  mw=archive.width;mh=archive.height;const cells=decode(frame[2],mw*mh,palette.length);before=new Int32Array(mw*mh);
  for(let i=0;i<before.length;i++)before[i]=cells[i]?palette[cells[i]-1][0]:0;
  const totals=archive.details?.[index]?.[0];if(Array.isArray(totals)&&totals.length===palette.length&&totals.every(n=>Number.isInteger(n)&&n>=0))oldTotals=new Map(palette.map((p,i)=>[p[0],totals[i]]));
  start=frame[0];
 }catch{before=null;error=true;mw=world.w;mh=world.h;}
 const rows=new Map();
 function row(id){if(!rows.has(id))rows.set(id,{id,now:0,old:0,gain:0,loss:0});return rows.get(id)}
 let changed=0;
 for(let i=0;i<size;i++)if(world.terrain[i]&&world.owner[i]>0)row(world.owner[i]).now++;
 const source=i=>Math.min(world.h-1,Math.floor((Math.floor(i/mw)+.5)*world.h/mh))*world.w+Math.min(world.w-1,Math.floor((i%mw+.5)*world.w/mw));
 if(before)for(let i=0;i<before.length;i++){const j=source(i),a=before[i],b=world.terrain[j]&&world.owner[j]>0?world.owner[j]:0;if(a!==b){changed++;if(a)row(a).loss++;if(b)row(b).gain++;}}
 if(oldTotals)for(const [id,total] of oldTotals)if(total)row(id).old=total;
 const events=world.events.filter((e,i)=>e&&e.id===i+1&&e.tick<=end&&(before?e.tick>start:e.tick>=start)&&e.text&&!['intent','fleet','world'].includes(e.kind));
 const names=new Map(palette.map(p=>[p[0],{name:p[1],color:p[2]}]));
 for(const n of world.nations)names.set(n.id,n);
 return {before,start,end,changed,error,events,names,mw,mh,source,exact:!!oldTotals,rows:[...rows.values()].map(x=>({...x,net:oldTotals?x.now-x.old:x.gain-x.loss})).sort((a,b)=>before?Math.abs(b.net)-Math.abs(a.net)||b.gain+b.loss-a.gain-a.loss||b.now-a.now:a.now===b.now?a.id-b.id:b.now-a.now)};
}
function installBriefing110(api){
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n};
 const button=(text,fn,cls='brief110-button')=>{const n=el('button',cls,text);n.type='button';n.onclick=fn;return n};
 const date=t=>['Spring','Summer','Autumn','Winter'][t%4]+' · Year '+(1+Math.floor(t/4));
 const number=n=>n.toLocaleString('en-US');
 const signed=n=>n>0?'+'+number(n):n<0?'−'+number(-n):'0';
 function open(){const world=api.world();if(!world)return;const archive=api.archive();
  api.dialog('World briefing',(root,dialog)=>{
   dialog.classList.add('brief110');let span=4,selected=0,filter='all',report;
   const top=el('div','brief110-top'),period=el('div','brief110-period'),caption=el('p','brief110-caption'),stats=el('div','brief110-stats'),grid=el('div','brief110-grid'),chart=el('section','brief110-chart'),list=el('section','brief110-list'),canvas=el('canvas','brief110-map'),legend=el('p','brief110-legend'),rows=el('div','brief110-rows'),events=el('section','brief110-events'),eventHead=el('div','brief110-eventhead'),eventRows=el('div','brief110-eventrows');
   canvas.setAttribute('role','img');canvas.title='Tap a nation on the map to filter its records';canvas.addEventListener('click',e=>{if(!report)return;const box=canvas.getBoundingClientRect(),scale=Math.min(box.width/report.mw,box.height/report.mh),x=Math.floor((e.clientX-box.left-(box.width-report.mw*scale)/2)/scale),y=Math.floor((e.clientY-box.top-(box.height-report.mh*scale)/2)/scale);if(x<0||y<0||x>=report.mw||y>=report.mh)return;const j=report.source(y*report.mw+x),id=world.terrain[j]&&world.owner[j]>0?world.owner[j]:0;selected=selected===id?0:id;draw();renderRows();renderEvents()});chart.append(el('h3',null,'Territorial change'),canvas,legend);list.append(el('h3',null,'Nations'),rows);grid.append(chart,list);events.append(eventHead,eventRows);top.append(el('small',null,'THE WORLD IN REVIEW'),el('h3',null,world.mapName||'Current world'),period,caption);root.append(top,stats,grid,events);
   const ranges=[[4,'1 year'],[16,'4 years'],[40,'10 years']];
   for(const [n,label] of ranges){const b=button(label,()=>{span=n;selected=0;render()});b.dataset.span=n;period.append(b)}
   const kinds={war:'Conflict',battle:'Conflict',capture:'Conflict',raid:'Conflict',revolt:'Conflict',landing:'Conflict',siege:'Conflict',strike:'Conflict',peace:'Diplomacy',alliance:'Diplomacy',coalition:'Diplomacy',trade:'Diplomacy',accord:'Diplomacy',truce:'Diplomacy',marriage:'Diplomacy',marketpact:'Diplomacy'};
   const name=id=>report.names.get(id)?.name||'Nation '+id;
   function draw(){
    const w=report.mw,h=report.mh;canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d'),img=ctx.createImageData(w,h),d=img.data;
    const colors=new Map();for(const [id,n] of report.names){ctx.fillStyle='#b6aa83';try{ctx.fillStyle=n.color||'#b6aa83'}catch{};const c=ctx.fillStyle;colors.set(id,/^#[0-9a-f]{6}$/i.test(c)?[parseInt(c.slice(1,3),16),parseInt(c.slice(3,5),16),parseInt(c.slice(5,7),16)]:[182,170,131])}
    for(let i=0;i<w*h;i++){
     const j=report.source(i),land=world.terrain[j]!==0,id=land&&world.owner[j]>0?world.owner[j]:0,old=report.before?.[i]||0,change=!!report.before&&id!==old,focus=!selected||id===selected||old===selected;
     let c=land?(colors.get(id)||[119,130,109]):[21,51,67];
     if(change&&focus)c=selected&&old===selected&&id!==selected?[231,117,91]:[255,215,113];
     else if(selected&&!focus&&land)c=c.map(v=>Math.round(v*.40+20));
     else if(report.before&&land)c=c.map(v=>Math.round(v*.67+14));
     d.set([...c,255],i*4);
    }ctx.putImageData(img,0,0);canvas.setAttribute('aria-label',report.before?'Current map with '+number(report.changed)+' sampled map cells whose national controller differs from the recorded baseline':'Current political map; no earlier map available');
    legend.textContent=report.before?(selected?'Gold: sample gains · Coral: sample losses · Tap map to filter':'Gold: changed sampled controller · Tap map to filter'):'Current political map · No comparable earlier snapshot';
   }
   function renderEvents(){eventHead.replaceChildren(el('h3',null,selected?'Records · '+name(selected):'Recorded events'));const choices=el('div','brief110-filters');for(const [key,label] of [['all','All'],['Conflict','Conflict'],['Diplomacy','Diplomacy'],['Other','Other']]){const b=button(label,()=>{filter=key;renderEvents()});b.setAttribute('aria-pressed',String(key===filter));choices.append(b)}eventHead.append(choices);const found=report.events.filter(e=>(!selected||[...(e.actors||[]),...(e.pair||[])].includes(selected))&&(filter==='all'||(kinds[e.kind]||'Other')===filter)).reverse();eventRows.replaceChildren();eventHead.append(el('small',null,number(found.length)+' matching records · newest first'));if(!found.length)eventRows.append(el('p','brief110-caption','No matching records in this interval.'));let count=0;function more(){for(const e of found.slice(count,count+12)){const card=el('article','brief110-record'),info=el('div');info.append(el('small',null,date(e.tick)+' · '+(kinds[e.kind]||'Other')),el('p',null,e.text));const watch=button('Watch ›',()=>{if(api.world()!==world||world.events[e.id-1]!==e)return;dialog.close();api.replay(e.id,found.map(x=>x.id))});card.append(info,watch);eventRows.append(card)}count+=12;if(count<found.length){const b=button('More records',()=>{b.remove();more()});eventRows.append(b)}}more()}
   function renderRows(){rows.replaceChildren();const all=button('All nations',()=>{selected=0;draw();renderRows();renderEvents()});all.setAttribute('aria-pressed',String(!selected));rows.append(all);const max=Math.max(1,...report.rows.map(x=>report.before?Math.max(x.gain,x.loss):x.now));for(const x of report.rows){const b=button('',()=>{selected=selected===x.id?0:x.id;draw();renderRows();renderEvents()},'brief110-nation');b.setAttribute('aria-pressed',String(selected===x.id));const label=el('span','brief110-name',name(x.id)),dot=el('i');dot.style.background=report.names.get(x.id)?.color||'#b6aa83';label.prepend(dot);const val=el('b',x.net<0?'brief110-loss':'brief110-gain',report.before?signed(x.net):number(x.now));const bar=el('span','brief110-bar'),g=el('i','brief110-gainbar'),l=el('i','brief110-lossbar');g.style.width=(100*(report.before?x.gain:x.now)/max)+'%';l.style.width=(100*x.loss/max)+'%';bar.append(g,l);const sub=el('small',null,report.before?number(x.gain)+' sample gains · '+number(x.loss)+' sample losses · '+number(x.now)+' held':number(x.now)+' cells held');b.append(label,val,bar,sub);rows.append(b)}}
   function render(){report=briefingData110(world,archive,span,api.decode);for(const b of period.children)b.setAttribute('aria-pressed',String(+b.dataset.span===span));caption.textContent=report.before?date(report.start)+' → '+date(report.end)+' · '+(report.end-report.start)+' seasons. '+(report.exact?'Exact net holdings; sampled map changes.':'Sampled changes; historical totals unavailable.')+' Endpoints only, not intervening reversals.':date(report.end)+' · '+(report.error?'Earlier map could not be decoded.':'No earlier recorded map yet.')+' Showing current holdings and recent records.';stats.replaceChildren();const metrics=[[report.before?number(report.changed):'—','Changed samples'],[number(report.events.length),'Records'],[number(world.wars.length),'Active wars now'],[number(report.rows.filter(x=>x.now>0).length),'Nations holding land']];for(const [value,label] of metrics){const card=el('div');card.append(el('b',null,value),el('small',null,label));stats.append(card)}draw();renderRows();renderEvents()}
   render();
  });
 }
 const live=document.querySelector('[data-pane="live"]');if(live&&!live.querySelector('#briefing110')){const b=button('World briefing  ›',open,'brief110-entry');b.id='briefing110';live.prepend(b)}
 return open;
}
