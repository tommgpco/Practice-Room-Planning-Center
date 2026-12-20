export const strings = [
  { label: 'Low E', short: 'E', midi: 40 },
  { label: 'A', short: 'A', midi: 45 },
  { label: 'D', short: 'D', midi: 50 },
  { label: 'G', short: 'G', midi: 55 },
  { label: 'B', short: 'B', midi: 59 },
  { label: 'High E', short: 'e', midi: 64 }
];

export const fingerNames = ['Open', 'Index', 'Middle', 'Ring', 'Pinky'];
export const acousticFretCount=20;
export const maxCapoFret=12;
export const chords = [
  { label:'G', name:'G major', frets:[3,2,0,0,0,3], fingers:[2,1,0,0,0,3], keys:[55,59,62] },
  { label:'D', name:'D major', frets:[-1,-1,0,2,3,2], fingers:[0,0,0,1,3,2], keys:[50,54,57] },
  { label:'Em', name:'E minor', frets:[0,2,2,0,0,0], fingers:[0,2,3,0,0,0], keys:[52,55,59] },
  { label:'C', name:'C major', frets:[-1,3,2,0,1,0], fingers:[0,3,2,0,1,0], keys:[48,52,55] }
];

export const notes = [
  { string:3, fret:0, finger:0 }, { string:3, fret:2, finger:2 },
  { string:4, fret:0, finger:0 }, { string:4, fret:1, finger:1 },
  { string:4, fret:3, finger:3 }, { string:5, fret:0, finger:0 },
  { string:5, fret:2, finger:2 }, { string:5, fret:3, finger:3 }
].map(note => ({ ...note, midi:strings[note.string].midi+note.fret }));

const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
const flatNames=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
export const frequency = midi => 440*2**((midi-69)/12);
export const centsFrom = (hz,midi) => 1200*Math.log2(hz/frequency(midi));
export const nearestNote = hz => Math.round(69+12*Math.log2(hz/440));
export const pitchClass = midi => names[((midi%12)+12)%12];
export const noteName = midi => pitchClass(midi)+(Math.floor(midi/12)-1);
export const flatNoteName = midi => flatNames[((midi%12)+12)%12]+(Math.floor(midi/12)-1);
export const isAccidental = midi => pitchClass(midi).includes('♯');

export function withCapo(tuning, fret) {
  if(!fret)return tuning;
  return tuning.map(string=>{
    const midi=string.midi+fret;
    return {...string,midi,target:noteName(midi)};
  });
}

function bassPractice(pitches, frets, name) {
  const strings=pitches.map((midi,index)=>({label:(index===0?'Low ':'')+pitchClass(midi),short:pitchClass(midi),midi}));
  const notesByString=pitches.map((midi,string)=>Array.from({length:frets+1},(_,fret)=>({string,fret,midi:midi+fret})));
  return {name,strings,frets,notesByString};
}

export const basses={
  bass4:bassPractice([28,33,38,43],21,'Millennium-style bass'),
  bass5:bassPractice([23,28,33,38,43],20,'Jazz-style bass')
};

const tuningPresets = [
  ['standard','Standard',[40,45,50,55,59,64]],
  ['drop-d','Drop D',[38,45,50,55,59,64]],
  ['double-drop-d','Double Drop D',[38,45,50,55,59,62]],
  ['half-down','Half Step Down',[39,44,49,54,58,63]],
  ['d-standard','D Standard',[38,43,48,53,57,62]],
  ['drop-c','Drop C',[36,43,48,53,57,62]],
  ['open-g','Open G',[38,43,50,55,59,62]],
  ['open-d','Open D',[38,45,50,54,57,62]],
  ['dadgad','DADGAD',[38,45,50,55,57,62]]
];

export const tunings=tuningPresets.map(([id,label,notes])=>({
  id,label,strings:id==='standard'?strings:notes.map((midi,index)=>{
    const name=id==='half-down'?[ 'E♭','A♭','D♭','G♭','B♭','E♭' ][index]:pitchClass(midi);
    const position=index===0?'Low ':index===5?'High ':'';
    return {label:position+name,short:name,midi,target:name+(Math.floor(midi/12)-1)};
  })
}));

export function guitarNotes(chord, tuning=strings) {
  return chord.frets.flatMap((fret, string) => fret < 0 ? [] : [{
    string, fret, finger:chord.fingers[string], midi:tuning[string].midi+fret
  }]);
}
