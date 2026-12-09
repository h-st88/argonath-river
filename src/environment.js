import * as THREE from 'three';
import { createGLTFLoader } from './gltfLoader.js';
import {
  getRiverCenterX,
  getRiverHalfWidth,
  getTerrainHeight,
  getCaveTunnelInfo,
  RIVER_BOULDERS,
  BUTTRESS_SPECS,
  TOL_BRANDIR_SPEC,
  QUAY_SPEC,
  OVERLOOK_POS,
  WATERFALL_SPECS,
  clamp,
  smoothstep,
  fbm2D,
} from './river.js';
import { createPhysicsWaterfalls } from './waterfalls.js';
import { createSecretCaves } from './caves.js';

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function loadGLB(loader, url) {
  return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
}

function configureFoliageMat(mat, maxAniso) {
  if (!mat) return;
  if (mat.map) mat.map.anisotropy = maxAniso;
  if (mat.normalMap) mat.normalMap.anisotropy = maxAniso;
  mat.side = THREE.DoubleSide;
  mat.transparent = false;
  mat.alphaTest = 0.36;
  mat.depthWrite = true;
  mat.roughness = 0.78;
  mat.metalness = 0.0;
  mat.envMapIntensity = 0.58;
  mat.needsUpdate = true;
}

function buildEagleWingGeometry(side) {
  const s = new THREE.Shape();
  s.moveTo(0, 0.14);
  s.quadraticCurveTo(side * 0.58, 0.36, side * 1.48, 0.08);
  s.lineTo(side * 1.38, -0.14);
  s.quadraticCurveTo(side * 0.68, -0.10, 0, -0.22);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s, 8);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildRuinedQuay(textures, pavilionLights) {
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.statue.map,
    normalMap: textures.statue.normalMap,
    roughness: 0.86,
    color: new THREE.Color('#cfc8b9'),
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    roughness: 0.62,
    color: new THREE.Color('#8e6e4e'),
  });

  const g = new THREE.Group();
  g.position.set(QUAY_SPEC.x, 0, QUAY_SPEC.z);
  g.rotation.y = QUAY_SPEC.rotY;

  const deck = new THREE.Mesh(new THREE.BoxGeometry(34.0, 0.65, 7.2), woodMat);
  deck.position.set(14.0, 1.45, 0);
  deck.receiveShadow = true;
  g.add(deck);

  for (let i = 0; i < 8; i++) {
    for (const s of [-3.1, 3.1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 8.2, 18), woodMat);
      p.position.set(i * 4.6 - 1.2, -0.9, s);
      g.add(p);
    }
  }
  for (const s of [-5.0, 5.0]) {
    const h = s < 0 ? 18.0 : 12.2;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, h, 22), stoneMat);
    c.position.set(-4.0, h * 0.5, s);
    g.add(c);
  }

  const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 7.2, 16), woodMat);
  lPost.position.set(28.5, 4.8, 2.8);
  g.add(lPost);

  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.65, 2), new THREE.MeshBasicMaterial({ color: '#ffdf92' }));
  orb.position.set(28.5, 8.4, 2.8);
  g.add(orb);

  const haloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffbd62'),
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.set(28.5, 8.4, 2.8);
  halo.scale.set(13.0, 13.0, 1);
  g.add(halo);
  pavilionLights.push({ haloMat });

  return g;
}

export async function createEnvironment(scene, renderer, textures) {
  const rand = seededRandom(42771);
  const loader = createGLTFLoader();
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const reflectionCullList = [];

  // Load sculpted Blender fjord massifs, Watch-Shrine & 6 alpha-cutout macro botanical species (trees, grass, vines, ferns, shrubs!)
  const [cragGltf, tolGltf, pavGltf, pineGltf, cedarGltf, fernGltf, shrubGltf, grassGltf, vineGltf] = await Promise.all([
    loadGLB(loader, './models/cliff_buttress_a.glb'),
    loadGLB(loader, './models/tol_brandir.glb'),
    loadGLB(loader, './models/overlook_pavilion.glb'),
    loadGLB(loader, './models/pine_hero.glb'),
    loadGLB(loader, './models/cypress_hero.glb'),
    loadGLB(loader, './models/fern_clump.glb'),
    loadGLB(loader, './models/shrub_clump.glb'),
    loadGLB(loader, './models/grass_clump.glb'),
    loadGLB(loader, './models/cliff_vine.glb'),
  ]);

/**
 * Inject TRUE World-Space Triplanar Rock Mapping + Dual-Scale Macro Anti-Tiling + Whiteout
 * World-Space Triplanar Normal Mapping onto any MeshStandardMaterial (supports InstancedMesh!).
 * Guarantees 100% consistent rock grain across all 3.6 km of gorge cliffs, buttress massifs,
 * and Tol Brandir — ZERO vertical texture stretching, ZERO wavy contour rings, ZERO seams!
 */
function applyTriplanarRockShader(mat, tileMeters = 52.0) {
  if (!mat) return;
  for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
    if (tex) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
    }
  }
  const invScale = (1.0 / tileMeters).toFixed(6);
  mat.customProgramCacheKey = () => `triplanar-rock-${tileMeters}`;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTriWorldPos;
varying vec3 vTriWorldNormal;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 triPos4 = vec4( transformed, 1.0 );
vec3 triN3 = objectNormal;
#ifdef USE_INSTANCING
  mat3 triIm = mat3( instanceMatrix );
  triPos4 = instanceMatrix * triPos4;
  triN3 /= vec3( dot( triIm[ 0 ], triIm[ 0 ] ), dot( triIm[ 1 ], triIm[ 1 ] ), dot( triIm[ 2 ], triIm[ 2 ] ) );
  triN3 = triIm * triN3;
#endif
mat3 triMm = mat3( modelMatrix );
triN3 /= vec3( dot( triMm[ 0 ], triMm[ 0 ] ), dot( triMm[ 1 ], triMm[ 1 ] ), dot( triMm[ 2 ], triMm[ 2 ] ) );
vTriWorldPos = ( modelMatrix * triPos4 ).xyz;
vTriWorldNormal = normalize( triMm * triN3 );`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTriWorldPos;
varying vec3 vTriWorldNormal;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec3 triWn = normalize( vTriWorldNormal );
  vec3 triW = pow( abs( triWn ), vec3( 4.0 ) );
  triW /= max( 0.0001, triW.x + triW.y + triW.z );
  float triSc = ${invScale};
  vec2 triUvX = vTriWorldPos.zy * triSc;
  vec2 triUvY = vTriWorldPos.xz * triSc;
  vec2 triUvZ = vTriWorldPos.xy * triSc;
  vec4 triDiff = texture2D( map, triUvX ) * triW.x
               + texture2D( map, triUvY ) * triW.y
               + texture2D( map, triUvZ ) * triW.z;
  vec4 triMacro = texture2D( map, triUvX * 0.23 + vec2( 0.37, 0.19 ) ) * triW.x
                + texture2D( map, triUvY * 0.23 + vec2( 0.11, 0.61 ) ) * triW.y
                + texture2D( map, triUvZ * 0.23 + vec2( 0.53, 0.29 ) ) * triW.z;
  vec3 triBase = triDiff.rgb * mix( vec3( 1.0 ), vec3( 0.64 + triMacro.rgb * 0.74 ), 0.46 );
  // Harmonize warm cliff rock directly to the cool weathered ash-slate granite of the Argonath statues!
  float triLuma = dot( triBase, vec3( 0.299, 0.587, 0.114 ) );
  vec3 statueSlate = vec3( triLuma * 0.93, triLuma * 0.97, triLuma * 1.02 );
  vec4 sampledDiffuseColor = vec4( mix( triBase, statueSlate, 0.82 ), 1.0 );
  diffuseColor *= sampledDiffuseColor;
#endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec3 triWnR = normalize( vTriWorldNormal );
  vec3 triWR = pow( abs( triWnR ), vec3( 4.0 ) );
  triWR /= max( 0.0001, triWR.x + triWR.y + triWR.z );
  float triScR = ${invScale};
  float triR = texture2D( roughnessMap, vTriWorldPos.zy * triScR ).g * triWR.x
             + texture2D( roughnessMap, vTriWorldPos.xz * triScR ).g * triWR.y
             + texture2D( roughnessMap, vTriWorldPos.xy * triScR ).g * triWR.z;
  roughnessFactor *= triR;
#endif`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#if defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 triWnN = normalize( vTriWorldNormal );
  vec3 triWN = pow( abs( triWnN ), vec3( 4.0 ) );
  triWN /= max( 0.0001, triWN.x + triWN.y + triWN.z );
  float triScN = ${invScale};
  vec3 tnX = texture2D( normalMap, vTriWorldPos.zy * triScN ).xyz * 2.0 - 1.0;
  vec3 tnY = texture2D( normalMap, vTriWorldPos.xz * triScN ).xyz * 2.0 - 1.0;
  vec3 tnZ = texture2D( normalMap, vTriWorldPos.xy * triScN ).xyz * 2.0 - 1.0;
  tnX.xy *= normalScale;
  tnY.xy *= normalScale;
  tnZ.xy *= normalScale;
  vec3 triSgn = vec3( triWnN.x >= 0.0 ? 1.0 : -1.0, triWnN.y >= 0.0 ? 1.0 : -1.0, triWnN.z >= 0.0 ? 1.0 : -1.0 );
  vec3 nX = vec3( tnX.z * triSgn.x, tnX.y + triWnN.y, tnX.x + triWnN.z );
  vec3 nY = vec3( tnY.x + triWnN.x, tnY.z * triSgn.y, tnY.y + triWnN.z );
  vec3 nZ = vec3( tnZ.x + triWnN.x, tnZ.y + triWnN.y, tnZ.z * triSgn.z );
  vec3 triWorldN = normalize( nX * triWN.x + nY * triWN.y + nZ * triWN.z );
  normal = normalize( ( viewMatrix * vec4( triWorldN, 0.0 ) ).xyz );
