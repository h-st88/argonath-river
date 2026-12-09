import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { loadAllTextures } from './textures.js';
import { createSkyAndLighting } from './skyAndLighting.js';
import { createRiverWater } from './water.js';
import { createArgonathStatues } from './statues.js';
import { createEnvironment } from './environment.js';
import { createBoats } from './boat.js';
import { createFlyableEagle } from './eagle.js';
import { createRiverAudio } from './audio.js';
import { getZoneName, getCaveTunnelInfo, RIVER_BOUNDS, clamp, resolveCameraCollision } from './river.js';

const BOAT_HINT = 'WASD row · Shift speed · Drag look · F horn · E eagle · T tour · Space drift · H hide';
const EAGLE_HINT = 'WASD soar · Shift boost · Drag steer · Space climb · C dive · F cry · V first-person · T tour · E exit';
const OVERLOOK_HINT = 'WASD walk inside shrine · Shift jog · Drag look · F horn · E eagle · T tour · H hide';

const LANDMARK_SUBTITLES = {
  'The Gate of Kings': 'Anárion & Isildur · Pillars of the Argonath',
  'The Vault of Elendil': 'Secret West Cavern · Shrine of the Star-Crown',
  'Grotto of the Stars': 'Secret East Sea-Cave · Passage to Nen Hithoel',
  'Watch-Shrine Overlook': 'Eastern Cliff Pavilion · 112m Above the Anduin',
  'Lake Nen Hithoel': 'Southern Waters · Tol Brandir Ahead',
};

