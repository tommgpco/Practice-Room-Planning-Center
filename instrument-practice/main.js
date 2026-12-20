import {
  strings,chords,notes,tunings,basses,fingerNames,centsFrom,nearestNote,pitchClass,noteName,flatNoteName,isAccidental,guitarNotes,
  acousticFretCount,maxCapoFret,withCapo
} from './music.js?v=6';
import { PitchInput,hearNotes,quietInput } from './audio.js?v=7';
import { createGuitarView } from './guitar.js?v=9';
import { parseChord,readChart,bassSongChart,transposeChordLabel } from './charts.js?v=5';
import { arrangementCapos,capoSongChart } from './capo-presets.js?v=2';
import { guitarVoicing,keyboardVoicing,placeNote } from './voicing.js?v=9';
import { setUpSongPicker } from './song-picker.js?v=7';
import { trackPractice } from './practice-activity.js?v=2';
import { setUpAudioControls } from './audio-controls.js';
import { LongTone,longToneSeconds,trumpetNotes,trumpetSongChart } from './trumpet.js?v=2';
import { createTrumpetView } from './trumpet-view.js';

const get=id=>document.getElementById(id);
const state={
  instrument:'guitar',mode:'tuner',bassString:0,capo:0,
  index:{chords:0,notes:0,tuner:0,songs:0,'long-tones':0},
  hand:true,close:false,checking:null,
  matched:new Set(),completed:new Set(),nextPitch:0,
  preset:tunings[0],song:null
};
try {
  state.preset=tunings.find(item=>item.id===localStorage.getItem('practice-room-tuning'))??tunings[0];
  const fret=Number(localStorage.getItem('practice-room-capo'));
  if(Number.isInteger(fret)&&fret>=0&&fret<=maxCapoFret)state.capo=fret;
} catch {}
let guitarStrings=withCapo(state.preset.strings,state.capo);
const bass=()=>basses[state.instrument];
const isTrumpet=()=>state.instrument==='trumpet';
const isFretted=()=>state.instrument==='guitar'||Boolean(bass());
const supportsChords=()=>state.instrument==='guitar'||state.instrument==='piano';
const openStrings=()=>bass()?.strings??guitarStrings;
const capo=()=>state.instrument==='guitar'?state.capo:0;
const guitarTuningLabel=()=>state.preset.id+(capo()?' capo '+capo():'');
function practiceNotes(){
  if(isTrumpet())return trumpetNotes;
  if(hasBassSongNotes())return songRequired().filter(note=>!note.unsupported);
  return bass()?.notesByString[state.bassString]??notes;
}
const isLongTone=()=>state.mode==='long-tones';
function modeAvailable(mode){
  if(mode==='tuner')return isFretted()||isTrumpet();
  if(mode==='chords')return supportsChords();
  return mode!=='long-tones'||isTrumpet();
}
const targetLabel=item=>item.target??noteName(item.midi);
const heardLabel=midi=>noteName(midi+(isTrumpet()?2:0));
const tunerChoices=()=>[{label:'Auto',string:null,note:null},...(isTrumpet()?
  trumpetNotes.map(note=>({label:note.label,string:null,note})):
  openStrings().map((note,string)=>({label:targetLabel(note),string,note})))];
let drawInstrument=null,drawTrumpet=null,stableFrames=0,previewUntil=0;
let release=null,strumStarted=0;
let message='',messageState='idle';
let midiAccess=null;
let midiNeedsNewNote=false;
let songSerial=0;
const heldMidi=new Set();
const mouseKeys=new Set();
const emptyChecks=new Set();
const longTone=new LongTone();

const isSong=()=>state.mode==='songs';
const hasBassSongNotes=()=>state.mode==='notes'&&Boolean(bass()&&state.song);
const practicingSong=()=>isSong()||hasBassSongNotes();
const isChord=()=>state.mode==='chords'||(isSong()&&supportsChords());
const playingSong=()=>Boolean(isSong()&&state.song?.playing);
const reviewingSong=()=>practicingSong()&&!playingSong();
const practiceInstrument=()=>state.instrument==='guitar'?'guitar:'+guitarTuningLabel():state.instrument;
const songChart=()=>state.song?.instrumentCharts[state.instrument]??state.song;
const songRequired=()=>songChart()?.required??[];
const songChecks=()=>state.song?.checks.get(practiceInstrument())??emptyChecks;
const songIsReady=()=>songRequired().length>0&&songRequired().every(target=>songChecks().has(target.id));
const songStep=()=>playingSong()?songChart().steps[state.index.songs]:null;
const progressKey=(index=state.index[state.mode])=>[practiceInstrument(),state.mode,
  isSong()?state.song?.serial+'-'+state.song?.pass:bass()&&state.mode==='notes'?state.bassString:'',index].join(':');
const tuning=()=>tunerChoices()[state.index.tuner];
const midiReady=()=>[...(midiAccess?.inputs.values()??[])].some(input=>input.state==='connected');
const activity=trackPractice(()=>({feature:practicingSong()?'songs':state.mode,instrument:state.instrument,
  tuning:state.instrument==='guitar'?guitarTuningLabel():null}),get('practice-admin'),get('practice-progress'));

function progressLabel(value,maxLength) {
  return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim().slice(0,maxLength)||null:null;
}

function songProgress(){
  return {song:progressLabel(state.song?.title,160),arrangement:progressLabel(state.song?.arrangement,160)};
}

