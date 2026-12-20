import * as THREE from './vendor/three.module.min.js';

export function paint(draw,width=1024,height=512){
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  draw(canvas.getContext('2d'),width,height);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}

export function solid(parent,geometry,material,x=0,y=0,z=0) {
  const item=new THREE.Mesh(geometry,material);
  item.position.set(x,y,z);
  parent.add(item);
  return item;
}
export function stock(parent,material,x,y,z,width,height,depth){
  return solid(parent,new THREE.BoxGeometry(width,height,depth),material,x,y,z);
}
export function rod(parent,a,b,radius,material,endRadius=radius){
  const first=new THREE.Vector3(...a),last=new THREE.Vector3(...b),dir=last.clone().sub(first);
  const item=solid(parent,new THREE.CylinderGeometry(endRadius,radius,dir.length(),12),material);
  item.position.copy(first).addScaledVector(dir,.5);
  item.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
  return item;
}
export function ellipsoid(parent,material,point,scale){
  const mesh=solid(parent,new THREE.SphereGeometry(1,24,16),material,...point);
  mesh.scale.set(...scale);
  return mesh;
}
export function inset(parent,material,shape,height,bounds){
  const geometry=new THREE.ShapeGeometry(shape,38);
  const [left,right,low,high]=bounds;
  const positions=geometry.attributes.position, uv=geometry.attributes.uv;
  for(let i=0;i<positions.count;i++)uv.setXY(i,(positions.getX(i)-left)/(right-left),(positions.getY(i)-low)/(high-low));
  const mesh=solid(parent,geometry,material,0,height,0);
  mesh.rotation.x=-Math.PI/2;
  mesh.receiveShadow=true;
  return mesh;
}
export function extrude(parent,material,shape,y,depth,rim){
  const geometry=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:true,bevelSize:rim,bevelThickness:rim,bevelSegments:3,curveSegments:24});
  const mesh=solid(parent,geometry,material,0,y,0);
  mesh.rotation.x=-Math.PI/2;
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}
export function polygon(points){
  const shape=new THREE.Shape();
  shape.moveTo(...points[0]);
  for(const point of points.slice(1))shape.lineTo(...point);
  shape.closePath();
  return shape;
}
