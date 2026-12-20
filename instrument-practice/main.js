import {
  strings,chords,notes,tunings,basses,fingerNames,centsFrom,nearestNote,pitchClass,noteName,flatNoteName,isAccidental,guitarNotes
} from './music.js?v=5';
import { PitchInput,hearNotes,quietInput } from './audio.js?v=6';
import { createGuitarView } from './guitar.js?v=7';
import { parseChord,readChart,bassSongChart } from './charts.js?v=2';
import { guitarVoicing,keyboardVoicing,placeNote } from './voicing.js?v=7';
import { setUpSongPicker } from './song-picker.js?v=3';
import { trackPractice } from './practice-activity.js';

const get=id=>document.getElementById(id);
const state={
  instrument:'guitar',mode:'tuner',bassString:0,
  index:{chords:0,notes:0,tuner:0,songs:0},
  hand:true,close:false,checking:null,
  matched:new Set(),completed:new Set(),nextPitch:0,
  preset:tunings[0],song:null
};
try {
  state.preset=tunings.find(item=>item.id===localStorage.getItem('practice-room-tuning'))??tunings[0];
} catch {}
const bass=()=>basses[state.instrument];
const isFretted=()=>state.instrument!=='piano';
const openStrings=()=>bass()?.strings??state.preset.strings;
const practiceNotes=()=>bass()?.notesByString[state.bassString]??notes;
const modeAvailable=mode=>mode==='chords'?!bass():mode!=='tuner'||isFretted();
const targetLabel=item=>item.target??noteName(item.midi);
const tunerChoices=()=>[{label:'Auto',string:null},...openStrings().map((item,string)=>({
  label:targetLabel(item),string
}))];
let drawInstrument=null,stableFrames=0,previewUntil=0;
let release=null,strumStarted=0;
let message='',messageState='idle';
let midiAccess=null;
let songSerial=0;
const heldMidi=new Set();
const mouseKeys=new Set();
const emptyChecks=new Set();

const isSong=()=>state.mode==='songs';
const isChord=()=>state.mode==='chords'||(isSong()&&!bass());
const playingSong=()=>Boolean(isSong()&&state.song?.playing);
const practiceInstrument=()=>state.instrument==='guitar'?'guitar:'+state.preset.id:state.instrument;
const songChart=()=>bass()?state.song?.bassCharts[state.instrument]:state.song;
const songRequired=()=>songChart()?.required??[];
const songChecks=()=>state.song?.checks.get(practiceInstrument())??emptyChecks;
const songIsReady=()=>songRequired().length>0&&songRequired().every(target=>songChecks().has(target.id));
const songStep=()=>playingSong()?songChart().steps[state.index.songs]:null;
const progressKey=(index=state.index[state.mode])=>[practiceInstrument(),state.mode,
  isSong()?state.song?.serial+'-'+state.song?.pass:bass()&&state.mode==='notes'?state.bassString:'',index].join(':');
const tuning=()=>tunerChoices()[state.index.tuner];
const midiReady=()=>[...(midiAccess?.inputs.values()??[])].some(input=>input.state==='connected');
const activity=trackPractice(()=>({feature:state.mode,instrument:state.instrument,
  tuning:state.instrument==='guitar'?state.preset.id:null}),get('practice-admin'));

function progressLabel(value,maxLength) {
  return typeof value==='string'?value.replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim().slice(0,maxLength)||null:null;
}

function songProgress(){
  return {song:progressLabel(state.song?.title,160),arrangement:progressLabel(state.song?.arrangement,160)};
}

function currentItem(){
  if(isSong()){
    const chord=songStep()?.chord??songRequired()[state.index.songs];
    if(!chord||chord.unsupported||chord.rest||bass())return chord;
    if(state.instrument==='piano')return {...chord,keys:keyboardVoicing(chord)};
    return {...chord,...guitarVoicing(chord,openStrings())};
  }
  if(state.mode==='chords'){
    const chord=chords[state.index.chords];
    if(state.instrument!=='guitar'||openStrings()===strings)return chord;
    const shape=guitarVoicing(parseChord(chord.label),openStrings());
    return {...chord,frets:shape?.frets,fingers:shape?.fingers};
  }
  const note=practiceNotes()[state.index.notes];
  return state.instrument==='guitar'?placeNote(note,openStrings()):note;
}