function currentItem(){
  if(isSong()){
    const chord=songStep()?.chord??songRequired()[state.index.songs];
    if(!chord||chord.unsupported||chord.rest||!supportsChords())return chord;
    if(state.instrument==='piano')return {...chord,keys:keyboardVoicing(chord)};
    const shape=guitarVoicing(chord,state.preset.strings,acousticFretCount-capo());
    const name=capo()&&shape?.name===shape?.label?'':shape?.name;
    return {...chord,...shape,label:chord.label,name};
  }
  if(state.mode==='chords'){
    const chord=chords[state.index.chords];
    if(state.instrument!=='guitar')return chord;
    const parsed=parseChord(chord.label);
    const shape=state.preset.strings===strings?chord:guitarVoicing(parsed,state.preset.strings,acousticFretCount-capo());
    const name=capo()?chord.label+' shape · sounds '+transposeChordLabel(parsed,capo()):chord.name;
    return {...chord,name,frets:shape?.frets,fingers:shape?.fingers};
  }
  const note=practiceNotes()[state.index[state.mode]];
  if(state.instrument!=='guitar')return note;
  const target=placeNote(note,state.preset.strings,Math.min(15,acousticFretCount-capo()));
  return target&&capo()?{...target,midi:target.midi+capo()}:target;
}

function lessonChoices(){
  if(state.mode==='tuner')return tunerChoices();
  if(state.mode==='notes'||isLongTone())return practiceNotes().map(note=>{
    const label=note.label??noteName(note.midi+capo());
    const alternate=bass()&&isAccidental(note.midi)?[noteName(note.midi),flatNoteName(note.midi)].find(name=>name!==label):null;
    return {id:note.id,label,alternate};
  });
  if(!isSong())return chords;
  if(playingSong())return songChart().steps.map(({chord,section})=>({label:chord.label,section,chordLabel:chord.chordLabel}));
  return songRequired();
}

function say(text,kind='idle') {
  if(message!==text)get('feedback').textContent=text;
  if(messageState!==kind)get('feedback').dataset.state=kind;
  message=text;
  messageState=kind;
}

const input=new PitchInput(onPitch,(status,detail)=>{
  if(status==='live'){
    void audioControls.refresh();
    if(state.mode==='tuner')updateTuner(null);
    if(state.checking==='strum')promptStrum();
    else if(state.checking)askForNote();
    else say('Microphone connected.');
  } else if(status==='off'){
    if(isLongTone()&&state.checking)resetLongTone();
    stopCheck();
    say(idleText());
  } else {
    if(status==='error'){
      if(isLongTone()&&state.checking)resetLongTone();
      stopCheck();
    }
    say(detail,status==='error'?'error':'idle');
  }
  if(status!=='live'&&state.mode==='tuner')updateTuner(null);
  reflectControls();
},onStrum);
const audioControls=setUpAudioControls(input,isFretted,say);

function stringTargets(){
  if(state.mode==='tuner'){
    const string=tuning().string;
    return string===null?[]:[{string,fret:0,finger:0,midi:openStrings()[string].midi}];
  }
  const item=currentItem();
  if(!item||item.rest||item.unsupported)return [];
  if(isChord())return item.frets?guitarNotes(item,openStrings()):[];
  return [item];
}

function fingerLayout(){
  if(!isChord())return stringTargets();
  const item=currentItem();
  if(!item?.frets)return [];
  const first=item.frets.findIndex(fret=>fret>=0),last=item.frets.findLastIndex(fret=>fret>=0);
  return item.frets.map((fret,string)=>({
    fret,string,finger:item.fingers[string],muted:fret<0&&string>first&&string<last
  }));
}

function pianoTargets(){
  const item=currentItem();
  if(!item)return [];
  return isChord()?(item.keys??[]):[item.midi];
}

function expectedPitches(){
  if(isTrumpet()){
    const item=currentItem();
    return Number.isInteger(item?.midi)?[item]:[];
  }
  return isFretted()?stringTargets():pianoTargets().map(midi=>({midi}));
}

function idleText(){
  if(state.mode==='tuner')return isTrumpet()?'Play a steady note after enabling the microphone.':'Pluck one open string after enabling the microphone.';
  if(!expectedPitches().length)return '';
  if(isTrumpet())return isLongTone()?'Start a long tone when you’re ready.':'Check the pitch of the written note.';
  if(state.instrument==='piano'){
    return midiReady()?'MIDI keyboard connected. Play the highlighted notes.':'Play the highlighted keys on screen.';
  }
  if(isChord())return 'Check each string, then strum the whole chord.';
  return input.state==='live'?'Microphone ready. Start a check when you’re ready.':'Check the note’s pitch by plucking it.';
}

function stopCheck() {
  state.checking=null;
  input.listenForChord(null);
  stableFrames=0;
  release=null;
  strumStarted=0;
}

function showLongToneProgress(seconds){
  get('long-tone-progress').value=seconds;
  get('long-tone-time').textContent=seconds.toFixed(1)+' / '+longToneSeconds+' seconds';
}

function resetLongTone(){
  longTone.reset();
  showLongToneProgress(0);
}

function resetPractice() {
  stopCheck();
  resetLongTone();
  state.matched.clear();
  state.nextPitch=0;
  say(idleText());
}

function chooseStep(index) {
  if(state.index[state.mode]===index||index<0||index>=lessonChoices().length)return;
  state.index[state.mode]=index;
  resetPractice();
  if(state.mode==='tuner')updateTuner(null);
  render();
}

function nextStep() {
  const list=lessonChoices();
  if(!list.length)return;
  if(state.index[state.mode]===list.length-1){
    if(playingSong()){
      activity.record('song-finished',songProgress());
      reviewSong();
      say('You reached the end of the arrangement.','correct');
      return;
    }
    if(!practicingSong())list.forEach((_,i)=>state.completed.delete(progressKey(i)));
    chooseStep(0);
  } else chooseStep(state.index[state.mode]+1);
}

function setMode(mode) {
  if(state.mode===mode||!modeAvailable(mode))return;
  activity.flush();
  state.mode=mode;
  resetPractice();
  if(mode==='tuner')updateTuner(null);
  if(mode==='songs')void songPicker.initialize();
  render();
}

