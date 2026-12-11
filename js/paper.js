/**
 * 拈花 (NIAN HUA) —— 轻盈草木笔记本内页质感纸纹生成器
 * 质感克制清透：细腻平滑的日本棉纸/草木笔记内页肌理 + 极稀疏细微植物纤维微点
 */

let cachedLightTileUrl = null;
let cachedDarkTileUrl = null;
let cachedTileCanvas = null;

function createSeededRandom(seed = 2048) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildNotebookPaperTile(isDark = false) {
  const size = 320;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const img = ctx.createImageData(size, size);
  const d = img.data;
  const rand = createSeededRandom(isDark ? 9127 : 3191);

  // 极轻微的草木纸平滑细纹（告别粗糙水彩纸的沉重颗粒感）
  const coarseSize = 48;
  const coarse = new Float32Array(coarseSize * coarseSize);
  for (let i = 0; i < coarse.length; i++) {
    coarse[i] = rand();
  }

  const sampleCoarse = (x, y) => {
    const gx = (x / size) * coarseSize;
    const gy = (y / size) * coarseSize;
    const x0 = Math.floor(gx) % coarseSize;
    const y0 = Math.floor(gy) % coarseSize;
    const x1 = (x0 + 1) % coarseSize;
    const y1 = (y0 + 1) % coarseSize;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = coarse[y0 * coarseSize + x0];
    const b = coarse[y0 * coarseSize + x1];
    const c = coarse[y1 * coarseSize + x0];
    const e = coarse[y1 * coarseSize + x1];
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + e * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const gentleTooth = sampleCoarse(x, y);
      const fine = rand();
      const laidLine = Math.sin((y / size) * Math.PI * 80) * 0.5 + 0.5;
      const v = gentleTooth * 0.35 + fine * 0.52 + laidLine * 0.13;

      if (isDark) {
        const lum = Math.round(126 + (v - 0.5) * 42);
        d[idx] = lum;
        d[idx + 1] = lum;
        d[idx + 2] = Math.min(255, lum + 5);
        d[idx + 3] = 26;
      } else {
        // 轻盈细腻草木内页纸雾（极低对比、温润透亮）
        const shade = Math.round(196 + (v - 0.5) * 44);
        d[idx] = Math.min(255, shade + 6);
        d[idx + 1] = Math.min(255, shade + 2);
        d[idx + 2] = Math.max(0, shade - 5);
        d[idx + 3] = 28;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  // 极轻盈、稀疏的天然草木细纤维（像无印/Midori 草木再生笔记本内页）
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 64; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 8;
    const angle = rand() * Math.PI * 2;
    const isLight = rand() > 0.42;

    ctx.strokeStyle = isDark
      ? (isLight ? 'rgba(225, 224, 236, 0.045)' : 'rgba(10, 12, 22, 0.06)')
      : (isLight ? 'rgba(255, 254, 250, 0.22)' : 'rgba(146, 134, 114, 0.085)');
    ctx.lineWidth = 0.45 + rand() * 0.45;

    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -12 || x + ox > size + 12 || y + oy < -12 || y + oy > size + 12) continue;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(ex + ox, ey + oy);
        ctx.stroke();
      }
    }
  }

  // 稀疏天然草木纸浆微粒点（画龙点睛的笔记本内页感）
  for (let i = 0; i < 36; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.35 + rand() * 0.65;
    ctx.fillStyle = isDark ? 'rgba(228, 224, 238, 0.055)' : 'rgba(138, 126, 104, 0.11)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  return canvas;
}

export function initPaperTextureOverlay() {
  if (!cachedLightTileUrl) {
    const lightCanvas = buildNotebookPaperTile(false);
    cachedTileCanvas = lightCanvas;
    cachedLightTileUrl = lightCanvas.toDataURL('image/png');
  }
  if (!cachedDarkTileUrl) {
    const darkCanvas = buildNotebookPaperTile(true);
    cachedDarkTileUrl = darkCanvas.toDataURL('image/png');
  }

  document.documentElement.style.setProperty('--paper-tile-light', `url("${cachedLightTileUrl}")`);
  document.documentElement.style.setProperty('--paper-tile-dark', `url("${cachedDarkTileUrl}")`);
}

export function getPaperTileCanvas() {
  if (!cachedTileCanvas) {
    initPaperTextureOverlay();
  }
  return cachedTileCanvas;
}
