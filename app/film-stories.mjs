import {filmEvidence} from './film-evidence.mjs';
import {letters} from './annals.mjs';

// The animation and the reader share dated source text. Never interpolate
// present-day owners or names into an old dispatch, even after a merger.
const cache=new WeakMap();
function original(w,item){
  const e=item?.record?w.events?.[item.record-1]:null;
  return e&&e.id===item.record&&e.kind===item.kind&&e.tick===item.tick&&e.text===item.text?e:null;
}
export function dispatchTitle(item){
  const text=item?.text?.trim()||'';
  const clause=text.match(/^(.+?[.!?])(?:\s|$)/u)?.[1]||text;
  if(item?.kind==='marketpact')return clause.replace(/ their defensive pact against (.+?) for (.+?) to keep the road .+ open\.$/,' their pact against $1 for $2.');
  return clause;
}
export function storyFor(w,item){
  if(!item)return null;
  const e=original(w,item);
  const saved=cache.get(item);
  if(saved&&saved.w===w&&saved.e===e)return saved.story;
  const headline=dispatchTitle(item);
  const evidence=e?filmEvidence(w,item):null;
  const followup=item.text.startsWith(headline)?item.text.slice(headline.length).trim():'';
  const place=typeof e?.place==='string'?e.place:'';
  let quote=null;
  if(e&&w.historyBook?.civilizations&&Array.isArray(e.speakers)&&e.speakers.length){
    // Use the same period writer, office and correspondence as the archive.
    const post=letters(w,e).find(v=>v.by&&v.body&&v.event===e.id);
    if(post)quote=Object.freeze({by:post.by,words:post.body,public:post.public});
  }
  let detail='',label='';
  if(followup&&['peace','accord','formation','capture','liberation','independence','reform'].includes(item.kind)){
    detail=followup;label=['peace','accord'].includes(item.kind)?'Terms':'Outcome';
  }else if(evidence){
    detail=evidence.reason;label=evidence.label;
  }else if(e?.reason&&typeof e.reason==='string'&&!headline.includes(e.reason)){
    detail=e.reason;label=e.kind==='war'?'Declared cause':'Council record';
  }else if(followup){
    detail=followup;label='In the record';
  }
  // An excerpt is always attributed, never presented as objective cause.
  if(!detail&&quote){detail='“'+quote.words+'”';label=quote.by;}
  const story=Object.freeze({headline,place,label,detail,quote,evidence});
  cache.set(item,{w,e,story});
  return story;
}
