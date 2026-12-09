import * as THREE from 'three';
import { createGLTFLoader } from './gltfLoader.js';
import { STATUE_POSITIONS, STATUE_SCALE, clamp } from './river.js';

function loadGLB(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

/**
 * Low-shoreline wrought-iron Gondorian cliff brazier anchored subtly beside the 360m Kings' rock ledges
 * (glows richly during Starlight night without cluttering the authentic daytime movie silhouette).
 */
function buildBrazier(textures, flameMaterials, brazierLights) {
  const group = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#23272c',
    roughness: 0.58,
    metalness: 0.78,
  });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 7.2, 22), ironMat);
  post.position.set(0, -1.6, 0);
  group.add(post);

  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 1.5, 2.8, 24), ironMat);
  bowl.position.set(0, 2.2, 0);
  group.add(bowl);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.28, 12, 28), ironMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.6, 0);
  group.add(rim);

  const flameMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.45 },
      uSeed: { value: Math.random() * 20 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.x += sin(uTime * 4.8 + uv.y * 4.2 + uSeed) * 0.65 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        float dx = abs(uv.x - 0.5) * 2.0;
        float taper = mix(0.82, 0.06, pow(uv.y, 0.85));
        float turb = sin(uv.y * 12.0 - uTime * 9.0 + uSeed) * 0.14;
        float mask = 1.0 - smoothstep(taper * 0.35, taper + 0.18 + turb, dx);
        mask *= smoothstep(0.0, 0.14, uv.y) * (1.0 - smoothstep(0.55, 1.0, uv.y));
        vec3 col = mix(vec3(1.0, 0.94, 0.72), vec3(1.0, 0.42, 0.08), pow(uv.y, 0.75));
        gl_FragColor = vec4(col * 1.9, mask * uIntensity);
      }
    `,
  });
  flameMaterials.push(flameMat);

  for (let i = 0; i < 2; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 8.2, 2, 6), flameMat);
    f.position.set(0, 6.8, 0);
    f.rotation.y = (i * Math.PI) / 2 + 0.35;
    group.add(f);
  }

  const haloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffaa46'),
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.set(0, 6.2, 0);
  halo.scale.set(22.0, 22.0, 1);
  group.add(halo);
  brazierLights.push({ haloMat, seed: Math.random() * 10 });

  return group;
}

/**
 * Load our Blender 5.3.1 sculpted & Cycles-Metal-AO-baked movie-accurate Argonath Kings
 * (`anarion.glb` & `isildur.glb`) scaled to a colossal, imposing ~360 meters tall straddling
 * the River Anduin gorge with exact 3/4 inward movie angles!
 */
export async function createArgonathStatues(scene, renderer, textures) {
  const loader = createGLTFLoader();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const [anGltf, isGltf] = await Promise.all([
    loadGLB(loader, './models/anarion.glb'),
    loadGLB(loader, './models/isildur.glb'),
  ]);

  const runeMaterials = [];

  function enhanceModel(root) {
    root.scale.setScalar(STATUE_SCALE);
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true;
      obj.receiveShadow = true;

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        if (m.map) m.map.anisotropy = maxAniso;
        if (m.normalMap) m.normalMap.anisotropy = maxAniso;
        if (m.roughnessMap) m.roughnessMap.anisotropy = maxAniso;

        if (m.name && m.name.includes('RuneFrieze')) {
          const em = textures.rune.emissiveMap.clone();
          em.repeat.set(1, 1);
          em.wrapS = em.wrapT = THREE.RepeatWrapping;
          em.needsUpdate = true;
          // Blend dark wet basalt tone seamlessly into the shoreline rock by day; shimmer softly in Starlight!
          m.color = new THREE.Color('#34393d');
          m.roughness = 0.94;
          m.envMapIntensity = 0.45;
          m.emissiveMap = em;
          m.emissive = new THREE.Color('#66d8ff');
          m.emissiveIntensity = 0.0;
          m.needsUpdate = true;
          runeMaterials.push(m);
        }

        if (m.name && (m.name.includes('FaceRelief') || m.name.includes('HandRelief'))) {
          m.color.setRGB(0.84, 0.86, 0.88);
          m.normalScale = new THREE.Vector2(2.65, 2.65);
          m.roughness = 0.85;
          m.envMapIntensity = 0.80;
        } else if (m.name && (m.name.includes('Drapery') || m.name.includes('Stone'))) {
          // Lift ash-grey micro-granite factor so robes, armor, wrists, hands & faces share ONE seamless stone value!
          m.color.setRGB(1.16, 1.18, 1.20);
          m.normalScale = new THREE.Vector2(2.55, 2.55);
          m.roughness = 0.87;
          m.envMapIntensity = 0.84;
        } else if (m.name && m.name.includes('Cliff')) {
          // Match statue base rock crags seamlessly into the cool ash-slate granite of the Kings & gorge cliffs!
          m.color.setRGB(0.88, 0.94, 1.00);
          m.normalScale = new THREE.Vector2(2.35, 2.35);
          m.roughness = 0.91;
          m.envMapIntensity = 0.68;
        }
      }
    });
  }

  const westKing = new THREE.Group();
  enhanceModel(anGltf.scene);
  westKing.add(anGltf.scene);
  westKing.position.set(STATUE_POSITIONS.west.x, 0, STATUE_POSITIONS.west.z);
  westKing.rotation.y = 0.24; // Iconic movie 3/4 inward heroic turn
  scene.add(westKing);

  const eastKing = new THREE.Group();
  enhanceModel(isGltf.scene);
  eastKing.add(isGltf.scene);
  eastKing.position.set(STATUE_POSITIONS.east.x, 0, STATUE_POSITIONS.east.z);
  eastKing.rotation.y = -0.20;
  scene.add(eastKing);

  // Subtle slender additive glowing fuller line along Isildur's ~145m greatsword (Starlight mode only)
  const swordGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#7ae0ff'),
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const swordGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 34.0 * STATUE_SCALE), swordGlowMat);
  swordGlow.position.set(-2.4 * STATUE_SCALE, 34.0 * STATUE_SCALE, 10.65 * STATUE_SCALE);
  eastKing.add(swordGlow);

  // Subtle weathered shoreline braziers resting low on the outer living rocks (keep bare foot & movie base pure!)
  const flameMaterials = [];
  const brazierLights = [];

  const westBrazier = buildBrazier(textures, flameMaterials, brazierLights);
  westBrazier.position.set(-40.0, 21.0, 28.0);
  westKing.add(westBrazier);

  const eastBrazier = buildBrazier(textures, flameMaterials, brazierLights);
  eastBrazier.position.set(36.0, 23.0, 26.0);
  eastKing.add(eastBrazier);

  function update(elapsed, atmoState) {
    const pulse = 0.88 + 0.12 * Math.sin(elapsed * 1.45);
    for (const rm of runeMaterials) {
      rm.emissiveIntensity = atmoState.runeGlow * 1.45 * pulse;
      rm.emissive.setRGB(
        THREE.MathUtils.lerp(1.0, 0.40, atmoState.weights.z),
        THREE.MathUtils.lerp(0.84, 0.86, atmoState.weights.z),
        THREE.MathUtils.lerp(0.45, 1.0, atmoState.weights.z)
      );
    }
    swordGlowMat.opacity = clamp(atmoState.weights.z * 0.56 * pulse, 0, 0.65);

    const nightBoost = atmoState.weights.z;
    for (const fm of flameMaterials) {
      fm.uniforms.uTime.value = elapsed;
      fm.uniforms.uIntensity.value = clamp(atmoState.brazierIntensity * (0.28 + nightBoost * 0.42), 0.02, 1.25);
    }
    for (const bl of brazierLights) {
      const flick = 0.84 + 0.16 * Math.sin(elapsed * 8.4 + bl.seed) * Math.cos(elapsed * 13.1 + bl.seed * 2.0);
      bl.haloMat.opacity = clamp(atmoState.brazierIntensity * (0.18 + nightBoost * 0.42) * flick, 0.0, 0.92);
    }
  }

  return { westKing, eastKing, update };
}