function selectSong(source){
  if(source){
    const chart=readChart(source.chart,source.sequence??[]);
    if(!chart.required.length)return false;
    const instrumentCharts=Object.fromEntries(Object.entries(basses).map(([id,instrument])=>[id,bassSongChart(chart,instrument)]));
    instrumentCharts.trumpet=trumpetSongChart(chart);
    state.song={...source,...chart,instrumentCharts,serial:++songSerial,pass:0,checks:new Map(),playing:false};
    syncGuitarSongChart();
  } else state.song=null;
  state.index.songs=0;
  if(bass())state.index.notes=0;
  resetPractice();
  render();
  return true;
}

function playSong(){
  if(!songIsReady())return;
  activity.record('song-started',songProgress());
  state.song.playing=true;
  state.song.pass++;
  state.index.songs=0;
  resetPractice();
  render();
}

function reviewSong(){
  if(!state.song)return;
  state.song.playing=false;
  state.index.songs=0;
  resetPractice();
  render();
}

function changeTuning(){
  const preset=tunings.find(item=>item.id===get('tuning-preset').value);
  if(!preset||preset===state.preset)return;
  activity.flush();
  state.preset=preset;
  guitarStrings=withCapo(state.preset.strings,state.capo);
  state.index.tuner=0;
  try {localStorage.setItem('practice-room-tuning',preset.id);} catch {}
  resetPractice();
  updateTuner(null);
  render();
}

function changeCapo(event){
  const fret=Number(event.target.value);
  if(fret===state.capo||!Number.isInteger(fret)||fret<0||fret>maxCapoFret)return;
  activity.flush();
  state.capo=fret;
  guitarStrings=withCapo(state.preset.strings,fret);
  syncGuitarSongChart();
  state.index.tuner=0;
  try {localStorage.setItem('practice-room-capo',fret);} catch {}
  syncSongPosition();
  resetPractice();
  if(state.mode==='tuner')updateTuner(null);
  render();
}

function syncGuitarSongChart(){
  const song=state.song;
  if(song)song.instrumentCharts.guitar=state.capo?capoSongChart(song,state.capo):null;
}

function syncCapoSetting(){
  const visible=state.instrument==='guitar';
  capoSetting.hidden=!visible;
  const inCatalog=isSong()&&visible&&savedCapos.size>0&&!get('planning-catalog').hidden;
  const anchor=get(inCatalog?'load-arrangement':'song-panel');
  if(capoSetting.nextElementSibling!==anchor)anchor.before(capoSetting);

  const signature=inCatalog?JSON.stringify([...savedCapos]):'';
  if(capoSelect.dataset.presets===signature)return;

  const options=[new Option('No capo','0')];
  if(inCatalog){
    const group=document.createElement('optgroup');
    group.label='Planning Center';
    for(const [fret,{label}] of savedCapos)group.append(new Option(label,fret));
    options.push(group);
  }
  for(let fret=1;fret<=maxCapoFret;fret++){
    if(!inCatalog||!savedCapos.has(fret))options.push(new Option('Fret '+fret,fret));
  }
  capoSelect.replaceChildren(...options);
  capoSelect.dataset.presets=signature;
  capoSelect.value=String(state.capo);
}

function syncSongSummary(){
  const song=state.song;
  get('song-summary').hidden=!song;
  if(!song)return;
  get('song-name').textContent=song.title;
  const key=songChart().key??song.key;
  get('song-details').textContent=[song.arrangement,key?'Key '+key:'',capo()?'Capo '+capo():'',song.bpm?song.bpm+' BPM':''].filter(Boolean).join(' · ');
  const verified=songChecks().size;
  const targets=bass()?'bass notes':isTrumpet()?'trumpet notes':'chords';
  get('song-progress').textContent=playingSong()?'Following '+(song.followsArrangement?'the Planning Center section order.':'the written chart order.'):
    verified+' of '+songRequired().length+' '+targets+' checked'+(songIsReady()?'. Full song unlocked.':'.');
  get('start-song').hidden=playingSong();
  get('start-song').disabled=!songIsReady();
  get('song-review').hidden=!playingSong();
  get('song-review').textContent='Review '+targets;
}

function reflectControls(){
  const listening=input.state==='live',pending=input.state==='asking',paused=input.state==='paused';
  const action=get('action'),isTuner=state.mode==='tuner',fretted=isFretted();
  const playable=isTuner||expectedPitches().length>0;
  action.textContent=pending?'Requesting mic…':paused?'Resume microphone':isTuner?(listening?'Stop tuner':'Start tuner'):
    isLongTone()?(state.checking?'Restart long tone':'Start long tone'):
    state.checking?(fretted&&isChord()?'Restart chord check':'Restart check'):
    isChord()&&fretted?'Check strings':fretted||isTrumpet()?'Check note':'Check with mic';
  action.disabled=pending||!playable;
  get('stop-mic').hidden=!pending&&!paused&&(!listening||isTuner);
  get('stop-mic').textContent=pending?'Cancel microphone':'Turn microphone off';
  get('hear').disabled=!playable||(isTuner&&!tuning().note);
  get('hear').textContent=isChord()?'Hear chord':'Hear note';
  get('midi').hidden=state.instrument!=='piano'||!navigator.requestMIDIAccess;
  if(midiAccess)get('midi').textContent=midiReady()?'Disconnect MIDI':'MIDI waiting · Cancel';
  audioControls.sync();
}

