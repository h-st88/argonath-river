import * as THREE from 'three';
import { createGLTFLoader } from './gltfLoader.js';
import { clamp, resolveEagleCollision } from './river.js';

/**
 * Flyable Great Eagle of Manwe powered by our Blender 5.3.1 sculpted & rigged `great_eagle.glb`!
 *
 * Realistic avian biomechanics:
 *  - Asymmetric wingbeat cycle: brisk extended power downstroke (with slight vertical lift pulse)
 *    followed by carpal-folded recovery upstroke with lagged outer-wing feather flex
 *  - Natural flap-then-soar thermal cadence (3-4 strong beats -> long outstretched canyon glide)
 *  - Organic micro-turbulence feather tremor & upward aero-flex tip load during banked turns
 *  - True raptor head horizon stabilization & subtle gaze-into-turn yaw
 *  - Spreadable 11-feather tail fan (flares wide on braking/climbing, narrows on stoop-dives)
 *  - High-speed peregrine/golden-eagle stoop-dive wing tuck up to 125 m/s
 *  - Hard non-penetrable 3D collision (`resolveEagleCollision`) against cliffs, water, statues, & crags
 */

function findNode(root, prefix) {
  let exact = null;
  let partial = null;
  root.traverse((o) => {
    if (o.name === prefix) exact = o;
    else if (!partial && o.name.startsWith(prefix)) partial = o;
  });
  return exact || partial;
}

