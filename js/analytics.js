/**
 * 拈花 (NIAN HUA) —— 作品集用量统计与分享链接编解码模块
 *
 * 后端接入指南（零侵入 1 行开启）：
 * 将下方 ANALYTICS_CONFIG.endpoint 改为你的后端统计接口（如 Vercel / Cloudflare Worker / Express / Supabase），
 * 前端会自动通过 navigator.sendBeacon / fetch 上报标准 JSON 事件，方便你在后台统计总访客、种花数、收藏数与分享数。
 *
 * 标准上报格式 (POST application/json):
 * {
 *   "siteId": "nianhua-atelier",
 *   "clientId": "nh_xxx",
 *   "event": "page_visit" | "garden_enter" | "flower_switch" | "field_wave" | "basket_save" | "photo_embed" | "share_create",
 *   "payload": { ... },
 *   "timestamp": 1796990000000
 * }
 */

export const ANALYTICS_CONFIG = {
  endpoint: '', // 接入后端时填入例如 'https://your-api.example.com/api/nianhua/track'
  siteId: 'nianhua-atelier',
  storageKey: 'nianhua_analytics_v1',
  clientIdKey: 'nianhua_client_id_v1',
};

function getOrCreateClientId() {
  try {
    let id = localStorage.getItem(ANALYTICS_CONFIG.clientIdKey);
    if (!id) {
      id = `nh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(ANALYTICS_CONFIG.clientIdKey, id);
    }
    return id;
  } catch {
    return 'nh_guest';
  }
}

export class GardenAnalytics {
  constructor() {
    this.clientId = getOrCreateClientId();
    this.stats = this.loadLocalStats();
    this.listeners = new Set();
  }

  loadLocalStats() {
    const defaults = {
      visits: 0,
      enters: 0,
      blooms: 0,
      waves: 0,
      saves: 0,
      shares: 0,
      photos: 0,
      speciesCounts: {},
      recentEvents: [],
    };
    try {
      const raw = localStorage.getItem(ANALYTICS_CONFIG.storageKey);
      if (!raw) return defaults;
      return { ...defaults, ...JSON.parse(raw) };
    } catch {
      return defaults;
    }
  }

  saveLocalStats() {
    try {
      localStorage.setItem(ANALYTICS_CONFIG.storageKey, JSON.stringify(this.stats));
    } catch {
      // 隐私模式下静默降级
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      try { fn(this.stats); } catch {}
    }
  }

  track(event, payload = {}) {
    if (event === 'page_visit') this.stats.visits += 1;
    else if (event === 'garden_enter') this.stats.enters += 1;
    else if (event === 'flower_bloom' || event === 'flower_switch') {
      this.stats.blooms += 1;
      if (payload.species) {
        this.stats.speciesCounts[payload.species] = (this.stats.speciesCounts[payload.species] || 0) + 1;
      }
    } else if (event === 'field_wave') this.stats.waves += 1;
    else if (event === 'basket_save') this.stats.saves += 1;
    else if (event === 'share_create') this.stats.shares += 1;
    else if (event === 'photo_embed') this.stats.photos += 1;

    const record = {
      siteId: ANALYTICS_CONFIG.siteId,
      clientId: this.clientId,
      event,
      payload,
      timestamp: Date.now(),
    };

    this.stats.recentEvents.unshift({ event, ts: record.timestamp });
    if (this.stats.recentEvents.length > 30) {
      this.stats.recentEvents.length = 30;
    }

    this.saveLocalStats();
    this.notify();

    // 若已配置后端接口，则静默异步上报（不影响 60fps 渲染）
    if (ANALYTICS_CONFIG.endpoint) {
      try {
        const body = JSON.stringify(record);
        if (navigator.sendBeacon) {
          navigator.sendBeacon(ANALYTICS_CONFIG.endpoint, new Blob([body], { type: 'application/json' }));
        } else {
          fetch(ANALYTICS_CONFIG.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
          }).catch(() => {});
        }
      } catch {
        // 静默忽略网络异常，绝不暴露英文报错
      }
    }
  }

  getSummary() {
    return {
      ...this.stats,
      backendConnected: Boolean(ANALYTICS_CONFIG.endpoint),
    };
  }
}

/**
 * 将当前设计好的花景编码为可分享的轻量 URL 参数（类似圣诞树作品分享链接）
 */
export function encodeShareState(state) {
  try {
    const compact = {
      f: state.flowerIdx ?? 0,
      p: state.paperIdx ?? 0,
      m: state.bloomMode === 'field' ? 'f' : 's',
      fs: state.fieldStyle === 'together' ? 't' : 'q',
      v: state.viewAngle === 'front' ? 'fr' : 'tp',
      sz: Math.round((state.sizeScale ?? 1) * 100),
      st: state.bloomStep ?? 5,
      mx: state.isMixed ? 1 : 0,
    };
    const json = JSON.stringify(compact);
    const b64 = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = new URL(window.location.href);
    url.searchParams.set('share', b64);
    url.searchParams.delete('fallback');
    return url.toString();
  } catch {
    return window.location.href;
  }
}

export function decodeShareState(searchString = window.location.search) {
  try {
    const params = new URLSearchParams(searchString);
    const raw = params.get('share');
    if (!raw) return null;
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(b64)));
    const d = JSON.parse(json);
    return {
      flowerIdx: Number(d.f) || 0,
      paperIdx: Number(d.p) || 0,
      bloomMode: d.m === 'f' ? 'field' : 'solo',
      fieldStyle: d.fs === 't' ? 'together' : 'sequential',
      viewAngle: d.v === 'fr' ? 'front' : 'top',
      sizeScale: Math.max(0.5, Math.min(1.8, (Number(d.sz) || 100) / 100)),
      bloomStep: Math.max(0, Math.min(5, Number(d.st ?? 5))),
      isMixed: Boolean(d.mx),
    };
  } catch {
    return null;
  }
}
