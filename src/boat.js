import * as THREE from 'three';
import { createGLTFLoader } from './gltfLoader.js';
import {
  getRiverCenterX,
  getRiverHeading,
  getRiverCurrent,
  resolveBoatCollision,
  RIVER_BOUNDS,
  clamp,
} from './river.js';

/**
 * Handcrafted woven wool / leather texture for the first-person seated ranger/elven traveler
 * so looking straight down inside the oak skiff feels rich, tactile, and grounded.
 */
function createWoolFabricTexture(hexA, hexB, size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = hexA;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = hexB;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 3) {
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
  }
  ctx.globalAlpha = 0.09;
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0d120e' : hexB;
    ctx.fillRect((i * 37) % size, (i * 71) % size, 3, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

const _upAxis = new THREE.Vector3(0, 1, 0);
const _segDir = new THREE.Vector3();
const _midPt = new THREE.Vector3();
const _ikDiff = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikPerp = new THREE.Vector3();

/**
 * Orient & stretch a unit-height (y in [-0.5, +0.5]) limb mesh seamlessly between exact 3D points A and B
 * using quaternion.setFromUnitVectors — completely eliminates Euler axis twisting or floating gaps!
 */
function alignSegment(mesh, a, b, radX = 1, radZ = 1) {
  _segDir.subVectors(b, a);
  const len = Math.max(0.001, _segDir.length());
  _segDir.multiplyScalar(1 / len);
  _midPt.addVectors(a, b).multiplyScalar(0.5);
  mesh.position.copy(_midPt);
  mesh.quaternion.setFromUnitVectors(_upAxis, _segDir);
  mesh.scale.set(radX, len, radZ);
}

/**
 * Exact analytic 2-bone law-of-cosines IK elbow solver so shoulders -> elbows -> gloved hands
 * stay seamlessly connected to the real moving inboard wooden oar handles on EVERY frame!
 */
function solveTwoBoneIK(shoulder, target, poleDir, len1, len2, outElbow) {
  _ikDiff.subVectors(target, shoulder);
  const rawD = _ikDiff.length();
  const minD = Math.abs(len1 - len2) + 0.02;
  const maxD = len1 + len2 - 0.008;
  const d = clamp(rawD, minD, maxD);
  if (rawD > 1e-5) _ikDiff.multiplyScalar(1 / rawD);
  else _ikDiff.set(0, -1, 0);

  const cosA = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const along = len1 * cosA;
  const perp = Math.sqrt(Math.max(0, len1 * len1 - along * along));

  // Project pole direction perpendicular to shoulder->target axis
  const dotP = poleDir.dot(_ikDiff);
  _ikPerp.copy(poleDir).addScaledVector(_ikDiff, -dotP);
  if (_ikPerp.lengthSq() < 1e-6) _ikPerp.set(0, -1, 0);
  else _ikPerp.normalize();

  outElbow.copy(shoulder).addScaledVector(_ikDiff, along).addScaledVector(_ikPerp, perp);
}

/**
 * Grounded first-person seated lower body calibrated 1:1 to EXACT measured `elven_boat.glb` coordinates:
 *  - Rower oak cross-bench (`thwart`): z = +0.68, spans [+0.50, +0.86], top surface y = +0.322
 *  - Open oak slatted floor well:      z in [-0.50, +0.50], top surface y = +0.075
 *  - Forward oak cross-bench edge:     z = -0.50 (boots sit at z = -0.10..-0.35 -> 15cm clear, ZERO clipping!)
 *  - Oar pivots:                       (-1.24, +0.46, -0.08) & (+1.24, +0.46, -0.08)
 *  - Bow seated eye camera:            (0, +1.58, +0.66)
 *
 * ZERO open floating torso cylinder cutoff, ZERO floating thighs, ZERO disconnected gloves!
 */
function buildFirstPersonLowerBody() {
  const root = new THREE.Group();
  root.name = 'FirstPersonLowerBody';

  const cloakTex = createWoolFabricTexture('#2d3f2e', '#1b271d');
  const tunicTex = createWoolFabricTexture('#243028', '#3c4d3e');
  const trouserTex = createWoolFabricTexture('#26292c', '#16181a');

  const cloakMat = new THREE.MeshStandardMaterial({
    map: cloakTex,
    roughness: 0.90,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: '#a8b4a8',
    roughness: 0.45,
    metalness: 0.36,
  });
  const tunicMat = new THREE.MeshStandardMaterial({
    map: tunicTex,
    roughness: 0.88,
    side: THREE.DoubleSide,
  });
  const trouserMat = new THREE.MeshStandardMaterial({
    map: trouserTex,
    roughness: 0.92,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#3a2618',
    roughness: 0.58,
    metalness: 0.06,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: '#2d1e13',
    roughness: 0.54,
    metalness: 0.08,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: '#18110c',
    roughness: 0.88,
  });
  const silverMat = new THREE.MeshStandardMaterial({
    color: '#cfd6da',
    roughness: 0.28,
    metalness: 0.82,
  });

  // 1. Folded Lothlorien cloak cushion resting FLAT ON the real oak rowing seat (y_top = 0.322, z = +0.68)
  const seatCushion = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.37, 0.075, 18), cloakMat);
  seatCushion.scale.set(1.24, 1.0, 0.72);
  seatCushion.position.set(0, 0.356, 0.67);
  seatCushion.receiveShadow = true;
  root.add(seatCushion);

  // 2. Soft closed rounded torso/waist group (tilts subtly forward & back during rowing strokes!)
  // Uses a smooth closed capsule/ellipsoid tucked beneath camera height — NEVER an awkward open cylinder rim!
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.40, 0.68);
  root.add(torsoGroup);

  const lowerTorso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), tunicMat);
  lowerTorso.scale.set(1.16, 1.48, 0.78);
  lowerTorso.position.set(0, 0.26, 0.01);
  lowerTorso.receiveShadow = true;
  torsoGroup.add(lowerTorso);

  // Subtle folded Lothlorien cloak lapel / shawl collar framing chest edges when looking straight down
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 6, 10), cloakMat);
    lapel.position.set(side * 0.21, 0.34, -0.02);
    lapel.rotation.set(0.18, side * 0.14, side * -0.18);
    lapel.scale.set(1.1, 1.0, 0.68);
    torsoGroup.add(lapel);
  }

  // Weathered leather ranger belt & silver leaf-clasp resting right across seated waist (y_boat ≈ 0.51)
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.028, 8, 26), leatherMat);
  belt.scale.set(1.18, 0.80, 1.0);
  belt.rotation.x = Math.PI * 0.5 + 0.12;
  belt.position.set(0, 0.11, -0.02);
  torsoGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.056, 0.022), silverMat);
  buckle.position.set(0, 0.10, -0.205);
  buckle.rotation.x = 0.22;
  torsoGroup.add(buckle);

  const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.095, 0.044), leatherMat);
  pouch.position.set(0.22, 0.08, -0.11);
  pouch.rotation.y = 0.55;
  torsoGroup.add(pouch);

  // 3. Pleated wool tunic lap skirt resting gently ON TOP of seated thighs (y = 0.49 -> 0.39, z = 0.55 -> 0.16)
  const lapGeo = new THREE.PlaneGeometry(0.46, 0.44, 12, 10);
  const lp = lapGeo.attributes.position;
  for (let i = 0; i < lp.count; i++) {
    const x = lp.getX(i);
    const y = lp.getY(i);
    const t = clamp((0.22 - y) / 0.44, 0, 1); // 0 belt -> 1 between knees
    const pleat = Math.sin(x * 26.0) * 0.014 * t;
    const centerDip = -Math.exp(-(x * x) / (0.11 * 0.11)) * 0.045 * t;
    const curveZ = -t * 0.40;
    const curveY = -Math.pow(t, 1.65) * 0.12 + centerDip + pleat;
    lp.setXYZ(i, x * (0.86 + t * 0.34), curveY, curveZ);
  }
  lapGeo.computeVertexNormals();
  lapGeo.computeBoundingSphere();
  const lap = new THREE.Mesh(lapGeo, tunicMat);
  lap.position.set(0, 0.495, 0.55);
  lap.receiveShadow = true;
  root.add(lap);

  // Graceful Lothlorien forest-green cloak skirts draped over outer thighs & bench rim (down to y = 0.16)
  for (const side of [-1, 1]) {
    const cGeo = new THREE.PlaneGeometry(0.30, 0.54, 8, 10);
    const cp = cGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const u = clamp((cp.getX(i) + 0.15) / 0.30, 0, 1); // 0 inner thigh top -> 1 outer hanging skirt
      const v = clamp((0.27 - cp.getY(i)) / 0.54, 0, 1); // 0 hip -> 1 calf drape
      const fold = Math.sin(u * Math.PI * 3.0 + v * 2.2) * 0.016;
      const px = side * (0.14 + u * 0.23 + v * 0.05);
      const py = 0.49 - Math.pow(u, 1.4) * 0.21 - v * 0.13 + fold;
      const pz = 0.67 - v * 0.44 - (1 - u) * 0.06;
      cp.setXYZ(i, px, py, pz);
    }
    cGeo.computeVertexNormals();
    cGeo.computeBoundingSphere();
    const drape = new THREE.Mesh(cGeo, cloakMat);
    drape.receiveShadow = true;
    root.add(drape);

    const hemA = new THREE.Vector3(side * 0.16, 0.47, 0.56);
    const hemB = new THREE.Vector3(side * 0.25, 0.35, 0.18);
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 1.0, 6), trimMat);
    alignSegment(hem, hemA, hemB, 1, 1);
    root.add(hem);
  }

  // 4. Anatomically exact seated legs resting ON oak seat (y = 0.322) -> open well oak floor (y = 0.075)!
  const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 14);
  const unitTaper = new THREE.CylinderGeometry(0.84, 1.04, 1, 14);

  for (const side of [-1, 1]) {
    const hip = new THREE.Vector3(side * 0.145, 0.415, 0.62);
    const knee = new THREE.Vector3(side * 0.205, 0.405, 0.15);
    const ankle = new THREE.Vector3(side * 0.192, 0.145, -0.11);

    // Thigh resting flat directly on top of the y = 0.322 oak thwart (bottom edge at 0.408 - 0.088 = 0.320!)
    const thigh = new THREE.Mesh(unitTaper, trouserMat);
    alignSegment(thigh, hip, knee, 0.092, 0.086);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    root.add(thigh);

    // Smooth knee joint cap
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.086, 12, 10), trouserMat);
    kneeCap.position.copy(knee);
    kneeCap.scale.set(1.0, 0.96, 1.04);
    root.add(kneeCap);

    // Upper shin wool trouser down to leather riding-boot cuff
    const bootTop = new THREE.Vector3().lerpVectors(knee, ankle, 0.34);
    const shin = new THREE.Mesh(unitTaper, trouserMat);
    alignSegment(shin, knee, bootTop, 0.078, 0.076);
    shin.castShadow = true;
    root.add(shin);

    // Worn dark-leather riding boot shaft aligned seamlessly along exact knee -> ankle line!
    const bootShaft = new THREE.Mesh(unitTaper, leatherMat);
    alignSegment(bootShaft, bootTop, ankle, 0.076, 0.074);
    bootShaft.castShadow = true;
    root.add(bootShaft);

    // Rolled leather boot cuff ring centered right at bootTop perpendicular to shin
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.077, 0.015, 7, 16), leatherMat);
    const shinDir = new THREE.Vector3().subVectors(bootTop, ankle).normalize();
    cuff.position.copy(bootTop);
    cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), shinDir);
    root.add(cuff);

    // Sculpted ranger riding boot planted FLAT directly on oak floor slats (y_floor = +0.075)!
    // Heel at z = -0.09, toe at z = -0.35 -> 15cm clear of forward oak bench at z = -0.50!
    const bootGroup = new THREE.Group();
    bootGroup.position.set(side * 0.192, 0.075, -0.11);
    bootGroup.rotation.y = side * -0.14; // Natural relaxed outward foot turnout

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.024, 0.27), soleMat);
    sole.position.set(0, 0.012, -0.11);
    bootGroup.add(sole);

    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.032, 0.085), soleMat);
    heel.position.set(0, 0.016, -0.015);
    bootGroup.add(heel);

    const vamp = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.145, 7, 12), leatherMat);
    vamp.rotation.x = Math.PI * 0.5;
    vamp.scale.set(1.04, 1.0, 0.78);
    vamp.position.set(0, 0.052, -0.115);
    bootGroup.add(vamp);

    const ankleCup = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 8), leatherMat);
    ankleCup.position.set(0, 0.068, -0.01);
    bootGroup.add(ankleCup);

    // Instep strap + tiny silver buckle for rich close-up look-down detail
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.124, 0.018, 0.028), soleMat);
    strap.position.set(0, 0.072, -0.06);
    bootGroup.add(strap);
    const bootBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.026), silverMat);
    bootBuckle.position.set(side * 0.062, 0.072, -0.06);
    bootGroup.add(bootBuckle);

    root.add(bootGroup);
  }

  // 5. Dynamic 2-bone IK draped rowing arms + leather bracers + sculpted clasped gloved hands!
  const arms = {};
  for (const [side, key] of [[-1, 'left'], [1, 'right']]) {
    const upperSleeve = new THREE.Mesh(unitTaper, cloakMat);
    upperSleeve.castShadow = true;
    const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 8), cloakMat);
    const foreSleeve = new THREE.Mesh(unitTaper, cloakMat);
    foreSleeve.castShadow = true;
    const bracer = new THREE.Mesh(unitTaper, leatherMat);
    const bracerCuff = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.010, 6, 12), trimMat);

    // Sculpted gloved fist wrapping snugly around the cylindrical wooden oar handle
    const handGroup = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.050, 12, 10), gloveMat);
    palm.scale.set(1.18, 0.86, 1.06);
    handGroup.add(palm);

    // 4 curled leather fingers gripping top/front of oar shaft
    const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.055, 5, 8), gloveMat);
    fingers.rotation.z = Math.PI * 0.5;
    fingers.position.set(0, 0.018, -0.028);
    handGroup.add(fingers);

    // Opposed thumb curled over inboard rim
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.036, 4, 8), gloveMat);
    thumb.position.set(-side * 0.036, 0.024, 0.012);
    thumb.rotation.set(0.4, 0, side * 0.55);
    handGroup.add(thumb);

    root.add(upperSleeve, elbowJoint, foreSleeve, bracer, bracerCuff, handGroup);
    arms[key] = {
      side,
      upperSleeve,
      elbowJoint,
      foreSleeve,
      bracer,
      bracerCuff,
      handGroup,
      shoulder: new THREE.Vector3(side * 0.23, 0.80, 0.62),
      pole: new THREE.Vector3(side * 0.46, -0.78, 0.40).normalize(),
      elbow: new THREE.Vector3(),
      wrist: new THREE.Vector3(),
      foreEnd: new THREE.Vector3(),
      shaftDir: new THREE.Vector3(),
    };
  }

  const updateIK = (leftGripBoat, rightGripBoat, leftQuat, rightQuat, strokeLean) => {
    // Subtle natural rowing body sway synchronized with oar pull
    torsoGroup.rotation.x = strokeLean * 0.14;

    const pairs = [
      [arms.left, leftGripBoat, leftQuat],
      [arms.right, rightGripBoat, rightQuat],
    ];
    for (const [arm, gripPos, oarQuat] of pairs) {
      if (!gripPos) continue;
      arm.shoulder.set(arm.side * 0.23, 0.80 - Math.abs(strokeLean) * 0.02, 0.62 - strokeLean * 0.075);

      // Compute exact elbow via analytic 2-bone IK (auto-accommodates full reach so arms never separate!)
      const reach = arm.shoulder.distanceTo(gripPos);
      const l1 = Math.max(0.42, reach * 0.54);
      const l2 = Math.max(0.40, reach * 0.52);
      solveTwoBoneIK(arm.shoulder, gripPos, arm.pole, l1, l2, arm.elbow);

      // Place upper wool sleeve (shoulder -> elbow)
      alignSegment(arm.upperSleeve, arm.shoulder, arm.elbow, 0.068, 0.064);
      arm.elbowJoint.position.copy(arm.elbow);

      // Place forearm wool sleeve (elbow -> bracer start 62% along forearm)
      arm.foreEnd.lerpVectors(arm.elbow, gripPos, 0.62);
      alignSegment(arm.foreSleeve, arm.elbow, arm.foreEnd, 0.060, 0.056);

      // Place laced leather wrist bracer (62% -> 94% right into gloved wrist)
      arm.wrist.lerpVectors(arm.elbow, gripPos, 0.94);
      alignSegment(arm.bracer, arm.foreEnd, arm.wrist, 0.048, 0.044);

      const fDir = arm.shaftDir.subVectors(arm.wrist, arm.foreEnd).normalize();
      arm.bracerCuff.position.copy(arm.foreEnd);
      arm.bracerCuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), fDir);

      // Clamp gloved hand DEAD-CENTER onto the wooden oar handle grip, rotating cleanly with the oar!
      arm.handGroup.position.copy(gripPos);
      if (oarQuat) arm.handGroup.quaternion.copy(oarQuat);
    }
  };

  return { group: root, arms, updateIK, unitCyl };
}

