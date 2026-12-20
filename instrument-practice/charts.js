import { pitchClass } from './music.js?v=6';

const pitches={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
const qualities=new Map();

function quality(label, intervals, aliases=[]){
  for(const alias of [label,...aliases])qualities.set(alias,{label,intervals});
}

quality('',[0,4,7],['maj','M']);
quality('m',[0,3,7],['min','-']);
quality('5',[0,7]);
quality('sus2',[0,2,7]);
quality('sus4',[0,5,7],['sus','4']);
quality('dim',[0,3,6],['°','o']);
quality('aug',[0,4,8],['+']);
quality('6',[0,4,7,9]);
quality('m6',[0,3,7,9],['min6']);
quality('6/9',[0,4,7,9,14],['69','6add9']);
quality('7',[0,4,7,10],['dom7']);
quality('maj7',[0,4,7,11],['M7','Δ','Δ7']);
quality('m7',[0,3,7,10],['min7','-7']);
quality('mMaj7',[0,3,7,11],['mM7','minMaj7','mmaj7']);
quality('dim7',[0,3,6,9],['°7','o7']);
quality('m7b5',[0,3,6,10],['ø','ø7','min7b5']);
quality('7sus4',[0,5,7,10],['7sus','sus7']);
quality('7sus2',[0,2,7,10]);
quality('7b5',[0,4,6,10]);
quality('7#5',[0,4,8,10],['aug7','+7']);
quality('add9',[0,4,7,14],['add2','2']);
quality('madd9',[0,3,7,14],['madd2','m2']);
quality('add4',[0,4,5,7],['add11']);
quality('9',[0,4,7,10,14]);
quality('maj9',[0,4,7,11,14],['M9','Δ9']);
quality('m9',[0,3,7,10,14],['min9','-9']);
quality('9sus4',[0,5,7,10,14],['9sus']);
quality('7b9',[0,4,7,10,13]);
quality('7#9',[0,4,7,10,15]);
quality('maj7#11',[0,4,7,11,18],['M7#11']);
quality('11',[0,4,7,10,14,17]);
quality('m11',[0,3,7,10,14,17],['min11']);
quality('13',[0,4,7,10,14,21]);
quality('maj13',[0,4,7,11,14,21],['M13']);
quality('m13',[0,3,7,10,14,21],['min13']);

const pitch=(letter,accidental)=>((pitches[letter]+(accidental==='#'?1:accidental==='b'?-1:0))+12)%12;
const glyph=text=>text.replaceAll('#','♯').replaceAll('b','♭');

export function parseChord(token) {
  const clean=token.trim().replaceAll('♯','#').replaceAll('♭','b')
    .replace(/[()]/g,'').replaceAll(' ','').replace(/[,;.]$/,'');
  if(/^n\.?c\.?$/i.test(clean))return {id:'rest',label:'N.C.',rest:true};
  const match=clean.match(/^([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?$/);
  if(!match)return null;
  const [,head,accidental,suffix,bass,alteredBass]=match;
  const entry=qualities.get(suffix)??qualities.get(suffix.toLowerCase());
  if(!entry)return null;
  const root=pitch(head,accidental);
  const bassPitch=bass?pitch(bass,alteredBass):root;
  const tones=[...new Set(entry.intervals.map(interval=>(root+interval)%12))];
  const suffixLabel=glyph(entry.label);
  return {
    id:[root,entry.label,bassPitch].join(':'),
    label:glyph(head+accidental)+suffixLabel+(bass&&bassPitch!==root?'/'+glyph(bass+alteredBass):''),
    bassName:glyph(bass?bass+alteredBass:head+accidental),
    root,bass:bassPitch,tones,
    optionalFifth:tones.length>=4&&entry.intervals.includes(7)?(root+7)%12:null
  };
}

export function transposeChordLabel(chord,semitones,spellPitch=pitchClass) {
  return chord.label.replace(/^[A-G][♯♭]?/,spellPitch(chord.root+semitones))
    .replace(/\/[A-G][♯♭]?$/,'/'+spellPitch(chord.bass+semitones));
}

const sectionAlias={v:'verse',c:'chorus',pc:'pre chorus',b:'bridge',i:'intro',o:'outro',t:'tag'};
const sectionPattern=/^(intro|verse|pre[ -]?chorus|chorus|bridge|refrain|instrumental|interlude|solo|tag|outro|ending|turnaround|vamp|breakdown|coda|v|c|pc|b|i|o|t)(?:\s*(\d+|[a-d]))?\s*:?$/i;

function sectionName(value) {
  const match=value.trim().replace(/^\[(.*)\]$/,'$1').match(sectionPattern);
  if(!match)return null;
  let base=match[1].toLowerCase().replace(/[- ]/g,' ');
  base=sectionAlias[base]??base.replace(/^prechorus$/,'pre chorus');
  return {label:base.replace(/(^| )\w/g,letter=>letter.toUpperCase())+(match[2]?' '+match[2].toUpperCase():''),base};
}

function unknownChord(label){
  return {id:'unsupported:'+label,label,unsupported:true};
}

function chordLine(line) {
  const bracketed=[...line.matchAll(/\[([^\]]+)\]/g)];
  if(bracketed.length){
    return bracketed.flatMap(([,value])=>{
      const chord=parseChord(value);
      if(chord)return [chord];
      const label=value.trim();
      return /^[A-G](?:[#b♭♯]|[0-9a-z°øΔ+\-/(])/.test(label)?[unknownChord(label)]:[];
    });
  }
  const symbols=line.replace(/[|:]/g,' ').trim().split(/\s+/).filter(value=>!/^([/%]+|x\d+)$/i.test(value));
  const found=symbols.map(parseChord);
  if(found.every(Boolean))return found;
  if(symbols.every((value,index)=>found[index]||/^[A-G][#b♯♭]?(?:\d|[+°øΔ()\-/]|maj|min|dim|aug|sus|add|m\d|M\d)[a-zA-Z0-9/#b♯♭+°øΔ()\-]*$/.test(value))){
    return symbols.map((value,index)=>found[index]??unknownChord(value));
  }
  if(symbols.every(value=>/^[#b]?[1-7](?:m|sus|dim|maj|add|\d|\/)*[1-7]?$/.test(value)))return symbols.map(unknownChord);
  return [];
}

export function readChart(text, arrangementOrder=[]) {
  const sections=[];
  let current=null;
  const start=(label,base)=>{
    current={label,base,events:[]};
    sections.push(current);
  };
  for(const raw of String(text).split(/\r?\n/)){
    const line=raw.trim();
    if(!line||line.startsWith('#'))continue;
    const directive=line.match(/^\{\s*([^}:]+)\s*(?::\s*([^}]+))?\s*\}$/);
    if(directive){
      const [,code,value='']=directive;
      const names={sov:'Verse',soc:'Chorus',sob:'Bridge',sot:'Tab'};
      const name=names[code.trim().toLowerCase()]??code.match(/^start_of_(verse|chorus|bridge|intro|outro|interlude|section)$/i)?.[1];
      const comment=/^(c|ci|cb|comment|comment_italic|comment_box)$/i.test(code);
      const heading=name?sectionName(value||name):comment?sectionName(value):null;
      if(name||heading)start(heading?.label??(value||name),heading?.base??name.toLowerCase());
      continue;
    }
    const header=sectionName(line);
    if(header&&!parseChord(line)){start(header.label,header.base);continue;}
    const events=chordLine(line);
    if(!events.length)continue;
    if(!current)start('Song','song');
    current.events.push(...events);
  }
  const content=sections.filter(section=>section.events.length);
  function matchSection(value){
    const name=sectionName(String(value));
    const label=(name?.label??String(value).trim()).toLowerCase();
    const exact=content.filter(section=>section.label.toLowerCase()===label);
    if(exact.length===1||exact.length>1&&exact.every(section=>section.events.map(x=>x.id).join()===exact[0].events.map(x=>x.id).join()))return exact[0];
    const group=content.filter(section=>section.base===name?.base);
    return group.length===1?group[0]:null;
  }
  const ordered=arrangementOrder.map(matchSection);
  const followsArrangement=ordered.length>0&&ordered.every(Boolean);
  const arranged=followsArrangement?ordered:content;
  const steps=arranged.flatMap(({label,events},index)=>events.map(chord=>({chord,section:label,sectionIndex:index})));
  const required=[...new Map(steps.filter(({chord})=>!chord.rest).map(({chord})=>[chord.id,chord])).values()];
  return {steps,required,followsArrangement,usedChartOrder:ordered.length>0&&!followsArrangement};
}

export function songNoteChart(chart, noteForChord) {
  const required=new Map();
  const steps=chart.steps.map(step=>{
    const chord=step.chord;
    if(chord.rest)return step;
    const target=chord.unsupported?chord:noteForChord(chord);
    if(!required.has(target.id))required.set(target.id,target);
    return {...step,chord:target};
  });
  return {steps,required:[...required.values()]};
}

export function bassSongChart(chart, instrument) {
  const pitchesByClass=new Map();
  for(const string of instrument.notesByString){
    for(const note of string.slice(0,5)){
      const pitchClass=note.midi%12;
      if(!pitchesByClass.has(pitchClass))pitchesByClass.set(pitchClass,note);
    }
  }
  return songNoteChart(chart,chord=>{
    const note=pitchesByClass.get(chord.bass);
    const accidental=chord.bassName.endsWith('♭')?-1:chord.bassName.endsWith('♯')?1:0;
    const label=chord.bassName+(Math.floor((note.midi-accidental)/12)-1);
    return {...note,id:'bass:'+chord.bass,label,chordLabel:chord.label};
  });
}

export const sampleSong={
  title:'First Steps',
  arrangement:'Practice arrangement',
  key:'G',
  bpm:82,
  sequence:['Verse 1','Chorus','Verse 1','Chorus'],
  chart:'VERSE 1\n| G | D | Em | C |\n\nCHORUS\n| C | G | D | Em |'
};
