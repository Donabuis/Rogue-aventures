// Traditional Irish air, first printed as “Name unknown”, George Petrie,
// The Ancient Music of Ireland (Dublin, 1855), p. 57. Public-domain melody.
// https://commons.wikimedia.org/wiki/File:Londonderry_Air,_first_print_1855,_sheet_music_edited_by_George_Petrie.jpg
// Solo upper voice in the printed key of E flat. The figures after each MIDI
// pitch count eighth notes, with the final tied E flat played as one note.
export function secondScore(){
  const notes=[];
  let time=0;
  function phrase(tempo,level,...pairs){
    const eighth=30/tempo;
    for(let i=0;i<pairs.length;i+=2){
      const length=pairs[i+1]*eighth;
      const emphasis=pairs[i+1]>=3?.055:i===0?.025:0;
      notes.push([time,pairs[i],length*.985,level+emphasis]);
      time+=length;
    }
  }
  // Anacrusis and first eight bars.
  phrase(61,.47,62,1,63,1,65,1);
  phrase(62,.53,67,3,65,1,67,1,72,1,70,1,67,1);
  phrase(62,.52,65,1,63,1,60,3,63,1,67,1,68,1);
  phrase(61,.58,70,3,72,1,70,1,67,1,63,1,67,1);
  phrase(58,.49,65,5,62,1,63,1,65,1);
  phrase(62,.55,67,3,65,1,67,1,72,1,70,1,67,1);
  phrase(62,.54,65,1,63,1,60,3,63,1,67,1,68,1);
  phrase(61,.58,70,3,72,1,70,1,67,1,65,1,67,1);
  phrase(58,.48,63,1,63,4);
  phrase(62,.59,70,1,72,1,74,1);
  // Upper register, crescendo and final cadence.
  phrase(63,.65,75,3,74,1,74,1,72,1,70,1,72,1);
  phrase(62,.56,70,1,67,1,63,3,70,1,72,1,74,1);
  phrase(63,.65,75,3,74,1,74,1,72,1,70,1,67,1);
  phrase(59,.54,65,5);
  phrase(62,.62,70,1,70,1,70,1);
  phrase(61,.72,79,3,77,1,77,1,75,1,72,1,75,1);
  phrase(60,.60,72,1,70,1,67,3,63,1,65,1,67,1);
  phrase(57,.53,70,3,72,1,70,1,67,1,63,1,65,1);
  phrase(52,.43,63,5);
  return {title:'Londonderry Air',composer:'Traditional Irish',edition:'George Petrie, Dublin, 1855',notes,duration:time+6};
}
