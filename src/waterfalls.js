import * as THREE from 'three';
import { getTerrainHeight, fbm2D, clamp } from './river.js';

/**
 * PHOTOREALISTIC CINEMA MULTI-LAYER WATERFALL SYSTEM (Milford Sound / Bowen Falls grade):
 *  - Terrain-conforming ONE-PIECE continuous 3D parabolic streamline ribbon per cascade:
 *      queries live `getTerrainHeight(wx, wz)` across the waterfall span so falling sheets ALWAYS
 *      arc cleanly IN FRONT OF real cliff rock ledges (ZERO dry V-triangles slicing through water!)
 *      while computing authentic physical rock-step rebound bounce aeration (`aBounce`).
 *  - Soft FBM-feathered wet glistening granite cliff-darkening backdrop (ZERO crisp black oval pipe rim!)
 *  - Solid closed sculpted mossy granite ravine-cheek & crest-splitter boulders embedding back into the
 *    mountain face (looks 100% carved into a natural alpine spillway from both front AND side angles!)
 *  - 4 braided overlapping liquid curtains fanning organically outward downward (`0.66x -> 1.92x`)
 *    with asymmetric domain-warped lacy edges & separate flanking horsetail rivulets
 *  - 5-octave domain-warped analytic GLSL liquid shader with Rayleigh-Taylor pulsing gravity surges,
 *    translucent river-teal core, glossy rollover specular lip, and Fresnel sunlit subsurface glow
 *  - Procedural wispy curl-noise animated mist curtains (ZERO circular halo blobs!)
 *  - Radiating whitewater plunge-pool foam apron pinned dynamically to the exact computed landing `zLand`
 *  - Fine elongated motion-stretched ballistic water spray threads
 */

function evalBaseStreamline(s, H, ledgeKick = 1.0) {
  const topY = H * 0.5;
  const botY = -H * 0.5 - 4.0;
  let y, z, widthScale, fallT;

  if (s < 0.17) {
    const u = s / 0.17;
    const roll = u * u * u;
    y = topY + 2.6 * (1.0 - u) - roll * 3.0;
    z = -18.0 + u * 18.0;
    widthScale = 0.62 + u * 0.16;
    fallT = roll * 0.08;
  } else {
    const f = (s - 0.17) / 0.83;
    fallT = 0.08 + f * 0.92;
    const lipArc = Math.sin(Math.min(1.0, f * 4.5) * Math.PI * 0.5) * 4.6;
    const drop = Math.pow(f, 1.15);
    y = topY - 0.4 - drop * (topY - botY - 0.4);
    let zP = lipArc + f * 14.5 - f * f * 1.8;

    const hit = f > 0.38 ? Math.min(1.0, (f - 0.38) / 0.14) : 0.0;
    const hitSmooth = hit * hit * (3.0 - 2.0 * hit);
    const post = Math.max(0.0, f - 0.44);
    zP += hitSmooth * (3.6 * Math.sin(Math.min(1.0, post * 2.4) * Math.PI * 0.5) + post * 5.2) * ledgeKick;

    z = zP;
    // Fan organically downward into a wide billowing alpine horsetail veil (never ruler-straight!)
    widthScale = 0.78 + Math.pow(f, 0.92) * 0.64 + hitSmooth * post * 0.58 * ledgeKick;
  }
  return { y, z, widthScale, fallT };
}

/**
 * Compute a smooth, monotonic, terrain-cleared vertical streamline profile against real world
 * `getTerrainHeight(wx, wz)` so NO cliff face can ever slice a hard dry V-notch through a waterfall!
 */
function computeStreamlineProfile(spec, W, H, segsY = 64) {
  const cosR = Math.cos(spec.rotY);
  const sinR = Math.sin(spec.rotY);
  const yArr = new Float32Array(segsY + 1);
  const zArr = new Float32Array(segsY + 1);
  const wArr = new Float32Array(segsY + 1);
  const fArr = new Float32Array(segsY + 1);
  const rawKick = new Float32Array(segsY + 1);

  const toWorldXZ = (lx, lz) => [
    spec.x + lx * cosR + lz * sinR,
    spec.z - lx * sinR + lz * cosR,
  ];

  for (let iy = 0; iy <= segsY; iy++) {
    const s = iy / segsY;
    const st = evalBaseStreamline(s, H, 1.0);
    yArr[iy] = st.y;
    wArr[iy] = st.widthScale;
    fArr[iy] = st.fallT;

    let zBest = st.z;
    const wy = spec.y + st.y;
    if (s >= 0.16 && wy > -1.0) {
      const halfSpan = W * 0.46 * st.widthScale;
      const samples = [-1.0, -0.5, 0.0, 0.5, 1.0];
      let zTest = zBest;
      let pushed = 0;
      for (let step = 0; step < 34; step++) {
        let blocked = false;
        for (let k = 0; k < samples.length; k++) {
          const [wx, wz] = toWorldXZ(samples[k] * halfSpan, zTest);
          if (getTerrainHeight(wx, wz) > wy - 2.6) {
            blocked = true;
            break;
          }
        }
        if (!blocked) break;
        zTest += 1.5;
        pushed += 1.5;
      }
      zBest = zTest + (pushed > 0 ? 1.8 : 0.0);
      rawKick[iy] = clamp(pushed / 12.0, 0, 1);
    }
    zArr[iy] = zBest;
  }

  // Gravity never pulls water backward into the mountain: enforce monotonic outward fall below lip!
  const lipIdx = Math.floor(segsY * 0.17);
  for (let iy = lipIdx + 1; iy <= segsY; iy++) {
    if (zArr[iy] < zArr[iy - 1] + 0.12) {
      zArr[iy] = zArr[iy - 1] + 0.12;
    }
  }

  // Smooth the profile gently so rebounds arc like true ballistic liquid chutes
  const tmp = new Float32Array(segsY + 1);
  for (let pass = 0; pass < 5; pass++) {
    tmp[0] = zArr[0];
    tmp[segsY] = zArr[segsY];
    for (let iy = 1; iy < segsY; iy++) {
      tmp[iy] = zArr[iy - 1] * 0.25 + zArr[iy] * 0.50 + zArr[iy + 1] * 0.25;
    }
    for (let iy = 0; iy <= segsY; iy++) {
      // Never pull inward behind the terrain-cleared curve
      zArr[iy] = iy >= lipIdx ? Math.max(zArr[iy], tmp[iy]) : tmp[iy];
    }
  }

  // Compute physical rock-ledge bounce aeration intensity where slope kicks outward sharply
  const bounceArr = new Float32Array(segsY + 1);
  for (let iy = lipIdx + 2; iy < segsY - 1; iy++) {
    const dz1 = zArr[iy] - zArr[iy - 2];
    const dz2 = zArr[iy + 1] - zArr[iy - 1];
    const accel = Math.max(0, dz2 - dz1);
    bounceArr[iy] = clamp(accel * 1.45 + rawKick[iy] * 0.42, 0, 1.0);
  }

  // Find landing z right at river waterline (wy = 0)
  let zLand = zArr[segsY];
  for (let iy = lipIdx; iy <= segsY; iy++) {
    if (spec.y + yArr[iy] <= 0.5) {
      zLand = zArr[iy];
      break;
    }
  }
  const midIdx = Math.floor(segsY * 0.54);
  return { segsY, yArr, zArr, wArr, fArr, bounceArr, zLand, zMid: zArr[midIdx], yMid: yArr[midIdx], zLip: zArr[lipIdx] };
}

