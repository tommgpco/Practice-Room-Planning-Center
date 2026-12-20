import { centsFrom,flatNoteName,noteName } from './music.js?v=6';

export const trumpetNotes=[
  {midi:58,valves:[]},
  {midi:60,valves:[1,3]},
  {midi:62,valves:[1,2]},
  {midi:63,valves:[1]},
  {midi:65,valves:[]}
].map(note=>({...note,label:noteName(note.midi+2),concert:flatNoteName(note.midi)}));

export const longToneSeconds=3;
const allowedGap=180;

export class LongTone {
  constructor(){
    this.reset();
  }

  reset(){
    this.lastFrame=null;
    this.lastPitch=null;
    this.elapsed=0;
    this.samples=[];
  }

  sample(hz,midi,now){
    if(this.lastPitch!==null&&now-this.lastPitch>allowedGap)this.reset();
    const delta=hz?centsFrom(hz,midi):Infinity;
    if(Math.abs(delta)>(this.lastPitch===null?50:75)){
      this.lastFrame=null;
      return null;
    }
    if(this.lastFrame!==null)this.elapsed+=now-this.lastFrame;
    this.lastFrame=this.lastPitch=now;
    this.samples.push(delta);
    if(this.elapsed<longToneSeconds*1000)return null;
    // Reduce the effect of brief pitch-tracking jumps during the hold.
    this.samples.sort((a,b)=>a-b);
    const trim=Math.floor(this.samples.length*.05);
    const measured=this.samples.slice(trim,this.samples.length-trim);
    return {range:Math.round(measured.at(-1)-measured[0]),
      average:Math.round(measured.reduce((sum,value)=>sum+value,0)/measured.length)};
  }
}
