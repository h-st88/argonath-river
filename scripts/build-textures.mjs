import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK_DIR = path.join(ROOT, 'work', 'textures');
const OUT_DIR = path.join(ROOT, 'public', 'textures');

fs.mkdirSync(OUT_DIR, { recursive: true });

function wrap(v, size) {
  return ((v % size) + size) % size;
}

/**
 * Make a square RGB buffer seamlessly tileable using half-offset diamond cross-blend
 * so there are zero hard UV seam lines across large cliff or statue faces.
 */
function makeSeamlessRGB(src, w, h) {
  const out = Buffer.alloc(w * h * 3);
  const hw = w >> 1;
  const hh = h >> 1;

  for (let y = 0; y < h; y++) {
    // Cosine bell weight peaking at center (0.5), 0 at borders (0 and 1)
    const wy = 0.5 - 0.5 * Math.cos((2 * Math.PI * y) / h);
    const sy = (y + hh) % h;
    for (let x = 0; x < w; x++) {
      const wx = 0.5 - 0.5 * Math.cos((2 * Math.PI * x) / w);
      const sx = (x + hw) % w;

      const wA = wx * wy;
      const wB = (1 - wx) * (1 - wy);
      const wC = wx * (1 - wy);
      const wD = (1 - wx) * wy;
      const sum = wA + wB + wC + wD || 1;

      const iA = (y * w + x) * 3;
      const iB = (sy * w + sx) * 3;
      const iC = (sy * w + x) * 3;
      const iD = (y * w + sx) * 3;
      const io = iA;

      for (let c = 0; c < 3; c++) {
        // Use sharper power-weighted blend in center to preserve crisp texture sharpness
        const pA = wA * wA;
        const pB = wB * wB;
        const pC = wC * wC;
        const pD = wD * wD;
        const pSum = pA + pB + pC + pD || sum;
        const val =
          (src[iA + c] * pA +
            src[iB + c] * pB +
            src[iC + c] * pC +
            src[iD + c] * pD) /
          pSum;
        out[io + c] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }
  return out;
}

/**
 * Derive a Sobel multi-scale tangent-space normal map + roughness map from RGB albedo.
 */
function deriveNormalAndRoughness(rgb, w, h, strength = 2.6, baseRough = 0.78, roughRange = 0.22) {
  const height = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    height[i] = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  const normalBuf = Buffer.alloc(w * h * 3);
  const roughBuf = Buffer.alloc(w * h);

  for (let y = 0; y < h; y++) {
    const ym1 = wrap(y - 1, h);
    const yp1 = wrap(y + 1, h);
    const ym3 = wrap(y - 3, h);
    const yp3 = wrap(y + 3, h);
    for (let x = 0; x < w; x++) {
      const xm1 = wrap(x - 1, w);
      const xp1 = wrap(x + 1, w);
      const xm3 = wrap(x - 3, w);
      const xp3 = wrap(x + 3, w);

      // Fine Sobel
      const gx1 =
        -height[ym1 * w + xm1] -
        2 * height[y * w + xm1] -
        height[yp1 * w + xm1] +
        height[ym1 * w + xp1] +
        2 * height[y * w + xp1] +
        height[yp1 * w + xp1];
      const gy1 =
        -height[ym1 * w + xm1] -
        2 * height[ym1 * w + x] -
        height[ym1 * w + xp1] +
        height[yp1 * w + xm1] +
        2 * height[yp1 * w + x] +
        height[yp1 * w + xp1];

      // Broad relief Sobel
      const gx2 =
        -height[ym3 * w + xm3] -
        2 * height[y * w + xm3] -
        height[yp3 * w + xm3] +
        height[ym3 * w + xp3] +
        2 * height[y * w + xp3] +
        height[yp3 * w + xp3];
      const gy2 =
        -height[ym3 * w + xm3] -
        2 * height[ym3 * w + x] -
        height[ym3 * w + xp3] +
        height[yp3 * w + xm3] +
        2 * height[yp3 * w + x] +
        height[yp3 * w + xp3];

      const dx = (gx1 * 0.65 + gx2 * 0.35) * strength;
      const dy = (gy1 * 0.65 + gy2 * 0.35) * strength;
      const nz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + nz * nz);

      const io = (y * w + x) * 3;
      normalBuf[io] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normalBuf[io + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normalBuf[io + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);

      const hv = height[y * w + x];
      const rough = Math.max(0.15, Math.min(0.98, baseRough + (0.5 - hv) * roughRange));
      roughBuf[y * w + x] = Math.round(rough * 255);
    }
  }
  return { normalBuf, roughBuf };
}

async function processPBRTexture(name, { size = 1024, strength = 2.8, baseRough = 0.82, roughRange = 0.24, seamless = true, runeMask = false } = {}) {
  const srcPathPng = path.join(WORK_DIR, `${name}_albedo.png`);
  const srcPathJpg = path.join(WORK_DIR, `${name}_albedo.jpg`);
  const srcPath = fs.existsSync(srcPathPng) ? srcPathPng : srcPathJpg;
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] Missing ${srcPath}`);
    return;
  }
  const raw = await sharp(srcPath)
    .resize(size, size, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const rgb = seamless ? makeSeamlessRGB(raw, size, size) : raw;

  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 88 })
    .toFile(path.join(OUT_DIR, `${name}_albedo.webp`));

  const { normalBuf, roughBuf } = deriveNormalAndRoughness(rgb, size, size, strength, baseRough, roughRange);

  await sharp(normalBuf, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 86 })
    .toFile(path.join(OUT_DIR, `${name}_normal.webp`));

  await sharp(roughBuf, { raw: { width: size, height: size, channels: 1 } })
    .webp({ quality: 82 })
    .toFile(path.join(OUT_DIR, `${name}_roughness.webp`));

  if (runeMask) {
    // Extract deeply incised dark rune & star grooves inside the central ornamental frieze band (y = 33%..67%)
    const mask = Buffer.alloc(size * size);
    for (let y = 0; y < size; y++) {
      const yn = y / size;
      const inBand = yn > 0.42 && yn < 0.58;
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (!inBand) {
          mask[i] = 0;
          continue;
        }
        const lum = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
        const glow = Math.max(0, Math.min(1, (0.48 - lum) / 0.24));
        const edgeFade = Math.min(1, Math.min((yn - 0.42) / 0.02, (0.58 - yn) / 0.02));
        mask[i] = Math.round(glow * glow * edgeFade * 255);
      }
    }
    await sharp(mask, { raw: { width: size, height: size, channels: 1 } })
      .blur(0.9)
      .webp({ quality: 86 })
      .toFile(path.join(OUT_DIR, `${name}_emissive.webp`));
  }

  console.log(`[ok] Processed PBR set: ${name} (${size}x${size})`);
}

async function processSkyTexture(name, width = 2048, height = 1024) {
  const srcPathPng = path.join(WORK_DIR, `${name}.png`);
  const srcPathJpg = path.join(WORK_DIR, `${name}.jpg`);
  const srcPath = fs.existsSync(srcPathPng) ? srcPathPng : srcPathJpg;
  if (!fs.existsSync(srcPath)) {
    console.warn(`[skip] Missing ${srcPath}`);
    return;
  }
  // Make horizontally seamless by mirroring edge strip softly for panoramic 360 sky dome
  const raw = await sharp(srcPath)
    .resize(width, height, { fit: 'cover' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const blendW = Math.floor(width * 0.08);
  const out = Buffer.from(raw);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < blendW; x++) {
      const t = 0.5 - 0.5 * Math.cos((Math.PI * x) / blendW);
      const lx = x;
      const rx = width - 1 - x;
      const li = (y * width + lx) * 3;
      const ri = (y * width + rx) * 3;
      for (let c = 0; c < 3; c++) {
        const avg = (raw[li + c] + raw[ri + c]) * 0.5;
        out[li + c] = Math.round(avg * (1 - t) + raw[li + c] * t);
        out[ri + c] = Math.round(avg * (1 - t) + raw[ri + c] * t);
      }
    }
  }

  await sharp(out, { raw: { width, height, channels: 3 } })
    .webp({ quality: 90 })
    .toFile(path.join(OUT_DIR, `${name}.webp`));

  console.log(`[ok] Processed sky panorama: ${name} (${width}x${height})`);
}

async function main() {
  await processPBRTexture('stone_statue', { size: 1024, strength: 3.1, baseRough: 0.82, roughRange: 0.25, seamless: false });
  await processPBRTexture('cliff_rock', { size: 1024, strength: 4.5, baseRough: 0.88, roughRange: 0.24, seamless: false });
  await processPBRTexture('elven_wood', { size: 1024, strength: 2.3, baseRough: 0.56, roughRange: 0.28, seamless: false });
  await processPBRTexture('rune_relief', { size: 1024, strength: 3.8, baseRough: 0.78, roughRange: 0.26, seamless: false, runeMask: true });

  await processSkyTexture('sky_golden_storm', 2048, 1024);
  await processSkyTexture('sky_glacial_day', 2048, 1024);
  await processSkyTexture('sky_starlight_night', 2048, 1024);
  console.log('Done building textures into public/textures/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
