import { acousticFretCount, chords, strings } from './music.js?v=6';
import { parseChord } from './charts.js?v=3';

const standardShapes=new Map(chords.map(chord=>[parseChord(chord.label).id,chord]));
const bMajorTriad={label:'B',name:'B major',frets:[-1,-1,-1,4,4,2],fingers:[0,0,0,2,3,1]};
const bMajorId=parseChord(bMajorTriad.label).id;
const cache=new Map();
const chroma=midi=>midi%12;

export function keyboardVoicing(chord) {
  const bass=48+chord.bass;
  return [...new Set([bass,...chord.tones.map(tone=>bass+(tone-chord.bass+12)%12)])].sort((a,b)=>a-b);
}

export function guitarVoicing(chord, tuning, maxFret=acousticFretCount) {
  if(chord.rest||chord.unsupported)return null;
  // B, D-sharp, and F-sharp can be strummed together on standard treble strings.
  if(maxFret>=4&&chord.id===bMajorId&&tuning.slice(3).every(({midi},i)=>midi===strings[i+3].midi))return bMajorTriad;
  const standard=standardShapes.get(chord.id);
  if(tuning===strings&&standard?.frets.every(fret=>fret<=maxFret))return standard;
  const key=[chord.id,tuning.map(string=>string.midi).join(),maxFret].join('/');
  if(cache.has(key))return cache.get(key);
  const voicing=findShape(chord,tuning,maxFret);
  cache.set(key,voicing);
  return voicing;
}

function findShape(chord,tuning,maxFret) {
  const allowed=new Set([...chord.tones,chord.bass]);
  const required=chord.tones.filter(tone=>tone!==chord.optionalFifth||tone===chord.bass);
  const frets=[];
  const notes=[];
  let best=null,bestScore=Infinity;
  for(let start=1;start<=10;start++){
    const options=tuning.map(({midi})=>[-1,...[0,start,start+1,start+2,start+3]
      .filter(fret=>fret<=maxFret&&allowed.has(chroma(midi+fret)))]);
    search(0,0);
    function search(index,fingers){
      if(index===tuning.length){
        if(notes.length<required.length||chroma(Math.min(...notes))!==chord.bass)return;
        const present=new Set(notes.map(chroma));
        if(!required.every(tone=>present.has(tone)))return;
        const first=frets.findIndex(fret=>fret>=0),last=frets.findLastIndex(fret=>fret>=0);
        const pressed=frets.filter(fret=>fret>0);
        const stretch=pressed.length?Math.max(...pressed)-Math.min(...pressed):0;
        const gaps=frets.slice(first,last+1).filter(fret=>fret<0).length;
        const missingFifth=chord.optionalFifth!==null&&!present.has(chord.optionalFifth);
        const airy=frets.filter(fret=>fret===0).length;
        const score=stretch*1.4+gaps*3.0+first*.75+(5-notes.length)*2.2+fingers*1.18
          +(pressed.length?Math.min(...pressed)*.85:0)-airy*.55+(missingFifth?1.85:0);
        if(score>=bestScore)return;
        bestScore=score;
        const order=frets.map((fret,string)=>({fret,string})).filter(target=>target.fret>0)
          .sort((a,b)=>a.fret-b.fret||a.string-b.string);
        const fingerNumbers=Array(6).fill(0);
        order.forEach(({string},i)=>{fingerNumbers[string]=i+1;});
        best={label:chord.label,name:chord.label,frets:[...frets],fingers:fingerNumbers};
        return;
      }
      for(const fret of options[index]){
        if(fret>0&&fingers===4)continue;
        const midi=tuning[index].midi+fret;
        // Avoid identical pitches on separate strings so one sung or plucked note cannot pass twice.
        if(fret>=0&&notes.includes(midi))continue;
        frets.push(fret);
        if(fret>=0)notes.push(midi);
        search(index+1,fingers+(fret>0?1:0));
        if(fret>=0)notes.pop();
        frets.pop();
      }
    }
  }
  return best;
}

export function placeNote(note,tuning,maxFret=15) {
  if(tuning===strings&&note.fret<=maxFret)return note;
  const unchanged=note.midi-tuning[note.string].midi;
  if(unchanged===note.fret&&unchanged<=maxFret)return note;
  const positions=tuning.map((string,index)=>({string:index,fret:note.midi-string.midi}))
    .filter(position=>position.fret>=0&&position.fret<=maxFret)
    .sort((a,b)=>a.fret-b.fret);
  const position=positions[0];
  if(!position)return null;
  return {...note,...position,finger:position.fret>4?1:position.fret};
}