/**
 * Sample our precomputed terrain-cleared streamline continuously at s in [0, 1].
 */
function sampleProfile(prof, s) {
  const f = clamp(s, 0, 1) * prof.segsY;
  const i0 = Math.min(prof.segsY - 1, Math.floor(f));
  const t = f - i0;
  return {
    y: prof.yArr[i0] * (1 - t) + prof.yArr[i0 + 1] * t,
    z: prof.zArr[i0] * (1 - t) + prof.zArr[i0 + 1] * t,
    w: prof.wArr[i0] * (1 - t) + prof.wArr[i0 + 1] * t,
    fallT: prof.fArr[i0] * (1 - t) + prof.fArr[i0 + 1] * t,
    bounce: prof.bounceArr[i0] * (1 - t) + prof.bounceArr[i0 + 1] * t,
  };
}

/**
 * Build a smooth continuous ONE-PIECE 3D parabolic ribbon conforming to `prof`, with subtle
 * convex bowing and organic asymmetric width wobble so silhouettes never look parallel/tubular!
 */
function buildCascadeRibbonGeo(prof, W, { segsX = 24, segsY = 64, zBias = 0, xShift = 0, widthMul = 1.0, curveBow = 2.6, sMin = 0.0, seed = 1.0 } = {}) {
  const positions = [];
  const uvs = [];
  const fallAttr = [];
  const bounceAttr = [];
  const indices = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const vNorm = iy / segsY;
    const s = sMin + vNorm * (1.0 - sMin);
    const st = sampleProfile(prof, s);
    // Gentle organic width flare & asymmetric rock-channel drift
    const swayX = Math.sin(s * 6.4 + seed * 1.7) * W * 0.07 * st.fallT;
    const fanAsym = 1.0 + Math.sin(s * 9.2 - seed) * 0.06 * st.fallT;

    for (let ix = 0; ix <= segsX; ix++) {
      const u = ix / segsX;
      const sx = (u - 0.5) * 2.0; // -1 .. +1
      const bow = (1.0 - sx * sx) * curveBow * (0.28 + 0.72 * st.fallT);
      const px = xShift + swayX + sx * (W * 0.5) * st.w * widthMul * fanAsym;
      const py = st.y - sx * sx * 0.85 * (1.0 - st.fallT);
      const pz = st.z + zBias * (0.30 + 0.70 * st.fallT) + bow;
      positions.push(px, py, pz);
      uvs.push(u, 1.0 - s);
      fallAttr.push(st.fallT);
      bounceAttr.push(st.bounce);
    }
  }

  const stride = segsX + 1;
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix + 1;
      const d = (iy + 1) * stride + ix;
      indices.push(a, d, c, a, c, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aFallT', new THREE.Float32BufferAttribute(fallAttr, 1));
  geo.setAttribute('aBounce', new THREE.Float32BufferAttribute(bounceAttr, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Solid closed sculpted mossy granite boulder geometry shared across waterfall ravine spillways
 * (ZERO open bottom skirts, ZERO floating cigar tubes!).
 */
let _lipRockGeo = null;
function getLipRockGeo() {
  if (_lipRockGeo) return _lipRockGeo;
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const n1 = fbm2D(vx * 2.1 + vy * 1.6 + 1.4, vz * 2.1 - vy * 1.3 + 2.9, 3) - 0.5;
    const n2 = fbm2D(vx * 4.8 - vz * 3.2, vy * 4.5 + vx * 2.1, 2) - 0.5;
    const r = 1.0 + n1 * 0.44 + n2 * 0.16;
    pos.setXYZ(i, vx * r, vy * r * 0.78, vz * r);
    uvs[i * 2] = Math.atan2(vz, vx) / (Math.PI * 2) + 0.5;
    uvs[i * 2 + 1] = vy * 0.5 + 0.5;
    // Wet darkened lower underside + alpine emerald-olive moss cushion across sunlit tops
    const moss = clamp((vy - 0.18) * 1.7, 0, 1) * clamp(n1 + 0.58, 0, 1);
    const base = 0.28 + (vy * 0.5 + 0.5) * 0.28 + n1 * 0.14;
    cols[i * 3] = base * (1.0 - moss * 0.42) * 0.94;
    cols[i * 3 + 1] = base * (1.0 + moss * 0.26) * 0.98;
    cols[i * 3 + 2] = base * (1.0 - moss * 0.46) * 0.96;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  _lipRockGeo = geo;
  return geo;
}

/**
 * Soft FBM-feathered wet glistening granite cliff-darkening backdrop sitting immediately behind
 * the falling curtain (`s >= 0.175` so NO black oval rim EVER protrudes above the top lip!).
 */
function buildSoftWetChute(prof, W, seed) {
  const geo = buildCascadeRibbonGeo(prof, W * 1.62, {
    segsX: 16, segsY: 36, zBias: -1.7, curveBow: 0.4, sMin: 0.175, seed,
  });
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uSeed: { value: seed },
      uSunDir: { value: new THREE.Vector3(-0.62, 0.30, -0.72).normalize() },
      uFogColor: { value: new THREE.Color('#c8baa0') },
      uFogDensity: { value: 0.00052 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uSeed;
      uniform vec3 uSunDir;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1,0)), u.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), u.x), u.y);
      }
      void main() {
        float s = 1.0 - vUv.y; // 0.175 .. 1.0
        float n = vn(vec2(vUv.x * 7.5 + uSeed, s * 11.0)) * 0.65 + vn(vec2(vUv.x * 18.0, s * 26.0)) * 0.35;
        float dx = abs(vUv.x - 0.5) * 2.0;
        float sideFade = 1.0 - smoothstep(0.28, 0.94 + (n - 0.5) * 0.42, dx);
        // Feather completely to zero right near crest lip & plunge pool!
        float vertFade = smoothstep(0.18, 0.34, s) * (1.0 - smoothstep(0.86, 1.0, s));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfV = normalize(uSunDir + viewDir);
        float sheen = pow(max(0.0, dot(vNormalW, halfV)), 26.0) * (0.25 + 0.55 * n);
        vec3 col = vec3(0.07, 0.10, 0.11) * (0.75 + 0.5 * n) + vec3(0.22, 0.26, 0.25) * sheen;
        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogF, 0.0, 1.0));
        float a = sideFade * vertFade * (0.34 + 0.24 * n);
        if (a < 0.006) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), mat };
}