function lessonChoices(){
  if(state.mode==='tuner')return tunerChoices();
  if(state.mode==='notes')return practiceNotes().map(note=>({label:noteName(note.midi),
    alternate:bass()&&isAccidental(note.midi)?flatNoteName(note.midi):null}));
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
    if(state.mode==='tuner')updateTuner(null);
    if(state.checking==='strum')promptStrum();
    else if(state.checking)askForNote();
    else say('Microphone connected.');
  } else if(status==='off'){
    stopCheck();
    say(idleText());
  } else {
    if(status==='error')stopCheck();
    say(detail,status==='error'?'error':'idle');
  }
  if(status!=='live'&&state.mode==='tuner')updateTuner(null);
  reflectControls();
},onStrum);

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
  return isFretted()?stringTargets():pianoTargets().map(midi=>({midi}));
}

function idleText(){
  if(state.mode==='tuner')return 'Pluck one open string after enabling the microphone.';
  if(!expectedPitches().length)return '';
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

function resetPractice() {
  stopCheck();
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
    if(!isSong())list.forEach((_,i)=>state.completed.delete(progressKey(i)));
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
  if(!source){state.song=null;state.index.songs=0;resetPractice();render();return true;}
  const chart=readChart(source.chart,source.sequence??[]);
  if(!chart.required.length)return false;
  const bassCharts=Object.fromEntries(Object.entries(basses).map(([id,instrument])=>[id,bassSongChart(chart,instrument)]));
  state.song={...source,...chart,bassCharts,serial:++songSerial,pass:0,checks:new Map(),playing:false};
  state.index.songs=0;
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
  state.index.tuner=0;
  try {localStorage.setItem('practice-room-tuning',preset.id);} catch {}
  resetPractice();
  updateTuner(null);
  render();
}

function syncSongSummary(){
  const song=state.song;
  get('song-summary').hidden=!song;
  if(!song)return;
  get('song-name').textContent=song.title;
  get('song-details').textContent=[song.arrangement,song.key?'Key '+song.key:'',song.bpm?song.bpm+' BPM':''].filter(Boolean).join(' · ');
  const verified=songChecks().size;
  const targets=bass()?'bass notes':'chords';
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
    state.checking?(fretted&&isChord()?'Restart chord check':'Restart check'):fretted?(isChord()?'Check strings':'Check note'):'Check with mic';
  action.disabled=pending||!playable;
  get('stop-mic').hidden=!pending&&!paused&&(!listening||isTuner);
  get('stop-mic').textContent=pending?'Cancel microphone':'Turn microphone off';
  get('hear').disabled=!playable||(isTuner&&tuning().string===null);
  get('hear').textContent=isChord()?'Hear chord':'Hear note';
  get('midi').hidden=fretted||!navigator.requestMIDIAccess;
  if(midiAccess)get('midi').textContent=midiReady()?'Disconnect MIDI':'MIDI waiting · Cancel';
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
    button.dataset.complete=String(isSong()&&!playingSong()?songChecks().has(choice.id):state.completed.has(progressKey(index)));
    button.addEventListener('click',()=>{
      chooseStep(index);
      steps.querySelector('[data-step="'+index+'"]')?.focus({preventScroll:true});
    });
    return button;
  });
  steps.replaceChildren(...buttons);
  const previous=get('previous'),next=get('next');
  previous.disabled=active===0;
  next.textContent=active===choices.length-1?(playingSong()?'Finish song':isSong()?(bass()?'Back to first note':'Back to first chord'):'Start over'):
    isChord()?'Next chord':'Next note';
}

