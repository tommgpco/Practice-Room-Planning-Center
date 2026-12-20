import * as THREE from './vendor/three.module.min.js';
import { createFrettingHand } from './fretting-hand.js';
import { paint,solid,stock,rod,ellipsoid,inset,extrude,polygon } from './instrument-mesh.js';
import { buildBass } from './bass-model.js?v=3';
import { acousticFretCount,basses } from './music.js?v=6';

const nutX=-4.12, saddleX=3.72, scaleLength=saddleX-nutX;
const stringHeight=.290;
const fretX=fret=>nutX+scaleLength*(1-2**(-fret/12));
const stringZ=(index,x)=>(2.5-index)*(.108+(x-nutX)/scaleLength*.046);
const contact=(string,fret)=>new THREE.Vector3(fretX(fret)-.101,stringHeight,stringZ(string,fretX(fret)-.101));

function grain(dark) {
  let seed=72894;
  function random(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  return paint((ctx,w,h)=>{
    const color=ctx.createLinearGradient(0,0,140,h);
    for(const [i,shade] of (dark?['#2c1c16','#522d20','#633923','#321c16']:['#a95d20','#d39949','#e4ae64','#b66c2a']).entries()){
      color.addColorStop(i/3,shade);
    }
    ctx.fillStyle=color;
    ctx.fillRect(0,0,w,h);
    for(let i=0;i<950;i++){
      const y=random()*h,wiggle=(random()-.5)*(dark?14:4),end=w*(.38+random()*.7),start=-w*.05+random()*w*.17;
      ctx.beginPath();
      ctx.moveTo(start,y);
      ctx.bezierCurveTo(end*.22,y+wiggle,end*.62,y-wiggle/2,end,y+wiggle*.8);
      ctx.strokeStyle=i%3?'rgba(58,29,14,.19)':'rgba(255,219,156,.16)';
      ctx.lineWidth=.25+random()*1.43;
      ctx.stroke();
    }
    if(!dark){
      ctx.fillStyle='rgba(121,64,27,.22)';
      ctx.fillRect(0,h*.501,w,1);
    }
  });
}

function bodyOutline(){
  const shape=new THREE.Shape();
  const side=[
    [.10,.56,.29,1.10,.94,1.20],
    [1.57,1.32,1.80,.89,2.24,.99],
    [2.73,1.08,2.95,1.66,3.94,1.68],
    [4.98,1.72,5.48,.91,5.49,0]
  ];
  shape.moveTo(.12,0);
  for(const points of side)shape.bezierCurveTo(...points);
  const running=[[.12,0],...side.map(s=>s.slice(4))];
  for(let i=side.length-1;i>=0;i--){
    const [x1,z1,x2,z2]=side[i], [x,z]=running[i];
    shape.bezierCurveTo(x2,-z2,x1,-z1,x,-z);
  }
  shape.closePath();
  return shape;
}
function binding(parent,outline,y,radius,mat){
  const vertices=outline.getPoints(20).slice(0,-1).map(p=>new THREE.Vector3(p.x,y,-p.y));
  const path=new THREE.CatmullRomCurve3(vertices,true,'centripetal');
  return solid(parent,new THREE.TubeGeometry(path,178,radius,7,true),mat);
}

function buildInstrument(scene){
  const pbr=(color,props={})=>new THREE.MeshStandardMaterial({color,roughness:.47,...props});
  const side=pbr('#6e3d23',{roughness:.41});
  const spruce=pbr('#ffffff',{map:grain(false),roughness:.43});
  const timber=pbr('#fff1d3',{map:grain(true),roughness:.54});
  const board=pbr('#2c211e',{roughness:.70});
  const black=pbr('#1b1514',{roughness:.64});
  const bone=pbr('#ece2c4',{roughness:.50});
  const pearl=pbr('#dfceb2',{metalness:.29,roughness:.30});
  const steel=pbr('#c8d1d1',{metalness:.74,roughness:.26});
  const bronze=pbr('#d7b26f',{metalness:.60,roughness:.34});
  const holeMaterial=new THREE.MeshBasicMaterial({color:'#160e0b'});

  const full=bodyOutline();
  extrude(scene,side,full,-.455,.458,.023);
  const top=bodyOutline(),soundHole=new THREE.Path();
  soundHole.absarc(1.90,0,.57,0,Math.PI*2,true);
  top.holes.push(soundHole);
  inset(scene,spruce,top,.043,[.10,5.50,-1.70,1.70]);
  binding(scene,full,.044,.023,bone);
  binding(scene,full,.016,.013,black);
  binding(scene,full,-.439,.011,bone);
  const well=solid(scene,new THREE.CircleGeometry(.571,72),holeMaterial,1.9,.036,0);
  well.rotation.x=-Math.PI/2;
  for(const [radius,width,material] of [[.575,.013,black],[.603,.008,bone],[.624,.012,black],[.657,.008,black],[.675,.004,bone]]){
    const ring=solid(scene,new THREE.TorusGeometry(radius,width,9,100),material,1.9,.051,0);
    ring.rotation.x=-Math.PI/2;
  }
  const pickguard=new THREE.Shape();
  pickguard.moveTo(1.20,.118);
  pickguard.bezierCurveTo(1.50,.95,2.66,.85,2.96,.332);
  pickguard.bezierCurveTo(3.13,.033,2.63,.12,2.52,.24);
  pickguard.bezierCurveTo(2.30,.57,1.64,.71,1.20,.118);
  pickguard.closePath();
  const guardTexture=paint((ctx,w,h)=>{
    ctx.fillStyle='#41251f';
    ctx.fillRect(0,0,w,h);
    for(let i=0;i<104;i++){
      const x=((i*7231)%874)/874*w,y=((i*5981)%977)/977*h,r=10+(i*48)%46;
      const blur=ctx.createRadialGradient(x,y,1,x,y,r);
      blur.addColorStop(0,i%3?'#ad613057':'#201312a9');
      blur.addColorStop(1,'#42231d00');
      ctx.fillStyle=blur;
      ctx.fillRect(x-r,y-r,r*2,r*2);
    }
  },450,256);
  inset(scene,pbr('#ffffff',{map:guardTexture,roughness:.34}),pickguard,.048,[1.18,3.03,0,1]);

  const bridge=polygon([[3.28,-.57],[3.59,-.66],[4.10,-.51],[4.11,.51],[3.60,.65],[3.28,.57]]);
  extrude(scene,black,bridge,.048,.115,.03);
  const saddle=stock(scene,bone,3.71,.209,0,.061,.146,.826);
  saddle.rotation.y=-.036;
  for(let i=0;i<6;i++){
    const z=stringZ(i,saddleX);
    ellipsoid(scene,bone,[3.96,.177,z],[.044,.036,.042]);
    ellipsoid(scene,black,[3.959,.207,z],[.013,.007,.013]);
  }

  const neckShape=polygon([[nutX-.07,-.33],[.49,-.47],[.78,-.31],[.78,.31],[.49,.47],[nutX-.07,.33]]);
  extrude(scene,side,neckShape,-.245,.41,.044);
  ellipsoid(scene,side,[.22,-.19,0],[.67,.22,.43]);
  const neckTop=polygon([[nutX-.07,-.348],[1.45,-.456],[1.45,.456],[nutX-.07,.348]]);
  extrude(scene,board,neckTop,.183,.061,.011);
  inset(scene,pbr('#a89080',{map:timber.map,roughness:.66}),neckTop,.260,[nutX-.07,1.45,-.46,.46]);

  const head=polygon([[-5.75,-.34],[-5.57,-.51],[-4.94,-.51],[-4.40,-.38],[nutX,-.341],[nutX,.341],[-4.40,.38],[-4.94,.51],[-5.57,.51],[-5.75,.34]]);
  extrude(scene,side,head,-.087,.207,.032);
  inset(scene,timber,head,.157,[-5.75,nutX,-.52,.52]);
  stock(scene,bone,nutX,.230,0,.094,.115,.700);
  for(let fret=1;fret<=acousticFretCount;fret++){
    const x=fretX(fret);
    if(x>1.42)break;
    const width=(stringZ(0,x)+.076)*2;
    rod(scene,[x,.267,-width/2],[x,.267,width/2],.0175,steel);
    if([3,5,7,9,12,15,17,19].includes(fret)){
      const pos=(fretX(fret)+fretX(fret-1))*.5;
      for(const z of fret===12?[-.154,.154]:[0]){
        ellipsoid(scene,pearl,[pos,.263,z],[.050,.009,.050]);
      }
    }
  }

  for(let i=0;i<6;i++){
    const x=-4.58-.358*(i%3),sideZ=i<3?1:-1,z=sideZ*(.365+(i%3)*.03);
    let dial=solid(scene,new THREE.CylinderGeometry(.082,.084,.039,21),steel,x,.167,z);
    dial.castShadow=true;
    solid(scene,new THREE.CylinderGeometry(.032,.037,.095,12),steel,x,.219,z);
    rod(scene,[x,.053,z],[x,.053,z+sideZ*.157],.030,steel);
    ellipsoid(scene,steel,[x,.052,z+sideZ*.182],[.093,.044,.058]);
    const r=[.014,.0115,.009,.0074,.0058,.0046][i],mat=i<=2?bronze:steel;
    const from=[nutX,stringHeight,stringZ(i,nutX)],to=[saddleX,stringHeight,stringZ(i,saddleX)];
    rod(scene,from,to,r,mat);
    rod(scene,[x,.238,z],from,r*.93,mat);
    rod(scene,to,[3.96,.210,stringZ(i,saddleX)],r,mat);
  }
}

export function createGuitarView(container, markers) {
  const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  renderer.domElement.setAttribute('aria-hidden','true');
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.13;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  container.prepend(renderer.domElement);

  const scene=new THREE.Scene();
  scene.background=new THREE.Color('#18332e');
  const camera=new THREE.PerspectiveCamera(37,1,.12,60);
  const floor=solid(scene,new THREE.PlaneGeometry(72,72),new THREE.MeshStandardMaterial({color:'#1c3e37',roughness:.96}),0,-.596,0);
  floor.rotation.x=-Math.PI/2;
  floor.receiveShadow=true;
  scene.add(new THREE.HemisphereLight('#d8eee8','#9a7853',1.95));
  const sun=new THREE.DirectionalLight('#ffe3b6',2.48);
  sun.position.set(-3,8,-3.4);
  sun.target.position.set(0,0,0);
  sun.castShadow=true;
  sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-7,right:7,top:5,bottom:-5,near:.5,far:22});
  sun.shadow.bias=-.00018;
  sun.shadow.normalBias=.021;
  scene.add(sun,sun.target);
  const edge=new THREE.DirectionalLight('#c1eee0',.84);
  edge.position.set(4,4,5);
  scene.add(edge);
  const acoustic=new THREE.Group();
  scene.add(acoustic);
  buildInstrument(acoustic);
  const capo=new THREE.Group();
  acoustic.add(capo);
  capo.visible=false;
  const capoFrame=new THREE.MeshStandardMaterial({color:'#393d3c',metalness:.52,roughness:.31});
  const capoPad=new THREE.MeshStandardMaterial({color:'#151817',roughness:.9});
  rod(capo,[0,.333,-.34],[0,.333,.39],.040,capoPad);
  rod(capo,[0,.392,-.34],[0,.392,.39],.041,capoFrame);
  rod(capo,[0,.392,-.34],[0,.118,-.42],.049,capoFrame);
  rod(capo,[0,.118,-.42],[-.11,.055,.07],.049,capoFrame);
  ellipsoid(capo,capoFrame,[0,.155,-.47],[.085,.085,.092]);
  rod(capo,[0,.13,-.47],[.25,-.05,-.56],.052,capoFrame);
  const instrumentModels=new Map([['guitar',{root:acoustic,nutX,fretX,stringZ,contact}]]);
  const hand=createFrettingHand(scene,contact,schedule);

  const badgeInk=new THREE.MeshBasicMaterial({color:'#f5c471'});
  const dots=new THREE.Group();
  scene.add(dots);
  let width=0,height=0, zoom=false, handShown=true, focus=null, entries=[],capoFret=0;
  let instrument='guitar',model=instrumentModels.get(instrument);
  let nextFrame=0;

  function schedule(){
    if(!nextFrame)nextFrame=requestAnimationFrame(draw);
  }

  function draw(time){
    nextFrame=0;
    const viewWidth=container.clientWidth,viewHeight=container.clientHeight;
    if(!viewWidth||!viewHeight)return;
    const pixelRatio=Math.min(1.8,devicePixelRatio||1);
    if(width!==viewWidth||height!==viewHeight||renderer.getPixelRatio()!==pixelRatio){
      width=viewWidth;
      height=viewHeight;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width,height,false);
    }
    const aspect=width/height, small=aspect<1.52;
    const bass=instrument!=='guitar';
    const frets=entries.map(({target})=>target.fret).filter(fret=>fret>0);
    if(capoFret)frets.push(capoFret);
    const shift=frets.length?Math.max(0,fretX(Math.min(...frets))-fretX(4)):0;
    const bassFret=entries[0]?.target.fret??2;
    const target=bass?(zoom?model.fretX(bassFret)+.64:-.78):zoom?-3.03+shift:small?-2.13+shift*.7:-.25;
    const span=bass?(zoom?4.93:small?11.92:13.05):zoom?5.15:small?7.6:12.00;
    const distance=span/(2*Math.tan(camera.fov*Math.PI/360)*aspect);
    camera.aspect=aspect;
    if(bass){
      camera.up.set(0,0,-1);
      camera.position.set(target,.20+distance,0);
    } else {
      camera.up.set(0,1,0);
      camera.position.set(target+(zoom?.30:.46),.20+distance*(zoom?.73:.87),distance*(zoom?.683:.493));
    }
    camera.lookAt(target,.20,0);
    if(bass&&small&&!zoom)camera.rotateZ(.32);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    hand.group.visible=handShown;
    if(!bass&&hand.update(time)&&handShown)schedule();
    renderer.render(scene,camera);

    for(const {node,target:note} of entries){
      const openX=capoFret?fretX(capoFret):nutX;
      const markerX=capoFret?openX+.18+(note.string%3)*.18:openX-.14-(note.string%3)*.40-Math.floor(note.string/3)*.12;
      const point=bass||note.fret>0?model.contact(note.string,note.fret):new THREE.Vector3(markerX,.307,stringZ(note.string,openX));
      point.y+=.085;
      point.project(camera);
      const ambiguous=note.fret>0&&entries.some(({target})=>target.fret===note.fret&&Math.abs(target.string-note.string)===1);
      const offset=ambiguous?(note.string%2===0?-9:9):0;
      node.style.left=((point.x+1)*width/2+offset)+'px';
      node.style.top=((1-point.y)*height/2)+'px';
      node.hidden=Math.abs(point.x)>.98||Math.abs(point.y)>.92;
      node.dataset.active=String(focus===note.string);
    }
  }

  function setShape(targets, showHand, close, pluck, nextInstrument='guitar',nextCapo=0) {
    const changed=nextInstrument!==instrument;
    if(changed){
      if(!instrumentModels.has(nextInstrument))instrumentModels.set(nextInstrument,buildBass(scene,basses[nextInstrument]));
      model.root.visible=false;
      instrument=nextInstrument;
      model=instrumentModels.get(instrument);
      model.root.visible=true;
    }
    const bass=instrument!=='guitar';
    handShown=showHand&&!bass;
    zoom=close;
    focus=pluck;
    const capoChanged=nextCapo!==capoFret;
    capoFret=nextCapo;
    capo.visible=capoFret>0;
    if(capoFret){
      capo.position.x=fretX(capoFret)-.09;
      capo.scale.z=1+(capo.position.x-nutX)*.054;
    }
    const positions=capoFret?targets.map(note=>note.fret>0?{...note,fret:note.fret+capoFret}:note):targets;
    const signature=notes=>notes.map(note=>[note.string,note.fret,note.finger,note.muted].join(':')).join(',');
    if(changed||capoChanged||signature(entries.map(({target})=>target))!==signature(positions)){
      if(!bass)hand.place(positions);
      for(const mesh of [...dots.children]){
        mesh.geometry.dispose();
        dots.remove(mesh);
      }
      entries=positions.map(target=>{
        const node=document.createElement('span');
        node.className='finger-marker';
        node.dataset.kind=bass?'bass-note':target.muted?'mute':target.fret<0?'skip':target.fret===0?'open':'finger';
        node.textContent=target.muted?'M':target.fret<0?'×':target.fret===0?'O':bass?target.fret:target.finger;
        if(target.fret>0){
          const point=model.contact(target.string,target.fret);
          solid(dots,new THREE.SphereGeometry(.033,12,8),badgeInk,point.x,point.y+.011,point.z);
        }
        return {node,target};
      });
      markers.replaceChildren(...entries.map(({node})=>node));
    }
    schedule();
  }
  new ResizeObserver(schedule).observe(container);
  schedule();
  return setShape;
}
