/**
 * Single source of truth for the monumental 2.4-kilometer River Anduin gorge spline,
 * terrain heightmap, stepped vegetated benches, mountain-fed waterfall headwalls,
 * two navigable Easter-egg secret caves (The Vault of Elendil & Grotto of the Stars),
 * zone names, base-anchored geological massifs, and strict non-penetrable 3D collisions
 * for the boat, flyable Great Eagle, and chase cameras.
 *
 * True epic cinema scale (1 unit = 1 meter):
 *  - Argonath Kings stand ~360 meters tall at z = 0 (x = +-84m)
 *  - Elven Lothlorien swan-skiffs are ~6.8m long (~1/53rd statue height)
 *  - Boat begins upstream at z = 740m for a sweeping wide-angle panoramic approach
 *  - River runs from North (+Z = +980m) south through the Gate (z = 0) into Lake Nen Hithoel (-Z = -1020m)
 */

export const RIVER_BOUNDS = {
  minZ: -1020,
  maxZ: 980,
  startZ: 740,
  gateZ: 0,
};

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2D(x, z, octaves = 4) {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * noise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.49;
  }
  return value;
}

export function ridgedFbm2D(x, z, octaves = 4) {
  let value = 0;
  let amp = 0.52;
  let freq = 1;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = noise2D(x * freq, z * freq);
    n = 1.0 - Math.abs(n * 2.0 - 1.0);
    // Softened exponent (1.45 instead of sharp 2.0) yields authentic broad glacial arêtes instead of pointy cones
    n = Math.pow(Math.max(0, n), 1.45) * weight;
    weight = clamp(n * 1.65, 0.18, 1.0);
    value += n * amp;
    freq *= 2.06;
    amp *= 0.47;
  }
  return value;
}

/**
 * Centerline X(z) of the River Anduin.
 * Straight monumental sightline across z in [-180, +820] so both 360m Kings remain
 * grandly centered from the extended z = 740m starting reach all the way to the Gate.
 */
export function getRiverCenterX(z) {
  let cx = 0;
  if (z > 820) {
    const t = smoothstep(820, 1260, z);
    cx += Math.sin((z - 820) * 0.0052) * 95 * t;
  }
  if (z < -180) {
    const t = smoothstep(-180, -960, z);
    cx += Math.sin((z + 180) * 0.0038) * 52 * t;
  }
  return cx;
}

export function getRiverHeading(z) {
  const dz = -6.0;
  const dx = getRiverCenterX(z + dz) - getRiverCenterX(z);
  return Math.atan2(-dx, -dz);
}

/**
 * Half-width of navigable river surface (meters) at z.
 */
export function getRiverHalfWidth(z) {
  const baseWidth = 108.0;
  // Tight dramatic chasm pinch directly at the Gate of Kings (z = 0): half-width ~ 80m
  const gatePinch = Math.exp(-(z * z) / (155 * 155)) * 28.0;
  // Wide scenic forested approach basin around z = 620..820
  const approachWiden = Math.exp(-((z - 670) * (z - 670)) / (320 * 320)) * 42.0;
  // Expansive opening into misty Lake Nen Hithoel south of z = -190
  const lakeOpen = smoothstep(-190, -860, z) * 485.0;
  const organic = Math.sin(z * 0.014) * 8.0 + Math.cos(z * 0.0078) * 5.8;
  return baseWidth - gatePinch + approachWiden + lakeOpen + organic;
}

export const STATUE_SCALE = 3.6; // Blender height ~100 -> ~360 meters tall!

export const STATUE_POSITIONS = {
  west: { x: -84.0, z: 0, rotY: 0.24, radius: 38.0, height: 360 },
  east: { x: 84.0, z: 0, rotY: -0.20, radius: 38.0, height: 360 },
};

export const OVERLOOK_POS = { x: 158.0, y: 112.0, z: 365.0 };

export const QUAY_SPEC = { x: -216, z: -482, rotY: 0.34, halfX: 24, halfZ: 9.5 };

/**
 * Two navigable Easter-egg caves playable by BOTH Elven skiff and flyable Great Eagle:
 *  1. The Vault of Elendil (West Bank upstream around z = 455):
 *     Wide vine-draped sea-arch opening into a domed skylight shrine lagoon with glowing mithril crystals
 *     and a floating golden Númenórean star-crown relic on a central stone dais.
 *  2. Grotto of the Stars (East Bank south of the Gate, z = -160 .. -344):
 *     Curving pass-through crystal sea-cave tunnel cutting right beneath the East Southern Gorge headland
 *     and emerging out into misty Lake Nen Hithoel!
 */
export const CAVE_SPECS = {
  vault: {
    id: 'vault',
    name: 'The Vault of Elendil',
    // Polyline from open river channel (-102, 462) through cliff arch into the heart of the lagoon chamber (-258, 455)
    points: [
      [-102, 462],
      [-136, 460],
      [-178, 458],
      [-218, 456],
      [-252, 455],
    ],
    // Rock shell starts inside cliff shoreline (point index >= 1, x <= -126)
    shellStartX: -124,
    halfWidth: 19.5,
    ceilingY: 28.0,
    chamber: {
      x: -264,
      z: 455,
      radius: 41.0,
      ceilingY: 42.0,
      skylightRadius: 9.5,
    },
    altarIsland: {
      x: -268,
      z: 455,
      radius: 7.4,
      height: 11.5,
    },
    beaconPos: [-125, 8.5, 479],
    zoneThresholdX: -134,
  },
  grotto: {
    id: 'grotto',
    name: 'Grotto of the Stars',
    // Pass-through curved sea-cave spline inside the East headland south of Isildur
    points: [
      [76, -156],
      [108, -164],
      [148, -182],
      [186, -210],
      [212, -248],
      [212, -290],
      [192, -324],
      [164, -348],
      [136, -372],
    ],
    shellPoints: [
      [102, -162],
      [146, -182],
      [186, -210],
      [212, -248],
      [212, -290],
      [192, -324],
      [166, -346],
    ],
    halfWidth: 18.5,
    ceilingY: 27.5,
    northBeaconPos: [104, 8.0, -143],
    southBeaconPos: [152, 8.0, -356],
  },
};

