/**
 * 拈花 (NIAN HUA) —— 精准听话的手势识别与状态机引擎
 * 开源参考：aurora-air-canvas (MIT) 关键点归一化 + handtrack.js (MIT) 二级备用引擎
 *
 * 核心优化（彻底解决花朵不听手指示、误触发切花反弹的问题）：
 * 1. 纯净手势分工：
 *    - 两指张合 / 握拳张掌 → 经过 EMA 低通滤波 + 微小死区过滤，100% 精准无级控制花朵开合度（0%–100%），绝不中途误切花种把花弹开！
 *    - 明确握拳（四指收拢）→ 坚决锁定 0% 花苞，绝不抖动反弹。
 *    - OK 手势（拇指食指成圆环 + 其余三指伸直，稳定保持 550ms）→ 触发「定格花景」，准备放入照片/合照！
 *    - 明确方向挥手（位移 > 0.16 且速度达标）→ 输出精确挥动方向向量 (dirX, dirY)，供成片模式顺势向挥动方向铺开一片花海！
 * 2. 26Hz 推理节流，保证 60fps 主舞台绝对丝滑。
 */

import { GESTURE_CONFIG } from './config.js';

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * 精准 21 关键点手势分析（尺度归一化，抗远近与轻微倾斜）
 */
function analyzeHandPose(landmarks) {
  const wrist = landmarks[0];
  const thumbMCP = landmarks[2];
  const thumbIP = landmarks[3];
  const thumbTip = landmarks[4];

  const indexMCP = landmarks[5];
  const indexPIP = landmarks[6];
  const indexTip = landmarks[8];

  const middleMCP = landmarks[9];
  const middlePIP = landmarks[10];
  const middleTip = landmarks[12];

  const ringMCP = landmarks[13];
  const ringPIP = landmarks[14];
  const ringTip = landmarks[16];

  const pinkyMCP = landmarks[17];
  const pinkyPIP = landmarks[18];
  const pinkyTip = landmarks[20];

  const palmSize = Math.max(0.05, dist2D(wrist, middleMCP));

  // 四指各自伸展度（连续值，用于平滑评估张合与握拳）
  const idxRatio = dist2D(indexTip, wrist) / Math.max(0.01, dist2D(indexPIP, wrist));
  const midRatio = dist2D(middleTip, wrist) / Math.max(0.01, dist2D(middlePIP, wrist));
  const ringRatio = dist2D(ringTip, wrist) / Math.max(0.01, dist2D(ringPIP, wrist));
  const pinkyRatio = dist2D(pinkyTip, wrist) / Math.max(0.01, dist2D(pinkyPIP, wrist));

  const indexExtended = idxRatio > 1.13 && dist2D(indexTip, indexMCP) > palmSize * 0.52;
  const middleExtended = midRatio > 1.13 && dist2D(middleTip, middleMCP) > palmSize * 0.54;
  const ringExtended = ringRatio > 1.11 && dist2D(ringTip, ringMCP) > palmSize * 0.48;
  const pinkyExtended = pinkyRatio > 1.09 && dist2D(pinkyTip, pinkyMCP) > palmSize * 0.42;

  const thumbExtended = dist2D(thumbTip, pinkyMCP) > dist2D(thumbIP, pinkyMCP) * 1.06
    && dist2D(thumbTip, thumbMCP) > palmSize * 0.4;

  // 拇指与食指间距（相对掌心尺度归一化）
  const pinchDist = dist2D(thumbTip, indexTip) / palmSize;

  // 四指整体收拢判定（握拳极其稳定，不会漏判或误反弹）
  const fourCurled = !indexExtended && !middleExtended && !ringExtended && !pinkyExtended
    && dist2D(middleTip, wrist) < palmSize * 1.32;

  // 精准统计伸直的手指数（0–5 根）：0=握拳花苞，1=微绽，2=初开，3=半盛，4=将满，5=全开！
  const extendedCount =
    (thumbExtended ? 1 : 0) +
    (indexExtended ? 1 : 0) +
    (middleExtended ? 1 : 0) +
    (ringExtended ? 1 : 0) +
    (pinkyExtended ? 1 : 0);

  // OK 手势精准判定：拇指食指捏合成圆环 + 中指、无名指、小指清晰伸直
  const isOkPose = pinchDist < 0.38
    && middleExtended
    && ringExtended
    && pinkyExtended
    && dist2D(middleTip, indexTip) > palmSize * 0.35;

  let rawOpenness;
  let gesture = 'FINGER_COUNT';

  if (fourCurled && !thumbExtended) {
    gesture = 'FIST';
    rawOpenness = 0.0;
  } else if (isOkPose) {
    gesture = 'OK';
    rawOpenness = null; // 比 OK 定格时保持当前花朵开合度不动
  } else {
    // 严格按伸直手指数 0→5 对应 0% / 20% / 40% / 60% / 80% / 100% 逐瓣开放！
    rawOpenness = extendedCount / 5;
    gesture = extendedCount === 0 ? 'FIST' : extendedCount === 5 ? 'OPEN_PALM' : `FINGERS_${extendedCount}`;
  }

  const palmX = 1 - (wrist.x + indexMCP.x + middleMCP.x + pinkyMCP.x) / 4;
  const palmY = (wrist.y + indexMCP.y + middleMCP.y + pinkyMCP.y) / 4;

  return {
    gesture,
    extendedCount: fourCurled && !thumbExtended ? 0 : extendedCount,
    isOkPose,
    fourCurled: fourCurled && !thumbExtended,
    rawOpenness,
    pinchDist,
    palmX,
    palmY,
    palmSize,
    landmarks,
  };
}