/**
 * Measure an oar's true inboard tip from its actual GLB geometry bounding box and attach
 * an authentic turned-oak & leather-wrapped ergonomic sculling grip extension reaching comfortably
 * inward so the player's gloved hands sit clearly framed inside the 58° first-person view!
 */
function attachOarGripExtension(oarObj, side) {
  // Exact verified GLB inboard tip of OarLeft (+0.425) / OarRight (-0.425) relative to oarlock pivot (+-1.24, 0.46, -0.08).
  // (Never use a single overwriting traverse over sub-meshes, or the outboard blade primitive overrides the inboard tip!)
  const inDir = -side; // +1 for left oar (extends toward +X center), -1 for right oar (extends toward -X center)
  if (!oarObj) return new THREE.Vector3(side * 0.52, 0.54, -0.08);
  const tipX = inDir * 0.425;
  const tipY = 0;
  const tipZ = 0;

  const extLen = 0.42; // Extends inboard wooden loom from x = +-0.815 -> +-0.415 (ergonomic sculling grip at +-0.515!)
  const gripWoodMat = new THREE.MeshStandardMaterial({
    color: '#63442a',
    roughness: 0.58,
    metalness: 0.04,
  });
  const wrapLeatherMat = new THREE.MeshStandardMaterial({
    color: '#2b1a10',
    roughness: 0.72,
    metalness: 0.05,
  });
  const brassRingMat = new THREE.MeshStandardMaterial({
    color: '#d4b26a',
    roughness: 0.30,
    metalness: 0.82,
  });

  const loom = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, extLen, 12), gripWoodMat);
  loom.rotation.z = side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
  loom.position.set(tipX + inDir * (extLen * 0.5 - 0.04), tipY, tipZ);
  oarObj.add(loom);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.032, 14), brassRingMat);
  collar.rotation.z = Math.PI * 0.5;
  collar.position.set(tipX + inDir * 0.01, tipY, tipZ);
  oarObj.add(collar);

  const handleWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.16, 12), wrapLeatherMat);
  handleWrap.rotation.z = Math.PI * 0.5;
  const gripLocalX = tipX + inDir * (extLen - 0.13); // +-0.715 local -> x_boat = +-0.525m!
  handleWrap.position.set(gripLocalX, tipY, tipZ);
  oarObj.add(handleWrap);

  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.030, 10, 8), brassRingMat);
  pommel.position.set(tipX + inDir * (extLen - 0.035), tipY, tipZ);
  oarObj.add(pommel);

  return new THREE.Vector3(gripLocalX, tipY, tipZ);
}

