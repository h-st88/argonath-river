import * as THREE from 'three';
import { CAVE_SPECS, CAVE_FLANK_ROCKS, fbm2D, clamp } from './river.js';

/**
 * REALISTIC SUBTERRANEAN GEOLOGY — Two navigable Easter-egg caves carved inside the Anduin gorge
 * (explorable by BOTH ornate Elven swan-boat and Landroval the Great Eagle!):
 *
 *  1. The Vault of Elendil (West Bank upstream around x = -124..-305, z = 455)
 *  2. Grotto of the Stars (East Bank pass-through sea-cave tunnel, z = -162..-346)
 *
 * Upgraded geological realism:
 *  - Sculpted stratified wet-limestone & basalt vault arches with realistic horizontal bedding ledges,
 *    fractured dihedral crevices, pale calcified dripstone flowstone streaks, and damp waterline patina
 *  - Organic bumpy multi-ring speleothem stalactites (flared flowstone ceiling roots + irregular
 *    concentric mineral bands — ZERO smooth 7-sided black math cones!)
 *  - Irregular wet basalt shoreline rock shelves & boulders lining BOTH interior waterlines so zero
 *    straight geometric walls or terrain seam lines appear
 *  - Grounded faceted hexagonal crystal geodes emerging out of dark rocky basalt matrix bases embedded
 *    deep into the cave walls (deep teal-indigo roots -> luminous aquamarine/sapphire prism tips!)
 *  - Jagged layered natural stone portal archways hiding ALL hanging vine roots overhead (zero flat
 *    rectangular staircase vine tops!)
 *  - Weathered fluted Gondorian ruin pillars with stepped submerged mossy plinths & broken beveled capitals
 */

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Build an organic, calcified, multi-ring limestone dripstone stalactite geometry
 * (origin at top flared flowstone ceiling root y = 0, irregular tapered icicle tip at y = -1.0).
 */
