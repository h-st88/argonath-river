import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK_DIR = path.join(ROOT, 'work', 'textures');
const BLEND_DIR = path.join(ROOT, 'work', 'blender_maps');
const OUT_DIR = path.join(ROOT, 'public', 'textures');

fs.mkdirSync(BLEND_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

function wrap(v, n) {
  return ((v % n) + n) % n;
}
function clamp255(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Flood-fill + smooth border-similarity mask to isolate a centered museum-lit relief sculpture
 * from its flat neutral mid-grey background cleanly (without eating into pale/mid-grey interior stone!).
 */
async function buildReliefAssets(name, { size = 1024, normalStrength = 4.2, colorTol = 20, seedExtraCorners = true, bottomSolid = false } = {}) {
  const srcPath = path.join(WORK_DIR, `${name}.jpg`);
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] Missing ${srcPath}`);
    return;
  }

  const rgb = await sharp(srcPath).resize(size, size, { fit: 'cover' }).removeAlpha().raw().toBuffer();

  // Sample outer top border pixels for reference neutral background color
  let bgR = 0, bgG = 0, bgB = 0, bgN = 0;
  for (let x = 0; x < size; x += 2) {
    if (x < size * 0.16 || x > size * 0.84) {
      const i = (4 * size + x) * 3;
      bgR += rgb[i]; bgG += rgb[i + 1]; bgB += rgb[i + 2]; bgN++;
    }
  }
  bgR /= Math.max(1, bgN);
  bgG /= Math.max(1, bgN);
  bgB /= Math.max(1, bgN);

  // Precompute local gradient & local contrast variance to isolate carved texture cleanly from flat background
  const lum = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    lum[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  }
  const grad = new Float32Array(size * size);
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const gx = lum[y * size + x + 1] - lum[y * size + x - 1];
      const gy = lum[(y + 1) * size + x] - lum[(y - 1) * size + x];
      grad[y * size + x] = Math.hypot(gx, gy);
    }
  }

  // BFS flood-fill from image edges to detect connected exterior flat background ONLY
  const visited = new Uint8Array(size * size);
  const isBg = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let qHead = 0, qTail = 0;

  const pushSeed = (x, y) => {
    const idx = y * size + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    isBg[idx] = 1;
    queue[qTail++] = idx;
  };

  for (let x = 0; x < size; x++) {
    if (x < size * 0.42 || x > size * 0.58) pushSeed(x, 0);
    if (!bottomSolid) pushSeed(x, size - 1);
  }
  for (let y = 0; y < size; y++) {
    if (!bottomSolid || y < size * 0.72) {
      pushSeed(0, y);
      pushSeed(size - 1, y);
    }
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % size;
    const cy = (cur / size) | 0;
    const cR = rgb[cur * 3], cG = rgb[cur * 3 + 1], cB = rgb[cur * 3 + 2];

    for (let d = 0; d < 4; d++) {
      const nx = d === 0 ? cx - 1 : d === 1 ? cx + 1 : cx;
      const ny = d === 2 ? cy - 1 : d === 3 ? cy + 1 : cy;
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      if (bottomSolid && ny > size * 0.80) continue;
      const nIdx = ny * size + nx;
      if (visited[nIdx]) continue;

      const dBg = Math.hypot(rgb[nIdx * 3] - bgR, rgb[nIdx * 3 + 1] - bgG, rgb[nIdx * 3 + 2] - bgB);
      const dLoc = Math.hypot(rgb[nIdx * 3] - cR, rgb[nIdx * 3 + 1] - cG, rgb[nIdx * 3 + 2] - cB);
      // Solid flat studio gray (anarion/hand): strict tol + low gradient stops cleanly at every feather & knuckle!
      if (dBg < colorTol && dLoc < 10 && grad[nIdx] < 14) {
        visited[nIdx] = 1;
        isBg[nIdx] = 1;
        queue[qTail++] = nIdx;
      }
    }
  }

  // Optional clean clipping envelope for mottled-background stone relief (Isildur)
  const rawMask = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++) {
    const yn = y / size;
    for (let x = 0; x < size; x++) {
      const xn = x / size;
      const i = y * size + x;
      let fg = isBg[i] ? 0 : 255;
      if (bottomSolid) {
        // Exact sculpted silhouette clip for Isildur's peaked Numenorean helm + cheekguards + cascading royal beard
        const dx = Math.abs(xn - 0.5);
        let maxHalfW = 0.0;
        if (yn < 0.015) maxHalfW = 0.015;
        else if (yn < 0.36) maxHalfW = 0.02 + Math.pow((yn - 0.015) / 0.345, 0.74) * 0.225;
        else if (yn < 0.72) maxHalfW = 0.245 + Math.sin(((yn - 0.36) / 0.36) * Math.PI) * 0.028;
        else maxHalfW = 0.245 * (1.0 - Math.pow((yn - 0.72) / 0.28, 1.35) * 0.62);
        if (dx > maxHalfW) fg = 0;
        if (dx < maxHalfW * 0.88 && yn > 0.05 && yn < 0.96) fg = 255;
        if (yn >= 0.96) fg = 0;
      }
      rawMask[i] = fg;
    }
  }

  // Helper: guarantee exact single-channel byte buffer out of sharp (avoids sRGB 3-channel promotion!)
  const blur1Ch = async (buf, sigma) => {
    const { data, info } = await sharp(buf, { raw: { width: size, height: size, channels: 1 } })
      .toColourspace('b-w')
      .blur(sigma)
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.channels === 1) return data;
    const out = Buffer.alloc(size * size);
    for (let i = 0; i < size * size; i++) out[i] = data[i * info.channels];
    return out;
  };

  const cleanMask = await blur1Ch(rawMask, 1.6);
  const macroVol = await blur1Ch(rawMask, 24.0);
  const medLum = await blur1Ch(Buffer.from(lum.map((v) => clamp255(v))), 4.0);

  const heightBuf = Buffer.alloc(size * size);
  for (let i = 0; i < size * size; i++) {
    const m = cleanMask[i] / 255;
    if (m < 0.02) {
      heightBuf[i] = 0;
      continue;
    }
    const vol = Math.pow(macroVol[i] / 255, 0.72);
    const fine = lum[i] / 255;
    const med = medLum[i] / 255;
    // Center bright protruding carved regions rise boldly; dark etched crevices carve cleanly inward
    const h = m * (0.28 + vol * 0.34 + med * 0.24 + (fine - 0.45) * 0.26);
    heightBuf[i] = clamp255(h * 255);
  }

  // High-detail Sobel normal map + roughness derived directly from the sharp original relief
  const normalBuf = Buffer.alloc(size * size * 3);
  const roughBuf = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++) {
    const ym1 = Math.max(0, y - 1), yp1 = Math.min(size - 1, y + 1);
    const ym3 = Math.max(0, y - 3), yp3 = Math.min(size - 1, y + 3);
    for (let x = 0; x < size; x++) {
      const xm1 = Math.max(0, x - 1), xp1 = Math.min(size - 1, x + 1);
      const xm3 = Math.max(0, x - 3), xp3 = Math.min(size - 1, x + 3);

      const gx1 = (lum[y * size + xp1] - lum[y * size + xm1]) / 255;
      const gy1 = (lum[yp1 * size + x] - lum[ym1 * size + x]) / 255;
      const gx2 = (lum[y * size + xp3] - lum[y * size + xm3]) / 255;
      const gy2 = (lum[yp3 * size + x] - lum[ym3 * size + x]) / 255;

      const dx = (gx1 * 0.68 + gx2 * 0.32) * normalStrength;
      const dy = (gy1 * 0.68 + gy2 * 0.32) * normalStrength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const io = (y * size + x) * 3;
      normalBuf[io] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      normalBuf[io + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      normalBuf[io + 2] = clamp255((inv * 0.5 + 0.5) * 255);

      const hv = lum[y * size + x] / 255;
      roughBuf[y * size + x] = clamp255((0.86 + (0.5 - hv) * 0.24) * 255);
    }
  }

  // Export PNG maps for Blender python sculpting + embedding into GLB, AND WebP for direct Three.js reference
  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toFile(path.join(BLEND_DIR, `${name}_albedo.png`));
  await sharp(cleanMask, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${name}_mask.png`));
  await sharp(heightBuf, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${name}_height.png`));
  await sharp(normalBuf, { raw: { width: size, height: size, channels: 3 } })
    .png({ compressionLevel: 6 })
    .toFile(path.join(BLEND_DIR, `${name}_normal.png`));
  await sharp(roughBuf, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${name}_roughness.png`));

  // Also save compact WebP copies in public/textures/
  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 90 })
    .toFile(path.join(OUT_DIR, `${name}_albedo.webp`));
  await sharp(normalBuf, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 88 })
    .toFile(path.join(OUT_DIR, `${name}_normal.webp`));
  await sharp(roughBuf, { raw: { width: size, height: size, channels: 1 } })
    .webp({ quality: 84 })
    .toFile(path.join(OUT_DIR, `${name}_roughness.webp`));

  let fgCount = 0;
  for (let i = 0; i < size * size; i++) if (cleanMask[i] > 128) fgCount++;
  console.log(`[ok] Relief ${name}: bg=(${bgR.toFixed(0)},${bgG.toFixed(0)},${bgB.toFixed(0)}) fg=${((fgCount / (size * size)) * 100).toFixed(1)}%`);
}