function closestPointOnSegment2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 1e-6 ? clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0, 1) : 0;
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return { cx, cz, dist: Math.hypot(px - cx, pz - cz), t };
}

function closestPointOnPolyline2D(px, pz, pts) {
  let best = { cx: pts[0][0], cz: pts[0][1], dist: Infinity, segIdx: 0, t: 0 };
  for (let i = 0; i < pts.length - 1; i++) {
    const r = closestPointOnSegment2D(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (r.dist < best.dist) {
      best = { cx: r.cx, cz: r.cz, dist: r.dist, segIdx: i, t: r.t };
    }
  }
  return best;
}

/**
 * Evaluate exact 2D/3D membership inside either navigable Easter-egg cave tunnel/chamber.
 * Used identically by terrain carving, water shore foam, cave geometry, foliage exclusion,
 * audio cavern acoustics, zone HUD title, and boat/Eagle/camera collision solvers!
 */
export function getCaveTunnelInfo(x, z) {
  // Fast AABB reject so per-vertex terrain/foliage evaluation stays instant (padded for wide carve skirt!)
  const nearVault = x > -365 && x < -74 && z > 372 && z < 540;
  const nearGrotto = x > 48 && x < 285 && z > -420 && z < -112;
  if (!nearVault && !nearGrotto) {
    return {
      inside: false,
      carve: 0,
      caveId: null,
      caveName: null,
      inDeepZone: false,
      cx: x,
      cz: z,
      dist: 999,
      halfWidth: 0,
      wallClearance: -999,
      ceilingY: 0,
      underSkylight: false,
    };
  }

  let bestClear = -Infinity;
  let result = null;

  if (nearVault) {
    const v = CAVE_SPECS.vault;
    const pl = closestPointOnPolyline2D(x, z, v.points);
    const ch = v.chamber;
    const chDist = Math.hypot(x - ch.x, z - ch.z);

    // Smooth arch vault ceiling profile (highest on centerline, curved down toward side walls)
    const tunClear = v.halfWidth - pl.dist;
    const chClear = ch.radius - chDist;
    const useChamber = chClear > tunClear;
    const clear = useChamber ? chClear : tunClear;
    const refR = useChamber ? ch.radius : v.halfWidth;
    const refD = useChamber ? chDist : pl.dist;
    const refCeil = useChamber ? ch.ceilingY : v.ceilingY;
    const rNorm = clamp(refD / Math.max(1, refR), 0, 1);
    const archCeil = Math.max(5.5, refCeil * Math.sqrt(Math.max(0.04, 1.0 - rNorm * rNorm * 0.88)));

    // Only treat as subterranean cave zone once actually past the rock threshold (x < -134)
    const inDeep = clear > -1.0 && x < v.zoneThresholdX;
    // Wide smooth terrain carving margin so 11.6m heightfield grid triangles stay 100% BEHIND the rock vault walls!
    const carveTun = 1.0 - smoothstep(v.halfWidth + 4.0, v.halfWidth + 24.0, pl.dist);
    const carveCh = 1.0 - smoothstep(ch.radius + 5.0, ch.radius + 26.0, chDist);
    const carve = Math.max(carveTun, carveCh);

    if (clear > bestClear || carve > 0) {
      bestClear = clear;
      result = {
        inside: clear > 0,
        near: clear > -18.0,
        carve,
        caveId: 'vault',
        caveName: v.name,
        inDeepZone: inDeep,
        cx: useChamber ? ch.x : pl.cx,
        cz: useChamber ? ch.z : pl.cz,
        dist: refD,
        halfWidth: refR,
        wallClearance: clear,
        ceilingY: archCeil,
        underSkylight: chDist < ch.skylightRadius - 1.5,
      };
    }
  }

  if (nearGrotto) {
    const g = CAVE_SPECS.grotto;
    const pl = closestPointOnPolyline2D(x, z, g.points);
    const clear = g.halfWidth - pl.dist;
    const rNorm = clamp(pl.dist / g.halfWidth, 0, 1);
    // Slight dome swell right near the crystal heart (segIdx 3..4)
    const heartBoost = Math.exp(-Math.pow((z + 258) / 58, 2)) * 5.0;
    const archCeil = Math.max(5.5, (g.ceilingY + heartBoost) * Math.sqrt(Math.max(0.04, 1.0 - rNorm * rNorm * 0.88)));
    const carve = 1.0 - smoothstep(g.halfWidth + 5.0, g.halfWidth + 26.0, pl.dist);
    const inDeep = clear > -1.0 && (pl.segIdx >= 1 && pl.segIdx <= 6) && x > 116;

    if (!result || clear > bestClear) {
      result = {
        inside: clear > 0,
        near: clear > -18.0,
        carve,
        caveId: 'grotto',
        caveName: g.name,
        inDeepZone: inDeep,
        cx: pl.cx,
        cz: pl.cz,
        dist: pl.dist,
        halfWidth: g.halfWidth,
        wallClearance: clear,
        ceilingY: archCeil,
        underSkylight: false,
      };
    }
  }

  return result || {
    inside: false,
    near: false,
    carve: 0,
    caveId: null,
    caveName: null,
    inDeepZone: false,
    cx: x,
    cz: z,
    dist: 999,
    halfWidth: 0,
    wallClearance: -999,
    ceilingY: 0,
    underSkylight: false,
  };
}

/**
 * Base-anchored canyon buttress massif specs (cliff_buttress_a.glb origin is at waterline y = 0,
 * underground skirt reaches -0.18 * scale.y, beveled flat-shouldered summit reaches ~0.94 * scale.y!).
 * Broad horizontal-to-vertical aspect ratios guarantee grounded, realistic Fiordland fjord mountains
 * with ZERO floating spheres and ZERO weird pointy peaks.
 * Kept strictly clear of both secret cave mouths (Vault x=-126 z=460, Grotto north/south portals).
 */
export const BUTTRESS_SPECS = [
  // East jagged crags tightly cradling Isildur's outer shoulder
  { pos: [232, -12, 68], scale: [148, 235, 132], ry: 0.42 },
  { pos: [288, -14, -52], scale: [176, 285, 152], ry: 1.72 },
  { pos: [228, -10, 186], scale: [118, 168, 114], ry: 2.75 },
  // West dark sheer foreground cliff shoulder anchoring Anarion's horizontal cloak bridge
  { pos: [-234, -10, 116], scale: [138, 182, 118], ry: 1.18 },
  { pos: [-294, -12, 268], scale: [162, 224, 140], ry: 3.55 },
  // Upstream framing massifs along extended northern reach (kept strictly clear of Cave 1 at x=-124..-305, z=455!)
  { pos: [-336, -12, 650], scale: [168, 225, 148], ry: 1.88 },
  { pos: [322, -12, 610], scale: [166, 236, 146], ry: 0.62 },
  // Broad solid mountain ridge far southwest of Cave 1 (never overlapping the Vault lagoon chamber!)
  { pos: [-415, -14, 240], scale: [148, 224, 128], ry: 2.35 },
  // Iconic receding sunlit misty canyon ridges behind the Gate (keeps Lake Nen Hithoel center clear!)
  { pos: [-295, -12, -505], scale: [188, 238, 162], ry: 0.78 },
  { pos: [358, -12, -520], scale: [204, 244, 174], ry: 2.18 },
  { pos: [-125, -16, -1290], scale: [295, 315, 235], ry: 1.92 },
  // Amon Hen (West) & Amon Lhaw (East) broad alpine massifs flanking wide Lake Nen Hithoel
  { pos: [-710, -18, -1140], scale: [440, 385, 390], ry: 0.52 },
  { pos: [745, -18, -1180], scale: [460, 410, 400], ry: 2.08 },
  // Low misty wooded western isle far across Nen Hithoel
  { pos: [-405, -8, -1230], scale: [195, 116, 172], ry: 1.42 },
  // Far northern horizon gorge walls when looking upstream behind the start point
  { pos: [-355, -16, 1225], scale: [295, 335, 255], ry: 0.82 },
  { pos: [370, -16, 1265], scale: [310, 348, 268], ry: 2.88 },
];

// Broad twin-shouldered Fiordland island massif (base anchored at y = -16, beveled ridge top ~345m — ZERO witch-hat cone!)
export const TOL_BRANDIR_SPEC = { pos: [255, -16, -1530], scale: [345, 375, 285], ry: 0.58 };

/**
 * 4 grounded mountain-fed multi-tier waterfalls emerging strictly from carved alpine rock clefts!
 * Every waterfall top crest (`y + h/2`) sits strictly BELOW its dedicated raised mountain headwall
 * built inside getTerrainHeight() AND framed by sculpted mossy granite cheeks in waterfalls.js.
 * Bottom (`y - h/2`) plunges solidly below waterline at y = -6m.
 * Shifted cleanly away from both secret cave mouths!
 */
export const WATERFALL_SPECS = [
  // West Upstream Gorge (crest at +108m, mountain headwall behind rises to +235m!)
  { x: -144, y: 51, z: 295, rotY: Math.PI * 0.47, w: 19.0, h: 114.0 },
  // East Upstream Gorge (crest at +116m, mountain headwall behind rises to +252m!)
  { x: 138, y: 55, z: 205, rotY: -Math.PI * 0.46, w: 18.0, h: 122.0 },
  // West Southern Gorge (crest at +118m, mountain headwall behind rises to +248m!)
  { x: -162, y: 56, z: -228, rotY: Math.PI * 0.45, w: 22.0, h: 124.0 },
  // East Lake Nen Hithoel Cliff (shifted south to z = -445, well clear of Grotto of the Stars exit at z = -346!)
  { x: 256, y: 52, z: -445, rotY: -Math.PI * 0.44, w: 20.0, h: 116.0 },
];

export const RIVER_BOULDERS = [
  { x: -106, z: 416, r: 12.0, h: 9.8 },
  { x: 112, z: 448, r: 13.5, h: 10.8 },
  { x: -94, z: 220, r: 10.2, h: 8.6 },
  { x: 96, z: 162, r: 11.0, h: 9.2 },
  { x: -88, z: -112, r: 12.2, h: 10.2 },
  { x: 92, z: -126, r: 11.8, h: 9.8 },
  { x: -148, z: -312, r: 17.5, h: 13.8 },
  { x: 238, z: -395, r: 16.0, h: 13.0 }, // Moved cleanly away from Grotto exit (164, -348)!
  { x: -120, z: 650, r: 12.5, h: 10.2 },
  { x: 126, z: 685, r: 14.2, h: 11.4 },
  { x: -118, z: 820, r: 14.8, h: 11.2 },
  { x: 124, z: 855, r: 13.4, h: 10.4 },
  { x: 220, z: -595, r: 22.0, h: 17.5 },
  { x: -248, z: -640, r: 24.0, h: 19.0 },
  { x: 84, z: -725, r: 16.0, h: 12.6 },
];

/**
 * Sheer towering Fiordland gorge elevation Y(x, z) in meters.
 * Features:
 *  - Authentic broad glaciated canyon ridges (soft-capped above 315m so ZERO sharp needle peaks appear)
 *  - Organic horizontal stepped cliff benches/ledges hosting clustered trees, tussock grass, ferns & hanging vines
 *  - Dedicated towering mountain headwalls directly BEHIND every waterfall (+95..135m above each waterfall crest!)
 *    with a carved alpine ravine notch right at the spillway lip
 *  - Solid high headland above both secret caves, with cleanly depressed underwater beds (-9m) inside cave tunnels
 * Waterline sits at y = 0.
 */
export function getTerrainHeight(x, z) {
  const cx = getRiverCenterX(z);
  const hw = getRiverHalfWidth(z);
  const dx = x - cx;
  const bankDist = Math.abs(dx) - hw;

  // Quick river bottom check (excluding area inside East/West cave mouths)
  if (bankDist < -10.0) {
    const depth = smoothstep(-10.0, -56.0, bankDist);
    return -2.2 - depth * 28.0 + fbm2D(x * 0.015, z * 0.015, 3) * 4.5;
  }

  const isWest = dx < 0;
  const isEast = dx > 0;

  const tShore = smoothstep(-10.0, 20.0, bankDist);
  const tCliff = smoothstep(6.0, 124.0, bankDist);
  const tMountain = smoothstep(82.0, 480.0, bankDist);

  const nMacro = fbm2D(x * 0.0056 + 2.4, z * 0.0056 - 1.3, 4);
  const ridge = ridgedFbm2D(x * 0.0039 + 4.2, z * 0.0039 - 1.7, 4);
  const fine = fbm2D(x * 0.019, z * 0.019, 3);
  const strata = Math.sin(bankDist * 0.056 + z * 0.014 + nMacro * 3.8) * 11.5;

  // Monumental 220m - 375m broad fjord cliffs framing the Gate, softening into terraced forested banks upstream
  const gorgeEnv = 0.64 + 0.52 * Math.exp(-(z * z) / (520 * 520));

  // Low sunrise notch carved behind Anarion on West cliff so golden sun bursts right past his shoulder
  let sunNotch = 1.0;
  if (isWest) {
    const notchZ = Math.exp(-((z + 32) * (z + 32)) / (188 * 188));
    const notchX = smoothstep(22.0, 148.0, bankDist) * (1.0 - smoothstep(320.0, 580.0, bankDist));
    sunNotch = 1.0 - 0.58 * notchZ * notchX;
  }

  // Prominent rugged golden-ochre sunlit East cliff cradling Isildur
  let eastButtress = 0;
  if (isEast) {
    const bz = Math.exp(-((z - 45) * (z - 45)) / (175 * 175));
    const bx = smoothstep(14.0, 125.0, bankDist);
    eastButtress = bz * bx * 72.0;
  }

  // Gentler terraced mossy shelves along the extended Northern Approach (z = 360..980) for lush mixed cliff groves!
  const northBench = smoothstep(340, 720, z) * 0.25;
  let cliffH =
    tShore * (24.0 * (1.0 - northBench * 1.45)) +
    Math.pow(tCliff, 0.86 + northBench * 0.50) * (164.0 * gorgeEnv * sunNotch) +
    tMountain * (232.0 * gorgeEnv * sunNotch) +
    tCliff * (ridge * 96.0 * sunNotch + strata * 0.65 + (fine - 0.5) * 22.0) +
    eastButtress;

  // Natural glacial stepped horizontal terraces so trees, wild grass, ferns & vines grow on authentic rock ledges!
  const benchWave = 44.0;
  const hWarp = cliffH + (nMacro - 0.5) * 28.0;
  const phase = (hWarp / benchWave) * Math.PI * 2;
  const benchStrength = smoothstep(12.0, 48.0, bankDist) * (1.0 - smoothstep(240.0, 420.0, bankDist));
  cliffH -= Math.sin(phase) * 7.8 * benchStrength;

  // Softer broad wooded alpine ridges circling wide Lake Nen Hithoel (no jagged spikes!)
  const lakeFactor = smoothstep(-250, -780, z);
  cliffH = lerp(cliffH, cliffH * 0.60 + ridge * 88.0 * tCliff, lakeFactor);

  // Soft glacial ridge plateau cap above 305m so distant mountains read as broad monumental alpine ranges
  if (cliffH > 305.0) {
    cliffH = 305.0 + (cliffH - 305.0) * 0.36;
  }

  let h = lerp(-2.2, cliffH, smoothstep(-10.0, 14.0, bankDist));

  // Level shelf for high East Overlook Watch-Shrine at OVERLOOK_POS (158, 112, 365)
  const oDist = Math.hypot(x - OVERLOOK_POS.x, z - OVERLOOK_POS.z);
  if (oDist < 42.0) {
    h = lerp(h, OVERLOOK_POS.y, 1.0 - smoothstep(18.0, 42.0, oDist));
  }

  // Gentle West cove beach for ruined Gondorian quay at (-216, -482)
  const qDist = Math.hypot(x - QUAY_SPEC.x, z - QUAY_SPEC.z);
  if (qDist < 58.0) {
    h = lerp(h, 2.5, 1.0 - smoothstep(24.0, 58.0, qDist));
  }

  // Broad solid sunlit western spur receding south of the Gate
  if (z < -260 && z > -860 && x < -42) {
    const spur =
      Math.exp(-((x + 245) * (x + 245)) / (175 * 175)) *
      Math.exp(-((z + 520) * (z + 520)) / (225 * 225));
    h = Math.max(h, spur * 198.0 + ridge * 32.0 * spur);
  }

  // Solid broad cliff headland rising around Cave 1 (West z=455) & Cave 2 (East z=-250) so caves bore into REAL mountains!
  if (x < -118 && x > -390 && z > 350 && z < 560) {
    const mound = Math.exp(-Math.pow((x + 250) / 115, 2) - Math.pow((z - 455) / 86, 2));
    h = Math.max(h, 118.0 * mound + (nMacro * 34.0) * mound);
  }
  if (x > 105 && x < 340 && z > -375 && z < -135) {
    const headland = Math.exp(-Math.pow((x - 208) / 96, 2) - Math.pow((z + 252) / 98, 2));
    h = Math.max(h, 145.0 * headland + (nMacro * 36.0) * headland);
  }

  // Dedicated mountain headwall shoulders & carved alpine spillway cleft BEHIND every waterfall!
  // Guarantees ZERO waterfalls can ever look floating in the sky from boat OR high Eagle view!
  for (let i = 0; i < WATERFALL_SPECS.length; i++) {
    const wf = WATERFALL_SPECS[i];
    const wx = x - wf.x;
    const wz = z - wf.z;
    if (wx * wx + wz * wz > 230 * 230) continue;

    // Local +Z (sin, cos) sprays INTO the river; back into the mountain is (-sin, -cos)
    const fx = Math.sin(wf.rotY);
    const fz = Math.cos(wf.rotY);
    const rx = fz;
    const rz = -fx;
    const dBack = -(wx * fx + wz * fz); // > 0 = behind waterfall inside mountain!
    const dSide = Math.abs(wx * rx + wz * rz);
    const topY = wf.y + wf.h * 0.5;

    // Sheer rock cliff backing right behind the water sheet + high mountain massif rising +105m above crest!
    const sideEnv = Math.exp(-(dSide * dSide) / (78 * 78));
    if (dBack > -8.0 && sideEnv > 0.01) {
      const backRise = smoothstep(-8.0, 26.0, dBack);
      const deepPeak = smoothstep(10.0, 92.0, dBack) * (1.0 - smoothstep(155.0, 235.0, dBack));
      // Flanking left/right gorge walls sit +52m ABOVE the spillway lip right at dBack = 8..45m!
      const cheekWall = smoothstep(wf.w * 0.36, wf.w * 1.15, dSide) * Math.exp(-(dSide * dSide) / (68 * 68));
      const headwallTarget =
        topY * backRise +
        cheekWall * 58.0 * smoothstep(-4.0, 24.0, dBack) +
        deepPeak * (98.0 + nMacro * 38.0) * sideEnv;
      h = Math.max(h, headwallTarget);

      // Subtle carved mountain stream ravine chute feeding the waterfall crest from behind
      if (dBack > -6.0 && dBack < 44.0 && dSide < wf.w * 0.85) {
        const chuteMask = (1.0 - smoothstep(wf.w * 0.25, wf.w * 0.85, dSide)) *
          smoothstep(-6.0, 6.0, dBack) * (1.0 - smoothstep(22.0, 44.0, dBack));
        const chuteFloor = topY - 1.5 + Math.max(0, dBack) * 0.38;
        h = lerp(h, Math.min(h, chuteFloor), chuteMask * 0.85);
      }
    }
  }

  // Smoothly carve deep navigable underwater floor (-9.5m) inside both Easter-egg caves!
  const cave = getCaveTunnelInfo(x, z);
  if (cave.carve > 0.001) {
    h = lerp(h, -9.5, cave.carve);
  }

  return h;
}

export function getRiverCurrent(x, z) {
  const cave = getCaveTunnelInfo(x, z);
  if (cave.inDeepZone) {
    // Calm serene glass-mirror lagoon water inside both secret caves!
    return { x: 0, z: 0 };
  }
  const inChasm = Math.exp(-(z * z) / (190 * 190));
  const inLake = smoothstep(-220, -720, z);
  const speed = lerp(1.30 + inChasm * 1.05, 0.40, inLake);
  const heading = getRiverHeading(z);
  return { x: -Math.sin(heading) * speed, z: -Math.cos(heading) * speed };
}

/**
 * Push a 3D point outside a rotated Argonath statue's multi-zone collision envelope.
 */
function pushOutOfStatue3D(x, y, z, s, isWest, pad) {
  const cosR = Math.cos(-s.rotY);
  const sinR = Math.sin(-s.rotY);
  const dx = x - s.x;
  const dz = z - s.z;
  let lx = (dx * cosR - dz * sinR) / STATUE_SCALE;
  let lz = (dx * sinR + dz * cosR) / STATUE_SCALE;
  let ly = y / STATUE_SCALE;
  const p = pad / STATUE_SCALE;
  let hit = false;

  const pushCyl = (cx, cz, yMin, yMax, r) => {
    if (ly < yMin - p || ly > yMax + p) return;
    const vx = lx - cx;
    const vz = lz - cz;
    const d = Math.hypot(vx, vz);
    const minD = r + p;
    if (d < minD) {
      hit = true;
      if (d > 0.001) {
        lx = cx + (vx / d) * minD;
        lz = cz + (vz / d) * minD;
      } else {
        lz += minD;
      }
    }
  };

  const pushBox = (minX, maxX, minY, maxY, minZ, maxZ) => {
    const x0 = minX - p, x1 = maxX + p;
    const y0 = minY - p, y1 = maxY + p;
    const z0 = minZ - p, z1 = maxZ + p;
    if (lx > x0 && lx < x1 && ly > y0 && ly < y1 && lz > z0 && lz < z1) {
      hit = true;
      const pen = [
        { k: 'x', d: lx - x0, v: x0 },
        { k: 'x', d: x1 - lx, v: x1 },
        { k: 'y', d: y1 - ly, v: y1 },
        { k: 'z', d: lz - z0, v: z0 },
        { k: 'z', d: z1 - lz, v: z1 },
      ];
      pen.sort((a, b) => a.d - b.d);
      const best = pen[0];
      if (best.k === 'x') lx = best.v;
      else if (best.k === 'y') ly = best.v;
      else lz = best.v;
    }
  };

  if (isWest) {
    pushCyl(-1.5, 0.0, -6, 18, 15.5);
    pushCyl(1.0, 0.0, 4, 79, 12.2);
    pushCyl(8.5, 1.6, 65, 102, 5.4);
    pushCyl(-0.6, 0.2, 74, 92, 6.0);
    pushBox(-38, -2, -6, 56, -18, 16);
  } else {
    pushCyl(0.0, 0.0, -6, 20, 17.5);
    pushCyl(0.0, 0.0, 0, 79, 14.8);
    pushCyl(10.6, 1.5, 65, 102, 5.6);
    pushCyl(0.2, 0.2, 74, 94, 6.2);
    pushBox(4, 46, -6, 64, -22, 20);
  }

  if (!hit) return { x, y, z, hit: false };

  const cosW = Math.cos(s.rotY);
  const sinW = Math.sin(s.rotY);
  const mx = lx * STATUE_SCALE;
  const mz = lz * STATUE_SCALE;
  return {
    x: s.x + mx * cosW - mz * sinW,
    y: ly * STATUE_SCALE,
    z: s.z + mx * sinW + mz * cosW,
    hit: true,
  };
}

/**
 * Push a 3D point strictly outside a base-anchored fjord massif (origin at y = 0, summit at ~0.95 * scale.y).
 */
function pushOutOfBaseMassif(x, y, z, pos, scale, pad, factor = 0.88) {
  const cy = pos[1] + scale[1] * 0.42;
  const rx = scale[0] * factor + pad;
  const ry = scale[1] * 0.56 + pad;
  const rz = scale[2] * factor + pad;
  const nx = (x - pos[0]) / rx;
  const ny = (y - cy) / ry;
  const nz = (z - pos[2]) / rz;
  const distSq = nx * nx + ny * ny + nz * nz;
  if (distSq < 1.0 && distSq > 1e-6) {
    const inv = 1.0 / Math.sqrt(distSq);
    return {
      x: pos[0] + nx * inv * rx,
      y: cy + ny * inv * ry,
      z: pos[2] + nz * inv * rz,
      hit: true,
    };
  }
  return { x, y, z, hit: false };
}

/**
 * Strict, jitter-free 2-pass boat collision solver preventing hull penetration into
 * riverbanks, terrain shelves, statues, boulders, buttresses, dock, OR cave walls/altar —
 * while allowing seamless free exploration right inside BOTH secret Easter-egg caves!
 */
export function resolveBoatCollision(x, z, boatRadius = 4.6) {
  let rx = x;
  let rz = clamp(z, RIVER_BOUNDS.minZ + 12, RIVER_BOUNDS.maxZ - 12);
  let hit = false;

  for (let pass = 0; pass < 2; pass++) {
    const cave = getCaveTunnelInfo(rx, rz);
    const cx = getRiverCenterX(rz);
    const maxOffset = Math.max(22.0, getRiverHalfWidth(rz) - boatRadius - 8.0);
    const dx = rx - cx;

    if (cave.inside) {
      // Allow exiting seamlessly into the main river when near the channel; otherwise keep smoothly inside tunnel walls!
      const inMainRiver = Math.abs(dx) < maxOffset;
      if (!inMainRiver) {
        const maxR = Math.max(4.0, cave.halfWidth - boatRadius - 1.6);
        if (cave.dist > maxR && cave.dist > 0.001) {
          rx = cave.cx + ((rx - cave.cx) / cave.dist) * maxR;
          rz = cave.cz + ((rz - cave.cz) / cave.dist) * maxR;
          hit = true;
        }
      }
      // Keep boat clear of the central Númenórean altar shrine island inside The Vault of Elendil!
      if (cave.caveId === 'vault') {
        const alt = CAVE_SPECS.vault.altarIsland;
        const adx = rx - alt.x;
        const adz = rz - alt.z;
        const ad = Math.hypot(adx, adz);
        const minAd = alt.radius + boatRadius + 1.2;
        if (ad < minAd && ad > 0.001) {
          rx = alt.x + (adx / ad) * minAd;
          rz = alt.z + (adz / ad) * minAd;
          hit = true;
        }
      }
    } else if (Math.abs(dx) > maxOffset) {
      rx = cx + Math.sign(dx) * maxOffset;
      hit = true;
    }

    // Statues (full rotated waterline footprint)
    for (const [s, isWest] of [[STATUE_POSITIONS.west, true], [STATUE_POSITIONS.east, false]]) {
      const res = pushOutOfStatue3D(rx, 2.0, rz, s, isWest, boatRadius + 3.2);
      if (res.hit) { rx = res.x; rz = res.z; hit = true; }
    }

    // River boulders
    for (const b of RIVER_BOULDERS) {
      const bx = rx - b.x;
      const bz = rz - b.z;
      const dist = Math.hypot(bx, bz);
      const minDist = b.r * 1.06 + boatRadius + 1.6;
      if (dist < minDist && dist > 0.0001) {
        const push = minDist - dist;
        rx += (bx / dist) * push;
        rz += (bz / dist) * push;
        hit = true;
      }
    }

    // Base-anchored canyon buttresses (skip if inside a carved cave passage)
    if (!cave.inside) {
      for (const bs of BUTTRESS_SPECS) {
        const res = pushOutOfBaseMassif(rx, 2.0, rz, bs.pos, bs.scale, boatRadius + 2.0, 0.84);
        if (res.hit) { rx = res.x; rz = res.z; hit = true; }
      }
    }

    // Tol Brandir island
    const tb = pushOutOfBaseMassif(rx, 2.0, rz, TOL_BRANDIR_SPEC.pos, TOL_BRANDIR_SPEC.scale, boatRadius + 6.0, 0.88);
    if (tb.hit) { rx = tb.x; rz = tb.z; hit = true; }

    // Ruined Gondorian wooden quay dock at (-216, -482)
    const qc = Math.cos(-QUAY_SPEC.rotY);
    const qs = Math.sin(-QUAY_SPEC.rotY);
    const qdx = rx - QUAY_SPEC.x;
    const qdz = rz - QUAY_SPEC.z;
    const qlx = qdx * qc - qdz * qs;
    const qlz = qdx * qs + qdz * qc;
    const hx = QUAY_SPEC.halfX + boatRadius;
    const hz = QUAY_SPEC.halfZ + boatRadius;
    if (Math.abs(qlx - 10) < hx && Math.abs(qlz) < hz) {
      const px = hx - Math.abs(qlx - 10);
      const pz = hz - Math.abs(qlz);
      let nlx = qlx, nlz = qlz;
      if (px < pz) nlx = 10 + Math.sign(qlx - 10 || 1) * hx;
      else nlz = Math.sign(qlz || 1) * hz;
      const wc = Math.cos(QUAY_SPEC.rotY);
      const ws = Math.sin(QUAY_SPEC.rotY);
      rx = QUAY_SPEC.x + nlx * wc - nlz * ws;
      rz = QUAY_SPEC.z + nlx * ws + nlz * wc;
      hit = true;
    }

    // 8-point hull perimeter check against terrain heightfield (skipped deep inside cave wall perimeter)
    if (!cave.inside) {
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2;
        const px = rx + Math.cos(ang) * (boatRadius + 1.2);
        const pz = rz + Math.sin(ang) * (boatRadius + 1.2);
        const th = getTerrainHeight(px, pz);
        if (th > -0.75) {
          const push = Math.min(4.5, (th + 0.85) * 1.15);
          rx -= Math.cos(ang) * push;
          rz -= Math.sin(ang) * push;
          hit = true;
        }
      }
    }
  }

  return { x: rx, z: clamp(rz, RIVER_BOUNDS.minZ + 12, RIVER_BOUNDS.maxZ - 12), hit };
}

