import * as THREE from 'three';

/**
 * Monumental cinematic lighting, PMREM physically based sky IBL reflections,
 * blended panoramic sky dome, diagonal volumetric dawn god-rays, and smooth
 * ~2s atmosphere transitions (Dawn | Glacial | Starlight) scaled for the 360m Argonath gorge.
 */
export const ATMOSPHERE_PRESETS = {
  dawn: {
    sunDir: new THREE.Vector3(-0.62, 0.30, -0.72).normalize(),
    sunColor: new THREE.Color('#ffd992'),
    sunIntensity: 4.15,
    rimColor: new THREE.Color('#4d8099'),
    rimIntensity: 1.3,
    hemiSky: new THREE.Color('#6392a8'),
    hemiGround: new THREE.Color('#2c241b'),
    hemiIntensity: 1.08,
    envIntensity: 0.74,
    fogColor: new THREE.Color('#c8baa2'),
    fogDensity: 0.00038,
    // Rich luminous emerald-teal churning Anduin swells matching both movie references
    waterDeep: new THREE.Color('#062026'),
    waterShallow: new THREE.Color('#1a5d5e'),
    waterReflectStrength: 0.58,
    waterSpecColor: new THREE.Color('#ffdf9e'),
    waterSpecIntensity: 2.55,
    waterCaustics: 0.14,
    waterWaveAmp: 0.48,
    mistColor: new THREE.Color('#f4e3c0'),
    mistOpacity: 0.38,
    godRayOpacity: 0.48,
    sunFlareOpacity: 0.94,
    starOpacity: 0.0,
    lanternOpacity: 0.0,
    runeGlow: 0.04,
    brazierIntensity: 0.48,
    prowLight: 0.45,
    bloomStrength: 0.36,
    bloomThreshold: 0.80,
    exposure: 1.08,
    weights: [1, 0, 0],
  },
  glacial: {
    sunDir: new THREE.Vector3(-0.42, 0.72, -0.55).normalize(),
    sunColor: new THREE.Color('#fff9ee'),
    sunIntensity: 3.7,
    rimColor: new THREE.Color('#86cce4'),
    rimIntensity: 1.3,
    hemiSky: new THREE.Color('#8ad5f0'),
    hemiGround: new THREE.Color('#254d58'),
    hemiIntensity: 1.44,
    envIntensity: 0.92,
    fogColor: new THREE.Color('#b6deeb'),
    fogDensity: 0.00032,
    waterDeep: new THREE.Color('#087aa3'),
    waterShallow: new THREE.Color('#3ee6f2'),
    waterReflectStrength: 0.54,
    waterSpecColor: new THREE.Color('#f4feff'),
    waterSpecIntensity: 1.85,
    waterCaustics: 1.15,
    waterWaveAmp: 0.26,
    mistColor: new THREE.Color('#e2f6fb'),
    mistOpacity: 0.26,
    godRayOpacity: 0.22,
    sunFlareOpacity: 0.30,
    starOpacity: 0.0,
    lanternOpacity: 0.0,
    runeGlow: 0.02,
    brazierIntensity: 0.06,
    prowLight: 0.05,
    bloomStrength: 0.26,
    bloomThreshold: 0.86,
    exposure: 1.08,
    weights: [0, 1, 0],
  },
  starlight: {
    sunDir: new THREE.Vector3(0.46, 0.52, -0.72).normalize(),
    sunColor: new THREE.Color('#a4c8f8'),
    sunIntensity: 1.9,
    rimColor: new THREE.Color('#5a8ad4'),
    rimIntensity: 1.2,
    hemiSky: new THREE.Color('#28467a'),
    hemiGround: new THREE.Color('#131d2d'),
    hemiIntensity: 0.98,
    envIntensity: 0.54,
    fogColor: new THREE.Color('#0d1b30'),
    fogDensity: 0.00036,
    waterDeep: new THREE.Color('#040e20'),
    waterShallow: new THREE.Color('#0f2a52'),
    waterReflectStrength: 0.92,
    waterSpecColor: new THREE.Color('#bdd8ff'),
    waterSpecIntensity: 0.85,
    waterCaustics: 0.14,
    waterWaveAmp: 0.11,
    mistColor: new THREE.Color('#3c6294'),
    mistOpacity: 0.18,
    godRayOpacity: 0.17,
    sunFlareOpacity: 0.0,
    starOpacity: 1.0,
    lanternOpacity: 1.0,
    runeGlow: 3.4,
    brazierIntensity: 2.8,
    prowLight: 2.8,
    bloomStrength: 0.44,
    bloomThreshold: 0.68,
    exposure: 1.16,
    weights: [0, 0, 1],
  },
};

