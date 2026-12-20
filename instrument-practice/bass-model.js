import * as THREE from './vendor/three.module.min.js';
import { paint,solid,stock,rod,ellipsoid,inset,extrude,polygon } from './instrument-mesh.js';

const nutX=-4.63,saddleX=3.49,scaleLength=saddleX-nutX;
const bodyTop=.118,stringHeight=.279;
const fretX=fret=>nutX+scaleLength*(1-2**(-fret/12));
const material=(color,roughness,props={})=>new THREE.MeshStandardMaterial({color,roughness,...props});

function bodyOutline(jazz) {
  const outline=new THREE.Shape();
  outline.moveTo(1.43,.40);
  const curves=jazz?[
    [1.00,.35,.91,.63,.66,1.17], [.57,1.42,.38,1.53,.25,1.45],
    [.09,1.69,.47,1.80,.82,1.69], [1.31,1.53,1.60,1.20,2.22,1.19],
    [2.76,1.17,3.07,1.64,3.69,1.66], [4.50,1.70,5.02,1.19,5.12,.49],
    [5.25,-.28,5.16,-1.10,4.58,-1.49], [4.02,-1.85,3.29,-1.61,2.66,-1.37],
    [2.16,-1.16,1.85,-1.20,1.48,-1.41], [1.06,-1.62,.83,-1.30,1.10,-1.03],
    [1.36,-.81,1.65,-.52,1.38,-.40]
  ]:[
    [1.03,.31,.83,.55,.63,.86], [.46,1.12,.31,1.23,.18,1.25],
    [.01,1.36,.13,1.55,.41,1.48], [.95,1.36,1.11,1.14,1.55,1.05],
    [2.16,.89,2.71,1.38,3.38,1.43], [4.30,1.55,4.90,1.11,5.02,.44],
    [5.21,-.31,4.97,-1.07,4.40,-1.38], [3.69,-1.58,3.08,-1.38,2.46,-1.19],
    [1.91,-1.02,1.71,-1.16,1.42,-1.27], [1.15,-1.38,.97,-1.23,1.17,-1.05],
    [1.48,-.77,1.65,-.50,1.38,-.40]
  ];
  for(const curve of curves)outline.bezierCurveTo(...curve);
  outline.closePath();
  return outline;
}

function burstFinish(outline,bounds,jazz) {
  const [left,right,low,high]=bounds;
  return paint((ctx,w,h)=>{
    const center=ctx.createRadialGradient(w*.61,h*.50,8,w*.61,h*.50,w*.71);
    const shades=jazz?['#df9b46','#b76027','#762421']:['#ffd15a','#e88725','#a34018'];
    for(const [index,color] of shades.entries())center.addColorStop(index/(shades.length-1),color);
    ctx.fillStyle=center;
    ctx.fillRect(0,0,w,h);

    // A straight alder grain and a figured maple grain read differently under the stage lights.
    for(let index=0;index<410;index++){
      const y=((index*8791)%811)/811*h,depth=index%9;
      const wave=jazz?depth*.34:depth*3.5;
      ctx.strokeStyle=index%3?(jazz?'#67351922':'#88371443'):(jazz?'#ffdc8a27':'#fff5be51');
      ctx.lineWidth=.35+depth*.14;
      ctx.beginPath();
      ctx.moveTo(0,y);
      ctx.bezierCurveTo(w*.24,y+wave,w*.39,y-wave,w*.58,y+wave*.3);
      ctx.bezierCurveTo(w*.73,y+wave*1.5,w*.86,y-wave*.35,w,y+wave*.44);
      ctx.stroke();
    }
    const edge=new Path2D();
    for(const [i,point] of outline.getPoints(36).entries()){
      const x=(point.x-left)/(right-left)*w,y=(high-point.y)/(high-low)*h;
      if(i===0)edge.moveTo(x,y);
      else edge.lineTo(x,y);
    }
    edge.closePath();
    ctx.lineJoin='round';
    ctx.filter='blur(24px)';
    ctx.lineWidth=h*(jazz ? .47 : .39);
    ctx.strokeStyle=jazz?'#8c301c':'#8b3519';
    ctx.stroke(edge);
    ctx.filter='blur(13px)';
    ctx.lineWidth=h*(jazz ? .21 : .17);
    ctx.strokeStyle=jazz?'#141318':'#100f13';
    ctx.stroke(edge);
  },1024,672);
}