// 35mm cinema split-tone color grade, subtle contrast lift, radial lens vignette & organic micro-grain
const CinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVignette: { value: 0.28 },
    uWarmth: { value: 0.08 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uWarmth;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 col = tex.rgb;

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(-0.015, 0.005, 0.020) * (1.0 - smoothstep(0.0, 0.45, lum));
      vec3 highTint = vec3(0.030, 0.013, -0.016) * smoothstep(0.45, 1.15, lum) * (0.4 + uWarmth * 8.5);
      col = max(vec3(0.0), col + shadowTint + highTint);

      vec2 p = vUv * 2.0 - 1.0;
      float vig = 1.0 - dot(p * vec2(0.88, 0.94), p * vec2(0.88, 0.94)) * uVignette;
      col *= clamp(vig, 0.60, 1.0);

      col = max(vec3(0.0), col + (rand(vUv + fract(uTime * 0.13)) - 0.5) * 0.010);
      gl_FragColor = vec4(col, tex.a);
    }
  `,
};

async function boot() {
  const params = new URLSearchParams(window.location.search);
  const initialMode = ['dawn', 'glacial', 'starlight'].includes(params.get('mode')) ? params.get('mode') : 'dawn';
  const rawCam = params.get('cam') === 'overhead' ? 'chase' : params.get('cam');
  const initialCam = ['bow', 'chase', 'overlook', 'eagle'].includes(rawCam) ? rawCam : 'bow';
  const startZParam = params.has('z') ? Number(params.get('z')) : RIVER_BOUNDS.startZ;
  const startXParam = params.has('x') ? Number(params.get('x')) : null;
  const boatYawParam = params.has('byaw') ? Number(params.get('byaw')) : null;
  const owxParam = params.has('owx') ? Number(params.get('owx')) : null;
  const owzParam = params.has('owz') ? Number(params.get('owz')) : null;
  const startTourParam = params.get('tour') === '1';
  const startEntered =
    startTourParam || params.get('entered') === '1' || params.get('hud') === '0' || params.has('cam') || params.has('mode') || params.has('z') || params.has('x');
  const startHudHidden = params.get('hud') === '0';
  const pitchParam = params.has('pitch') ? Number(params.get('pitch')) : null;
  const yawParam = params.has('yaw') ? Number(params.get('yaw')) : null;
  const hasEagleCoords = params.has('ex') || params.has('ey') || params.has('ez');

  const canvas = document.getElementById('scene-canvas');
  const loaderEl = document.getElementById('loader');
  const titleOverlay = document.getElementById('title-overlay');
  const enterBtn = document.getElementById('enter-btn');
  const tourIntroBtn = document.getElementById('tour-intro-btn');
  const hudEl = document.getElementById('hud');
  const wordmarkBtn = document.getElementById('wordmark-btn');
  const zoneReadout = document.getElementById('zone-readout');
  const tourBtn = document.getElementById('tour-btn');
  const tourLabel = document.getElementById('tour-label');
  const callBtn = document.getElementById('call-btn');
  const callLabel = document.getElementById('call-label');
  const callIcon = document.getElementById('call-icon');
  const cruiseBtn = document.getElementById('cruise-btn');
  const cruiseLabel = document.getElementById('cruise-label');
  const audioBtn = document.getElementById('audio-btn');
  const audioLabel = document.getElementById('audio-label');
  const audioIcon = document.getElementById('audio-icon');
  const controlsBtn = document.getElementById('controls-btn');
  const controlsPanel = document.getElementById('controls-panel');
  const controlsCloseBtn = document.getElementById('controls-close-btn');
  const hideHudBtn = document.getElementById('hide-hud-btn');
  const revealHudBtn = document.getElementById('reveal-hud-btn');
  const controlsHint = document.getElementById('controls-hint');
  const zoneBanner = document.getElementById('zone-banner');
  const zoneBannerTitle = document.getElementById('zone-banner-title');
  const zoneBannerSub = document.getElementById('zone-banner-sub');
  const tourCaption = document.getElementById('tour-caption');
  const tourActLabel = document.getElementById('tour-act-label');
  const tourProgressFill = document.getElementById('tour-progress-fill');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // EffectComposer renders to offscreen RT; avoiding unused canvas MSAA saves Metal blit bandwidth!
    powerPreference: 'high-performance',
  });
  renderer.info.autoReset = false;
  const maxDpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let currentDpr = params.has('dpr') ? clamp(Number(params.get('dpr')), 0.75, 2) : maxDpr;
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  // Wider panoramic cinema FOV (58 deg desktop) + extended 4800m far plane for 3.6km gorge & Eagle flight
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.18, 4800);

  const textures = await loadAllTextures(renderer);
  const sky = createSkyAndLighting(scene, renderer, textures);
  const water = createRiverWater(scene);

  // Stream Landroval in the background unless starting directly in Eagle or Tour mode (faster first-frame Bow render!)
  let eagle = null;
  const eaglePromise = createFlyableEagle(scene, renderer).then((loaded) => {
    eagle = loaded;
    return loaded;
  });

  const coreLoads = [
    createArgonathStatues(scene, renderer, textures),
    createEnvironment(scene, renderer, textures),
    createBoats(scene, renderer, textures),
  ];
  if (initialCam === 'eagle' || startTourParam) {
    coreLoads.push(eaglePromise);
  }
  const [statues, env, boats] = await Promise.all(coreLoads);
  const audio = createRiverAudio();

  sky.setMode(initialMode, true);
  boats.resetToStart(
    Number.isFinite(startZParam) ? startZParam : RIVER_BOUNDS.startZ,
    Number.isFinite(startXParam) ? startXParam : null,
    Number.isFinite(boatYawParam) ? boatYawParam : null
  );
  if (params.get('drift') === '0' || Number.isFinite(startXParam)) boats.state.autoCruise = false;

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(currentDpr);
  composer.addPass(new RenderPass(scene, camera));

  // Half-resolution bloom pyramid: 4x faster GPU blur with identical soft atmospheric halation!
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(256, Math.floor(window.innerWidth * 0.5)), Math.max(256, Math.floor(window.innerHeight * 0.5))),
    sky.state.bloomStrength,
    0.58,
    sky.state.bloomThreshold
  );
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(CinemaGradeShader);
  composer.addPass(gradePass);
  composer.addPass(new OutputPass());

  water.resize(window.innerWidth, window.innerHeight);

  let hasEntered = startEntered;
  let hudHidden = startHudHidden;
  let cameraMode = initialCam;
  let lastNonEagleMode = initialCam === 'eagle' ? 'bow' : initialCam;
  let manualFovOffset = 0;
  let callRingTimeout = null;
  let controlsOpen = false;

  const overlookWalk = {
    lx: Number.isFinite(owxParam) ? owxParam : 1.6,
    lz: Number.isFinite(owzParam) ? owzParam : 2.6,
    vx: 0,
    vz: 0,
    bobPhase: 0,
    lastStepSin: 0,
    bobAmt: 0,
  };

  const look = {
    yaw: Number.isFinite(yawParam) ? yawParam : 0,
    pitch: Number.isFinite(pitchParam) ? pitchParam : 0,
    targetYaw: Number.isFinite(yawParam) ? yawParam : 0,
    targetPitch: Number.isFinite(pitchParam) ? pitchParam : 0,
    eagleDeltaYaw: 0,
    eagleDeltaPitch: 0,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  const input = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    climb: false,
    descend: false,
  };

  const modeRadio = document.getElementById(`mode-${initialMode}`);
  if (modeRadio) modeRadio.checked = true;
  const camRadio = document.getElementById(`cam-${initialCam}`);
  if (camRadio) camRadio.checked = true;

  function syncHudVisibility() {
    if (!hasEntered) {
      titleOverlay.classList.remove('is-dismissed');
      hudEl.classList.add('hud-hidden');
      hudEl.setAttribute('aria-hidden', 'true');
      revealHudBtn.classList.remove('is-visible');
      return;
    }
    titleOverlay.classList.add('is-dismissed');
    if (hudHidden) {
      hudEl.classList.add('hud-hidden');
      hudEl.setAttribute('aria-hidden', 'true');
      revealHudBtn.classList.add('is-visible');
    } else {
      hudEl.classList.remove('hud-hidden');
      hudEl.setAttribute('aria-hidden', 'false');
      revealHudBtn.classList.remove('is-visible');
    }
  }

  function syncCruiseUI() {
    if (cameraMode === 'eagle' && eagle) {
      const active = eagle.state.autoSoar;
      cruiseBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
      cruiseLabel.textContent = active ? 'Auto soar' : 'Manual flight';
      return;
    }
    const active = boats.state.autoCruise;
    cruiseBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    cruiseLabel.textContent = active ? 'Auto drift' : 'Manual helm';
  }

  function syncHintUI() {
    controlsHint.textContent =
      cameraMode === 'eagle' ? EAGLE_HINT : cameraMode === 'overlook' ? OVERLOOK_HINT : BOAT_HINT;
    controlsHint.classList.remove('is-quiet');
  }

  function syncCallUI() {
    if (!callBtn) return;
    const isEagle = cameraMode === 'eagle';
    callLabel.textContent = isEagle ? 'Eagle cry' : 'Sound horn';
    callBtn.title = isEagle ? 'Landroval eagle cry (F)' : 'Sound the Horn of Gondor (F)';
    callBtn.setAttribute('aria-label', callBtn.title);
    callIcon.innerHTML = isEagle
      ? `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 11.5c3-4 5.5-5 7.5-2.5 2-2.5 4.5-1.5 7.5 2.5"/><path d="M6.2 12.2c1.4-1.2 2.6-1.2 3.8.3 1.2-1.5 2.4-1.5 3.8-.3"/><path d="M10 4.2v2.2m-3.2-.8l1.1 1.6m5.3-1.6l-1.1 1.6"/></svg>`
      : `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13.5c4.5 0 8.5-2.5 11.5-7l2.5 4.5c-4.5 2.5-8.8 4-14 4v-1.5z"/><path d="M15.8 5.2a3.2 3.2 0 0 1 1.4 3.6"/></svg>`;
  }

  function setControlsOpen(open) {
    controlsOpen = Boolean(open);
    if (controlsPanel) {
      controlsPanel.classList.toggle('is-open', controlsOpen);
      controlsPanel.setAttribute('aria-hidden', controlsOpen ? 'false' : 'true');
    }
    if (controlsBtn) {
      controlsBtn.setAttribute('aria-pressed', controlsOpen ? 'true' : 'false');
      controlsBtn.setAttribute('aria-expanded', controlsOpen ? 'true' : 'false');
    }
  }

  function triggerCallAction() {
    if (cameraMode === 'eagle' && eagle) {
      audio.playEagleScream();
      eagle.triggerScream();
    } else {
      audio.playHornOfGondor();
    }
    if (env.flareBirds) env.flareBirds();
    if (callBtn) {
      callBtn.classList.remove('is-ringing');
      void callBtn.offsetWidth;
      callBtn.classList.add('is-ringing');
      if (callRingTimeout) clearTimeout(callRingTimeout);
      callRingTimeout = setTimeout(() => {
        callBtn.classList.remove('is-ringing');
      }, 1700);
    }
  }

  let zoneBannerTimeout = null;
  let lastBannerZone = '';
  function showZoneBanner(zone) {
    if (!zoneBanner || !hasEntered || hudHidden || tour.active) return;
    const sub = LANDMARK_SUBTITLES[zone];
    if (!sub || zone === lastBannerZone) return;
    lastBannerZone = zone;
    zoneBannerTitle.textContent = zone;
    zoneBannerSub.textContent = sub;
    zoneBanner.classList.add('is-visible');
    zoneBanner.setAttribute('aria-hidden', 'false');
    if (zoneBannerTimeout) clearTimeout(zoneBannerTimeout);
    zoneBannerTimeout = setTimeout(() => {
      zoneBanner.classList.remove('is-visible');
      zoneBanner.setAttribute('aria-hidden', 'true');
    }, 3400);
  }

  function hideZoneBanner() {
    if (!zoneBanner) return;
    zoneBanner.classList.remove('is-visible');
    zoneBanner.setAttribute('aria-hidden', 'true');
    if (zoneBannerTimeout) clearTimeout(zoneBannerTimeout);
  }

  // Guided 44-second 4-act Cinematic Tour showcasing Bow ranger IK, Landroval flight, Vault of Elendil & Starlight Overlook
  const TOUR_DURATION = 44.0;
  const tour = {
    active: false,
    time: 0,
    act: 0,
    hornFired: false,
    cryFired: false,
    starlightFired: false,
    eagleLookDelta: { yaw: 0, pitch: 0 },
    eagleInput: { forward: false, backward: false, left: false, right: false, sprint: false, climb: false, descend: false },
    boatInput: { forward: false, backward: false, left: false, right: false, sprint: false, climb: false, descend: false },
  };

  function syncTourUI() {
    if (tourBtn) {
      tourBtn.setAttribute('aria-pressed', tour.active ? 'true' : 'false');
      if (tourLabel) tourLabel.textContent = tour.active ? 'Stop tour' : 'Tour';
    }
    if (tourCaption) {
      const show = tour.active && !hudHidden;
      tourCaption.classList.toggle('is-visible', show);
      tourCaption.setAttribute('aria-hidden', show ? 'false' : 'true');
    }
  }

  function stopTour() {
    if (!tour.active) return;
    tour.active = false;
    syncTourUI();
    syncCruiseUI();
  }

  function enterTourAct(actIdx) {
    tour.act = actIdx;
    if (actIdx === 1) {
      setAtmosphereMode('dawn');
      sky.setMode('dawn', true);
      boats.resetToStart(490, 0, 0);
      boats.state.autoCruise = true;
      setCameraMode('bow', true);
      look.yaw = 0; look.targetYaw = 0;
      look.pitch = 0.08; look.targetPitch = 0.08;
      if (tourActLabel) tourActLabel.textContent = 'I · Dawn Approach & Skinned Ranger';
    } else if (actIdx === 2) {
      setCameraMode('eagle', true, { x: 0, y: 212, z: 540, yaw: 0 });
      if (eagle) {
        eagle.state.autoSoar = false;
        eagle.state.speed = 54;
        eagle.state.pitch = 0.0;
        eagle.state.roll = 0;
      }
      camInitialized = false;
      if (tourActLabel) tourActLabel.textContent = 'II · Landroval Between the Kings';
    } else if (actIdx === 3) {
      boats.resetToStart(460, -124, Math.PI * 0.5);
      boats.state.autoCruise = false;
      boats.state.vx = -7.5;
      boats.state.vz = 0;
      boats.state.speed = 7.5;
      setCameraMode('bow', true);
      look.yaw = 0; look.targetYaw = 0;
      look.pitch = 0.12; look.targetPitch = 0.12;
      camInitialized = false;
      if (tourActLabel) tourActLabel.textContent = 'III · Secret Cavern — Vault of Elendil';
    } else if (actIdx === 4) {
      overlookWalk.lx = -2.2;
      overlookWalk.lz = -2.6;
      overlookWalk.vx = 0;
      overlookWalk.vz = 0;
      setCameraMode('overlook', true);
      look.yaw = -0.22; look.targetYaw = -0.22;
      look.pitch = 0.06; look.targetPitch = 0.06;
      camInitialized = false;
      if (tourActLabel) tourActLabel.textContent = 'IV · Watch-Shrine Overlook & Starlight';
    }
    syncCruiseUI();
  }

  async function startTour(startMusic = true) {
    await eaglePromise;
    enterRiver(startMusic);
    hideZoneBanner();
    tour.active = true;
    tour.time = 0;
    tour.act = 0;
    tour.hornFired = false;
    tour.cryFired = false;
    tour.starlightFired = false;
    enterTourAct(1);
    syncTourUI();
  }

  function updateTour(dt) {
    if (!tour.active) return;
    tour.time += dt;
    const t = tour.time;
    if (tourProgressFill) {
      tourProgressFill.style.width = `${clamp((t / TOUR_DURATION) * 100, 0, 100).toFixed(1)}%`;
    }
    if (t >= TOUR_DURATION) {
      stopTour();
      return;
    }

    tour.eagleLookDelta.yaw = 0;
    tour.eagleLookDelta.pitch = 0;
    tour.eagleInput.forward = false;
    tour.eagleInput.sprint = false;
    tour.boatInput.forward = false;

    if (t < 11.0) {
      if (tour.act !== 1) enterTourAct(1);
      // 0..3.0s approach -> 3.0..6.8s arc smoothly over pointed Lothlorien hood & IK oars -> 6.8..11.0s gaze skyward & blow Horn!
      if (t < 3.0) {
        look.targetPitch = 0.08;
        look.targetYaw = Math.sin(t * 0.45) * 0.05;
      } else if (t < 6.8) {
        const u = clamp((t - 3.0) / 1.4, 0, 1);
        const ease = u * u * (3 - 2 * u);
        look.targetPitch = THREE.MathUtils.lerp(0.08, -1.18, ease);
        look.targetYaw = Math.sin((t - 3.0) * 0.7) * 0.06;
      } else {
        const u = clamp((t - 6.8) / 1.6, 0, 1);
        const ease = u * u * (3 - 2 * u);
        look.targetPitch = THREE.MathUtils.lerp(-1.18, 0.24, ease);
        look.targetYaw = 0;
        if (t >= 7.7 && !tour.hornFired) {
          tour.hornFired = true;
          triggerCallAction();
        }
      }
    } else if (t < 22.0) {
      if (tour.act !== 2) enterTourAct(2);
      if (eagle) {
        const u = (t - 11.0) / 11.0;
        eagle.state.autoSoar = false;
        // Center-chasm S-curve strictly within x in [-12, +12] gliding directly between Anarion & Isildur's faces & raised palms!
        tour.eagleInput.forward = true;
        tour.eagleInput.sprint = u > 0.34 && u < 0.72;
        const targetX = Math.sin(u * Math.PI * 1.4) * 12.0;
        const targetY = 210.0 + Math.sin(u * Math.PI) * 16.0;
        const desiredYaw = clamp(Math.atan2(-(targetX - eagle.state.x), 85.0), -0.32, 0.32);
        const desiredPitch = clamp(Math.atan2(targetY - eagle.state.y, 90.0), -0.18, 0.18);
        tour.eagleLookDelta.yaw = (desiredYaw - eagle.state.yaw) * Math.min(1, dt * 3.2);
        tour.eagleLookDelta.pitch = (desiredPitch - eagle.state.pitch) * Math.min(1, dt * 3.0);
        if (t >= 14.4 && !tour.cryFired) {
          tour.cryFired = true;
          triggerCallAction();
        }
      }
    } else if (t < 32.0) {
      if (tour.act !== 3) enterTourAct(3);
      const u = clamp((t - 22.0) / 10.0, 0, 1);
      // Physically row west into The Vault of Elendil lagoon so IK gloves, oars & splashes stay alive!
      tour.boatInput.forward = boats.state.x > -236;
      boats.state.yaw = THREE.MathUtils.lerp(boats.state.yaw, Math.PI * 0.5, 1 - Math.exp(-dt * 3.0));
      boats.state.vz = THREE.MathUtils.lerp(boats.state.vz, (455 - boats.state.z) * 0.45, 1 - Math.exp(-dt * 2.4));
      look.targetYaw = Math.sin(u * Math.PI * 1.6) * 0.28;
      look.targetPitch = 0.12 + Math.sin(u * Math.PI) * 0.14;
    } else {
      if (tour.act !== 4) enterTourAct(4);
      const u = clamp((t - 32.0) / 12.0, 0, 1);
      if (t >= 32.5 && !tour.starlightFired) {
        tour.starlightFired = true;
        setAtmosphereMode('starlight');
      }
      look.targetYaw = THREE.MathUtils.lerp(-0.22, 0.20, u * u * (3 - 2 * u));
      look.targetPitch = THREE.MathUtils.lerp(0.06, 0.26, u);
    }
  }

  function syncAudioUI(on) {
    audioBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    audioLabel.textContent = on ? 'Music on' : 'Music off';
    audioIcon.innerHTML = on
      ? `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 4.5L5.5 8H3v4h2.5l4 3.5v-11z"/><path d="M13.2 7.2a4.2 4.2 0 0 1 0 5.6"/><path d="M15.7 4.8a7.4 7.4 0 0 1 0 10.4"/></svg>`
      : `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 4.5L5.5 8H3v4h2.5l4 3.5v-11z"/><path d="M13.5 7.5l3 5m0-5l-3 5"/></svg>`;
  }

  function enterRiver(startMusic = true) {
    if (hasEntered) return;
    hasEntered = true;
    syncHudVisibility();
    syncCruiseUI();
    if (startMusic && !audio.isEnabled()) {
      syncAudioUI(audio.setEnabled(true));
    }
  }

  function setCameraMode(mode, resetLook = true, eagleSpawn = null) {
    if (mode === 'overhead') mode = 'chase';
    if (mode === 'eagle' && !eagle) {
      eaglePromise.then(() => setCameraMode('eagle', resetLook, eagleSpawn));
      return;
    }
    const prevMode = cameraMode;
    cameraMode = mode;
    if (mode !== 'eagle') lastNonEagleMode = mode;
    const radio = document.getElementById(`cam-${mode}`);
    if (radio) radio.checked = true;

    if (mode === 'eagle' && prevMode !== 'eagle') {
      eagle.enter(
        eagleSpawn || {
          x: -24,
          y: 235,
          z: Math.min(480, Math.max(260, boats.state.z - 80)),
          yaw: -0.06,
        }
      );
      camera.up.set(0, 1, 0);
    } else if (mode !== 'eagle' && prevMode === 'eagle' && eagle) {
      eagle.exit();
      camera.up.set(0, 1, 0);
    }

    if (mode === 'overlook' && prevMode !== 'overlook') {
      overlookWalk.vx = 0;
      overlookWalk.vz = 0;
      overlookWalk.bobAmt = 0;
    }

    if (resetLook) {
      look.targetYaw = 0;
      look.targetPitch = 0;
      look.eagleDeltaYaw = 0;
      look.eagleDeltaPitch = 0;
    }
    syncCruiseUI();
    syncHintUI();
    syncCallUI();
  }

  function setAtmosphereMode(mode) {
    sky.setMode(mode, false);
    const radio = document.getElementById(`mode-${mode}`);
    if (radio) radio.checked = true;
  }

  if (initialCam === 'eagle') {
    eagle.enter({
      x: params.has('ex') ? Number(params.get('ex')) : -24,
      y: params.has('ey') ? Number(params.get('ey')) : 228,
      z: params.has('ez') ? Number(params.get('ez')) : 410,
      yaw: params.has('eyaw') ? Number(params.get('eyaw')) : -0.06,
    });
    if (params.has('epitch')) eagle.state.pitch = Number(params.get('epitch'));
    if (params.get('efp') === '1') eagle.state.firstPerson = true;
    if (hasEagleCoords || params.get('freeze') === '1') {
      eagle.state.autoSoar = false;
      eagle.state.speed = 36;
    }
  }

  enterBtn.addEventListener('click', () => enterRiver(true));
  if (tourIntroBtn) tourIntroBtn.addEventListener('click', () => startTour(true));
  if (tourBtn) {
    tourBtn.addEventListener('click', () => {
      if (tour.active) stopTour();
      else startTour(true);
    });
  }

  wordmarkBtn.addEventListener('click', () => {
    stopTour();
    if (cameraMode === 'eagle' && eagle) {
      eagle.enter({ x: -24, y: 235, z: 430, yaw: -0.06 });
    } else if (cameraMode === 'overlook') {
      overlookWalk.lx = 1.6;
      overlookWalk.lz = 2.6;
      overlookWalk.vx = 0;
      overlookWalk.vz = 0;
      look.targetYaw = 0;
      look.targetPitch = 0;
    } else {
      boats.resetToStart(RIVER_BOUNDS.startZ);
      boats.state.autoCruise = true;
      look.targetYaw = 0;
      look.targetPitch = 0;
    }
    syncCruiseUI();
  });

  if (callBtn) callBtn.addEventListener('click', () => triggerCallAction());

  cruiseBtn.addEventListener('click', () => {
    stopTour();
    if (cameraMode === 'eagle' && eagle) {
      eagle.state.autoSoar = !eagle.state.autoSoar;
    } else {
      boats.state.autoCruise = !boats.state.autoCruise;
    }
    syncCruiseUI();
  });

  audioBtn.addEventListener('click', () => syncAudioUI(audio.toggle()));
  if (controlsBtn) controlsBtn.addEventListener('click', () => setControlsOpen(!controlsOpen));
  if (controlsCloseBtn) controlsCloseBtn.addEventListener('click', () => setControlsOpen(false));
  hideHudBtn.addEventListener('click', () => { hudHidden = true; setControlsOpen(false); syncHudVisibility(); syncTourUI(); hideZoneBanner(); });
  revealHudBtn.addEventListener('click', () => { hudHidden = false; syncHudVisibility(); syncTourUI(); });

  document.querySelectorAll('input[name="atmosphere"]').forEach((el) => {
    el.addEventListener('change', (e) => { if (e.target.checked) setAtmosphereMode(e.target.value); });
  });
  document.querySelectorAll('input[name="camera"]').forEach((el) => {
    el.addEventListener('change', (e) => { if (e.target.checked) { stopTour(); setCameraMode(e.target.value); } });
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName) && e.target.type !== 'radio') return;
    const code = e.code;
    if (code === 'Escape' && controlsOpen) {
      setControlsOpen(false);
      return;
    }
    if ((e.key === '?' || code === 'Slash') && hasEntered) {
      setControlsOpen(!controlsOpen);
      return;
    }
    if (code === 'KeyT') {
      if (e.repeat) return;
      if (tour.active) stopTour();
      else startTour(true);
      return;
    }
    if (code === 'KeyW' || code === 'ArrowUp') { stopTour(); input.forward = true; enterRiver(true); controlsHint.classList.add('is-quiet'); }
    else if (code === 'KeyS' || code === 'ArrowDown') { stopTour(); input.backward = true; enterRiver(true); controlsHint.classList.add('is-quiet'); }
    else if (code === 'KeyA' || code === 'ArrowLeft') { stopTour(); input.left = true; enterRiver(true); controlsHint.classList.add('is-quiet'); }
    else if (code === 'KeyD' || code === 'ArrowRight') { stopTour(); input.right = true; enterRiver(true); controlsHint.classList.add('is-quiet'); }
    else if (code === 'ShiftLeft' || code === 'ShiftRight') input.sprint = true;
    else if (code === 'KeyE') {
      if (e.repeat) return;
      stopTour();
      enterRiver(true);
      setCameraMode(cameraMode === 'eagle' ? lastNonEagleMode : 'eagle');
    } else if (code === 'KeyF') {
      if (e.repeat) return;
      enterRiver(true);
      triggerCallAction();
    } else if ((code === 'KeyC' || code === 'ControlLeft') && cameraMode === 'eagle') { stopTour(); input.descend = true; controlsHint.classList.add('is-quiet'); }
    else if (code === 'Space') {
      e.preventDefault();
      stopTour();
      if (!hasEntered) {
        enterRiver(true);
      } else if (cameraMode === 'eagle') {
        input.climb = true;
        controlsHint.classList.add('is-quiet');
      } else {
        boats.state.autoCruise = !boats.state.autoCruise;
        syncCruiseUI();
      }
    } else if (code === 'Enter' && !hasEntered) enterRiver(true);
    else if (code === 'KeyH' && hasEntered) { hudHidden = !hudHidden; if (hudHidden) setControlsOpen(false); syncHudVisibility(); syncTourUI(); if (hudHidden) hideZoneBanner(); }
    else if (code === 'KeyM') syncAudioUI(audio.toggle());
    else if (code === 'KeyV' && cameraMode === 'eagle' && eagle) {
      eagle.state.firstPerson = !eagle.state.firstPerson;
    } else if (code === 'Digit1') { stopTour(); setCameraMode('bow'); }
    else if (code === 'Digit2') { stopTour(); setCameraMode('chase'); }
    else if (code === 'Digit3') { stopTour(); setCameraMode('overlook'); }
    else if (code === 'Digit4') { stopTour(); enterRiver(true); setCameraMode('eagle'); }
    else if (code === 'KeyQ') {
      const order = ['dawn', 'glacial', 'starlight'];
      setAtmosphereMode(order[(order.indexOf(sky.state.targetMode) + 1) % order.length]);
    } else if (code === 'KeyR') {
      stopTour();
      if (cameraMode === 'eagle' && eagle) {
        eagle.enter({ x: -24, y: 235, z: 430, yaw: -0.06 });
        syncCruiseUI();
      } else if (cameraMode === 'overlook') {
        overlookWalk.lx = 1.6;
        overlookWalk.lz = 2.6;
        overlookWalk.vx = 0;
        overlookWalk.vz = 0;
        look.targetYaw = 0; look.targetPitch = 0;
      } else {
        boats.resetToStart(RIVER_BOUNDS.startZ);
        look.targetYaw = 0; look.targetPitch = 0;
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    const code = e.code;
    if (code === 'KeyW' || code === 'ArrowUp') input.forward = false;
    else if (code === 'KeyS' || code === 'ArrowDown') input.backward = false;
    else if (code === 'KeyA' || code === 'ArrowLeft') input.left = false;
    else if (code === 'KeyD' || code === 'ArrowRight') input.right = false;
    else if (code === 'ShiftLeft' || code === 'ShiftRight') input.sprint = false;
    else if (code === 'Space') input.climb = false;
    else if (code === 'KeyC' || code === 'ControlLeft') input.descend = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (controlsOpen) setControlsOpen(false);
    look.dragging = true;
    look.lastX = e.clientX;
    look.lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!look.dragging) return;
    const dx = e.clientX - look.lastX;
    const dy = e.clientY - look.lastY;
    if (tour.active && Math.hypot(dx, dy) > 4) stopTour();
    look.lastX = e.clientX;
    look.lastY = e.clientY;
    if (cameraMode === 'eagle') {
      look.eagleDeltaYaw -= dx * 0.0042;
      look.eagleDeltaPitch -= dy * 0.0036;
      controlsHint.classList.add('is-quiet');
    } else {
      look.targetYaw -= dx * 0.0042;
      // Smooth full look-down (-1.34 rad) arcs gently over the boatman's pointed Lothlorien hood, hair, arms, oars & boots!
      look.targetPitch = clamp(look.targetPitch + dy * 0.0038, -1.34, 1.24);
    }
  });
  const endDrag = () => { look.dragging = false; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    manualFovOffset = clamp(manualFovOffset + e.deltaY * 0.015, -14, 22);
  }, { passive: false });

  canvas.addEventListener('dblclick', () => {
    look.targetYaw = 0; look.targetPitch = 0; manualFovOffset = 0;
  });

  document.querySelectorAll('.touch-key').forEach((btn) => {
    const key = btn.dataset.key;
    const press = (e) => { e.preventDefault(); input[key] = true; btn.classList.add('is-active'); enterRiver(true); };
    const release = (e) => { e.preventDefault(); input[key] = false; btn.classList.remove('is-active'); };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointerleave', release);
    btn.addEventListener('pointercancel', release);
  });

  const smoothCamPos = new THREE.Vector3();
  const smoothCamLook = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  let smoothRoll = 0;
  let camInitialized = false;

  function updateCamera(dt, elapsed, eaglePose, instant = false) {
    const lk = instant ? 1 : 1 - Math.exp(-dt * 8.0);
    look.yaw = THREE.MathUtils.lerp(look.yaw, look.targetYaw, lk);
    look.pitch = THREE.MathUtils.lerp(look.pitch, look.targetPitch, lk);

    const bs = boats.state;
    const fx = -Math.sin(bs.yaw);
    const fz = -Math.cos(bs.yaw);
    const rx = Math.cos(bs.yaw);
    const rz = -Math.sin(bs.yaw);

    // Crane neck dramatically skyward as your tiny skiff glides right under the 360m Kings!
    const approachAwe =
      bs.z > -60 && bs.z < 520
        ? Math.exp(-Math.pow((bs.z - 105) / 195, 2)) * 0.36
        : 0;

    let baseFov = 58;
    let targetRoll = 0;

    if (cameraMode === 'eagle' && eaglePose) {
      baseFov = window.innerWidth < 640 ? eaglePose.fov + 10 : eaglePose.fov;
      desiredPos.copy(eaglePose.camPos);
      desiredLook.copy(eaglePose.camLook);
      targetRoll = eaglePose.roll || 0;
    } else if (cameraMode === 'bow') {
      // Dynamic over-the-hood Bow perspective rigidly locked to the moving boat (zero lag at any speed!):
      // Looking forward -> sits cleanly in front of the hood (0, 1.54, +0.40) for unobstructed Argonath Kings & swan prow views.
      // Looking down -> smoothly arcs up & slightly back to (0, 1.82, +0.66) so you clearly see the top of the boatman's
      // head, dark hair peeking under the pointed Lothlorien cloak hood, draped shoulders, leather vambraces, 5-fingered gloves & boots!
      baseFov = window.innerWidth < 640 ? 68 : 60;
      const totalYaw = bs.yaw + look.yaw;
      const inDeepCave = getCaveTunnelInfo(bs.x, bs.z).inDeepZone;
      const basePitch = inDeepCave ? 0.04 : bs.z > -80 ? 0.14 + approachAwe : 0.03;
      const totalPitch = clamp(basePitch + look.pitch, -1.24, 1.24);

      const downT = clamp((-totalPitch - 0.22) / 0.88, 0, 1);
      const easeDown = downT * downT * (3 - 2 * downT);
      const localEyeY = THREE.MathUtils.lerp(1.54, 1.82, easeDown);
      const localEyeZ = THREE.MathUtils.lerp(0.40, 0.66, easeDown);

      boats.playerSkiff.group.updateMatrixWorld();
      desiredPos.set(0, localEyeY, localEyeZ).applyMatrix4(boats.playerSkiff.group.matrixWorld);

      const lx = -Math.sin(totalYaw) * Math.cos(totalPitch);
      const ly = Math.sin(totalPitch);
      const lz = -Math.cos(totalYaw) * Math.cos(totalPitch);
      desiredLook.set(desiredPos.x + lx * 120, desiredPos.y + ly * 120, desiredPos.z + lz * 120);
    } else if (cameraMode === 'chase') {
      baseFov = window.innerWidth < 640 ? 68 : 58;
      const orbitYaw = bs.yaw + look.yaw;
      const dist = 14.8;
      const elev = 4.6 - look.pitch * 4.2;
      desiredPos.set(
        bs.x + Math.sin(orbitYaw) * dist,
        bs.y + clamp(elev, 1.8, 30.0),
        bs.z + Math.cos(orbitYaw) * dist
      );
      const lookY = bs.y + 12.0 + approachAwe * 64 + look.pitch * 48;
      desiredLook.set(
        bs.x - Math.sin(orbitYaw) * 48,
        lookY,
        bs.z - Math.cos(orbitYaw) * 48
      );
    } else {
      // 'overlook': Walkable first-person floor inside the carved 112m Gondorian Watch-Shrine
      baseFov = window.innerWidth < 640 ? 72 : 64;
      const px = env.pavilionPos.x;
      const py = env.pavilionPos.y;
      const pz = env.pavilionPos.z;
      const pScale = env.pavScale || 1.6;
      const pRot = env.pavRotY || -0.44;
      const baseYaw = 0.44;
      const totalYaw = baseYaw + look.yaw;
      const totalPitch = clamp(0.08 + look.pitch, -1.18, 0.96);

      if (!instant && hasEntered) {
        let mf = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
        let mr = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        const mLen = Math.hypot(mf, mr);
        if (mLen > 1) { mf /= mLen; mr /= mLen; }

        const walkSpd = input.sprint ? 8.6 : 4.8;
        const wfx = -Math.sin(totalYaw);
        const wfz = -Math.cos(totalYaw);
        const wrx = Math.cos(totalYaw);
        const wrz = -Math.sin(totalYaw);
        const tvx = (wfx * mf + wrx * mr) * walkSpd;
        const tvz = (wfz * mf + wrz * mr) * walkSpd;
        const wk = 1 - Math.exp(-dt * 12.0);
        overlookWalk.vx = THREE.MathUtils.lerp(overlookWalk.vx, tvx, wk);
        overlookWalk.vz = THREE.MathUtils.lerp(overlookWalk.vz, tvz, wk);
        overlookWalk.lx += overlookWalk.vx * dt;
        overlookWalk.lz += overlookWalk.vz * dt;
      }

      // Clamp walker strictly inside the carved stone balustrade railing
      const maxR = 6.72 * pScale - 1.25;
      const rNow = Math.hypot(overlookWalk.lx, overlookWalk.lz);
      if (rNow > maxR) {
        const nx = overlookWalk.lx / rNow;
        const nz = overlookWalk.lz / rNow;
        overlookWalk.lx = nx * maxR;
        overlookWalk.lz = nz * maxR;
        const outDot = overlookWalk.vx * nx + overlookWalk.vz * nz;
        if (outDot > 0) {
          overlookWalk.vx -= nx * outDot;
          overlookWalk.vz -= nz * outDot;
        }
      }

      // Cylindrical collision around all 5 fluted Gondorian marble columns
      const colR = 6.38 * pScale;
      const colPad = 0.44 * pScale + 0.55;
      const cosR = Math.cos(pRot);
      const sinR = Math.sin(pRot);
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2 + 0.42;
        const cx0 = Math.cos(ang) * colR;
        const cz0 = -Math.sin(ang) * colR;
        const cx = cx0 * cosR + cz0 * sinR;
        const cz = -cx0 * sinR + cz0 * cosR;
        const dx = overlookWalk.lx - cx;
        const dz = overlookWalk.lz - cz;
        const dist = Math.hypot(dx, dz);
        if (dist < colPad) {
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;
          overlookWalk.lx = cx + nx * colPad;
          overlookWalk.lz = cz + nz * colPad;
        }
      }

      // Grounded head-bob & subtle stone/timber boot footsteps
      const spdNow = Math.hypot(overlookWalk.vx, overlookWalk.vz);
      const targetBobAmt = !instant && hasEntered ? clamp(spdNow / 4.8, 0, 1.25) : 0;
      overlookWalk.bobAmt = THREE.MathUtils.lerp(overlookWalk.bobAmt, targetBobAmt, instant ? 1 : 1 - Math.exp(-dt * 10));
      if (!instant && spdNow > 0.35) {
        overlookWalk.bobPhase += spdNow * dt * 2.15;
        const curSin = Math.sin(overlookWalk.bobPhase);
        if (overlookWalk.lastStepSin >= -0.7 && curSin < -0.7 && spdNow > 0.8) {
          audio.playStoneFootstep(input.sprint);
        }
        overlookWalk.lastStepSin = curSin;
      }

      const eyeY = py + 3.95 + Math.sin(overlookWalk.bobPhase) * 0.085 * overlookWalk.bobAmt;
      desiredPos.set(px + overlookWalk.lx, eyeY, pz + overlookWalk.lz);

      const lx = -Math.sin(totalYaw) * Math.cos(totalPitch);
      const ly = Math.sin(totalPitch);
      const lz = -Math.cos(totalYaw) * Math.cos(totalPitch);
      const sway = Math.sin(elapsed * 0.42) * 0.06;
      desiredLook.set(desiredPos.x + lx * 160 + sway, desiredPos.y + ly * 160, desiredPos.z + lz * 160);
    }

    // Keep external/flight cameras strictly outside cliffs, water, buttresses, and the 360m Argonath statues
    if (cameraMode !== 'overlook' && cameraMode !== 'bow') {
      resolveCameraCollision(desiredPos, 2.8);
    }

    if (!camInitialized || instant) {
      smoothCamPos.copy(desiredPos);
      smoothCamLook.copy(desiredLook);
      smoothRoll = targetRoll;
      camInitialized = true;
    } else if (cameraMode === 'bow') {
      // Lock seated first-person eyes rigidly to the moving boat (zero trailing lag behind your own neck/shoulders!),
      // while keeping look direction silky-smooth (look.yaw / look.pitch already lerp cleanly above!).
      smoothCamPos.copy(desiredPos);
      smoothCamLook.copy(desiredLook);
      smoothRoll = THREE.MathUtils.lerp(smoothRoll, targetRoll, 1 - Math.exp(-dt * 5.0));
    } else {
      const rate = cameraMode === 'overlook' ? 14.0 : cameraMode === 'eagle' ? 8.5 : 5.5;
      const ck = 1 - Math.exp(-dt * rate);
      smoothCamPos.lerp(desiredPos, ck);
      smoothCamLook.lerp(desiredLook, ck);
      if (cameraMode !== 'overlook') {
        resolveCameraCollision(smoothCamPos, cameraMode === 'eagle' ? 3.2 : 2.4);
      }
      smoothRoll = THREE.MathUtils.lerp(smoothRoll, targetRoll, 1 - Math.exp(-dt * 5.0));
    }

    camera.position.copy(smoothCamPos);
    upVec.set(0, 1, 0);
    camera.up.copy(upVec);
    camera.lookAt(smoothCamLook);
    if (Math.abs(smoothRoll) > 0.0005) {
      camera.rotateZ(smoothRoll);
    }

    const targetFov = clamp(baseFov + manualFovOffset, 32, 92);
    if (Math.abs(camera.fov - targetFov) > 0.02) {
      camera.fov = instant ? targetFov : THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
    }
  }

  function applyResolution(w, h, dpr) {
    currentDpr = dpr;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomPass.resolution.set(Math.max(256, Math.floor(w * 0.5)), Math.max(256, Math.floor(h * 0.5)));
    water.resize(w, h);
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    applyResolution(w, h, currentDpr);
  });

  const perf = {
    fps: 60,
    frameMs: 16.6,
    samples: 0,
    accumMs: 0,
    slowStreak: 0,
    fastStreak: 0,
    calls: 0,
    triangles: 0,
    reflCalls: 0,
    reflTris: 0,
  };

  window.__ARGONATH__ = {
    setMode: (m, instant = false) => {
      sky.setMode(m, instant);
      const r = document.getElementById(`mode-${m}`);
      if (r) r.checked = true;
    },
    setCamera: (c, instant = true) => {
      setCameraMode(c, true);
      const ep = c === 'eagle' && eagle ? eagle.update(0, elapsed, input, { yaw: 0, pitch: 0 }, camera.position, sky.state.weights) : null;
      if (instant) updateCamera(0.016, elapsed, ep, true);
    },
    setBoatZ: (z) => {
      boats.resetToStart(z);
      updateCamera(0.016, elapsed, null, true);
    },
    triggerCall: triggerCallAction,
    startTour: () => startTour(false),
    stopTour,
    setTourTime: async (sec) => {
      await eaglePromise;
      if (!tour.active) await startTour(false);
      tour.time = clamp(Number(sec) || 0, 0, TOUR_DURATION - 0.1);
      updateTour(0.016);
    },
    getPerf: () => ({
      fps: Math.round(perf.fps),
      frameMs: Number(perf.frameMs.toFixed(1)),
      dpr: Number(currentDpr.toFixed(2)),
      calls: perf.calls,
      triangles: perf.triangles,
      reflCalls: perf.reflCalls,
      reflTriangles: perf.reflTris,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
    }),
    getState: () => ({
      mode: sky.state.targetMode,
      cam: cameraMode,
      tourActive: tour.active,
      tourAct: tour.act,
      x: cameraMode === 'eagle' && eagle ? eagle.state.x : cameraMode === 'overlook' ? env.pavilionPos.x + overlookWalk.lx : boats.state.x,
      y: cameraMode === 'eagle' && eagle ? eagle.state.y : cameraMode === 'overlook' ? env.pavilionPos.y + 3.95 : boats.state.y,
      z: cameraMode === 'eagle' && eagle ? eagle.state.z : cameraMode === 'overlook' ? env.pavilionPos.z + overlookWalk.lz : boats.state.z,
      speed: cameraMode === 'eagle' && eagle ? eagle.state.speed : boats.state.speed,
      autoCruise: cameraMode === 'eagle' && eagle ? eagle.state.autoSoar : boats.state.autoCruise,
      zone: cameraMode === 'overlook'
        ? 'Watch-Shrine Overlook'
        : getZoneName(
            cameraMode === 'eagle' && eagle ? eagle.state.z : boats.state.z,
            cameraMode === 'eagle' && eagle ? eagle.state.x : boats.state.x
          ),
      music: audio.isEnabled(),
    }),
  };

  syncHudVisibility();
  syncCruiseUI();
  syncHintUI();
  syncCallUI();
  syncAudioUI(false);
  syncTourUI();

  if (startTourParam) {
    startTour(false);
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isFrozen = params.get('freeze') === '1';
  let lastTime = performance.now();
  let elapsed = 0;
  let lastZone = '';
  let lastAutoState = cameraMode === 'eagle' && eagle ? eagle.state.autoSoar : boats.state.autoCruise;

  const initCave = getCaveTunnelInfo(boats.state.x, boats.state.z);
  boats.update(0, 0, input, sky.state, water.getWaveHeight, {
    hideRower: cameraMode === 'bow',
    freezeForTitle: !hasEntered || isFrozen,
    ignoreManual: cameraMode === 'eagle' || cameraMode === 'overlook',
    inCave: initCave.inDeepZone,
  });
  const initEaglePose = cameraMode === 'eagle' && eagle
    ? eagle.update(0, 0, input, { yaw: 0, pitch: 0 }, camera.position, sky.state.weights)
    : null;
  updateCamera(0.016, 0, initEaglePose, true);
  sky.update(0, 0, camera.position);
  statues.update(0, sky.state);
  env.update(0.016, 0, sky.state, camera.position);
  water.update(0, sky.state, boats.state, boats.companions);
  renderer.shadowMap.needsUpdate = true;

  const dismissLoader = () => {
    loaderEl.classList.add('is-done');
    document.body.dataset.ready = '1';
  };
  if (params.get('instant') === '1') {
    loaderEl.style.display = 'none';
    document.body.dataset.ready = '1';
  } else {
    requestAnimationFrame(() => requestAnimationFrame(dismissLoader));
  }

  const hideInRefl = [];
  const _camDir = new THREE.Vector3();
  const onReflStart = () => sky.setFastReflect(true);
  const onReflEnd = () => sky.setFastReflect(false);

  function animate(now) {
    requestAnimationFrame(animate);
    const frameDeltaMs = Math.max(1, now - lastTime);
    const rawDt = Math.min(0.05, frameDeltaMs / 1000);
    lastTime = now;
    const dt = reducedMotion ? rawDt * 0.25 : rawDt;
    elapsed += dt;

    // Lightweight rolling FPS tracker & smooth adaptive DPR governor (keeps Retina silky near 60fps!)
    if (frameDeltaMs < 250) {
      perf.accumMs += frameDeltaMs;
      perf.samples++;
      if (perf.accumMs >= 500) {
        perf.frameMs = perf.accumMs / perf.samples;
        perf.fps = 1000 / Math.max(1, perf.frameMs);
        perf.accumMs = 0;
        perf.samples = 0;
        if (!isFrozen && !params.has('dpr')) {
          if (perf.frameMs > 23.5) {
            perf.slowStreak++;
            perf.fastStreak = 0;
            if (perf.slowStreak >= 3 && currentDpr > 1.0) {
              perf.slowStreak = 0;
              applyResolution(window.innerWidth, window.innerHeight, Math.max(1.0, Number((currentDpr - 0.25).toFixed(2))));
            }
          } else if (perf.frameMs < 13.5) {
            perf.fastStreak++;
            perf.slowStreak = 0;
            if (perf.fastStreak >= 5 && currentDpr < maxDpr) {
              perf.fastStreak = 0;
              applyResolution(window.innerWidth, window.innerHeight, Math.min(maxDpr, Number((currentDpr + 0.25).toFixed(2))));
            }
          } else {
            perf.slowStreak = 0;
            perf.fastStreak = 0;
          }
        }
      }
    }

    if (tour.active) updateTour(dt);

    const isEagle = cameraMode === 'eagle' && Boolean(eagle);
    const isOverlook = cameraMode === 'overlook';

    const activeX = isEagle ? eagle.state.x : boats.state.x;
    const activeZ = isEagle ? eagle.state.z : boats.state.z;
    const boatCave = getCaveTunnelInfo(boats.state.x, boats.state.z);

    const useTourBoat = tour.active && tour.act === 3;
    const { oarDipTriggered } = boats.update(dt, elapsed, useTourBoat ? tour.boatInput : input, sky.state, water.getWaveHeight, {
      hideRower: cameraMode === 'bow',
      freezeForTitle: !hasEntered || isFrozen,
      ignoreManual: isEagle || isOverlook || (tour.active && !useTourBoat),
      inCave: boatCave.inDeepZone,
    });
    if (oarDipTriggered && !isEagle && !isOverlook) audio.playOarSplash(input.sprint ? 0.82 : 0.45);

    let eaglePose = null;
    if (isEagle) {
      const lookDelta = tour.active
        ? tour.eagleLookDelta
        : { yaw: look.eagleDeltaYaw, pitch: look.eagleDeltaPitch };
      look.eagleDeltaYaw = 0;
      look.eagleDeltaPitch = 0;
      const eagleDt = (isFrozen || hasEagleCoords) && !tour.active && !input.forward && !input.backward && !input.left && !input.right && !input.climb && !input.descend && Math.abs(lookDelta.yaw) < 0.0001 && Math.abs(lookDelta.pitch) < 0.0001
        ? 0.0
        : dt;
      eaglePose = eagle.update(eagleDt, elapsed, tour.active ? tour.eagleInput : input, lookDelta, camera.position, sky.state.weights);
    }

    const curAuto = isEagle ? eagle.state.autoSoar : boats.state.autoCruise;
    if (curAuto !== lastAutoState) {
      lastAutoState = curAuto;
      syncCruiseUI();
    }

    updateCamera(dt, elapsed, eaglePose, false);
    sky.update(dt, elapsed, camera.position);
    statues.update(elapsed, sky.state);
    env.update(dt, elapsed, sky.state, camera.position);
    water.update(elapsed, sky.state, boats.state, boats.companions);

    // Update static directional shadow map ONLY when sun angle actually changes (0.0ms steady-state shadow cost!)
    if (sky.consumeShadowDirty()) {
      renderer.shadowMap.needsUpdate = true;
    }

    const activeCave = getCaveTunnelInfo(activeX, activeZ);
    const activeCaveName = activeCave.inDeepZone ? activeCave.caveName : null;
    if (isEagle) {
      audio.update(eagle.state.x, eagle.state.z, eagle.state.speed, {
        isEagle: true,
        altitude: eagle.state.y,
        caveName: eagle.state.y < activeCave.ceilingY + 4 ? activeCaveName : null,
      });
    } else {
      audio.update(boats.state.x, boats.state.z, boats.state.speed, { caveName: activeCaveName });
    }

    const zone = isOverlook
      ? 'Watch-Shrine Overlook'
      : getZoneName(
          isEagle ? eagle.state.z : boats.state.z,
          isEagle ? (eagle.state.y < activeCave.ceilingY + 4 ? eagle.state.x : 0) : boats.state.x
        );
    if (zone !== lastZone) {
      const prevZone = lastZone;
      lastZone = zone;
      zoneReadout.textContent = zone;
      if (prevZone) showZoneBanner(zone);
    }

    // Reset manual GPU counters once per frame so ?perf=1 & getPerf() capture true reflection + main pass totals!
    renderer.info.reset();

    // Cull invisible micro-foliage, god-rays, spray particles & outdoor caves during planar water reflection
    camera.getWorldDirection(_camDir);
    const skipReflection =
      (cameraMode === 'bow' && look.pitch < -0.92) ||
      (cameraMode === 'eagle' && camera.position.y > 140 && _camDir.y > 0.45);
    if (!skipReflection) {
      hideInRefl.length = 0;
      for (let i = 0; i < env.reflectionCullList.length; i++) hideInRefl.push(env.reflectionCullList[i]);
      if (!activeCave.near && !getCaveTunnelInfo(camera.position.x, camera.position.z).near && env.cavesGroup) {
        hideInRefl.push(env.cavesGroup);
      }
      if (cameraMode === 'bow') hideInRefl.push(boats.playerSkiff.group);
      if (boats.splashPoints && boats.splashPoints.visible) hideInRefl.push(boats.splashPoints);
      if (sky.sunFlare.visible) hideInRefl.push(sky.sunFlare);
      if (sky.innerHalo.visible) hideInRefl.push(sky.innerHalo);
      if (sky.godRayGroup && sky.godRayGroup.visible) hideInRefl.push(sky.godRayGroup);
      if (eagle) {
        if (eagle.windMotes && eagle.windMotes.visible) hideInRefl.push(eagle.windMotes);
        if (eagle.trails) {
          for (const tr of eagle.trails) if (tr.visible) hideInRefl.push(tr);
        }
      }
      water.renderReflection(renderer, camera, hideInRefl, onReflStart, onReflEnd);
    }
    perf.reflCalls = renderer.info.render.calls;
    perf.reflTris = renderer.info.render.triangles;

    renderer.toneMappingExposure = sky.state.exposure;
    bloomPass.strength = sky.state.bloomStrength;
    bloomPass.threshold = sky.state.bloomThreshold;
    gradePass.uniforms.uTime.value = elapsed;
    gradePass.uniforms.uWarmth.value = sky.state.weights.x * 0.085 - sky.state.weights.y * 0.02;
    gradePass.uniforms.uVignette.value = 0.26 + sky.state.weights.z * 0.12;

    composer.render();
    perf.calls = renderer.info.render.calls;
    perf.triangles = renderer.info.render.triangles;
  }

  requestAnimationFrame(animate);
}

boot().catch((err) => {
  console.error('Failed to boot The Argonath scene:', err);
  const label = document.querySelector('.loader-label');
  if (label) label.textContent = 'WebGL failed to initialize.';
});
