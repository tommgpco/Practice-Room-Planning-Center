import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const up = new THREE.Vector3(0, 1, 0);
const down = new THREE.Vector3(0, -1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const scale = 10.7;
const turn = new THREE.Quaternion().setFromAxisAngle(up, -.42);
const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -.31);
const modelAxes = new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)
);
const orientation = turn.multiply(tilt).multiply(new THREE.Quaternion().setFromRotationMatrix(modelAxes));
const inverseOrientation = orientation.clone().invert();
const curlAngles = [76, 66, 56, 46, 36, 26, 16, 6, 0];

// Each digit has a real knuckle and three fixed-length joints. The pad extends past the tip joint.
function digit(bones, toHandSpace, padDepth) {
  const rest = bones.map(bone => toHandSpace(bone.position));
  const rotation = bones.map(bone => orientation.clone().multiply(bone.quaternion));
  const lengths = rest.slice(1).map((point, i) => point.distanceTo(rest[i]));
  const directions = rest.slice(1).map((point, i) => point.clone().sub(rest[i]).normalize());
  directions.push(directions[2]);
  const pad = scale * padDepth;
  return { bones, rest, rotation, lengths, directions, pad, reach: lengths.reduce((sum, length) => sum + length, pad) };
}

function bendDigit(digit, end, bendUp, degrees) {
  const base = digit.rest[0];
  const [proximal, middle, distal] = digit.lengths;
  const padLength = distal + digit.pad;
  const tip = end.clone();
  const reach = tip.clone().sub(base);
  if (reach.length() > digit.reach - .004) tip.copy(base).add(reach.setLength(digit.reach - .004));

  const acrossStrings = tip.clone().sub(base);
  acrossStrings.y = 0;
  if (acrossStrings.lengthSq() < .00001) acrossStrings.copy(forward);
  acrossStrings.normalize();

  const angle = THREE.MathUtils.degToRad(degrees);
  const lastSegment = acrossStrings.multiplyScalar(Math.cos(angle)).addScaledVector(bendUp, -Math.sin(angle));
  const farJoint = tip.clone().addScaledVector(lastSegment, -padLength);
  const jointDistance = farJoint.distanceTo(base);

  // Intersect the two bone-length circles on the side where the knuckle bends.
  const line = farJoint.clone().sub(base).normalize();
  const direction = bendUp.clone().addScaledVector(line, -bendUp.dot(line)).normalize();
  const distance = THREE.MathUtils.clamp(jointDistance, Math.abs(proximal - middle) + .004, proximal + middle - .004);
  farJoint.copy(base).addScaledVector(line, distance);
  const along = (proximal * proximal + distance * distance - middle * middle) / (2 * distance);
  const highJoint = base.clone().addScaledVector(line, along)
    .addScaledVector(direction, Math.sqrt(Math.max(0, proximal * proximal - along * along)));
  return [base, highJoint, farJoint, farJoint.clone().addScaledVector(lastSegment, distal)];
}

function applyDigit(digit, joints, inverseModel) {
  const direction = new THREE.Vector3();
  const swing = new THREE.Quaternion();
  for (let i = 0; i < joints.length; i++) {
    const segment = Math.min(i, 2);
    direction.subVectors(joints[segment + 1], joints[segment]).normalize();
    swing.setFromUnitVectors(digit.directions[i], direction);
    digit.bones[i].position.copy(joints[i]).applyMatrix4(inverseModel);
    digit.bones[i].quaternion.copy(inverseOrientation).multiply(swing).multiply(digit.rotation[i]);
  }
}

function fretboardClearance(from, to, palm) {
  const edge = -.365;
  const near = from.z + palm.z;
  const far = to.z + palm.z;
  if (near < edge && far < edge) return 0;
  const fromHeight = near < edge ? THREE.MathUtils.lerp(from.y, to.y, (edge - near) / (far - near)) : from.y;
  const toHeight = far < edge ? THREE.MathUtils.lerp(from.y, to.y, (edge - near) / (far - near)) : to.y;
  return Math.max(0, .358 - Math.min(fromHeight, toHeight) - palm.y);
}

