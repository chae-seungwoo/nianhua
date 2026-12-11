/**
 * 拈花 (NIAN HUA) —— 60fps 真实逐瓣绽放 & 俯视/正视双视角摄影渲染引擎
 *
 * 彻底重塑的「从花蕊旁一片片真实展开」原理（告别虚幻重影花！）：
 * 1. 俯视图（viewAngle = 'top'）：
 *    从真实微距高清花图中提取「清晰无虚影的 4 层同心花瓣轮（花蕊心 → 内瓣轮 → 中瓣轮 → 外瓣轮）」
 *    以及从花瓣纹理中裁取的真实单瓣贴图，0→5 指时围绕同一个花心由内向外一片片清晰舒展：
 *    - 0 指：紧含丝绒花苞 / 紧闭花心
 *    - 1 指：紧贴花蕊旁最内层花瓣微微松开舒展
 *    - 2 指：内层与次内层花瓣对称向外舒开
 *    - 3 指：中层大瓣环绕花心舒展开来，露出细腻花蕊
 *    - 4 指：外层花瓣舒展丰盈，近乎满盛
 *    - 5 指：所有花瓣完全展开，呈现完整高清俯视盛放！
 * 2. 正视图（viewAngle = 'front'）：
 *    全程保持与未开花花苞一致的「正面平视 / 立姿视角」（底部花萼与花茎稳固承托）：
 *    - 0 指：立姿紧含花苞（带绿色花萼与细茎）
 *    - 1 指：花苞顶端花瓣微微张开一条丝绒缝隙
 *    - 2 指：左右内层对称花瓣从花萼支点向外优雅翻展（±16°）
 *    - 3 指：中层丰盈花瓣向两侧舒展（±28°），正视杯口隐现暖金花蕊
 *    - 4 指：外层褶皱花瓣向外大弧度舒展（±40°），后瓣优雅托起
 *    - 5 指：盛开后的正视图全貌——宽大饱满的立体杯状盛放花冠稳立于青绿花萼之上！
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function easeOutQuart(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 4);
}

function easeInOutSine(t) {
  const x = clamp(t, 0, 1);
  return -(Math.cos(Math.PI * x) - 1) / 2;
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

let lightShadowSprite = null;
let darkShadowSprite = null;

function getShadowSprite(isNight) {
  if (isNight && darkShadowSprite) return darkShadowSprite;
  if (!isNight && lightShadowSprite) return lightShadowSprite;

  const s = 180;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s * 0.48);
  if (isNight) {
    g.addColorStop(0, 'rgba(4, 6, 16, 0.48)');
    g.addColorStop(0.55, 'rgba(6, 8, 20, 0.22)');
    g.addColorStop(1, 'rgba(6, 8, 20, 0)');
  } else {
    g.addColorStop(0, 'rgba(112, 94, 84, 0.14)');
    g.addColorStop(0.55, 'rgba(118, 100, 90, 0.05)');
    g.addColorStop(1, 'rgba(118, 100, 90, 0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);

  if (isNight) darkShadowSprite = c;
  else lightShadowSprite = c;
  return c;
}

class SpecimenAssetStore {
  constructor() {
    this.rawImages = new Map();
    this.processedCache = new Map();
    this.preloadQueue = [];
    this.preloading = false;
  }

  loadImage(src) {
    if (!src) return Promise.resolve(null);
    if (this.rawImages.has(src)) return this.rawImages.get(src);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    this.rawImages.set(src, p);
    return p;
  }

  matteWhiteBackground(img, options = {}) {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);

    const imgData = ctx.getImageData(0, 0, size, size);
    const data = imgData.data;
    const total = size * size;
    const bgMask = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    const isSeedWhite = (idx) => {
      const p = idx * 4;
      const r = data[p], g = data[p + 1], b = data[p + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      return min > 232 && (max - min) < 18;
    };

    for (let x = 0; x < size; x++) {
      const top = x;
      const bot = (size - 1) * size + x;
      if (isSeedWhite(top)) { bgMask[top] = 1; queue[qTail++] = top; }
      if (isSeedWhite(bot)) { bgMask[bot] = 1; queue[qTail++] = bot; }
    }
    for (let y = 1; y < size - 1; y++) {
      const left = y * size;
      const right = y * size + (size - 1);
      if (isSeedWhite(left)) { bgMask[left] = 1; queue[qTail++] = left; }
      if (isSeedWhite(right)) { bgMask[right] = 1; queue[qTail++] = right; }
    }

    while (qHead < qTail) {
      const cur = queue[qHead++];
      const x = cur % size;
      const y = (cur - x) / size;
      if (x > 0 && bgMask[cur - 1] === 0 && isSeedWhite(cur - 1)) { bgMask[cur - 1] = 1; queue[qTail++] = cur - 1; }
      if (x < size - 1 && bgMask[cur + 1] === 0 && isSeedWhite(cur + 1)) { bgMask[cur + 1] = 1; queue[qTail++] = cur + 1; }
      if (y > 0 && bgMask[cur - size] === 0 && isSeedWhite(cur - size)) { bgMask[cur - size] = 1; queue[qTail++] = cur - size; }
      if (y < size - 1 && bgMask[cur + size] === 0 && isSeedWhite(cur + size)) { bgMask[cur + size] = 1; queue[qTail++] = cur + size; }
    }

    const grade = options.grade;
    const bottomFade = Boolean(options.bottomFade);

    for (let y = 0; y < size; y++) {
      const yNorm = y / size;
      const stemFade = bottomFade && yNorm > 0.89 ? clamp((0.99 - yNorm) / 0.10, 0, 1) : 1;

      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const p = idx * 4;
        if (bgMask[idx] === 1) {
          data[p + 3] = 0;
          continue;
        }

        let nearBg = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= size) continue;
          const rowOff = ny * size;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= size) continue;
            if (bgMask[rowOff + nx] === 1) nearBg++;
          }
        }

        let r = data[p], g = data[p + 1], b = data[p + 2];
        let alpha = 255;

        if (nearBg > 0) {
          const distFromWhite = Math.hypot(255 - r, 255 - g, 255 - b);
          const edgeAlpha = clamp((distFromWhite - 12) / 52, 0, 1);
          const blendWeight = Math.min(1, nearBg / 6.5);
          alpha = Math.round(255 * (1 - blendWeight + blendWeight * edgeAlpha));
          if (alpha > 8 && alpha < 248) {
            const aNorm = Math.max(0.18, alpha / 255);
            r = clamp(Math.round((r - 255 * (1 - aNorm)) / aNorm), 0, 255);
            g = clamp(Math.round((g - 255 * (1 - aNorm)) / aNorm), 0, 255);
            b = clamp(Math.round((b - 255 * (1 - aNorm)) / aNorm), 0, 255);
          }
        }

        if (grade && alpha > 0) {
          if (grade.type === 'tint') {
            const luma = r * 0.299 + g * 0.587 + b * 0.114;
            const lAdj = clamp((luma - 128) * (grade.contrast || 1) + 128 + (grade.lift || 0), 0, 255);
            r = clamp(Math.round(lAdj * grade.r * 0.82 + r * 0.18), 0, 255);
            g = clamp(Math.round(lAdj * grade.g * 0.82 + g * 0.18), 0, 255);
            b = clamp(Math.round(lAdj * grade.b * 0.82 + b * 0.18), 0, 255);
          } else if (grade.type === 'hueShift') {
            const [h, s, l] = rgbToHsl(r, g, b);
            const nh = (h + (grade.hueDeg || 0) / 360 + 1) % 1;
            const ns = clamp(s * (grade.satMul || 1), 0, 1);
            const [nr, ng, nb] = hslToRgb(nh, ns, l);
            const wb = grade.warmBoost || 0;
            r = clamp(nr + wb, 0, 255);
            g = clamp(ng + Math.round(wb * 0.35), 0, 255);
            b = clamp(nb - Math.round(wb * 0.4), 0, 255);
          }
        }

        data[p] = r;
        data[p + 1] = g;
        data[p + 2] = b;
        data[p + 3] = Math.round(alpha * stemFade);
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  /**
   * 清晰无虚影的同心花瓣圈切片（只使用极细 3% 柔边，保留真实花瓣清晰边缘）
   */
  createCrispConcentricDisc(sourceCanvas, radiusFrac) {
    const size = sourceCanvas.width;
    const half = size / 2;
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, 0);

    const mask = document.createElement('canvas');
    mask.width = size;
    mask.height = size;
    const mctx = mask.getContext('2d');
    const rOuter = half * radiusFrac;
    const rInner = Math.max(0, rOuter - size * 0.045);
    const grad = mctx.createRadialGradient(half, half, rInner, half, half, rOuter);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.fillStyle = grad;
    mctx.fillRect(0, 0, size, size);

    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    return out;
  }

  /**
   * 从真实高清花图中裁取一片「完整丰满、无弧形截边」的摄影级单枚花瓣贴图
   */
  extractSingleRealPetal(sourceCanvas, sampleAngle = -Math.PI / 2) {
    const size = sourceCanvas.width;
    const half = size / 2;
    const pw = 200;
    const ph = 240;
    const out = document.createElement('canvas');
    out.width = pw;
    out.height = ph;
    const ctx = out.getContext('2d');

    ctx.save();
    // 柔美自然的花瓣轮廓（带微微波浪顶边，避免生硬几何圆弧）
    ctx.beginPath();
    ctx.moveTo(pw * 0.5, ph * 0.96);
    ctx.bezierCurveTo(pw * 0.16, ph * 0.78, pw * 0.04, ph * 0.34, pw * 0.24, ph * 0.10);
    ctx.quadraticCurveTo(pw * 0.38, ph * 0.02, pw * 0.5, ph * 0.06);
    ctx.quadraticCurveTo(pw * 0.62, ph * 0.02, pw * 0.76, ph * 0.10);
    ctx.bezierCurveTo(pw * 0.96, ph * 0.34, pw * 0.84, ph * 0.78, pw * 0.5, ph * 0.96);
    ctx.closePath();
    ctx.clip();

    // 放大 1.32 倍从花朵饱满的中内层花瓣区采样，保证整片花瓣 100% 充满真实丝绒纹理无空边！
    ctx.save();
    ctx.translate(pw * 0.5, ph * 0.92);
    ctx.rotate(-sampleAngle - Math.PI / 2);
    const drawS = size * 1.32;
    ctx.drawImage(sourceCanvas, -drawS / 2, -drawS / 2, drawS, drawS);
    ctx.restore();

    // 柔和花瓣基部杯影与顶端丝光
    const shade = ctx.createLinearGradient(0, ph, 0, 0);
    shade.addColorStop(0, 'rgba(66, 38, 46, 0.26)');
    shade.addColorStop(0.32, 'rgba(66, 38, 46, 0.04)');
    shade.addColorStop(0.86, 'rgba(255, 252, 248, 0.06)');
    shade.addColorStop(1, 'rgba(255, 255, 255, 0.18)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, pw, ph);

    ctx.restore();
    return out;
  }

  /**
   * 鸢尾与正视图左右花瓣清晰分瓣
   */
  createFrontWing(sourceCanvas, side) {
    const size = sourceCanvas.width;
    const out = document.createElement('canvas');
    out.width = size;
    out.height = size;
    const ctx = out.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, 0);

    const mask = document.createElement('canvas');
    mask.width = size;
    mask.height = size;
    const mctx = mask.getContext('2d');
    const grad = side === 'left'
      ? mctx.createLinearGradient(0, 0, size * 0.55, 0)
      : mctx.createLinearGradient(size, 0, size * 0.45, 0);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.74, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.fillStyle = grad;
    mctx.fillRect(0, 0, size, size * 0.68);

    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    return out;
  }

  getSpecimen(flowerConfig) {
    const key = flowerConfig.id;
    if (this.processedCache.has(key)) {
      return this.processedCache.get(key);
    }

    const entry = {
      ready: false,
      bud: null,
      full: null,
      coreHeart: null,
      midDisc: null,
      realPetals: [],   // 4 枚从真实花图不同角度采样的清晰单瓣贴图（供 1→4 指逐瓣真实舒展！）
      frontLeft: null,
      frontRight: null,
    };
    this.processedCache.set(key, entry);

    Promise.all([
      this.loadImage(flowerConfig.budSrc),
      this.loadImage(flowerConfig.bloomSrc),
    ]).then(([budImg, bloomImg]) => {
      if (bloomImg) {
        const full = this.matteWhiteBackground(bloomImg, {
          grade: flowerConfig.grade,
          bottomFade: flowerConfig.bottomFade,
        });
        entry.full = full;
        entry.coreHeart = this.createCrispConcentricDisc(full, 0.36);
        entry.midDisc = this.createCrispConcentricDisc(full, 0.68);
        // 采样 4 枚不同丝绒纹理方向的真实单瓣
        entry.realPetals = [
          this.extractSingleRealPetal(full, -Math.PI * 0.5),
          this.extractSingleRealPetal(full, 0.1),
          this.extractSingleRealPetal(full, Math.PI * 0.55),
          this.extractSingleRealPetal(full, -Math.PI * 0.95),
        ];
        entry.frontLeft = this.createFrontWing(full, 'left');
        entry.frontRight = this.createFrontWing(full, 'right');
      }
      if (budImg) {
        entry.bud = this.matteWhiteBackground(budImg, {
          grade: flowerConfig.grade,
          bottomFade: flowerConfig.bottomFade,
        });
      }
      entry.ready = Boolean(entry.full);
    });

    return entry;
  }

  preloadStaggered(flowers) {
    if (!flowers || flowers.length === 0) return;
    this.getSpecimen(flowers[0]);
    this.preloadQueue = flowers.slice(1);
    if (this.preloading) return;
    this.preloading = true;

    const pump = () => {
      if (this.preloadQueue.length === 0) {
        this.preloading = false;
        return;
      }
      const next = this.preloadQueue.shift();
      this.getSpecimen(next);
      setTimeout(pump, 200);
    };
    setTimeout(pump, 320);
  }
}