function createLiquidCascadeMaterial(seed, { density = 1.0, speedMul = 1.0, widthSharp = 1.0, isRivulet = false } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunColor: { value: new THREE.Color('#fff4df') },
      uFoamColor: { value: new THREE.Color('#f2f7f8') },
      uDeepWater: { value: new THREE.Color('#214b56') },
      uSunDir: { value: new THREE.Vector3(-0.62, 0.30, -0.72).normalize() },
      uSeed: { value: seed },
      uDensity: { value: density },
      uSpeedMul: { value: speedMul },
      uWidthSharp: { value: widthSharp },
      uIsRivulet: { value: isRivulet ? 1.0 : 0.0 },
      uFogColor: { value: new THREE.Color('#c8baa0') },
      uFogDensity: { value: 0.00052 },
    },
    vertexShader: /* glsl */ `
      attribute float aFallT;
      attribute float aBounce;
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vFallT;
      varying float vBounce;

      void main() {
        vUv = uv;
        vFallT = aFallT;
        vBounce = aBounce;
        vec3 p = position;
        // Aerodynamic wind-whipped billowing ripple on free-falling sheet (calm inside stone ravine!)
        float freeM = smoothstep(0.06, 0.30, aFallT);
        float surge = sin(aFallT * 14.2 - uTime * 4.5 + uSeed + uv.x * 6.5) * 0.90;
        float flutter = cos(aFallT * 27.0 - uTime * 7.4 - uv.x * 11.5) * 0.36;
        p.z += (surge + flutter) * freeM;
        p.x += sin(aFallT * 7.4 - uTime * 2.0 + uSeed) * 1.25 * freeM * aFallT;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunColor;
      uniform vec3 uFoamColor;
      uniform vec3 uDeepWater;
      uniform vec3 uSunDir;
      uniform float uSeed;
      uniform float uDensity;
      uniform float uSpeedMul;
      uniform float uWidthSharp;
      uniform float uIsRivulet;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying float vFallT;
      varying float vBounce;

      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
      }
      float gnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(
          mix(dot(hash2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0)),
              dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
          mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)),
              dot(hash2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0)), u.x),
          u.y
        ) * 0.5 + 0.5;
      }

      void main() {
        float s = 1.0 - vUv.y; // 0 = rear ravine stream -> 1 = plunge pool bottom
        // Non-linear gravity acceleration stretch: slow glossy crest -> fast feathery vertical comets below!
        float flowCoord = s - pow(max(0.0, vFallT), 1.48) * 0.25;
        float t = uTime * 0.94 * uSpeedMul + uSeed;

        // Domain-warped 5-octave anisotropic liquid strands (ZERO tiling repetition, ZERO pixelation!)
        float wx = gnoise(vec2(vUv.x * 5.8 + uSeed, flowCoord * 3.1 - t * 0.92));
        float wy = gnoise(vec2(vUv.x * 9.2 - uSeed, flowCoord * 4.8 - t * 1.48));
        vec2 wp = vec2(vUv.x + (wx - 0.5) * 0.17 * (0.28 + vFallT), flowCoord + (wy - 0.5) * 0.065);

        float strandBroad = gnoise(vec2(wp.x * 9.5,  wp.y * 2.7 - t * 1.18));
        float strandMed   = gnoise(vec2(wp.x * 22.0, wp.y * 6.0 - t * 2.05));
        float strandFine  = gnoise(vec2(wp.x * 50.0, wp.y * 12.2 - t * 3.10));
        float strandMicro = gnoise(vec2(wp.x * 98.0, wp.y * 24.0 - t * 4.25));

        // Rock-channel persistent vertical splits so water naturally separates into 3-4 distinct roaring chutes!
        float channelSplit = gnoise(vec2(vUv.x * 6.8 + uSeed * 1.3, s * 0.9 + (wx - 0.5) * 0.35));
        float chuteMask = mix(0.55, 1.25, smoothstep(0.24, 0.78, channelSplit));

        // Realistic Rayleigh-Taylor pulsing gravity surges ("horsetail curtains" pulsing down cliff!)
        float pulseWave = gnoise(vec2(vUv.x * 5.2 + wx * 0.9, flowCoord * 8.4 - t * 2.45));
        float horsetail = smoothstep(0.28, 0.85, pulseWave) * smoothstep(0.06, 0.34, vFallT);

        float braid = (strandBroad * 0.32 + strandMed * 0.31 + strandFine * 0.23 + strandMicro * 0.14) * chuteMask;
        float aerated = smoothstep(0.27 - horsetail * 0.14, 0.76, braid + horsetail * 0.28);

        // Rounded crest glossy translucent rollover sheen (s ~ 0.14..0.24)
        float crestZone = exp(-pow((s - 0.185) / 0.075, 2.0));
        // Secondary mid-cliff ledge aeration explosion + real terrain-bounce foam!
        float ledgeImpact = (exp(-pow((vFallT - 0.48) / 0.085, 2.0)) * 0.55 + vBounce * 0.75)
          * (0.45 + 0.55 * strandMed) * (1.0 - uIsRivulet * 0.6);
        // Churning frothy aerated base cushion entering river surface
        float baseChurn = smoothstep(0.74, 0.98, vFallT) * (0.55 + 0.45 * strandBroad);

        // Asymmetric ragged lacy liquid side edges (breaks into individual feathery filaments — NEVER straight pipes!)
        float edgeAsym = (gnoise(vec2(s * 3.8 + uSeed, sign(vUv.x - 0.5) * 2.3)) - 0.5) * 0.26 * (0.25 + vFallT);
        float edgeWarp = (strandBroad - 0.5) * 0.34 + (strandMed - 0.5) * 0.46 + (strandFine - 0.5) * 0.24 + edgeAsym;
        float dx = abs(vUv.x - 0.5) * 2.0 * uWidthSharp;
        float sideFade = 1.0 - smoothstep(0.14, 0.92 + edgeWarp, dx);
        // Smooth jagged dissolve at upper ravine source & submerged plunge bottom
        float topJit = (strandMed - 0.5) * 0.06;
        float endsFade = smoothstep(0.02 + topJit, 0.14 + topJit, s) * (1.0 - smoothstep(0.88, 1.0, s));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 nW = normalize(vNormalW + vec3((strandFine - 0.5) * 0.52, (strandMicro - 0.5) * 0.28, 0.0));
        float nDotL = clamp(dot(nW, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
        float rimGlow = pow(1.0 - abs(dot(nW, viewDir)), 2.1) * 0.48;
        float backLit = pow(max(0.0, dot(-viewDir, uSunDir)), 2.8) * 0.38;

        float whiteMix = clamp(
          aerated * (0.54 + vFallT * 0.42) +
          crestZone * 0.22 +
          ledgeImpact * 0.68 +
          baseChurn * 0.60 +
          horsetail * 0.24,
          0.0, 1.0
        );
        // Deep translucent river-teal water in unbroken core ropes -> luminous silver-white aerated mist crests
        vec3 baseTint = mix(uDeepWater, uFoamColor, whiteMix);
        vec3 litCol = baseTint * (0.72 + 0.36 * nDotL) + uSunColor * (rimGlow + backLit) * (0.25 + 0.75 * aerated);

        // Specular glossy highlight glint across the smooth curved water rollover lip
        vec3 halfV = normalize(uSunDir + viewDir);
        float spec = pow(max(0.0, dot(nW, halfV)), 44.0) * (crestZone * 0.88 + 0.18);
        litCol += uSunColor * spec;

        float bodyAlpha = mix(0.24, 0.58, crestZone) * (1.0 - uIsRivulet * 0.72);
        float alpha = (bodyAlpha * smoothstep(0.16, 0.64, strandBroad * chuteMask) + aerated * 0.54 + ledgeImpact * 0.46 + baseChurn * 0.44) * sideFade * endsFade * uDensity;
        alpha = clamp(alpha, 0.0, 0.88);
        if (alpha < 0.008) discard;

        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        litCol = mix(litCol, uFogColor, clamp(fogF, 0.0, 1.0));

        gl_FragColor = vec4(litCol, alpha);
      }
    `,
  });
}