/**
 * Hard, non-penetrable 3D collision solver for the flyable Great Eagle.
 * Supports soaring straight through BOTH secret Easter-egg caves (below vault ceiling, inside side walls)!
 */
export function resolveEagleCollision(x, y, z, radius = 6.2) {
  let rx = clamp(x, -860, 860);
  let ry = clamp(y, 4.6, 590);
  let rz = clamp(z, -1100, 960);
  let hitGround = false;
  let hitSolid = false;

  for (let pass = 0; pass < 2; pass++) {
    const cave = getCaveTunnelInfo(rx, rz);
    const flyingInsideCave = cave.inside && ry < cave.ceilingY + 4.0;

    // 1. Both 360m Argonath Kings
    for (const [s, isWest] of [[STATUE_POSITIONS.west, true], [STATUE_POSITIONS.east, false]]) {
      const res = pushOutOfStatue3D(rx, ry, rz, s, isWest, radius + 3.5);
      if (res.hit) { rx = res.x; ry = res.y; rz = res.z; hitSolid = true; }
    }

    // 2. Sculpted canyon buttress massifs (base-anchored!)
    if (!flyingInsideCave) {
      for (const bs of BUTTRESS_SPECS) {
        const res = pushOutOfBaseMassif(rx, ry, rz, bs.pos, bs.scale, radius + 3.0, 0.84);
        if (res.hit) { rx = res.x; ry = res.y; rz = res.z; hitSolid = true; }
      }
    }

    // 3. Tol Brandir island massif
    const tb = pushOutOfBaseMassif(rx, ry, rz, TOL_BRANDIR_SPEC.pos, TOL_BRANDIR_SPEC.scale, radius + 8.0, 0.88);
    if (tb.hit) { rx = tb.x; ry = tb.y; rz = tb.z; hitSolid = true; }

    // 4. Low river boulders
    if (ry < 36) {
      for (const b of RIVER_BOULDERS) {
        const res = pushOutOfBaseMassif(rx, ry, rz, [b.x, -1.2, b.z], [b.r * 1.05, b.h * 1.05, b.r * 1.05], radius + 1.4, 0.92);
        if (res.hit) { rx = res.x; ry = Math.max(ry, res.y); rz = res.z; hitSolid = true; }
      }
    }

    // 5. East Overlook marble pavilion
    if (ry > OVERLOOK_POS.y - 6 && ry < OVERLOOK_POS.y + 26) {
      const odx = rx - OVERLOOK_POS.x;
      const odz = rz - OVERLOOK_POS.z;
      const od = Math.hypot(odx, odz);
      const minOd = 13.5 + radius;
      if (od < minOd && od > 0.001) {
        rx = OVERLOOK_POS.x + (odx / od) * minOd;
        rz = OVERLOOK_POS.z + (odz / od) * minOd;
        hitSolid = true;
      }
    }

    // 6. Cave vault walls & ceiling OR outdoor terrain floor
    if (flyingInsideCave) {
      if (cave.inDeepZone) {
        const maxR = Math.max(3.5, cave.halfWidth - radius * 0.72);
        if (cave.dist > maxR && cave.dist > 0.001) {
          rx = cave.cx + ((rx - cave.cx) / cave.dist) * maxR;
          rz = cave.cz + ((rz - cave.cz) / cave.dist) * maxR;
          hitSolid = true;
        }
        // Vaulted rock ceiling (except right beneath Vault's open skylight oculus so Eagle can dive right through!)
        if (!cave.underSkylight && ry > cave.ceilingY - 4.0) {
          ry = cave.ceilingY - 4.0;
          hitSolid = true;
        }
      }
      if (cave.caveId === 'vault' && ry < CAVE_SPECS.vault.altarIsland.height + radius * 0.6) {
        const alt = CAVE_SPECS.vault.altarIsland;
        const ad = Math.hypot(rx - alt.x, rz - alt.z);
        const minAd = alt.radius + radius * 0.7;
        if (ad < minAd && ad > 0.001) {
          rx = alt.x + ((rx - alt.x) / ad) * minAd;
          rz = alt.z + ((rz - alt.z) / ad) * minAd;
          hitSolid = true;
        }
      }
      if (ry < 4.6) {
        ry = 4.6;
        hitGround = true;
      }
    } else {
      let maxG = Math.max(0, getTerrainHeight(rx, rz));
      const offsets = [[radius, 0], [-radius, 0], [0, radius], [0, -radius]];
      for (const [ox, oz] of offsets) {
        maxG = Math.max(maxG, getTerrainHeight(rx + ox, rz + oz));
      }
      // Keep exterior high Eagle cleanly above cave outer mountain roof mounds (unless diving into open skylight!)
      if (cave.inDeepZone && !cave.underSkylight) {
        maxG = Math.max(maxG, cave.ceilingY + 28.0);
      }
      const minClearY = maxG + (maxG > 1.0 ? 7.5 : 4.6);
      if (ry < minClearY) {
        ry = minClearY;
        hitGround = true;
      }
    }
  }

  return { x: rx, y: clamp(ry, 4.6, 590), z: rz, hitGround, hitSolid };
}