function refreshSteps() {
  const choices=lessonChoices();
  const steps=get('steps');
  const active=state.index[state.mode];
  const first=playingSong()?Math.max(0,Math.min(active-3,choices.length-7)):0;
  const visible=playingSong()?choices.slice(first,first+7):choices;
  steps.classList.toggle('song-steps',isSong());
  steps.classList.toggle('bass-steps',Boolean(bass())&&state.mode==='notes');
  steps.style.setProperty('--step-count',visible.length);
  const buttons=visible.map((choice,column)=>{
    const index=first+column;
    const button=document.createElement('button');
    button.type='button';
    button.textContent=choice.label;
    if(choice.alternate){
      const alternate=document.createElement('small');
      alternate.textContent=choice.alternate;
      button.append(alternate);
      button.setAttribute('aria-label',choice.label+' or '+choice.alternate);
    }
    button.dataset.step=String(index);
    if(choice.section)button.setAttribute('aria-label',[choice.section,choice.chordLabel,choice.label,(index+1)+' of '+choices.length].filter(Boolean).join(' · '));
    if(index===active)button.setAttribute('aria-current','step');
    button.dataset.complete=String(reviewingSong()?songChecks().has(choice.id):state.completed.has(progressKey(index)));
    button.addEventListener('click',()=>{
      chooseStep(index);
      steps.querySelector('[data-step="'+index+'"]')?.focus({preventScroll:true});
    });
    return button;
  });
  steps.replaceChildren(...buttons);
  const previous=get('previous'),next=get('next');
  previous.disabled=active===0;
  next.disabled=!choices.length;
  next.textContent=active===choices.length-1?(playingSong()?'Finish song':reviewingSong()?(isChord()?'Back to first chord':'Back to first note'):'Start over'):
    isChord()?'Next chord':'Next note';
}

function syncDiagram() {
  const isTuner=state.mode==='tuner',bassPractice=bass();
  const focus=state.checking?expectedPitches()[state.nextPitch]:null;
  const fingering=get('fingering'),pianoNotes=get('piano-notes');
  const valveGuide=get('valve-guide');
  const trumpetTarget=isTrumpet()?(isTuner?tuning().note:currentItem()):null;
  valveGuide.hidden=!trumpetTarget?.valves;
  if(isTrumpet()){
    fingering.hidden=true;
    pianoNotes.hidden=true;
    const valves=trumpetTarget?.valves??[];
    for(const [index,cell] of [...valveGuide.children].entries()){
      const pressed=valves.includes(index+1);
      cell.dataset.pressed=String(pressed);
      cell.querySelector('small').textContent=pressed?'Press':'Open';
    }
    drawTrumpet?.(valves);
    get('stage-hint').textContent=trumpetTarget?.valves?
      (valves.length?'Press the highlighted valves.':'Keep all three valves up.'):
      isTuner?'Choose a written note, or use Auto.':trumpetTarget?.rest?'Rest here.':'Choose a playable note.';
  } else if(isFretted()){
    const layout=fingerLayout();
    fingering.hidden=isTuner||layout.length===0;
    pianoNotes.hidden=true;
    if(!isTuner){
      fingering.style.setProperty('--string-count',openStrings().length);
      const items=openStrings().map((string,index)=>{
        const note=layout.find(target=>target.string===index);
        const cell=document.createElement('span');
        const name=document.createElement('b'),value=document.createElement('strong'),finger=document.createElement('small');
        name.textContent=string.short;
        const fret=note?.fret>0?note.fret+capo():note?.fret;
        value.textContent=note?.muted?'M':!note||note.fret<0?(bassPractice?'—':'×'):fret;
        finger.textContent=note?.muted?'Mute':!note||note.fret<0?(bassPractice?'':'Skip'):
          note.fret===0?'Open':bassPractice?'Fret':'Finger '+note.finger;
        if(note?.muted)cell.dataset.muted='true';
        cell.dataset.active=String(focus?.string===index);
        cell.dataset.correct=String(state.matched.has(index));
        const instruction=fret>0?'fret '+fret+(bassPractice?'':', '+fingerNames[note.finger]+' finger'):finger.textContent;
        cell.setAttribute('aria-label',string.label+' string'+(instruction?', '+instruction:''));
        cell.append(name,value,finger);
        return cell;
      });
      fingering.replaceChildren(...items);
    }
    drawInstrument?.(layout,state.hand&&!isTuner,state.close,focus?.string??(isTuner?tuning().string:null),state.instrument,capo());
  } else {
    const targets=pianoTargets();
    fingering.hidden=true;
    pianoNotes.hidden=!targets.length;
    const labels=targets.map(midi=>{
      const chip=document.createElement('span'),label=document.createElement('strong');
      label.textContent=noteName(midi);
      chip.dataset.correct=String(state.matched.has(midi));
      chip.append(label);
      return chip;
    });
    pianoNotes.replaceChildren(...labels);
    syncKeys();
  }
}

function syncSongPosition(){
  if(state.song?.playing&&!songIsReady()){
    state.song.playing=false;
    state.index.songs=0;
  }
  if(isSong()&&state.index.songs>=lessonChoices().length)state.index.songs=0;
}

