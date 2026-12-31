// Tile counts include oceans. Saved worlds carry the complete generated
// grid and charter bindings. Never regenerate a map while loading a save.
export const worldSizes=Object.freeze([
  {id:'standard',name:'Standard',w:240,h:144,nations:8},
  {id:'large',name:'Large',w:400,h:240,nations:16},
  {id:'vast',name:'Vast',w:640,h:384,nations:32},
  {id:'planet',name:'Planet',w:960,h:576,nations:48}
].map(Object.freeze));
export function sizeFor(id){return worldSizes.find(s=>s.id===id)||worldSizes[0];}
export function sizeLabel(spec){return spec.name+' · '+(spec.w*spec.h).toLocaleString('en-US')+' tiles';}