function fitDigit(finger, target, palm, fretting) {
  const end = target.clone().sub(palm);
  const direction = end.clone().sub(finger.rest[0]);
  direction.y = 0;
  direction.normalize();
  let best = { cost: Infinity, angle: 56 };
  for (const angle of curlAngles) {
    const joints = bendDigit(finger, end, up, angle);
    const lastBone = joints[3].clone().sub(joints[2]);
    const pad = joints[3].clone().add(lastBone.setLength(finger.pad));
    let cost = (fretting ? 450 : 60) * pad.distanceToSquared(end) + .000002 * (angle - 60) ** 2;
    let previous = null;
    for (let i = 0; i < 3; i++) {
      cost += 70 * fretboardClearance(joints[i], joints[i + 1], palm) ** 2;
      const bone = joints[i + 1].clone().sub(joints[i]);
      const pitch = THREE.MathUtils.radToDeg(Math.atan2(bone.y, bone.dot(direction)));
      if (previous !== null) {
        const flex = previous - pitch;
        const excess = Math.max(0, -6 - flex, flex - (i === 1 ? 110 : 90));
        cost += .000028 * excess ** 2;
      }
      previous = pitch;
    }
    if (cost < best.cost) best = { cost, angle };
  }
  return best;
}

function addSleeve(group, wrist) {
  const arm = new THREE.Vector3(0, -1, 0).applyQuaternion(orientation).negate();
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(.275, .234, 1.38, 28),
    new THREE.MeshStandardMaterial({ color: '#364641', roughness: .95 })
  );
  sleeve.position.copy(wrist).addScaledVector(arm, .84);
  sleeve.quaternion.setFromUnitVectors(up, arm);
  sleeve.scale.x = 1.09;
  sleeve.scale.z = .86;
  sleeve.castShadow = true;
  group.add(sleeve);
}