function render(){
  const isGuitar=state.instrument==='guitar',isTuner=state.mode==='tuner',chordMode=isChord(),bassPractice=bass(),trumpetMode=isTrumpet();
  syncSongPosition();
  document.querySelectorAll('[data-instrument]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.instrument===state.instrument)));
  document.querySelectorAll('[data-mode]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.mode===state.mode));
    button.hidden=!modeAvailable(button.dataset.mode);
  });
  get('song-panel').hidden=!isSong();
  syncCapoSetting();
  get('workspace').hidden=isSong()&&!state.song;
  get('lesson-title').textContent=isSong()?'Song practice':isTuner?(trumpetMode?'Trumpet tuner':bassPractice?'Bass tuner':'Guitar tuner'):
    isLongTone()?'Trumpet long tones':trumpetMode?'Trumpet notes':chordMode?'Four-chord practice':bassPractice?'Bass notes':'G major scale';
  get('lesson-subtitle').textContent=isSong()?(bassPractice?'Check the bass notes to unlock the full chart.':
    trumpetMode?'Check the written trumpet notes to unlock the full chart.':'Play every required chord to unlock the full chart.'):
    hasBassSongNotes()?'Practice the bass notes from '+state.song.title+'.':
    trumpetMode?(isLongTone()?'Hold each written note for '+longToneSeconds+' seconds.':'Written C4 · D4 · E4 · F4 · G4'):
      isTuner?openStrings().map(targetLabel).join(' · '):chordMode?
      (isGuitar?'Check the strings, then strum the full chord.':'Learn each chord on the keyboard.'):
      bassPractice?'Choose a string and practice any fret.':'Play the notes one at a time.';
  if(isSong())syncSongSummary();
  if(get('workspace').hidden)return;
  get('guitar').hidden=!isFretted();
  get('keyboard').hidden=state.instrument!=='piano';
  get('trumpet').hidden=!trumpetMode;
  if(trumpetMode&&!drawTrumpet){
    try{
      drawTrumpet=createTrumpetView(get('trumpet'));
      get('trumpet-status').hidden=true;
    } catch {
      drawTrumpet=()=>{};
      get('trumpet-status').textContent='3D needs WebGL. Use the valve guide to practice.';
    }
  }
  get('studio-title').textContent=bassPractice?.name??(trumpetMode?'B♭ trumpet':isGuitar?
    (state.preset.id==='standard'?'Right-handed acoustic':'Acoustic · '+state.preset.label):'Two-octave keyboard');
  get('view-controls').hidden=!isFretted()||!drawInstrument;
  get('hand').hidden=isTuner||!isGuitar;
  get('hand').setAttribute('aria-pressed',String(state.hand));
  get('zoom').setAttribute('aria-pressed',String(state.close));
  get('tuner').hidden=!isTuner;
  get('tuning-setting').hidden=!isGuitar;
  get('long-tone').hidden=!isLongTone();
  const stringSetting=get('bass-string-setting'),stringSelect=get('bass-string');
  stringSetting.hidden=!(bassPractice&&state.mode==='notes'&&!hasBassSongNotes());
  if(!stringSetting.hidden){
    if(stringSelect.dataset.instrument!==state.instrument){
      stringSelect.replaceChildren(...openStrings().map((string,index)=>new Option(noteName(string.midi),index)));
      stringSelect.dataset.instrument=state.instrument;
    }
    stringSelect.value=String(state.bassString);
  }
  get('lesson-nav').hidden=isTuner;
  const stringLegend='Finger numbers · O open · × skip'+(isGuitar&&fingerLayout().some(note=>note.muted)?' · M mute':'');
  if(!trumpetMode)get('stage-hint').textContent=isTuner?'Choose an open string, or use Auto.':bassPractice?'The gold marker shows where to play.':
    isGuitar?stringLegend:'Gold keys show the notes to play.';
  if(isTuner){
    const string=tuning().string;
    get('practice-meta').textContent=trumpetMode?'Written pitch':'Open strings';
    get('target').textContent=tuning().label;
    get('target-name').textContent=trumpetMode?(tuning().note?'Concert '+tuning().note.concert:'Auto detect'):
      string===null?'Auto detect':openStrings()[string].label+' string';
    get('guidance').textContent=trumpetMode?'Play a steady note and watch the meter.':
      capo()?'Pluck a string open against the capo and watch the meter.':'Pluck a single open string and watch the meter.';
  } else {
    const item=currentItem();
    const part=songStep()?.section;
    const stage=(chordMode?'Chord ':'Note ')+(state.index[state.mode]+1)+' of '+lessonChoices().length;
    const label=item?.label??(item?noteName(item.midi):'—');
    const stringName=isFretted()&&item?.string!==undefined?openStrings()[item.string].label+' string':'';
    const alternate=bassPractice&&Number.isInteger(item?.midi)&&isAccidental(item.midi)?
      [noteName(item.midi),flatNoteName(item.midi)].find(name=>name!==label):'';
    get('practice-meta').textContent=[part,item?.chordLabel,item?stage:''].filter(Boolean).join(' · ');
    get('target').textContent=label;
    get('target-name').textContent=item?.rest?'Rest':chordMode?item?.name??'':
      trumpetMode?(item?.concert?'Concert '+item.concert:''):bassPractice?[alternate,stringName].filter(Boolean).join(' · '):stringName||'G major';
    get('guidance').textContent=practiceGuide(item);
  }
  reflectControls();
  refreshSteps();
  syncDiagram();
}

function practiceGuide(item){
  if(item?.unsupported)return 'Edit the chord text to give this chord a playable name.';
  if(item?.rest)return isChord()?'Rest here. Continue when you’re ready for the next chord.':'Rest here. Continue when you’re ready for the next note.';
  if(!item&&hasBassSongNotes())return 'This chart has no playable bass notes. Edit it in Songs.';
  if(!item||!expectedPitches().length)return 'This shape is unavailable in the selected tuning. Try Standard or play it on keyboard.';
  if(state.instrument==='piano')return isChord()?
    'Tap the highlighted keys here or hold the chord on MIDI.':'Play the highlighted key to match the note.';
  if(isTrumpet()){
    const valves=item.valves.length?'Press valves '+new Intl.ListFormat('en',{type:'conjunction'}).format(item.valves.map(String))+'.':'Keep all valves up.';
    return valves+(isLongTone()?' Hold the note steadily.':' Play the written note and let it ring.');
  }
  if(!isChord()){
    if(item.fret===0)return 'Pluck the '+openStrings()[item.string].label+' string open'+(capo()?' against the capo.':'.');
    if(bass())return 'Hold the '+openStrings()[item.string].label+' string just behind fret '+item.fret+' and pluck it once.';
    return 'Place your '+fingerNames[item.finger].toLowerCase()+' finger just behind fret '+(item.fret+capo())+'.';
  }
  const targets=stringTargets();
  const first=openStrings()[targets[0].string].label;
  const last=openStrings()[targets.at(-1).string].label;
  return `Strum from ${first} through ${last}.`+muteInstruction();
}

function muteInstruction(){
  const muted=fingerLayout().filter(note=>note.muted).map(note=>openStrings()[note.string].label);
  if(!muted.length)return '';
  const names=new Intl.ListFormat('en',{type:'conjunction'}).format(muted);
  const single=muted.length===1;
  return ` Lightly touch the ${names} ${single?'string':'strings'} with your fretting hand so ${single?'it stays':'they stay'} silent as you strum across ${single?'it':'them'}.`;
}