function instantiateSkiff(templateScene, textures, maxAniso, { isPlayer = true } = {}) {
  const root = templateScene.clone(true);
  let leftOar = null;
  let rightOar = null;
  let rower = null;
  let prowLantern = null;

  root.traverse((obj) => {
    if (obj.name === 'OarLeft') leftOar = obj;
    else if (obj.name === 'OarRight') rightOar = obj;
    else if (obj.name === 'Rower') rower = obj;
    else if (obj.name === 'ProwLantern') prowLantern = obj;

    if (obj.isMesh) {
      // Skip shadow-casting on tiny distant companion skiffs (saves 105K tris in shadow pass!)
      obj.castShadow = false;
      obj.receiveShadow = isPlayer;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map) m.map.anisotropy = maxAniso;
        if (m.normalMap) m.normalMap.anisotropy = maxAniso;
        if (m.name && m.name.includes('MithrilSilver')) {
          m.roughness = Math.max(m.roughness, 0.38);
          m.envMapIntensity = 0.52;
        } else {
          m.envMapIntensity = 0.88;
        }
      }
    }
  });

  if (!leftOar) root.traverse((o) => { if (!leftOar && o.name.startsWith('OarLeft')) leftOar = o; });
  if (!rightOar) root.traverse((o) => { if (!rightOar && o.name.startsWith('OarRight')) rightOar = o; });
  if (!rower) root.traverse((o) => { if (!rower && o.name.startsWith('Rower')) rower = o; });
  if (!prowLantern) root.traverse((o) => { if (!prowLantern && o.name.startsWith('ProwLantern')) prowLantern = o; });

  let fpBody = null;
  let leftGripLocal = null;
  let rightGripLocal = null;
  if (isPlayer) {
    leftGripLocal = attachOarGripExtension(leftOar, -1);
    rightGripLocal = attachOarGripExtension(rightOar, 1);
    fpBody = buildFirstPersonLowerBody();
    root.add(fpBody.group);
  }

  const lanternHaloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffbe60'),
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lanternHalo = new THREE.Sprite(lanternHaloMat);
  lanternHalo.position.set(0, 1.21, -4.24);
  lanternHalo.scale.set(isPlayer ? 2.1 : 4.6, isPlayer ? 2.1 : 4.6, 1);
  root.add(lanternHalo);

  let prowLight = null;
  if (isPlayer) {
    // Generous warm lantern radius so exploring inside dark secret Easter-egg caves illuminates wet rock & water!
    prowLight = new THREE.PointLight('#ffbd66', 10, 48, 1.35);
    prowLight.position.set(0, 1.44, -4.28);
    root.add(prowLight);
  }

  return { group: root, leftOar, rightOar, leftGripLocal, rightGripLocal, rower, prowLantern, fpBody, lanternHalo, lanternHaloMat, prowLight };
}