export const specimenStore = new SpecimenAssetStore();

/**
 * 60fps 摄影级花朵实例（支持俯视图 'top' 与正视图 'front' 双视角逐瓣展开）
 */
export class FlowerBloom {
  constructor(flowerConfig, x, y, options = {}) {
    this.config = flowerConfig;
    this.x = x;
    this.y = y;
    this.targetX = x;
    this.targetY = y;

    this.sizeScale = options.sizeScale ?? 1.0;
    this.baseRotation = options.rotation ?? ((Math.random() - 0.5) * 0.14);
    this.spawnDelay = options.delay ?? 0;

    this.state = options.startClosed ? 'bud' : 'blooming';
    this.openness = options.initialOpenness ?? (options.startClosed ? 0.0 : 0.05);
    this.targetOpenness = options.startClosed ? 0.0 : 1.0;
    this.manualControl = false;

    this.tiltX = 0;
    this.tiltY = 0;
    this.targetTiltX = 0;
    this.targetTiltY = 0;

    this.alpha = options.startAlpha ?? 0.01;
    this.targetAlpha = 1;
    this.time = Math.random() * 12;
    this.seed = Math.random() * 100;

    specimenStore.getSpecimen(flowerConfig);
  }

  setSpecies(flowerConfig) {
    this.config = flowerConfig;
    specimenStore.getSpecimen(flowerConfig);
    this.manualControl = false;
    this.state = 'blooming';
    this.openness = 0.04;
    this.targetOpenness = 1.0;
  }

