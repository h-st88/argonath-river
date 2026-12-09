import * as THREE from 'three';

function createCanvas(size, height = size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  return c;
}

/**
 * Soft multi-lobe volumetric mist / waterfall spray puff texture.
 */
function createMistTexture(size = 256) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    { x: 0.5, y: 0.52, r: 0.46, a: 0.36 },
    { x: 0.36, y: 0.54, r: 0.34, a: 0.28 },
    { x: 0.65, y: 0.5, r: 0.35, a: 0.28 },
    { x: 0.48, y: 0.38, r: 0.32, a: 0.24 },
    { x: 0.56, y: 0.63, r: 0.3, a: 0.2 },
    { x: 0.28, y: 0.47, r: 0.24, a: 0.16 },
    { x: 0.72, y: 0.58, r: 0.25, a: 0.16 },
  ];

  for (const p of puffs) {
    const g = ctx.createRadialGradient(
      p.x * size,
      p.y * size,
      0,
      p.x * size,
      p.y * size,
      p.r * size
    );
    g.addColorStop(0, `rgba(248, 245, 238, ${p.a})`);
    g.addColorStop(0.45, `rgba(232, 236, 238, ${p.a * 0.52})`);
    g.addColorStop(1, 'rgba(220, 228, 232, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x * size, p.y * size, p.r * size, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Luminous radial halo + subtle anamorphic flare texture for sun burst, lantern glows, and braziers.
 */
function createGlowTexture(size = 256, anamorphic = false) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;

  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.5);
  core.addColorStop(0, 'rgba(255, 250, 232, 1)');
  core.addColorStop(0.14, 'rgba(255, 234, 184, 0.85)');
  core.addColorStop(0.38, 'rgba(245, 198, 120, 0.28)');
  core.addColorStop(0.72, 'rgba(218, 168, 92, 0.06)');
  core.addColorStop(1, 'rgba(218, 168, 92, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  if (anamorphic) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1.0, 0.12);
    const streak = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.5);
    streak.addColorStop(0, 'rgba(255, 248, 224, 0.72)');
    streak.addColorStop(0.4, 'rgba(255, 218, 148, 0.22)');
    streak.addColorStop(1, 'rgba(255, 200, 120, 0)');
    ctx.fillStyle = streak;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i * Math.PI) / 6 + 0.22);
      ctx.scale(1.0, 0.055);
      const ray = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.48);
      ray.addColorStop(0, 'rgba(255, 246, 216, 0.28)');
      ray.addColorStop(0.55, 'rgba(245, 204, 130, 0.06)');
      ray.addColorStop(1, 'rgba(245, 204, 130, 0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Painted hanging vine / fern frond alpha texture for the East Overlook pavilion.
 */
function createVineTexture(width = 128, height = 384) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  ctx.strokeStyle = '#394f2d';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(width * 0.5, 0);
  ctx.bezierCurveTo(width * 0.42, height * 0.35, width * 0.58, height * 0.7, width * 0.48, height * 0.96);
  ctx.stroke();

  const leafCount = 19;
  for (let i = 0; i < leafCount; i++) {
    const t = i / (leafCount - 1);
    const y = 12 + t * (height - 28);
    const stemX = width * (0.5 + Math.sin(t * Math.PI * 2.0) * 0.05);
    const side = i % 2 === 0 ? -1 : 1;
    const scale = (1 - t * 0.48) * (0.78 + Math.sin(i * 2.1) * 0.18);
    const len = 24 * scale;
    const wid = 11 * scale;

    ctx.save();
    ctx.translate(stemX, y);
    ctx.rotate(side * (0.58 + Math.sin(i * 1.3) * 0.18));

    const grad = ctx.createLinearGradient(0, 0, side * len, len * 0.55);
    grad.addColorStop(0, '#2d4524');
    grad.addColorStop(0.55, '#4b6d33');
    grad.addColorStop(1, '#79994a');
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(side * len * 0.55, -wid * 0.65, side * len, len * 0.35);
    ctx.quadraticCurveTo(side * len * 0.45, wid * 0.85, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadTex(loader, url, { srgb = false, repeat = [1, 1], anisotropy = 8, wrap = THREE.RepeatWrapping, fallbackUrl = null } = {}) {
  return new Promise((resolve) => {
    const onOk = (tex) => {
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.wrapS = wrap;
      tex.wrapT = wrap;
      tex.repeat.set(repeat[0], repeat[1]);
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
      resolve(tex);
    };
    const onFail = () => {
      if (fallbackUrl) {
        loader.load(fallbackUrl, onOk, undefined, () => {
          const c = createCanvas(4);
          const ctx = c.getContext('2d');
          ctx.fillStyle = srgb ? '#8c8a84' : '#8080ff';
          ctx.fillRect(0, 0, 4, 4);
          const fb = new THREE.CanvasTexture(c);
          fb.wrapS = fb.wrapT = wrap;
          resolve(fb);
        });
        return;
      }
      const c = createCanvas(4);
      const ctx = c.getContext('2d');
      ctx.fillStyle = srgb ? '#8c8a84' : '#8080ff';
      ctx.fillRect(0, 0, 4, 4);
      const fb = new THREE.CanvasTexture(c);
      fb.wrapS = fb.wrapT = wrap;
      resolve(fb);
    };
    loader.load(url, onOk, undefined, onFail);
  });
}

export async function loadAllTextures(renderer) {
  const loader = new THREE.TextureLoader();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const base = './textures';

  const [
    statueAlbedo,
    statueNormal,
    statueRough,
    phCliffAlbedo,
    phCliffNormal,
    phCliffRough,
    woodAlbedo,
    woodNormal,
    woodRough,
    runeAlbedo,
    runeNormal,
    runeRough,
    runeEmissive,
    skyDawn,
    skyGlacial,
    skyStarlight,
    aquaticMap,
    aquaticNormal,
  ] = await Promise.all([
    loadTex(loader, `${base}/stone_statue_albedo.webp`, { srgb: true, repeat: [2, 4], anisotropy: maxAniso }),
    loadTex(loader, `${base}/stone_statue_normal.webp`, { repeat: [2, 4], anisotropy: maxAniso }),
    loadTex(loader, `${base}/stone_statue_roughness.webp`, { repeat: [2, 4], anisotropy: maxAniso }),

    // Real 2K drone-scanned Poly Haven marble_cliff_05 CC0 photogrammetry (fallback to cliff_rock_*)
    loadTex(loader, `${base}/ph_cliff_albedo.webp`, {
      srgb: true,
      repeat: [28, 36],
      anisotropy: maxAniso,
      fallbackUrl: `${base}/cliff_rock_albedo.webp`,
    }),
    loadTex(loader, `${base}/ph_cliff_normal.webp`, {
      repeat: [28, 36],
      anisotropy: maxAniso,
      fallbackUrl: `${base}/cliff_rock_normal.webp`,
    }),
    loadTex(loader, `${base}/ph_cliff_rough.webp`, {
      repeat: [28, 36],
      anisotropy: maxAniso,
      fallbackUrl: `${base}/cliff_rock_roughness.webp`,
    }),

    loadTex(loader, `${base}/elven_wood_albedo.webp`, { srgb: true, repeat: [2, 2], anisotropy: maxAniso }),
    loadTex(loader, `${base}/elven_wood_normal.webp`, { repeat: [2, 2], anisotropy: maxAniso }),
    loadTex(loader, `${base}/elven_wood_roughness.webp`, { repeat: [2, 2], anisotropy: maxAniso }),

    loadTex(loader, `${base}/rune_relief_albedo.webp`, { srgb: true, repeat: [2, 1], anisotropy: maxAniso }),
    loadTex(loader, `${base}/rune_relief_normal.webp`, { repeat: [2, 1], anisotropy: maxAniso }),
    loadTex(loader, `${base}/rune_relief_roughness.webp`, { repeat: [2, 1], anisotropy: maxAniso }),
    loadTex(loader, `${base}/rune_relief_emissive.webp`, { repeat: [2, 1], anisotropy: maxAniso }),

    loadTex(loader, `${base}/sky_golden_storm.webp`, { srgb: true, anisotropy: 4, wrap: THREE.ClampToEdgeWrapping }),
    loadTex(loader, `${base}/sky_glacial_day.webp`, { srgb: true, anisotropy: 4, wrap: THREE.ClampToEdgeWrapping }),
    loadTex(loader, `${base}/sky_starlight_night.webp`, { srgb: true, anisotropy: 4, wrap: THREE.ClampToEdgeWrapping }),

    loadTex(loader, `${base}/aquatic_flora_rgba.webp`, { srgb: true, anisotropy: maxAniso, wrap: THREE.ClampToEdgeWrapping }),
    loadTex(loader, `${base}/aquatic_flora_normal.webp`, { anisotropy: maxAniso, wrap: THREE.ClampToEdgeWrapping }),
  ]);

  // Clamp both S and T on panoramic skies so bilinear filtering never bleeds across opposite edges
  for (const s of [skyDawn, skyGlacial, skyStarlight]) {
    s.wrapS = THREE.ClampToEdgeWrapping;
    s.wrapT = THREE.ClampToEdgeWrapping;
  }

  return {
    statue: { map: statueAlbedo, normalMap: statueNormal, roughnessMap: statueRough },
    cliff: { map: phCliffAlbedo, normalMap: phCliffNormal, roughnessMap: phCliffRough },
    phCliff: { map: phCliffAlbedo, normalMap: phCliffNormal, roughnessMap: phCliffRough },
    wood: { map: woodAlbedo, normalMap: woodNormal, roughnessMap: woodRough },
    rune: { map: runeAlbedo, normalMap: runeNormal, roughnessMap: runeRough, emissiveMap: runeEmissive },
    skies: { dawn: skyDawn, glacial: skyGlacial, starlight: skyStarlight },
    aquaticFlora: { map: aquaticMap, normalMap: aquaticNormal },
    mist: createMistTexture(256),
    glow: createGlowTexture(256, false),
    sunFlare: createGlowTexture(512, true),
    vine: createVineTexture(128, 384),
  };
}
