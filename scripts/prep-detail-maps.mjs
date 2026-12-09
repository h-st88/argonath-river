import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '..');
const ARTIFACT_DIR = '/Users/harisson/.gemini/antigravity/brain/e76a5ae4-3d79-44e3-9886-24ca6a40d8fc';
const WORK_DIR = path.join(ROOT, 'work', 'textures');
const BLEND_DIR = path.join(ROOT, 'work', 'blender_maps');
const OUT_DIR = path.join(ROOT, 'public', 'textures');

fs.mkdirSync(WORK_DIR, { recursive: true });
fs.mkdirSync(BLEND_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

function clamp255(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function findLatestArtifact(prefix) {
  if (!fs.existsSync(ARTIFACT_DIR)) return null;
  const matches = fs
    .readdirSync(ARTIFACT_DIR)
    .filter((f) => f.startsWith(prefix) && /\.(jpe?g|png|webp)$/i.test(f))
    .map((f) => {
      const full = path.join(ARTIFACT_DIR, f);
      return { full, mtime: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
  return matches.length > 0 ? matches[0].full : null;
}

async function generateNormalFromLuminance(rgb, w, h, strength = 3.2, tileable = true) {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    lum[i] = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
  }
  const out = Buffer.alloc(w * h * 3);
  const idx = (x, y) => {
    const xx = tileable ? ((x % w) + w) % w : Math.max(0, Math.min(w - 1, x));
    const yy = tileable ? ((y % h) + h) % h : Math.max(0, Math.min(h - 1, y));
    return yy * w + xx;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = lum[idx(x - 1, y - 1)];
      const t  = lum[idx(x,     y - 1)];
      const tr = lum[idx(x + 1, y - 1)];
      const l  = lum[idx(x - 1, y)];
      const r  = lum[idx(x + 1, y)];
      const bl = lum[idx(x - 1, y + 1)];
      const b  = lum[idx(x,     y + 1)];
      const br = lum[idx(x + 1, y + 1)];
      const dx = ((tr + 2 * r + br) - (tl + 2 * l + bl)) * strength;
      const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const o = (y * w + x) * 3;
      out[o]     = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      out[o + 1] = clamp255((dy * inv * 0.5 + 0.5) * 255);
      out[o + 2] = clamp255((inv * 0.5 + 0.5) * 255);
    }
  }
  return out;
}

/**
 * Make an isolated botanical photo on pure black (#000000) into a clean defringed RGBA alpha cutout
 * with dilated edge color (prevents dark black halos under bilinear filtering & mipmaps!).
 */
async function buildBotanicalCutout(prefix, outName, { size = 1024, lowThresh = 14, highThresh = 46, normalStrength = 2.6 } = {}) {
  const src = findLatestArtifact(prefix) || path.join(WORK_DIR, `${outName}.jpg`);
  if (!src || !fs.existsSync(src)) {
    console.warn(`[skip] Missing botanical source for ${prefix}`);
    return false;
  }
  fs.copyFileSync(src, path.join(WORK_DIR, `${outName}.jpg`));

  const rgb = await sharp(src).resize(size, size, { fit: 'cover' }).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(size * size * 4);
  const alphaArr = new Uint8Array(size * size);

  for (let i = 0; i < size * size; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const mx = Math.max(r, g, b);
    const sat = mx - Math.min(r, g, b);
    // Boost detection for rich dark pine needles & woody stems while rejecting compressed black JPEG noise
    const score = mx + sat * 0.55;
    let a = 0;
    if (score > lowThresh) {
      const t = Math.min(1, (score - lowThresh) / Math.max(1, highThresh - lowThresh));
      a = clamp255(t * t * (3 - 2 * t) * 255);
    }
    alphaArr[i] = a;
    rgba[i * 4] = r;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = b;
    rgba[i * 4 + 3] = a;
  }

  // Soft 6-pass RGB edge dilation into transparent pixels so mipmaps never turn needle fringes black!
  let curR = new Uint8Array(size * size);
  let curG = new Uint8Array(size * size);
  let curB = new Uint8Array(size * size);
  let valid = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) {
    if (alphaArr[i] > 110) {
      curR[i] = rgba[i * 4];
      curG[i] = rgba[i * 4 + 1];
      curB[i] = rgba[i * 4 + 2];
      valid[i] = 1;
    }
  }
  for (let pass = 0; pass < 7; pass++) {
    const nextR = Uint8Array.from(curR);
    const nextG = Uint8Array.from(curG);
    const nextB = Uint8Array.from(curB);
    const nextV = Uint8Array.from(valid);
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        if (valid[i]) continue;
        let sr = 0, sg = 0, sb = 0, cn = 0;
        const nbs = [i - 1, i + 1, i - size, i + size];
        for (const n of nbs) {
          if (valid[n]) { sr += curR[n]; sg += curG[n]; sb += curB[n]; cn++; }
        }
        if (cn > 0) {
          nextR[i] = (sr / cn) | 0;
          nextG[i] = (sg / cn) | 0;
          nextB[i] = (sb / cn) | 0;
          nextV[i] = 1;
        }
      }
    }
    curR = nextR; curG = nextG; curB = nextB; valid = nextV;
  }
  for (let i = 0; i < size * size; i++) {
    if (alphaArr[i] <= 110 && valid[i]) {
      rgba[i * 4] = curR[i];
      rgba[i * 4 + 1] = curG[i];
      rgba[i * 4 + 2] = curB[i];
    } else if (!valid[i]) {
      rgba[i * 4] = 44;
      rgba[i * 4 + 1] = 66;
      rgba[i * 4 + 2] = 36;
    }
  }

  const normBuf = await generateNormalFromLuminance(rgb, size, size, normalStrength, false);

  await sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${outName}_rgba.png`));
  await sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
    .webp({ quality: 90, alphaQuality: 96 })
    .toFile(path.join(OUT_DIR, `${outName}_rgba.webp`));
  await sharp(normBuf, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${outName}_normal.png`));
  await sharp(normBuf, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 88 })
    .toFile(path.join(OUT_DIR, `${outName}_normal.webp`));

  let fgCount = 0;
  for (let i = 0; i < alphaArr.length; i++) if (alphaArr[i] > 128) fgCount++;
  console.log(`[ok] Botanical cutout ${outName}: fg=${((fgCount / alphaArr.length) * 100).toFixed(1)}%`);
  return true;
}

