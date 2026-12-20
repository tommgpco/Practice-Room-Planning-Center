import { parseChord } from './charts.js?v=4';
import { maxCapoFret } from './music.js?v=6';

function parseKey(value) {
  const key=value?.trim();
  return key&&/^[A-G][#♯b♭]?m?$/.test(key)?parseChord(key):null;
}

export function arrangementCapos(arrangement) {
  const presets=new Map();
  const concert=parseKey(arrangement?.key);
  if(!concert)return presets;

  for(const key of arrangement.keys??[]){
    if(parseKey(key.startingKey)?.id!==concert.id)continue;

    for(const alternate of key.alternateKeys){
      const shape=parseKey(alternate.key);
      if(!shape)continue;

      const name=alternate.name?.trim();
      let fret=(concert.root-shape.root+12)%12;
      if(fret===0&&/\bcapo\s*12\b/i.test(name??''))fret=12;
      if(fret<1||fret>maxCapoFret||presets.has(fret))continue;

      const title='Capo '+fret;
      const label=title+' · '+shape.label+' shapes';
      presets.set(fret,name&&name.toLowerCase()!==title.toLowerCase()?label+' ('+name+')':label);
    }
  }
  return presets;
}