function buildOrganicSpeleothemGeo(seed = 1) {
  const rings = 11;
  const segs = 10;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let iy = 0; iy <= rings; iy++) {
    const t = iy / rings; // 0 = wide flared flowstone ceiling curtain root -> 1 = wet tapered drip tip
    const flare = Math.pow(1.0 - t, 3.2) * 0.95;
    const taper = Math.pow(Math.max(0.004, 1.0 - t), 0.78);
    // Concentric lumpy calcified dripstone bulges (signature real karst cave geology!)
    const ringBulb = 1.0 + Math.sin(t * 21.0 + seed) * 0.16 * (1.0 - t * 0.5) + Math.cos(t * 37.0 - seed) * 0.08;
    const baseR = (taper * 0.62 + flare) * ringBulb;
    const wobX = Math.sin(t * 7.5 + seed * 1.7) * 0.08 * t;
    const wobZ = Math.cos(t * 6.2 - seed * 2.3) * 0.08 * t;
    const py = -t;

    for (let ix = 0; ix <= segs; ix++) {
      const u = ix / segs;
      const th = u * Math.PI * 2;
      const flute = 1.0 + Math.sin(th * 5.0 + t * 2.5 + seed) * 0.14 + Math.cos(th * 3.0 - seed) * 0.10;
      const r = iy === rings ? 0.012 : baseR * flute;
      positions.push(wobX + Math.cos(th) * r, py, wobZ + Math.sin(th) * r);
      uvs.push(u * 2.0, t * 3.0);
      // Natural pale damp ochre-grey calcified travertine shading (darker wet tip & root crevices!)
      const c = 0.56 + (1.0 - t) * 0.22 + (flute - 1.0) * 0.45;
      colors.push(c * 0.96, c * 0.94, c * 0.88);
    }
  }
  const stride = segs + 1;
  for (let iy = 0; iy < rings; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix + 1;
      const d = (iy + 1) * stride + ix;
      indices.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Faceted hexagonal quartz/mithril crystal prism with pyramidal termination & rich internal color gradient
 * (dark deep-mineral root -> translucent saturated gem shaft -> luminous crisp apex!).
 */
function buildCrystalPrismGeo(isSapphire = false) {
  const segs = 6;
  const positions = [];
  const colors = [];
  const indices = [];

  const ringDefs = [
    { y: -0.18, r: 0.44, k: 0.18 }, // buried inside basalt matrix rock!
    { y:  0.18, r: 0.46, k: 0.36 },
    { y:  0.72, r: 0.40, k: 0.78 }, // hexagonal prism shoulder
    { y:  1.00, r: 0.01, k: 1.00 }, // sharp faceted quartz apex!
  ];
  for (let ir = 0; ir < ringDefs.length; ir++) {
    const rd = ringDefs[ir];
    for (let is = 0; is < segs; is++) {
      const th = (is / segs) * Math.PI * 2;
      const asym = 1.0 + (is % 2 === 0 ? 0.08 : -0.06);
      positions.push(Math.cos(th) * rd.r * asym, rd.y, Math.sin(th) * rd.r * asym);
      const k = rd.k;
      if (isSapphire) {
        colors.push(0.08 + k * 0.42, 0.24 + k * 0.56, 0.52 + k * 0.48);
      } else {
        colors.push(0.06 + k * 0.38, 0.32 + k * 0.62, 0.44 + k * 0.56);
      }
    }
  }
  for (let ir = 0; ir < ringDefs.length - 1; ir++) {
    for (let is = 0; is < segs; is++) {
      const isn = (is + 1) % segs;
      const a = ir * segs + is;
      const b = ir * segs + isn;
      const c = (ir + 1) * segs + isn;
      const d = (ir + 1) * segs + is;
      indices.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  // Flat normals give authentic crisp faceted mineral crystal glints!
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  geo.dispose();
  return flat;
}

/**
 * High-resolution stratified karst/granite vaulted cave tunnel with realistic bedding ledges,
 * angular fractured dihedral rock faces, deep underwater skirts, and mineral flowstone veining!
 */
function buildStratifiedVaultGeometry(curvePts, halfW, baseCeilH, { segsU = 54, segsV = 30, heartBoost = 0, seed = 11 } = {}) {
  const curve = new THREE.CatmullRomCurve3(curvePts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const ringVerts = segsV + 1;
  const totalLen = curve.getLength();

  for (let iu = 0; iu <= segsU; iu++) {
    const u = iu / segsU;
    const center = curve.getPoint(u);
    const tangent = curve.getTangent(u).normalize();
    const right = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();

    const midSwell = Math.sin(u * Math.PI);
    const portalFlare = Math.pow(Math.abs(u * 2 - 1), 2.8) * 2.6;
    const localW = halfW + midSwell * 1.8 + portalFlare;
    const localH = baseCeilH + Math.pow(midSwell, 1.4) * heartBoost + portalFlare * 0.5;

    for (let iv = 0; iv <= segsV; iv++) {
      const v = iv / segsV;
      const ang = -0.34 + v * (Math.PI + 0.68);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      // Multi-scale karst rock displacement: broad diagonal fault planes + horizontal sedimentary bedding shelves!
      const worldX = center.x + right.x * ca * localW;
      const worldZ = center.z + right.z * ca * localW;
      const baseY = sa * localH;

      const nMacro = fbm2D(worldX * 0.038 + seed, worldZ * 0.038 + baseY * 0.025, 3) - 0.5;
      const nBlock = fbm2D(worldX * 0.095 - baseY * 0.055, worldZ * 0.095 + seed, 3) - 0.5;
      // Sharp tilted sedimentary strata shelves etched along cave walls
      const strataStep = Math.sin((baseY + worldX * 0.14 - worldZ * 0.11) * 0.72 + nMacro * 3.2) * 1.35;
      // Subtle recessed undercut notch just above the river erosion line (y = 0..4m!)
      const waveNotch = Math.exp(-Math.pow((baseY - 1.5) / 2.8, 2)) * 2.1;
      // Slight flat-fractured vault ceiling cleavage (natural limestone caves fracture along stepped bedding planes!)
      const roofFlatten = Math.pow(Math.max(0, sa), 4.0) * (1.8 + nMacro * 3.8);

      const disp = nMacro * 5.8 + nBlock * 2.8 + strataStep * (1.0 - Math.pow(Math.max(0, sa), 3.0)) + waveNotch;
      const radX = localW + disp;
      const px = center.x + right.x * (ca * radX);
      const pz = center.z + right.z * (ca * radX);
      const py = sa * (localH + nMacro * 4.2 + nBlock * 1.8) - roofFlatten;

      positions.push(px, py, pz);
      uvs.push((u * totalLen) / 14.0, v * 5.2);

      // Authentic subterranean mineral palette: dark wet basalt waterline, warm damp ochre-limestone shelves,
      // cool slate shadow crevices, and pale calcified flowstone drip streaks descending from ceiling!
      const wet = clamp(1.0 - (py + 1.5) / 9.0, 0, 1);
      const flowstone = clamp(fbm2D(u * 22.0 + seed, v * 3.5, 2) - 0.52, 0, 0.5) * Math.max(0, sa) * 0.85;
      const portalLight = Math.pow(Math.abs(u * 2 - 1), 2.6) * 0.22;
      const crevice = clamp(0.5 + (nBlock + strataStep * 0.15) * 0.55, 0.25, 1.0);
      const base = (0.30 + (nMacro + 0.5) * 0.24 + portalLight) * (0.68 + 0.32 * crevice);
      const r = base * (1.0 - wet * 0.50) * 0.96 + flowstone * 0.32;
      const g = base * (1.0 - wet * 0.44) * 0.98 + flowstone * 0.30;
      const b = base * (1.0 - wet * 0.38) * 1.04 + flowstone * 0.24;
      colors.push(r, g, b);
    }
  }

  for (let iu = 0; iu < segsU; iu++) {
    for (let iv = 0; iv < segsV; iv++) {
      const a = iu * ringVerts + iv;
      const b = (iu + 1) * ringVerts + iv;
      const c = (iu + 1) * ringVerts + (iv + 1);
      const d = iu * ringVerts + (iv + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Stratified vaulted domed lagoon chamber for The Vault of Elendil with collapsed skylight oculus.
 */
function buildSkylightDomeGeometry(ch, entryHalfW, entryCeilH) {
  const rings = 34;
  const segs = 68;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let ir = 0; ir <= rings; ir++) {
    const v = ir / rings;
    const rimFrac = clamp(ch.skylightRadius / ch.radius, 0.14, 0.45);
    const maxPhi = Math.acos(rimFrac);
    const phi = -0.22 + v * (maxPhi + 0.22);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);

    for (let is = 0; is <= segs; is++) {
      const u = is / segs;
      const th = u * Math.PI * 2;
      const ct = Math.cos(th);
      const st = Math.sin(th);

      const n1 = fbm2D(ct * 3.1 + 4.1 + v * 1.6, st * 3.1 - 2.3, 3) - 0.5;
      const n2 = fbm2D(ct * 7.8 - 1.7, st * 7.8 + v * 4.4, 3) - 0.5;
      const baseY = ch.ceilingY * sp;
      const strata = Math.sin((baseY + ct * 5.0 - st * 4.0) * 0.65 + n1 * 3.0) * 1.45 * (1.0 - v * 0.6);
      const disp = (n1 * 6.2 + n2 * 2.8 + strata) * (1.0 - v * 0.40);

      const rad = ch.radius * cp + disp;
      const px = ch.x + ct * rad;
      const pz = ch.z + st * rad;
      const py = baseY + n1 * 3.6 * sp + n2 * 1.4;

      positions.push(px, py, pz);
      uvs.push(u * 12.0, v * 6.5);

      const skyRim = Math.pow(v, 2.3) * 0.36;
      const mossRim = Math.pow(v, 3.0) * clamp(n1 + 0.5, 0, 1) * 0.22;
      const wet = clamp(1.0 - (py + 1.5) / 10.5, 0, 1);
      const flow = clamp(fbm2D(u * 18.0, v * 3.2, 2) - 0.50, 0, 0.5) * 0.52;
      const base = 0.29 + (n1 + 0.5) * 0.24 + skyRim + strata * 0.04;
      colors.push(
        base * (1.0 - wet * 0.48) * 0.94 + flow * 0.26 - mossRim * 0.12,
        base * (1.0 - wet * 0.42) * 0.98 + flow * 0.25 + mossRim * 0.24,
        base * (1.0 - wet * 0.36) * 1.04 + flow * 0.20 - mossRim * 0.14
      );
    }
  }

  const rowStride = segs + 1;
  const isInsideDoorway = (idx) => {
    const px = positions[idx * 3];
    const py = positions[idx * 3 + 1];
    const pz = positions[idx * 3 + 2];
    if (px <= ch.x + ch.radius * 0.42) return false;
    const dz = Math.abs(pz - ch.z);
    if (dz >= entryHalfW - 0.4) return false;
    const archH = entryCeilH * Math.sqrt(Math.max(0, 1.0 - (dz / entryHalfW) ** 2));
    return py < archH - 0.4;
  };

  for (let ir = 0; ir < rings; ir++) {
    for (let is = 0; is < segs; is++) {
      const a = ir * rowStride + is;
      const b = ir * rowStride + (is + 1);
      const c = (ir + 1) * rowStride + (is + 1);
      const d = (ir + 1) * rowStride + is;
      const hits = (isInsideDoorway(a) ? 1 : 0) + (isInsideDoorway(b) ? 1 : 0) +
        (isInsideDoorway(c) ? 1 : 0) + (isInsideDoorway(d) ? 1 : 0);
      if (hits >= 2) continue;
      indices.push(a, c, b, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildPortalBeacon(pos, stoneMat, bronzeMat, textures, halos) {
  const g = new THREE.Group();
  g.position.set(pos[0], 0, pos[2]);

  const h = pos[1];
  const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.4, h + 3.0, 20), stoneMat);
  basePlinth.position.y = (h - 3.0) * 0.5;
  g.add(basePlinth);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.2, 0.85, 20), stoneMat);
  cap.position.y = h - 0.1;
  g.add(cap);

  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 0.85, 0.95, 20), bronzeMat);
  bowl.position.y = h + 0.65;
  g.add(bowl);

  const flame = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.88, 1),
    new THREE.MeshBasicMaterial({ color: '#ffdfa0' })
  );
  flame.scale.set(0.85, 1.35, 0.85);
  flame.position.y = h + 1.7;
  g.add(flame);

  const haloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffba52'),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Sprite(haloMat);
  halo.position.y = h + 1.75;
  halo.scale.set(16.0, 16.0, 1);
  g.add(halo);
  halos.push({ mat: haloMat, base: 0.72, phase: pos[2] * 0.13 });

  return g;
}

function createSkylightBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#ffe4ad') },
      uOpacity: { value: 0.22 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float facing = pow(abs(dot(vNormalW, vViewDir)), 1.75);
        float vertical = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
        float streaks = 0.72 + 0.28 * sin(vUv.x * 37.699 + uTime * 0.25) * sin(vUv.x * 18.85 - uTime * 0.18);
        gl_FragColor = vec4(uColor, facing * vertical * streaks * uOpacity);
      }
    `,
  });
}

/**
 * Solid watertight sculpted mountain headwall façade collar framing each cave portal arch.
 * Extends cleanly from just outside the vaulted arch rim (`halfW x ceilH`) outward +48m left/right
 * and +60m upward deep into the surrounding canyon cliff terrain — eliminating ALL sky gaps around
 * cave entrances while NEVER intruding into the navigable subterranean waterway!
 */
function buildPortalHeadwallCollar(cx, cz, faceYaw, halfW, ceilH, seed = 1) {
  const rx = Math.cos(faceYaw);
  const rz = -Math.sin(faceYaw);
  const fx = Math.sin(faceYaw);
  const fz = Math.cos(faceYaw);

  const segsU = 44;
  const segsR = 12;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let ir = 0; ir <= segsR; ir++) {
    const tr = ir / segsR;
    // Inner arch sleeve (tr=0..0.16) -> rugged cliff brow (tr=0.16..0.85) -> buried rear skirt (tr=0.85..1.0)
    let expandW, expandH, fwd;
    if (tr < 0.16) {
      const k = tr / 0.16;
      expandW = 0.8 + k * 2.2;
      expandH = 0.6 + k * 2.0;
      fwd = -12.0 + k * 14.8; // tucked 12m back along tunnel exterior -> flush brow at +2.8m
    } else if (tr < 0.86) {
      const k = (tr - 0.16) / 0.70;
      const ks = k * k * (3.0 - 2.0 * k);
      expandW = 3.0 + ks * 54.0;
      expandH = 2.6 + ks * 62.0;
      fwd = 3.2 - ks * 18.0; // stays proud of overburden skirt while merging seamlessly deep into mountainside!
    } else {
      const k = (tr - 0.86) / 0.14;
      expandW = 57.0 + k * 8.0;
      expandH = 64.6 + k * 6.0;
      fwd = -14.8 - k * 18.0; // sealed rear anchor inside mountain
    }

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU;
      const ang = -0.34 + u * (Math.PI + 0.68);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      const n1 = fbm2D(ca * 2.6 + tr * 3.1 + seed, sa * 2.6 - tr * 2.4 + seed * 0.7, 3) - 0.5;
      const n2 = fbm2D(ca * 6.4 - seed, tr * 7.2 + sa * 5.2, 2) - 0.5;
      const rough = (tr > 0.12 ? 1.0 : tr / 0.12) * (n1 * 5.8 + n2 * 1.9);

      const lx = ca * (halfW + expandW + rough * 0.6);
      let ly = sa * (ceilH + expandH + rough * 0.55);
      // Extend bottom left/right bank aprons solidly below waterline (-11m)
      if (sa < 0) ly = Math.min(ly, -11.0);
      const lz = fwd + rough * 0.85;

      const wx = cx + rx * lx + fx * lz;
      const wz = cz + rz * lx + fz * lz;

      positions.push(wx, ly, wz);
      uvs.push(u * 4.0, tr * 3.0);

      // Harmonized cool ash-slate Gondorian granite matching the Argonath statues & gorge cliffs
      let sh = 0.54 + n1 * 0.16 + Math.min(0.16, Math.max(0, ly) * 0.0020);
      if (tr < 0.22) sh *= 0.72 + (tr / 0.22) * 0.28; // natural recessed shadow inside cave mouth lip
      let cr = sh * 0.94;
      let cg = sh * 0.98;
      let cb = sh * 1.03;
      if (ly < 10.0) {
        const wet = 1.0 - clamp((ly + 3.0) / 13.0, 0, 1);
        cr *= 1.0 - wet * 0.45;
        cg *= 1.0 - wet * 0.40;
        cb *= 1.0 - wet * 0.36;
      }
      if (ly > ceilH + 18.0 && tr > 0.45) {
        const moss = clamp((ly - (ceilH + 18.0)) / 24.0, 0, 1) * clamp(n1 + 0.55, 0, 1) * 0.45;
        cr = cr * (1 - moss) + 0.24 * moss;
        cg = cg * (1 - moss) + 0.38 * moss;
        cb = cb * (1 - moss) + 0.19 * moss;
      }
      colors.push(clamp(cr, 0.12, 0.95), clamp(cg, 0.12, 0.95), clamp(cb, 0.12, 0.95));
    }
  }

  const stride = segsU + 1;
  for (let ir = 0; ir < segsR; ir++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = ir * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Continuous sculpted mountain overburden ridge spanning cleanly over a carved cave tunnel
 * from left cliff flank -> over vault roof -> right cliff flank (dipping solidly below waterline
 * OUTSIDE the tunnel walls so ZERO flat floating underside edges ever appear, while NEVER
 * intruding into the navigable subterranean waterway!).
 */
function buildTunnelOverburdenRidge(curvePts, halfW, baseCeilH, { segsU = 36, segsV = 26, heartBoost = 0, ridgeHeight = 46.0, skirtSpread = 48.0, seed = 21 } = {}) {
  const curve = new THREE.CatmullRomCurve3(curvePts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let iu = 0; iu <= segsU; iu++) {
    const u = iu / segsU;
    const pt = curve.getPoint(u);
    const tan = curve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();

    const midSwell = Math.sin(u * Math.PI);
    const localCeil = baseCeilH + Math.pow(midSwell, 1.3) * heartBoost;
    // Gently dome higher toward the middle of the headland, tapering smoothly to the portal brow at u=0,1
    const crestLift = 12.0 + midSwell * ridgeHeight;

    for (let iv = 0; iv <= segsV; iv++) {
      const v = iv / segsV; // 0 = left far flank (-1) -> 0.5 = summit over tunnel -> 1 = right far flank (+1)
      const s = (v - 0.5) * 2.0; // -1..+1
      const as = Math.abs(s);

      // Lateral span sweeps from tunnel centerline out past halfW + skirtSpread into solid mountainside!
      const lat = s * (halfW + skirtSpread);
      const wx0 = pt.x + right.x * lat;
      const wz0 = pt.z + right.z * lat;

      const n1 = fbm2D(wx0 * 0.022 + seed, wz0 * 0.022 - seed * 0.7, 3) - 0.5;
      const n2 = fbm2D(wx0 * 0.055 - seed, wz0 * 0.055 + seed * 1.3, 2) - 0.5;

      // Broad natural glaciated ridge cross-section:
      //  - Over tunnel roof (|lat| <= halfW + 4): stays strictly ABOVE localCeil + 3.5m!
      //  - Outside tunnel walls (|lat| > halfW + 6): slopes naturally down below waterline (-14m) into terrain!
      const roofProfile = Math.cos(Math.min(1.0, as) * Math.PI * 0.5);
      let y = -14.0 + Math.pow(Math.max(0.0, roofProfile), 0.78) * (localCeil + crestLift + 14.0);
      y += (n1 * 18.0 + n2 * 5.5) * (0.25 + 0.75 * roofProfile);

      // Strictly guarantee ZERO intrusion inside tunnel ceiling/walls!
      const absLat = Math.abs(lat);
      if (absLat < halfW + 3.5) {
        const minRoofY = localCeil + 3.2 + Math.abs(n1) * 4.0;
        if (y < minRoofY) y = minRoofY;
      }

      positions.push(wx0, y, wz0);
      uvs.push(u * 4.0, v * 4.0);

      let sh = 0.55 + n1 * 0.16 + clamp(y / 140.0, 0, 0.16);
      let cr = sh * 0.94;
      let cg = sh * 0.98;
      let cb = sh * 1.03;
      if (y < 10.0) {
        const wet = 1.0 - clamp((y + 3.0) / 13.0, 0, 1);
        cr *= 1.0 - wet * 0.44;
        cg *= 1.0 - wet * 0.39;
        cb *= 1.0 - wet * 0.35;
      } else if (as < 0.58 && y > localCeil + 8.0) {
        const moss = (1.0 - as / 0.58) * clamp(n1 + 0.60, 0, 1) * 0.52;
        cr = cr * (1 - moss) + 0.24 * moss;
        cg = cg * (1 - moss) + 0.39 * moss;
        cb = cb * (1 - moss) + 0.19 * moss;
      }
      colors.push(clamp(cr, 0.14, 0.94), clamp(cg, 0.14, 0.94), clamp(cb, 0.14, 0.94));
    }
  }

  const stride = segsV + 1;
  for (let iu = 0; iu < segsU; iu++) {
    for (let iv = 0; iv < segsV; iv++) {
      const a = iu * stride + iv;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createSecretCaves(scene, textures, cragTemplate, vineMesh = null, portalFacadeMat = null) {
  const rand = seededRand(88412);
  const group = new THREE.Group();
  group.name = 'SecretEasterEggCaves';

  const cliffSrc = textures.phCliff || textures.cliff;
  const caveMap = cliffSrc.map.clone();
  const caveNorm = cliffSrc.normalMap.clone();
  const caveRough = cliffSrc.roughnessMap.clone();
  for (const t of [caveMap, caveNorm, caveRough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, 1);
    t.needsUpdate = true;
  }

  // Wet damp mineral-veined limestone & granite cave wall material
  const caveRockMat = new THREE.MeshStandardMaterial({
    map: caveMap,
    normalMap: caveNorm,
    normalScale: new THREE.Vector2(2.75, 2.75),
    roughnessMap: caveRough,
    roughness: 0.62, // authentic glistening damp subterranean mineral sheen!
    metalness: 0.06,
    vertexColors: true,
    color: new THREE.Color('#a4adb4'),
    side: THREE.DoubleSide,
    envMapIntensity: 0.42,
  });

  // Calcified travertine speleothem (stalactite/stalagmite) material
  const dripstoneMat = new THREE.MeshStandardMaterial({
    map: caveMap,
    normalMap: caveNorm,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughness: 0.48, // damp glistening wet calcite!
    metalness: 0.06,
    vertexColors: true,
    color: new THREE.Color('#8e8c82'),
    envMapIntensity: 0.48,
  });

  // Dark basalt matrix rock base embedding every crystal geode organically into cave walls
  const matrixRockMat = new THREE.MeshStandardMaterial({
    map: caveMap,
    normalMap: caveNorm,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughness: 0.80,
    color: new THREE.Color('#2d353b'),
  });

  const marbleMat = new THREE.MeshStandardMaterial({
    map: textures.statue?.map || caveMap,
    normalMap: textures.statue?.normalMap || caveNorm,
    roughness: 0.50,
    metalness: 0.08,
    color: new THREE.Color('#d2ccc0'),
    envMapIntensity: 0.68,
  });

  const bronzeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#4a3c2a'),
    roughness: 0.42,
    metalness: 0.76,
  });

  const goldRelicMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f7d584'),
    emissive: new THREE.Color('#d89b32'),
    emissiveIntensity: 0.85,
    roughness: 0.20,
    metalness: 0.92,
  });

  // Rich faceted translucent crystal materials (vertex colors provide deep indigo-teal root -> glowing apex!)
  const mithrilCyanMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: new THREE.Color('#ffffff'),
    emissive: new THREE.Color('#198da8'),
    emissiveIntensity: 0.95,
    roughness: 0.14,
    metalness: 0.14,
    transparent: true,
    opacity: 0.90,
  });

  const starSapphireMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: new THREE.Color('#ffffff'),
    emissive: new THREE.Color('#2268c8'),
    emissiveIntensity: 0.92,
    roughness: 0.14,
    metalness: 0.16,
    transparent: true,
    opacity: 0.90,
  });

  const halos = [];
  const crystalMats = [mithrilCyanMat, starSapphireMat];
  const dummy = new THREE.Object3D();

  // TWO pooled dynamic cave PointLights (replaces 15 static PointLights so outdoor PBR shaders run ~4x faster!)
  const caveWarmLight = new THREE.PointLight('#ffbd5c', 0, 120, 1.25);
  const caveCrystalLight = new THREE.PointLight('#32cce8', 0, 110, 1.30);
  group.add(caveWarmLight, caveCrystalLight);
  const crystalLightAnchors = [];

  // Collect all cliff cap crag transforms into ONE single InstancedMesh (25 draw calls -> 1 draw call!)
  let cragSrcMesh = null;
  if (cragTemplate) {
    cragTemplate.traverse((o) => { if (!cragSrcMesh && o.isMesh) cragSrcMesh = o; });
  }
  const rockCapMatrices = [];
  const addRock = (x, y, z, sx, sy, sz, ry = 0) => {
    if (!cragSrcMesh) return;
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockCapMatrices.push(dummy.matrix.clone());
  };

  // Closed solid sculpted karst granite boulder geometry (ZERO open flat bottom skirts when viewed from below!)
  const archBoulderGeo = new THREE.IcosahedronGeometry(1.0, 3);
  const abp = archBoulderGeo.attributes.position;
  const abCols = new Float32Array(abp.count * 3);
  const abUvs = new Float32Array(abp.count * 2);
  for (let i = 0; i < abp.count; i++) {
    const vx = abp.getX(i), vy = abp.getY(i), vz = abp.getZ(i);
    const n1 = fbm2D(vx * 1.9 + vy * 1.4 + 3.1, vz * 1.9 - vy * 1.2 + 1.7, 3) - 0.5;
    const n2 = fbm2D(vx * 4.2 - vz * 3.1, vy * 4.2 + vx * 2.3, 2) - 0.5;
    const strata = Math.sin(vy * 5.2 + n1 * 2.6) * 0.09;
    const rad = 1.0 + n1 * 0.42 + n2 * 0.16 + strata;
    abp.setXYZ(i, vx * rad, vy * rad * 0.86, vz * rad);
    abUvs[i * 2] = Math.atan2(vz, vx) / (Math.PI * 2) + 0.5;
    abUvs[i * 2 + 1] = vy * 0.5 + 0.5;
    const topMoss = clamp((vy - 0.32) * 1.4, 0, 1) * clamp(n1 + 0.45, 0, 1) * 0.20;
    const sh = 0.36 + (vy * 0.5 + 0.5) * 0.28 + n1 * 0.18;
    abCols[i * 3] = sh * 0.94 - topMoss * 0.14;
    abCols[i * 3 + 1] = sh * 0.96 + topMoss * 0.18;
    abCols[i * 3 + 2] = sh * 0.98 - topMoss * 0.16;
  }
  archBoulderGeo.setAttribute('uv', new THREE.BufferAttribute(abUvs, 2));
  archBoulderGeo.setAttribute('color', new THREE.BufferAttribute(abCols, 3));
  archBoulderGeo.computeVertexNormals();
  const archBoulderMatrices = [];

  // Solid closed multi-boulder natural rock archway (replaces open-bottomed cragTemplate skirts!)
  // Hides all portal hanging vine top edges cleanly inside massive solid fractured granite overhead!
  const addNaturalRockArch = (cx, cz, faceYaw, halfW, ceilH, seed = 1) => {
    const rx = Math.cos(faceYaw);
    const rz = -Math.sin(faceYaw);
    const fx = Math.sin(faceYaw);
    const fz = Math.cos(faceYaw);
    const count = 13;
    for (let i = 0; i < count; i++) {
      const f = i / (count - 1); // 0 left bank -> 0.5 apex -> 1 right bank
      const ang = -0.06 + f * (Math.PI + 0.12);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const isCrown = sa > 0.45;
      const sx = (isCrown ? 7.6 : 6.4) + (i % 3) * 1.9;
      const sy = (isCrown ? 6.2 : 8.2) + ((i + 1) % 3) * 2.1;
      const sz = (isCrown ? 8.8 : 7.8) + (i % 2) * 2.4;
      const radW = halfW + sx * 0.52 + Math.sin(i * 2.7 + seed) * 1.4;
      const radH = ceilH + sy * 0.56 + Math.cos(i * 3.1 + seed) * 1.1;
      const px = cx + rx * (ca * radW) + fx * (Math.sin(i * 1.9 + seed) * 2.0);
      const pz = cz + rz * (ca * radW) + fz * (Math.sin(i * 1.9 + seed) * 2.0);
      const py = sa * radH - (sa < 0.25 ? 2.8 : 0.0);
      dummy.position.set(px, py, pz);
      dummy.rotation.set(Math.sin(i * 1.3 + seed) * 0.35, faceYaw + i * 1.05 + seed, Math.cos(i * 2.1 + seed) * 0.32);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      archBoulderMatrices.push(dummy.matrix.clone());
    }
    // Secondary recessed upper eyebrow cap boulders so hanging vine roots are 100% buried in solid stone
    for (let j = 0; j < 5; j++) {
      const f = (j / 4) * 2 - 1;
      const sx = 8.4 + (j % 2) * 2.2;
      const sy = 5.6 + ((j + 1) % 2) * 1.6;
      const sz = 9.2;
      const px = cx + rx * (f * halfW * 0.72) + fx * (1.8 - Math.abs(f) * 1.5);
      const pz = cz + rz * (f * halfW * 0.72) + fz * (1.8 - Math.abs(f) * 1.5);
      const py = ceilH * Math.sqrt(Math.max(0.28, 1.0 - (f * 0.74) ** 2)) + sy * 0.78 + 2.4;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0.22 * f, faceYaw + j * 1.4 + seed, -0.18 * f);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      archBoulderMatrices.push(dummy.matrix.clone());
    }
  };

  // Drape slender irregular hanging vine tendrils tucked DEEP inside the upper rock overhang (ZERO flat step boxes!)
  const vineMatrices = [];
  const addPortalVines = (cx, cz, faceYaw, halfW, ceilH, count = 18) => {
    const rx = Math.cos(faceYaw);
    const rz = -Math.sin(faceYaw);
    const fx = Math.sin(faceYaw);
    const fz = Math.cos(faceYaw);
    for (let i = 0; i < count; i++) {
      const f = ((i + 0.5) / count) * 2 - 1;
      const jit = (rand() - 0.5) * 0.12;
      const fn = clamp(f + jit, -0.92, 0.92);
      const sideX = fn * (halfW * 0.92);
      // Tucked +3.6m UP inside the jagged rock eyebrow overhang so flat square top edge is 100% hidden!
      const archY = ceilH * Math.sqrt(Math.max(0.08, 1.0 - (fn * 0.90) ** 2)) + 3.6 + rand() * 1.8;
      const len = 7.5 + (1.0 - Math.abs(fn) * 0.65) * 5.8 + rand() * 6.5;
      const w = 2.8 + rand() * 2.4; // slender natural trailing ivy curtains!
      dummy.position.set(
        cx + rx * sideX + fx * (-0.8 + rand() * 1.6),
        archY,
        cz + rz * sideX + fz * (-0.8 + rand() * 1.6)
      );
      dummy.rotation.set(0.05, faceYaw + (rand() - 0.5) * 0.55, (rand() - 0.5) * 0.10);
      dummy.scale.set(w, len, 1.6);
      dummy.updateMatrix();
      vineMatrices.push(dummy.matrix.clone());
    }
  };

  // =========================================================================
  // CAVE 1: THE VAULT OF ELENDIL (West Bank Secret Shrine Lagoon, z = 455)
  // =========================================================================
  const vSpec = CAVE_SPECS.vault;
  const vCh = vSpec.chamber;

  const vaultTunnel = new THREE.Mesh(
    buildStratifiedVaultGeometry(
      [[-119, 461], [-154, 459], [-194, 457], [-238, 455]],
      vSpec.halfWidth + 1.4,
      vSpec.ceilingY + 1.6,
      { segsU: 34, segsV: 28, heartBoost: 2.5, seed: 17 }
    ),
    caveRockMat
  );
  vaultTunnel.receiveShadow = true;
  group.add(vaultTunnel);

  const vaultDome = new THREE.Mesh(
    buildSkylightDomeGeometry(
      { x: vCh.x, z: vCh.z, radius: vCh.radius + 1.8, ceilingY: vCh.ceilingY + 2.0, skylightRadius: vCh.skylightRadius },
      vSpec.halfWidth + 0.6,
      vSpec.ceilingY + 0.6
    ),
    caveRockMat
  );
  vaultDome.receiveShadow = true;
  group.add(vaultDome);

  // Rugged multi-boulder natural stone portal arches + watertight mountain headwall façade + organic overburden ridge!
  const facadeMat = portalFacadeMat || caveRockMat;
  const vaultFacade = new THREE.Mesh(
    buildPortalHeadwallCollar(-121, 461, Math.PI * 0.5, vSpec.halfWidth, vSpec.ceilingY, 3.7),
    facadeMat
  );
  vaultFacade.receiveShadow = true;
  group.add(vaultFacade);
  const vaultOverburden = new THREE.Mesh(
    buildTunnelOverburdenRidge(
      [[-132, 461], [-164, 459], [-200, 457], [-238, 455]],
      vSpec.halfWidth + 2.0,
      vSpec.ceilingY + 1.5,
      { segsU: 28, segsV: 24, heartBoost: 2.5, ridgeHeight: 42.0, skirtSpread: 50.0, seed: 31 }
    ),
    facadeMat
  );
  vaultOverburden.receiveShadow = true;
  group.add(vaultOverburden);
  addNaturalRockArch(-121, 461, Math.PI * 0.5, vSpec.halfWidth, vSpec.ceilingY, 3.1);
  addNaturalRockArch(-228, 455, Math.PI * 0.5, vSpec.halfWidth + 0.5, vSpec.ceilingY + 0.8, 7.4);

  // Grounded base-anchored outer mountain shoulders surrounding the Vault chamber (ZERO floating flat-bottomed slabs!)
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = vCh.skylightRadius + 16.5;
    const sy = 22.0 + (i % 3) * 6;
    addRock(vCh.x + Math.cos(a) * r, vCh.ceilingY + sy * 0.22, vCh.z + Math.sin(a) * r, 12.0, sy, 11.5, a + 0.5);
  }
  for (let i = 0; i < 5; i++) {
    const cf = CAVE_FLANK_ROCKS[i];
    addRock(cf.pos[0], cf.pos[1], cf.pos[2], cf.scale[0], cf.scale[1], cf.scale[2], cf.ry);
  }

  // Irregular wet shoreline boulders breaking up every straight interior waterline edge inside Vault!
  const shoreBoulderGeo = new THREE.DodecahedronGeometry(1.0, 2);
  const sbp = shoreBoulderGeo.attributes.position;
  for (let i = 0; i < sbp.count; i++) {
    const vx = sbp.getX(i), vy = sbp.getY(i), vz = sbp.getZ(i);
    const n = fbm2D(vx * 2.4 + vy * 1.9, vz * 2.4 - vy * 1.6, 2) - 0.5;
    sbp.setXYZ(i, vx * (1.0 + n * 0.42), vy * (0.68 + n * 0.25), vz * (1.0 + n * 0.42));
  }
  shoreBoulderGeo.computeVertexNormals();
  const boulderMats = [];
  const pushShoreBoulder = (x, y, z, sx, sy, sz, ry) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set((rand() - 0.5) * 0.3, ry, (rand() - 0.5) * 0.3);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    boulderMats.push(dummy.matrix.clone());
  };

  for (let i = 0; i < 24; i++) {
    const a = 0.48 + (i / 23) * (Math.PI * 2 - 0.96);
    const r = vCh.radius - 0.6 + (rand() - 0.4) * 3.0;
    pushShoreBoulder(vCh.x + Math.cos(a) * r, -0.8 + rand() * 1.8, vCh.z + Math.sin(a) * r, 4.2 + rand() * 4.5, 2.8 + rand() * 3.8, 3.8 + rand() * 4.2, a + rand());
  }
  for (let i = 0; i < 14; i++) {
    const s = i % 2 === 0 ? 1 : -1;
    const x = -126 - (i / 13) * 98;
    const z = 460 - (i / 13) * 5 + s * (vSpec.halfWidth + 0.4);
    pushShoreBoulder(x, -0.6 + rand() * 1.4, z, 3.8 + rand() * 3.6, 2.4 + rand() * 3.2, 3.4 + rand() * 3.2, rand() * Math.PI);
  }

  // Slender hanging portal & skylight oculus vines (roots buried deep inside rock overhang!)
  addPortalVines(-120, 461, Math.PI * 0.5, vSpec.halfWidth * 0.90, vSpec.ceilingY * 0.94, 18);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (rand() - 0.5) * 0.2;
    dummy.position.set(vCh.x + Math.cos(a) * (vCh.skylightRadius + 0.6), vCh.ceilingY + 3.2, vCh.z + Math.sin(a) * (vCh.skylightRadius + 0.6));
    dummy.rotation.set(0, -a + Math.PI * 0.5, 0);
    dummy.scale.set(3.2 + rand() * 1.8, 7.5 + (i % 3) * 3.8 + rand() * 2.5, 1.4);
    dummy.updateMatrix();
    vineMatrices.push(dummy.matrix.clone());
  }

  group.add(buildPortalBeacon(vSpec.beaconPos, marbleMat, bronzeMat, textures, halos));

  // Diagonal volumetric skylight god-ray shaft pouring down onto the altar shrine!
  const beamMat = createSkylightBeamMaterial();
  const beamMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(vCh.skylightRadius * 0.76, vCh.skylightRadius * 1.65, vCh.ceilingY + 28, 28, 1, true),
    beamMat
  );
  beamMesh.position.set(vCh.x - 2.0, vCh.ceilingY * 0.52 + 8.0, vCh.z);
  beamMesh.rotation.z = -0.09;
  group.add(beamMesh);

  // --- Central Secret Easter-Egg Shrine: Ancient Númenórean Altar Island with natural jagged basalt base! ---
  const alt = vSpec.altarIsland;
  const shrine = new THREE.Group();
  shrine.position.set(alt.x, 0, alt.z);

  // Ring of natural fractured wet basalt outcrop rocks gripping the lagoon water around the marble dais!
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = alt.radius * (0.78 + (i % 3) * 0.11);
    pushShoreBoulder(alt.x + Math.cos(a) * r, -0.3 + (i % 2) * 0.6, alt.z + Math.sin(a) * r, 2.5 + (i % 3) * 0.6, 1.9 + (i % 2) * 0.55, 2.4 + (i % 2) * 0.5, a + 0.4);
  }
  const coreRock = new THREE.Mesh(new THREE.CylinderGeometry(alt.radius * 0.88, alt.radius * 1.06, 5.4, 28), matrixRockMat);
  coreRock.position.y = -1.4;
  shrine.add(coreRock);

  for (let t = 0; t < 3; t++) {
    const r = alt.radius * (0.82 - t * 0.16);
    const step = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.34, 0.72, 36), marbleMat);
    step.position.y = 1.45 + t * 0.68;
    step.receiveShadow = true;
    shrine.add(step);
  }

  const runeRing = new THREE.Mesh(
    new THREE.RingGeometry(2.85, 3.25, 48),
    new THREE.MeshBasicMaterial({ color: '#78e8f8', side: THREE.DoubleSide, transparent: true, opacity: 0.76 })
  );
  runeRing.rotation.x = -Math.PI / 2;
  runeRing.position.y = 3.20;
  shrine.add(runeRing);

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.52, 3.4, 24), marbleMat);
  plinth.position.y = 4.85;
  shrine.add(plinth);

  for (const s of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 8.6, 24), marbleMat);
    pillar.position.set(-2.4, 7.2, s * 2.9);
    pillar.rotation.x = s * -0.10;
    shrine.add(pillar);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.48, 1.18), marbleMat);
    cap.position.set(-2.4, 11.4, s * 3.3);
    shrine.add(cap);
  }
  const archSpan = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.34, 16, 36, Math.PI), marbleMat);
  archSpan.position.set(-2.4, 11.4, 0);
  archSpan.rotation.y = Math.PI * 0.5;
  shrine.add(archSpan);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const bx = Math.cos(a) * 4.45;
    const bz = Math.sin(a) * 4.45;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 2.2, 18), bronzeMat);
    stand.position.set(bx, 3.0, bz);
    shrine.add(stand);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.32, 0.55, 20), bronzeMat);
    cup.position.set(bx, 4.15, bz);
    shrine.add(cup);
    const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 1), new THREE.MeshBasicMaterial({ color: '#ffe39c' }));
    ember.scale.set(0.85, 1.4, 0.85);
    ember.position.set(bx, 4.75, bz);
    shrine.add(ember);
    const hm = new THREE.SpriteMaterial({
      map: textures.glow,
      color: new THREE.Color('#ffb84d'),
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const hs = new THREE.Sprite(hm);
    hs.position.set(bx, 4.8, bz);
    hs.scale.set(6.5, 6.5, 1);
    shrine.add(hs);
    halos.push({ mat: hm, base: 0.65, phase: i * 1.7 });
  }

  const relicGroup = new THREE.Group();
  relicGroup.position.set(0, 8.9, 0);
  relicGroup.add(new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.88, 2),
    new THREE.MeshStandardMaterial({ color: '#fff4d4', emissive: '#ffd276', emissiveIntensity: 2.2, roughness: 0.08, metalness: 0.2 })
  ));
  const crownRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.14, 16, 48), goldRelicMat);
  crownRing.rotation.x = Math.PI * 0.5;
  crownRing.position.y = -0.35;
  relicGroup.add(crownRing);
  const outerAstrolabe = new THREE.Mesh(new THREE.TorusGeometry(2.15, 0.075, 14, 48), goldRelicMat);
  outerAstrolabe.rotation.z = 0.42;
  relicGroup.add(outerAstrolabe);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.15, 12), goldRelicMat);
    sp.position.set(Math.cos(a) * 1.52, 0.28, Math.sin(a) * 1.52);
    sp.rotation.z = -Math.cos(a) * 0.18;
    sp.rotation.x = Math.sin(a) * 0.18;
    relicGroup.add(sp);
  }
  const relicHaloMat = new THREE.SpriteMaterial({
    map: textures.glow,
    color: new THREE.Color('#ffe088'),
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const relicHalo = new THREE.Sprite(relicHaloMat);
  relicHalo.scale.set(11.5, 11.5, 1);
  relicGroup.add(relicHalo);
  halos.push({ mat: relicHaloMat, base: 0.78, phase: 2.4 });
  shrine.add(relicGroup);
  group.add(shrine);

  // =========================================================================
  // CAVE 2: GROTTO OF THE STARS (East Pass-Through Sea-Cave Tunnel!)
  // =========================================================================
  const gSpec = CAVE_SPECS.grotto;
  const grottoMesh = new THREE.Mesh(
    buildStratifiedVaultGeometry(
      gSpec.shellPoints,
      gSpec.halfWidth + 0.9,
      gSpec.ceilingY + 1.0,
      { segsU: 56, segsV: 30, heartBoost: 5.8, seed: 43 }
    ),
    caveRockMat
  );
  grottoMesh.receiveShadow = true;
  group.add(grottoMesh);

  const gCurve = new THREE.CatmullRomCurve3(gSpec.shellPoints.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  // Organic sculpted mountain ridge seamlessly roofing the entire curving Grotto headland (tucked behind both portal façades!)
  const grottoOverburden = new THREE.Mesh(
    buildTunnelOverburdenRidge(
      [gCurve.getPoint(0.06), ...gSpec.shellPoints.slice(1, -1).map(([x, z]) => new THREE.Vector3(x, 0, z)), gCurve.getPoint(0.94)].map((p) => [p.x, p.z]),
      gSpec.halfWidth + 2.0,
      gSpec.ceilingY + 1.5,
      { segsU: 40, segsV: 24, heartBoost: 5.8, ridgeHeight: 54.0, skirtSpread: 52.0, seed: 57 }
    ),
    facadeMat
  );
  grottoOverburden.receiveShadow = true;
  group.add(grottoOverburden);
  // Outer cliff framing shoulders strictly clear of both Grotto portals & curving interior waterway!
  for (let i = 5; i < CAVE_FLANK_ROCKS.length; i++) {
    const cf = CAVE_FLANK_ROCKS[i];
    addRock(cf.pos[0], cf.pos[1], cf.pos[2], cf.scale[0], cf.scale[1], cf.scale[2], cf.ry);
  }

  // Rugged multi-boulder natural rock arches + watertight mountain headwall collars + hidden-root hanging vines on BOTH portals!
  const nTan = gCurve.getTangent(0);
  const nYaw = Math.atan2(-nTan.x, -nTan.z);
  const grottoNorthFacade = new THREE.Mesh(
    buildPortalHeadwallCollar(102, -162, nYaw, gSpec.halfWidth, gSpec.ceilingY, 11.9),
    facadeMat
  );
  grottoNorthFacade.receiveShadow = true;
  group.add(grottoNorthFacade);
  addNaturalRockArch(102, -162, nYaw, gSpec.halfWidth, gSpec.ceilingY, 11.2);
  addPortalVines(101, -162, nYaw, gSpec.halfWidth * 0.90, gSpec.ceilingY * 0.94, 16);
  const sTan = gCurve.getTangent(1);
  const sYaw = Math.atan2(sTan.x, sTan.z);
  const grottoSouthFacade = new THREE.Mesh(
    buildPortalHeadwallCollar(166, -346, sYaw, gSpec.halfWidth, gSpec.ceilingY, 16.4),
    facadeMat
  );
  grottoSouthFacade.receiveShadow = true;
  group.add(grottoSouthFacade);
  addNaturalRockArch(166, -346, sYaw, gSpec.halfWidth, gSpec.ceilingY, 15.8);
  addPortalVines(165, -347, sYaw, gSpec.halfWidth * 0.90, gSpec.ceilingY * 0.94, 16);

  group.add(buildPortalBeacon(gSpec.northBeaconPos, marbleMat, bronzeMat, textures, halos));
  group.add(buildPortalBeacon(gSpec.southBeaconPos, marbleMat, bronzeMat, textures, halos));

  // Irregular wet shoreline cliff boulders along BOTH edges of Grotto of the Stars
  for (let i = 0; i < 32; i++) {
    const u = 0.05 + (i / 31) * 0.90;
    const s = i % 2 === 0 ? 1 : -1;
    const pt = gCurve.getPoint(u);
    const tan = gCurve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
    const bx = pt.x + right.x * s * (gSpec.halfWidth + 0.5 + (rand() - 0.5) * 2.5);
    const bz = pt.z + right.z * s * (gSpec.halfWidth + 0.5 + (rand() - 0.5) * 2.5);
    pushShoreBoulder(bx, -0.7 + rand() * 1.6, bz, 3.8 + rand() * 4.4, 2.5 + rand() * 3.8, 3.6 + rand() * 4.0, rand() * Math.PI);
  }

  // Weathered fluted ancient Gondorian ruin columns with stepped mossy plinths & broken beveled capitals!
  for (let i = 1; i <= 5; i++) {
    const u = i / 6;
    const pt = gCurve.getPoint(u);
    const tan = gCurve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
    for (const s of [-1, 1]) {
      const colH = 14.5 + ((i + (s > 0 ? 1 : 0)) % 3) * 3.2;
      const cg = new THREE.Group();
      cg.position.set(pt.x + right.x * s * (gSpec.halfWidth - 1.6), 0, pt.z + right.z * s * (gSpec.halfWidth - 1.6));
      cg.rotation.y = Math.atan2(right.x, right.z);
      cg.rotation.z = s * 0.05 * (i % 2 === 0 ? 1 : -1);
      // Submerged stepped square masonry plinth
      const pl1 = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.2, 3.8), marbleMat);
      pl1.position.y = -0.8; cg.add(pl1);
      const pl2 = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.1, 3.0), marbleMat);
      pl2.position.y = 2.2; cg.add(pl2);
      // Tapered 24-sided fluted column shaft
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.24, colH, 24), marbleMat);
      shaft.position.y = 2.6 + colH * 0.5; cg.add(shaft);
      // Molded capital torus + weathered abacus cap on intact columns
      if ((i + (s > 0 ? 1 : 0)) % 2 === 0) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.20, 12, 24), marbleMat);
        ring.rotation.x = Math.PI * 0.5; ring.position.y = 2.6 + colH; cg.add(ring);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.85, 2.8), marbleMat);
        cap.position.y = 3.15 + colH; cg.add(cap);
      }
      group.add(cg);
    }
  }

  // Instantiate pooled cliff cap rocks in ONE draw call
  if (cragSrcMesh && rockCapMatrices.length > 0) {
    const iCaps = new THREE.InstancedMesh(cragSrcMesh.geometry, cragSrcMesh.material, rockCapMatrices.length);
    for (let i = 0; i < rockCapMatrices.length; i++) iCaps.setMatrixAt(i, rockCapMatrices[i]);
    iCaps.receiveShadow = true;
    group.add(iCaps);
  }

  // Instantiate solid closed archway granite boulders using matte triplanar mountain rock (zero plastic specular dots!)
  if (archBoulderMatrices.length > 0) {
    const iArch = new THREE.InstancedMesh(archBoulderGeo, facadeMat, archBoulderMatrices.length);
    for (let i = 0; i < archBoulderMatrices.length; i++) iArch.setMatrixAt(i, archBoulderMatrices[i]);
    iArch.castShadow = true;
    iArch.receiveShadow = true;
    group.add(iArch);
  }

  // Instantiate shoreline & altar outcrop boulders
  if (boulderMats.length > 0) {
    const iBoulders = new THREE.InstancedMesh(shoreBoulderGeo, matrixRockMat, boulderMats.length);
    for (let i = 0; i < boulderMats.length; i++) iBoulders.setMatrixAt(i, boulderMats[i]);
    iBoulders.receiveShadow = true;
    group.add(iBoulders);
  }

  // =========================================================================
  // ORGANIC CALCIFIED DRIPSTONE STALACTITES & GROUNDED CRYSTAL GEODES
  // =========================================================================
  const stalGeo = buildOrganicSpeleothemGeo(7.3);
  const stalMatrices = [];
  const pushStalCluster = (x, ceilY, z, mainLen, mainRad, count = 2) => {
    for (let k = 0; k < count; k++) {
      const f = k === 0 ? 1.0 : 0.48 + rand() * 0.36;
      dummy.position.set(x + (k === 0 ? 0 : (rand() - 0.5) * 2.2), ceilY + 2.2, z + (k === 0 ? 0 : (rand() - 0.5) * 2.2));
      dummy.rotation.set((rand() - 0.5) * 0.05, rand() * Math.PI * 2, (rand() - 0.5) * 0.05);
      dummy.scale.set(mainRad * f, mainLen * f, mainRad * f * (0.85 + rand() * 0.3));
      dummy.updateMatrix();
      stalMatrices.push(dummy.matrix.clone());
    }
  };

  for (let i = 0; i < 36; i++) {
    const u = 0.08 + rand() * 0.84;
    const x = -126 - u * 98;
    const off = (rand() * 2 - 1) * (vSpec.halfWidth * 0.66);
    const z = 460 - u * 5 + off;
    const ceil = vSpec.ceilingY * Math.sqrt(Math.max(0.28, 1.0 - (off / vSpec.halfWidth) ** 2));
    pushStalCluster(x, ceil, z, 3.8 + rand() * 5.8, 0.72 + rand() * 1.1, rand() < 0.55 ? 3 : 2);
  }
  for (let i = 0; i < 42; i++) {
    const a = rand() * Math.PI * 2;
    const r = vCh.skylightRadius + 5.5 + rand() * (vCh.radius - vCh.skylightRadius - 10.0);
    const ceil = vCh.ceilingY * Math.sqrt(Math.max(0.22, 1.0 - (r / vCh.radius) ** 2));
    pushStalCluster(vCh.x + Math.cos(a) * r, ceil, vCh.z + Math.sin(a) * r, 4.2 + rand() * 7.2, 0.82 + rand() * 1.25, rand() < 0.5 ? 3 : 2);
  }
  for (let i = 0; i < 48; i++) {
    const u = 0.06 + rand() * 0.88;
    const pt = gCurve.getPoint(u);
    const tan = gCurve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
    const off = (rand() * 2 - 1) * (gSpec.halfWidth * 0.68);
    const boost = Math.sin(u * Math.PI) * 5.8;
    const ceil = (gSpec.ceilingY + boost) * Math.sqrt(Math.max(0.26, 1.0 - (off / gSpec.halfWidth) ** 2));
    pushStalCluster(pt.x + right.x * off, ceil, pt.z + right.z * off, 3.5 + rand() * 6.0, 0.68 + rand() * 1.15, rand() < 0.5 ? 3 : 2);
  }
  // Shoreline stalagmites rising beside interior boulder banks (inverted stalactite clusters!)
  for (let i = 0; i < 16; i++) {
    const u = 0.14 + (i / 15) * 0.72;
    const s = i % 2 === 0 ? 1 : -1;
    const pt = gCurve.getPoint(u);
    const tan = gCurve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
    dummy.position.set(pt.x + right.x * s * (gSpec.halfWidth - 0.3), -0.4, pt.z + right.z * s * (gSpec.halfWidth - 0.3));
    dummy.rotation.set(Math.PI, rand() * Math.PI * 2, (rand() - 0.5) * 0.08);
    dummy.scale.set(0.95 + rand() * 0.75, 2.8 + rand() * 3.8, 0.95 + rand() * 0.75);
    dummy.updateMatrix();
    stalMatrices.push(dummy.matrix.clone());
  }
  const instStal = new THREE.InstancedMesh(stalGeo, dripstoneMat, stalMatrices.length);
  for (let i = 0; i < stalMatrices.length; i++) instStal.setMatrixAt(i, stalMatrices[i]);
  group.add(instStal);

  // Grounded faceted crystal geodes sprouting out of dark embedded mineral-basalt rock matrix bases!
  const cyanPrismGeo = buildCrystalPrismGeo(false);
  const sapphPrismGeo = buildCrystalPrismGeo(true);
  const cyanMatrices = [];
  const sapphMatrices = [];
  const matrixBases = [];

  const pushCrystalGeode = (arr, x, y, z, inX, inZ, count = 7, scaleBase = 2.4) => {
    const inwardYaw = Math.atan2(inX, inZ);
    // Grounded mineral-basalt pedestal column reaching all the way BELOW the waterline (y = -4.5m)
    // AND a deep backing rock buttress plunging +8m into the mountain wall so NO geode can EVER float!
    const colH = Math.max(3.2, (y + 3.8) * 0.85);
    dummy.position.set(x - inX * 1.4, (y - 3.6) * 0.5, z - inZ * 1.4);
    dummy.rotation.set((rand() - 0.5) * 0.14, inwardYaw + (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.14);
    dummy.scale.set(scaleBase * 1.35, colH, scaleBase * 1.45);
    dummy.updateMatrix();
    matrixBases.push(dummy.matrix.clone());

    // Deep horizontal rock spur plugging seamlessly into displaced karst wall cavity behind the geode
    dummy.position.set(x - inX * 4.6, y - 0.5, z - inZ * 4.6);
    dummy.rotation.set(0.08, inwardYaw, 0.05);
    dummy.scale.set(scaleBase * 1.55, Math.max(2.2, scaleBase * 1.15), 7.2);
    dummy.updateMatrix();
    matrixBases.push(dummy.matrix.clone());

    for (let k = 0; k < count; k++) {
      const main = k === 0;
      const h = scaleBase * (main ? 1.38 : 0.50 + rand() * 0.78);
      const r = scaleBase * (main ? 0.28 : 0.14 + rand() * 0.16);
      const splay = main ? 0.34 : 0.18 + rand() * 0.65;
      dummy.position.set(
        x - inX * 0.65 + (rand() - 0.5) * 1.3,
        y + (rand() - 0.4) * 0.65,
        z - inZ * 0.65 + (rand() - 0.5) * 1.3
      );
      dummy.rotation.order = 'YXZ';
      dummy.rotation.set(splay, inwardYaw + (rand() - 0.5) * 1.45, (rand() - 0.5) * 0.52);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      arr.push(dummy.matrix.clone());
    }
  };

  for (let i = 0; i < 14; i++) {
    const a = 0.56 + (i / 13) * (Math.PI * 2 - 1.12);
    const r = vCh.radius + 0.6;
    const cx = vCh.x + Math.cos(a) * r;
    const cz = vCh.z + Math.sin(a) * r;
    // Grounded naturally along waterline & low coastal rock shelves (1.1 .. 4.4m)
    const cy = 1.1 + (i % 3) * 1.15 + rand() * 0.85;
    pushCrystalGeode(cyanMatrices, cx, cy, cz, -Math.cos(a), -Math.sin(a), 7, 2.3 + (i % 2) * 0.85);
    if (i % 4 === 1) {
      crystalLightAnchors.push({ x: vCh.x + Math.cos(a) * (r - 5.2), y: cy + 3.0, z: vCh.z + Math.sin(a) * (r - 5.2), col: 0x28c8e8, base: 115 });
    }
  }
  for (let i = 0; i < 6; i++) {
    const s = i % 2 === 0 ? 1 : -1;
    const x = -142 - i * 16;
    const z = 459 - i * 0.7 + s * (vSpec.halfWidth + 0.9);
    pushCrystalGeode(cyanMatrices, x, 1.2 + (i % 2) * 1.6, z, 0, -s, 6, 2.0);
  }
  crystalLightAnchors.push({ x: -178, y: 11.5, z: 458, col: 0x32cce8, base: 110 });

  for (let i = 0; i < 18; i++) {
    const u = 0.10 + (i / 17) * 0.80;
    const s = i % 2 === 0 ? 1 : -1;
    const pt = gCurve.getPoint(u);
    const tan = gCurve.getTangent(u).normalize();
    const right = new THREE.Vector3(tan.z, 0, -tan.x).normalize();
    const cx = pt.x + right.x * s * (gSpec.halfWidth + 0.9);
    const cz = pt.z + right.z * s * (gSpec.halfWidth + 0.9);
    const cy = 1.0 + (i % 3) * 1.2 + rand() * 0.85;
    pushCrystalGeode(i % 3 === 0 ? cyanMatrices : sapphMatrices, cx, cy, cz, -right.x * s, -right.z * s, 7, 2.2 + (i % 3) * 0.65);
    if (i % 3 === 1) {
      crystalLightAnchors.push({
        x: pt.x + right.x * s * (gSpec.halfWidth - 6.0),
        y: cy + 5.0,
        z: pt.z + right.z * s * (gSpec.halfWidth - 6.0),
        col: i % 2 === 0 ? 0x2ed2e8 : 0x4898f8,
        base: 145,
      });
    }
  }

  if (matrixBases.length > 0) {
    const iMat = new THREE.InstancedMesh(shoreBoulderGeo, matrixRockMat, matrixBases.length);
    for (let i = 0; i < matrixBases.length; i++) iMat.setMatrixAt(i, matrixBases[i]);
    group.add(iMat);
  }
  if (cyanMatrices.length > 0) {
    const iCyan = new THREE.InstancedMesh(cyanPrismGeo, mithrilCyanMat, cyanMatrices.length);
    for (let i = 0; i < cyanMatrices.length; i++) iCyan.setMatrixAt(i, cyanMatrices[i]);
    group.add(iCyan);
  }
  if (sapphMatrices.length > 0) {
    const iSapph = new THREE.InstancedMesh(sapphPrismGeo, starSapphireMat, sapphMatrices.length);
    for (let i = 0; i < sapphMatrices.length; i++) iSapph.setMatrixAt(i, sapphMatrices[i]);
    group.add(iSapph);
  }

  if (vineMesh && vineMatrices.length > 0) {
    const iVines = new THREE.InstancedMesh(vineMesh.geometry, vineMesh.material, vineMatrices.length);
    const cTmp = new THREE.Color();
    for (let i = 0; i < vineMatrices.length; i++) {
      iVines.setMatrixAt(i, vineMatrices[i]);
      const sh = 0.70 + (i % 5) * 0.08;
      cTmp.setRGB(sh * 0.84, sh * 1.02, sh * 0.76);
      iVines.setColorAt(i, cTmp);
    }
    group.add(iVines);
  }

  // Drifting glowing cave star-motes inside both caverns + subtle diegetic portal shimmer fireflies outside each cliff mouth
  const moteCount = 315;
  const mPos = new Float32Array(moteCount * 3);
  const mPhase = new Float32Array(moteCount);
  const mCol = new Float32Array(moteCount * 3);
  const portalMouths = [
    { x: -116, z: 461, rx: 14, rz: 18, gold: true },   // West Vault of Elendil portal
    { x: 92, z: -159, rx: 14, rz: 16, gold: false },   // East Grotto of the Stars north arch
    { x: 148, z: -360, rx: 16, rz: 18, gold: false },  // East Grotto of the Stars south exit
  ];
  for (let i = 0; i < moteCount; i++) {
    if (i < 130) {
      const a = rand() * Math.PI * 2;
      const r = rand() * (vCh.radius - 4.0);
      mPos[i * 3] = vCh.x + Math.cos(a) * r;
      mPos[i * 3 + 1] = 2.0 + rand() * 26.0;
      mPos[i * 3 + 2] = vCh.z + Math.sin(a) * r;
      const isGold = r < 14.0;
      mCol[i * 3] = isGold ? 1.0 : 0.44;
      mCol[i * 3 + 1] = isGold ? 0.88 : 0.94;
      mCol[i * 3 + 2] = isGold ? 0.48 : 1.0;
    } else if (i < 240) {
      const u = 0.08 + rand() * 0.84;
      const pt = gCurve.getPoint(u);
      const off = (rand() * 2 - 1) * (gSpec.halfWidth - 3.5);
      const tan = gCurve.getTangent(u).normalize();
      mPos[i * 3] = pt.x + tan.z * off;
      mPos[i * 3 + 1] = 2.2 + rand() * 22.0;
      mPos[i * 3 + 2] = pt.z - tan.x * off;
      const isAqua = i % 2 === 0;
      mCol[i * 3] = isAqua ? 0.42 : 0.58;
      mCol[i * 3 + 1] = isAqua ? 0.94 : 0.84;
      mCol[i * 3 + 2] = 1.0;
    } else {
      // Subtle inviting mithril/amber shimmer motes drifting gently at the three cliff cave portals
      const pm = portalMouths[(i - 240) % portalMouths.length];
      mPos[i * 3] = pm.x + (rand() * 2 - 1) * pm.rx;
      mPos[i * 3 + 1] = 2.5 + rand() * 16.0;
      mPos[i * 3 + 2] = pm.z + (rand() * 2 - 1) * pm.rz;
      const isGold = pm.gold && i % 3 === 0;
      mCol[i * 3] = isGold ? 1.0 : 0.48;
      mCol[i * 3 + 1] = isGold ? 0.84 : 0.96;
      mCol[i * 3 + 2] = isGold ? 0.44 : 1.0;
    }
    mPhase[i] = rand() * Math.PI * 2;
  }
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
  mGeo.setAttribute('aPhase', new THREE.BufferAttribute(mPhase, 1));
  mGeo.setAttribute('aColor', new THREE.BufferAttribute(mCol, 3));
  const mMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vCol;
      varying float vA;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.45 + aPhase) * 1.6;
        p.y += cos(uTime * 0.36 + aPhase * 1.4) * 1.4;
        p.z += sin(uTime * 0.32 + aPhase * 2.1) * 1.5;
        vCol = aColor;
        vA = 0.45 + 0.55 * sin(uTime * 1.6 + aPhase * 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(5.2 * (220.0 / max(6.0, -mv.z)), 2.0, 8.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        gl_FragColor = vec4(vCol * 1.32, pow(1.0 - d * 2.0, 2.2) * vA * 0.82);
      }
    `,
  });
  group.add(new THREE.Points(mGeo, mMat));
  scene.add(group);

  const warmAnchors = [
    { x: alt.x, y: 11.5, z: alt.z, base: 235, dist: 120, isVaultAltar: true },
    { x: vSpec.beaconPos[0], y: vSpec.beaconPos[1] + 2.6, z: vSpec.beaconPos[2], base: 125, dist: 85, isVaultAltar: false },
    { x: gSpec.northBeaconPos[0], y: gSpec.northBeaconPos[1] + 2.6, z: gSpec.northBeaconPos[2], base: 125, dist: 85, isVaultAltar: false },
    { x: gSpec.southBeaconPos[0], y: gSpec.southBeaconPos[1] + 2.6, z: gSpec.southBeaconPos[2], base: 125, dist: 85, isVaultAltar: false },
  ];

  function update(elapsed, atmoState, camPos = null) {
    relicGroup.position.y = 8.9 + Math.sin(elapsed * 1.15) * 0.42;
    relicGroup.rotation.y = elapsed * 0.42;
    outerAstrolabe.rotation.x = elapsed * 0.65;
    outerAstrolabe.rotation.y = -elapsed * 0.38;

    beamMat.uniforms.uTime.value = elapsed;
    const w = atmoState.weights;
    beamMat.uniforms.uColor.value.setRGB(
      1.0 * w.x + 0.78 * w.y + 0.52 * w.z,
      0.88 * w.x + 0.96 * w.y + 0.72 * w.z,
      0.62 * w.x + 1.0 * w.y + 0.98 * w.z
    );
    beamMat.uniforms.uOpacity.value = 0.24 * w.x + 0.21 * w.y + 0.16 * w.z;

    // Relocate the 2 pooled cave PointLights to the nearest active warm shrine/beacon & crystal cluster
    const cx = camPos ? camPos.x : 0;
    const cz = camPos ? camPos.z : 600;
    let bestW = warmAnchors[0];
    let bestWD2 = Infinity;
    for (const a of warmAnchors) {
      const d2 = (a.x - cx) * (a.x - cx) + (a.z - cz) * (a.z - cz);
      if (d2 < bestWD2) { bestWD2 = d2; bestW = a; }
    }
    const warmFade = clamp(1.0 - (Math.sqrt(bestWD2) - 95) / 140, 0, 1);
    caveWarmLight.position.set(bestW.x, bestW.y, bestW.z);
    caveWarmLight.distance = bestW.dist;
    const flickW = 0.90 + 0.10 * Math.sin(elapsed * 6.4) * Math.cos(elapsed * 3.1);
    caveWarmLight.intensity = bestW.base * warmFade * flickW;

    let bestC = crystalLightAnchors[0];
    let bestCD2 = Infinity;
    for (const c of crystalLightAnchors) {
      const d2 = (c.x - cx) * (c.x - cx) + (c.z - cz) * (c.z - cz);
      if (d2 < bestCD2) { bestCD2 = d2; bestC = c; }
    }
    const crysFade = clamp(1.0 - (Math.sqrt(bestCD2) - 85) / 130, 0, 1);
    if (bestC) {
      caveCrystalLight.position.set(bestC.x, bestC.y, bestC.z);
      caveCrystalLight.color.setHex(bestC.col);
      caveCrystalLight.intensity = bestC.base * crysFade * (0.88 + 0.12 * Math.sin(elapsed * 1.25));
    }

    for (const h of halos) {
      h.mat.opacity = h.base * (0.88 + 0.12 * Math.sin(elapsed * 4.8 + h.phase));
    }
    crystalMats[0].emissiveIntensity = 0.90 + 0.22 * Math.sin(elapsed * 1.1);
    crystalMats[1].emissiveIntensity = 0.88 + 0.20 * Math.cos(elapsed * 0.95);
    mMat.uniforms.uTime.value = elapsed;
  }

  return { group, update };
}
