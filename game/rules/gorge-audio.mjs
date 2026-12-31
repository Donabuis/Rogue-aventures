import {createFeedback} from './dominion-feedback.mjs';
import {interfaceSounds,soundDesk} from './sound-desk.mjs';
const audio=createFeedback(),dialog=document.getElementById('soundGorge');
interfaceSounds(audio);
audio.setScene('water');
document.getElementById('gorgeAudio').onclick=()=>{
  const mixer=document.getElementById('gorgeMixer');
  mixer.replaceChildren();soundDesk(mixer,audio);dialog.showModal();
};
dialog.onclose=()=>document.getElementById('gorgeMixer').replaceChildren();
document.getElementById('go').addEventListener('click',()=>{
  audio.play(document.documentElement.dataset.result==='none'?'flag':'seal',true);
});