function addJazzTrim(root,chrome,black,pearl) {
  const guard=new THREE.Shape();
  guard.moveTo(.99,-1.22);
  guard.bezierCurveTo(1.08,-.80,1.50,-.63,1.42,-.37);
  guard.bezierCurveTo(1.32,-.20,1.36,.29,1.68,.42);
  guard.bezierCurveTo(1.92,.46,2.02,.58,2.40,.68);
  guard.bezierCurveTo(2.82,.79,2.93,.45,2.94,.17);
  guard.bezierCurveTo(2.98,-.32,2.98,-.54,3.05,-.80);
  guard.bezierCurveTo(2.81,-.96,2.26,-1.02,1.85,-1.15);
  guard.bezierCurveTo(1.43,-1.30,1.03,-1.48,.99,-1.22);
  guard.closePath();
  extrude(root,black,guard,bodyTop,.018,.009);
  inset(root,pearl,guard,bodyTop+.028,[.97,3.06,-1.5,.82]);

  const plate=new THREE.Shape();
  plate.moveTo(2.87,-.60);
  plate.bezierCurveTo(3.08,-.62,3.40,-.82,3.93,-1.04);
  plate.bezierCurveTo(4.49,-1.29,4.51,-1.47,4.25,-1.47);
  plate.bezierCurveTo(3.94,-1.45,3.42,-1.34,3.00,-1.17);
  plate.bezierCurveTo(2.84,-1.02,2.82,-.76,2.87,-.60);
  plate.closePath();
  extrude(root,chrome,plate,bodyTop+.010,.029,.016);
  for(const [x,z] of [[1.17,1.23],[1.63,.42],[1.90,1.07],[2.38,-.57],[2.74,-.46],[2.92,.46],[2.99,1.07],[4.24,1.40]]){
    solid(root,new THREE.CylinderGeometry(.030,.033,.014,12),chrome,x,bodyTop+.054,z);
  }
}

function headOutline(jazz) {
  const head=new THREE.Shape();
  head.moveTo(nutX+.03,-.27);
  if(jazz){
    head.bezierCurveTo(-4.97,-.28,-5.26,-.17,-5.51,-.24);
    head.bezierCurveTo(-5.85,-.27,-5.99,-.68,-6.42,-.61);
    head.bezierCurveTo(-6.83,-.56,-6.92,-.13,-6.70,.14);
    head.bezierCurveTo(-6.43,.47,-5.08,.43,-4.83,.42);
  }else{
    head.bezierCurveTo(-4.95,-.35,-5.42,-.31,-5.66,-.23);
    head.bezierCurveTo(-5.95,-.19,-6.34,-.40,-6.52,-.28);
    head.bezierCurveTo(-6.78,-.07,-6.46,.18,-6.11,.29);
    head.bezierCurveTo(-5.67,.43,-5.05,.47,-4.85,.43);
  }
  head.lineTo(nutX+.03,.27);
  head.closePath();
  return head;
}

