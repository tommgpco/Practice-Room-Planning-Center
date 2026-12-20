import * as THREE from './vendor/three.module.min.js';
import { solid,rod } from './instrument-mesh.js';

function tube(parent,material,radius,points){
  const path=new THREE.CatmullRomCurve3(points.map(point=>new THREE.Vector3(...point)));
  return solid(parent,new THREE.TubeGeometry(path,points.length*9,radius,16),material);
}

function trumpet(scene){
  const brass=new THREE.MeshStandardMaterial({color:'#d99c33',metalness:.7,roughness:.27});
  const trim=new THREE.MeshStandardMaterial({color:'#eab354',metalness:.59,roughness:.25});
  const silver=new THREE.MeshStandardMaterial({color:'#d2d2ca',metalness:.69,roughness:.24});
  const pearl=new THREE.MeshStandardMaterial({color:'#f8efdb',metalness:.28,roughness:.23});
  const pressed=new THREE.MeshStandardMaterial({color:'#2f8450',emissive:'#1c5730',emissiveIntensity:.30,roughness:.48});
  const bellWall=new THREE.MeshStandardMaterial({color:'#bc812a',metalness:.60,roughness:.23,side:THREE.DoubleSide});

  tube(scene,brass,.120,[[-4.26,.68,.38],[-1,.68,.38],[1.9,.68,.38],[2.37,.42,.38],[2.43,-.16,.38],[2.12,-.44,.38],[.03,-.46,.38]]);
  tube(scene,brass,.154,[[-.04,-.47,.27],[-2.40,-.47,.27],[-2.81,-.32,.27],[-2.92,.11,.22],[-2.84,.38,.04],[-2.45,.44,-.15],[1.30,.44,-.15]]);
  rod(scene,[-4.90,.68,.38],[-4.26,.68,.38],.101,silver,.119);
  rod(scene,[-5.02,.68,.38],[-4.86,.68,.38],.180,silver,.149);
  rod(scene,[-4.40,.68,.38],[-4.23,.68,.38],.154,trim);
  rod(scene,[1.16,.68,.38],[1.47,.68,.38],.142,trim);
  rod(scene,[.94,-.45,.38],[1.25,-.45,.38],.145,trim);

  const profile=[[.145,0],[.162,.51],[.19,1.06],[.246,1.63],[.33,2.17],[.458,2.63],[.66,2.98],[.91,3.20],[1.04,3.26]];
  solid(scene,new THREE.LatheGeometry(profile.map(([radius,x])=>new THREE.Vector2(radius,x)),56),bellWall,1.12,.44,-.15).rotation.z=-Math.PI/2;
  solid(scene,new THREE.TorusGeometry(1.037,.040,12,56),trim,4.381,.44,-.15).rotation.y=Math.PI/2;
  rod(scene,[2.66,.43,-.15],[2.76,.43,-.15],.264,trim,.280);

  const buttons=[-.84,-.13,.58].map((x,index)=>{
    rod(scene,[x,-.62,.04],[x,.64,.04],.221,brass);
    rod(scene,[x,.63,.04],[x,.80,.04],.245,trim);
    rod(scene,[x,-.80,.04],[x,-.59,.04],.240,trim);
    rod(scene,[x-.23,.56,.04],[x+.23,.56,.04],.055,trim);
    const offsets=[.33,.25,.35],depth=offsets[index];
    tube(scene,brass,.100,[[x-.13,-.21,.1],[x-.13,-.48,depth],[x-.14,-1.22,depth],[x,-1.39,depth],[x+.14,-1.22,depth],[x+.14,-.63,depth],[x+.13,-.37,.1]]);
    const button=new THREE.Group();
    button.position.set(x,.83,.04);
    rod(button,[0,-.08,0],[0,.38,0],.071,silver);
    const rim=rod(button,[0,.34,0],[0,.42,0],.191,silver);
    const cap=rod(button,[0,.42,0],[0,.461,0],.162,pearl);
    scene.add(button);
    return {button,rim,cap};
  });
  rod(scene,[.32,.68,.38],[.32,.44,-.15],.045,trim);
  rod(scene,[-2.12,-.43,.27],[-2.12,.44,-.15],.045,trim);
  return valves=>{
    buttons.forEach(({button,rim,cap},index)=>{
      const active=valves.includes(index+1);
      button.position.y=active?.66:.83;
      rim.material=active?pressed:silver;
      cap.material=active?pressed:pearl;
    });
  };
}

export function createTrumpetView(container){
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.domElement.setAttribute('aria-hidden','true');
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.39;
  container.prepend(renderer.domElement);

  const scene=new THREE.Scene();
  scene.background=new THREE.Color('#1c3e37');
  const camera=new THREE.PerspectiveCamera(36,1,.1,65);
  scene.add(new THREE.HemisphereLight('#fff8df','#a28358',2.15));
  for(const [color,power,position] of [
    ['#fff1d7',3.35,[-3,7,5]],['#b4e8d6',1.8,[2,5,-4]],['#fff9e8',1.03,[4,-2,4]]
  ]){
    const light=new THREE.DirectionalLight(color,power);
    light.position.set(...position);
    scene.add(light);
  }
  const pressValves=trumpet(scene);
  let frame=0;
  function schedule(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const {clientWidth:width,clientHeight:height}=container;
      if(!width||!height)return;
      const aspect=width/height;
      renderer.setPixelRatio(Math.min(1.8,devicePixelRatio||1));
      renderer.setSize(width,height,false);
      camera.aspect=aspect;
      const distance=11.6/(2*Math.tan(camera.fov*Math.PI/360)*aspect);
      camera.position.set(distance*.14,distance*.28,distance*.95);
      camera.lookAt(-.26,0,0);
      camera.updateProjectionMatrix();
      renderer.render(scene,camera);
    });
  }
  new ResizeObserver(schedule).observe(container);
  schedule();
  return valves=>{
    pressValves(valves);
    schedule();
  };
}