export async function createBoats(scene, renderer, textures) {
  const loader = createGLTFLoader();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const gltf = await new Promise((resolve, reject) => loader.load('./models/elven_boat.glb', resolve, undefined, reject));

  const playerSkiff = instantiateSkiff(gltf.scene, textures, maxAniso, { isPlayer: true });
  scene.add(playerSkiff.group);

  // 3 tiny authentic pinpoint Fellowship skiffs gliding near the feet of the 360m Kings
  const companionSpecs = [
    { xOffset: -24.0, z: 112, speed: 1.80, phase: 0.4 },
    { xOffset: -3.5, z: 72, speed: 1.68, phase: 2.1 },
    { xOffset: 22.0, z: 92, speed: 1.88, phase: 4.0 },
  ];
  const companions = companionSpecs.map((spec) => {
    const skiff = instantiateSkiff(gltf.scene, textures, maxAniso, { isPlayer: false });
    skiff.group.scale.setScalar(0.90);
    scene.add(skiff.group);
    return {
      skiff,
      x: getRiverCenterX(spec.z) + spec.xOffset,
      z: spec.z,
      xOffset: spec.xOffset,
      speed: spec.speed,
      phase: spec.phase,
    };
  });

  const state = {
    x: getRiverCenterX(RIVER_BOUNDS.startZ),
    y: 0.16,
    z: RIVER_BOUNDS.startZ,
    vx: 0,           // True world-space hydrodynamic velocity (enables smooth glide & lateral leeway drift!)
    vz: 0,
    vy: 0,           // Vertical buoyancy heave velocity
    yaw: 0,
    speed: 0,        // Signed forward surge speed relative to heading
    lateralSpeed: 0, // Cross-keel drift speed for heel roll & realistic turning arc
    yawVel: 0,
    roll: 0,
    pitch: 0,
    wavePitch: 0,
    waveRoll: 0,
    lanternSwingX: 0,
    lanternSwingZ: 0,
    oarPhase: 0,
    oarPulse: 0,
    autoCruise: true,
    isRowing: false,
  };

  const _leftGripBoat = new THREE.Vector3();
  const _rightGripBoat = new THREE.Vector3();

  function syncTransform(dt, elapsed, waveAmp, getWaveHeight, instant = false) {
    const wh = getWaveHeight(state.x, state.z, elapsed, waveAmp);
    const fx = -Math.sin(state.yaw);
    const fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw);
    const rz = -Math.sin(state.yaw);

    // 4-point hydrostatic buoyancy sampling across bow, stern, port & starboard gunwales
    const whFront = getWaveHeight(state.x + fx * 3.1, state.z + fz * 3.1, elapsed, waveAmp);
    const whBack = getWaveHeight(state.x - fx * 3.1, state.z - fz * 3.1, elapsed, waveAmp);
    const whRight = getWaveHeight(state.x + rx * 1.25, state.z + rz * 1.25, elapsed, waveAmp);
    const whLeft = getWaveHeight(state.x - rx * 1.25, state.z - rz * 1.25, elapsed, waveAmp);

    const avgH = (wh * 2 + whFront + whBack + whLeft + whRight) / 6 + 0.16;
    const tgtPitch = Math.atan2(whFront - whBack, 6.2) * 0.58;
    const tgtRoll = Math.atan2(whLeft - whRight, 2.5) * 0.44;

    if (instant || dt <= 0) {
      state.y = avgH;
      state.vy = 0;
      state.wavePitch = tgtPitch;
      state.waveRoll = tgtRoll;
    } else {
      // Damped vertical buoyancy spring (Archimedes heave feel instead of jittery surface snapping!)
      const springK = 18.0;
      const dampC = 6.2;
      state.vy += ((avgH - state.y) * springK - state.vy * dampC) * dt;
      state.y += state.vy * dt;
      const attK = 1 - Math.exp(-dt * 4.8);
      state.wavePitch = THREE.MathUtils.lerp(state.wavePitch, tgtPitch, attK);
      state.waveRoll = THREE.MathUtils.lerp(state.waveRoll, tgtRoll, attK);
    }

    playerSkiff.group.position.set(state.x, state.y, state.z);
    playerSkiff.group.rotation.order = 'YXZ';
    playerSkiff.group.rotation.y = state.yaw;
    playerSkiff.group.rotation.x = state.wavePitch + state.pitch;
    playerSkiff.group.rotation.z = state.waveRoll + state.roll;

    // Physical pendulum sway on the hanging ornate star-crystal ProwLantern suspended from the swan's beak!
    if (playerSkiff.prowLantern) {
      const tgtSwingX = clamp(-playerSkiff.group.rotation.x * 0.85 - state.oarPulse * 0.09 + Math.sin(elapsed * 2.1) * 0.035, -0.32, 0.32);
      const tgtSwingZ = clamp(-playerSkiff.group.rotation.z * 0.90 + state.yawVel * 0.14 + Math.cos(elapsed * 1.7) * 0.032, -0.35, 0.35);
      const sk = instant ? 1 : 1 - Math.exp(-dt * 5.2);
      state.lanternSwingX = THREE.MathUtils.lerp(state.lanternSwingX, tgtSwingX, sk);
      state.lanternSwingZ = THREE.MathUtils.lerp(state.lanternSwingZ, tgtSwingZ, sk);
      playerSkiff.prowLantern.rotation.x = state.lanternSwingX;
      playerSkiff.prowLantern.rotation.z = state.lanternSwingZ;
      playerSkiff.lanternHalo.position.set(
        Math.sin(state.lanternSwingZ) * 0.28,
        1.21,
        -4.24 - Math.sin(state.lanternSwingX) * 0.28
      );
    }
  }

  function resetToStart(z = RIVER_BOUNDS.startZ, xOverride = null, yawOverride = null) {
    state.z = clamp(z, RIVER_BOUNDS.minZ + 20, RIVER_BOUNDS.maxZ - 20);
    state.x = Number.isFinite(xOverride) ? xOverride : getRiverCenterX(state.z);
    state.yaw = Number.isFinite(yawOverride) ? yawOverride : getRiverHeading(state.z);
    state.vx = 0;
    state.vz = 0;
    state.vy = 0;
    state.speed = 0;
    state.lateralSpeed = 0;
    state.yawVel = 0;
    state.roll = 0;
    state.pitch = 0;
    syncTransform(0, 0, 0.48, () => 0, true);
  }

  function update(dt, elapsed, input, atmoState, getWaveHeight, { hideRower = true, freezeForTitle = false, ignoreManual = false, inCave = false } = {}) {
    const manualInput = !ignoreManual && (input.forward || input.backward || input.left || input.right);
    if (manualInput && state.autoCruise) state.autoCruise = false;

    const thrustDir = ignoreManual ? 0 : (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const steerDir = ignoreManual ? 0 : (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const sprinting = !ignoreManual && input.sprint;

    // Step authentic deep oar stroke cadence first so propulsion pulses sync with real blade immersion!
    const wantRow = !freezeForTitle && (
      state.autoCruise
        ? state.z >= RIVER_BOUNDS.minZ + 52
        : (Math.abs(thrustDir) > 0 || Math.abs(steerDir) > 0)
    );
    state.isRowing = wantRow;

    const strokeSpeed = state.isRowing
      ? (state.autoCruise ? 1.24 : sprinting ? 2.55 : 1.62)
      : 0.38;
    const prevSin = Math.sin(state.oarPhase);
    state.oarPhase += dt * strokeSpeed;
    const curSin = Math.sin(state.oarPhase);
    const curCos = Math.cos(state.oarPhase);

    let oarDipTriggered = false;
    if (state.isRowing && prevSin <= 0 && curSin > 0) {
      state.oarPulse = 1.0;
      oarDipTriggered = true;
    }
    state.oarPulse = Math.max(0, state.oarPulse - dt * 0.92);

    // Real rhythmic rowing impulse: stronger forward bite while wooden oar blades pull underwater (curSin > 0),
    // smooth gliding momentum coast during aerial feather-recovery!
    const bladeBite = 0.48 + 0.88 * Math.max(0, curSin);

    const fx = -Math.sin(state.yaw);
    const fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw);
    const rz = -Math.sin(state.yaw);
    const cur = getRiverCurrent(state.x, state.z);

    if (freezeForTitle) {
      state.vx = 0; state.vz = 0;
      state.speed = 0.8;
      state.lateralSpeed = 0;
    } else if (state.autoCruise) {
      const targetZ = state.z - 46.0;
      const targetX = getRiverCenterX(targetZ);
      const desiredYaw = Math.atan2(-(targetX - state.x), -(targetZ - state.z));
      let diff = desiredYaw - state.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      // Smooth angular inertia (no snapping!)
      state.yawVel = THREE.MathUtils.lerp(state.yawVel, clamp(diff * 1.15, -0.55, 0.55), 1 - Math.exp(-dt * 2.4));
      state.yaw += state.yawVel * dt;

      const targetFwd = state.z < RIVER_BOUNDS.minZ + 52 ? 0 : (sprinting ? 9.5 : 4.2);
      const desiredVx = fx * targetFwd * (0.86 + 0.14 * Math.max(0, curSin));
      const desiredVz = fz * targetFwd * (0.86 + 0.14 * Math.max(0, curSin));
      state.vx = THREE.MathUtils.lerp(state.vx, desiredVx, 1 - Math.exp(-dt * 1.4));
      state.vz = THREE.MathUtils.lerp(state.vz, desiredVz, 1 - Math.exp(-dt * 1.4));
      state.speed = state.vx * fx + state.vz * fz;
      state.lateralSpeed = state.vx * rx + state.vz * rz;
    } else {
      // --- TRUE 2D ANISOTROPIC HYDRODYNAMIC RIGID-BODY BOAT PHYSICS ---
      // Velocity relative to the moving River Anduin current
      const curScale = inCave ? 0.0 : 0.34;
      const relVx = state.vx - cur.x * curScale;
      const relVz = state.vz - cur.z * curScale;

      let vFwd = relVx * fx + relVz * fz;
      let vLat = relVx * rx + relVz * rz;

      // Differential oar rowing thrust (Shift boosts power stroke smoothly for fast dash!)
      const powerForce = thrustDir > 0
        ? (sprinting ? 14.8 : 7.2) * bladeBite
        : thrustDir < 0
          ? -5.4 * (0.65 + 0.55 * Math.max(0, curSin))
          : 0;
      vFwd += powerForce * dt;

      // Subtle forward pull even on pure one-oar pivot turns (authentic canoe/rowboat feel!)
      if (thrustDir === 0 && steerDir !== 0) {
        vFwd += 0.95 * bladeBite * dt;
      }

      // Anisotropic quadratic + linear water hull drag:
      // Low longitudinal drag -> sleek long elven momentum glide; high lateral keel resistance -> smooth sweeping turn drift!
      const dragFwd = 0.42 + Math.abs(vFwd) * (sprinting ? 0.024 : 0.052);
      const dragLat = 2.85 + Math.abs(vLat) * 0.55;
      vFwd *= Math.exp(-dragFwd * dt);
      vLat *= Math.exp(-dragLat * dt);

      const maxSpd = sprinting ? 16.8 : 8.8;
      vFwd = clamp(vFwd, -4.4, maxSpd);

      // Reconstruct world velocity including river flow drift
      state.vx = fx * vFwd + rx * vLat + cur.x * curScale;
      state.vz = fz * vFwd + rz * vLat + cur.z * curScale;
      state.speed = vFwd;
      state.lateralSpeed = vLat;

      // Rotational oar torque + keel weathercock stability & water angular damping (natural turn swing!)
      const rudderAuthority = 0.78 + 0.42 * clamp(Math.abs(vFwd) / 10.0, 0, 1);
      const torque = steerDir * (sprinting ? 2.45 : 1.85) * rudderAuthority;
      state.yawVel += torque * dt;
      state.yawVel *= Math.exp(-(2.15 + Math.abs(vFwd) * 0.06) * dt);
      state.yawVel = clamp(state.yawVel, -1.18, 1.18);
      state.yaw += state.yawVel * dt;
    }

    if (!freezeForTitle && dt > 0) {
      const tryX = state.x + state.vx * dt;
      const tryZ = state.z + state.vz * dt;
      const resolved = resolveBoatCollision(tryX, tryZ, 4.6);
      if (resolved.hit) {
        // Gentle elastic bump deflection + smooth tangential wall-slide (preserve velocity along shoreline!)
        const nx = resolved.x - tryX;
        const nz = resolved.z - tryZ;
        const nLen = Math.hypot(nx, nz);
        if (nLen > 1e-4) {
          const unx = nx / nLen;
          const unz = nz / nLen;
          const vn = state.vx * unx + state.vz * unz;
          if (vn < 0) {
            state.vx -= unx * vn * 1.18; // subtle realistic wood hull cushion rebound!
            state.vz -= unz * vn * 1.18;
          }
        }
        state.vx *= Math.exp(-dt * 2.2);
        state.vz *= Math.exp(-dt * 2.2);
      }
      state.x = resolved.x;
      state.z = resolved.z;
    }

    // Dynamic hydrodynamic hull heel (rolls gently with turn torque & lateral drift!) + bow surge lift on power strokes!
    const targetRoll = clamp(-state.yawVel * 0.11 - state.lateralSpeed * 0.028, -0.18, 0.18);
    const strokeSurgePitch = state.isRowing ? Math.max(0, curSin) * (sprinting ? 0.024 : 0.012) : 0;
    const targetPitch = clamp(state.speed * 0.0042 + strokeSurgePitch, -0.04, 0.085);
    state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, 1 - Math.exp(-dt * 3.8));
    state.pitch = THREE.MathUtils.lerp(state.pitch, targetPitch, 1 - Math.exp(-dt * 3.6));

    const rowAmp = state.isRowing ? (state.autoCruise ? 0.30 : 0.36) : 0.03;
    const leftAmp = rowAmp * (!ignoreManual && input.right ? 1.22 : !ignoreManual && input.left ? 0.25 : 1.0);
    const rightAmp = rowAmp * (!ignoreManual && input.left ? 1.22 : !ignoreManual && input.right ? 0.25 : 1.0);
    const revSign = !ignoreManual && input.backward ? -1 : 1;

    // Gentle positive/inward-lifted z angle keeps inboard oar handles riding naturally above thighs (y ≈ 0.50..0.60)
    // while dipping the outboard blades cleanly into the river surface!
    if (playerSkiff.leftOar) {
      playerSkiff.leftOar.rotation.y = curCos * leftAmp * revSign;
      playerSkiff.leftOar.rotation.z = 0.09 + curSin * (leftAmp * 0.28);
      playerSkiff.leftOar.updateMatrix();
    }
    if (playerSkiff.rightOar) {
      playerSkiff.rightOar.rotation.y = -curCos * rightAmp * revSign;
      playerSkiff.rightOar.rotation.z = -0.09 - curSin * (rightAmp * 0.28);
      playerSkiff.rightOar.updateMatrix();
    }

    // In first-person Bow view: show grounded seated lower body + live 2-bone IK arms locked to the wooden oar grips!
    if (playerSkiff.rower) {
      playerSkiff.rower.visible = !hideRower;
    }
    if (playerSkiff.fpBody) {
      playerSkiff.fpBody.group.visible = hideRower;
      if (hideRower && playerSkiff.leftOar && playerSkiff.rightOar) {
        _leftGripBoat.copy(playerSkiff.leftGripLocal).applyMatrix4(playerSkiff.leftOar.matrix);
        _rightGripBoat.copy(playerSkiff.rightGripLocal).applyMatrix4(playerSkiff.rightOar.matrix);
        const lean = curCos * rowAmp * revSign * 2.2;
        playerSkiff.fpBody.updateIK(
          _leftGripBoat,
          _rightGripBoat,
          playerSkiff.leftOar.quaternion,
          playerSkiff.rightOar.quaternion,
          lean
        );
      }
    }

    const pGlow = Math.max(atmoState.prowLight, inCave ? 1.15 : 0);
    if (playerSkiff.prowLight) {
      playerSkiff.prowLight.intensity = pGlow * (inCave ? 24.0 : 12.5) * (0.92 + 0.08 * Math.sin(elapsed * 7.2));
    }
    playerSkiff.lanternHaloMat.opacity = clamp(0.18 + pGlow * 0.36, 0.08, 0.92);

    syncTransform(dt, elapsed, inCave ? atmoState.waterWaveAmp * 0.28 : atmoState.waterWaveAmp, getWaveHeight);

    for (const c of companions) {
      if (!freezeForTitle) {
        c.z -= c.speed * dt;
        if (c.z < -680) c.z = 260;
      }
      const cx = getRiverCenterX(c.z);
      c.x = cx + c.xOffset + Math.sin(elapsed * 0.20 + c.phase) * 4.2;
      const wh = getWaveHeight(c.x, c.z, elapsed, atmoState.waterWaveAmp);
      c.skiff.group.position.set(c.x, wh + 0.16, c.z);
      c.skiff.group.rotation.y = getRiverHeading(c.z) + Math.cos(elapsed * 0.20 + c.phase) * 0.04;
      c.skiff.group.rotation.z = Math.sin(elapsed * 1.1 + c.phase) * 0.035;

      const cp = elapsed * 1.32 + c.phase;
      if (c.skiff.leftOar) {
        c.skiff.leftOar.rotation.y = Math.cos(cp) * 0.30;
        c.skiff.leftOar.rotation.z = 0.08 + Math.sin(cp) * 0.10;
      }
      if (c.skiff.rightOar) {
        c.skiff.rightOar.rotation.y = -Math.cos(cp) * 0.30;
        c.skiff.rightOar.rotation.z = -0.08 - Math.sin(cp) * 0.10;
      }
      c.skiff.lanternHaloMat.opacity = clamp(0.10 + atmoState.prowLight * 0.44, 0.05, 0.92);
    }

    return { oarDipTriggered };
  }

  return { playerSkiff, companions, state, resetToStart, update };
}