#endif`
      );
  };
  mat.needsUpdate = true;
}

  for (const g of [cragGltf, tolGltf, pavGltf]) {
    const isGeologyMassif = g === cragGltf || g === tolGltf;
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m?.map) m.map.anisotropy = maxAniso;
        if (m?.normalMap) m.normalMap.anisotropy = maxAniso;
        if (m) m.envMapIntensity = isGeologyMassif ? 0.62 : 0.68;
        if (isGeologyMassif && m) {
          m.color = new THREE.Color('#c2c8ce');
          m.roughness = 0.91;
          m.normalScale = new THREE.Vector2(2.0, 2.0);
          applyTriplanarRockShader(m, 52.0);
        }
      }
    });
  }

  // --- 1. Massive Continuous 3.6km Fiordland Gorge Terrain (Poly Haven marble_cliff_05 Triplanar Rock) ---
  const cliffSrc = textures.phCliff || textures.cliff;
  const cliffMap = cliffSrc.map.clone();
  const cliffNorm = cliffSrc.normalMap.clone();
  const cliffRough = cliffSrc.roughnessMap.clone();
  for (const t of [cliffMap, cliffNorm, cliffRough]) {
    t.repeat.set(1, 1);
    t.anisotropy = maxAniso;
    t.needsUpdate = true;
  }

  const terrainMat = new THREE.MeshStandardMaterial({
    map: cliffMap,
    normalMap: cliffNorm,
    normalScale: new THREE.Vector2(2.0, 2.0),
    roughnessMap: cliffRough,
    roughness: 0.91,
    metalness: 0.02,
    vertexColors: true,
    color: new THREE.Color('#c2c8ce'),
    envMapIntensity: 0.68,
  });
  applyTriplanarRockShader(terrainMat, 52.0);

  // High-resolution 320x380 gorge & lake heightfield with balanced X concentration across both inner cliffs & wide horizon!
  const segX = 320;
  const segZ = 380;
  const tGeo = new THREE.PlaneGeometry(2600, 3600, segX, segZ);
  tGeo.rotateX(-Math.PI / 2);
  tGeo.translate(0, 0, -180);

  const pos = tGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const rawX = pos.getX(i);
    const nx = rawX / 1300;
    const ax = Math.abs(nx);
    const wx = Math.sign(nx) * (0.52 * ax + 0.48 * Math.pow(ax, 1.65)) * 1300;
    const wz = pos.getZ(i);
    pos.setX(i, wx);
    pos.setY(i, getTerrainHeight(wx, wz));
  }
  tGeo.computeVertexNormals();

  const norm = tGeo.attributes.normal;
  const tCol = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norm.getY(i);
    const nVar = fbm2D(x * 0.0075 + 1.5, z * 0.0075 - 2.1, 3);
    const nMineral = fbm2D(x * 0.0032 - 3.4, z * 0.0032 + 4.1, 3);

    // Unified cool weathered Gondorian ash-slate granite matching the carved Argonath statues seamlessly!
    let r = 0.56 + nVar * 0.20 + (nMineral - 0.5) * 0.05;
    let g = 0.59 + nVar * 0.20 + (nMineral - 0.5) * 0.04;
    let b = 0.62 + nVar * 0.20 - (nMineral - 0.5) * 0.02;

    // Subtle cool alpine moss & lichen on flatter stepped shelves (ny > 0.45) keeping rock stone dominant!
    const flatMask = smoothstep(0.45, 0.80, ny) * smoothstep(2.0, 14.0, y) * (1.0 - smoothstep(230, 325, y));
    if (flatMask > 0.01) {
      const m = flatMask * (0.55 + nVar * 0.35);
      r = THREE.MathUtils.lerp(r, 0.25 + nVar * 0.10, m * 0.72);
      g = THREE.MathUtils.lerp(g, 0.37 + nVar * 0.11, m * 0.72);
      b = THREE.MathUtils.lerp(b, 0.24 + nVar * 0.07, m * 0.72);
    }

    // Dark wet basalt splash zone along river waterline
    if (y < 12.0) {
      const wet = 1.0 - smoothstep(-3.0, 12.0, y);
      r *= THREE.MathUtils.lerp(1.0, 0.36, wet);
      g *= THREE.MathUtils.lerp(1.0, 0.41, wet);
      b *= THREE.MathUtils.lerp(1.0, 0.44, wet);
    }

    if (y > 270) {
      const high = smoothstep(270, 380, y);
      r = THREE.MathUtils.lerp(r, 0.82, high * 0.42);
      g = THREE.MathUtils.lerp(g, 0.84, high * 0.42);
      b = THREE.MathUtils.lerp(b, 0.88, high * 0.42);
    }

    tCol[i * 3] = r;
    tCol[i * 3 + 1] = g;
    tCol[i * 3 + 2] = b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3));
  const terrain = new THREE.Mesh(tGeo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // --- 2 & 3. Batch ALL 26 Hero Canyon Buttresses + 14 River Boulders into ONE InstancedMesh (40 draw calls -> 1!) ---
  const cragTemplate = cragGltf.scene;
  let cragMesh = null;
  cragTemplate.traverse((o) => { if (!cragMesh && o.isMesh) cragMesh = o; });
  if (cragMesh) {
    const totalCrags = BUTTRESS_SPECS.length + RIVER_BOULDERS.length;
    const iCrags = new THREE.InstancedMesh(cragMesh.geometry, cragMesh.material, totalCrags);
    const mDummy = new THREE.Object3D();
    let ci = 0;
    for (const bs of BUTTRESS_SPECS) {
      mDummy.position.set(bs.pos[0], bs.pos[1], bs.pos[2]);
      mDummy.scale.set(bs.scale[0], bs.scale[1], bs.scale[2]);
      mDummy.rotation.set(0, bs.ry, 0);
      mDummy.updateMatrix();
      iCrags.setMatrixAt(ci++, mDummy.matrix);
    }
    for (let i = 0; i < RIVER_BOULDERS.length; i++) {
      const b = RIVER_BOULDERS[i];
      mDummy.position.set(b.x, -1.6, b.z);
      mDummy.scale.set(b.r * 1.12, b.h * 1.05, b.r * 1.08);
      mDummy.rotation.set((i % 3) * 0.08, i * 1.45, (i % 2) * 0.06);
      mDummy.updateMatrix();
      iCrags.setMatrixAt(ci++, mDummy.matrix);
    }
    iCrags.receiveShadow = true;
    scene.add(iCrags);
  }

  const tolBrandir = tolGltf.scene;
  tolBrandir.position.set(TOL_BRANDIR_SPEC.pos[0], TOL_BRANDIR_SPEC.pos[1], TOL_BRANDIR_SPEC.pos[2]);
  tolBrandir.scale.set(TOL_BRANDIR_SPEC.scale[0], TOL_BRANDIR_SPEC.scale[1], TOL_BRANDIR_SPEC.scale[2]);
  tolBrandir.rotation.y = TOL_BRANDIR_SPEC.ry;
  scene.add(tolBrandir);

  // --- 4. Extract macro botanical foliage meshes (trees, grass, hanging cliff vines, ferns, shrubs) ---
  const extractPair = (gltf, canopyHint) => {
    let trunk = null, canopy = null;
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (o.name.includes('Canopy') || (o.material?.name && o.material.name.includes(canopyHint))) {
        canopy = o;
        configureFoliageMat(o.material, maxAniso);
      } else {
        trunk = o;
        if (o.material?.map) o.material.map.anisotropy = maxAniso;
        if (o.material) o.material.roughness = 0.94;
      }
    });
    return { trunk, canopy };
  };
  const extractSingle = (gltf, alphaCut = 0.34) => {
    let m = null;
    gltf.scene.traverse((o) => {
      if (o.isMesh && !m) {
        m = o;
        configureFoliageMat(o.material, maxAniso);
        o.material.alphaTest = alphaCut;
      }
    });
    return m;
  };

  const pineMeshes = extractPair(pineGltf, 'Needles');
  const cedarMeshes = extractPair(cedarGltf, 'Needles');
  const fernMesh = extractSingle(fernGltf, 0.34);
  const shrubMesh = extractSingle(shrubGltf, 0.34);
  const grassMesh = extractSingle(grassGltf, 0.30);
  const cliffVineMesh = extractSingle(vineGltf, 0.28);

  // --- 4B. Grounded Mountain-Fed Multi-Tier Waterfalls (framed by solid granite gorge cheeks & hanging vines!) ---
  const waterfalls = createPhysicsWaterfalls(scene, WATERFALL_SPECS, textures, cragTemplate, cliffVineMesh, null);
  reflectionCullList.push(...waterfalls.reflectionHide);

  // --- 4C. Two Explorable Secret Easter-Egg Caves (The Vault of Elendil & Grotto of the Stars!) ---
  const portalFacadeMat = terrainMat.clone();
  portalFacadeMat.side = THREE.DoubleSide;
  applyTriplanarRockShader(portalFacadeMat, 52.0);
  const caves = createSecretCaves(scene, textures, cragTemplate, cliffVineMesh, portalFacadeMat);

  // --- 5. Natural Ecological Multi-Species Cliffside Groves (Trees + Wild Tussock Grass + Hanging Vines + Ferns + Shrubs) ---
  const isNearWaterfall = (x, z, pad = 34) => {
    for (const wf of WATERFALL_SPECS) {
      if (Math.hypot(x - wf.x, z - wf.z) < pad) return true;
    }
    return false;
  };
  const isBlockedZone = (x, z, wfPad = 36) => {
    if (Math.hypot(x - OVERLOOK_POS.x, z - OVERLOOK_POS.z) < 34.0) return true;
    if (isNearWaterfall(x, z, wfPad)) return true;
    const ci = getCaveTunnelInfo(x, z);
    if (ci.inside || ci.carve > 0.08) return true;
    return false;
  };
  const terrainSlope = (x, z, step = 6.0) => {
    const y = getTerrainHeight(x, z);
    const hx = getTerrainHeight(x + step, z) - y;
    const hz = getTerrainHeight(x, z + step) - y;
    return { y, hx, hz, slope: Math.hypot(hx, hz) / step };
  };

  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  const pineCoords = [];
  const cedarCoords = [];
  const grassCoords = [];
  const shrubCoords = [
    // Curated movie-inspired mossy cushion clusters flanking the Gate shoulders
    { x: 148, y: 170, z: 18, scale: 3.1, yaw: 0.4, shade: 0.92 },
    { x: 164, y: 188, z: 6, scale: 3.5, yaw: 1.8, shade: 0.96 },
    { x: 168, y: 94, z: 54, scale: 3.3, yaw: 2.1, shade: 0.94 },
    { x: -170, y: 144, z: 14, scale: 3.2, yaw: 1.2, shade: 0.78 },
    { x: -186, y: 128, z: 42, scale: 3.6, yaw: 3.4, shade: 0.76 },
  ];
  const fernCoords = [];
  const cliffVineCoords = [];

  // Spawn an entire organic multi-species ecological grove strictly on real mossy benches & valley slopes
  // (NEVER hovering sideways out of sheer vertical rock walls!)
  const seedEcologicalGrove = (gx, gz, maxTrees = 4) => {
    const gInfo = terrainSlope(gx, gz, 6.5);
    if (gInfo.y < 2.2 || gInfo.y > 228 || gInfo.slope > 1.08) return false;
    const treeCount = 2 + Math.floor(rand() * (maxTrees - 1));
    let placed = 0;

    for (let t = 0; t < treeCount; t++) {
      const ang = (t / treeCount) * Math.PI * 2 + (rand() - 0.5) * 0.9;
      const rad = t === 0 ? rand() * 3.0 : 5.5 + rand() * 14.5;
      const tx = gx + Math.cos(ang) * rad;
      const tz = gz + Math.sin(ang) * rad;
      if (isBlockedZone(tx, tz, 34)) continue;
      if (Math.abs(tz) < 105 && Math.abs(tx) < 178) continue;
      const ti = terrainSlope(tx, tz, 6.0);
      if (ti.y < 2.0 || ti.y > 234 || ti.slope > 1.12) continue;

      const isCedar = ti.slope > 0.78 || rand() < 0.36;
      const sizeBoost = (tz < -250 || tz > 440) ? 1.16 : 0.95;
      const sc = (0.78 + rand() * 1.15) * sizeBoost * (t === 0 ? 1.18 : 0.88);
      if (isCedar) {
        cedarCoords.push({ x: tx, y: ti.y - 3.2, z: tz, scale: sc, yaw: rand() * Math.PI * 2, shade: 0.72 + rand() * 0.38 });
      } else {
        pineCoords.push({ x: tx, y: ti.y - 2.8, z: tz, scale: sc, yaw: rand() * Math.PI * 2, shade: 0.68 + rand() * 0.42, tint: rand() });
      }
      placed++;

      // Ring each tree base with wild golden-olive alpine tussock grass, mossy shrubs & ferns!
      const grassRings = 3 + Math.floor(rand() * 3);
      for (let g = 0; g < grassRings; g++) {
        const ga = rand() * Math.PI * 2;
        const gr = 2.0 + rand() * 9.5;
        const px = tx + Math.cos(ga) * gr;
        const pz = tz + Math.sin(ga) * gr;
        const pi = terrainSlope(px, pz, 4.5);
        if (pi.y > 1.0 && pi.slope < 1.32 && !isBlockedZone(px, pz, 24)) {
          grassCoords.push({
            x: px, y: pi.y - 0.55, z: pz,
            scale: 1.5 + rand() * 2.4,
            yaw: rand() * Math.PI * 2,
            shade: 0.76 + rand() * 0.36,
            warm: rand(),
          });
        }
      }

      if (rand() < 0.78) {
        const sa = rand() * Math.PI * 2;
        const sr = 2.8 + rand() * 7.8;
        const sx = tx + Math.cos(sa) * sr;
        const sz = tz + Math.sin(sa) * sr;
        const si = terrainSlope(sx, sz, 4.5);
        if (si.y > 1.5 && si.slope < 1.16 && !isBlockedZone(sx, sz, 26)) {
          shrubCoords.push({ x: sx, y: si.y - 1.4, z: sz, scale: 1.45 + rand() * 2.0, yaw: rand() * Math.PI * 2, shade: 0.72 + rand() * 0.36 });
        }
      }

      if (ti.y < 140 && rand() < 0.85) {
        const fa = rand() * Math.PI * 2;
        const fr = 1.8 + rand() * 7.2;
        const fx = tx + Math.cos(fa) * fr;
        const fz = tz + Math.sin(fa) * fr;
        const fi = terrainSlope(fx, fz, 4.0);
        if (fi.y > 0.8 && fi.slope < 1.18 && !isBlockedZone(fx, fz, 24)) {
          fernCoords.push({ x: fx, y: fi.y - 0.55, z: fz, scale: 1.35 + rand() * 2.1, yaw: rand() * Math.PI * 2, shade: 0.76 + rand() * 0.36 });
        }
      }
    }
    return placed > 0;
  };

  // 5A. Curated lush foreground & mid-gorge cliff-bench groves clearly visible on the opening Dawn approach (z = 160..860)!
  for (let side of [-1, 1]) {
    for (let z = 180; z <= 860; z += 44) {
      if (side === -1 && z < 265) continue; // Keep blazing golden dawn sun notch behind Anarion clear
      const cx = getRiverCenterX(z);
      const hw = getRiverHalfWidth(z);
      for (const band of [12, 36, 68, 108]) {
        const gx = cx + side * (hw + band + (rand() - 0.5) * 14);
        const gz = z + (rand() - 0.5) * 18;
        if (!isBlockedZone(gx, gz, 34)) {
          seedEcologicalGrove(gx, gz, band < 45 ? 3 : 4);
        }
      }
    }
  }

  // 5B. Full canyon & Lake Nen Hithoel natural ecological groves (~780 well-placed pines & cedars focused on visible gorge flanks!)
  let tries = 0;
  while (pineCoords.length + cedarCoords.length < 780 && tries < 5200) {
    tries++;
    const z = -960 + rand() * 1920;
    const cx = getRiverCenterX(z);
    const hw = getRiverHalfWidth(z);
    const side = rand() < 0.5 ? -1 : 1;
    const distOut = 8.0 + Math.pow(rand(), 0.78) * 245.0;
    const x = cx + side * (hw + distOut);
    if (Math.abs(z) < 114 && Math.abs(x) < 186) continue;
    if (x < -115 && z > -165 && z < 265) continue;
    if (isBlockedZone(x, z, 38)) continue;
    seedEcologicalGrove(x, z, 4);
  }

  // 5C. Extra wild sunlit alpine tussock grass patches sweeping across rocky cliff ledges & shoreline shelves!
  tries = 0;
  while (grassCoords.length < 880 && tries < 6000) {
    tries++;
    const z = -920 + rand() * 1880;
    const cx = getRiverCenterX(z);
    const hw = getRiverHalfWidth(z);
    const side = rand() < 0.5 ? -1 : 1;
    const distOut = 2.0 + Math.pow(rand(), 0.92) * 195.0;
    const x = cx + side * (hw + distOut);
    if (Math.abs(z) < 76 && Math.abs(x) < 148) continue;
    if (isBlockedZone(x, z, 22)) continue;
    const ti = terrainSlope(x, z, 4.5);
    if (ti.y < 1.2 || ti.y > 225 || ti.slope > 1.38) continue;
    // Grow in small natural 2-3 tuft clumps!
    const cl = 2 + (tries % 2);
    for (let k = 0; k < cl; k++) {
      const px = x + (rand() - 0.5) * 8.0;
      const pz = z + (rand() - 0.5) * 8.0;
      const py = getTerrainHeight(px, pz);
      if (py > 1.0) {
        grassCoords.push({
          x: px, y: py - 0.55, z: pz,
          scale: 1.6 + rand() * 2.8,
          yaw: rand() * Math.PI * 2,
          shade: 0.74 + rand() * 0.38,
          warm: rand(),
        });
      }
    }
  }

  // 5D. Natural Slender Trailing Cliff Ivy & Moss Vines rooted EXCLUSIVELY beneath living shrubs/grass/trees!
  // Eliminates wide rectangular floating green flags on bare rock — every vine cascades down out of real foliage!
  const vineSeeds = [...shrubCoords, ...cedarCoords.slice(0, 140)];
  for (let i = 0; i < vineSeeds.length && cliffVineCoords.length < 220; i++) {
    const s = vineSeeds[i];
    if (s.y < 10.0 || s.y > 215.0) continue;
    if (Math.abs(s.z) < 72 && Math.abs(s.x) < 142) continue;
    if (s.x < -118 && s.z > -130 && s.z < 195) continue;
    if (isBlockedZone(s.x, s.z, 22)) continue;
    const ti = terrainSlope(s.x, s.z, 6.0);
    if (ti.slope < 0.72) continue;
    const gLen = Math.max(0.01, Math.hypot(ti.hx, ti.hz));
    const outX = -ti.hx / gLen;
    const outZ = -ti.hz / gLen;
    const faceYaw = Math.atan2(ti.hx, ti.hz);
    const tendrils = 1 + (rand() < 0.5 ? 1 : 0);
    const tanX = -outZ;
    const tanZ = outX;
    for (let k = 0; k < tendrils; k++) {
      const off = (rand() - 0.5) * 4.2;
      const vx = s.x + tanX * off + outX * 2.0;
      const vz = s.z + tanZ * off + outZ * 2.0;
      // Anchor slightly BELOW the parent shrub/tree crown so top edge hides completely inside living greenery!
      const vy = getTerrainHeight(s.x + tanX * off, s.z + tanZ * off) + 0.6;
      if (vy < 10.0) continue;
      cliffVineCoords.push({
        x: vx, y: vy, z: vz,
        w: 3.1 + rand() * 2.6,   // Slender natural trailing curtains (never boxy wide flags!)
        h: 11.0 + rand() * 14.5, // Long cascading ivy tendrils
        yaw: faceYaw + (rand() - 0.5) * 0.36,
        tilt: 0.14 + Math.max(0, (1.4 - ti.slope) * 0.30),
        shade: 0.68 + rand() * 0.38,
      });
    }
  }

  // Extra lush fern border framing the East Overlook pavilion ledge
  for (let k = 0; k < 20; k++) {
    const ang = (k / 20) * Math.PI * 2;
    const r = 13.0 + (k % 3) * 3.5;
    fernCoords.push({
      x: OVERLOOK_POS.x + Math.cos(ang) * r,
      y: OVERLOOK_POS.y - 0.4,
      z: OVERLOOK_POS.z + Math.sin(ang) * r,
      scale: 1.45 + (k % 3) * 0.45,
      yaw: ang,
      shade: 0.86 + (k % 2) * 0.14,
    });
    if (k % 2 === 0) {
      cliffVineCoords.push({
        x: OVERLOOK_POS.x + Math.cos(ang) * 20.5,
        y: OVERLOOK_POS.y - 0.5,
        z: OVERLOOK_POS.z + Math.sin(ang) * 20.5,
        w: 6.5, h: 14.0 + (k % 4) * 3.5,
        yaw: Math.atan2(-Math.cos(ang), -Math.sin(ang)),
        tilt: 0.06,
        shade: 0.86,
      });
    }
  }

  // Instantiate Douglas Firs (`pine_hero.glb`)
  if (pineMeshes.trunk && pineMeshes.canopy && pineCoords.length > 0) {
    const n = pineCoords.length;
    const iTrunk = new THREE.InstancedMesh(pineMeshes.trunk.geometry, pineMeshes.trunk.material, n);
    const iCanopy = new THREE.InstancedMesh(pineMeshes.canopy.geometry, pineMeshes.canopy.material, n);
    for (let i = 0; i < n; i++) {
      const tc = pineCoords[i];
      dummy.position.set(tc.x, tc.y, tc.z);
      dummy.rotation.set((rand() - 0.5) * 0.07, tc.yaw, (rand() - 0.5) * 0.07);
      dummy.scale.set(tc.scale * (0.9 + rand() * 0.22), tc.scale, tc.scale * (0.9 + rand() * 0.22));
      dummy.updateMatrix();
      iTrunk.setMatrixAt(i, dummy.matrix);
      iCanopy.setMatrixAt(i, dummy.matrix);
      const warm = tc.tint > 0.62 ? 0.09 : -0.04;
      cTmp.setRGB(tc.shade * (0.86 + warm), tc.shade * 0.99, tc.shade * (0.84 - warm * 0.6));
      iCanopy.setColorAt(i, cTmp);
    }
    iCanopy.receiveShadow = false;
    scene.add(iTrunk, iCanopy);
  }

  // Instantiate Windswept Alpine Cliff Cedars (`cypress_hero.glb`)
  if (cedarMeshes.trunk && cedarMeshes.canopy && cedarCoords.length > 0) {
    const n = cedarCoords.length;
    const iTrunk = new THREE.InstancedMesh(cedarMeshes.trunk.geometry, cedarMeshes.trunk.material, n);
    const iCanopy = new THREE.InstancedMesh(cedarMeshes.canopy.geometry, cedarMeshes.canopy.material, n);
    for (let i = 0; i < n; i++) {
      const tc = cedarCoords[i];
      dummy.position.set(tc.x, tc.y, tc.z);
      dummy.rotation.set((rand() - 0.5) * 0.16, tc.yaw, (rand() - 0.5) * 0.16);
      dummy.scale.setScalar(tc.scale);
      dummy.updateMatrix();
      iTrunk.setMatrixAt(i, dummy.matrix);
      iCanopy.setMatrixAt(i, dummy.matrix);
      cTmp.setRGB(tc.shade * 0.96, tc.shade * 0.99, tc.shade * 0.74);
      iCanopy.setColorAt(i, cTmp);
    }
    iCanopy.receiveShadow = false;
    scene.add(iTrunk, iCanopy);
  }

  // Instantiate Wild Alpine Tussock Grass (`grass_clump.glb`)
  if (grassMesh && grassCoords.length > 0) {
    const iGrass = new THREE.InstancedMesh(grassMesh.geometry, grassMesh.material, grassCoords.length);
    for (let i = 0; i < grassCoords.length; i++) {
      const gc = grassCoords[i];
      dummy.position.set(gc.x, gc.y, gc.z);
      dummy.rotation.set((rand() - 0.5) * 0.24, gc.yaw, (rand() - 0.5) * 0.24);
      dummy.scale.set(gc.scale * (0.9 + rand() * 0.28), gc.scale * (0.78 + rand() * 0.35), gc.scale * (0.9 + rand() * 0.28));
      dummy.updateMatrix();
      iGrass.setMatrixAt(i, dummy.matrix);
      // Natural Fiordland mix of olive-emerald grass blades & warm golden-straw sunlit tussocks!
      const straw = gc.warm > 0.58 ? 0.16 : 0.0;
      cTmp.setRGB(gc.shade * (0.88 + straw), gc.shade * (0.98 + straw * 0.2), gc.shade * (0.64 - straw * 0.4));
      iGrass.setColorAt(i, cTmp);
    }
    iGrass.receiveShadow = false;
    scene.add(iGrass);
    reflectionCullList.push(iGrass);
  }

  // Instantiate Highland Mossy Scrub Bushes (`shrub_clump.glb`)
  if (shrubMesh && shrubCoords.length > 0) {
    const iShrub = new THREE.InstancedMesh(shrubMesh.geometry, shrubMesh.material, shrubCoords.length);
    for (let i = 0; i < shrubCoords.length; i++) {
      const sc = shrubCoords[i];
      dummy.position.set(sc.x, sc.y, sc.z);
      dummy.rotation.set((rand() - 0.5) * 0.22, sc.yaw, (rand() - 0.5) * 0.22);
      dummy.scale.set(sc.scale * 1.24, sc.scale * 0.86, sc.scale * 1.24);
      dummy.updateMatrix();
      iShrub.setMatrixAt(i, dummy.matrix);
      cTmp.setRGB(sc.shade * 0.88, sc.shade * 0.99, sc.shade * 0.68);
      iShrub.setColorAt(i, cTmp);
    }
    iShrub.receiveShadow = false;
    scene.add(iShrub);
    reflectionCullList.push(iShrub);
  }

  // Instantiate Fiordland Wild Riverside Ferns (`fern_clump.glb`)
  if (fernMesh && fernCoords.length > 0) {
    const iFern = new THREE.InstancedMesh(fernMesh.geometry, fernMesh.material, fernCoords.length);
    for (let i = 0; i < fernCoords.length; i++) {
      const fc = fernCoords[i];
      dummy.position.set(fc.x, fc.y, fc.z);
      dummy.rotation.set((rand() - 0.5) * 0.25, fc.yaw, (rand() - 0.5) * 0.25);
      dummy.scale.setScalar(fc.scale);
      dummy.updateMatrix();
      iFern.setMatrixAt(i, dummy.matrix);
      cTmp.setRGB(fc.shade * 0.86, fc.shade * 1.03, fc.shade * 0.74);
      iFern.setColorAt(i, cTmp);
    }
    iFern.receiveShadow = false;
    scene.add(iFern);
    reflectionCullList.push(iFern);
  }

  // Instantiate Cascading Hanging Cliff Ivy & Moss Vine Curtains (`cliff_vine.glb`)
  if (cliffVineMesh && cliffVineCoords.length > 0) {
    const iCliffVines = new THREE.InstancedMesh(cliffVineMesh.geometry, cliffVineMesh.material, cliffVineCoords.length);
    for (let i = 0; i < cliffVineCoords.length; i++) {
      const vc = cliffVineCoords[i];
      dummy.position.set(vc.x, vc.y, vc.z);
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(-vc.tilt, vc.yaw, (rand() - 0.5) * 0.08);
      dummy.scale.set(vc.w, vc.h, 2.4);
      dummy.updateMatrix();
      iCliffVines.setMatrixAt(i, dummy.matrix);
      cTmp.setRGB(vc.shade * 0.82, vc.shade * 1.02, vc.shade * 0.72);
      iCliffVines.setColorAt(i, cTmp);
    }
    iCliffVines.receiveShadow = false;
    scene.add(iCliffVines);
    reflectionCullList.push(iCliffVines);
  }

  // Replace flat 7-sided yellow/green circles with PHOTOREALISTIC botanical shoreline aquatic flora:
  //   - Gently cupped veined water lily pads (with dewdrops & pale ivory lotus buds!)
  //   - Delicate veined golden-amber autumn Mallorn beech leaves & slender river willow leaves
  //   - Partially submerged weathered mossy driftwood logs in calm shore eddies
  //   - Emergent slender shoreline river reeds swaying softly right along calm water shallows!
  const buildAtlasQuad = (u0, v0, u1, v1, cup = 0.045) => {
    const g = new THREE.PlaneGeometry(1.0, 1.0, 4, 4);
    g.rotateX(-Math.PI / 2);
    const gp = g.attributes.position;
    const gu = g.attributes.uv;
    for (let i = 0; i < gp.count; i++) {
      const px = gp.getX(i);
      const pz = gp.getZ(i);
      const r2 = px * px + pz * pz;
      gp.setY(i, r2 * cup); // delicate naturally curled upturned outer leaf rim!
      const rawU = gu.getX(i);
      const rawV = gu.getY(i);
      gu.setXY(i, u0 + rawU * (u1 - u0), v0 + rawV * (v1 - v0));
    }
    g.computeVertexNormals();
    return g;
  };

  const aqUniforms = {
    uAqTime: { value: 0 },
    uAqAmp: { value: 0.10 },
  };
  const aqMat = new THREE.MeshStandardMaterial({
    map: textures.aquaticFlora?.map || null,
    normalMap: textures.aquaticFlora?.normalMap || null,
    normalScale: new THREE.Vector2(1.4, 1.4),
    alphaTest: 0.36,
    transparent: false,
    roughness: 0.42, // subtle wet waxy leaf sheen reflecting dawn/sky!
    metalness: 0.02,
    side: THREE.DoubleSide,
    envMapIntensity: 0.85,
  });
  // 100% GPU vertex wave-bobbing for all ~950 lily pads & Mallorn leaves (0.00ms CPU matrix cost!)
  aqMat.onBeforeCompile = (shader) => {
    shader.uniforms.uAqTime = aqUniforms.uAqTime;
    shader.uniforms.uAqAmp = aqUniforms.uAqAmp;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uAqTime;
        uniform float uAqAmp;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float aqPh = instanceMatrix[3].x * 0.23 + instanceMatrix[3].z * 0.19;
          transformed.y += sin(uAqTime * 1.25 + aqPh) * uAqAmp
            + position.x * sin(uAqTime * 0.95 + aqPh) * 0.055
            + position.z * cos(uAqTime * 0.85 + aqPh) * 0.055;
        #endif`
      );
  };

  // 4 isolated macro botanical quadrants from aquatic_flora_atlas (WebGL flipY=true: v=0.5..1 top, v=0..0.5 bottom)
  const lilyPadGeo   = buildAtlasQuad(0.02, 0.52, 0.48, 0.98, 0.048); // Emerald notched lily pad
  const lilyBudGeo   = buildAtlasQuad(0.52, 0.52, 0.98, 0.98, 0.055); // Bronze lily pad + ivory bud
  const mallornGeo   = buildAtlasQuad(0.02, 0.02, 0.48, 0.48, 0.032); // 3 golden-amber beech/Mallorn leaves
  const willowGeo    = buildAtlasQuad(0.52, 0.02, 0.98, 0.48, 0.028); // Slender bronze/olive willow pair

  const lilyMats = [], budMats = [], mallornMats = [], willowMats = [];
  const aquaticAnimated = [];

  // Cluster lily pads naturally ONLY in quiet calm shoreline eddies & Lake Nen Hithoel coves (never mid-rapids!)
  const coveClusters = 68;
  for (let c = 0; c < coveClusters; c++) {
    const inLake = c < 34;
    const cz = inLake ? (-235 - rand() * 720) : (200 + rand() * 700);
    const rcx = getRiverCenterX(cz);
    const hw = getRiverHalfWidth(cz);
    const side = c % 2 === 0 ? -1 : 1;
    // Hug calm shoreline eddies (74..94% of river half-width) & skip cave mouths / roaring waterfalls!
    const baseX = rcx + side * (hw * (0.74 + rand() * 0.20));
    if (getCaveTunnelInfo(baseX, cz).near) continue;
    if (isNearWaterfall(baseX, cz, 48)) continue;

    const padCount = 6 + Math.floor(rand() * 7);
    for (let k = 0; k < padCount; k++) {
      const ang = rand() * Math.PI * 2;
      const dist = 0.5 + rand() * 7.4;
      const px = baseX + Math.cos(ang) * dist;
      const pz = cz + Math.sin(ang) * dist;
      if (getTerrainHeight(px, pz) > -0.25) continue;
      const isBud = rand() < 0.28;
      const sc = isBud ? (1.05 + rand() * 0.75) : (0.98 + rand() * 1.15);
      const item = { x: px, z: pz, sc, yaw: rand() * Math.PI * 2, phase: rand() * Math.PI * 2, type: isBud ? 1 : 0 };
      if (isBud) budMats.push(item);
      else lilyMats.push(item);
    }
  }

  // Hand-curated scenic calm lily-pad & Mallorn leaf coves near east approach bank & Nen Hithoel overlook bank
  const heroCoves = [
    { x: 112, z: 506, n: 14 },
    { x: -102, z: 615, n: 12 },
    { x: 108, z: 650, n: 13 },
    { x: 188, z: -415, n: 16 },
    { x: -182, z: -445, n: 15 },
  ];
  for (const hc of heroCoves) {
    for (let k = 0; k < hc.n; k++) {
      const ang = (k / hc.n) * Math.PI * 2 + rand() * 0.6;
      const dist = 0.8 + rand() * 7.8;
      const px = hc.x + Math.cos(ang) * dist;
      const pz = hc.z + Math.sin(ang) * dist;
      if (getTerrainHeight(px, pz) > -0.2) continue;
      const rSel = rand();
      const item = { x: px, z: pz, sc: 1.05 + rand() * 0.95, yaw: rand() * Math.PI * 2, phase: rand() * Math.PI * 2 };
      if (rSel < 0.42) lilyMats.push({ ...item, type: 0 });
      else if (rSel < 0.64) budMats.push({ ...item, type: 1 });
      else if (rSel < 0.84) mallornMats.push({ ...item, sc: 0.72 + rand() * 0.55 });
      else willowMats.push({ ...item, sc: 0.78 + rand() * 0.55 });
    }
  }

  // Natural delicate clusters of drifted golden Mallorn & willow leaves trailing along river edges
  for (let c = 0; c < 76; c++) {
    const cz = -860 + rand() * 1760;
    const rcx = getRiverCenterX(cz);
    const hw = getRiverHalfWidth(cz);
    const side = rand() < 0.5 ? -1 : 1;
    const baseX = rcx + side * (hw * (0.62 + rand() * 0.28));
    if (getCaveTunnelInfo(baseX, cz).near) continue;
    const leafN = 4 + Math.floor(rand() * 5);
    for (let k = 0; k < leafN; k++) {
      const px = baseX + (rand() - 0.5) * 10.5;
      const pz = cz + (rand() - 0.5) * 15.0;
      if (getTerrainHeight(px, pz) > -0.2) continue;
      const isMallorn = rand() < 0.58;
      const sc = isMallorn ? (0.62 + rand() * 0.58) : (0.66 + rand() * 0.62);
      const item = { x: px, z: pz, sc, yaw: rand() * Math.PI * 2, phase: rand() * Math.PI * 2 };
      if (isMallorn) mallornMats.push(item);
      else willowMats.push(item);
    }
  }

  const spawnAquaticInst = (geo, items, tintFn) => {
    if (!items.length) return;
    const im = new THREE.InstancedMesh(geo, aqMat, items.length);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, 0.14, it.z);
      dummy.rotation.set(0, it.yaw, 0);
      dummy.scale.set(it.sc, 1.0, it.sc * (0.90 + rand() * 0.20));
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      tintFn(cTmp, rand);
      im.setColorAt(i, cTmp);
    }
    im.receiveShadow = false;
    scene.add(im);
    reflectionCullList.push(im);
  };
  spawnAquaticInst(lilyPadGeo, lilyMats, (c, r) => { const s = 0.78 + r() * 0.28; c.setRGB(s * 0.96, s, s * 0.92); });
  spawnAquaticInst(lilyBudGeo, budMats,  (c, r) => { const s = 0.82 + r() * 0.26; c.setRGB(s, s, s * 0.96); });
  spawnAquaticInst(mallornGeo, mallornMats, (c, r) => { const s = 0.78 + r() * 0.28; c.setRGB(s * 1.04, s * 0.96, s * 0.84); });
  spawnAquaticInst(willowGeo, willowMats,   (c, r) => { const s = 0.76 + r() * 0.26; c.setRGB(s * 0.95, s * 0.98, s * 0.86); });

  // Partially submerged weathered mossy driftwood logs resting naturally in calm shore coves
  const logMat = new THREE.MeshStandardMaterial({
    map: textures.wood.map,
    normalMap: textures.wood.normalMap,
    roughness: 0.88,
    color: new THREE.Color('#5a4f42'),
  });
  const logGeo = new THREE.CylinderGeometry(0.16, 0.24, 5.2, 16);
  logGeo.rotateZ(Math.PI * 0.5);
  const logItems = [];
  for (let i = 0; i < 22; i++) {
    const lz = -780 + rand() * 1620;
    const hw = getRiverHalfWidth(lz);
    const side = i % 2 === 0 ? -1 : 1;
    const lx = getRiverCenterX(lz) + side * (hw * (0.86 + rand() * 0.10));
    if (Math.abs(lz) < 110 || getCaveTunnelInfo(lx, lz).near) continue;
    logItems.push({ x: lx, z: lz, yaw: rand() * Math.PI, sc: 0.75 + rand() * 0.9 });
  }
  if (logItems.length) {
    const iLogs = new THREE.InstancedMesh(logGeo, logMat, logItems.length);
    for (let i = 0; i < logItems.length; i++) {
      const lg = logItems[i];
      dummy.position.set(lg.x, -0.02, lg.z);
      dummy.rotation.set(0.04, lg.yaw, 0.05);
      dummy.scale.setScalar(lg.sc);
      dummy.updateMatrix();
      iLogs.setMatrixAt(i, dummy.matrix);
    }
    scene.add(iLogs);
    reflectionCullList.push(iLogs);
  }

  // Emergent shoreline alpine river reeds rooting in shallow calm bank water (`grass_clump.glb` tinted marsh-olive!)
  if (grassMesh) {
    const reedPos = [];
    for (let i = 0; i < 160; i++) {
      const rz = -880 + rand() * 1780;
      if (Math.abs(rz) < 95) continue;
      const hw = getRiverHalfWidth(rz);
      const side = rand() < 0.5 ? -1 : 1;
      const rx = getRiverCenterX(rz) + side * (hw * (0.91 + rand() * 0.10));
      if (getCaveTunnelInfo(rx, rz).near || isNearWaterfall(rx, rz, 40)) continue;
      const th = getTerrainHeight(rx, rz);
      if (th < -3.2 || th > 1.8) continue;
      reedPos.push({ x: rx, z: rz, sc: 1.15 + rand() * 1.45, yaw: rand() * Math.PI * 2 });
    }
    if (reedPos.length) {
      const iReeds = new THREE.InstancedMesh(grassMesh.geometry, grassMesh.material, reedPos.length);
      for (let i = 0; i < reedPos.length; i++) {
        const rp = reedPos[i];
        dummy.position.set(rp.x, -0.28, rp.z);
        dummy.rotation.set(0, rp.yaw, 0);
        dummy.scale.set(rp.sc * 0.85, rp.sc * 1.38, rp.sc * 0.85);
        dummy.updateMatrix();
        iReeds.setMatrixAt(i, dummy.matrix);
        cTmp.setRGB(0.56 + rand() * 0.18, 0.72 + rand() * 0.18, 0.44 + rand() * 0.12);
        iReeds.setColorAt(i, cTmp);
      }
      scene.add(iReeds);
      reflectionCullList.push(iReeds);
    }
  }

  // --- 6. High East Eagle's-Nest Gondorian Overlook Pavilion (perched 112m above the river!) ---
  const pavilionLights = [];
  const pavGroup = new THREE.Group();
  pavGroup.position.set(OVERLOOK_POS.x, OVERLOOK_POS.y, OVERLOOK_POS.z);
  pavGroup.rotation.y = -0.44;
  const pavModel = pavGltf.scene;
  const pavScale = 1.6;
  pavModel.scale.setScalar(pavScale);
  pavGroup.add(pavModel);

  const vineMat = new THREE.MeshStandardMaterial({
    map: textures.vine,
    transparent: true,
    alphaTest: 0.30,
    side: THREE.DoubleSide,
    roughness: 0.72,
    emissive: new THREE.Color('#1d2f16'),
    emissiveIntensity: 0.28,
  });
  const vines = [];
  for (let i = 0; i < 28; i++) {
    const ang = (i / 28) * Math.PI * 2;
    const len = (2.2 + (i % 5) * 0.72) * pavScale;
    const vGeo = new THREE.PlaneGeometry(1.5, len);
    vGeo.translate(0, -len * 0.5, 0);
    const v = new THREE.Mesh(vGeo, vineMat);
    const r = (6.1 + (i % 3) * 0.28) * pavScale;
    v.position.set(Math.cos(ang) * r, 8.05 * pavScale, Math.sin(ang) * r);
    v.rotation.y = -ang + Math.PI * 0.5 + ((i % 3) - 1) * 0.4;
    pavGroup.add(v);
    vines.push({ mesh: v, phase: i * 0.97 });
  }

  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.42;
    const haloMat = new THREE.SpriteMaterial({
      map: textures.glow,
      color: new THREE.Color('#ffbe60'),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const h = new THREE.Sprite(haloMat);
    h.position.set(Math.cos(ang) * 5.73 * pavScale, 7.0 * pavScale, -Math.sin(ang) * 5.73 * pavScale);
    h.scale.set(6.0, 6.0, 1);
    pavGroup.add(h);
    pavilionLights.push({ haloMat });
  }
  const pavLight = new THREE.PointLight('#ffbd68', 58, 85, 1.3);
  pavLight.position.set(0, 10.5, 0);
  pavGroup.add(pavLight);
  scene.add(pavGroup);

  scene.add(buildRuinedQuay(textures, pavilionLights));

  // --- 7. Multi-Layer Volumetric River Canyon Mist ---
  const mistMat = new THREE.SpriteMaterial({
    map: textures.mist,
    color: new THREE.Color('#f4e3c0'),
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    fog: true,
  });

  const mistSprites = [];
  const mistSeeds = [
    { x: -32, y: 42, z: -85, sx: 215, sy: 105 },
    { x: 24, y: 36, z: -115, sx: 245, sy: 118 },
    { x: -18, y: 58, z: -210, sx: 340, sy: 155 },
    { x: -78, y: 78, z: -340, sx: 410, sy: 175 },
    { x: 74, y: 62, z: -380, sx: 380, sy: 162 },
    { x: -18, y: 24, z: 265, sx: 210, sy: 58 },
    { x: 22, y: 18, z: 510, sx: 225, sy: 52 },
    { x: -145, y: 72, z: -960, sx: 640, sy: 220 },
    { x: 185, y: 78, z: -1080, sx: 680, sy: 235 },
  ];
  for (let i = 0; i < mistSeeds.length; i++) {
    const ms = mistSeeds[i];
    const sp = new THREE.Sprite(mistMat);
    sp.position.set(ms.x, ms.y, ms.z);
    sp.scale.set(ms.sx, ms.sy, 1);
    scene.add(sp);
    mistSprites.push({ sp, baseX: ms.x, baseY: ms.y, phase: i * 1.4 });
  }

  // --- 8. 240 Floating Golden Elven Sky Lanterns (Starlight mode showcase!) ---
  const lanternCount = 240;
  const lBodyGeo = new THREE.CylinderGeometry(0.95, 0.72, 2.1, 16);
  const lBodyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ffdc88'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const lanternBodies = new THREE.InstancedMesh(lBodyGeo, lBodyMat, lanternCount);
  lanternBodies.frustumCulled = false;

  const lHaloPos = new Float32Array(lanternCount * 3);
  const lHaloSize = new Float32Array(lanternCount);
  const lHaloPhase = new Float32Array(lanternCount);
  const lanternMeta = [];
  for (let i = 0; i < lanternCount; i++) {
    const z = -760 + rand() * 1680;
    const cx = getRiverCenterX(z);
    const hw = Math.min(270, getRiverHalfWidth(z) * 0.88);
    const x = cx + (rand() * 2 - 1) * hw;
    const y = 6.0 + rand() * 320.0;
    lanternMeta.push({
      x, y, z,
      rise: 1.8 + rand() * 2.8,
      sway: 2.6 + rand() * 4.5,
      phase: rand() * Math.PI * 2,
      scale: 0.78 + rand() * 0.85,
    });
    lHaloPos[i * 3] = x;
    lHaloPos[i * 3 + 1] = y;
    lHaloPos[i * 3 + 2] = z;
    lHaloSize[i] = 11.5 + rand() * 12.0;
    lHaloPhase[i] = lanternMeta[i].phase;
  }
  const lHaloGeo = new THREE.BufferGeometry();
  lHaloGeo.setAttribute('position', new THREE.BufferAttribute(lHaloPos, 3));
  lHaloGeo.setAttribute('aSize', new THREE.BufferAttribute(lHaloSize, 1));
  lHaloGeo.setAttribute('aPhase', new THREE.BufferAttribute(lHaloPhase, 1));

  const lHaloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: textures.glow }, uOpacity: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      varying float vFlicker;
      void main() {
        vFlicker = 0.78 + 0.22 * sin(uTime * 2.5 + aPhase * 3.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (760.0 / max(16.0, -mv.z)), 4.0, 56.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uOpacity;
      varying float vFlicker;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        vec3 col = mix(vec3(1.0, 0.62, 0.20), vec3(1.0, 0.94, 0.72), tex.r);
        gl_FragColor = vec4(col * 1.45, tex.a * uOpacity * vFlicker);
      }
    `,
  });
  const lanternHalos = new THREE.Points(lHaloGeo, lHaloMat);
  lanternHalos.frustumCulled = false;
  scene.add(lanternBodies, lanternHalos);

  // --- 9. Sunlit Golden Dust Motes / Fireflies ---
  const dustCount = 420;
  const dPos = new Float32Array(dustCount * 3);
  const dPhase = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    dPos[i * 3] = (rand() - 0.5) * 400;
    dPos[i * 3 + 1] = 4.0 + rand() * 280;
    dPos[i * 3 + 2] = -600 + rand() * 1540;
    dPhase[i] = rand() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhase, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#ffe4a8') }, uOpacity: { value: 0.40 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      uniform float uTime;
      varying float vA;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.35 + aPhase) * 6.5;
        p.y += cos(uTime * 0.28 + aPhase * 1.7) * 4.2;
        vA = 0.4 + 0.6 * sin(uTime * 1.1 + aPhase * 4.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(4.2 * (340.0 / max(16.0, -mv.z)), 1.5, 5.8);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(uColor, pow(1.0 - d * 2.0, 2.0) * vA * uOpacity);
      }
    `,
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  scene.add(dustPoints);
  reflectionCullList.push(dustPoints);

  // --- 10. Distant Circling Canyon Birds high around the 360m crowns ---
  const birdMat = new THREE.MeshBasicMaterial({ color: '#1b242c', side: THREE.DoubleSide });
  const wLGeo = buildEagleWingGeometry(-1);
  const wRGeo = buildEagleWingGeometry(1);
  const bBodyGeo = new THREE.ConeGeometry(0.11, 0.72, 5);
  bBodyGeo.rotateX(-Math.PI / 2);

  const birdsGroup = new THREE.Group();
  const birds = [];
  for (let i = 0; i < 14; i++) {
    const bg = new THREE.Group();
    const wL = new THREE.Mesh(wLGeo, birdMat);
    const wR = new THREE.Mesh(wRGeo, birdMat);
    bg.add(wL, wR, new THREE.Mesh(bBodyGeo, birdMat));
    bg.scale.setScalar(1.35 + (i % 3) * 0.35);
    birdsGroup.add(bg);
    birds.push({
      group: bg, wL, wR,
      cx: (i - 6.5) * 20,
      cy: 268 + (i % 5) * 21,
      cz: -36 + (i % 4) * 48,
      rx: 78 + (i % 5) * 24,
      rz: 58 + (i % 4) * 20,
      spd: 0.11 + (i % 3) * 0.035,
      phase: i * 1.18,
    });
  }
  scene.add(birdsGroup);
  reflectionCullList.push(birdsGroup);

  let birdFlareTimer = 0;
  function flareBirds() {
    birdFlareTimer = 4.2;
  }

  function update(dt, elapsed, atmoState, camPos = null) {
    waterfalls.update(dt, elapsed, atmoState, camPos);
    caves.update(elapsed, atmoState, camPos);
    if (birdFlareTimer > 0) birdFlareTimer = Math.max(0, birdFlareTimer - dt);

    // Zero-CPU GPU wave-bobbing uniform update for all floating lily pads & Mallorn leaves!
    aqUniforms.uAqTime.value = elapsed;
    aqUniforms.uAqAmp.value = 0.055 + (atmoState.waterWaveAmp || 0.4) * 0.095;

    mistMat.color.copy(atmoState.mistColor);
    mistMat.opacity = atmoState.mistOpacity;
    for (const m of mistSprites) {
      m.sp.position.x = m.baseX + Math.sin(elapsed * 0.09 + m.phase) * 16.0;
      m.sp.position.y = m.baseY + Math.cos(elapsed * 0.12 + m.phase) * 3.8;
    }

    const nearOverlook = !camPos ||
      ((camPos.x - OVERLOOK_POS.x) ** 2 + (camPos.z - OVERLOOK_POS.z) ** 2 < 260 * 260);
    if (nearOverlook) {
      for (const v of vines) {
        v.mesh.rotation.z = Math.sin(elapsed * 0.95 + v.phase) * 0.075;
        v.mesh.rotation.x = Math.cos(elapsed * 0.72 + v.phase) * 0.045;
      }
    }
    const pGlow = 0.24 + atmoState.brazierIntensity * 0.48;
    pavLight.intensity = nearOverlook ? (atmoState.brazierIntensity * 115 + 22) : 0;
    for (const pl of pavilionLights) pl.haloMat.opacity = clamp(pGlow * 0.72, 0.08, 0.92);

    const lo = atmoState.lanternOpacity;
    lanternBodies.visible = lo > 0.015;
    lanternHalos.visible = lo > 0.015;
    if (lo > 0.015) {
      lBodyMat.opacity = clamp(lo * 0.92, 0, 1);
      lHaloMat.uniforms.uOpacity.value = clamp(lo * 0.95, 0, 1);
      lHaloMat.uniforms.uTime.value = elapsed;
      const pArr = lHaloGeo.attributes.position.array;
      for (let i = 0; i < lanternCount; i++) {
        const lm = lanternMeta[i];
        lm.y += lm.rise * dt;
        if (lm.y > 335) lm.y = 5.0;
        const wx = lm.x + Math.sin(elapsed * 0.42 + lm.phase) * lm.sway;
        const wz = lm.z + Math.cos(elapsed * 0.35 + lm.phase * 1.3) * lm.sway * 0.7;
        dummy.position.set(wx, lm.y, wz);
        dummy.rotation.set(Math.sin(elapsed + lm.phase) * 0.08, elapsed * 0.25 + lm.phase, 0);
        dummy.scale.setScalar(lm.scale);
        dummy.updateMatrix();
        lanternBodies.setMatrixAt(i, dummy.matrix);
        pArr[i * 3] = wx;
        pArr[i * 3 + 1] = lm.y;
        pArr[i * 3 + 2] = wz;
      }
      lanternBodies.instanceMatrix.needsUpdate = true;
      lHaloGeo.attributes.position.needsUpdate = true;
    }

    dustMat.uniforms.uTime.value = elapsed;
    dustMat.uniforms.uColor.value.setRGB(
      1.0 * atmoState.weights.x + 0.88 * atmoState.weights.y + 1.0 * atmoState.weights.z,
      0.89 * atmoState.weights.x + 0.99 * atmoState.weights.y + 0.84 * atmoState.weights.z,
      0.62 * atmoState.weights.x + 1.0 * atmoState.weights.y + 0.42 * atmoState.weights.z
    );
    dustMat.uniforms.uOpacity.value = 0.36 * atmoState.weights.x + 0.22 * atmoState.weights.y + 0.65 * atmoState.weights.z;

    const flareBoost = birdFlareTimer > 0 ? Math.sin((birdFlareTimer / 4.2) * Math.PI) : 0;
    for (const b of birds) {
      const a = elapsed * (b.spd + flareBoost * 0.08) + b.phase;
      b.group.position.set(
        b.cx + Math.cos(a) * (b.rx + flareBoost * 18),
        b.cy + Math.sin(a * 2.0) * 6.5 + flareBoost * 24,
        b.cz + Math.sin(a) * (b.rz + flareBoost * 18)
      );
      b.group.rotation.y = -a;
      const flap = Math.sin(elapsed * (2.6 + flareBoost * 4.5) + b.phase * 3.0) * (0.26 + flareBoost * 0.24) + 0.08;
      b.wL.rotation.z = flap;
      b.wR.rotation.z = -flap;
    }
    birdMat.color.setHex(atmoState.weights.z > 0.5 ? 0x0c1420 : 0x202a33);
  }

  return {
    pavilionPos: pavGroup.position,
    pavRotY: pavGroup.rotation.y,
    pavScale,
    flareBirds,
    reflectionCullList,
    cavesGroup: caves.group,
    update,
  };
}