export async function createFlyableEagle(scene, renderer) {
  const loader = createGLTFLoader();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const gltf = await new Promise((resolve, reject) =>
    loader.load('./models/great_eagle.glb', resolve, undefined, reject)
  );

  const root = new THREE.Group();
  const eagleModel = gltf.scene;
  // Landroval ("broad-winged"), Prince of Eagles — colossal ~15.5m mythic wingspan!
  eagleModel.scale.setScalar(1.32);

  eagleModel.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.map) m.map.anisotropy = maxAniso;
      if (m.normalMap) m.normalMap.anisotropy = maxAniso;
      if (m.roughnessMap) m.roughnessMap.anisotropy = maxAniso;
      if (m.name && (m.name.includes('Plumage') || m.name.includes('Nape'))) {
        m.side = THREE.DoubleSide;
        m.normalScale = new THREE.Vector2(1.9, 1.9);
        m.envMapIntensity = 0.88;
      }
    }
  });

  root.add(eagleModel);
  root.visible = false;
  scene.add(root);

  const rig = {
    body: findNode(eagleModel, 'EagleBody'),
    head: findNode(eagleModel, 'EagleHead'),
    jaw: findNode(eagleModel, 'EagleJaw'),
    wingInL: findNode(eagleModel, 'WingInnerL'),
    wingInR: findNode(eagleModel, 'WingInnerR'),
    wingOutL: findNode(eagleModel, 'WingOuterL'),
    wingOutR: findNode(eagleModel, 'WingOuterR'),
    tailFan: findNode(eagleModel, 'TailFan'),
    tailL: findNode(eagleModel, 'TailL'),
    tailR: findNode(eagleModel, 'TailR'),
  };

  // Subtle wingtip aerodynamic mist trails fading in smoothly during high-speed Shift surges & dives!
  const trailLen = 18;
  const makeWingTrail = () => {
    const pos = new Float32Array(trailLen * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: '#f3f7fa', transparent: true, opacity: 0.0, depthWrite: false });
    const line = new THREE.Line(geo, mat);
    line.frustumCulled = false;
    line.visible = false;
    scene.add(line);
    return { line, geo, mat, pos, tipWorld: new THREE.Vector3() };
  };
  const trailL = makeWingTrail();
  const trailR = makeWingTrail();
  const _tipLocalL = new THREE.Vector3(-4.2, 0.14, -0.05);
  const _tipLocalR = new THREE.Vector3(4.2, 0.14, -0.05);

  // Soft radial air-motes streaming past during high-speed dives (zero square point artifacts!)
  const streakCount = 76;
  const sPos = new Float32Array(streakCount * 3);
  for (let i = 0; i < streakCount; i++) {
    sPos[i * 3] = (Math.random() - 0.5) * 52;
    sPos[i * 3 + 1] = (Math.random() - 0.5) * 28;
    sPos[i * 3 + 2] = (Math.random() - 0.5) * 56;
  }
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const sMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOpacity: { value: 0.0 } },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(2.8 * (145.0 / max(8.0, -mv.z)), 1.2, 5.2);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float a = pow(1.0 - d * 2.0, 2.3) * uOpacity;
        gl_FragColor = vec4(0.96, 0.94, 0.88, a);
      }
    `,
  });
  const windMotes = new THREE.Points(sGeo, sMat);
  windMotes.visible = false;
  scene.add(windMotes);

  const state = {
    x: -24,
    y: 228,
    z: 425,
    yaw: -0.06,
    pitch: -0.05,
    roll: 0,
    yawRate: 0,
    speed: 38,
    flapPhase: 0.65,
    flapBlend: 0.25,
    cadenceClock: 0,
    tuckBlend: 0,
    tailSpread: 0.0,
    liftBob: 0,
    autoSoar: true,
    soarTime: 0,
    active: false,
    firstPerson: false,
    screamTimer: 0,
  };

  function triggerScream() {
    state.screamTimer = 1.48;
  }

  function resetTrails(x, y, z) {
    for (const tr of [trailL, trailR]) {
      for (let i = 0; i < trailLen; i++) {
        tr.pos[i * 3] = x; tr.pos[i * 3 + 1] = y; tr.pos[i * 3 + 2] = z;
      }
      tr.geo.attributes.position.needsUpdate = true;
    }
  }

  function enter({ x, y, z, yaw } = {}) {
    state.active = true;
    state.autoSoar = true;
    state.soarTime = 0;
    state.cadenceClock = 0;
    const safe = resolveEagleCollision(x ?? -24, y ?? 228, z ?? 425, 6.8);
    state.x = safe.x;
    state.y = safe.y;
    state.z = safe.z;
    state.yaw = yaw ?? -0.06;
    state.pitch = -0.05;
    state.roll = 0;
    state.yawRate = 0;
    state.speed = 36;
    root.visible = !state.firstPerson;
    windMotes.visible = true;
    trailL.line.visible = !state.firstPerson;
    trailR.line.visible = !state.firstPerson;
    resetTrails(state.x, state.y, state.z);
  }

  function exit() {
    state.active = false;
    root.visible = false;
    windMotes.visible = false;
    trailL.line.visible = false;
    trailR.line.visible = false;
  }

  function update(dt, elapsed, input, lookDelta = { yaw: 0, pitch: 0 }) {
    if (!state.active) return null;

    const manual =
      input.forward || input.backward || input.left || input.right ||
      input.climb || input.descend || input.sprint ||
      Math.abs(lookDelta.yaw) > 0.0005 || Math.abs(lookDelta.pitch) > 0.0005;

    if (manual && state.autoSoar) {
      state.autoSoar = false;
    }

    let desiredFlap = 0.0;
    let braking = 0.0;

    if (state.autoSoar) {
      // Sweeping majestic figure-8 canyon thermal glide weaving straight between the 360m Kings
      state.soarTime += dt * 0.13;
      const t = state.soarTime;
      const targetX = Math.sin(t * 1.32) * 44.0;
      const targetZ = Math.cos(t * 0.60) * 380.0 + 60.0;
      const targetY = 195.0 + Math.sin(t * 1.85 + 0.4) * 78.0;

      const dx = targetX - state.x;
      const dy = targetY - state.y;
      const dz = targetZ - state.z;
      const horiz = Math.max(1, Math.hypot(dx, dz));
      const dYaw = Math.atan2(-dx, -dz);
      let yawDiff = dYaw - state.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

      const dyawStep = yawDiff * Math.min(1, dt * 1.35);
      state.yaw += dyawStep;
      state.yawRate = dt > 0.0001 ? clamp(dyawStep / dt, -1.8, 1.8) : 0;

      const dPitch = clamp(Math.atan2(dy, horiz), -0.44, 0.40);
      state.pitch = THREE.MathUtils.lerp(state.pitch, dPitch, 1 - Math.exp(-dt * 2.0));
      state.roll = THREE.MathUtils.lerp(state.roll, clamp(-yawDiff * 1.45, -0.66, 0.66), 1 - Math.exp(-dt * 2.6));
      state.speed = THREE.MathUtils.lerp(state.speed, 40 - state.pitch * 22, 1 - Math.exp(-dt * 1.8));

      // Natural golden-eagle rhythm: 3.2s powerful beats -> 5.0s motionless outstretched glide
      state.cadenceClock = (state.cadenceClock + dt) % 8.2;
      const burst = state.cadenceClock < 3.2 ? Math.sin((state.cadenceClock / 3.2) * Math.PI) : 0.0;
      desiredFlap = clamp(burst * 0.68 + Math.max(0, state.pitch) * 1.55, 0.0, 0.95);
    } else {
      const keyTurn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
      const steerYaw = keyTurn * 1.38 * dt + lookDelta.yaw;
      const steerPitch = ((input.climb ? 1 : 0) - (input.descend ? 1 : 0)) * 1.18 * dt + lookDelta.pitch;

      state.yaw += steerYaw;
      state.yawRate = THREE.MathUtils.lerp(
        state.yawRate,
        dt > 0.0001 ? clamp(steerYaw / dt, -2.2, 2.2) : keyTurn,
        1 - Math.exp(-dt * 6.5)
      );
      state.pitch = clamp(state.pitch + steerPitch, -0.94, 0.84);

      const targetRoll = clamp(-keyTurn * 0.72 - lookDelta.yaw * 18.0, -0.88, 0.88);
      state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, 1 - Math.exp(-dt * 5.0));

      const thrust = input.forward ? (input.sprint ? 118 : 58) : input.backward ? 14 : (input.sprint ? 96 : 36);
      const diveBonus = -Math.sin(state.pitch) * 42.0;
      const targetSpd = clamp(thrust + diveBonus, 12, 138);
      state.speed = THREE.MathUtils.lerp(state.speed, targetSpd, 1 - Math.exp(-dt * 2.2));
      braking = input.backward ? 1.0 : Math.max(0, state.pitch * 0.8);

      state.cadenceClock = (state.cadenceClock + dt) % 7.5;
      const idleBurst = state.cadenceClock < 2.4 ? Math.sin((state.cadenceClock / 2.4) * Math.PI) * 0.45 : 0.0;
      if (input.climb || (input.forward && state.pitch > -0.12)) {
        desiredFlap = input.sprint ? 1.0 : 0.84;
      } else if (state.pitch < -0.26) {
        desiredFlap = 0.0; // soaring/tucking into exhilarating stoop-dive!
      } else if (input.backward) {
        desiredFlap = 0.55; // flaring air-brake wingbeats
      } else {
        desiredFlap = idleBurst;
      }
    }

    // Move along 3D velocity vector & enforce HARD non-penetrable scenario collision!
    const fx = -Math.sin(state.yaw) * Math.cos(state.pitch);
    const fy = Math.sin(state.pitch);
    const fz = -Math.cos(state.yaw) * Math.cos(state.pitch);

    const nextX = state.x + fx * state.speed * dt;
    const nextY = state.y + fy * state.speed * dt;
    const nextZ = state.z + fz * state.speed * dt;
    const safe = resolveEagleCollision(nextX, nextY, nextZ, 6.8);
    state.x = safe.x;
    state.y = safe.y;
    state.z = safe.z;

    if (safe.hitGround && state.pitch < 0.06) {
      // Natural raptor pull-up cushion skimming ridges or water surface
      state.pitch = THREE.MathUtils.lerp(state.pitch, 0.14, Math.min(1, dt * 6.5));
    }
    if (safe.hitSolid) {
      // Smoothly damp impact speed when sliding along a canyon cliff or 360m statue trunk
      state.speed = THREE.MathUtils.lerp(state.speed, Math.min(state.speed, 28), Math.min(1, dt * 5.0));
    }

    // --- Realistic Asymmetric Avian Wingbeat Biomechanics ---
    state.flapBlend = THREE.MathUtils.lerp(state.flapBlend, desiredFlap, dt > 0 ? 1 - Math.exp(-dt * 4.2) : 1);
    const targetTuck = state.pitch < -0.24 ? clamp((-state.pitch - 0.24) * 1.55 + (input.sprint ? 0.18 : 0), 0, 0.78) : 0.0;
    state.tuckBlend = THREE.MathUtils.lerp(state.tuckBlend, targetTuck, dt > 0 ? 1 - Math.exp(-dt * 4.8) : 1);

    // Weighty, majestic low-frequency wingbeat cadence fitting Landroval's colossal wingspan!
    const beatRate = 2.65 + state.flapBlend * 2.65 + (input.sprint ? 0.55 : 0);
    state.flapPhase = (state.flapPhase + dt * beatRate) % (Math.PI * 2);

    // Warp phase so DOWNSTROKE occupies 42% (powerful crisp push) & UPSTROKE occupies 58% (graceful carpal recovery)
    const pNorm = state.flapPhase / (Math.PI * 2);
    let innerWave = 0;
    let outerLag = 0;
    let carpalFold = 0;
    let wingTwist = 0;
    if (pNorm < 0.42) {
      const d = pNorm / 0.42; // 0 (top) -> 1 (bottom)
      innerWave = Math.cos(d * Math.PI); // +1 -> -1
      outerLag = Math.cos(Math.max(0, d - 0.16) * Math.PI * 1.05);
      carpalFold = 0.0; // fully extended broad wing pushing max air!
      wingTwist = -Math.sin(d * Math.PI) * 0.22; // pronate leading edge slightly downward for forward thrust!
    } else {
      const u = (pNorm - 0.42) / 0.58; // 0 (bottom) -> 1 (top)
      innerWave = -Math.cos(u * Math.PI); // -1 -> +1
      outerLag = -Math.cos(Math.max(0, u - 0.22) * Math.PI * 1.05) - Math.sin(u * Math.PI) * 0.48;
      carpalFold = Math.sin(u * Math.PI) * 0.34; // realistic bird wrist fold slicing cleanly upward!
      wingTwist = Math.sin(u * Math.PI) * 0.26; // supinate feathers open to let air slip through!
    }

    const fAmp = state.flapBlend * 0.54 * (1.0 - state.tuckBlend * 0.85);
    const soarShimmer = Math.sin(elapsed * 5.2) * 0.014 + Math.cos(elapsed * 8.7) * 0.008;
    const bankLoad = Math.abs(state.roll) * 0.12; // upward aerodynamic lift bend during banked turns!
    const dihedral = 0.09 + (1.0 - state.flapBlend) * 0.06 + bankLoad - state.tuckBlend * 0.24;

    // Subtle body vertical lift impulse at mid-downstroke (unmistakable flying weight!)
    const targetBob = state.flapBlend * -innerWave * 0.28;
    state.liftBob = THREE.MathUtils.lerp(state.liftBob, targetBob, dt > 0 ? 1 - Math.exp(-dt * 12) : 1);

    // Note: in glTF Y-up export from Blender: +X is Eagle Right, -X is Eagle Left, -Z is Forward, +Y is Up.
    const inZ = dihedral + innerWave * fAmp + soarShimmer;
    const inY = state.tuckBlend * 0.62 + carpalFold * 0.22 * state.flapBlend;
    const inX = wingTwist * state.flapBlend + braking * 0.18;

    const outZ = -0.08 + outerLag * fAmp * 0.78 + bankLoad * 0.65 + soarShimmer * 1.6;
    const outY = state.tuckBlend * 0.48 + carpalFold * 0.45 * state.flapBlend;
    const outX = wingTwist * state.flapBlend * 0.65;

    if (rig.wingInL) {
      rig.wingInL.rotation.set(inX, -inY, -inZ);
    }
    if (rig.wingInR) {
      rig.wingInR.rotation.set(inX, inY, inZ);
    }
    if (rig.wingOutL) {
      rig.wingOutL.rotation.set(outX, -outY, -outZ);
    }
    if (rig.wingOutR) {
      rig.wingOutR.rotation.set(outX, outY, outZ);
    }

    // Animate Landroval's fierce screaming head lift & hinged lower mandible jaw when triggered (`F` key)!
    if (state.screamTimer > 0) state.screamTimer = Math.max(0, state.screamTimer - dt);
    const cryEnv = state.screamTimer > 0
      ? Math.sin(Math.min(1, state.screamTimer / 1.48) * Math.PI) * (0.86 + 0.14 * Math.sin(elapsed * 42.0))
      : 0.0;

    if (rig.head) {
      rig.head.rotation.order = 'YXZ';
      rig.head.rotation.z = clamp(-state.roll * 0.58, -0.45, 0.45);
      rig.head.rotation.y = clamp(state.yawRate * 0.24 + Math.sin(elapsed * 0.85) * 0.06, -0.42, 0.42);
      rig.head.rotation.x = clamp(-state.pitch * 0.28 + Math.sin(elapsed * 1.3) * 0.03 + cryEnv * 0.24, -0.28, 0.44);
    }
    if (rig.jaw) {
      rig.jaw.rotation.x = -cryEnv * 0.62;
    }

    // Dynamic tail fan flare: fans wide & dips during braking/climbing, narrows sleekly on dives!
    const targetSpread = clamp(braking * 0.34 + state.flapBlend * 0.14 - state.tuckBlend * 0.22, -0.18, 0.38);
    state.tailSpread = THREE.MathUtils.lerp(state.tailSpread, targetSpread, dt > 0 ? 1 - Math.exp(-dt * 5.0) : 1);
    if (rig.tailFan) {
      rig.tailFan.rotation.x = clamp(-state.pitch * 0.38 - braking * 0.26 + Math.sin(elapsed * 2.4) * 0.025, -0.42, 0.36);
      rig.tailFan.rotation.z = clamp(-state.roll * 0.22, -0.25, 0.25); // tail rudder twist in turns!
    }
    if (rig.tailL) rig.tailL.rotation.y = -state.tailSpread;
    if (rig.tailR) rig.tailR.rotation.y = state.tailSpread;

    root.position.set(state.x, state.y + state.liftBob, state.z);
    root.rotation.order = 'YXZ';
    root.rotation.y = state.yaw;
    root.rotation.x = state.pitch + state.flapBlend * innerWave * 0.035;
    root.rotation.z = state.roll;
    root.visible = !state.firstPerson;

    // Update subtle high-speed wingtip condensation vortex trails during Shift boosts & steep dives
    const trailOp = state.firstPerson ? 0 : clamp((state.speed - 68) / 140, 0, 0.26);
    trailL.line.visible = trailOp > 0.01;
    trailR.line.visible = trailOp > 0.01;
    if (dt > 0 && rig.wingOutL && rig.wingOutR) {
      root.updateMatrixWorld(true);
      for (const [tr, node, loc] of [[trailL, rig.wingOutL, _tipLocalL], [trailR, rig.wingOutR, _tipLocalR]]) {
        tr.tipWorld.copy(loc).applyMatrix4(node.matrixWorld);
        for (let i = trailLen - 1; i > 0; i--) {
          tr.pos[i * 3] = tr.pos[(i - 1) * 3];
          tr.pos[i * 3 + 1] = tr.pos[(i - 1) * 3 + 1];
          tr.pos[i * 3 + 2] = tr.pos[(i - 1) * 3 + 2];
        }
        tr.pos[0] = tr.tipWorld.x;
        tr.pos[1] = tr.tipWorld.y;
        tr.pos[2] = tr.tipWorld.z;
        tr.geo.attributes.position.needsUpdate = true;
        tr.mat.opacity = trailOp;
      }
    }

    // Recycle soft circular air-motes streaming past during fast glides & dives
    const arr = sGeo.attributes.position.array;
    for (let i = 0; i < streakCount; i++) {
      const i3 = i * 3;
      arr[i3] -= fx * state.speed * dt * 1.28;
      arr[i3 + 1] -= fy * state.speed * dt * 1.28;
      arr[i3 + 2] -= fz * state.speed * dt * 1.28;
      if (Math.abs(arr[i3]) > 28 || Math.abs(arr[i3 + 1]) > 18 || Math.abs(arr[i3 + 2]) > 34) {
        arr[i3] = (Math.random() - 0.5) * 52;
        arr[i3 + 1] = (Math.random() - 0.5) * 28;
        arr[i3 + 2] = (Math.random() - 0.5) * 52;
      }
    }
    sGeo.attributes.position.needsUpdate = true;
    windMotes.position.set(state.x, state.y, state.z);
    sMat.uniforms.uOpacity.value = clamp((state.speed - 42) / 135, 0.0, 0.32);

    // Generous cinematic chase camera framing Landroval's full ~15.5m bronze-and-gold wingspan
    const camDist = state.firstPerson ? -2.4 : 13.8 + state.tuckBlend * 1.8;
    const camLift = state.firstPerson ? 0.62 : 4.25 - state.tuckBlend * 0.55;
    const sideLag = state.firstPerson ? 0 : -state.roll * 2.2;
    const rx = Math.cos(state.yaw);
    const rz = -Math.sin(state.yaw);

    // Delicate high-speed aerodynamic tremor during steep dives (>80 m/s)
    const shakeAmt = clamp((state.speed - 78) / 160, 0, 0.22);
    const shX = Math.sin(elapsed * 29.0) * shakeAmt;
    const shY = Math.cos(elapsed * 37.0) * shakeAmt;

    const camPos = new THREE.Vector3(
      state.x - fx * camDist + rx * sideLag + shX,
      state.y - fy * camDist + camLift + shY,
      state.z - fz * camDist + rz * sideLag
    );
    const camLook = new THREE.Vector3(
      state.x + fx * 68,
      state.y + fy * 68 + (state.firstPerson ? 0 : 1.35),
      state.z + fz * 68
    );
    // Wider panoramic soaring FOV (62 -> 80 deg during exhilarating dives!)
    const fov = 62 + clamp((state.speed - 36) * 0.24, 0, 18);

    return { camPos, camLook, fov, roll: state.roll * 0.24 };
  }

  return { state, enter, exit, triggerScream, update, model: { group: root } };
}