function tintHand(geometry, fingers) {
  const skin = new THREE.Color('#ba896e');
  const nail = new THREE.Color('#d7af9a');
  const color = new THREE.Color();
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const vertex = new THREE.Vector3(), offset = new THREE.Vector3();
  const patches = fingers.map(finger => {
    const tip = finger[3].position;
    const length = tip.clone().sub(finger[2].position).normalize();
    const top = new THREE.Vector3(-1, 0, 0).addScaledVector(length, length.x).normalize();
    return { tip, length, top, width: new THREE.Vector3().crossVectors(length, top) };
  });
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    let blend = 0;
    for (const patch of patches) {
      offset.subVectors(vertex, patch.tip);
      const oval = ((offset.dot(patch.length) + .002) / .012) ** 2 + (offset.dot(patch.width) / .007) ** 2;
      const dorsal = THREE.MathUtils.smoothstep(offset.dot(patch.top), .003, .007);
      blend = Math.max(blend, THREE.MathUtils.smoothstep(1 - oval, 0, .49) * dorsal);
    }
    color.copy(skin).lerp(nail, blend * .79).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

export function createFrettingHand(scene, contact, redraw) {
  const group = new THREE.Group();
  scene.add(group);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rig;
  let requested = [];
  let current;
  let movement;

  new GLTFLoader().loadAsync(new URL('./vendor/fretting-hand-left.glb', import.meta.url).href).then(({ scene: model }) => {
    let mesh;
    model.traverse(item => { if (item.isSkinnedMesh) mesh = item; });
    const bone = name => mesh.skeleton.getBoneByName(name);
    const fingers = ['index', 'middle', 'ring', 'pinky'].map(name => [
      bone(`${name}-finger-phalanx-proximal`), bone(`${name}-finger-phalanx-intermediate`),
      bone(`${name}-finger-phalanx-distal`), bone(`${name}-finger-tip`)
    ]);
    const center = new THREE.Vector3();
    for (const finger of fingers) center.add(finger[0].position);
    center.divideScalar(fingers.length);
    model.position.copy(center).multiplyScalar(-scale).applyQuaternion(orientation);
    model.quaternion.copy(orientation);
    model.scale.setScalar(scale);
    model.updateMatrix();
    const inverseModel = model.matrix.clone().invert();
    const toHandSpace = point => point.clone().applyMatrix4(model.matrix);
    rig = {
      fingers: fingers.map((joints, i) => digit(joints, toHandSpace, [.0111, .0126, .0116, .0096][i])),
      thumb: digit(['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'].map(bone), toHandSpace, .0099),
      inverseModel
    };
    tintHand(mesh.geometry, fingers);
    mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .81 });
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    group.add(model);
    addSleeve(group, toHandSpace(bone('wrist').position));
    place(requested);
    redraw();
  }).catch(error => console.warn('The fretting hand could not be loaded.', error));

  function shape(targets) {
    const presses = rig.fingers.map((_, i) => targets.find(note => note.fret > 0 && note.finger === i + 1));
    const points = presses.map(press => press && contact(press.string, press.fret));
    let centerX = 0, count = 0, farString = 0;
    let firstFret = Infinity, lastFret = -Infinity;
    for (const [i, point] of points.entries()) {
      if (!point) continue;
      centerX += point.x - rig.fingers[i].rest[0].x;
      farString = Math.max(farString, point.z);
      firstFret = Math.min(firstFret, point.x);
      lastFret = Math.max(lastFret, point.x);
      count++;
    }
    const positionX = count ? centerX / count : -3.60;
    let closest = Infinity;
    let grip;
    // Adjust the palm a little for wider reaches while keeping knuckles clear of the fretboard.
    const wideStretch = lastFret - firstFret > .85;
    const offsets = wideStretch ? [0, -.16, .16, -.24, .24] : [0];
    const depths = wideStretch ? [-.64, -.60, -.56, -.52, -.48, -.44] : [-.64, -.60, -.56, -.52, -.48];
    const heights = wideStretch ? [.045, .08, .115, .15, .185, .22, .255] : [.045, .08, .115, .15, .185];
    const restHeight = .064 + Math.max(0, farString - .18) * .5;
    for (const offset of offsets) {
      for (const height of heights) {
        for (const depth of depths) {
          const palm = new THREE.Vector3(positionX + offset, height, depth);
          const tips = rig.fingers.map((finger, i) => {
            if (points[i]) return points[i].clone().addScaledVector(up, .013);
            const hover = finger.rest[0].clone().add(palm).add(new THREE.Vector3((i - 1.5) * .027, 0, finger.reach * .34));
            hover.y = .455;
            return hover;
          });
          const bends = rig.fingers.map((finger, i) => fitDigit(finger, tips[i], palm, Boolean(points[i])));
          const cost = bends.reduce((sum, bend) => sum + bend.cost, 0) +
            .9 * (height - restHeight) ** 2 + .6 * (depth + .56) ** 2 + .4 * offset ** 2;
          if (cost < closest) {
            closest = cost;
            grip = { palm, tips, angles: bends.map(bend => bend.angle) };
          }
        }
      }
    }
    return grip;
  }

  function drawPose(pose) {
    group.position.copy(pose.palm);
    for (const [i, finger] of rig.fingers.entries()) {
      const tip = pose.tips[i].clone().sub(pose.palm);
      applyDigit(finger, bendDigit(finger, tip, up, pose.angles[i]), rig.inverseModel);
    }
    // The thumb supports the underside of the neck near the index finger.
    const thumb = new THREE.Vector3(-.36, -.257 - pose.palm.y, -.12 - pose.palm.z);
    applyDigit(rig.thumb, bendDigit(rig.thumb, thumb, down, 18), rig.inverseModel);
  }

  function place(targets) {
    requested = targets;
    if (!rig) return;
    const next = shape(targets);
    if (current && !reducedMotion.matches) {
      movement = { from: current, to: next, start: performance.now() };
    } else {
      movement = null;
      current = next;
      drawPose(current);
    }
  }

  function update(time) {
    if (!movement) return false;
    const elapsed = THREE.MathUtils.clamp((time - movement.start) / 245, 0, 1);
    const mix = elapsed * elapsed * (3 - 2 * elapsed);
    const { from, to } = movement;
    current = {
      palm: from.palm.clone().lerp(to.palm, mix),
      tips: from.tips.map((tip, i) => tip.clone().lerp(to.tips[i], mix).addScaledVector(up, .084 * Math.sin(elapsed * Math.PI))),
      angles: from.angles.map((angle, i) => THREE.MathUtils.lerp(angle, to.angles[i], mix))
    };
    drawPose(current);
    if (elapsed < 1) return true;
    movement = null;
    return false;
  }

  return { group, place, update };
}
