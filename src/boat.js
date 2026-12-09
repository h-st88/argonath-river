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

const _yAxis = new THREE.Vector3(0, 1, 0);
const _xAxis = new THREE.Vector3(1, 0, 0);
const _ikDiff = new THREE.Vector3();
const _ikPerp = new THREE.Vector3();
const _restDir = new THREE.Vector3();
const _desDir = new THREE.Vector3();
const _deltaQ = new THREE.Quaternion();
const _parentQ = new THREE.Quaternion();
const _parentQInv = new THREE.Quaternion();
const _upperBoatQ = new THREE.Quaternion();
const _foreBoatQ = new THREE.Quaternion();
const _handBoatQ = new THREE.Quaternion();
const _tmpQ = new THREE.Quaternion();
const _invRootM = new THREE.Matrix4();
const _boneM = new THREE.Matrix4();
const _shoulderLocal = new THREE.Vector3();
const _wristTarget = new THREE.Vector3();
const _elbowTarget = new THREE.Vector3();
const _handOffset = new THREE.Vector3();
const _oarAxisLocal = new THREE.Vector3();

/**
 * Exact analytic 2-bone law-of-cosines IK elbow solver so sculpted skinned shoulders -> elbows -> wrists
 * stay seamlessly locked to the moving leather-wrapped oak oar handles on EVERY frame!
 */
function solveTwoBoneIK(shoulder, target, poleDir, len1, len2, outElbow) {
  _ikDiff.subVectors(target, shoulder);
  const rawD = _ikDiff.length();
  const minD = Math.abs(len1 - len2) + 0.025;
  const maxD = len1 + len2 - 0.008;
  const d = clamp(rawD, minD, maxD);
  if (rawD > 1e-5) _ikDiff.multiplyScalar(1 / rawD);
  else _ikDiff.set(0, -1, 0);

  const cosA = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const along = len1 * cosA;
  const perp = Math.sqrt(Math.max(0, len1 * len1 - along * along));

  const dotP = poleDir.dot(_ikDiff);
  _ikPerp.copy(poleDir).addScaledVector(_ikDiff, -dotP);
  if (_ikPerp.lengthSq() < 1e-6) _ikPerp.set(0, -1, 0);
  else _ikPerp.normalize();

  outElbow.copy(shoulder).addScaledVector(_ikDiff, along).addScaledVector(_ikPerp, perp);
}

/**
 * Bind our Blender 5.3 sculpted & skinned Elven Ranger (`fp_boatman.glb`) to real-time 2-bone
 * skeletal IK so the draped Lothlorien wool sleeves, embossed 3-strap leather vambraces, and
 * 5-fingered leather gloves grip the moving oak oar handles organically with ZERO seam breaks!
 */
