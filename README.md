# 拈花 · Nian Hua

极简 INS 艺术纸纹风交互式花卉网站（纯前端静态项目，零构建步骤，直接上传即可部署）。

## 直接上传部署（任选其一）

- **Vercel / Netlify / Cloudflare Pages / GitHub Pages**：直接将压缩包解压后的全部文件（确保 `index.html` 在根目录）拖拽或推送上传即可上线，平台会自动提供 HTTPS。
- **自有服务器（Nginx / 宝塔 / Apache / OSS）**：将压缩包解压到站点根目录即可。
- **本地运行测试**：执行 `node server.mjs`，浏览器访问 `http://127.0.0.1:4188/`。

> **重要提示（摄像头权限）**：现代浏览器要求站点通过 **HTTPS**（或本地 `localhost` / `127.0.0.1`）访问，才会允许调用摄像头进行手势识别；未开启 HTTPS 或无摄像头时，会自动切换为鼠标 / 手机触屏模式，全部功能完整可用。

## 接入后端统计客户用量（作品集数据看板）

打开 `js/analytics.js`，将第 19 行的 `ANALYTICS_CONFIG.endpoint` 填上你的后端接口地址：

```js
export const ANALYTICS_CONFIG = {
  endpoint: 'https://your-domain.com/api/nianhua/track',
  siteId: 'nianhua-atelier',
  ...
};
```

前端会自动以 `POST application/json` 静默上报以下事件：
- `page_visit`（访问次数）
- `garden_enter`（进入花园）
- `flower_bloom` / `flower_switch`（各花种绽放与切换热度）
- `field_wave`（挥手成片触发）
- `basket_save`（花篮作品收藏）
- `photo_embed`（花中藏照使用）
- `share_create`（生成分享链接 / 下载海报）

## 目录结构

```text
├── index.html               # 网站主入口
├── styles.css               # INS 草木笔记本内页视觉与桌面/手机响应式样式
├── server.mjs               # 本地测试静态服务（线上部署可忽略）
├── THIRD_PARTY_LICENSES.md  # 开源参考与 MIT 许可声明
├── assets/flowers/          # 7 张棚拍微距花卉原图（支撑 12 种名花）
└── js/
    ├── main.js              # 主画廊控制器（潜入花心、花篮、藏照、分享）
    ├── flowers.js           # 60fps 真实逐瓣绽放与俯视/正视双视角引擎
    ├── gesture.js           # MediaPipe + Handtrack 0–5 指/OK/挥手识别引擎
    ├── config.js            # 12 种名花与 5 种纸纹配置
    ├── paper.js             # 轻盈草木笔记本内页纸纹生成器
    ├── audio.js             # 轻柔单次边沿风铃音效
    └── analytics.js         # 分享链接编解码 & 后端就绪作品集统计
```