  triggerBloom() {
    this.manualControl = false;
    this.state = 'blooming';
    this.targetOpenness = 1.0;
  }

  triggerClose() {
    this.manualControl = false;
    this.state = 'closing';
    this.targetOpenness = 0.0;
  }

  setManualOpenness(value) {
    this.manualControl = true;
    this.targetOpenness = clamp(value, 0.0, 1.0);
    this.state = this.targetOpenness > 0.7 ? 'open' : this.targetOpenness < 0.12 ? 'bud' : 'blooming';
  }

  setTargetPosition(x, y) {
    this.targetX = x;
    this.targetY = y;
  }

  setTilt(degX, degY) {
    this.targetTiltX = clamp(degX, -10, 10);
    this.targetTiltY = clamp(degY, -10, 10);
  }

  update(dt) {
    this.time += dt;
    if (this.spawnDelay > 0) {
      this.spawnDelay = Math.max(0, this.spawnDelay - dt);
      return;
    }

    const follow = 1 - Math.exp(-dt * 10.5);
    this.x += (this.targetX - this.x) * follow;
    this.y += (this.targetY - this.y) * follow;

    const tiltLerp = 1 - Math.exp(-dt * 8.0);
    this.tiltX += (this.targetTiltX - this.tiltX) * tiltLerp;
    this.tiltY += (this.targetTiltY - this.tiltY) * tiltLerp;

    this.alpha += (this.targetAlpha - this.alpha) * (1 - Math.exp(-dt * 7.5));

    if (this.manualControl) {
      this.openness += (this.targetOpenness - this.openness) * (1 - Math.exp(-dt * 10));
    } else if (this.state === 'blooming') {
      const speed = 1 / Math.max(1.1, this.config.bloomDuration);
      this.openness = Math.min(1, this.openness + dt * speed);
      if (this.openness >= 0.998) {
        this.openness = 1;
        this.state = 'open';
      }
    } else if (this.state === 'closing') {
      const speed = 1 / Math.max(0.5, this.config.closeDuration);
      this.openness = Math.max(0, this.openness - dt * speed);
      if (this.openness <= 0.005) {
        this.openness = 0;
        this.state = 'bud';
      }
    }
  }

