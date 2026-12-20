const format='practice-room-song';
const version=1;
const titleLimit=150,chartLimit=60_000;
export const songFileSizeLimit=(titleLimit+chartLimit)*6+1024;

export function encodeSongFile({title,chart}) {
  return JSON.stringify({format,version,title,chart},null,2)+'\n';
}

export function decodeSongFile(text) {
  const invalid='Choose a song file exported from Practice Room.';
  let data;
  try {
    data=JSON.parse(text.replace(/^\uFEFF/,''));
  } catch {
    throw new Error(invalid);
  }
  if(data?.format!==format)throw new Error(invalid);
  if(data.version!==version)throw new Error('This song file version is unsupported.');

  const {title,chart}=data;
  if(typeof title!=='string'||!title.trim()||title.length>titleLimit||
    typeof chart!=='string'||!chart.trim()||chart.length>chartLimit){
    throw new Error('The song file needs a title and a chord chart within the editor limits.');
  }
  return {title,chart};
}

export function downloadSongFile(song) {
  const clean=song.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'-').trim();
  const name=[...clean].slice(0,52).join('').replace(/^[. ]+|[. ]+$/g,'');
  const file=new Blob([encodeSongFile(song)],{type:'application/json'});
  const url=URL.createObjectURL(file);
  const link=document.createElement('a');
  link.href=url;
  link.download=name?name+'-practice-room.json':'practice-room-song.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