/**
 * Procedural animated wispy volumetric curl-noise mist shader (replaces flat round circle Sprite halos!).
 */
function createWispyMistMaterial(seed) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uColor: { value: new THREE.Color('#eef4f5') },
      uOpacity: { value: 0.28 },
      uFogColor: { value: new THREE.Color('#c8baa0') },
      uFogDensity: { value: 0.00052 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vn(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1,0)), u.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * vn(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; }
        return v;
      }

      void main() {
        vec2 c = (vUv - 0.5) * 2.0;
        float r2 = dot(c * vec2(0.92, 1.12), c * vec2(0.92, 1.12));
        if (r2 >= 1.0) discard;
        vec2 drift = vec2(sin(uTime * 0.16 + uSeed) * 0.28, -uTime * 0.20);
        float n = fbm(vUv * 3.8 + drift + vec2(uSeed, uSeed * 0.7));
        float n2 = fbm(vUv * 7.4 - drift * 0.65 + vec2(n * 1.15));
        float mask = pow(1.0 - r2, 2.25) * smoothstep(0.22, 0.78, n * 0.66 + n2 * 0.34);
        float a = mask * uOpacity;
        if (a < 0.004) discard;
        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        vec3 col = mix(uColor, uFogColor, clamp(fogF, 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Churning horizontal whitewater plunge-pool foam apron radiating radially across river waterline!
 */
function createPlungeApronMaterial(seed) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uColor: { value: new THREE.Color('#eef6f7') },
      uFogColor: { value: new THREE.Color('#c8baa0') },
      uFogDensity: { value: 0.00052 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vn(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1,0)), u.x), mix(h2(i + vec2(0,1)), h2(i + vec2(1,1)), u.x), u.y);
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r >= 1.0) discard;
        float ang = atan(p.y, p.x);
        float radFlow = r * 7.8 - uTime * 2.3 + uSeed;
        float ripples = sin(radFlow + vn(vec2(ang * 3.2, r * 4.2 - uTime)) * 2.8) * 0.5 + 0.5;
        float lace = vn(p * 6.8 - normalize(p + 0.001) * uTime * 1.45 + uSeed);
        float coreBoil = exp(-r * r * 6.0) * (0.72 + 0.28 * lace);
        float rings = pow(1.0 - r, 1.9) * smoothstep(0.30, 0.85, ripples * 0.6 + lace * 0.55) * 0.62;
        float a = clamp(coreBoil + rings, 0.0, 0.84) * smoothstep(1.0, 0.70, r);
        if (a < 0.006) discard;
        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        gl_FragColor = vec4(mix(uColor, uFogColor, clamp(fogF, 0.0, 1.0)), a);
      }
    `,
  });
}

function buildPhotorealWaterfall(spec, textures, lipRockMat, vineMesh, sheetMats, wetMats, mistMats, apronMats, particleSystems, reflectionHide) {
  const group = new THREE.Group();
  group.position.set(spec.x, spec.y, spec.z);
  group.rotation.y = spec.rotY;

  const W = spec.w;
  const H = spec.h;
  const topY = H * 0.5;
  const botY = -H * 0.5;
  const seed = spec.seed || 1.3;

  // Compute exact terrain-conforming ballistic profile so cliff geometry NEVER slices a dry V-notch through the sheet!
  const prof = computeStreamlineProfile(spec, W, H, 64);
  const ledgeY = prof.yMid;
  const zLand = prof.zLand;

  // 1. Soft FBM-feathered wet glistening granite cliff-darkening backdrop (NO hard black oval rim!)
  const wetChute = buildSoftWetChute(prof, W, seed);
  group.add(wetChute.mesh);
  wetMats.push(wetChute.mat);

  // 2. Solid closed mossy granite ravine-cheek & crest-splitter boulders embedding back into the mountain face
  //    (hides the horizontal feed trough from side angles & breaks the lip into natural alpine rock clefts!)
  const rGeo = getLipRockGeo();
  const addBoulder = (x, y, z, sx, sy, sz, rx, ry, rz) => {
    const m = new THREE.Mesh(rGeo, lipRockMat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, ry, rz);
    m.receiveShadow = true;
    group.add(m);
  };
  for (const s of [-1, 1]) {
    // Rugged flanking ravine cheeks tucked deeply back inside the mountain headwall (zero detached lip knob!)
    addBoulder(s * (W * 0.56), topY - 1.2, prof.zLip - 6.8, W * 0.44, W * 0.42, W * 0.62, 0.2, s * 0.7 + seed, s * 0.18);
    addBoulder(s * (W * 0.64), topY + 1.0, prof.zLip - 16.5, W * 0.56, W * 0.54, W * 0.76, -0.15, s * 1.4 + seed, -s * 0.12);
    addBoulder(s * (W * 0.52), topY - 5.4, prof.zLip - 5.2, W * 0.36, W * 0.46, W * 0.48, 0.32, s * 2.1 + seed, s * 0.24);
  }
  // Low mossy granite stream-bed sill & two wet splitter rocks parting the upper cascade into braided chutes!
  addBoulder(0.0, topY + 2.4, prof.zLip - 18.0, W * 0.82, W * 0.38, W * 0.64, 0.12, seed * 0.9, 0.08);
  addBoulder(-W * 0.22, topY - 1.1, prof.zLip - 2.6, W * 0.13, W * 0.12, W * 0.18, 0.25, seed * 1.7, 0.15);
  addBoulder(W * 0.24, topY - 1.3, prof.zLip - 2.4, W * 0.11, W * 0.11, W * 0.16, -0.18, seed * 2.3, -0.22);

  // 3. Four overlapping braided continuous ONE-PIECE 3D liquid curtains fanning naturally downward!
  const mainMat = createLiquidCascadeMaterial(seed, { density: 1.06, speedMul: 1.0, widthSharp: 1.0 });
  const veilMat = createLiquidCascadeMaterial(seed + 7.3, { density: 0.58, speedMul: 0.84, widthSharp: 0.84 });
  const rivMatL = createLiquidCascadeMaterial(seed + 13.7, { density: 0.78, speedMul: 1.14, widthSharp: 1.16, isRivulet: true });
  const rivMatR = createLiquidCascadeMaterial(seed + 19.1, { density: 0.74, speedMul: 1.06, widthSharp: 1.16, isRivulet: true });
  sheetMats.push(mainMat, veilMat, rivMatL, rivMatR);

  group.add(new THREE.Mesh(buildCascadeRibbonGeo(prof, W * 1.08, { segsX: 24, segsY: 64, zBias: 0.2, widthMul: 1.0, curveBow: 2.8, seed }), mainMat));
  group.add(new THREE.Mesh(buildCascadeRibbonGeo(prof, W * 1.62, { segsX: 18, segsY: 44, zBias: 2.8, widthMul: 1.08, curveBow: 4.0, seed: seed + 4.2 }), veilMat));
  // Delicate secondary tributary horsetail rivulets cascading down damp flanking granite facets
  group.add(new THREE.Mesh(buildCascadeRibbonGeo(prof, W * 0.48, { segsX: 10, segsY: 38, zBias: -0.6, xShift: -W * 0.54, widthMul: 0.94, curveBow: 1.4, sMin: 0.12, seed: seed + 8.1 }), rivMatL));
  group.add(new THREE.Mesh(buildCascadeRibbonGeo(prof, W * 0.44, { segsX: 10, segsY: 38, zBias: -0.7, xShift: W * 0.52, widthMul: 0.94, curveBow: 1.3, sMin: 0.13, seed: seed + 12.6 }), rivMatR));

  // 4. Churning horizontal radiating plunge-pool foam apron pinned dynamically to `zLand` at river waterline!
  const apronMat = createPlungeApronMaterial(seed);
  apronMats.push(apronMat);
  const apronGeo = new THREE.PlaneGeometry(W * 4.6, W * 4.2);
  apronGeo.rotateX(-Math.PI / 2);
  const apron = new THREE.Mesh(apronGeo, apronMat);
  apron.position.set(0, -spec.y + 0.28, zLand + 1.5);
  group.add(apron);

  // 5. Delicate slender emerald hanging moss/ivy tendrils anchored neatly beneath the flanking lip boulders
  if (vineMesh) {
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const sSample = 0.19 + k * 0.22;
        const st = sampleProfile(prof, sSample);
        const v = new THREE.Mesh(vineMesh.geometry, vineMesh.material);
        v.position.set(s * (W * 0.62 * st.w + k * 1.6), st.y + 1.5, st.z - 1.2);
        v.rotation.y = s * -0.25;
        v.scale.set(2.8 + (k % 2) * 1.1, 11.0 + (k % 3) * 4.2, 1.3);
        group.add(v);
      }
    }
  }

  // 6. Layered wispy animated volumetric curl-noise mist curtains (crest splash, mid-bounce & wide plunge clouds!)
  const mistConfigs = [
    { x: 0, y: topY - 4.0, z: prof.zLip + 2.8, sx: W * 1.9, sy: W * 1.1, op: 0.18, ry: 0.04 },
    { x: 0, y: ledgeY + 4, z: prof.zMid + 3.2, sx: W * 3.1, sy: W * 2.2, op: 0.28, ry: 0.08 },
    { x: -W * 0.28, y: botY + H * 0.26, z: (prof.zMid + zLand) * 0.5 + 3.0, sx: W * 3.4, sy: W * 2.5, op: 0.22, ry: -0.18 },
    { x: -W * 0.40, y: botY + 12, z: zLand + 1.5, sx: W * 4.2, sy: W * 2.8, op: 0.36, ry: -0.22 },
    { x: W * 0.40, y: botY + 11, z: zLand + 2.4, sx: W * 4.4, sy: W * 2.9, op: 0.34, ry: 0.24 },
    { x: 0, y: botY + 19, z: zLand + 5.2, sx: W * 5.2, sy: W * 3.2, op: 0.28, ry: 0.0 },
  ];
  for (let i = 0; i < mistConfigs.length; i++) {
    const mc = mistConfigs[i];
    const mm = createWispyMistMaterial(seed * 3.1 + i * 5.7);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(mc.sx, mc.sy), mm);
    plane.position.set(mc.x, mc.y, mc.z);
    plane.rotation.y = mc.ry;
    group.add(plane);
    mistMats.push({ mat: mm, baseOp: mc.op });
  }

  // 7. Fine wispy motion-stretched ballistic water filaments (lean 300 particles/cascade, hidden in reflection!)
  const pCount = 300;
  const positions = new Float32Array(pCount * 3);
  const velocities = new Float32Array(pCount * 3);
  const lives = new Float32Array(pCount);
  const maxLives = new Float32Array(pCount);
  const sizes = new Float32Array(pCount);
  const kind = new Uint8Array(pCount);

  function respawn(i, randomPhase = false) {
    const r = Math.random();
    const i3 = i * 3;
    if (r < 0.58) {
      kind[i] = 0;
      positions[i3] = (Math.random() - 0.5) * W * 0.85;
      positions[i3 + 1] = topY - 1.0 - Math.random() * 5.0;
      positions[i3 + 2] = prof.zLip + 0.5 + Math.random() * 2.5;
      velocities[i3] = (Math.random() - 0.5) * 2.2;
      velocities[i3 + 1] = -(6.0 + Math.random() * 8.0);
      velocities[i3 + 2] = 5.2 + Math.random() * 3.8;
      maxLives[i] = 2.8 + Math.random() * 1.1;
      sizes[i] = 1.6 + Math.random() * 2.1;
    } else if (r < 0.82) {
      kind[i] = 1;
      positions[i3] = (Math.random() - 0.5) * W * 1.25;
      positions[i3 + 1] = ledgeY + (Math.random() - 0.4) * 5.0;
      positions[i3 + 2] = prof.zMid + 1.4 + Math.random() * 3.2;
      velocities[i3] = (Math.random() - 0.5) * 8.4;
      velocities[i3 + 1] = 1.4 + Math.random() * 5.2;
      velocities[i3 + 2] = 5.0 + Math.random() * 4.8;
      maxLives[i] = 1.8 + Math.random() * 0.9;
      sizes[i] = 2.0 + Math.random() * 2.5;
    } else {
      kind[i] = 2;
      positions[i3] = (Math.random() - 0.5) * W * 2.4;
      positions[i3 + 1] = botY + 2.0 + Math.random() * 4.5;
      positions[i3 + 2] = zLand + (Math.random() - 0.5) * 10.0;
      velocities[i3] = (Math.random() - 0.5) * 6.8;
      velocities[i3 + 1] = 4.5 + Math.random() * 6.8;
      velocities[i3 + 2] = (Math.random() - 0.25) * 7.4;
      maxLives[i] = 2.4 + Math.random() * 1.6;
      sizes[i] = 5.5 + Math.random() * 7.2;
    }
    lives[i] = randomPhase ? Math.random() * maxLives[i] : 0.0;
  }

  for (let i = 0; i < pCount; i++) {
    respawn(i, true);
    const t = lives[i];
    const i3 = i * 3;
    const g = kind[i] === 2 ? -2.8 : -22.0;
    positions[i3] += velocities[i3] * t;
    positions[i3 + 1] += velocities[i3 + 1] * t + 0.5 * g * t * t;
    positions[i3 + 2] += velocities[i3 + 2] * t;
    velocities[i3 + 1] += g * t;
    if (positions[i3 + 1] < botY) respawn(i, false);
  }

  const pGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const alphaAttr = new THREE.BufferAttribute(new Float32Array(pCount), 1);
  const stretchAttr = new THREE.BufferAttribute(new Float32Array(pCount), 1);
  pGeo.setAttribute('position', posAttr);
  pGeo.setAttribute('aAlpha', alphaAttr);
  pGeo.setAttribute('aStretch', stretchAttr);
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new THREE.Color('#eef6f8') },
      uFogColor: { value: new THREE.Color('#c8baa0') },
      uFogDensity: { value: 0.00052 },
    },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute float aStretch;
      attribute float aSize;
      varying float vAlpha;
      varying float vStretch;
      varying float vDist;
      void main() {
        vAlpha = aAlpha;
        vStretch = aStretch;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = max(1.0, -mv.z);
        gl_PointSize = clamp(aSize * (420.0 / vDist), 1.0, 26.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying float vAlpha;
      varying float vStretch;
      varying float vDist;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        uv.x *= vStretch;
        float d = length(uv);
        if (d > 0.5) discard;
        float soft = pow(1.0 - d * 2.0, 2.45);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
        gl_FragColor = vec4(mix(uColor, uFogColor, clamp(fogF, 0.0, 1.0)), soft * vAlpha);
      }
    `,
  });
  const pts = new THREE.Points(pGeo, pMat);
  pts.frustumCulled = false;
  group.add(pts);
  reflectionHide.push(pts);

  particleSystems.push({
    wx: spec.x, wz: spec.z,
    pCount, positions, velocities, lives, maxLives, kind,
    posAttr, alphaAttr, stretchAttr, pMat, ledgeY, botY, W, respawn,
  });

  return group;
}