async function buildPbrMaterialSet(prefix, outName, { size = 1024, normalStrength = 3.8, roughBase = 0.86, roughVar = 0.14 } = {}) {
  const src = findLatestArtifact(prefix) || path.join(WORK_DIR, `${outName}.jpg`);
  if (!src || !fs.existsSync(src)) {
    console.warn(`[skip] Missing PBR source for ${prefix}`);
    return false;
  }
  fs.copyFileSync(src, path.join(WORK_DIR, `${outName}.jpg`));

  const rgb = await sharp(src).resize(size, size, { fit: 'cover' }).removeAlpha().raw().toBuffer();
  const normBuf = await generateNormalFromLuminance(rgb, size, size, normalStrength, true);
  const roughBuf = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) {
    const l = (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]) / 255;
    const rv = clamp255((roughBase + (0.5 - l) * roughVar) * 255);
    roughBuf[i * 3] = rv;
    roughBuf[i * 3 + 1] = rv;
    roughBuf[i * 3 + 2] = rv;
  }

  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${outName}_albedo.png`));
  await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 90 })
    .toFile(path.join(OUT_DIR, `${outName}_albedo.webp`));

  await sharp(normBuf, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${outName}_normal.png`));
  await sharp(normBuf, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 90 })
    .toFile(path.join(OUT_DIR, `${outName}_normal.webp`));

  await sharp(roughBuf, { raw: { width: size, height: size, channels: 3 } })
    .png()
    .toFile(path.join(BLEND_DIR, `${outName}_roughness.png`));
  await sharp(roughBuf, { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality: 86 })
    .toFile(path.join(OUT_DIR, `${outName}_roughness.webp`));

  console.log(`[ok] PBR set ${outName} (${size}x${size})`);
  return true;
}

async function main() {
  await buildPbrMaterialSet('eagle_plumage_albedo', 'eagle_plumage', {
    size: 1024,
    normalStrength: 3.4,
    roughBase: 0.78,
    roughVar: 0.22,
  });
  await buildPbrMaterialSet('granite_detail_albedo', 'granite_detail', {
    size: 1024,
    normalStrength: 4.6,
    roughBase: 0.89,
    roughVar: 0.16,
  });
  await buildBotanicalCutout('pine_branch_card', 'pine_branch', {
    size: 1024,
    lowThresh: 18,
    highThresh: 54,
    normalStrength: 2.8,
  });
  await buildBotanicalCutout('fern_frond_card', 'fern_frond', {
    size: 1024,
    lowThresh: 16,
    highThresh: 50,
    normalStrength: 2.6,
  });
  await buildBotanicalCutout('grass_tuft_card', 'grass_tuft', {
    size: 1024,
    lowThresh: 14,
    highThresh: 48,
    normalStrength: 2.5,
  });
  await buildBotanicalCutout('cliff_vine_card', 'cliff_vine', {
    size: 1024,
    lowThresh: 14,
    highThresh: 48,
    normalStrength: 2.6,
  });
  await buildPbrMaterialSet('landroval_plumage_albedo', 'landroval_plumage', {
    size: 1024,
    normalStrength: 4.2,
    roughBase: 0.74,
    roughVar: 0.24,
  });
  await buildBotanicalCutout('aquatic_flora_atlas', 'aquatic_flora', {
    size: 1024,
    lowThresh: 14,
    highThresh: 44,
    normalStrength: 2.8,
  });
  console.log('Detail maps complete.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
