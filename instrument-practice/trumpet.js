import { centsFrom,flatNoteName,noteName } from './music.js?v=6';
import { songNoteChart } from './charts.js?v=4';

const writtenC4=60;
const concertBb3=writtenC4-2;
const trumpetOctave=[[],[1,2,3],[1,3],[2,3],[1,2],[1],[2],[],[2,3],[1,2],[1],[2]]
  .map((valves,offset)=>({
    midi:concertBb3+offset,valves,label:noteName(writtenC4+offset),concert:flatNoteName(concertBb3+offset)
  }));

export const trumpetNotes=[0,2,4,5,7].map(offset=>trumpetOctave[offset]);

export function trumpetSongChart(chart) {
  return songNoteChart(chart,chord=>{
    const writtenPitchClass=(chord.root+2)%12;
    return {...trumpetOctave[writtenPitchClass],id:'trumpet:'+chord.root,chordLabel:chord.label};
  });
}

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