function syncDiagram() {
  const isTuner=state.mode==='tuner',bassPractice=bass();
  const focus=state.checking?expectedPitches()[state.nextPitch]:null;
  const fingering=get('fingering'),pianoNotes=get('piano-notes');
  if(isFretted()){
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
        value.textContent=note?.muted?'M':!note||note.fret<0?(bassPractice?'—':'×'):note.fret;
        finger.textContent=note?.muted?'Mute':!note||note.fret<0?(bassPractice?'':'Skip'):
          note.fret===0?'Open':bassPractice?'Fret':'Finger '+note.finger;
        if(note?.muted)cell.dataset.muted='true';
        cell.dataset.active=String(focus?.string===index);
        cell.dataset.correct=String(state.matched.has(index));
        const instruction=note?.fret>0?'fret '+note.fret+(bassPractice?'':', '+fingerNames[note.finger]+' finger'):finger.textContent;
        cell.setAttribute('aria-label',string.label+' string'+(instruction?', '+instruction:''));
        cell.append(name,value,finger);
        return cell;
      });
      fingering.replaceChildren(...items);
    }
    drawInstrument?.(layout,state.hand&&!isTuner,state.close,focus?.string??(isTuner?tuning().string:null),state.instrument);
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
  const isGuitar=state.instrument==='guitar',isTuner=state.mode==='tuner',chordMode=isChord(),bassPractice=bass();
  syncSongPosition();
  document.querySelectorAll('[data-instrument]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.instrument===state.instrument)));
  document.querySelectorAll('[data-mode]').forEach(button=>{
    button.setAttribute('aria-pressed',String(button.dataset.mode===state.mode));
    button.hidden=!modeAvailable(button.dataset.mode);
  });
  get('song-panel').hidden=!isSong();
  get('workspace').hidden=isSong()&&!state.song;
  get('lesson-title').textContent=isSong()?'Song practice':isTuner?(bassPractice?'Bass tuner':'Guitar tuner'):
    chordMode?'Four-chord practice':bassPractice?'Bass notes':'G major scale';
  get('lesson-subtitle').textContent=isSong()?(bassPractice?'Check the bass notes to unlock the full chart.':'Play every required chord to unlock the full chart.'):
    isTuner?openStrings().map(targetLabel).join(' · '):chordMode?
      (isGuitar?'Check the strings, then strum the full chord.':'Learn each chord on the keyboard.'):
      bassPractice?'Choose a string and practice any fret.':'Play the notes one at a time.';
  if(isSong())syncSongSummary();
  if(get('workspace').hidden)return;
  get('guitar').hidden=!isFretted();
  get('keyboard').hidden=isFretted();
  get('studio-title').textContent=bassPractice?.name??(isGuitar?
    (state.preset.id==='standard'?'Right-handed acoustic':'Acoustic · '+state.preset.label):'Two-octave keyboard');
  get('view-controls').hidden=!isFretted()||!drawInstrument;
  get('hand').hidden=isTuner||!isGuitar;
  get('hand').setAttribute('aria-pressed',String(state.hand));
  get('zoom').setAttribute('aria-pressed',String(state.close));
  get('tuner').hidden=!isTuner;
  get('tuning-setting').hidden=Boolean(bassPractice);
  const stringSetting=get('bass-string-setting'),stringSelect=get('bass-string');
  stringSetting.hidden=!(bassPractice&&state.mode==='notes');
  if(!stringSetting.hidden){
    if(stringSelect.dataset.instrument!==state.instrument){
      stringSelect.replaceChildren(...openStrings().map((string,index)=>new Option(noteName(string.midi),index)));
      stringSelect.dataset.instrument=state.instrument;
    }
    stringSelect.value=String(state.bassString);
  }
  get('lesson-nav').hidden=isTuner;
  const stringLegend='Finger numbers · O open · × skip'+(isGuitar&&fingerLayout().some(note=>note.muted)?' · M mute':'');
  get('stage-hint').textContent=isTuner?'Choose an open string, or use Auto.':bassPractice?'The gold marker shows where to play.':
    isGuitar?stringLegend:'Gold keys show the notes to play.';
  if(isTuner){
    const string=tuning().string;
    get('practice-meta').textContent='Open strings';
    get('target').textContent=tuning().label;
    get('target-name').textContent=string===null?'Auto detect':openStrings()[string].label+' string';
    get('guidance').textContent='Pluck a single open string and watch the meter.';
  } else {
    const item=currentItem();
    const part=songStep()?.section;
    const stage=(chordMode?'Chord ':'Note ')+(state.index[state.mode]+1)+' of '+lessonChoices().length;
    const label=item?.label??(item?noteName(item.midi):'—');
    const stringName=isFretted()&&item?.string!==undefined?openStrings()[item.string].label+' string':'';
    const alternate=bassPractice&&Number.isInteger(item?.midi)&&isAccidental(item.midi)?
      [noteName(item.midi),flatNoteName(item.midi)].find(name=>name!==label):'';
    get('practice-meta').textContent=[part,item?.chordLabel,stage].filter(Boolean).join(' · ');
    get('target').textContent=label;
    get('target-name').textContent=chordMode?item?.name??(item?.rest?'Rest':''):
      bassPractice?[alternate,stringName].filter(Boolean).join(' · '):stringName||'G major';
    get('guidance').textContent=practiceGuide(item);
  }
  reflectControls();
  refreshSteps();
  syncDiagram();
}