  /**
   * 绘制入口：viewAngle 支持 'top'（俯视盛放）与 'front'（正视立姿盛放）
   */
  draw(ctx, globalScale = 1, isNight = false, viewAngle = 'top') {
    if (this.spawnDelay > 0 || this.alpha <= 0.01) return;

    const asset = specimenStore.getSpecimen(this.config);
    if (!asset.ready) return;

    const breath = 1 + 0.014 * Math.sin(this.time * 1.35 + this.seed);
    const finalSize = this.config.baseSize * this.sizeScale * globalScale * breath;

    const radX = (this.tiltX * Math.PI) / 180;
    const radY = (this.tiltY * Math.PI) / 180;
    const perspX = Math.cos(radX * 1.25);
    const perspY = Math.cos(radY * 1.25);
    const px = Math.sin(radX) * 12;
    const py = Math.sin(radY) * 12;

    const p = this.manualControl ? easeInOutSine(this.openness) : easeOutQuart(this.openness);

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.globalAlpha = this.alpha;

    // 柔和纸面接触投影
    const shadow = getShadowSprite(isNight);
    const shSize = finalSize * (0.64 + p * 0.34);
    ctx.drawImage(shadow, -shSize / 2, -shSize / 2 + finalSize * 0.06, shSize, shSize);

    ctx.scale(perspX, perspY);
    const gentleRot = viewAngle === 'front'
      ? Math.sin(this.time * 0.7 + this.seed) * 0.012
      : this.baseRotation + Math.sin(this.time * 0.7 + this.seed) * 0.014;
    ctx.rotate(gentleRot);

    if (viewAngle === 'front' || this.config.morphMode === 'iris') {
      this.drawFrontElevationBloom(ctx, asset, finalSize, p, px, py);
    } else {
      this.drawTopViewPetalByPetal(ctx, asset, finalSize, p, px, py);
    }

    ctx.restore();
  }