function setupSkinnedFirstPersonBoatman(fpGltfScene, maxAniso) {
  const root = fpGltfScene;
  root.name = 'FirstPersonBoatman';

  const bones = {};
  root.traverse((obj) => {
    if (obj.isBone) {
      bones[obj.name] = obj;
    }
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
      // Prevent Three.js frustum culler from popping SkinnedMesh arms when looking steeply down!
      if (obj.isSkinnedMesh) obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map) m.map.anisotropy = maxAniso;
        if (m.normalMap) m.normalMap.anisotropy = maxAniso;
        if (m.roughnessMap) m.roughnessMap.anisotropy = maxAniso;
        // Subtle tactile natural sheen on metal/leather without chalky glare
        m.envMapIntensity = m.metalness > 0.5 ? 0.95 : 0.68;
      }
    }
  });

  root.updateMatrixWorld(true);
  const spine = bones['Spine'] || null;
  const restSpineQ = spine ? spine.quaternion.clone() : new THREE.Quaternion();

  // Blender glTF exports bone names either with '.' (`UpperArm.L`) or sanitized (`UpperArmL`)
  const findBone = (base, tag) => bones[`${base}.${tag}`] || bones[`${base}_${tag}`] || bones[`${base}${tag}`] || null;

  const arms = [];
  for (const [side, tag] of [[-1, 'L'], [1, 'R']]) {
    const upper = findBone('UpperArm', tag);
    const fore = findBone('Forearm', tag);
    const hand = findBone('Hand', tag);
    if (!upper || !fore || !hand) continue;

    const len1 = Math.max(0.24, fore.position.length());
    const len2 = Math.max(0.18, hand.position.length());

    arms.push({
      side,
      upper,
      fore,
      hand,
      len1,
      len2,
      restUpperQ: upper.quaternion.clone(),
      restForeQ: fore.quaternion.clone(),
      restHandQ: hand.quaternion.clone(),
      // Natural slightly downward & outward elbow bend pole (human rowing anatomy!)
      pole: new THREE.Vector3(side * 0.56, -0.78, 0.28).normalize(),
    });
  }

  const updateIK = (leftGripBoat, rightGripBoat) => {
    // True ergonomic rowing torso lean driven directly by real oar grip Z position:
    // leans forward toward -Z when oar handles reach forward (catch), pulls subtly upright on drive finish!
    if (spine && leftGripBoat && rightGripBoat) {
      const avgZ = 0.5 * (leftGripBoat.z + rightGripBoat.z);
      // Positive forward lean rotates +Y toward -Z around +X (negative X angle in right-handed Three.js!)
      const forwardLean = clamp((0.18 - avgZ) * 0.95, -0.14, 0.34);
      spine.quaternion.copy(restSpineQ).multiply(_tmpQ.setFromAxisAngle(_xAxis, -forwardLean));
    }
    root.updateMatrixWorld(true);
    _invRootM.copy(root.matrixWorld).invert();

    for (const arm of arms) {
      const gripPos = arm.side < 0 ? leftGripBoat : rightGripBoat;
      if (!gripPos) continue;

      // Exact shoulder position & parent (Spine) rotation in boat-local space
      _boneM.multiplyMatrices(_invRootM, arm.upper.matrixWorld);
      _shoulderLocal.setFromMatrixPosition(_boneM);

      _boneM.multiplyMatrices(_invRootM, arm.upper.parent.matrixWorld);
      _parentQ.setFromRotationMatrix(_boneM);
      _parentQInv.copy(_parentQ).invert();

      // Target wrist sits 6.8cm aft & 2.0cm above the oar shaft center so curled 5-fingered gloves hug the ribbed leather wrap!
      _handOffset.set(arm.side * -0.008, 0.020, 0.068);
      _wristTarget.copy(gripPos).add(_handOffset);

      // Keep reach smoothly within biological arm span so 5-fingered gloves stay locked around the oar handles!
      const maxReach = (arm.len1 + arm.len2) * 0.992;
      _ikDiff.subVectors(_wristTarget, _shoulderLocal);
      const dist = _ikDiff.length();
      if (dist > maxReach) {
        _wristTarget.copy(_shoulderLocal).addScaledVector(_ikDiff, maxReach / dist);
      }

      // 1. Solve exact analytic 2-bone elbow position
      solveTwoBoneIK(_shoulderLocal, _wristTarget, arm.pole, arm.len1, arm.len2, _elbowTarget);

      // 2. Minimal-arc rotation for UpperArm from its natural sculpted rest pose -> shoulder->elbow direction
      _upperBoatQ.copy(_parentQ).multiply(arm.restUpperQ);
      _restDir.copy(_yAxis).applyQuaternion(_upperBoatQ).normalize();
      _desDir.subVectors(_elbowTarget, _shoulderLocal).normalize();
      _deltaQ.setFromUnitVectors(_restDir, _desDir);
      _upperBoatQ.premultiply(_deltaQ);
      arm.upper.quaternion.copy(_parentQInv).multiply(_upperBoatQ);

      // 3. Minimal-arc rotation for Forearm from its rest pose -> elbow->wrist direction
      _foreBoatQ.copy(_upperBoatQ).multiply(arm.restForeQ);
      _restDir.copy(_yAxis).applyQuaternion(_foreBoatQ).normalize();
      _desDir.subVectors(_wristTarget, _elbowTarget).normalize();
      _deltaQ.setFromUnitVectors(_restDir, _desDir);
      _foreBoatQ.premultiply(_deltaQ);
      _tmpQ.copy(_upperBoatQ).invert();
      arm.fore.quaternion.copy(_tmpQ).multiply(_foreBoatQ);

      // 4. Aim sculpted 5-fingered Hand gently from wrist into the oar grip center (natural wrist flexion!)
      _handBoatQ.copy(_foreBoatQ).multiply(arm.restHandQ);
      _restDir.copy(_yAxis).applyQuaternion(_handBoatQ).normalize();
      _desDir.subVectors(gripPos, _wristTarget);
      if (_desDir.lengthSq() > 1e-6) {
        _desDir.normalize();
        _deltaQ.setFromUnitVectors(_restDir, _desDir);
        _handBoatQ.premultiply(_deltaQ);
      }
      _tmpQ.copy(_foreBoatQ).invert();
      arm.hand.quaternion.copy(_tmpQ).multiply(_handBoatQ);
    }
  };

  return { group: root, updateIK };
}