function practiceGuide(item){
  if(item?.unsupported)return 'Edit the chord text to give this chord a playable name.';
  if(item?.rest)return bass()?'Rest here. Continue when you’re ready for the next note.':'Rest here. Continue when you’re ready for the next chord.';
  if(!item||!expectedPitches().length)return 'This shape is unavailable in the selected tuning. Try Standard or play it on keyboard.';
  if(state.instrument==='piano')return isChord()?
    'Tap the highlighted keys here or hold the chord on MIDI.':'Play the highlighted key to match the note.';
  if(!isChord()){
    if(item.fret===0)return 'Pluck the '+openStrings()[item.string].label+' string open.';
    if(bass())return 'Hold the '+openStrings()[item.string].label+' string just behind fret '+item.fret+' and pluck it once.';
    return 'Place your '+fingerNames[item.finger].toLowerCase()+' finger just behind fret '+item.fret+'.';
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
  const placement=target.fret===0?'open':'fret '+target.fret;
  const instruction=release&&release.quiet<2?'Silence the previous chord, then pluck ':'Pluck ';
  say(prefix+instruction+openStrings()[target.string].label+' · '+placement+' · '+(target.label??noteName(target.midi))+'.',prefix?'correct':'idle');
}

function finishPractice(text){
  if(!expectedPitches().length)return;
  stopCheck();
  const key=progressKey();
  if(!state.completed.has(key)){
    const item=currentItem();
    const target=progressLabel(item.label??noteName(item.midi),60);
    activity.record(isChord()?'chord-verified':'note-verified',{target,...(isSong()?songProgress():{})});
  }
  state.completed.add(key);
  if(isSong()&&!playingSong()){
    const instrument=practiceInstrument();
    if(!state.song.checks.has(instrument))state.song.checks.set(instrument,new Set());
    state.song.checks.get(instrument).add(currentItem().id);
    syncSongSummary();
  }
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
  if(playingSong())return;

  const choices=lessonChoices();
  const next=choices.findIndex((chord,index)=>index>state.index[state.mode]&&!chordComplete(chord,index));
  const remaining=next>=0?next:choices.findIndex((chord,index)=>!chordComplete(chord,index));
  if(remaining<0){say(result+' All practice chords checked.','correct');return;}

  chooseStep(remaining);
  if(!expectedPitches().length){say(result,'correct');return;}
  state.checking='notes';
  waitForRelease(level);
  askForNote(result+' ');
  syncDiagram();
  reflectControls();
}

function chordComplete(chord,index){
  return isSong()?songChecks().has(chord.id):state.completed.has(progressKey(index));
}

function onPitch(hz,level) {
  if(performance.now()<previewUntil)return;
  if(hz&&(state.checking==='notes'||state.mode==='tuner'))activity.touch();
  if(state.mode==='tuner'){
    updateTuner(hz,level);
    return;
  }
  if(state.checking!=='notes'||waitingForRelease(level))return;
  const targets=expectedPitches(),target=targets[state.nextPitch];
  if(!target)return;
  if(!hz){stableFrames=0;return;}
  const delta=centsFrom(hz,target.midi);
  if(Math.abs(delta)>34){
    stableFrames=0;
    const detected=nearestNote(hz);
    say(detected===target.midi?'Heard '+noteName(detected)+', '+(delta<0?'flat.':'sharp.'):
      'Heard '+noteName(detected)+'. Aim for '+noteName(target.midi)+'.');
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
    } else finishPractice(isChord()?'All notes matched. Try playing them together.':'Correct note.');
  } else {
    syncDiagram();
    askForNote();
  }
}