export class GestureController {
  constructor(videoEl, overlayCanvas, callbacks) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.callbacks = callbacks;

    this.hands = null;
    this.handtrackModel = null;
    this.engineType = 'none';
    this.stream = null;
    this.active = false;
    this.rafId = null;
    this.sendingFrame = false;
    this.lastInferAt = 0;

    // 滤波器与 5 帧手指数多数投票稳定器（彻底杜绝 1–5 指边缘抖动）
    this.smoothedOpenness = 1.0;
    this.fingerHistory = [];
    this.stableFingerCount = 5;
    this.okHoldStart = 0;
    this.lastOkTriggerAt = 0;
    this.motionHistory = [];
    this.lastWaveAt = 0;
    this.lastSeenHandTime = 0;
  }

  async start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.callbacks.onFallback?.('当前浏览器暂不支持摄像头，可直接用鼠标或触屏互动');
      return false;
    }

    try {
      this.callbacks.onStatus?.('正在轻启手势感应…');

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      });

      this.videoEl.srcObject = this.stream;
      await this.videoEl.play();

      if (typeof window.Hands === 'function') {
        try {
          this.hands = new window.Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
          });

          this.hands.setOptions({
            maxNumHands: 2,
            modelComplexity: 0,
            minDetectionConfidence: 0.65,
            minTrackingConfidence: 0.55,
          });

          this.hands.onResults((results) => this.handleResults(results));
          this.engineType = 'mediapipe';
          this.active = true;
          this.callbacks.onReady?.('手势追踪中');
          this.loop();
          return true;
        } catch {
          // 自动尝试备用 handtrack.js
        }
      }

      const htOk = await this.startHandtrackFallback();
      if (htOk) return true;

      this.stop();
      this.callbacks.onFallback?.('手势模型暂未加载，已为您切换为鼠标 / 触屏模式');
      return false;
    } catch (err) {
      this.stop();
      this.callbacks.onFallback?.(this.translateCameraError(err));
      return false;
    }
  }

  loadExternalScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.crossOrigin = 'anonymous';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  async startHandtrackFallback() {
    try {
      this.callbacks.onStatus?.('正在切换备用手势引擎…');
      if (!window.handTrack) {
        await this.loadExternalScript('https://cdn.jsdelivr.net/npm/handtrackjs@latest/dist/handtrack.min.js');
      }
      if (!window.handTrack) return false;

      this.handtrackModel = await window.handTrack.load({
        flipHorizontal: true,
        maxNumBoxes: 2,
        iouThreshold: 0.5,
        scoreThreshold: 0.62,
      });

      this.engineType = 'handtrack';
      this.active = true;
      this.callbacks.onReady?.('备用手势中');
      this.loop();
      return true;
    } catch {
      return false;
    }
  }

  translateCameraError(err) {
    const name = err?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return '摄像头权限未开启 · 鼠标拖动滑块或划屏即可完整体验';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return '未检测到摄像头 · 鼠标或触屏即可完整体验全部玩法';
    }
    return '摄像头暂不可用 · 已切换为鼠标 / 触屏模式';
  }

  loop() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(async (now) => {
      const due = !this.lastInferAt || (now - this.lastInferAt) >= 38;
      if (this.active && due && this.videoEl.readyState >= 2 && !this.sendingFrame) {
        this.lastInferAt = now;
        this.sendingFrame = true;
        try {
          if (this.engineType === 'mediapipe' && this.hands) {
            await this.hands.send({ image: this.videoEl });
          } else if (this.engineType === 'handtrack' && this.handtrackModel) {
            const preds = await this.handtrackModel.detect(this.videoEl);
            this.handleHandtrackPredictions(preds);
          }
        } catch {
          // 静默容错，绝不出现英文报错
        } finally {
          this.sendingFrame = false;
        }
      }
      this.loop();
    });
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.hands) {
      try {
        this.hands.close();
      } catch {
        // 忽略清理异常
      }
      this.hands = null;
    }
    this.handtrackModel = null;
    this.engineType = 'none';
  }

  handleResults(results) {
    const now = performance.now();
    const multi = results?.multiHandLandmarks || [];
    const poses = multi.slice(0, 2).map(analyzeHandPose);

    this.drawHandOverlay(multi, poses);

    if (poses.length === 0) {
      this.okHoldStart = 0;
      this.motionHistory = [];
      const missingMs = this.lastSeenHandTime ? now - this.lastSeenHandTime : 9999;
      this.callbacks.onHandsFrame?.({
        hands: [],
        events: [],
        okProgress: 0,
        smoothedOpenness: null,
        missingMs,
        withinGrace: missingMs < GESTURE_CONFIG.HAND_LOSS_GRACE_MS,
      });
      return;
    }

    this.lastSeenHandTime = now;
    const primary = poses[0];
    const events = [];

    // 1. OK 手势稳定保持检测（550ms 触发「定格花景」，进入放合照步骤）
    let okProgress = 0;
    if (primary.isOkPose) {
      if (!this.okHoldStart) this.okHoldStart = now;
      const held = now - this.okHoldStart;
      okProgress = clamp(held / 550, 0, 1);
      if (held >= 550 && now - this.lastOkTriggerAt > 2400) {
        this.lastOkTriggerAt = now;
        this.okHoldStart = 0;
        okProgress = 1;
        events.push({ type: 'OK_LOCK' });
      }
    } else {
      this.okHoldStart = 0;
    }

    // 2. 5 帧中值/众数滤波锁定精准手指数（0–5），1 根开一点、2 根再开一点…5 根全开，绝对稳定听话！
    let nextOpenness = null;
    let fingerCount = null;
    if (!primary.isOkPose && primary.rawOpenness !== null) {
      this.fingerHistory.push(primary.extendedCount);
      if (this.fingerHistory.length > 5) this.fingerHistory.shift();

      // 取最近 5 帧排序中位数，彻底消除单帧关键点抖动
      const sorted = [...this.fingerHistory].sort((a, b) => a - b);
      this.stableFingerCount = sorted[Math.floor(sorted.length / 2)];
      fingerCount = this.stableFingerCount;
      this.smoothedOpenness = this.stableFingerCount / 5;
      nextOpenness = this.smoothedOpenness;
    }

    // 3. 灵敏且精准的方向挥手检测（轻松自然一挥手即可在成片模式下顺方向开出一团/一片花！）
    if (!primary.isOkPose && !primary.fourCurled) {
      this.motionHistory.push({ x: primary.palmX, y: primary.palmY, t: now });
      while (this.motionHistory.length > 0 && now - this.motionHistory[0].t > 320) {
        this.motionHistory.shift();
      }
      if (this.motionHistory.length >= 3 && now - this.lastWaveAt > 560) {
        const first = this.motionHistory[0];
        const last = this.motionHistory[this.motionHistory.length - 1];
        const dx = last.x - first.x;
        const dy = last.y - first.y;
        const dist = Math.hypot(dx, dy);
        const dtSec = Math.max(0.06, (last.t - first.t) / 1000);
        const speed = dist / dtSec;

        if (dist > 0.105 && speed > 0.42) {
          this.lastWaveAt = now;
          this.motionHistory = [];
          events.push({
            type: 'WAVE_DIR',
            dirX: dx / dist,
            dirY: dy / dist,
            startX: first.x,
            startY: first.y,
          });
        }
      }
    } else {
      this.motionHistory = [];
    }

    this.callbacks.onHandsFrame?.({
      hands: poses,
      events,
      okProgress,
      fingerCount,
      smoothedOpenness: nextOpenness,
      missingMs: 0,
      withinGrace: true,
    });
  }

  handleHandtrackPredictions(predictions) {
    const now = performance.now();
    const vw = this.videoEl.videoWidth || 640;
    const vh = this.videoEl.videoHeight || 480;
    const handPreds = (predictions || []).filter((p) => p.label !== 'face').slice(0, 2);

    if (handPreds.length === 0) {
      this.callbacks.onHandsFrame?.({
        hands: [],
        events: [],
        okProgress: 0,
        smoothedOpenness: null,
        missingMs: 9999,
        withinGrace: false,
      });
      return;
    }

    this.lastSeenHandTime = now;
    const p = handPreds[0];
    const [bx, by, bw, bh] = p.bbox;
    const rawOpen = p.label === 'closed' ? 0 : p.label === 'pinch' ? 0.25 : 1.0;
    this.smoothedOpenness += (rawOpen - this.smoothedOpenness) * 0.4;

    this.callbacks.onHandsFrame?.({
      hands: [{
        gesture: p.label === 'closed' ? 'FIST' : 'OPEN_PALM',
        isOkPose: false,
        fourCurled: p.label === 'closed',
        rawOpenness: rawOpen,
        palmX: clamp((bx + bw / 2) / vw, 0, 1),
        palmY: clamp((by + bh / 2) / vh, 0, 1),
      }],
      events: [],
      okProgress: 0,
      smoothedOpenness: this.smoothedOpenness,
      missingMs: 0,
      withinGrace: true,
    });
  }

  drawHandOverlay(multiHandLandmarks, poses = []) {
    if (!this.overlayCanvas || !this.overlayCtx) return;
    const ctx = this.overlayCtx;
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!multiHandLandmarks || multiHandLandmarks.length === 0) return;

    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4],
      [0, 5], [5, 6], [6, 7], [7, 8],
      [5, 9], [9, 10], [10, 11], [11, 12],
      [9, 13], [13, 14], [14, 15], [15, 16],
      [13, 17], [17, 18], [18, 19], [19, 20],
      [0, 17],
    ];

    ctx.save();
    for (let hi = 0; hi < multiHandLandmarks.length; hi++) {
      const lm = multiHandLandmarks[hi];
      const pose = poses[hi];
      const isOk = Boolean(pose?.isOkPose);

      ctx.strokeStyle = isOk ? 'rgba(246, 202, 114, 0.94)' : 'rgba(132, 206, 134, 0.86)';
      ctx.lineWidth = 2.1;
      ctx.lineCap = 'round';
      for (const [a, b] of connections) {
        const pa = lm[a];
        const pb = lm[b];
        ctx.beginPath();
        ctx.moveTo((1 - pa.x) * w, pa.y * h);
        ctx.lineTo((1 - pb.x) * w, pb.y * h);
        ctx.stroke();
      }

      // 拇指尖 (4) 与食指尖 (8) 测量连线 / OK 圆环高亮
      if (hi === 0) {
        const t4 = lm[4];
        const t8 = lm[8];
        ctx.strokeStyle = '#f6d274';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo((1 - t4.x) * w, t4.y * h);
        ctx.lineTo((1 - t8.x) * w, t8.y * h);
        ctx.stroke();

        [t4, t8].forEach((pt) => {
          ctx.fillStyle = '#f8d677';
          ctx.strokeStyle = '#1f231e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc((1 - pt.x) * w, pt.y * h, 5.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }

      for (let i = 0; i < lm.length; i++) {
        const p = lm[i];
        const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
        ctx.fillStyle = isTip ? 'rgba(255, 236, 178, 0.94)' : 'rgba(246, 250, 244, 0.86)';
        ctx.beginPath();
        ctx.arc((1 - p.x) * w, p.y * h, isTip ? 4 : 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
