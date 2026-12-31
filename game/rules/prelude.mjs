// BWV 846, bars 1–35. Franz Kroll, Bach-Gesellschaft XIV (Leipzig, 1866), pp. 1–2.
// https://ks15.imslp.org/files/imglnks/usimg/9/96/IMSLP02206-BWV0846.pdf
// The two tied lower voices last to the end of each half bar, then the
// entire bar at the cadence. No extra Schwencke bar or other source audio.
const broken=[
  [60,64,67,72,76],[60,62,69,74,77],[59,62,67,74,77],[60,64,67,72,76],
  [60,64,69,76,81],[60,62,66,69,74],[59,62,67,74,79],[59,60,64,67,72],
  [57,60,64,67,72],[50,57,62,66,72],[55,59,62,67,71],[55,58,64,67,73],
  [53,57,62,69,74],[53,56,62,65,71],[52,55,60,67,72],[52,53,57,60,65],
  [50,53,57,60,65],[43,50,55,59,65],[48,52,55,60,64],[48,55,58,60,64],
  [41,53,57,60,64],[42,48,57,60,63],[44,53,59,60,62],[43,53,55,59,62],
  [43,52,55,60,64],[43,50,55,60,65],[43,50,55,59,65],[43,51,57,60,66],
  [43,52,55,60,67],[43,50,55,60,65],[43,50,55,59,65],[36,48,55,58,64]
];
const close=[
  [36,48,53,57,60,65,60,57,60,57,53,57,53,50,53,50],
  [36,47,67,71,74,77,74,71,74,71,67,71,62,65,64,62]
];
export function prelude(){
  const notes=[];
  let t=0;
  const dynamics=[1,.76,.78,.83,1,.67,.75,.86];
  for(let bar=0;bar<34;bar++){
    const pace=15/[56,58,60,59,61,60,57,56,56,59,56,58,59,57,55,56,58,55,53,56,57,58,59,58,57,59,60,60,59,58,56,54,52,49][bar];
    const power=[.6,.64,.69,.56,.67,.64,.65,.55,.59,.7,.63,.64,.68,.71,.6,.57,.6,.65,.59,.65,.65,.71,.76,.69,.63,.68,.73,.81,.7,.67,.63,.59,.6,.56][bar];
    for(let i=0;i<16;i++){
      const index=bar<32?i%8:i;
      const pitch=bar<32?broken[bar][[0,1,2,3,4,2,3,4][index]]:close[bar-32][index];
      const seconds=index<2?((bar<32?8:16)-index)*pace:pace;
      notes.push([t,pitch,seconds,power*dynamics[i%8]*(i>=8?.94:1)]);
      t+=pace*(bar===33&&i>=10?1+(i-9)*.109:1);
    }
  }
  for(const midi of [36,48,64,67,72])notes.push([t,midi,5.6,.48]);
  return {composer:'J. S. Bach',title:'Prelude in C major',edition:'BWV 846 · F. Kroll, 1866',notes,duration:t+8};
}
