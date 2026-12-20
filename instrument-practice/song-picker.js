import { sampleSong } from './charts.js?v=4';
import { setUpChordBuilder } from './chord-builder.js?v=2';
import { decodeSongFile,downloadSongFile,songFileSizeLimit } from './song-files.js';

export function setUpSongPicker(selectSong,onDisconnect,{connectionResult,onConnect,onArrangementChanged}) {
  const get=id=>document.getElementById(id);
  const api=new URL('./api/planning-center/',import.meta.url);
  const auth=new URL('./auth/planning-center/',import.meta.url);
  const catalog=get('planning-catalog'),songSelect=get('planning-song'),arrangeSelect=get('planning-arrangement');
  const more=get('song-more'),load=get('load-arrangement'),filter=get('song-filter');
  const connect=get('planning-connect'),disconnect=get('planning-disconnect');
  const pasteTitle=get('paste-title'),pasteChart=get('paste-chart'),pasteDetails=get('chart-paste');
  const songFile=get('song-file'),exportSong=get('export-song'),fileStatus=get('song-file-status');
  setUpChordBuilder(pasteChart);
  const songs=new Map();
  const arrangements=new Map();
  let nextOffset=0,loadingSongs=false,initialized=false;
  let selectionVersion=0,loadVersion=0,connectionVersion=0;
  let pasteContext=null,customSong=null,usingPlanningCenter=false,testCatalog=false;

  function status(message,failed=false) {
    const line=get('planning-status');
    line.textContent=message;
    line.dataset.error=String(failed);
  }

  function useSong(song,source) {
    if(!selectSong(song))return false;
    usingPlanningCenter=source==='planning-center';
    customSong=source==='custom'?song:null;
    exportSong.hidden=!customSong;
    fileStatus.textContent='';
    return true;
  }

  function cancelCatalogLoad() {
    ++selectionVersion;
    ++loadVersion;
    load.disabled=!arrangeSelect.value;
  }

  async function request(path) {
    const version=connectionVersion;
    const response=await fetch(new URL(path,api),{headers:{Accept:'application/json'},credentials:'same-origin'});
    const data=await response.json().catch(()=>null);
    if(path!=='status'&&response.status===401&&version===connectionVersion){
      resetConnection(data?.error??'Your Planning Center session ended. Connect again.',true);
    }
    if(!response.ok||!data)throw new Error(data?.error??'Could not reach the Practice Room song server.');
    return data;
  }

  function resetArrangements() {
    arrangements.clear();
    load.disabled=true;
    arrangeSelect.disabled=true;
    arrangeSelect.replaceChildren(new Option('Choose an arrangement',''));
    onArrangementChanged(null);
  }

  function clearPasteContext() {
    if(!pasteContext)return;
    if(pasteTitle.value===pasteContext.title)pasteTitle.value='';
    if(pasteChart.value===(pasteContext.chart??''))pasteChart.value='';
    pasteContext=null;
  }

  function resetConnection(message,failed=false) {
    onDisconnect();
    ++connectionVersion;
    ++selectionVersion;
    ++loadVersion;
    songs.clear();
    nextOffset=0;
    loadingSongs=false;
    filter.value='';
    songSelect.replaceChildren();
    more.hidden=true;
    more.disabled=false;
    resetArrangements();
    if(pasteContext){
      pasteContext=null;
      pasteChart.value='';
      pasteTitle.value='';
    }
    if(usingPlanningCenter)useSong(null);
    connect.disabled=false;
    connect.hidden=false;
    disconnect.hidden=true;
    catalog.hidden=true;
    status(message,failed);
  }

  function showSongs() {
    const keep=songSelect.value;
    const query=filter.value.trim().toLocaleLowerCase();
    const matching=[...songs.values()].filter(song=>!query||(song.title+' '+(song.author??'')).toLocaleLowerCase().includes(query));
    const options=matching.map(song=>new Option(song.title+(song.author?' — '+song.author:''),song.id));
    songSelect.replaceChildren(new Option(matching.length?'Choose a song':'No matching titles',''),...options);
    if(matching.some(song=>song.id===keep))songSelect.value=keep;
    else if(keep)void chooseSong();
  }

  async function fetchSongs() {
    if(loadingSongs||nextOffset===null)return;
    const version=connectionVersion;
    loadingSongs=true;
    more.disabled=true;
    status('Loading songs…');
    try {
      const page=await request('songs?offset='+nextOffset);
      if(version!==connectionVersion)return;
      for(const song of page.songs)songs.set(song.id,song);
      nextOffset=page.nextOffset;
      showSongs();
      more.textContent='Load more songs';
      status(songs.size?songs.size+' songs loaded.'+(nextOffset===null?'':' Load more to find additional titles.'):
        'No songs are available to this account.');
    } catch(error) {
      if(version===connectionVersion){
        if(!songs.size)more.textContent='Retry loading songs';
        status(error.message,true);
      }
    } finally {
      if(version===connectionVersion){
        loadingSongs=false;
        more.disabled=false;
        more.hidden=nextOffset===null;
      }
    }
  }

  async function initialize() {
    if(initialized)return;
    initialized=true;
    status('Checking Planning Center…');
    try {
      const state=await request('status');
      if(!state.enabled){
        status('Set the OAuth client ID and secret on the Practice Room server to enable Planning Center sign-in.');
        return;
      }
      testCatalog=state.testCatalog===true;
      if(testCatalog){
        connect.textContent='Open test catalog';
        disconnect.textContent='Close test catalog';
      }
      connect.disabled=false;
      connect.hidden=state.connected;
      disconnect.hidden=!state.connected;
      catalog.hidden=!state.connected;
      if(state.connected)await fetchSongs();
      else status(connectionResult==='connection-error'?'Planning Center sign-in did not finish. Try connecting again.':
        testCatalog?'Use the test catalog to try importing songs and arrangements.':
        'Sign in with a Planning Center account that can view Services songs.',connectionResult==='connection-error');
    } catch {
      status('Open Practice Room from the ASP.NET server to connect Planning Center. You can practice with the sample song here.');
    }
  }

  async function chooseSong() {
    const version=++selectionVersion;
    ++loadVersion;
    resetArrangements();
    clearPasteContext();
    const song=songs.get(songSelect.value);
    if(!song)return;
    status('Loading arrangements…');
    try {
      const available=await request('songs/'+encodeURIComponent(song.id)+'/arrangements');
      if(version!==selectionVersion)return;
      if(!available.length){
        status('This song has no available arrangements.');
        return;
      }
      for(const item of available)arrangements.set(item.id,item);
      arrangeSelect.append(...available.map(item=>new Option(
        item.name+(item.key?' · '+item.key:'')+(item.hasChart?'':' · no editable chart'),item.id)));
      arrangeSelect.disabled=false;
      if(available.length===1){
        arrangeSelect.value=available[0].id;
        onArrangementChanged(available[0]);
        await loadChart();
      } else status('Choose an arrangement to load its chords.');
    } catch(error) {
      if(version===selectionVersion)status(error.message,true);
    }
  }

  function openPaste(song) {
    if(usingPlanningCenter)useSong(null);
    pasteContext=song;
    pasteTitle.value=song.title;
    pasteChart.value=song.chart??'';
    pasteDetails.open=true;
  }

  async function loadChart() {
    const version=++loadVersion;
    const id=songSelect.value,arrangement=arrangeSelect.value;
    if(!id||!arrangement)return;
    load.disabled=true;
    status('Loading chord chart…');
    try {
      const song=await request('songs/'+encodeURIComponent(id)+'/arrangements/'+encodeURIComponent(arrangement));
      if(version!==loadVersion)return;
      onArrangementChanged(song);
      clearPasteContext();
      if(!song.chart?.trim()){
        openPaste(song);
        status('This arrangement has no editable chord chart. Paste chord text from its chart to practice it.');
      } else if(useSong(song,'planning-center')){
        pasteDetails.open=false;
        status('');
      } else {
        openPaste(song);
        status('The chart needs named chords in ChordPro or on their own lines. Edit the chord text below.',true);
      }
    } catch(error) {
      if(version===loadVersion)status(error.message,true);
    } finally {
      if(version===loadVersion)load.disabled=!arrangeSelect.value;
    }
  }

  async function openSongFile(file) {
    cancelCatalogLoad();
    const version=loadVersion;
    fileStatus.textContent='';
    status('');
    try {
      if(file.size>songFileSizeLimit)throw new Error('This song file is too large.');
      const text=await file.text();
      if(version!==loadVersion)return;

      const song=decodeSongFile(text);
      if(!useSong(song,'custom'))throw new Error('This song file has no named chords to practice.');
      pasteContext=null;
      pasteTitle.value=song.title;
      pasteChart.value=song.chart;
      pasteDetails.open=false;
      onArrangementChanged(null);
    } catch(error) {
      if(version===loadVersion)fileStatus.textContent=error.message;
    }
  }

  connect.addEventListener('click',()=>{
    onConnect();
    location.assign(new URL('connect',auth));
  });
  filter.addEventListener('input',showSongs);
  songSelect.addEventListener('change',()=>void chooseSong());
  arrangeSelect.addEventListener('change',()=>{
    ++loadVersion;
    clearPasteContext();
    load.disabled=!arrangeSelect.value;
    onArrangementChanged(arrangements.get(arrangeSelect.value));
    status('');
  });
  more.addEventListener('click',()=>void fetchSongs());
  load.addEventListener('click',()=>void loadChart());
  get('open-song-file').addEventListener('click',()=>songFile.click());
  songFile.addEventListener('change',()=>{
    const file=songFile.files[0];
    songFile.value='';
    if(file)void openSongFile(file);
  });
  exportSong.addEventListener('click',()=>{
    if(customSong)downloadSongFile(customSong);
  });
  get('sample-song').addEventListener('click',()=>{
    cancelCatalogLoad();
    onArrangementChanged(null);
    useSong(sampleSong);
    status('');
  });
  get('clear-song').addEventListener('click',()=>{
    cancelCatalogLoad();
    onArrangementChanged(null);
    useSong(null);
    status('');
  });
  get('load-paste').addEventListener('click',()=>{
    const chart=pasteChart.value.trim();
    if(!chart){status('Enter a chord chart first.',true);return;}
    const title=pasteTitle.value.trim()||'Pasted chart';
    const original=title===pasteContext?.title?pasteContext:null;
    if(!useSong({...original,title,chart},original?'planning-center':'custom')){
      status('Use named chords in brackets or put the chords on their own lines.',true);
      return;
    }
    cancelCatalogLoad();
    onArrangementChanged(original);
    status('');
    pasteDetails.open=false;
  });
  disconnect.addEventListener('click',async()=>{
    disconnect.disabled=true;
    try {
      const response=await fetch(new URL('disconnect',auth),{method:'POST',credentials:'same-origin'});
      if(!response.ok)throw new Error();
      resetConnection(testCatalog?'Test catalog closed.':'Planning Center disconnected.');
    } catch {status('Could not disconnect. Try again.',true);}
    finally {disconnect.disabled=false;}
  });

  return {initialize};
}