/**
 * Attach an authentic turned dark-oak & stitched-leather ergonomic sculling handle extension
 * inboard of the GLB oarloom, calibrated so the boatman's 5-fingered leather gloves lock cleanly
 * around the leather wrap in a relaxed bent-elbow rowing posture!
 */
function attachOarGripExtension(oarObj, side, textures) {
  const inDir = -side; // +1 for left oar (extends toward +X center), -1 for right oar (extends toward -X center)
  if (!oarObj) return new THREE.Vector3(side * 0.40, 0.56, 0.08);
  const tipX = inDir * 0.425;
  const tipY = 0;
  const tipZ = 0;

  // Extends inboard loom from x_local = +-0.425 -> +-0.96 (grip center at +-0.855 -> x_boat ≈ +-0.40m!)
  const extLen = 0.54;
  const gripWoodMat = new THREE.MeshStandardMaterial({
    map: textures?.wood?.map || null,
    normalMap: textures?.wood?.normalMap || null,
    roughnessMap: textures?.wood?.roughnessMap || null,
    color: '#9b7b5c',
    roughness: 0.64,
    metalness: 0.04,
  });
  const wrapLeatherMat = new THREE.MeshStandardMaterial({
    color: '#2b1b12',
    roughness: 0.68,
    metalness: 0.04,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: '#8f7a52',
    roughness: 0.44,
    metalness: 0.72,
  });

  // Tapered turned oak shaft seamlessly extending the oar loom
  const loom = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, extLen, 28), gripWoodMat);
  loom.rotation.z = side < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
  loom.position.set(tipX + inDir * (extLen * 0.5 - 0.04), tipY, tipZ);
  oarObj.add(loom);

  // Subtle aged-bronze ferrule band at the loom join (no glowing yellow ring!)
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0335, 0.0335, 0.024, 28), bronzeMat);
  collar.rotation.z = Math.PI * 0.5;
  collar.position.set(tipX + inDir * 0.008, tipY, tipZ);
  oarObj.add(collar);

  // Hand-stitched ribbed dark-leather rowing grip wrap
  const gripLocalX = tipX + inDir * (extLen - 0.115); // +-0.850 local -> x_boat ≈ +-0.405m!
  const handleWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.0275, 0.0285, 0.175, 28), wrapLeatherMat);
  handleWrap.rotation.z = Math.PI * 0.5;
  handleWrap.position.set(gripLocalX, tipY, tipZ);
  oarObj.add(handleWrap);

  // Subtle cord-wrap grip ribs for crisp close-up tactility
  for (let r = -3; r <= 3; r++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.0282, 0.0022, 10, 24), wrapLeatherMat);
    rib.rotation.y = Math.PI * 0.5;
    rib.position.set(gripLocalX + r * 0.022, tipY, tipZ);
    oarObj.add(rib);
  }

  // Refined tapered dark-wood + antiqued bronze end-cap ferrule (replaces cartoonish gold sphere!)
  const endRing = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.0275, 0.016, 28), bronzeMat);
  endRing.rotation.z = Math.PI * 0.5;
  endRing.position.set(tipX + inDir * (extLen - 0.022), tipY, tipZ);
  oarObj.add(endRing);

  const endCap = new THREE.Mesh(new THREE.SphereGeometry(0.0255, 20, 16), gripWoodMat);
  endCap.scale.set(0.65, 1.0, 1.0);
  endCap.position.set(tipX + inDir * (extLen - 0.014), tipY, tipZ);
  oarObj.add(endCap);

  return new THREE.Vector3(gripLocalX, tipY, tipZ);
}

