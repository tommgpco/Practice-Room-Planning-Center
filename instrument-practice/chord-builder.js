import { parseChord } from './charts.js?v=2';

const roots=['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'];
const qualities=[
  ['','Major'],['m','Minor'],['5','Power (5)'],['7','Dominant 7'],['maj7','Major 7'],['m7','Minor 7'],
  ['sus2','Suspended 2'],['sus4','Suspended 4'],['dim','Diminished'],['dim7','Diminished 7'],['m7b5','Half-diminished 7'],
  ['aug','Augmented'],['6','Major 6'],['m6','Minor 6'],['add9','Add 9'],['madd9','Minor add 9'],
  ['9','Dominant 9'],['maj9','Major 9'],['m9','Minor 9'],['11','Dominant 11'],['13','Dominant 13']
];
const dragType='application/x-practice-room-chord';

export function setUpChordBuilder(chart) {
  const root=document.getElementById('builder-root'),quality=document.getElementById('builder-quality');
  const tile=document.getElementById('builder-chord'),status=document.getElementById('builder-status');
  root.replaceChildren(...roots.map(value=>new Option(value.replace('#','♯').replace('b','♭'),value)));
  quality.replaceChildren(...qualities.map(([value,label])=>new Option(label,value)));
  const selectedChord=()=>parseChord(root.value+quality.value).label;

  function updateTile(){
    tile.textContent='Add '+selectedChord();
    status.textContent='';
  }

  function appendChord(label){
    const lastLine=chart.value.slice(chart.value.lastIndexOf('\n')+1);
    const tokens=lastLine.replace(/[|:]/g,' ').trim().split(/\s+/);
    const gap=!lastLine.trim()?'':tokens.every(parseChord)?(/\s$/.test(lastLine)?'':' '):'\n';
    const result=chart.value+gap+label;
    if(result.length>chart.maxLength){status.textContent='The chart has reached its character limit.';return;}
    chart.value=result;
    chart.setSelectionRange(result.length,result.length);
    chart.scrollTop=chart.scrollHeight;
    status.textContent='Added '+label+'.';
  }

  root.addEventListener('change',updateTile);
  quality.addEventListener('change',updateTile);
  tile.addEventListener('click',()=>appendChord(selectedChord()));
  tile.addEventListener('dragstart',event=>{
    const label=selectedChord();
    event.dataTransfer.effectAllowed='copy';
    event.dataTransfer.setData(dragType,label);
    event.dataTransfer.setData('text/plain',label);
  });
  tile.addEventListener('dragend',()=>delete chart.dataset.chordDrop);
  chart.addEventListener('dragover',event=>{
    if(!event.dataTransfer.types.includes(dragType))return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    chart.dataset.chordDrop='true';
  });
  chart.addEventListener('dragleave',()=>delete chart.dataset.chordDrop);
  chart.addEventListener('drop',event=>{
    const label=event.dataTransfer.getData(dragType);
    if(!label)return;
    event.preventDefault();
    delete chart.dataset.chordDrop;
    const chord=parseChord(label);
    if(chord)appendChord(chord.label);
  });
  updateTile();
}