  /**
   * 【俯视图】围绕同一个花蕊心，由内而外一片片清晰展开真实摄影花瓣（0→5 指，绝无虚幻重影！）
   */
  drawTopViewPetalByPetal(ctx, asset, size, p, px, py) {
    // 5 指满开快路径：直接输出 100% 锐利盛放全图
    if (p >= 0.96) {
      ctx.drawImage(asset.full, -size / 2 + px * 0.35, -size / 2 + py * 0.35, size, size);
      return;
    }

    const petals = asset.realPetals || [];

    // 1. 外层 8 片真实单瓣（在 3 指→5 指之间围绕花心一片片错落展开，从花蕊根部往外推开）
    if (p > 0.38 && petals.length > 0) {
      const outerCount = 8;
      for (let i = 0; i < outerCount; i++) {
        // 每片外瓣按错落黄金序依次展开
        const order = ((i * 3) % outerCount) / outerCount;
        const local = easeOutQuart(clamp((p - (0.38 + order * 0.28)) / 0.32, 0, 1));
        if (local <= 0.02) continue;

        const angle = (Math.PI * 2 * i) / outerCount + 0.22;
        const pImg = petals[i % petals.length];
        const pw = size * 0.34 * (0.68 + 0.36 * local);
        const ph = size * 0.44 * (0.48 + 0.56 * local);
        const radialDist = size * (0.04 + 0.09 * local);

        ctx.save();
        ctx.translate(px * 0.2, py * 0.2);
        ctx.rotate(angle);
        // 花瓣基部牢牢锚在花心，随展开向外伸展舒开（绝不漂浮在旁边！）
        ctx.drawImage(pImg, -pw / 2, -ph - radialDist + ph * 0.14, pw, ph);
        ctx.restore();
      }
    }

    // 2. 中层 6 片真实单瓣（在 1 指→3.5 指之间紧贴花蕊旁一片片依次张开！）
    if (p > 0.08 && petals.length > 0) {
      const innerCount = 6;
      for (let i = 0; i < innerCount; i++) {
        // 1 指开 2 片、2 指开 4 片、3 指 6 片全齐舒展！
        const order = ((i * 5) % innerCount) / innerCount;
        const start = 0.06 + order * 0.34;
        const local = easeOutQuart(clamp((p - start) / 0.26, 0, 1));
        if (local <= 0.02) continue;

        const angle = (Math.PI * 2 * i) / innerCount - Math.PI * 0.5;
        const pImg = petals[(i + 1) % petals.length];
        const pw = size * 0.30 * (0.62 + 0.40 * local);
        const ph = size * 0.36 * (0.45 + 0.58 * local);
        const radialDist = size * (0.02 + 0.06 * local);

        ctx.save();
        ctx.translate(px * 0.48, py * 0.48);
        ctx.rotate(angle);
        ctx.drawImage(pImg, -pw / 2, -ph - radialDist + ph * 0.18, pw, ph);
        ctx.restore();
      }
    }

    // 3. 俯视图纯正俯视花心（始终使用俯视花蕊芯，绝不露侧视绿茎！）
    ctx.save();
    ctx.translate(px * 0.72, py * 0.72);
    const cs = size * (0.44 + 0.50 * p);
    ctx.drawImage(p > 0.48 ? asset.midDisc : asset.coreHeart, -cs / 2, -cs / 2, cs, cs);
    ctx.restore();

    // 4. 4→5 指之间平滑过渡到完整高清全图
    if (p > 0.72) {
      const fullBlend = clamp((p - 0.72) / 0.24, 0, 1);
      ctx.save();
      ctx.globalAlpha *= fullBlend;
      const fs = size * (0.94 + 0.06 * fullBlend);
      ctx.drawImage(asset.full, -fs / 2 + px * 0.35, -fs / 2 + py * 0.35, fs, fs);
      ctx.restore();
    }
  }

