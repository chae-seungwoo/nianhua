/**
 * 指尖花园 —— 轻柔风铃 / 竖琴单音与微风音效引擎 (WebAudio)
 * 开源参考：Type-Bloom (MIT) WebAudio 开花音效设计
 * 特性：默认开启、右上角可一键静音、绝不播放循环背景音乐
 */

export class GardenAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastBloomTime = 0;
    this.lastWindTime = 0;
  }

  ensureContext() {
    if (this.muted) return null;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer && this.ctx) {
        const length = this.ctx.sampleRate * 1.4;
        const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        // 柔和粉红噪声滤波，比白噪声更像拂过花瓣的微风
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99765 * b0 + white * 0.099046;
          b1 = 0.96300 * b1 + white * 0.2965164;
          b2 = 0.57000 * b2 + white * 1.0526913;
          data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.09;
        }
        this.noiseBuffer = buffer;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  unlock() {
    this.ensureContext();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted) {
      this.ensureContext();
    }
    return this.muted;
  }

  /**
   * 轻柔一声风铃 / 竖琴单音（严格 1.25 秒防抖 + 轻柔音量，绝不反复吵闹）
   */
  playBloomChime(baseFreq = 587.33) {
    const nowMs = performance.now();
    if (nowMs - this.lastBloomTime < 1250) return;
    this.lastBloomTime = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.058, now + 0.035);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.85);
    master.connect(ctx.destination);

    // 主音（清透竖琴）
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(baseFreq, now);

    // 泛音（微风铃光泽）
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(baseFreq * 2, now);
    const gain2 = ctx.createGain();
    gain2.gain.setValueAtTime(0.24, now);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 1.1);

    // 柔和第五度空气泛音
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(baseFreq * 1.498, now + 0.045);
    const gain3 = ctx.createGain();
    gain3.gain.setValueAtTime(0.0001, now);
    gain3.gain.linearRampToValueAtTime(0.14, now + 0.09);
    gain3.gain.exponentialRampToValueAtTime(0.0001, now + 1.65);

    osc1.connect(master);
    osc2.connect(gain2).connect(master);
    osc3.connect(gain3).connect(master);

    osc1.start(now);
    osc2.start(now);
    osc3.start(now + 0.04);

    osc1.stop(now + 2.15);
    osc2.stop(now + 1.25);
    osc3.stop(now + 1.75);
  }

  /**
   * 极轻的风声（花瓣飘落 / 挥手）
   */
  playSoftBreeze(intensity = 1) {
    const nowMs = performance.now();
    if (nowMs - this.lastWindTime < 280) return;
    this.lastWindTime = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(860, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(340, now + 1.15);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    const peak = Math.min(0.055, 0.032 * Math.max(0.6, intensity));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 1.3);
  }

  /**
   * 捏合摘花：清脆轻柔的双音铃
   */
  playHarvestBell() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [659.25, 987.77].forEach((freq, idx) => {
      const t = now + idx * 0.095;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.09, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.2);
    });
  }

  /**
   * 双花/成团/合照绽现：极轻柔空灵和弦（带 1.2 秒冷却防连响）
   */
  playFusionChord() {
    const nowMs = performance.now();
    if (nowMs - this.lastBloomTime < 1200) return;
    this.lastBloomTime = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.036, t + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.95);
    });
  }
}