function instantiateSkiff(templateScene, textures, maxAniso, { isPlayer = true, fpGltfScene = null } = {}) {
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
    leftGripLocal = attachOarGripExtension(leftOar, -1, textures);
    rightGripLocal = attachOarGripExtension(rightOar, 1, textures);
    if (fpGltfScene) {
      fpBody = setupSkinnedFirstPersonBoatman(fpGltfScene, maxAniso);
      root.add(fpBody.group);
    }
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
  const [gltf, fpGltf] = await Promise.all([
    new Promise((resolve, reject) => loader.load('./models/elven_boat.glb', resolve, undefined, reject)),
    new Promise((resolve, reject) => loader.load('./models/fp_boatman.glb', resolve, undefined, reject)),
  ]);

  const playerSkiff = instantiateSkiff(gltf.scene, textures, maxAniso, { isPlayer: true, fpGltfScene: fpGltf.scene });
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
  const _bladeLeftW = new THREE.Vector3();
  const _bladeRightW = new THREE.Vector3();
  const _prowSprayW = new THREE.Vector3();

  // Preallocated GPU water-spray & oar-splash particle pool (240 droplets/mist puffs, zero per-frame allocations!)
  const SPRAY_COUNT = 240;
  const spPos = new Float32Array(SPRAY_COUNT * 3);
  const spVel = new Float32Array(SPRAY_COUNT * 3);
  const spAge = new Float32Array(SPRAY_COUNT);
  const spLife = new Float32Array(SPRAY_COUNT);
  const spAlpha = new Float32Array(SPRAY_COUNT);
  const spSize = new Float32Array(SPRAY_COUNT);
  for (let i = 0; i < SPRAY_COUNT; i++) {
    spPos[i * 3 + 1] = -999;
    spAge[i] = 99;
    spLife[i] = 1;
    spAlpha[i] = 0;
    spSize[i] = 1;
  }
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  spGeo.setAttribute('aAlpha', new THREE.BufferAttribute(spAlpha, 1));
  spGeo.setAttribute('aSize', new THREE.BufferAttribute(spSize, 1));
  const spMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color('#eef7f8') },
    },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (185.0 / max(2.2, -mv.z)), 1.5, 22.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.004) discard;
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float core = exp(-(d * d) / 0.055);
        float mist = pow(max(0.0, 1.0 - d * 2.0), 1.8) * 0.55;
        gl_FragColor = vec4(uColor, clamp((core + mist) * vAlpha, 0.0, 0.88));
      }
    `,
  });
  const splashPoints = new THREE.Points(spGeo, spMat);
  splashPoints.frustumCulled = false;
  scene.add(splashPoints);

  let spCursor = 0;
  let bowSprayAccum = 0;
  function spawnSprayParticle(x, y, z, vx, vy, vz, life, size) {
    const i = spCursor;
    spCursor = (spCursor + 1) % SPRAY_COUNT;
    const i3 = i * 3;
    spPos[i3] = x;
    spPos[i3 + 1] = y;
    spPos[i3 + 2] = z;
    spVel[i3] = vx;
    spVel[i3 + 1] = vy;
    spVel[i3 + 2] = vz;
    spAge[i] = 0;
    spLife[i] = life;
    spSize[i] = size;
    spAlpha[i] = 0.85;
  }

  function updateSpray(dt, elapsed, atmoState, getWaveHeight, { oarDipTriggered, curSin, sprinting, freezeForTitle, inCave }) {
    const waveAmp = inCave ? atmoState.waterWaveAmp * 0.28 : atmoState.waterWaveAmp;
    const w = atmoState.weights;
    spMat.uniforms.uColor.value.setRGB(
      0.98 * w.x + 0.94 * w.y + 0.72 * w.z,
      0.95 * w.x + 0.99 * w.y + 0.84 * w.z,
      0.88 * w.x + 1.0 * w.y + 0.98 * w.z
    );

    if (dt > 0 && !freezeForTitle) {
      playerSkiff.group.updateMatrixWorld(true);
      const emitOarBurst = (oarObj, side, count, power) => {
        if (!oarObj) return;
        const vW = side < 0 ? _bladeLeftW : _bladeRightW;
        vW.set(side * 2.15, -0.14, 0.0).applyMatrix4(oarObj.matrixWorld);
        const surfY = getWaveHeight(vW.x, vW.z, elapsed, waveAmp) + 0.05;
        const by = Math.max(surfY, Math.min(vW.y, surfY + 0.35));
        for (let k = 0; k < count; k++) {
          const ang = Math.random() * Math.PI * 2;
          const radSpd = (0.45 + Math.random() * 1.45) * power;
          spawnSprayParticle(
            vW.x + (Math.random() - 0.5) * 0.45,
            by + Math.random() * 0.14,
            vW.z + (Math.random() - 0.5) * 0.45,
            state.vx * 0.22 + Math.cos(ang) * radSpd,
            (1.35 + Math.random() * 2.25) * power,
            state.vz * 0.22 + Math.sin(ang) * radSpd,
            0.42 + Math.random() * 0.44,
            0.22 + Math.random() * 0.34
          );
        }
      };

      const power = sprinting ? 1.38 : state.autoCruise ? 0.82 : 1.05;
      if (oarDipTriggered) {
        emitOarBurst(playerSkiff.leftOar, -1, sprinting ? 20 : 14, power);
        emitOarBurst(playerSkiff.rightOar, 1, sprinting ? 20 : 14, power);
      } else if (state.isRowing && curSin > 0.18 && Math.random() < Math.min(0.85, dt * 32)) {
        emitOarBurst(playerSkiff.leftOar, -1, 1, power * 0.72);
        emitOarBurst(playerSkiff.rightOar, 1, 1, power * 0.72);
      }

      // Continuous bow-cut water spray peeling off port & starboard of the swan prow when moving fast
      const absSpd = Math.abs(state.speed);
      if (absSpd > 2.8) {
        const rate = clamp((absSpd - 2.6) * 6.5, 4, 64);
        bowSprayAccum += dt * rate;
        const rx = Math.cos(state.yaw);
        const rz = -Math.sin(state.yaw);
        while (bowSprayAccum >= 1) {
          bowSprayAccum -= 1;
          const side = Math.random() < 0.5 ? -1 : 1;
          _prowSprayW.set(side * (0.28 + Math.random() * 0.18), 0.14, -3.18 - Math.random() * 0.55).applyMatrix4(playerSkiff.group.matrixWorld);
          const surfY = getWaveHeight(_prowSprayW.x, _prowSprayW.z, elapsed, waveAmp) + 0.04;
          const latSpd = (0.75 + Math.random() * 1.15) * clamp(absSpd / 8.0, 0.5, 1.75);
          spawnSprayParticle(
            _prowSprayW.x,
            surfY + Math.random() * 0.12,
            _prowSprayW.z,
            state.vx * 0.35 + rx * side * latSpd + (Math.random() - 0.5) * 0.4,
            (0.65 + Math.random() * 1.25) * clamp(absSpd / 7.5, 0.55, 1.65),
            state.vz * 0.35 + rz * side * latSpd + (Math.random() - 0.5) * 0.4,
            0.36 + Math.random() * 0.38,
            0.16 + Math.random() * 0.24
          );
        }
      }
    }

    let anyActive = false;
    for (let i = 0; i < SPRAY_COUNT; i++) {
      if (spAge[i] >= spLife[i]) {
        if (spAlpha[i] !== 0) {
          spAlpha[i] = 0;
          spPos[i * 3 + 1] = -999;
        }
        continue;
      }
      anyActive = true;
      spAge[i] += dt;
      const t = clamp(spAge[i] / spLife[i], 0, 1);
      const i3 = i * 3;
      spVel[i3 + 1] -= 8.8 * dt;
      spVel[i3] *= Math.exp(-1.2 * dt);
      spVel[i3 + 2] *= Math.exp(-1.2 * dt);
      spPos[i3] += spVel[i3] * dt;
      spPos[i3 + 1] += spVel[i3 + 1] * dt;
      spPos[i3 + 2] += spVel[i3 + 2] * dt;
      spAlpha[i] = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1.0 - t, 1.55) * 0.72;
    }
    splashPoints.visible = anyActive;
    if (anyActive) {
      spGeo.attributes.position.needsUpdate = true;
      spGeo.attributes.aAlpha.needsUpdate = true;
      spGeo.attributes.aSize.needsUpdate = true;
    }
  }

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

    const rowAmp = state.isRowing ? (state.autoCruise ? 0.21 : 0.25) : 0.025;
    const leftAmp = rowAmp * (!ignoreManual && input.right ? 1.15 : !ignoreManual && input.left ? 0.28 : 1.0);
    const rightAmp = rowAmp * (!ignoreManual && input.left ? 1.15 : !ignoreManual && input.right ? 0.28 : 1.0);
    const revSign = !ignoreManual && input.backward ? -1 : 1;

    // Authentic resting aft-sweep (+-0.29 rad) brings inboard oar grips ergonomically to z ≈ +0.16m (sweeping
    // -0.03m at forward catch to +0.34m at chest finish) so 5-fingered gloves stay 100% locked onto the grips!
    if (playerSkiff.leftOar) {
      playerSkiff.leftOar.rotation.y = -0.29 + curCos * leftAmp * revSign;
      playerSkiff.leftOar.rotation.z = 0.12 + curSin * (leftAmp * 0.26);
      playerSkiff.leftOar.updateMatrix();
    }
    if (playerSkiff.rightOar) {
      playerSkiff.rightOar.rotation.y = 0.29 - curCos * rightAmp * revSign;
      playerSkiff.rightOar.rotation.z = -0.12 - curSin * (rightAmp * 0.26);
      playerSkiff.rightOar.updateMatrix();
    }

    // In first-person Bow view: show sculpted & skinned Elven Ranger locked via 2-bone IK to the wooden oar grips!
    if (playerSkiff.rower) {
      playerSkiff.rower.visible = !hideRower;
    }
    if (playerSkiff.fpBody) {
      playerSkiff.fpBody.group.visible = hideRower;
      if (hideRower && playerSkiff.leftOar && playerSkiff.rightOar) {
        _leftGripBoat.copy(playerSkiff.leftGripLocal).applyMatrix4(playerSkiff.leftOar.matrix);
        _rightGripBoat.copy(playerSkiff.rightGripLocal).applyMatrix4(playerSkiff.rightOar.matrix);
        playerSkiff.fpBody.updateIK(_leftGripBoat, _rightGripBoat);
      }
    }

    const pGlow = Math.max(atmoState.prowLight, inCave ? 1.15 : 0);
    if (playerSkiff.prowLight) {
      playerSkiff.prowLight.intensity = pGlow * (inCave ? 24.0 : 12.5) * (0.92 + 0.08 * Math.sin(elapsed * 7.2));
    }
    playerSkiff.lanternHaloMat.opacity = clamp(0.18 + pGlow * 0.36, 0.08, 0.92);

    syncTransform(dt, elapsed, inCave ? atmoState.waterWaveAmp * 0.28 : atmoState.waterWaveAmp, getWaveHeight);
    updateSpray(dt, elapsed, atmoState, getWaveHeight, { oarDipTriggered, curSin, sprinting, freezeForTitle, inCave });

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

  return { playerSkiff, companions, state, resetToStart, update, splashPoints };
}