  /**
   * 【正视图】全程保持「立姿正视视角」（底部青绿花萼承托），
   * 0 指紧含立姿花苞 → 1/2/3/4/5 指两侧与后方真实摄影花瓣从花萼支点层层向外舒展盛开！
   */
  drawFrontElevationBloom(ctx, asset, size, p, px, py) {
    // 鸢尾本身即正视图摄影：左右翼瓣随 0→5 指顺滑向外大弧度张开
    if (this.config.morphMode === 'iris' && asset.frontLeft && asset.frontRight) {
      const spread = easeOutQuart(p);
      const pivotY = size * 0.15;

      if (spread > 0.04) {
        // 第一对内侧舒展翼（1→3 指展开）
        const innerSpread = easeOutQuart(clamp(p / 0.65, 0, 1));
        ctx.save();
        ctx.translate(px * 0.25, py * 0.25 + pivotY);
        ctx.rotate(-innerSpread * 0.30);
        ctx.drawImage(asset.frontLeft, -size / 2 - innerSpread * size * 0.04, -size / 2 - pivotY, size, size);
        ctx.restore();

        ctx.save();
        ctx.translate(px * 0.25, py * 0.25 + pivotY);
        ctx.rotate(innerSpread * 0.30);
        ctx.drawImage(asset.frontRight, -size / 2 + innerSpread * size * 0.04, -size / 2 - pivotY, size, size);
        ctx.restore();

        // 第二对外侧垂瓣（3→5 指优雅外翻）
        const outerSpread = easeOutQuart(clamp((p - 0.32) / 0.68, 0, 1));
        if (outerSpread > 0.02) {
          ctx.save();
          ctx.translate(px * 0.15, py * 0.15 + pivotY);
          ctx.rotate(-outerSpread * 0.62);
          ctx.scale(0.92 + outerSpread * 0.14, 0.94 + outerSpread * 0.08);
          ctx.drawImage(asset.frontLeft, -size / 2 - outerSpread * size * 0.07, -size / 2 - pivotY, size, size);
          ctx.restore();

          ctx.save();
          ctx.translate(px * 0.15, py * 0.15 + pivotY);
          ctx.rotate(outerSpread * 0.62);
          ctx.scale(0.92 + outerSpread * 0.14, 0.94 + outerSpread * 0.08);
          ctx.drawImage(asset.frontRight, -size / 2 + outerSpread * size * 0.07, -size / 2 - pivotY, size, size);
          ctx.restore();
        }
      }

      ctx.save();
      ctx.translate(px * 0.55, py * 0.55);
      ctx.scale(0.76 + 0.26 * spread, 0.88 + 0.14 * spread);
      ctx.drawImage(asset.full, -size / 2, -size / 2, size, size);
      ctx.restore();
      return;
    }

    // 牡丹 / 山茶 / 玫瑰 / 绣球 的「盛开后正视图」：
    // 以立姿花萼为中心支点（pivotY = +size * 0.20），花瓣一瓣接一瓣左右与上方优雅扇形盛开！
    const petals = asset.realPetals || [];
    const hingeY = size * 0.20;

    // 1. 优雅柔绿细茎与托萼（让无花苞图的品种在正视图同样亭亭玉立）
    if (!asset.bud) {
      ctx.save();
      const stemGrad = ctx.createLinearGradient(0, hingeY - 12, 0, size * 0.48);
      stemGrad.addColorStop(0, '#7c9472');
      stemGrad.addColorStop(0.78, '#8fa684');
      stemGrad.addColorStop(1, 'rgba(143, 166, 132, 0)');
      ctx.strokeStyle = stemGrad;
      ctx.lineWidth = Math.max(4, size * 0.022);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, hingeY - 6);
      ctx.quadraticCurveTo(3, size * 0.34, 0, size * 0.48);
      ctx.stroke();

      // 两片轻巧花萼托片
      ctx.fillStyle = '#7e9774';
      [-0.55, 0.55].forEach((ang) => {
        ctx.save();
        ctx.translate(0, hingeY);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.ellipse(0, -size * 0.06, size * 0.045, size * 0.09, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
      ctx.restore();
    }

    // 2. 后排高瓣（从 1 指起即开始从花苞后方清晰舒展托起，立体层次鲜明）
    if (p > 0.12 && petals.length > 0) {
      const backPairs = [
        { ang: -0.24, start: 0.12, scaleW: 0.36, scaleH: 0.44, idx: 0 },
        { ang: 0.24, start: 0.16, scaleW: 0.36, scaleH: 0.44, idx: 1 },
        { ang: 0.0, start: 0.28, scaleW: 0.40, scaleH: 0.47, idx: 2 },
      ];
      for (const bp of backPairs) {
        const local = easeOutQuart(clamp((p - bp.start) / 0.34, 0, 1));
        if (local <= 0.02) continue;
        const pw = size * bp.scaleW * (0.68 + 0.38 * local);
        const ph = size * bp.scaleH * (0.56 + 0.50 * local);
        ctx.save();
        ctx.translate(px * 0.22, py * 0.22 + hingeY);
        ctx.rotate(bp.ang * (0.4 + 0.9 * local));
        ctx.drawImage(petals[bp.idx % petals.length], -pw / 2, -ph - size * 0.02 * local, pw, ph);
        ctx.restore();
      }
    }

    // 3. 左右外展花瓣（保持优雅上仰杯弧，绝不翻到花萼下方露出人工裁剪弧边！）
    if (p > 0.04 && petals.length > 0) {
      const sidePairs = [
        { dir: -1, maxAng: 0.30, start: 0.03, w: 0.34, h: 0.40, idx: 1 },
        { dir: 1, maxAng: 0.30, start: 0.07, w: 0.34, h: 0.40, idx: 2 },
        { dir: -1, maxAng: 0.54, start: 0.22, w: 0.36, h: 0.42, idx: 0 },
        { dir: 1, maxAng: 0.54, start: 0.27, w: 0.36, h: 0.42, idx: 3 },
        { dir: -1, maxAng: 0.72, start: 0.46, w: 0.35, h: 0.40, idx: 2 },
        { dir: 1, maxAng: 0.72, start: 0.52, w: 0.35, h: 0.40, idx: 1 },
      ];

      for (const sp of sidePairs) {
        const local = easeOutQuart(clamp((p - sp.start) / 0.34, 0, 1));
        if (local <= 0.02) continue;

        const pw = size * sp.w * (0.62 + 0.38 * local);
        const ph = size * sp.h * (0.58 + 0.42 * local);
        ctx.save();
        ctx.translate(px * 0.35, py * 0.35 + hingeY - size * 0.04);
        ctx.rotate(sp.dir * sp.maxAng * local);
        ctx.drawImage(petals[sp.idx % petals.length], -pw / 2, -ph, pw, ph);
        ctx.restore();
      }
    }

    // 4. 正视杯口盛放花冠（直接采用真实天然褶皱外瓣的透视俯仰压扁，轮廓 100% 真实自然无几何切边！）
    if (p > 0.26) {
      const cupVis = clamp((p - 0.26) / 0.52, 0, 1);
      ctx.save();
      ctx.translate(px * 0.48, py * 0.48 - size * 0.07);
      ctx.scale(1.02, 0.58 + 0.08 * cupVis);
      ctx.globalAlpha *= cupVis * 0.96;
      const hs = size * (0.58 + 0.42 * cupVis);
      ctx.drawImage(p > 0.55 ? asset.full : asset.midDisc, -hs / 2, -hs / 2, hs, hs);
      ctx.restore();
    }

    // 5. 前景正视花萼与承托瓣（0 指完整紧含立姿花苞；随 1→5 指柔和外扩并微微让出杯口，保持立姿连贯性）
    ctx.save();
    ctx.translate(px * 0.62, py * 0.62 + size * 0.04);
    if (asset.bud) {
      const budOpacity = clamp(1 - (p - 0.52) / 0.68, 0.48, 1);
      ctx.globalAlpha *= budOpacity;
      const sx = 0.64 + 0.28 * p;
      const sy = 0.66 - 0.06 * p;
      ctx.scale(sx, sy);
      ctx.drawImage(asset.bud, -size / 2, -size / 2, size, size);
    } else {
      const sx = 0.50 + 0.28 * p;
      const sy = 0.54 + 0.08 * p;
      ctx.scale(sx, sy);
      ctx.drawImage(asset.coreHeart, -size / 2, -size / 2, size, size);
    }
    ctx.restore();
  }
}