export function createSkyAndLighting(scene, renderer, textures) {
  // Pre-filter our 3 painted sky panoramas into physically based PMREM environment maps (IBL)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMaps = {};
  for (const key of ['dawn', 'glacial', 'starlight']) {
    const src = textures.skies[key].clone();
    src.mapping = THREE.EquirectangularReflectionMapping;
    src.colorSpace = THREE.SRGBColorSpace;
    src.needsUpdate = true;
    envMaps[key] = pmrem.fromEquirectangular(src).texture;
    src.dispose();
  }
  pmrem.dispose();
  scene.environment = envMaps.dawn;
  scene.environmentIntensity = ATMOSPHERE_PRESETS.dawn.envIntensity;

  // Vast panoramic Sky Dome scaled for the 2.8km+ river canyon & high-altitude Eagle flights
  const skyGeo = new THREE.SphereGeometry(3100, 40, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSkyDawn: { value: textures.skies.dawn },
      uSkyGlacial: { value: textures.skies.glacial },
      uSkyStarlight: { value: textures.skies.starlight },
      uWeights: { value: new THREE.Vector3(1, 0, 0) },
      uSunDir: { value: ATMOSPHERE_PRESETS.dawn.sunDir.clone() },
      uTime: { value: 0 },
      uFastReflect: { value: 0.0 },
      uHorizonDawn: { value: new THREE.Color('#e8ca94') },
      uHorizonGlacial: { value: new THREE.Color('#ccecf5') },
      uHorizonStar: { value: new THREE.Color('#132542') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSkyDawn;
      uniform sampler2D uSkyGlacial;
      uniform sampler2D uSkyStarlight;
      uniform vec3 uWeights;
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uFastReflect;
      uniform vec3 uHorizonDawn;
      uniform vec3 uHorizonGlacial;
      uniform vec3 uHorizonStar;
      varying vec3 vWorldDir;

      // Smooth continuous 3D value noise (zero atan branch cut, zero UV seam anywhere on the 360 sky sphere!)
      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
              mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
              mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm3(vec3 p) {
        float v = 0.0;
        float a = 0.54;
        for (int i = 0; i < 3; i++) {
          v += a * noise3(p);
          p = p * 2.04 + vec3(13.7, 7.3, 5.1);
          a *= 0.48;
        }
        return v;
      }
      float fbm3Fast(vec3 p) {
        return noise3(p) * 0.65 + noise3(p * 2.08 + vec3(13.7, 7.3, 5.1)) * 0.35;
      }

      // Crisp infinite-resolution 3D analytic hash micro-starfield (ZERO raster texture pixelation!)
      float starGrid(vec3 d, float scale, float thresh, float time) {
        vec3 p = d * scale;
        vec3 cell = floor(p);
        vec3 f = fract(p) - 0.5;
        vec3 rnd = vec3(
          hash3(cell),
          hash3(cell + vec3(31.7, 17.3, 43.1)),
          hash3(cell + vec3(67.2, 89.4, 11.9))
        );
        if (rnd.x < thresh) return 0.0;
        vec3 jitter = (rnd - 0.5) * 0.72;
        float dist = length(f - jitter);
        float bright = pow((rnd.x - thresh) / (1.0 - thresh), 2.2);
        float rad = mix(0.058, 0.145, bright);
        float core = exp(-(dist * dist) / max(0.00032, rad * rad * 0.28));
        float tw = 0.68 + 0.32 * sin(time * (1.4 + rnd.y * 2.8) + rnd.z * 62.83);
        return core * (0.25 + 1.35 * bright) * tw;
      }

      vec3 renderCrispStarlightSky(vec3 d, vec3 moonDir, float time) {
        float elev = clamp(d.y, 0.0, 1.0);
        // Deep velvety midnight sapphire-indigo atmospheric gradient (zero banding!)
        vec3 zenith = vec3(0.012, 0.026, 0.068);
        vec3 midSky = vec3(0.028, 0.062, 0.135);
        vec3 lowSky = vec3(0.068, 0.128, 0.225);
        vec3 col = mix(lowSky, midSky, smoothstep(0.0, 0.36, elev));
        col = mix(col, zenith, smoothstep(0.28, 0.88, elev));

        // Tilted diagonal 3D Milky Way galactic plane sweeping right between the 360m Argonath crowns!
        vec3 galAxis = normalize(vec3(0.58, 0.42, 0.69));
        float galDist = abs(dot(d, galAxis));
        float galBand = exp(-(galDist * galDist) / 0.055);
        float n1 = fbm3(d * 4.8 + vec3(1.2, 3.4, 2.1));
        float n2 = fbm3(d * 10.5 - vec3(4.1, 1.8, 5.2));
        float dustRift = smoothstep(0.42, 0.70, fbm3(d * 7.2 + vec3(8.3, 2.1, 4.7)));
        float mwLum = galBand * smoothstep(0.02, 0.24, elev) * (0.48 + 0.92 * n1) * (1.0 - dustRift * 0.54);
        vec3 mwCol = mix(vec3(0.14, 0.23, 0.42), vec3(0.38, 0.48, 0.68), n2);
        mwCol += vec3(0.18, 0.14, 0.09) * smoothstep(0.50, 0.86, n1) * (1.0 - galDist * 2.8);
        col += mwCol * mwLum * 0.92;

        // Delicate high-altitude Middle-earth silver-teal aurora veil whispering far north/above
        float auWave = sin(d.x * 5.5 + n1 * 4.2 + time * 0.08) * 0.5 + 0.5;
        float auBand = exp(-pow((elev - 0.28 - (n1 - 0.5) * 0.14) / 0.11, 2.0)) * smoothstep(0.45, 0.92, auWave);
        col += mix(vec3(0.05, 0.28, 0.30), vec3(0.12, 0.22, 0.40), n2) * auBand * 0.26;

        // 3 razor-sharp multi-scale analytic pinpoint star layers (thousands of crisp unpixelated twinkling stars!)
        float horizFade = smoothstep(-0.01, 0.08, d.y);
        float sFine = starGrid(d, 195.0, 0.905 - galBand * 0.05, time);
        float sMid  = starGrid(d, 118.0, 0.930 - galBand * 0.035, time * 0.85);
        float sHero = starGrid(d, 64.0,  0.960, time * 0.7);
        float tintK = hash3(floor(d * 118.0) + vec3(5.0));
        vec3 starTint = mix(vec3(0.78, 0.89, 1.0), vec3(1.0, 0.92, 0.78), tintK);
        col += (vec3(0.82, 0.90, 1.0) * sFine * 1.15 + starTint * sMid * 1.85 + mix(vec3(0.88, 0.95, 1.0), vec3(1.0, 0.95, 0.84), n2) * sHero * 2.65) * horizFade;

        // Subtle crisp translucent drifting night cloud wisps catching silver moonlight
        float nc = fbm3(vec3(d.x * 3.4 + time * 0.006, d.y * 5.2, d.z * 3.4 - time * 0.004));
        float nWisp = smoothstep(0.58, 0.86, nc) * (1.0 - smoothstep(0.40, 0.82, elev)) * horizFade;
        col = mix(col, vec3(0.07, 0.13, 0.22), nWisp * 0.26);

        // Razor-sharp luminous Ithil moon disc with subtle maria shading & silver Mie halo
        vec3 mDir = normalize(moonDir);
        float mDot = dot(d, mDir);
        float moonHalo = pow(max(mDot, 0.0), 18.0) * 0.14 + pow(max(mDot, 0.0), 120.0) * 0.36;
        col += vec3(0.62, 0.78, 0.98) * moonHalo;
        float moonEdge = smoothstep(0.99915, 0.99945, mDot);
        if (moonEdge > 0.001) {
          float maria = 0.82 + 0.18 * fbm3(d * 95.0);
          col = mix(col, vec3(0.95, 0.97, 1.0) * maria * 1.85, moonEdge);
        }
        return col;
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float elev = clamp(d.y, 0.0, 1.0);
        float v = clamp(pow(elev, 0.70) * 0.94 + 0.03, 0.02, 0.98);

        // Branch-cut-free smooth hemisphere coordinate: ZERO atan() wrap seam anywhere in 360 deg!
        float horizLen = max(0.22, length(d.xz));
        float wx = d.x / horizLen;
        float poleFade = smoothstep(0.68, 0.98, elev);
        vec3 colDawn = vec3(0.0);
        vec3 colGlacial = vec3(0.0);

        if (uWeights.x + uWeights.y > 0.002) {
          float cloudDrift = uFastReflect > 0.5
            ? 0.5
            : fbm3Fast(vec3(d.x * 2.2 + uTime * 0.008, d.y * 3.1, d.z * 2.2 - uTime * 0.006));
          float cloudDetail = uFastReflect > 0.5
            ? 0.5
            : noise3(vec3(d.x * 5.2 - uTime * 0.012, d.y * 6.0, d.z * 5.2 + uTime * 0.009));

          float warpU = (cloudDrift - 0.5) * 0.095 + (d.z * 0.045);
          float warpV = (cloudDetail - 0.5) * 0.045;

          float uSmooth = clamp(0.50 + wx * 0.43 + warpU, 0.025, 0.975);
          float uAlt = clamp(0.50 + (wx * 0.36 + (d.z / horizLen) * 0.14) + warpU * 0.8, 0.025, 0.975);
          float vSmooth = clamp(v + warpV * (1.0 - elev * 0.7), 0.02, 0.98);
          float backBlend = smoothstep(-0.2, 0.85, d.z) * 0.42;
          float wisp = uFastReflect > 0.5
            ? 0.0
            : smoothstep(0.42, 0.80, cloudDrift * 0.65 + cloudDetail * 0.35) * (1.0 - smoothstep(0.58, 0.95, elev));

          if (uWeights.x > 0.002) {
            vec3 dawnA = texture2D(uSkyDawn, vec2(uSmooth, vSmooth)).rgb;
            vec3 dawnB = texture2D(uSkyDawn, vec2(clamp(0.50 + wx * 0.38 - warpU * 1.15, 0.025, 0.975), clamp(v * 0.92 + 0.05, 0.02, 0.98))).rgb;
            colDawn = mix(dawnA, dawnB, backBlend);
            vec3 wispCol = mix(vec3(0.95, 0.82, 0.60), vec3(0.18, 0.34, 0.44), smoothstep(-0.55, 0.55, wx));
            colDawn = mix(colDawn, wispCol, wisp * 0.22);
            colDawn = mix(colDawn, vec3(0.06, 0.15, 0.22), poleFade * 0.90);
          }

          if (uWeights.y > 0.002) {
            vec3 glacA = texture2D(uSkyGlacial, vec2(uAlt, vSmooth)).rgb;
            vec3 glacB = texture2D(uSkyGlacial, vec2(clamp(1.0 - uAlt, 0.025, 0.975), clamp(v * 0.94 + 0.03, 0.02, 0.98))).rgb;
            colGlacial = mix(glacA, glacB, backBlend * 0.85);
            colGlacial = mix(colGlacial, vec3(0.93, 0.98, 1.0), wisp * 0.18);
            colGlacial = mix(colGlacial, vec3(0.18, 0.56, 0.82), poleFade * 0.78);
          }
        }

        // Pure analytic 4K-crisp Starlight sky (replaces stretched blurry raster starfield!)
        vec3 colStar = uWeights.z > 0.002 ? renderCrispStarlightSky(d, uSunDir, uTime) : vec3(0.0);

        vec3 col = colDawn * uWeights.x + colGlacial * uWeights.y + colStar * uWeights.z;

        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float dawnMie = pow(sunDot, 4.5) * 0.50 + pow(sunDot, 32.0) * 1.2 + pow(sunDot, 220.0) * 2.3;
        float glacialMie = pow(sunDot, 12.0) * 0.34 + pow(sunDot, 200.0) * 1.5;

        col += vec3(1.0, 0.82, 0.50) * dawnMie * uWeights.x;
        col += vec3(1.0, 0.98, 0.90) * glacialMie * uWeights.y;

        vec3 hCol = uHorizonDawn * uWeights.x + uHorizonGlacial * uWeights.y + uHorizonStar * uWeights.z;
        float horizonBand = 1.0 - smoothstep(-0.04, 0.17, d.y);
        float sunHorizon = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 2.5);
        hCol += vec3(0.36, 0.24, 0.07) * sunHorizon * uWeights.x;
        col = mix(col, hCol, horizonBand * 0.80);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // Crisp anti-aliased 3D Hero Starfield with subtle Airy discs & delicate 4-point diffraction glints
  const starCount = 2800;
  const starPos = new Float32Array(starCount * 3);
  const starPhase = new Float32Array(starCount);
  const starSize = new Float32Array(starCount);
  const starColor = new Float32Array(starCount * 3);
  const palette = [
    new THREE.Color('#f4f8ff'),
    new THREE.Color('#bfd9ff'),
    new THREE.Color('#ffecc8'),
    new THREE.Color('#d2e6ff'),
    new THREE.Color('#ffdcb4'),
  ];
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(0.04 + Math.random() * 0.96);
    const r = 2500 + Math.random() * 140;
    starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPos[i * 3 + 1] = r * Math.cos(phi);
    starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    starPhase[i] = Math.random() * Math.PI * 2;
    starSize[i] = 1.1 + Math.pow(Math.random(), 4.2) * 7.8;
    const c = palette[i % palette.length];
    starColor[i * 3] = c.r;
    starColor[i * 3 + 1] = c.g;
    starColor[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vHero;
      void main() {
        vColor = aColor;
        vHero = smoothstep(4.2, 8.2, aSize);
        vTwinkle = 0.64 + 0.36 * sin(uTime * (1.2 + mod(aPhase, 1.8)) + aPhase * 5.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (1600.0 / max(10.0, -mv.z)), 1.0, 9.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTwinkle;
      varying float vHero;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        if (d > 0.5) discard;
        float core = exp(-(d * d) / 0.018);
        float spike = (exp(-abs(p.x) * 32.0) * exp(-abs(p.y) * 6.5) + exp(-abs(p.y) * 32.0) * exp(-abs(p.x) * 6.5)) * vHero * 0.55;
        gl_FragColor = vec4(vColor * 1.55, clamp(core + spike, 0.0, 1.0) * vTwinkle * uOpacity);
      }
    `,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // Atmospheric aerial perspective fog tuned so 360m Kings stay razor-crisp yet feel truly massive
  const fog = new THREE.FogExp2(ATMOSPHERE_PRESETS.dawn.fogColor.getHex(), ATMOSPHERE_PRESETS.dawn.fogDensity);
  scene.fog = fog;

  const hemiLight = new THREE.HemisphereLight(
    ATMOSPHERE_PRESETS.dawn.hemiSky,
    ATMOSPHERE_PRESETS.dawn.hemiGround,
    ATMOSPHERE_PRESETS.dawn.hemiIntensity
  );
  scene.add(hemiLight);

  // High-resolution key sunlight casting sweeping shadows across the 360m statues & gorge
  // (Shadow map updates on demand when sun angle changes -> 0.0ms steady-state shadow cost!)
  const sunLight = new THREE.DirectionalLight(ATMOSPHERE_PRESETS.dawn.sunColor, ATMOSPHERE_PRESETS.dawn.sunIntensity);
  sunLight.position.set(-540, 280, -600);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1536, 1536);
  sunLight.shadow.camera.near = 60;
  sunLight.shadow.camera.far = 1850;
  sunLight.shadow.camera.left = -520;
  sunLight.shadow.camera.right = 520;
  sunLight.shadow.camera.top = 520;
  sunLight.shadow.camera.bottom = -520;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.45;
  scene.add(sunLight);

  // Oblique front-west golden raking light carving crisp shadow depth across both sculpted heads, fluted beards, & vertical stone folds
  const frontRakingLight = new THREE.DirectionalLight('#ffd48c', 2.05);
  frontRakingLight.position.set(-460, 250, 380);
  scene.add(frontRakingLight);

  // Cool storm-teal rim bounce from east-northeast
  const rimLight = new THREE.DirectionalLight(ATMOSPHERE_PRESETS.dawn.rimColor, ATMOSPHERE_PRESETS.dawn.rimIntensity);
  rimLight.position.set(420, 340, 340);
  scene.add(rimLight);

  // Subtle upward river bounce illumination under raised stone palms & chins
  const waterBounceLight = new THREE.PointLight('#6fb2bf', 1400, 620, 1.35);
  waterBounceLight.position.set(0, 34, 48);
  scene.add(waterBounceLight);

  // Colossal volumetric diagonal God-Ray light shafts streaming past Anarion's shoulder & between the Kings' raised palms
  const godRayGroup = new THREE.Group();
  const rayMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uColor: { value: new THREE.Color('#ffdf9c') },
      uOpacity: { value: ATMOSPHERE_PRESETS.dawn.godRayOpacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      varying vec2 vUv;
      varying float vEdge;
      varying float vCamDist;
      varying float vSeed;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec3 n = normalize(normalMatrix * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vEdge = abs(dot(n, normalize(-mv.xyz)));
        vCamDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying float vEdge;
      varying float vCamDist;
      varying float vSeed;
      varying vec3 vWorldPos;
      void main() {
        float across = pow(max(sin(vUv.x * 3.14159265), 0.0), 2.35);
        // Pour brightly from high between the crowns and dissipate softly into the canyon river mist
        float along = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
        // Organic non-repeating multi-frequency caustic sub-shafts + drifting atmospheric mist motes
        float s1 = sin(vUv.x * 11.3 + vSeed * 4.1 + uTime * 0.14);
        float s2 = sin(vUv.x * 23.7 - vSeed * 2.7 - uTime * 0.19);
        float drift = 0.72 + 0.28 * sin(vWorldPos.y * 0.022 - uTime * 0.28 + vSeed * 6.0);
        float bands = (0.58 + 0.26 * s1 + 0.16 * s2) * drift;
        float nearFade = smoothstep(18.0, 78.0, vCamDist);
        float alpha = across * along * bands * smoothstep(0.08, 0.52, vEdge) * nearFade * uOpacity;
        vec3 col = uColor * (0.92 + 0.28 * smoothstep(0.35, 0.92, vUv.y));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const rayConfigs = [
    // West cliff notch shafts streaming past Anarion's shoulder
    { pos: [-152, 178, 12], rot: [0.05, 0.14, -0.84], w: 128, h: 590, seed: 0.7 },
    { pos: [-108, 154, 46], rot: [-0.04, 0.22, -0.96], w: 106, h: 530, seed: 1.9 },
    { pos: [-186, 198, -34], rot: [0.08, 0.08, -0.68], w: 148, h: 630, seed: 3.1 },
    { pos: [-74, 126, 82], rot: [0.0, 0.26, -1.06], w: 96, h: 480, seed: 4.3 },
    { pos: [-160, 232, -62], rot: [0.04, -0.04, -0.52], w: 124, h: 560, seed: 5.5 },
    // Monumental central-chasm shafts pouring diagonally between Anarion & Isildur's raised palms
    { pos: [-38, 224, 18], rot: [0.03, 0.10, -0.64], w: 112, h: 540, seed: 6.8 },
    { pos: [2, 246, -8], rot: [0.02, -0.08, -0.56], w: 120, h: 560, seed: 8.2 },
    { pos: [42, 212, 34], rot: [-0.03, 0.18, -0.62], w: 98, h: 500, seed: 9.7 },
  ];
  for (const cfg of rayConfigs) {
    const geo = new THREE.PlaneGeometry(cfg.w, cfg.h, 1, 1);
    geo.translate(0, -cfg.h * 0.36, 0);
    const seedAttr = new Float32Array(geo.attributes.position.count).fill(cfg.seed);
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedAttr, 1));
    const mesh = new THREE.Mesh(geo, rayMat);
    mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
    mesh.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
    godRayGroup.add(mesh);
  }
  scene.add(godRayGroup);

  // Blazing anamorphic dawn sun burst perched in the low West cliff notch beside Anarion's shoulder
  const sunFlareMat = new THREE.SpriteMaterial({
    map: textures.sunFlare,
    color: new THREE.Color('#ffebc2'),
    transparent: true,
    opacity: ATMOSPHERE_PRESETS.dawn.sunFlareOpacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sunFlare = new THREE.Sprite(sunFlareMat);
  sunFlare.position.set(-185, 172, -55);
  sunFlare.scale.set(420, 420, 1);
  scene.add(sunFlare);

  const innerHaloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffd078'),
    transparent: true,
    opacity: 0.46,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const innerHalo = new THREE.Sprite(innerHaloMat);
  innerHalo.position.set(-148, 154, -24);
  innerHalo.scale.set(255, 255, 1);
  scene.add(innerHalo);

  const state = {
    targetMode: 'dawn',
    activeEnvMode: 'dawn',
    sunDir: ATMOSPHERE_PRESETS.dawn.sunDir.clone(),
    sunColor: ATMOSPHERE_PRESETS.dawn.sunColor.clone(),
    sunIntensity: ATMOSPHERE_PRESETS.dawn.sunIntensity,
    rimColor: ATMOSPHERE_PRESETS.dawn.rimColor.clone(),
    rimIntensity: ATMOSPHERE_PRESETS.dawn.rimIntensity,
    hemiSky: ATMOSPHERE_PRESETS.dawn.hemiSky.clone(),
    hemiGround: ATMOSPHERE_PRESETS.dawn.hemiGround.clone(),
    hemiIntensity: ATMOSPHERE_PRESETS.dawn.hemiIntensity,
    envIntensity: ATMOSPHERE_PRESETS.dawn.envIntensity,
    fogColor: ATMOSPHERE_PRESETS.dawn.fogColor.clone(),
    fogDensity: ATMOSPHERE_PRESETS.dawn.fogDensity,
    waterDeep: ATMOSPHERE_PRESETS.dawn.waterDeep.clone(),
    waterShallow: ATMOSPHERE_PRESETS.dawn.waterShallow.clone(),
    waterReflectStrength: ATMOSPHERE_PRESETS.dawn.waterReflectStrength,
    waterSpecColor: ATMOSPHERE_PRESETS.dawn.waterSpecColor.clone(),
    waterSpecIntensity: ATMOSPHERE_PRESETS.dawn.waterSpecIntensity,
    waterCaustics: ATMOSPHERE_PRESETS.dawn.waterCaustics,
    waterWaveAmp: ATMOSPHERE_PRESETS.dawn.waterWaveAmp,
    mistColor: ATMOSPHERE_PRESETS.dawn.mistColor.clone(),
    mistOpacity: ATMOSPHERE_PRESETS.dawn.mistOpacity,
    godRayOpacity: ATMOSPHERE_PRESETS.dawn.godRayOpacity,
    sunFlareOpacity: ATMOSPHERE_PRESETS.dawn.sunFlareOpacity,
    starOpacity: ATMOSPHERE_PRESETS.dawn.starOpacity,
    lanternOpacity: ATMOSPHERE_PRESETS.dawn.lanternOpacity,
    runeGlow: ATMOSPHERE_PRESETS.dawn.runeGlow,
    brazierIntensity: ATMOSPHERE_PRESETS.dawn.brazierIntensity,
    prowLight: ATMOSPHERE_PRESETS.dawn.prowLight,
    bloomStrength: ATMOSPHERE_PRESETS.dawn.bloomStrength,
    bloomThreshold: ATMOSPHERE_PRESETS.dawn.bloomThreshold,
    exposure: ATMOSPHERE_PRESETS.dawn.exposure,
    weights: new THREE.Vector3(1, 0, 0),
  };

  function applyInstant(mode) {
    const p = ATMOSPHERE_PRESETS[mode] || ATMOSPHERE_PRESETS.dawn;
    state.targetMode = mode;
    state.activeEnvMode = mode;
    scene.environment = envMaps[mode];
    state.sunDir.copy(p.sunDir);
    state.sunColor.copy(p.sunColor);
    state.sunIntensity = p.sunIntensity;
    state.rimColor.copy(p.rimColor);
    state.rimIntensity = p.rimIntensity;
    state.hemiSky.copy(p.hemiSky);
    state.hemiGround.copy(p.hemiGround);
    state.hemiIntensity = p.hemiIntensity;
    state.envIntensity = p.envIntensity;
    state.fogColor.copy(p.fogColor);
    state.fogDensity = p.fogDensity;
    state.waterDeep.copy(p.waterDeep);
    state.waterShallow.copy(p.waterShallow);
    state.waterReflectStrength = p.waterReflectStrength;
    state.waterSpecColor.copy(p.waterSpecColor);
    state.waterSpecIntensity = p.waterSpecIntensity;
    state.waterCaustics = p.waterCaustics;
    state.waterWaveAmp = p.waterWaveAmp;
    state.mistColor.copy(p.mistColor);
    state.mistOpacity = p.mistOpacity;
    state.godRayOpacity = p.godRayOpacity;
    state.sunFlareOpacity = p.sunFlareOpacity;
    state.starOpacity = p.starOpacity;
    state.lanternOpacity = p.lanternOpacity;
    state.runeGlow = p.runeGlow;
    state.brazierIntensity = p.brazierIntensity;
    state.prowLight = p.prowLight;
    state.bloomStrength = p.bloomStrength;
    state.bloomThreshold = p.bloomThreshold;
    state.exposure = p.exposure;
    state.weights.set(p.weights[0], p.weights[1], p.weights[2]);
    syncScene(0, new THREE.Vector3(0, 2, 740));
  }

  function syncScene(elapsed, camPos) {
    skyDome.position.set(camPos.x, 0, camPos.z);
    stars.position.set(camPos.x, 0, camPos.z);

    skyMat.uniforms.uTime.value = elapsed;
    skyMat.uniforms.uWeights.value.copy(state.weights);
    skyMat.uniforms.uSunDir.value.copy(state.sunDir);

    starMat.uniforms.uTime.value = elapsed;
    starMat.uniforms.uOpacity.value = state.starOpacity;
    stars.visible = state.starOpacity > 0.01;

    sunLight.color.copy(state.sunColor);
    sunLight.intensity = state.sunIntensity;
    sunLight.position.copy(state.sunDir).multiplyScalar(820);

    frontRakingLight.intensity = 2.05 * state.weights.x + 1.38 * state.weights.y + 0.88 * state.weights.z;
    frontRakingLight.color.setRGB(
      1.0 * state.weights.x + 0.92 * state.weights.y + 0.62 * state.weights.z,
      0.83 * state.weights.x + 0.97 * state.weights.y + 0.78 * state.weights.z,
      0.56 * state.weights.x + 1.0 * state.weights.y + 1.0 * state.weights.z
    );

    rimLight.color.copy(state.rimColor);
    rimLight.intensity = state.rimIntensity;

    hemiLight.color.copy(state.hemiSky);
    hemiLight.groundColor.copy(state.hemiGround);
    hemiLight.intensity = state.hemiIntensity;
    scene.environmentIntensity = state.envIntensity;

    const dominant =
      state.weights.x >= state.weights.y && state.weights.x >= state.weights.z
        ? 'dawn'
        : state.weights.y >= state.weights.z
          ? 'glacial'
          : 'starlight';
    if (dominant !== state.activeEnvMode) {
      state.activeEnvMode = dominant;
      scene.environment = envMaps[dominant];
    }

    waterBounceLight.color.copy(state.waterShallow);
    waterBounceLight.intensity = 1100 * state.weights.x + 2100 * state.weights.y + 680 * state.weights.z;

    fog.color.copy(state.fogColor);
    fog.density = state.fogDensity;

    const southFade = THREE.MathUtils.smoothstep(camPos.z, -240, 120);
    rayMat.uniforms.uTime.value = elapsed;
    rayMat.uniforms.uOpacity.value = state.godRayOpacity * (0.20 + 0.80 * southFade);
    rayMat.uniforms.uColor.value.setRGB(
      1.0 * state.weights.x + 0.86 * state.weights.y + 0.62 * state.weights.z,
      0.86 * state.weights.x + 0.97 * state.weights.y + 0.80 * state.weights.z,
      0.58 * state.weights.x + 1.0 * state.weights.y + 1.0 * state.weights.z
    );
    godRayGroup.visible = rayMat.uniforms.uOpacity.value > 0.008;

    sunFlareMat.opacity = state.sunFlareOpacity * (0.16 + 0.84 * southFade);
    innerHaloMat.opacity = state.sunFlareOpacity * 0.44 * (0.14 + 0.86 * southFade);
    sunFlare.visible = sunFlareMat.opacity > 0.01;
    innerHalo.visible = innerHaloMat.opacity > 0.01;
  }

  let shadowDirtyFrames = 2;
  const _prevSunDir = state.sunDir.clone();

  function setMode(mode, instant = false) {
    if (!ATMOSPHERE_PRESETS[mode]) return;
    shadowDirtyFrames = 3;
    if (instant) applyInstant(mode);
    else state.targetMode = mode;
  }

  function update(dt, elapsed, camPos) {
    const p = ATMOSPHERE_PRESETS[state.targetMode];
    const k = 1 - Math.exp(-dt * 1.9);

    _prevSunDir.copy(state.sunDir);
    state.sunDir.lerp(p.sunDir, k).normalize();
    if (_prevSunDir.distanceToSquared(state.sunDir) > 1e-6) {
      shadowDirtyFrames = Math.max(shadowDirtyFrames, 2);
    }
    state.sunColor.lerp(p.sunColor, k);
    state.sunIntensity = THREE.MathUtils.lerp(state.sunIntensity, p.sunIntensity, k);
    state.rimColor.lerp(p.rimColor, k);
    state.rimIntensity = THREE.MathUtils.lerp(state.rimIntensity, p.rimIntensity, k);
    state.hemiSky.lerp(p.hemiSky, k);
    state.hemiGround.lerp(p.hemiGround, k);
    state.hemiIntensity = THREE.MathUtils.lerp(state.hemiIntensity, p.hemiIntensity, k);
    state.envIntensity = THREE.MathUtils.lerp(state.envIntensity, p.envIntensity, k);
    state.fogColor.lerp(p.fogColor, k);
    state.fogDensity = THREE.MathUtils.lerp(state.fogDensity, p.fogDensity, k);
    state.waterDeep.lerp(p.waterDeep, k);
    state.waterShallow.lerp(p.waterShallow, k);
    state.waterReflectStrength = THREE.MathUtils.lerp(state.waterReflectStrength, p.waterReflectStrength, k);
    state.waterSpecColor.lerp(p.waterSpecColor, k);
    state.waterSpecIntensity = THREE.MathUtils.lerp(state.waterSpecIntensity, p.waterSpecIntensity, k);
    state.waterCaustics = THREE.MathUtils.lerp(state.waterCaustics, p.waterCaustics, k);
    state.waterWaveAmp = THREE.MathUtils.lerp(state.waterWaveAmp, p.waterWaveAmp, k);
    state.mistColor.lerp(p.mistColor, k);
    state.mistOpacity = THREE.MathUtils.lerp(state.mistOpacity, p.mistOpacity, k);
    state.godRayOpacity = THREE.MathUtils.lerp(state.godRayOpacity, p.godRayOpacity, k);
    state.sunFlareOpacity = THREE.MathUtils.lerp(state.sunFlareOpacity, p.sunFlareOpacity, k);
    state.starOpacity = THREE.MathUtils.lerp(state.starOpacity, p.starOpacity, k);
    state.lanternOpacity = THREE.MathUtils.lerp(state.lanternOpacity, p.lanternOpacity, k);
    state.runeGlow = THREE.MathUtils.lerp(state.runeGlow, p.runeGlow, k);
    state.brazierIntensity = THREE.MathUtils.lerp(state.brazierIntensity, p.brazierIntensity, k);
    state.prowLight = THREE.MathUtils.lerp(state.prowLight, p.prowLight, k);
    state.bloomStrength = THREE.MathUtils.lerp(state.bloomStrength, p.bloomStrength, k);
    state.bloomThreshold = THREE.MathUtils.lerp(state.bloomThreshold, p.bloomThreshold, k);
    state.exposure = THREE.MathUtils.lerp(state.exposure, p.exposure, k);

    state.weights.x = THREE.MathUtils.lerp(state.weights.x, p.weights[0], k);
    state.weights.y = THREE.MathUtils.lerp(state.weights.y, p.weights[1], k);
    state.weights.z = THREE.MathUtils.lerp(state.weights.z, p.weights[2], k);

    syncScene(elapsed, camPos);
  }

  return {
    state,
    setMode,
    update,
    setFastReflect: (fast) => { skyMat.uniforms.uFastReflect.value = fast ? 1.0 : 0.0; },
    consumeShadowDirty: () => {
      if (shadowDirtyFrames > 0) {
        shadowDirtyFrames--;
        return true;
      }
      return false;
    },
    sunFlare,
    innerHalo,
    godRayGroup,
  };
}