function askForNote(prefix=''){
  const target=expectedPitches()[state.nextPitch];
  if(!target)return;
  if(state.instrument==='piano'){
    say('Play '+noteName(target.midi)+' by itself.');
    return;
  }
  if(isTrumpet()){
    say('Play written '+target.label+(isLongTone()?' steadily for '+longToneSeconds+' seconds.':'.'));
    return;
  }
  const placement=target.fret===0?(capo()?'open at capo':'open'):'fret '+(target.fret+capo());
  const instruction=release&&release.quiet<2?'Silence the previous chord, then pluck ':'Pluck ';
  say(prefix+instruction+openStrings()[target.string].label+' · '+placement+' · '+(target.label??noteName(target.midi))+'.',prefix?'correct':'idle');
}

function finishPractice(text){
  if(!expectedPitches().length)return;
  stopCheck();
  const key=progressKey(),item=currentItem();
  const completed=reviewingSong()?songChecks().has(item.id):state.completed.has(key);
  if(!completed){
    const target=progressLabel(item.label??noteName(item.midi),60);
    activity.record(isChord()?'chord-verified':'note-verified',{target,...(practicingSong()?songProgress():{})});
  }
  if(reviewingSong()){
    const instrument=practiceInstrument();
    if(!state.song.checks.has(instrument))state.song.checks.set(instrument,new Set());
    state.song.checks.get(instrument).add(item.id);
    syncSongSummary();
  } else state.completed.add(key);
  say(text,'correct');
  refreshSteps();
  reflectControls();
  syncDiagram();
}

function waitForRelease(level){
  release={limit:Math.max(input.minimumLevel,quietInput*4,level*.24),quiet:0,lowest:Infinity};
}

function waitingForRelease(level){
  if(!release)return false;
  // Recognize a new strike after the preceding strings have gone quiet.
  if(release.quiet<2){
    if(level>release.limit){release.quiet=0;release.lowest=Infinity;return true;}
    release.lowest=Math.min(release.lowest,level);
    if(++release.quiet===2&&state.checking==='strum')promptStrum();
    return true;
  }
  if(level<Math.max(input.minimumLevel,release.lowest*1.5)){
    release.lowest=Math.min(release.lowest,level);
    return true;
  }
  release=null;
  return false;
}

function promptStrum(){
  say(release&&release.quiet<2?'Strings matched. Silence them briefly, then strum the whole chord.':
    'Strum the whole chord and let it ring.'+muteInstruction());
}

function onStrum(matches,level){
  const now=performance.now();
  if(state.checking!=='strum'||now<previewUntil||waitingForRelease(level))return;
  if(!strumStarted&&level>=input.minimumLevel)strumStarted=now;
  // Let an in-window match finish stabilizing after the attack deadline.
  if(strumStarted&&now-strumStarted>460&&stableFrames===0){
    strumStarted=0;
    stableFrames=0;
    waitForRelease(level);
    promptStrum();
    return;
  }
  if(!matches||level<input.minimumLevel){stableFrames=0;return;}
  activity.touch();
  if(++stableFrames<3)return;

  const result=currentItem().label+' matched.';
  finishPractice(result);
  if(!advancePracticeChord(result)||!expectedPitches().length)return;
  state.checking='notes';
  waitForRelease(level);
  askForNote(result+' ');
  syncDiagram();
  reflectControls();
}

function advancePracticeChord(result){
  if(playingSong())return false;
  const choices=lessonChoices();
  const next=choices.findIndex((chord,index)=>index>state.index[state.mode]&&!chordComplete(chord,index));
  const remaining=next>=0?next:choices.findIndex((chord,index)=>!chordComplete(chord,index));
  if(remaining<0){
    say(result+' All practice chords checked.','correct');
    return false;
  }
  chooseStep(remaining);
  say(result,'correct');
  return true;
}

function chordComplete(chord,index){
  return isSong()?songChecks().has(chord.id):state.completed.has(progressKey(index));
}

function onPitch(hz,level) {
  const now=performance.now();
  if(now<previewUntil)return;
  if(hz&&(state.checking==='notes'||state.mode==='tuner'))activity.touch();
  if(state.mode==='tuner'){
    updateTuner(hz,level);
    return;
  }
  if(state.checking!=='notes'||waitingForRelease(level))return;
  const targets=expectedPitches(),target=targets[state.nextPitch];
  if(!target)return;
  if(isLongTone()){
    const result=longTone.sample(hz,target.midi,now);
    const seconds=Math.min(longToneSeconds,longTone.elapsed/1000);
    showLongToneProgress(seconds);
    if(result){
      const distance=Math.abs(result.average);
      const average=distance===0?'on target':distance+(distance===1?' cent ':' cents ')+(result.average<0?'flat':'sharp');
      const range=result.range+(result.range===1?' cent':' cents');
      finishPractice('Held '+target.label+' for '+longToneSeconds+' seconds. Pitch range '+range+', average '+average+'.');
    } else if(longTone.lastPitch===null)askForNote();
    else say('Keep holding written '+target.label+'.');
    return;
  }
  if(!hz){stableFrames=0;return;}
  const delta=centsFrom(hz,target.midi);
  if(Math.abs(delta)>34){
    stableFrames=0;
    const detected=nearestNote(hz);
    say(detected===target.midi?'Heard '+heardLabel(detected)+', '+(delta<0?'flat.':'sharp.'):
      'Heard '+heardLabel(detected)+'. Aim for '+heardLabel(target.midi)+'.');
    return;
  }
  if(++stableFrames<3)return;
  stableFrames=0;
  state.matched.add(isFretted()?target.string:target.midi);
  state.nextPitch++;
  if(state.nextPitch===targets.length){
    if(state.instrument==='guitar'&&isChord()){
      state.checking='strum';
      waitForRelease(level);
      input.listenForChord(targets.map(note=>note.midi));
      syncDiagram();
      promptStrum();
    } else if(state.instrument==='piano')finishKeyboardTarget();
    else finishPractice('Correct note.');
  } else {
    syncDiagram();
    askForNote();
  }
}