async function buildTileablePBR(name, { size = 1024, strength = 3.8, baseRough = 0.85, roughRange = 0.24 } = {}) {
  const srcJpg = path.join(WORK_DIR, `${name}_albedo.jpg`);
  const srcAlt = path.join(WORK_DIR, `${name}.jpg`);
  const srcPath = fs.existsSync(srcJpg) ? srcJpg : srcAlt;
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] Missing tileable ${name}`);
    return;
  }
  const rgb = await sharp(srcPath).resize(size, size, { fit: 'cover' }).removeAlpha().raw().toBuffer();
  const h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    h[i] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
  }
  const nBuf = Buffer.alloc(size * size * 3);
  const rBuf = Buffer.alloc(size * size);
  for (let y = 0; y < size; y++) {
    const ym1 = wrap(y - 1, size), yp1 = wrap(y + 1, size);
    const ym3 = wrap(y - 3, size), yp3 = wrap(y + 3, size);
    for (let x = 0; x < size; x++) {
      const xm1 = wrap(x - 1, size), xp1 = wrap(x + 1, size);
      const xm3 = wrap(x - 3, size), xp3 = wrap(x + 3, size);
      const gx = (h[y * size + xp1] - h[y * size + xm1]) * 0.65 + (h[y * size + xp3] - h[y * size + xm3]) * 0.35;
      const gy = (h[yp1 * size + x] - h[ym1 * size + x]) * 0.65 + (h[yp3 * size + x] - h[ym3 * size + x]) * 0.35;
      const dx = gx * strength, dy = gy * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const io = (y * size + x) * 3;
      nBuf[io] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      nBuf[io + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      nBuf[io + 2] = clamp255((inv * 0.5 + 0.5) * 255);
      rBuf[y * size + x] = clamp255((baseRough + (0.5 - h[y * size + x]) * roughRange) * 255);
    }
  }

  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 88 }).toFile(path.join(OUT_DIR, `${name}_albedo.webp`));
  await sharp(nBuf, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 86 }).toFile(path.join(OUT_DIR, `${name}_normal.webp`));
  await sharp(rBuf, { raw: { width: size, height: size, channels: 1 } }).webp({ quality: 82 }).toFile(path.join(OUT_DIR, `${name}_roughness.webp`));

  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 6 }).toFile(path.join(BLEND_DIR, `${name}_albedo.png`));
  await sharp(nBuf, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 6 }).toFile(path.join(BLEND_DIR, `${name}_normal.png`));
  await sharp(rBuf, { raw: { width: size, height: size, channels: 1 } }).png().toFile(path.join(BLEND_DIR, `${name}_roughness.png`));
  console.log(`[ok] Tileable PBR: ${name}`);
}

async function main() {
  await buildReliefAssets('anarion_movie_head', { size: 1024, normalStrength: 4.8, colorTol: 12, bottomSolid: false });
  await buildReliefAssets('isildur_movie_head', { size: 1024, normalStrength: 4.8, colorTol: 12, bottomSolid: false });
  await buildReliefAssets('hand_movie_relief', { size: 1024, normalStrength: 4.5, colorTol: 12, bottomSolid: false });

  // Export Poly Haven 20m scanned marble_cliff_05 maps to WebP if available
  const phCol = path.join(BLEND_DIR, 'ph_cliff_albedo.png');
  const phNor = path.join(BLEND_DIR, 'ph_cliff_normal.png');
  const phRgh = path.join(BLEND_DIR, 'ph_cliff_rough.png');
  if (fs.existsSync(phCol)) {
    await sharp(phCol).resize(1024, 1024).webp({ quality: 88 }).toFile(path.join(OUT_DIR, 'ph_cliff_albedo.webp'));
    if (fs.existsSync(phNor)) await sharp(phNor).resize(1024, 1024).webp({ quality: 86 }).toFile(path.join(OUT_DIR, 'ph_cliff_normal.webp'));
    if (fs.existsSync(phRgh)) await sharp(phRgh).resize(1024, 1024).webp({ quality: 82 }).toFile(path.join(OUT_DIR, 'ph_cliff_rough.webp'));
    console.log('[ok] Exported Poly Haven marble_cliff_05 WebP maps');
  }
  console.log('All movie relief maps ready.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