/**
 * Lightweight camera anti-clipping guard supporting BOTH outdoor flight AND inside-cave exploration.
 */
export function resolveCameraCollision(pos, pad = 2.4) {
  let x = pos.x;
  let y = pos.y;
  let z = pos.z;

  const cave = getCaveTunnelInfo(x, z);
  const inCave = cave.inside && y < cave.ceilingY + 2.0;

  for (const [s, isWest] of [[STATUE_POSITIONS.west, true], [STATUE_POSITIONS.east, false]]) {
    const r = pushOutOfStatue3D(x, y, z, s, isWest, pad + 1.5);
    if (r.hit) { x = r.x; y = r.y; z = r.z; }
  }

  if (inCave) {
    if (cave.inDeepZone) {
      const maxR = Math.max(3.0, cave.halfWidth - pad);
      if (cave.dist > maxR && cave.dist > 0.001) {
        x = cave.cx + ((x - cave.cx) / cave.dist) * maxR;
        z = cave.cz + ((z - cave.cz) / cave.dist) * maxR;
      }
      if (!cave.underSkylight && y > cave.ceilingY - pad) {
        y = cave.ceilingY - pad;
      }
    }
    pos.set(x, Math.max(1.2, y), z);
    return;
  }

  for (const bs of BUTTRESS_SPECS) {
    const r = pushOutOfBaseMassif(x, y, z, bs.pos, bs.scale, pad, 0.82);
    if (r.hit) { x = r.x; y = r.y; z = r.z; }
  }
  const g = Math.max(0, getTerrainHeight(x, z));
  if (y < g + pad) y = g + pad;
  pos.set(x, Math.max(1.0, y), z);
}

export function getZoneName(z, x = 0) {
  const cave = getCaveTunnelInfo(x, z);
  if (cave.inDeepZone && cave.caveName) return cave.caveName;
  if (z > 640) return 'Upper Anduin Narrows';
  if (z > 190) return 'Northern Approach';
  if (z > -130) return 'The Gate of Kings';
  if (z > -380) return 'Southern Gorge';
  return 'Lake Nen Hithoel';
}