function updateTuner(hz,level=0) {
  const meter=get('tuning-meter'),heard=get('pitch-name'),readout=get('cents');
  const trumpetMode=isTrumpet();
  const decibels=level>0?20*Math.log10(level):-100;
  get('mic-level').value=Math.max(0,Math.min(100,(decibels+69)*2.3));
  meter.dataset.signal=String(Boolean(hz));
  if(!hz){
    heard.textContent='—';
    if(input.state==='paused')readout.textContent='Resume the microphone to listen.';
    else if(input.state!=='live')readout.textContent=trumpetMode?'Enable the mic and play a steady note.':'Enable the mic and pluck one string.';
    else if(level>=quietInput)readout.textContent=trumpetMode?'Sound detected. Hold one steady pitch.':'Sound detected. Pluck one open string and let it ring.';
    else readout.textContent=trumpetMode?'No sound yet. Play one sustained note.':'No sound yet. Pluck an open string near the mic.';
    return;
  }
  const detected=nearestNote(hz);
  const current=trumpetMode?[]:openStrings();
  const target=tuning().note??(trumpetMode?{midi:detected}:current.reduce((best,string)=>{
    return Math.abs(centsFrom(hz,string.midi))<Math.abs(centsFrom(hz,best.midi))?string:best;
  }));
  const cents=Math.round(centsFrom(hz,target.midi));
  const meterPosition=Math.max(2,Math.min(98,50+cents));
  meter.style.setProperty('--needle',meterPosition+'%');
  heard.textContent=trumpetMode?heardLabel(detected)+' written':detected===target.midi?targetLabel(target):noteName(detected);
  const distance=Math.abs(cents);
  const reading=distance<=5?'In tune':distance+' cents '+(cents<0?'flat':'sharp');
  readout.textContent=(trumpetMode?'Concert '+flatNoteName(detected)+' · '+heardLabel(target.midi):targetLabel(target))+
    ' target · '+reading+' · '+hz.toFixed(1)+' Hz';
}

async function playReference(){
  const pitches=state.mode==='tuner'?(tuning().note?[tuning().note.midi]:[]):
    expectedPitches().map(target=>target.midi);
  if(!pitches.length)return;
  previewUntil=performance.now()+(bass()?1570:1350)+pitches.length*70;
  stableFrames=0;
  strumStarted=0;
  if(isLongTone()&&state.checking)resetLongTone();
  try {
    await hearNotes(pitches,state.instrument);
  } catch {
    say('Sound output is unavailable in this browser.','error');
  }
}

function startAction(){
  if(input.state==='paused'){
    input.resume();
    return;
  }
  if(state.mode==='tuner'){
    if(input.state==='live')input.stop();
    else void input.start({bass:Boolean(bass()),deviceId:audioControls.deviceId()});
    return;
  }
  if(!expectedPitches().length)return;
  stopCheck();
  if(isLongTone())resetLongTone();
  state.checking='notes';
  state.matched.clear();
  state.nextPitch=0;
  if(input.state==='live')askForNote();
  else void input.start({bass:Boolean(bass()),deviceId:audioControls.deviceId()});
  reflectControls();
  syncDiagram();
}