export function buildBass(scene,instrument) {
  const root=new THREE.Group();
  // In the player's view, the lowest string is at the near edge of the fretboard.
  root.scale.z=-1;
  scene.add(root);
  const count=instrument.strings.length,jazz=count===5;
  const stringZ=(index,x)=>(index-(count-1)/2)*((jazz ? .121 : .133)+(x-nutX)/scaleLength*.084);
  const halfWidth=x=>stringZ(count-1,x)+.069;
  const contact=(string,fret)=>{
    const x=fret>0?THREE.MathUtils.lerp(fretX(fret-1),fretX(fret),.76):nutX-.15;
    return root.localToWorld(new THREE.Vector3(x,stringHeight,stringZ(string,Math.max(x,nutX))));
  };

  const black=material('#1d1c21',.36);
  const chrome=material('#c4c6c6',.24,{metalness:.58});
  const hardware=jazz?chrome:material('#24262a',.29,{metalness:.42});
  const strings=material('#d2c9b6',.35,{metalness:.55});
  const maple=material('#bc8751',.45);
  const fretboard=material(jazz?'#392721':'#d6a463',.59);
  const pearl=material('#eee3ca',.34);
  const inlays=jazz?pearl:material('#2c211a',.62);

  const outline=bodyOutline(jazz),bounds=[0,5.30,-1.73,1.79];
  const lacquer=material('#ffffff',.31,{map:burstFinish(outline,bounds,jazz)});
  extrude(root,material(jazz?'#251517':'#211c21',.31),outline,jazz ? -.42 : -.335,jazz ? .485 : .40,.05);
  inset(root,lacquer,outline,bodyTop,bounds);
  if(jazz)addJazzTrim(root,chrome,black,material('#e4dfc8',.39));

  const lastFret=instrument.frets,boardEnd=fretX(lastFret)+.14;
  const board=polygon([[nutX-.045,-halfWidth(nutX)],[boardEnd,-halfWidth(boardEnd)],[boardEnd,halfWidth(boardEnd)],[nutX-.045,halfWidth(nutX)]]);
  extrude(root,maple,board,-.16,.337,.033);
  ellipsoid(root,maple,[boardEnd-.05,-.054,0],[.70,.17,halfWidth(boardEnd)]);
  extrude(root,fretboard,board,.199,.034,.011);
  stock(root,pearl,nutX,.242,0,.054,.061,halfWidth(nutX)*2);
  for(let fret=1;fret<=lastFret;fret++){
    const x=fretX(fret),width=halfWidth(x)-.013;
    rod(root,[x,.249,-width],[x,.249,width],.013,chrome);
    if([3,5,7,9,12,15,17,19,21].includes(fret)){
      for(const z of fret===12?[-width*.48,width*.48]:[0]){
        const dotX=(x+fretX(fret-1))*.5;
        ellipsoid(root,inlays,[dotX,.245,z],[.040,.006,.040]);
      }
    }
  }

  for(const x of [2.06,2.88]){
    const half=stringZ(count-1,x)+.081;
    stock(root,black,x,.171,0,.218,.094,half*2);
    for(let i=0;i<count;i++){
      for(const offset of [-.039,.039])
        solid(root,new THREE.CylinderGeometry(.022,.022,.010,12),chrome,x,.221,stringZ(i,x)+offset);
    }
  }

  const bridgeWidth=(stringZ(count-1,saddleX)+.113)*2;
  stock(root,hardware,3.62,.163,0,.54,.083,bridgeWidth);
  stock(root,hardware,3.86,.206,0,.070,.098,bridgeWidth);
  const knobs=jazz?[[3.04,.83],[3.42,1.03],[3.82,1.23]]:[[3.18,.83],[3.66,1.04],[4.14,.83]];
  for(const [x,z] of knobs){
    const y=jazz ? .212 : .167;
    solid(root,new THREE.CylinderGeometry(.090,.110,.094,24),black,x,y,z);
    if(jazz)stock(root,pearl,x-.040,y+.048,z,.061,.007,.018);
  }
  if(jazz){
    solid(root,new THREE.CylinderGeometry(.069,.072,.022,18),chrome,4.14,.182,1.37);
    solid(root,new THREE.CylinderGeometry(.038,.038,.025,18),black,4.14,.187,1.37);
  }

  const head=headOutline(jazz);
  extrude(root,jazz?maple:black,head,-.11,.25,.027);
  if(!jazz)inset(root,material('#11121a',.76),head,.170,[-6.8,-4.6,-.52,.52]);
  const fourStringTuners=[[-4.99,-.29],[-5.49,-.27],[-5.78,.23],[-5.18,.31]];
  for(let i=0;i<count;i++){
    const [x,z]=jazz?[-4.96-i*.366,-.29-i*.012]:fourStringTuners[i];
    const side=Math.sign(z);
    const tuningMaterial=jazz?chrome:hardware;
    solid(root,new THREE.CylinderGeometry(.080,.082,.041,20),tuningMaterial,x,.181,z);
    solid(root,new THREE.CylinderGeometry(.037,.039,.087,14),tuningMaterial,x,.214,z);
    rod(root,[x,.092,z],[x,.088,z+side*.23],.035,tuningMaterial);
    ellipsoid(root,tuningMaterial,[x,.088,z+side*.257],jazz?[.122,.037,.076]:[.084,.039,.065]);

    const gauge=(jazz?[.020,.017,.014,.011,.009]:[.017,.014,.011,.009])[i];
    const nut=[nutX,stringHeight,stringZ(i,nutX)],saddle=[saddleX,stringHeight,stringZ(i,saddleX)];
    rod(root,[x,.245,z],nut,gauge,strings);
    rod(root,nut,saddle,gauge,strings);
    const saddleZ=stringZ(i,saddleX);
    rod(root,[saddleX,.236,saddleZ-.055],[saddleX,.236,saddleZ+.055],.045,hardware);
    rod(root,saddle,[3.83,.248,saddleZ],gauge,strings);
  }

  return {root,nutX,fretX,stringZ,contact};
}