function updateTuner(hz,level=0) {
  const meter=get('tuning-meter'),heard=get('pitch-name'),readout=get('cents');
  const decibels=level>0?20*Math.log10(level):-100;
  get('mic-level').value=Math.max(0,Math.min(100,(decibels+69)*2.3));
  meter.dataset.signal=String(Boolean(hz));
  if(!hz){
    heard.textContent='—';
    if(input.state==='paused')readout.textContent='Resume the microphone to listen.';
    else if(input.state!=='live')readout.textContent='Enable the mic and pluck one string.';
    else if(level>=quietInput)readout.textContent='Sound detected. Pluck one open string and let it ring.';
    else readout.textContent='No sound yet. Pluck an open string near the mic.';
    return;
  }
  const selected=tuning().string;
  const current=openStrings();
  const target=selected===null?current.reduce((best,string)=>{
    return Math.abs(centsFrom(hz,string.midi))<Math.abs(centsFrom(hz,best.midi))?string:best;
  },current[0]):current[selected];
  const cents=Math.round(centsFrom(hz,target.midi));
  const meterPosition=Math.max(2,Math.min(98,50+cents));
  meter.style.setProperty('--needle',meterPosition+'%');
  const detected=nearestNote(hz);
  heard.textContent=detected===target.midi?targetLabel(target):noteName(detected);
  const distance=Math.abs(cents);
  const reading=distance<=5?'In tune':distance+' cents '+(cents<0?'flat':'sharp');
  readout.textContent=targetLabel(target)+' target · '+reading+' · '+hz.toFixed(1)+' Hz';
}

async function playReference(){
  const pitches=state.mode==='tuner'?(tuning().string===null?[]:[openStrings()[tuning().string].midi]):
    expectedPitches().map(target=>target.midi);
  if(!pitches.length)return;
  previewUntil=performance.now()+(bass()?1570:1350)+pitches.length*70;
  stableFrames=0;
  strumStarted=0;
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
    else void input.start({bass:Boolean(bass())});
    return;
  }
  if(!expectedPitches().length)return;
  stopCheck();
  state.checking='notes';
  state.matched.clear();
  state.nextPitch=0;
  if(input.state==='live')askForNote();
  else void input.start({bass:Boolean(bass())});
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

function markKeyboard(midi){
  const targets=pianoTargets();
  if(!targets.length)return;
  if(state.checking)stopCheck();
  if(targets.includes(midi)){
    state.matched.add(midi);
    if(targets.every(value=>state.matched.has(value)))finishPractice(isChord()?'Chord matched.':'Correct note.');
    else say(noteName(midi)+' matched. Play the remaining highlighted keys.','correct');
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
    finishPractice('Chord matched on MIDI.');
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
  else if(kind===0x90)heldMidi.add(midi);
  else return;
  if(state.instrument!=='piano')return;
  if(!releasing)activity.touch();
  if(isChord()&&(!releasing||!state.completed.has(progressKey())))checkHeldChord();
  else if(state.mode==='notes'&&!releasing)markKeyboard(midi);
  else syncKeys();
}

function midiPortsChanged() {
  for(const port of midiAccess?.inputs.values()??[])port.onmidimessage=readMidi;
  heldMidi.clear();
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

for(const button of document.querySelectorAll('[data-instrument]')){
  button.addEventListener('click',()=>{
    const instrument=button.dataset.instrument;
    if(instrument===state.instrument)return;
    activity.flush();
    const wasBass=Boolean(bass());
    state.instrument=instrument;
    const playingBass=Boolean(bass());
    if(!modeAvailable(state.mode))state.mode=playingBass?'notes':'chords';
    if(wasBass||playingBass){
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
get('bass-string').addEventListener('change',event=>{
  state.bassString=Number(event.target.value);
  state.index.notes=0;
  resetPractice();
  render();
});
const songPicker=setUpSongPicker(selectSong,activity.disconnect);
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
if(location.hash==='#songs')setMode('songs');
else {updateTuner(null);say(idleText());render();}