export function createPhysicsWaterfalls(scene, specs, textures, _cragTemplate, vineMesh = null) {
  const sheetMats = [];
  const wetMats = [];
  const mistMats = [];
  const apronMats = [];
  const particleSystems = [];
  const reflectionHide = [];

  const cliffSrc = textures.phCliff || textures.cliff;
  const rockMap = cliffSrc.map.clone();
  const rockNorm = cliffSrc.normalMap.clone();
  for (const t of [rockMap, rockNorm]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1.6, 1.6);
    t.needsUpdate = true;
  }
  const lipRockMat = new THREE.MeshStandardMaterial({
    map: rockMap,
    normalMap: rockNorm,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughness: 0.84, // matte weathered ash-slate spillway granite matching statues & gorge cliffs!
    metalness: 0.02,
    vertexColors: true,
    color: new THREE.Color('#9aa4ae'),
    envMapIntensity: 0.62,
  });

  for (let i = 0; i < specs.length; i++) {
    scene.add(
      buildPhotorealWaterfall(
        { ...specs[i], seed: i * 5.3 + 1.7 },
        textures,
        lipRockMat,
        vineMesh,
        sheetMats,
        wetMats,
        mistMats,
        apronMats,
        particleSystems,
        reflectionHide
      )
    );
  }

  const colFoam = new THREE.Color();
  const colDeep = new THREE.Color();
  const colSun = new THREE.Color();

  function update(dt, elapsed, atmoState, camPos = null) {
    const w = atmoState.weights;
    colFoam.setRGB(
      0.99 * w.x + 0.94 * w.y + 0.54 * w.z,
      0.96 * w.x + 0.99 * w.y + 0.72 * w.z,
      0.90 * w.x + 1.00 * w.y + 0.95 * w.z
    );
    colDeep.setRGB(
      0.16 * w.x + 0.14 * w.y + 0.06 * w.z,
      0.34 * w.x + 0.48 * w.y + 0.15 * w.z,
      0.38 * w.x + 0.58 * w.y + 0.28 * w.z
    );
    colSun.setRGB(
      1.00 * w.x + 0.92 * w.y + 0.58 * w.z,
      0.86 * w.x + 0.98 * w.y + 0.76 * w.z,
      0.62 * w.x + 1.00 * w.y + 0.98 * w.z
    );

    for (const sm of sheetMats) {
      sm.uniforms.uTime.value = elapsed;
      sm.uniforms.uFoamColor.value.copy(colFoam);
      sm.uniforms.uDeepWater.value.copy(colDeep);
      sm.uniforms.uSunColor.value.copy(colSun);
      if (atmoState.sunDir) sm.uniforms.uSunDir.value.copy(atmoState.sunDir);
      sm.uniforms.uFogColor.value.copy(atmoState.fogColor);
      sm.uniforms.uFogDensity.value = atmoState.fogDensity;
    }

    for (const wm of wetMats) {
      if (atmoState.sunDir) wm.uniforms.uSunDir.value.copy(atmoState.sunDir);
      wm.uniforms.uFogColor.value.copy(atmoState.fogColor);
      wm.uniforms.uFogDensity.value = atmoState.fogDensity;
    }

    for (const mm of mistMats) {
      mm.mat.uniforms.uTime.value = elapsed;
      mm.mat.uniforms.uColor.value.copy(colFoam);
      mm.mat.uniforms.uOpacity.value = mm.baseOp * (0.76 + atmoState.mistOpacity * 1.15);
      mm.mat.uniforms.uFogColor.value.copy(atmoState.fogColor);
      mm.mat.uniforms.uFogDensity.value = atmoState.fogDensity;
    }

    for (const am of apronMats) {
      am.uniforms.uTime.value = elapsed;
      am.uniforms.uColor.value.copy(colFoam);
      am.uniforms.uFogColor.value.copy(atmoState.fogColor);
      am.uniforms.uFogDensity.value = atmoState.fogDensity;
    }

    const stepDt = Math.min(0.04, dt);
    const windX = Math.sin(elapsed * 0.55) * 1.8;
    const windZ = Math.cos(elapsed * 0.42) * 1.2;

    for (const ps of particleSystems) {
      // Distance-cull CPU ballistic particle loop for waterfalls > 880m away from camera
      if (camPos) {
        const dx = ps.wx - camPos.x;
        const dz = ps.wz - camPos.z;
        if (dx * dx + dz * dz > 880 * 880) continue;
      }
      const { pCount, positions, velocities, lives, maxLives, kind, posAttr, alphaAttr, stretchAttr, pMat, ledgeY, botY, W } = ps;
      const aArr = alphaAttr.array;
      const sArr = stretchAttr.array;

      for (let i = 0; i < pCount; i++) {
        lives[i] += stepDt;
        const i3 = i * 3;
        const k = kind[i];

        if (k === 0 || k === 1) {
          const prevY = positions[i3 + 1];
          velocities[i3 + 1] -= 22.0 * stepDt;
          const drag = k === 0 ? 0.16 : 0.62;
          velocities[i3] += (windX - velocities[i3] * drag) * stepDt;
          velocities[i3 + 2] += (windZ - velocities[i3 + 2] * drag) * stepDt;
          positions[i3] += velocities[i3] * stepDt;
          positions[i3 + 1] += velocities[i3 + 1] * stepDt;
          positions[i3 + 2] += velocities[i3 + 2] * stepDt;

          if (k === 0 && prevY >= ledgeY && positions[i3 + 1] < ledgeY && Math.abs(positions[i3]) < W * 0.62) {
            positions[i3 + 1] = ledgeY + 0.3;
            velocities[i3 + 1] = -velocities[i3 + 1] * 0.18 + 1.5;
            velocities[i3 + 2] += 4.2 + (i % 7) * 0.55;
            velocities[i3] += ((i % 11) - 5) * 1.05;
          }

          const spdY = Math.abs(velocities[i3 + 1]);
          sArr[i] = k === 0 ? Math.min(5.2, 2.2 + spdY * 0.085) : Math.min(3.4, 1.5 + spdY * 0.048);
          const lifeN = lives[i] / maxLives[i];
          const fade = Math.min(1, lifeN * 5.0) * (1.0 - Math.max(0, (lifeN - 0.70) / 0.30));
          aArr[i] = fade * (k === 0 ? 0.28 : 0.22);

          if (positions[i3 + 1] <= botY || lives[i] >= maxLives[i]) {
            ps.respawn(i, false);
          }
        } else {
          velocities[i3 + 1] -= 3.0 * stepDt;
          velocities[i3] += (windX * 1.2 - velocities[i3] * 0.92) * stepDt;
          velocities[i3 + 2] += (windZ * 1.2 - velocities[i3 + 2] * 0.88) * stepDt;
          positions[i3] += velocities[i3] * stepDt;
          positions[i3 + 1] += velocities[i3 + 1] * stepDt;
          positions[i3 + 2] += velocities[i3 + 2] * stepDt;

          sArr[i] = 0.85;
          const lifeN = lives[i] / maxLives[i];
          aArr[i] = Math.sin(lifeN * Math.PI) * 0.12;
          if (lives[i] >= maxLives[i]) ps.respawn(i, false);
        }
      }

      posAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      stretchAttr.needsUpdate = true;
      pMat.uniforms.uColor.value.copy(colFoam);
      pMat.uniforms.uFogColor.value.copy(atmoState.fogColor);
      pMat.uniforms.uFogDensity.value = atmoState.fogDensity;
    }
  }

  return { update, reflectionHide };
}