function makeKeyboard() {
  let white=0;
  const dom=new Map();
  for(let midi=48;midi<=72;midi++){
    const isBlack=isAccidental(midi),button=document.createElement('button'),label=document.createElement('span');
    button.type='button';
    button.className='key '+(isBlack?'black':'white');
    button.style.left=(100*white/15-(isBlack?2.1:0))+'%';
    if(!isBlack)white++;
    button.setAttribute('aria-label',noteName(midi));
    label.textContent=isBlack?pitchClass(midi):noteName(midi);
    button.append(label);
    button.addEventListener('pointerdown',event=>{
      if(event.button!==0)return;
      button.setPointerCapture(event.pointerId);
      mouseKeys.add(midi);
      void playKeyboard(midi);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      button.addEventListener(type,()=>{mouseKeys.delete(midi);syncKeys();});
    }
    button.addEventListener('click',event=>{if(event.detail===0)void playKeyboard(midi);});
    get('keys').append(button);
    dom.set(midi,button);
  }
  return dom;
}

const keys=makeKeyboard();

function syncKeys(){
  if(state.instrument!=='piano')return;
  const targets=pianoTargets();
  for(const [midi,button] of keys){
    button.dataset.target=String(targets.includes(midi));
    button.dataset.correct=String(state.matched.has(midi));
    button.dataset.pressed=String(mouseKeys.has(midi)||heldMidi.has(midi));
  }
}

async function playKeyboard(midi) {
  previewUntil=performance.now()+1180;
  markKeyboard(midi);
  try {
    await hearNotes([midi],'piano');
  } catch {
    say('Sound output is unavailable in this browser.','error');
  }
}

function finishKeyboardTarget(){
  if(!isChord()){
    finishPractice('Correct note.');
    return;
  }
  const result=currentItem().label+' matched.';
  // Held MIDI keys from this chord cannot check the next one on release alone.
  midiNeedsNewNote=heldMidi.size>0;
  finishPractice(result);
  advancePracticeChord(result);
}

function markKeyboard(midi){
  const targets=pianoTargets();
  if(!targets.length)return;
  if(state.checking)stopCheck();
  if(targets.includes(midi)){
    state.matched.add(midi);
    if(targets.every(value=>state.matched.has(value))){
      finishKeyboardTarget();
      return;
    }
    say(noteName(midi)+' matched. Play the remaining highlighted keys.','correct');
  } else say('Played '+noteName(midi)+'. Try a highlighted key.');
  reflectControls();
  syncDiagram();
}

function checkHeldChord(){
  if(state.checking)stopCheck();
  const target=pianoTargets();
  if(!target.length){syncKeys();return;}
  state.matched=new Set(target.filter(note=>heldMidi.has(note)));
  if(heldMidi.size===target.length&&state.matched.size===target.length){
    finishKeyboardTarget();
  } else {
    const extra=[...heldMidi].find(note=>!target.includes(note));
    say(extra===undefined?'Hold the highlighted keys together.':'Release '+noteName(extra)+' and hold the highlighted keys.');
    reflectControls();
    syncDiagram();
  }
}

function readMidi(event) {
  const [status,midi,velocity]=event.data;
  const kind=status&0xf0;
  const releasing=kind===0x80||(kind===0x90&&!velocity);
  if(releasing)heldMidi.delete(midi);
  else if(kind===0x90){
    if(!heldMidi.has(midi))midiNeedsNewNote=false;
    heldMidi.add(midi);
  }
  else return;
  if(state.instrument!=='piano')return;
  if(!releasing)activity.touch();
  if(isChord()&&!midiNeedsNewNote)checkHeldChord();
  else if(state.mode==='notes'&&!releasing)markKeyboard(midi);
  else syncKeys();
}

function midiPortsChanged() {
  for(const port of midiAccess?.inputs.values()??[])port.onmidimessage=readMidi;
  heldMidi.clear();
  midiNeedsNewNote=false;
  say(midiReady()?'MIDI keyboard connected. Play the highlighted notes.':'Plug in a MIDI keyboard to continue.');
  reflectControls();
  syncKeys();
}

async function toggleMidi(){
  if(midiAccess){
    for(const port of midiAccess.inputs.values())port.onmidimessage=null;
    midiAccess.onstatechange=null;
    midiAccess=null;
    heldMidi.clear();
    midiNeedsNewNote=false;
    get('midi').textContent='Connect MIDI';
    say(idleText());
    syncKeys();
    return;
  }
  const button=get('midi');
  button.disabled=true;
  try {
    midiAccess=await navigator.requestMIDIAccess({sysex:false});
    midiAccess.onstatechange=midiPortsChanged;
    midiPortsChanged();
  } catch {
    say('MIDI access is unavailable. You can still play the keys on screen.','error');
  } finally {
    button.disabled=false;
  }
}

const instruments=[...document.querySelectorAll('[data-instrument]')];
const returnUrl=new URL(location.href);
const connectionResult=returnUrl.searchParams.get('planning-center');
const planningCenterInstrument='practice-room-planning-center-instrument';
if(['connected','connection-error','setup-required'].includes(connectionResult)){
  state.mode='songs';
  try {
    const instrument=sessionStorage.getItem(planningCenterInstrument);
    sessionStorage.removeItem(planningCenterInstrument);
    if(instruments.some(button=>button.dataset.instrument===instrument))state.instrument=instrument;
  } catch {}
  returnUrl.searchParams.delete('planning-center');
  try {history.replaceState(history.state,'',returnUrl);} catch {}
}
for(const button of instruments){
  button.addEventListener('click',()=>{
    const instrument=button.dataset.instrument;
    if(instrument===state.instrument)return;
    activity.flush();
    const wasBass=Boolean(bass());
    const wasTrumpet=isTrumpet();
    state.instrument=instrument;
    const playingBass=Boolean(bass());
    if(!modeAvailable(state.mode))state.mode=playingBass||isTrumpet()?'notes':'chords';
    if(wasBass||playingBass||wasTrumpet||isTrumpet()){
      state.bassString=0;
      state.index.notes=0;
      state.index.tuner=0;
    }
    syncSongPosition();
    if(wasBass!==playingBass&&input.state!=='off')input.stop();
    resetPractice();
    if(state.mode==='tuner')updateTuner(null);
    render();
  });
}
for(const button of document.querySelectorAll('[data-mode]'))button.addEventListener('click',()=>setMode(button.dataset.mode));

const presetSelect=get('tuning-preset');
presetSelect.replaceChildren(...tunings.map(item=>new Option(item.label,item.id)));
presetSelect.value=state.preset.id;
presetSelect.addEventListener('change',changeTuning);
const capoSetting=get('capo-setting'),capoSelect=get('capo-fret');
let savedCapos=new Map();
capoSelect.addEventListener('change',changeCapo);
get('bass-string').addEventListener('change',event=>{
  state.bassString=Number(event.target.value);
  state.index.notes=0;
  resetPractice();
  render();
});
const songPicker=setUpSongPicker(selectSong,activity.disconnect,{
  connectionResult,
  onArrangementChanged(arrangement){
    savedCapos=arrangementCapos(arrangement);
    syncCapoSetting();
  },
  onConnect(){
    try {sessionStorage.setItem(planningCenterInstrument,state.instrument);} catch {}
  }
});
get('start-song').addEventListener('click',playSong);
get('song-review').addEventListener('click',reviewSong);
get('action').addEventListener('click',startAction);
get('hear').addEventListener('click',()=>void playReference());
get('midi').addEventListener('click',()=>void toggleMidi());
get('stop-mic').addEventListener('click',()=>input.stop());
get('previous').addEventListener('click',()=>chooseStep(Math.max(0,state.index[state.mode]-1)));
get('next').addEventListener('click',nextStep);
get('hand').addEventListener('click',()=>{state.hand=!state.hand;render();});
get('zoom').addEventListener('click',()=>{state.close=!state.close;render();});
window.addEventListener('pagehide',()=>input.stop());

try {
  drawInstrument=createGuitarView(get('guitar'),get('finger-markers'));
  get('scene-status').hidden=true;
} catch {
  get('scene-status').textContent='3D needs WebGL. The fingering guide and practice tools are still available.';
}
updateTuner(null);
say(idleText());
render();
if(isSong())void songPicker.initialize();
