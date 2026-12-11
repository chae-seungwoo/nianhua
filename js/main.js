/**
 * 拈花 (NIAN HUA) —— 60fps 极简画廊主控制器
 *
 * 完整实现全部 5 项新需求：
 * 1. 手势挥动顺势开出一团/一片花（调优灵敏度），「单朵」固定居中 vs 「成片」方向挥开（逐一开 / 一起开）
 * 2. 真实单瓣围绕花蕊一片片展开（绝无旁边虚幻重影），贴合 0–5 根手指精准逐瓣控制
 * 3. 下方新增「俯视 / 正视」视角切换，开花后既可赏俯视花冠，也可赏立姿正视盛放，0–5 指逐瓣完全贴合
 * 4. 真正的交互式「花篮」作品收藏夹（localStorage 持久保存缩略图与花景参数，随时查看并一键加载重新把玩）
 * 5. 「分享」功能（专属作品分享链接 + 高清 INS 作品海报下载 + 后端接口就绪的访客/绽放/收藏/分享作品集统计）
 */

import { FLOWERS, PAPER_THEMES } from './config.js';
import { GardenAudio } from './audio.js';
import { FlowerBloom, specimenStore } from './flowers.js';
import { GestureController } from './gesture.js';
import { initPaperTextureOverlay, getPaperTileCanvas } from './paper.js';
import { GardenAnalytics, encodeShareState, decodeShareState } from './analytics.js';

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeInQuart(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * x;
}

const STEP_LABELS = ['0 指 · 花苞', '1 指 · 微绽', '2 指 · 初开', '3 指 · 半盛', '4 指 · 将满', '5 指 · 满开'];
const BASKET_STORAGE_KEY = 'nianhua_saved_basket_v2';

class NianHuaApp {
  constructor() {
    initPaperTextureOverlay();

    this.audio = new GardenAudio();
    this.analytics = new GardenAnalytics();
    this.analytics.track('page_visit');

    // 检查是否通过朋友分享的专属链接打开（自动还原分享的花景！）
    this.sharedImport = decodeShareState(window.location.search);

    this.currentFlowerIdx = this.sharedImport ? this.sharedImport.flowerIdx : 0;
    this.currentPaperIdx = this.sharedImport ? this.sharedImport.paperIdx : 0;
    this.entered = false;
    this.showcaseMode = false;
    this.cameraReady = false;
    this.cameraCollapsed = window.innerWidth <= 760;

    // 绽放模式与视角设置
    this.bloomMode = this.sharedImport ? this.sharedImport.bloomMode : 'solo';
    this.fieldStyle = this.sharedImport ? this.sharedImport.fieldStyle : 'sequential';
    this.viewAngle = this.sharedImport ? this.sharedImport.viewAngle : 'top'; // 'top' 俯视 | 'front' 正视
    this.isMixedBouquet = this.sharedImport ? this.sharedImport.isMixed : false;

    this.globalSizeScale = this.sharedImport ? this.sharedImport.sizeScale : 1.0;
    this.currentBloomStep = this.sharedImport ? this.sharedImport.bloomStep : 5;
    this.chimeOpenLatched = true;

    // 欢迎页潜入花心动画状态
    this.welcomeBloom = null;
    this.welcomeElapsed = 0;
    this.welcomeDiving = false;
    this.welcomeDiveProgress = 0;
    this.welcomeStartPos = { x: 0, y: 0, size: 360 };

    // 抽屉 / 弹窗与花中藏照状态
    this.photoDrawerOpen = false;
    this.basketDrawerOpen = false;
    this.shareModalOpen = false;
    this.sceneLocked = false;
    this.memoryPhotoUrl = null;
    this.photoPoppedOut = false;
    this.photoManualHidden = false;

    this.flowers = [];
    this.savedBasket = this.loadBasketStorage();

    // 指针 / 触屏交互
    this.pointerDown = false;
    this.pointerId = null;
    this.swipeStart = null;
    this.pinchStartDist = 0;
    this.pinchStartScale = 1;

    this.cacheDom();
    this.buildPaperLayers();
    this.buildTopSpeciesNav();
    this.buildPaperDock();
    this.bindEvents();
    this.renderBasketList();
    this.renderAnalyticsUI();

    this.analytics.subscribe(() => this.renderAnalyticsUI());

    if (this.sharedImport && this.welcomeEyebrowEl) {
      this.welcomeEyebrowEl.textContent = 'A SHARED BLOOM · GIFTED FROM A FRIEND';
    }

    if (this.cameraCollapsed) {
      this.cameraDockEl.classList.add('is-collapsed');
      this.cameraToggleBtn.textContent = '展开';
    }

    specimenStore.preloadStaggered(FLOWERS);
    this.initWelcomeAutoBloom();
    this.updateEditorialCopy(FLOWERS[this.currentFlowerIdx]);
    this.syncControlsUI();
    this.resizeCanvases();
    this.startLoop();

    const params = new URLSearchParams(window.location.search);
    this.forceCameraFallback = params.get('fallback') === 'camera';

    window.__garden = this;
  }

  cacheDom() {
    this.welcomeScreen = document.getElementById('welcome-screen');
    this.welcomeEyebrowEl = document.getElementById('welcome-eyebrow');
    this.welcomeFlowerCanvas = document.getElementById('welcome-flower-canvas');
    this.welcomeFlowerCtx = this.welcomeFlowerCanvas.getContext('2d');
    this.welcomeAnchor = document.getElementById('welcome-flower-anchor');
    this.welcomeHeartVeil = document.getElementById('welcome-heart-veil');
    this.enterBtn = document.getElementById('enter-garden-btn');

    this.appShell = document.getElementById('app-shell');
    this.stageEl = document.getElementById('garden-stage');
    this.paperStackEl = document.getElementById('bg-stack');
    this.stageCanvas = document.getElementById('stage-canvas');
    this.stageCtx = this.stageCanvas.getContext('2d');

    this.speciesNavEl = document.getElementById('species-nav');
    this.photoFeatureBtn = document.getElementById('photo-feature-btn');
    this.basketBtn = document.getElementById('basket-btn');
    this.basketCountEl = document.getElementById('basket-count');
    this.shareBtn = document.getElementById('share-btn');
    this.showcaseBtn = document.getElementById('showcase-btn');
    this.exitShowcaseBtn = document.getElementById('exit-showcase-btn');
    this.muteBtn = document.getElementById('mute-btn');

    this.editorialIndexEl = document.getElementById('editorial-index');
    this.editorialScriptEl = document.getElementById('editorial-script');
    this.editorialNoteEl = document.getElementById('editorial-note');
    this.editorialViewTagEl = document.getElementById('editorial-view-tag');
    this.specimenCodeEl = document.getElementById('specimen-code');
    this.specimenNameEl = document.getElementById('specimen-name');
    this.specimenLatinEl = document.getElementById('specimen-latin');
    this.specimenLangEl = document.getElementById('specimen-lang');
    this.specimenTagEl = document.getElementById('specimen-tag');

    // 藏照抽屉 & 拍立得
    this.photoDrawer = document.getElementById('photo-drawer');
    this.drawerCloseBtn = document.getElementById('drawer-close-btn');
    this.drawerStatusPill = document.getElementById('drawer-status-pill');
    this.photoDropzone = document.getElementById('photo-dropzone');
    this.photoFileInput = document.getElementById('photo-file-input');
    this.btnSamplePhoto = document.getElementById('btn-sample-photo');
    this.btnLockToggle = document.getElementById('btn-lock-toggle');
    this.hiddenMemoryPill = document.getElementById('hidden-memory-pill');

    this.photoPopupCard = document.getElementById('photo-popup-card');
    this.photoPopupImg = document.getElementById('photo-popup-img');
    this.polaroidMeta = document.getElementById('polaroid-meta');
    this.polaroidReplaceBtn = document.getElementById('polaroid-replace-btn');
    this.polaroidHideBtn = document.getElementById('polaroid-hide-btn');
    this.polaroidUnlockBtn = document.getElementById('polaroid-unlock-btn');

    // 花篮作品收藏抽屉
    this.basketDrawer = document.getElementById('basket-drawer');
    this.basketCloseBtn = document.getElementById('basket-close-btn');
    this.btnSaveToBasket = document.getElementById('btn-save-to-basket');
    this.basketListEl = document.getElementById('basket-list');

    // 分享弹窗 & 作品集用量统计
    this.shareModal = document.getElementById('share-modal');
    this.shareCloseBtn = document.getElementById('share-close-btn');
    this.sharePosterImg = document.getElementById('share-poster-img');
    this.shareLinkInput = document.getElementById('share-link-input');
    this.btnCopyLink = document.getElementById('btn-copy-link');
    this.btnDownloadPoster = document.getElementById('btn-download-poster');
    this.btnSaveFromShare = document.getElementById('btn-save-from-share');
    this.statVisitsEl = document.getElementById('stat-visits');
    this.statBloomsEl = document.getElementById('stat-blooms');
    this.statSavesEl = document.getElementById('stat-saves');
    this.statSharesEl = document.getElementById('stat-shares');

    // 手势窗
    this.cameraDockEl = document.getElementById('camera-dock');
    this.cameraToggleBtn = document.getElementById('camera-toggle-btn');
    this.cameraVideo = document.getElementById('camera-video');
    this.cameraOverlay = document.getElementById('camera-overlay');
    this.cameraFallbackEl = document.getElementById('camera-fallback');
    this.cameraStatusText = document.getElementById('camera-status-text');
    this.retryCameraBtn = document.getElementById('retry-camera-btn');
    this.gaugeTitleEl = document.getElementById('gauge-title');
    this.gaugeDotsEl = document.getElementById('gauge-dots');
    this.gaugeFillEl = document.getElementById('gauge-fill');
    this.gaugeHand2El = document.getElementById('gauge-hand2');
    this.modeBadgeEl = document.getElementById('mode-badge');

    // 底栏控件
    this.modeSoloBtn = document.getElementById('mode-solo-btn');
    this.modeFieldBtn = document.getElementById('mode-field-btn');
    this.fieldStyleToggle = document.getElementById('field-style-toggle');
    this.styleSeqBtn = document.getElementById('style-seq-btn');
    this.styleSyncBtn = document.getElementById('style-sync-btn');
    this.viewTopBtn = document.getElementById('view-top-btn');
    this.viewFrontBtn = document.getElementById('view-front-btn');
    this.petalStepBtns = Array.from(document.querySelectorAll('.petal-step-btn'));
    this.sizeSlider = document.getElementById('size-slider');
    this.sizeValueEl = document.getElementById('size-value');
    this.btnSaveQuick = document.getElementById('btn-save-quick');
    this.btnAddCluster = document.getElementById('btn-add-cluster');
    this.btnMixCluster = document.getElementById('btn-mix-cluster');
    this.btnClear = document.getElementById('btn-clear');
    this.paperDockEl = document.getElementById('bg-dock');

    this.toastEl = document.getElementById('garden-toast');
  }

  initWelcomeAutoBloom() {
    this.welcomeBloom = new FlowerBloom(FLOWERS[this.currentFlowerIdx], 0, 0, {
      startClosed: true,
      initialOpenness: 0.04,
      startAlpha: 1,
      sizeScale: 1.0,
      rotation: -0.04,
    });
    this.welcomeElapsed = 0;
  }

  getWelcomeAnchorMetrics() {
    if (!this.welcomeAnchor) {
      return { x: window.innerWidth * 0.68, y: window.innerHeight * 0.5, size: 360 };
    }
    const r = this.welcomeAnchor.getBoundingClientRect();
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height * 0.46,
      size: Math.min(r.width, r.height) * 0.96,
    };
  }

  buildPaperLayers() {
    this.paperStackEl.innerHTML = '';
    PAPER_THEMES.forEach((paper, idx) => {
      const layer = document.createElement('div');
      layer.className = `bg-layer${idx === this.currentPaperIdx ? ' active' : ''}`;
      layer.dataset.paperId = paper.id;
      layer.style.backgroundColor = paper.bgColor;
      layer.style.backgroundImage = paper.gradient;
      this.paperStackEl.appendChild(layer);
    });
    document.body.classList.toggle('theme-night', Boolean(PAPER_THEMES[this.currentPaperIdx].isNight));
  }

  buildTopSpeciesNav() {
    this.speciesNavEl.innerHTML = '';
    FLOWERS.forEach((f, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `species-tab${idx === this.currentFlowerIdx ? ' active' : ''}`;
      btn.dataset.index = String(idx);
      btn.innerHTML = `<span class="tab-code">${f.code}</span><span class="tab-name">${f.name}</span>`;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.selectFlower(idx, { source: 'click' });
      });
      this.speciesNavEl.appendChild(btn);
    });
  }

  buildPaperDock() {
    this.paperDockEl.innerHTML = '';
    PAPER_THEMES.forEach((paper, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `paper-dot${idx === this.currentPaperIdx ? ' active' : ''}`;
      btn.dataset.paperIndex = String(idx);
      btn.title = `${paper.name} · ${paper.enName}`;
      btn.setAttribute('aria-label', paper.name);
      btn.innerHTML = `<span class="paper-swatch" style="background:${paper.swatch}"></span>`;
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.selectPaper(idx);
      });
      this.paperDockEl.appendChild(btn);
    });
  }

  syncControlsUI() {
    document.body.classList.toggle('mode-field', this.bloomMode === 'field');
    this.modeSoloBtn.classList.toggle('active', this.bloomMode === 'solo');
    this.modeFieldBtn.classList.toggle('active', this.bloomMode === 'field');
    this.fieldStyleToggle.classList.toggle('is-hidden', this.bloomMode !== 'field');
    this.styleSeqBtn.classList.toggle('active', this.fieldStyle === 'sequential');
    this.styleSyncBtn.classList.toggle('active', this.fieldStyle === 'together');
    this.viewTopBtn.classList.toggle('active', this.viewAngle === 'top');
    this.viewFrontBtn.classList.toggle('active', this.viewAngle === 'front');

    const pct = Math.round(this.globalSizeScale * 100);
    this.sizeSlider.value = String(pct);
    this.sizeValueEl.textContent = `${pct}%`;
    this.updateStepUI(this.currentBloomStep);
    this.updateViewTagText();
  }

  updateViewTagText() {
    if (this.editorialViewTagEl) {
      const viewLabel = this.viewAngle === 'front' ? 'Front Elevation View' : 'Top Botanical View';
      this.editorialViewTagEl.textContent = `${viewLabel} · Botanical Notebook`;
    }
  }

  bindEvents() {
    window.addEventListener('resize', () => this.resizeCanvases());
    this.enterBtn.addEventListener('click', () => this.enterGarden());

    this.showcaseBtn.addEventListener('click', () => this.toggleShowcase(true));
    this.exitShowcaseBtn.addEventListener('click', () => this.toggleShowcase(false));

    // 顶栏三个核心入口：藏照、花篮、分享
    this.photoFeatureBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.toggleBasketDrawer(false);
      this.togglePhotoDrawer();
    });
    this.drawerCloseBtn.addEventListener('click', () => this.togglePhotoDrawer(false));

    this.basketBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.togglePhotoDrawer(false);
      this.toggleBasketDrawer();
    });
    this.basketCloseBtn.addEventListener('click', () => this.toggleBasketDrawer(false));
    this.btnSaveToBasket.addEventListener('click', () => {
      this.audio.unlock();
      this.saveCurrentDesignToBasket();
    });
    this.btnSaveQuick.addEventListener('click', () => {
      this.audio.unlock();
      this.saveCurrentDesignToBasket();
    });

    // 分享弹窗
    this.shareBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.openShareModal();
    });
    this.shareCloseBtn.addEventListener('click', () => this.closeShareModal());
    this.shareModal.addEventListener('click', (e) => {
      if (e.target === this.shareModal) this.closeShareModal();
    });
    this.btnCopyLink.addEventListener('click', () => this.copyShareLink());
    this.btnDownloadPoster.addEventListener('click', () => this.downloadSharePoster());
    this.btnSaveFromShare.addEventListener('click', () => this.saveCurrentDesignToBasket());

    document.addEventListener('click', (e) => {
      if (this.photoDrawerOpen && !this.photoDrawer.contains(e.target) && !this.photoFeatureBtn.contains(e.target)) {
        this.togglePhotoDrawer(false);
      }
      if (this.basketDrawerOpen && !this.basketDrawer.contains(e.target) && !this.basketBtn.contains(e.target)) {
        this.toggleBasketDrawer(false);
      }
    });

    // 照片选择 / 拖拽 / 示例合照
    this.photoDropzone.addEventListener('click', () => this.photoFileInput.click());
    this.photoDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.photoFileInput.click();
      }
    });
    this.photoDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.photoDropzone.classList.add('is-dragover');
    });
    this.photoDropzone.addEventListener('dragleave', () => this.photoDropzone.classList.remove('is-dragover'));
    this.photoDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      this.photoDropzone.classList.remove('is-dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file && file.type.startsWith('image/')) this.loadPhotoFile(file);
    });
    this.photoFileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) this.loadPhotoFile(file);
      e.target.value = '';
    });
    this.btnSamplePhoto.addEventListener('click', () => {
      this.audio.unlock();
      this.installBuiltInSamplePhoto();
    });
    this.btnLockToggle.addEventListener('click', () => {
      this.audio.unlock();
      if (this.sceneLocked) this.unlockScene();
      else this.lockSceneForPhoto(false);
    });

    this.hiddenMemoryPill.addEventListener('click', () => {
      this.audio.unlock();
      this.photoManualHidden = false;
      this.applyBloomStep(5, { source: 'click' });
    });

    this.polaroidReplaceBtn.addEventListener('click', () => this.photoFileInput.click());
    this.polaroidHideBtn.addEventListener('click', () => {
      this.photoManualHidden = true;
      this.photoPopupCard.classList.remove('is-bloomed');
      this.applyBloomStep(0, { source: 'manual' });
    });
    this.polaroidUnlockBtn.addEventListener('click', () => this.unlockScene());

    // 手势监测小窗折叠与重试
    this.cameraToggleBtn.addEventListener('click', () => {
      this.cameraCollapsed = !this.cameraCollapsed;
      this.cameraDockEl.classList.toggle('is-collapsed', this.cameraCollapsed);
      this.cameraToggleBtn.textContent = this.cameraCollapsed ? '展开' : '收起';
    });
    this.retryCameraBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.forceCameraFallback = false;
      this.startCameraGesture();
    });

    this.muteBtn.addEventListener('click', () => {
      const muted = this.audio.toggleMute();
      this.muteBtn.classList.toggle('is-muted', muted);
      this.showToast(muted ? '已静音' : '已开启轻柔音效');
    });

    // 单朵/成片、逐一开/一起开、俯视/正视视角
    this.modeSoloBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.setBloomMode('solo');
    });
    this.modeFieldBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.setBloomMode('field');
    });
    this.styleSeqBtn.addEventListener('click', () => this.setFieldStyle('sequential'));
    this.styleSyncBtn.addEventListener('click', () => this.setFieldStyle('together'));
    this.viewTopBtn.addEventListener('click', () => this.setViewAngle('top'));
    this.viewFrontBtn.addEventListener('click', () => this.setViewAngle('front'));

    // 0–5 瓣数逐级按钮
    this.petalStepBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.photoManualHidden = false;
        this.applyBloomStep(Number(btn.dataset.step), { source: 'stepper' });
      });
    });

    this.sizeSlider.addEventListener('input', () => {
      this.setGlobalSize(Number(this.sizeSlider.value) / 100);
    });

    this.btnAddCluster.addEventListener('click', () => {
      this.audio.unlock();
      if (this.sceneLocked) {
        this.showToast('花景已定格，点「藏照 → 解除定格」后可重新布景');
        return;
      }
      this.bloomMode = 'field';
      this.isMixedBouquet = false;
      this.syncControlsUI();
      const { cx, cy } = this.getStageCenter();
      this.spawnCluster(cx, cy, { mixed: false });
    });
    this.btnMixCluster.addEventListener('click', () => {
      this.audio.unlock();
      if (this.sceneLocked) {
        this.showToast('花景已定格，点「藏照 → 解除定格」后可重新布景');
        return;
      }
      this.bloomMode = 'field';
      this.isMixedBouquet = true;
      this.syncControlsUI();
      const { cx, cy } = this.getStageCenter();
      this.spawnCluster(cx, cy, { mixed: true });
    });
    this.btnClear.addEventListener('click', () => {
      this.audio.unlock();
      if (this.sceneLocked) this.unlockScene();
      this.setBloomMode('solo');
    });

    window.addEventListener('keydown', (e) => {
      if (!this.entered) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.enterGarden();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (this.shareModalOpen) this.closeShareModal();
        else if (this.showcaseMode) this.toggleShowcase(false);
        else if (this.photoDrawerOpen) this.togglePhotoDrawer(false);
        else if (this.basketDrawerOpen) this.toggleBasketDrawer(false);
      } else if (e.key >= '0' && e.key <= '5') {
        this.audio.unlock();
        this.photoManualHidden = false;
        this.applyBloomStep(Number(e.key), { source: 'keyboard' });
      } else if (e.key === 'ArrowRight') {
        this.selectPaper((this.currentPaperIdx + 1) % PAPER_THEMES.length);
      } else if (e.key === 'ArrowLeft') {
        this.selectPaper((this.currentPaperIdx - 1 + PAPER_THEMES.length) % PAPER_THEMES.length);
      }
    });

    // 画布交互：成片划屏沿方向挥开一片花；双击切换花苞/满开；滚轮/双指缩放大小
    this.stageCanvas.addEventListener('pointerdown', (e) => this.onStagePointerDown(e));
    window.addEventListener('pointerup', (e) => this.onStagePointerUp(e));
    window.addEventListener('pointercancel', (e) => this.onStagePointerUp(e));

    this.stageCanvas.addEventListener('dblclick', () => {
      if (!this.entered) return;
      this.audio.unlock();
      this.photoManualHidden = false;
      this.applyBloomStep(this.currentBloomStep >= 3 ? 0 : 5, { source: 'doubleclick' });
    });

    this.stageCanvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.entered) return;
        e.preventDefault();
        this.setGlobalSize(this.globalSizeScale + (e.deltaY < 0 ? 0.08 : -0.08));
      },
      { passive: false },
    );

    this.stageCanvas.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        this.pinchStartDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        this.pinchStartScale = this.globalSizeScale;
      }
    }, { passive: true });

    this.stageCanvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && this.pinchStartDist > 10) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        this.setGlobalSize(this.pinchStartScale * (dist / this.pinchStartDist));
      }
    }, { passive: true });
  }

  enterGarden() {
    if (this.entered || this.welcomeDiving) return;
    this.audio.unlock();
    this.analytics.track('garden_enter', { fromShare: Boolean(this.sharedImport) });

    this.welcomeDiving = true;
    this.welcomeDiveProgress = 0;
    this.welcomeStartPos = this.getWelcomeAnchorMetrics();
    if (this.welcomeBloom) {
      this.welcomeBloom.setManualOpenness(1.0);
    }

    this.welcomeScreen.classList.add('is-diving');
    this.audio.playBloomChime(FLOWERS[this.currentFlowerIdx].chimeFreq);

    setTimeout(() => {
      this.entered = true;
      this.appShell.classList.add('is-visible');
      this.appShell.setAttribute('aria-hidden', 'false');
      this.resizeCanvases();

      const { cx, cy } = this.getStageCenter();
      if (this.bloomMode === 'field') {
        if (this.isMixedBouquet) {
          this.spawnCluster(cx, cy, { mixed: true });
        } else {
          this.spawnDirectionalField(1, -0.15);
        }
      } else {
        this.flowers = [new FlowerBloom(FLOWERS[this.currentFlowerIdx], cx, cy, { sizeScale: 1.0 })];
      }
      if (this.sharedImport) {
        this.applyBloomStep(this.sharedImport.bloomStep, { source: 'silent' });
        this.showToast('已打开朋友分享的专属花景');
      }
      this.welcomeScreen.classList.add('is-exiting');
    }, 860);

    setTimeout(() => {
      this.welcomeDiving = false;
      this.welcomeScreen.classList.add('is-hidden');
      this.startCameraGesture();
    }, 1420);
  }

  toggleShowcase(enable) {
    this.showcaseMode = typeof enable === 'boolean' ? enable : !this.showcaseMode;
    document.body.classList.toggle('is-showcase', this.showcaseMode);
    if (this.showcaseMode) {
      this.togglePhotoDrawer(false);
      this.toggleBasketDrawer(false);
    }
    setTimeout(() => this.resizeCanvases(), 360);
  }

  togglePhotoDrawer(forceState) {
    this.photoDrawerOpen = typeof forceState === 'boolean' ? forceState : !this.photoDrawerOpen;
    this.photoDrawer.classList.toggle('is-open', this.photoDrawerOpen);
    this.photoDrawer.setAttribute('aria-hidden', String(!this.photoDrawerOpen));
  }

  toggleBasketDrawer(forceState) {
    this.basketDrawerOpen = typeof forceState === 'boolean' ? forceState : !this.basketDrawerOpen;
    this.basketDrawer.classList.toggle('is-open', this.basketDrawerOpen);
    this.basketDrawer.setAttribute('aria-hidden', String(!this.basketDrawerOpen));
  }

  getStageCenter() {
    const w = this.stageCanvas.clientWidth || window.innerWidth;
    const h = this.stageCanvas.clientHeight || window.innerHeight;
    return { cx: w * 0.5, cy: h * 0.48, w, h };
  }

  setBloomMode(mode) {
    this.bloomMode = mode;
    this.isMixedBouquet = false;
    this.syncControlsUI();

    if (mode === 'solo') {
      if (this.sceneLocked) this.unlockScene();
      const { cx, cy } = this.getStageCenter();
      const cfg = FLOWERS[this.currentFlowerIdx];
      this.flowers = [new FlowerBloom(cfg, cx, cy, { sizeScale: 1.0 })];
      this.updateEditorialCopy(cfg);
      this.applyBloomStep(this.currentBloomStep, { source: 'silent' });
      this.showToast('单朵静赏：1 朵居中特写，0–5 指逐瓣控开');
    } else {
      if (!this.sceneLocked) {
        this.spawnDirectionalField(1, -0.15);
      }
      this.showToast(`成片模式（${this.fieldStyle === 'sequential' ? '逐一开' : '一起开'}）：向任意方向挥手或划屏顺势开出一片花`);
    }
  }

  setFieldStyle(style) {
    this.fieldStyle = style;
    this.syncControlsUI();

    if (this.flowers.length > 1) {
      const isSeq = style === 'sequential';
      this.flowers.forEach((f, idx) => {
        f.manualControl = false;
        f.openness = 0.0;
        f.spawnDelay = isSeq ? idx * 0.13 : 0;
        f.triggerBloom();
      });
      this.currentBloomStep = 5;
      this.updateStepUI(5);
    }
    this.showToast(style === 'sequential' ? '成片方式：逐一开（次第波浪盛放）' : '成片方式：一起开（整片同步齐放）');
  }

  /**
   * 切换开花视角：俯视（Top View） vs 正视（Front Elevation View）
   */
  setViewAngle(angle) {
    if (angle !== 'top' && angle !== 'front') return;
    this.viewAngle = angle;
    this.syncControlsUI();
    this.showToast(
      angle === 'front'
        ? '已切换「正视图」：立姿花萼视角，花瓣从两侧逐指展开'
        : '已切换「俯视图」：花冠正面视角，花瓣绕花蕊逐指绽放',
    );
  }

  setGlobalSize(scale) {
    this.globalSizeScale = Math.max(0.5, Math.min(1.8, scale));
    const pct = Math.round(this.globalSizeScale * 100);
    this.sizeSlider.value = String(pct);
    this.sizeValueEl.textContent = `${pct}%`;
  }

  applyBloomStep(step, { source = 'gesture' } = {}) {
    const s = Math.max(0, Math.min(5, Math.round(step)));
    this.currentBloomStep = s;
    this.updateStepUI(s);

    const norm = s / 5;
    const count = this.flowers.length;

    if (count > 1 && this.bloomMode === 'field' && this.fieldStyle === 'sequential') {
      const span = 0.46;
      for (let i = 0; i < count; i++) {
        const offset = (i / Math.max(1, count - 1)) * (1 - span);
        const local = Math.max(0, Math.min(1, (norm - offset) / span));
        this.flowers[i].spawnDelay = 0;
        this.flowers[i].setManualOpenness(local);
      }
    } else {
      for (const f of this.flowers) {
        f.spawnDelay = 0;
        f.setManualOpenness(norm);
      }
    }

    if (s <= 1) {
      this.chimeOpenLatched = false;
    } else if (s >= 4 && !this.chimeOpenLatched) {
      this.chimeOpenLatched = true;
      this.analytics.track('flower_bloom', { species: FLOWERS[this.currentFlowerIdx].id, view: this.viewAngle });
      if (source !== 'silent') {
        this.audio.playBloomChime(FLOWERS[this.currentFlowerIdx].chimeFreq);
      }
    }

    this.syncPhotoPopupState(s);
  }

  updateStepUI(step) {
    this.petalStepBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.step) === step);
    });
    if (this.gaugeTitleEl) this.gaugeTitleEl.textContent = STEP_LABELS[step] || '5 指 · 满开';
    if (this.gaugeDotsEl) {
      const dots = Array.from({ length: 5 }, (_, i) => (i < step ? '●' : '○')).join(' ');
      this.gaugeDotsEl.textContent = dots;
    }
    if (this.gaugeFillEl) this.gaugeFillEl.style.width = `${Math.max(5, step * 20)}%`;
  }

  spawnDirectionalField(dirX, dirY, originX = null, originY = null) {
    if (this.sceneLocked) return;
    const { cx, cy, w, h } = this.getStageCenter();
    const cfg = FLOWERS[this.currentFlowerIdx];
    this.isMixedBouquet = false;

    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;
    const px = -uy;
    const py = ux;

    const spanX = w * 0.35;
    const spanY = h * 0.28;
    const baseStartX = originX !== null ? originX : cx - ux * spanX * 0.72;
    const baseStartY = originY !== null ? originY : cy - uy * spanY * 0.72;

    const count = 8;
    const isSeq = this.fieldStyle === 'sequential';
    this.flowers = [];

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const waveLateral = Math.sin(t * Math.PI * 2.1 + 0.4) * Math.min(w, h) * 0.1;
      const x = Math.max(w * 0.14, Math.min(w * 0.86, baseStartX + ux * t * spanX * 1.48 + px * waveLateral));
      const y = Math.max(h * 0.18, Math.min(h * 0.76, baseStartY + uy * t * spanY * 1.42 + py * waveLateral));
      const sizeScale = 0.56 + Math.sin(t * Math.PI) * 0.34 + (i % 2 === 0 ? 0.05 : -0.04);

      this.flowers.push(
        new FlowerBloom(cfg, x, y, {
          sizeScale,
          delay: isSeq ? i * 0.13 : 0,
          rotation: (Math.random() - 0.5) * 0.32,
          initialOpenness: 0.0,
        }),
      );
    }

    this.currentBloomStep = 5;
    this.updateStepUI(5);
    this.updateEditorialCopy(cfg);
    this.analytics.track('field_wave', { species: cfg.id, style: this.fieldStyle });
    this.audio.playBloomChime(cfg.chimeFreq);
  }

  spawnCluster(centerX, centerY, { mixed = false } = {}) {
    if (this.sceneLocked) return;
    const { w, h } = this.getStageCenter();
    const baseCfg = FLOWERS[this.currentFlowerIdx];
    const mixPool = [FLOWERS[3], FLOWERS[4], FLOWERS[7], FLOWERS[2], FLOWERS[1], FLOWERS[6], FLOWERS[0]];
    const isSeq = this.fieldStyle === 'sequential';
    this.isMixedBouquet = mixed;

    this.flowers = [];
    const spread = Math.min(w, h) * 0.165 * Math.max(0.75, Math.min(1.22, this.globalSizeScale));
    const offsets = [
      { dx: -0.96, dy: -0.50, scale: 0.62, order: 1, rot: -0.26 },
      { dx: 0.96, dy: -0.46, scale: 0.64, order: 2, rot: 0.24 },
      { dx: -1.02, dy: 0.42, scale: 0.68, order: 3, rot: -0.20 },
      { dx: 1.00, dy: 0.46, scale: 0.66, order: 4, rot: 0.22 },
      { dx: 0.04, dy: -0.90, scale: 0.72, order: 5, rot: 0.05 },
      { dx: -0.16, dy: 0.84, scale: 0.72, order: 6, rot: -0.08 },
      { dx: 0.0, dy: 0.0, scale: 0.96, order: 0, rot: 0.02 },
    ];

    offsets.forEach((slot, i) => {
      const cfg = mixed ? mixPool[i % mixPool.length] : baseCfg;
      const x = Math.max(w * 0.14, Math.min(w * 0.86, centerX + slot.dx * spread));
      const y = Math.max(h * 0.18, Math.min(h * 0.76, centerY + slot.dy * spread * 0.82));
      this.flowers.push(
        new FlowerBloom(cfg, x, y, {
          sizeScale: slot.scale,
          delay: isSeq ? slot.order * 0.13 : 0,
          rotation: slot.rot,
          initialOpenness: 0.0,
        }),
      );
    });

    this.currentBloomStep = 5;
    this.updateStepUI(5);
    this.audio.playFusionChord();

    if (mixed) {
      this.updateEditorialCopy({
        code: 'MIX',
        name: '法式花团',
        latin: 'Mixed Atelier Bouquet',
        scriptPhrase: 'A gathered bouquet.',
        poeticNote: 'Seven curated blooms arranged on botanical paper.',
        language: '繁花 · 满怀',
        scriptTag: 'Gathered Blooms',
      });
      this.showToast('已绽放「法式混搭花团」');
    } else {
      this.updateEditorialCopy(baseCfg);
    }
  }

  /* ==================== 「花篮」作品持久化保存 & 随时加载把玩 ==================== */

  loadBasketStorage() {
    try {
      const raw = localStorage.getItem(BASKET_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  persistBasketStorage() {
    try {
      localStorage.setItem(BASKET_STORAGE_KEY, JSON.stringify(this.savedBasket));
    } catch {
      // 超出配额时自动裁剪最旧作品再保存
      if (this.savedBasket.length > 6) {
        this.savedBasket.length = 6;
        try { localStorage.setItem(BASKET_STORAGE_KEY, JSON.stringify(this.savedBasket)); } catch {}
      }
    }
  }

  captureCompactThumbnail() {
    try {
      const tw = 192;
      const th = 192;
      const c = document.createElement('canvas');
      c.width = tw;
      c.height = th;
      const ctx = c.getContext('2d');
      const paper = PAPER_THEMES[this.currentPaperIdx];
      ctx.fillStyle = paper.bgColor;
      ctx.fillRect(0, 0, tw, th);

      const sw = this.stageCanvas.width;
      const sh = this.stageCanvas.height;
      const crop = Math.min(sw, sh);
      ctx.drawImage(this.stageCanvas, (sw - crop) / 2, (sh - crop) / 2, crop, crop, 0, 0, tw, th);
      return c.toDataURL('image/jpeg', 0.72);
    } catch {
      return '';
    }
  }

  saveCurrentDesignToBasket() {
    const { w, h } = this.getStageCenter();
    const cfg = FLOWERS[this.currentFlowerIdx];
    const paper = PAPER_THEMES[this.currentPaperIdx];

    const item = {
      id: `item_${Date.now()}`,
      title: this.isMixedBouquet ? '法式混花团' : (this.bloomMode === 'field' ? `${cfg.name} · 成片` : cfg.name),
      flowerIdx: this.currentFlowerIdx,
      paperIdx: this.currentPaperIdx,
      paperName: paper.name,
      bloomMode: this.bloomMode,
      fieldStyle: this.fieldStyle,
      viewAngle: this.viewAngle,
      isMixed: this.isMixedBouquet,
      sizeScale: this.globalSizeScale,
      bloomStep: this.currentBloomStep,
      flowersLayout: this.flowers.map((f) => ({
        flowerId: f.config.id,
        nx: f.targetX / Math.max(1, w),
        ny: f.targetY / Math.max(1, h),
        sizeScale: f.sizeScale,
        rotation: f.baseRotation,
      })),
      thumb: this.captureCompactThumbnail(),
      savedAt: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    };

    this.savedBasket.unshift(item);
    if (this.savedBasket.length > 16) this.savedBasket.length = 16;
    this.persistBasketStorage();
    this.renderBasketList();

    this.analytics.track('basket_save', { title: item.title, view: item.viewAngle });
    this.audio.playHarvestBell();
    this.basketBtn.classList.remove('pulse');
    void this.basketBtn.offsetWidth;
    this.basketBtn.classList.add('pulse');
    this.showToast(`已将「${item.title}」存入花篮，随时可点开把玩`);
  }

  loadDesignFromBasket(itemId) {
    const item = this.savedBasket.find((b) => b.id === itemId);
    if (!item) return;

    if (this.sceneLocked) this.unlockScene();

    this.currentFlowerIdx = Math.max(0, Math.min(FLOWERS.length - 1, item.flowerIdx || 0));
    this.selectPaper(item.paperIdx || 0);
    this.bloomMode = item.bloomMode || 'solo';
    this.fieldStyle = item.fieldStyle || 'sequential';
    this.viewAngle = item.viewAngle || 'top';
    this.isMixedBouquet = Boolean(item.isMixed);
    this.globalSizeScale = item.sizeScale || 1.0;
    this.currentBloomStep = item.bloomStep ?? 5;

    this.speciesNavEl.querySelectorAll('.species-tab').forEach((btn, i) => {
      btn.classList.toggle('active', i === this.currentFlowerIdx);
    });
    this.syncControlsUI();

    const { w, h } = this.getStageCenter();
    const isSeq = this.fieldStyle === 'sequential';
    this.flowers = (item.flowersLayout || []).map((slot, idx) => {
      const cfg = FLOWERS.find((f) => f.id === slot.flowerId) || FLOWERS[this.currentFlowerIdx];
      return new FlowerBloom(cfg, slot.nx * w, slot.ny * h, {
        sizeScale: slot.sizeScale || 1.0,
        rotation: slot.rotation || 0,
        delay: isSeq ? idx * 0.1 : 0,
        initialOpenness: 0.0,
      });
    });

    if (this.flowers.length === 0) {
      this.flowers = [new FlowerBloom(FLOWERS[this.currentFlowerIdx], w * 0.5, h * 0.48, { sizeScale: 1.0 })];
    }

    if (this.isMixedBouquet) {
      this.updateEditorialCopy({
        code: 'MIX',
        name: '法式花团',
        latin: 'Mixed Atelier Bouquet',
        scriptPhrase: 'A gathered bouquet.',
        poeticNote: 'Restored from your saved flower basket.',
        language: '繁花 · 满怀',
        scriptTag: 'Gathered Blooms',
      });
    } else {
      this.updateEditorialCopy(FLOWERS[this.currentFlowerIdx]);
    }

    this.toggleBasketDrawer(false);
    this.audio.playBloomChime(FLOWERS[this.currentFlowerIdx].chimeFreq);
    this.showToast(`已取出花篮作品「${item.title}」，现在可以继续把玩`);
  }

  deleteDesignFromBasket(itemId) {
    this.savedBasket = this.savedBasket.filter((b) => b.id !== itemId);
    this.persistBasketStorage();
    this.renderBasketList();
    this.showToast('已从花篮移除该作品');
  }

  renderBasketList() {
    this.basketCountEl.textContent = String(this.savedBasket.length);
    if (this.savedBasket.length === 0) {
      this.basketListEl.innerHTML =
        '<li class="basket-empty">花篮还是空的，布置好喜欢的花景后点击上方「存入花篮」，随时回来重温把玩。</li>';
      return;
    }

    this.basketListEl.innerHTML = this.savedBasket
      .map(
        (item) => `
          <li class="basket-card" data-id="${item.id}">
            <img class="basket-thumb" src="${item.thumb || ''}" alt="${item.title}" />
            <div class="basket-card-info">
              <div class="basket-card-title">
                <span>${item.title}</span>
                <span class="basket-card-meta">${item.savedAt}</span>
              </div>
              <div class="basket-card-meta">
                ${item.viewAngle === 'front' ? '正视图' : '俯视图'} · ${item.paperName} · ${item.flowersLayout?.length || 1} 朵
              </div>
              <div class="basket-card-actions">
                <button class="basket-mini-btn is-load" data-action="load" data-id="${item.id}" type="button">取出把玩</button>
                <button class="basket-mini-btn is-del" data-action="delete" data-id="${item.id}" type="button">移除</button>
              </div>
            </div>
          </li>
        `,
      )
      .join('');

    this.basketListEl.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.id;
        if (btn.dataset.action === 'load') this.loadDesignFromBasket(id);
        else if (btn.dataset.action === 'delete') this.deleteDesignFromBasket(id);
      });
    });
  }

  /* ==================== 「分享」与作品集用量统计 ==================== */

  buildPosterDataUrl() {
    const w = this.stageCanvas.width;
    const h = this.stageCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    const paper = PAPER_THEMES[this.currentPaperIdx];
    const cfg = FLOWERS[this.currentFlowerIdx];

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, paper.canvasStops[0]);
    grad.addColorStop(0.5, paper.canvasStops[1]);
    grad.addColorStop(1, paper.canvasStops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const tile = getPaperTileCanvas();
    if (tile) {
      ctx.save();
      ctx.globalCompositeOperation = paper.isNight ? 'soft-light' : 'multiply';
      ctx.globalAlpha = 0.56;
      ctx.fillStyle = ctx.createPattern(tile, 'repeat');
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    ctx.drawImage(this.stageCanvas, 0, 0, w, h);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.save();
    const ink = paper.isNight ? 'rgba(244, 240, 234, 0.88)' : 'rgba(44, 38, 34, 0.82)';
    const muted = paper.isNight ? 'rgba(220, 214, 206, 0.62)' : 'rgba(104, 92, 84, 0.64)';
    ctx.fillStyle = ink;
    ctx.font = `400 ${Math.round(32 * dpr)}px "Pinyon Script", "Cormorant Garamond", cursive, serif`;
    ctx.fillText(cfg.scriptPhrase, 36 * dpr, h - 52 * dpr);
    ctx.fillStyle = muted;
    ctx.font = `400 ${Math.round(13 * dpr)}px "Noto Serif SC", "Songti SC", serif`;
    const viewText = this.viewAngle === 'front' ? 'Front View' : 'Top View';
    ctx.fillText(`拈花 · NIAN HUA   |   ${cfg.code} ${cfg.latin} · ${viewText}`, 36 * dpr, h - 26 * dpr);
    ctx.restore();

    return out.toDataURL('image/png');
  }

  openShareModal() {
    this.togglePhotoDrawer(false);
    this.toggleBasketDrawer(false);

    this.lastPosterUrl = this.buildPosterDataUrl();
    this.sharePosterImg.src = this.lastPosterUrl;

    const shareUrl = encodeShareState({
      flowerIdx: this.currentFlowerIdx,
      paperIdx: this.currentPaperIdx,
      bloomMode: this.bloomMode,
      fieldStyle: this.fieldStyle,
      viewAngle: this.viewAngle,
      sizeScale: this.globalSizeScale,
      bloomStep: this.currentBloomStep,
      isMixed: this.isMixedBouquet,
    });
    this.shareLinkInput.value = shareUrl;
    this.renderAnalyticsUI();

    this.shareModalOpen = true;
    this.shareModal.classList.add('is-open');
    this.shareModal.setAttribute('aria-hidden', 'false');
  }

  closeShareModal() {
    this.shareModalOpen = false;
    this.shareModal.classList.remove('is-open');
    this.shareModal.setAttribute('aria-hidden', 'true');
  }

  async copyShareLink() {
    const url = this.shareLinkInput.value;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        this.shareLinkInput.select();
        document.execCommand('copy');
      }
      this.analytics.track('share_create', { channel: 'link', species: FLOWERS[this.currentFlowerIdx].id });
      this.showToast('专属花景链接已复制，发给朋友即可打开同款花景');
    } catch {
      this.shareLinkInput.select();
      this.showToast('请长按或按 Ctrl+C 复制上方分享链接');
    }
  }

  downloadSharePoster() {
    try {
      const cfg = FLOWERS[this.currentFlowerIdx];
      const paper = PAPER_THEMES[this.currentPaperIdx];
      const a = document.createElement('a');
      a.download = `拈花-${cfg.name}-${paper.name}.png`;
      a.href = this.lastPosterUrl || this.buildPosterDataUrl();
      a.click();
      this.analytics.track('share_create', { channel: 'poster', species: cfg.id });
      this.showToast('高清作品海报已下载');
    } catch {
      this.showToast('海报导出暂遇波折，请重试');
    }
  }

  renderAnalyticsUI() {
    const s = this.analytics.getSummary();
    if (this.statVisitsEl) this.statVisitsEl.textContent = String(s.visits);
    if (this.statBloomsEl) this.statBloomsEl.textContent = String(s.blooms);
    if (this.statSavesEl) this.statSavesEl.textContent = String(s.saves);
    if (this.statSharesEl) this.statSharesEl.textContent = String(s.shares);
  }

  /* ==================== 「花中藏照」与 OK 定格花景 ==================== */

  lockSceneForPhoto(openDrawer = true) {
    this.sceneLocked = true;
    this.photoFeatureBtn.classList.add('is-active');
    this.btnLockToggle.classList.add('is-active');
    this.btnLockToggle.textContent = '解除定格';
    this.updatePhotoDrawerStatus();
    if (openDrawer) {
      this.toggleBasketDrawer(false);
      this.togglePhotoDrawer(true);
    }
    this.audio.playHarvestBell();
    this.showToast('👌 花景已定格，请选择一张照片或合照藏进花朵里');
  }

  unlockScene() {
    this.sceneLocked = false;
    this.memoryPhotoUrl = null;
    this.photoPoppedOut = false;
    this.photoManualHidden = false;
    this.photoFeatureBtn.classList.remove('is-active');
    this.btnLockToggle.classList.remove('is-active');
    this.btnLockToggle.textContent = '定格当前花景';
    this.photoPopupCard.classList.remove('is-bloomed');
    this.photoPopupCard.setAttribute('aria-hidden', 'true');
    this.hiddenMemoryPill.classList.remove('is-visible');
    this.hiddenMemoryPill.setAttribute('aria-hidden', 'true');
    this.updatePhotoDrawerStatus();
    this.showToast('已解除定格，可自由重新布景');
  }

  updatePhotoDrawerStatus() {
    if (!this.sceneLocked && !this.memoryPhotoUrl) {
      this.drawerStatusPill.textContent = '步骤 1：布好花景，比 OK 或直接选图自动定格';
    } else if (this.sceneLocked && !this.memoryPhotoUrl) {
      this.drawerStatusPill.textContent = '👌 花景已定格 · 请在下方选择你的照片或合照';
    } else {
      this.drawerStatusPill.textContent = '✦ 照片已藏入花心 · 5 指全开（或点「5」）即可弹出合照';
    }
  }

  loadPhotoFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') this.attachPhotoToBloom(reader.result);
    };
    reader.readAsDataURL(file);
  }

  installBuiltInSamplePhoto() {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 640, 480);
    g.addColorStop(0, '#f4e3d7');
    g.addColorStop(0.5, '#e8d0cb');
    g.addColorStop(1, '#d3c1be');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 640, 480);

    [
      [150, 120, 110, 'rgba(255,248,232,0.52)'],
      [480, 140, 140, 'rgba(255,232,226,0.44)'],
      [340, 340, 160, 'rgba(255,242,220,0.38)'],
    ].forEach(([x, y, r, col]) => {
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, col);
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.fillStyle = 'rgba(92, 68, 66, 0.22)';
    ctx.beginPath();
    ctx.arc(265, 210, 42, 0, Math.PI * 2);
    ctx.arc(375, 224, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(260, 345, 74, 96, -0.06, 0, Math.PI * 2);
    ctx.ellipse(382, 355, 68, 90, 0.08, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(72, 54, 52, 0.78)';
    ctx.textAlign = 'center';
    ctx.font = 'italic 34px "Cormorant Garamond", Georgia, serif';
    ctx.fillText('Our Garden Memory', 320, 108);
    ctx.font = '15px "Noto Serif SC", serif';
    ctx.fillStyle = 'rgba(84, 66, 64, 0.72)';
    ctx.fillText('拈花留影 · 可点右下角「换照片」换成你的真实合照', 320, 434);

    this.attachPhotoToBloom(c.toDataURL('image/png'));
  }

  attachPhotoToBloom(dataUrl) {
    if (!this.sceneLocked) {
      this.sceneLocked = true;
      this.photoFeatureBtn.classList.add('is-active');
      this.btnLockToggle.classList.add('is-active');
      this.btnLockToggle.textContent = '解除定格';
    }

    this.memoryPhotoUrl = dataUrl;
    this.photoManualHidden = false;
    this.photoPopupImg.src = dataUrl;
    this.analytics.track('photo_embed');

    const cfg = FLOWERS[this.currentFlowerIdx];
    const dateStr = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    this.polaroidMeta.textContent = `${cfg.code} ${cfg.latin.split('·')[0].trim().toUpperCase()} · ${dateStr}`;

    this.updatePhotoDrawerStatus();
    this.togglePhotoDrawer(false);

    this.photoPopupCard.classList.remove('is-bloomed');
    this.photoPoppedOut = false;
    this.applyBloomStep(0, { source: 'silent' });
    this.showToast('合照已藏入花心！张开五指（或点底部「5」）即可绽现合照');
  }

  syncPhotoPopupState(step) {
    if (!this.sceneLocked || !this.memoryPhotoUrl) {
      this.hiddenMemoryPill.classList.remove('is-visible');
      this.hiddenMemoryPill.setAttribute('aria-hidden', 'true');
      return;
    }

    if (step >= 5 && !this.photoManualHidden) {
      this.hiddenMemoryPill.classList.remove('is-visible');
      this.hiddenMemoryPill.setAttribute('aria-hidden', 'true');
      if (!this.photoPoppedOut) {
        this.photoPoppedOut = true;
        this.photoPopupCard.classList.add('is-bloomed');
        this.photoPopupCard.setAttribute('aria-hidden', 'false');
        this.audio.playFusionChord();
      }
    } else {
      if (step <= 1) this.photoManualHidden = false;
      if (this.photoPoppedOut) {
        this.photoPoppedOut = false;
        this.photoPopupCard.classList.remove('is-bloomed');
        this.photoPopupCard.setAttribute('aria-hidden', 'true');
      }
      this.hiddenMemoryPill.classList.add('is-visible');
      this.hiddenMemoryPill.setAttribute('aria-hidden', 'false');
    }
  }

  /* ==================== 手势响应 ==================== */

  async startCameraGesture() {
    if (this.forceCameraFallback) {
      this.cameraReady = false;
      this.cameraFallbackEl.classList.remove('is-hidden');
      this.modeBadgeEl.textContent = '触控模式';
      this.modeBadgeEl.classList.remove('is-live');
      return;
    }

    if (!this.gestureController) {
      this.gestureController = new GestureController(this.cameraVideo, this.cameraOverlay, {
        onStatus: (msg) => {
          this.cameraStatusText.textContent = msg;
        },
        onReady: (label = '手势追踪中') => {
          this.cameraReady = true;
          this.cameraFallbackEl.classList.add('is-hidden');
          this.modeBadgeEl.textContent = label;
          this.modeBadgeEl.classList.add('is-live');
          this.showToast('手势已就绪：0–5 指逐瓣控开，成片模式挥手向任意方向开片，比 OK 藏照');
        },
        onFallback: (msg) => {
          this.cameraReady = false;
          this.cameraFallbackEl.classList.remove('is-hidden');
          this.cameraStatusText.textContent = msg;
          this.modeBadgeEl.textContent = '触控模式';
          this.modeBadgeEl.classList.remove('is-live');
        },
        onHandsFrame: (frame) => this.handleHandsFrame(frame),
      });
    }
    await this.gestureController.start();
  }

  handleHandsFrame(frame) {
    const hands = frame.hands || [];
    const events = frame.events || [];
    const okProgress = frame.okProgress || 0;

    for (const ev of events) {
      if (ev.type === 'OK_LOCK') {
        this.lockSceneForPhoto(true);
      } else if (ev.type === 'WAVE_DIR') {
        // 成片模式下挥手立即顺着挥动方向开出一片/一团花！
        if (this.bloomMode === 'field' && !this.sceneLocked) {
          this.spawnDirectionalField(ev.dirX, ev.dirY);
          const dirText = Math.abs(ev.dirX) >= Math.abs(ev.dirY)
            ? (ev.dirX > 0 ? '向右挥开一片花' : '向左挥开一片花')
            : (ev.dirY > 0 ? '向下挥开一片花' : '向上挥开一片花');
          if (this.gaugeHand2El) this.gaugeHand2El.textContent = dirText;
        }
      }
    }

    if (hands.length === 0) {
      if (this.gaugeHand2El) this.gaugeHand2El.textContent = '等待手掌 · 0–5指逐瓣开';
      return;
    }

    if (okProgress > 0.05) {
      const okPct = Math.round(okProgress * 100);
      if (this.gaugeTitleEl) this.gaugeTitleEl.textContent = `👌 OK 定格 ${okPct}%`;
      if (this.gaugeFillEl) this.gaugeFillEl.style.width = `${okPct}%`;
      if (this.gaugeHand2El) this.gaugeHand2El.textContent = '稳住 OK 即定格并打开藏照';
      return;
    }

    if (frame.fingerCount !== null && frame.fingerCount !== undefined) {
      if (frame.fingerCount !== this.currentBloomStep) {
        this.photoManualHidden = false;
        this.applyBloomStep(frame.fingerCount, { source: 'gesture' });
      } else {
        this.updateStepUI(frame.fingerCount);
      }
      if (this.gaugeHand2El) {
        this.gaugeHand2El.textContent = this.sceneLocked && this.memoryPhotoUrl
          ? '伸出 5 指满开即可弹出合照'
          : (this.bloomMode === 'field' ? '挥手向任意方向开一片 · OK藏照' : '0–5指逐瓣开 · 比 OK 藏照');
      }
    }
  }

  onStagePointerDown(e) {
    if (!this.entered) return;
    if (e.button !== undefined && e.button !== 0) return;
    this.audio.unlock();
    const rect = this.stageCanvas.getBoundingClientRect();
    this.pointerDown = true;
    this.pointerId = e.pointerId;
    this.swipeStart = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  onStagePointerUp(e) {
    if (!this.pointerDown || (e.pointerId !== undefined && e.pointerId !== this.pointerId)) return;
    this.pointerDown = false;
    this.pointerId = null;

    if (!this.swipeStart) return;
    const rect = this.stageCanvas.getBoundingClientRect();
    const dx = (e.clientX - rect.left) - this.swipeStart.x;
    const dy = (e.clientY - rect.top) - this.swipeStart.y;
    const dist = Math.hypot(dx, dy);

    if (this.bloomMode === 'field' && !this.sceneLocked && dist >= 36) {
      this.spawnDirectionalField(dx, dy, this.swipeStart.x, this.swipeStart.y);
    }
    this.swipeStart = null;
  }

  selectFlower(index, options = {}) {
    const safeIdx = Math.max(0, Math.min(FLOWERS.length - 1, index));
    const nextCfg = FLOWERS[safeIdx];
    this.currentFlowerIdx = safeIdx;
    this.isMixedBouquet = false;

    this.speciesNavEl.querySelectorAll('.species-tab').forEach((btn, i) => {
      btn.classList.toggle('active', i === safeIdx);
      if (i === safeIdx && btn.scrollIntoView) {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      }
    });

    this.updateEditorialCopy(nextCfg);
    this.analytics.track('flower_switch', { species: nextCfg.id });

    if (this.sceneLocked) {
      this.showToast(`花景已定格 · 当前花种已切为 ${nextCfg.name}`);
      return;
    }

    const { cx, cy } = this.getStageCenter();
    if (this.bloomMode === 'solo') {
      this.flowers = [new FlowerBloom(nextCfg, cx, cy, { sizeScale: 1.0 })];
    } else if (this.flowers.length > 0) {
      const isSeq = this.fieldStyle === 'sequential';
      this.flowers.forEach((f, i) => {
        f.setSpecies(nextCfg);
        f.spawnDelay = isSeq ? i * 0.11 : 0;
      });
    } else {
      this.spawnDirectionalField(1, -0.15);
    }

    this.currentBloomStep = 5;
    this.updateStepUI(5);
    this.chimeOpenLatched = true;
    this.audio.playBloomChime(nextCfg.chimeFreq);

    if (options.source !== 'silent') {
      this.showToast(`${nextCfg.code} · ${nextCfg.name}`);
    }
  }

  updateEditorialCopy(cfg) {
    if (this.editorialIndexEl) this.editorialIndexEl.textContent = `BLOOM / ${cfg.code}`;
    if (this.editorialScriptEl) this.editorialScriptEl.textContent = cfg.scriptPhrase;
    if (this.editorialNoteEl) this.editorialNoteEl.textContent = cfg.poeticNote;
    if (this.specimenCodeEl) this.specimenCodeEl.textContent = cfg.code;
    if (this.specimenNameEl) this.specimenNameEl.textContent = cfg.name;
    if (this.specimenLatinEl) this.specimenLatinEl.textContent = cfg.latin;
    if (this.specimenLangEl) this.specimenLangEl.textContent = cfg.language;
    if (this.specimenTagEl) this.specimenTagEl.textContent = cfg.scriptTag;
  }

  selectPaper(index) {
    const safeIdx = Math.max(0, Math.min(PAPER_THEMES.length - 1, index));
    if (safeIdx === this.currentPaperIdx) return;
    this.currentPaperIdx = safeIdx;
    const paper = PAPER_THEMES[safeIdx];

    this.paperStackEl.querySelectorAll('.bg-layer').forEach((layer, i) => {
      layer.classList.toggle('active', i === safeIdx);
    });
    this.paperDockEl.querySelectorAll('.paper-dot').forEach((dot, i) => {
      dot.classList.toggle('active', i === safeIdx);
    });

    document.body.classList.toggle('theme-night', Boolean(paper.isNight));
    this.showToast(`纸纹：${paper.name} · ${paper.enName}`);
  }

  showToast(text) {
    if (!this.toastEl || this.showcaseMode) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-visible');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
    }, 2400);
  }

  resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (this.welcomeFlowerCanvas) {
      const ww = window.innerWidth;
      const wh = window.innerHeight;
      this.welcomeFlowerCanvas.width = Math.round(ww * dpr);
      this.welcomeFlowerCanvas.height = Math.round(wh * dpr);
      this.welcomeFlowerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (this.stageEl && this.stageCanvas) {
      const rect = this.stageEl.getBoundingClientRect();
      const sw = Math.max(300, rect.width || window.innerWidth);
      const sh = Math.max(300, rect.height || window.innerHeight);
      this.stageCanvas.width = Math.round(sw * dpr);
      this.stageCanvas.height = Math.round(sh * dpr);
      this.stageCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (this.flowers.length === 1) {
        this.flowers[0].x = sw * 0.5;
        this.flowers[0].y = sh * 0.48;
        this.flowers[0].targetX = sw * 0.5;
        this.flowers[0].targetY = sh * 0.48;
      } else if (this.flowers.length > 1 && this.prevStageSize) {
        const dx = sw * 0.5 - this.prevStageSize.w * 0.5;
        const dy = sh * 0.48 - this.prevStageSize.h * 0.48;
        for (const f of this.flowers) {
          f.targetX += dx;
          f.targetY += dy;
          f.x += dx;
          f.y += dy;
        }
      }
      this.prevStageSize = { w: sw, h: sh };
    }

    if (this.cameraOverlay) {
      this.cameraOverlay.width = 640;
      this.cameraOverlay.height = 480;
    }
  }

  startLoop() {
    let lastTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      this.update(dt);
      this.render();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  update(dt) {
    if (!this.welcomeScreen.classList.contains('is-hidden') && this.welcomeBloom) {
      if (!this.welcomeDiving) {
        this.welcomeElapsed += dt;
        const t = Math.min(1, Math.max(0, (this.welcomeElapsed - 0.25) / 2.6));
        this.welcomeBloom.setManualOpenness(easeInOutCubic(t));
        const anchor = this.getWelcomeAnchorMetrics();
        this.welcomeBloom.x = anchor.x;
        this.welcomeBloom.y = anchor.y;
        this.welcomeBloom.targetX = anchor.x;
        this.welcomeBloom.targetY = anchor.y;
      } else {
        this.welcomeDiveProgress = Math.min(1, this.welcomeDiveProgress + dt / 1.05);
        const moveE = easeInOutCubic(Math.min(1, this.welcomeDiveProgress * 1.25));
        const cx = window.innerWidth * 0.5;
        const cy = window.innerHeight * 0.5;
        this.welcomeBloom.x = this.welcomeStartPos.x + (cx - this.welcomeStartPos.x) * moveE;
        this.welcomeBloom.y = this.welcomeStartPos.y + (cy - this.welcomeStartPos.y) * moveE;
        this.welcomeBloom.targetX = this.welcomeBloom.x;
        this.welcomeBloom.targetY = this.welcomeBloom.y;
        this.welcomeBloom.baseRotation = -0.04 + moveE * 0.14;

        const veilAlpha = Math.max(0, Math.min(1, (this.welcomeDiveProgress - 0.52) / 0.44));
        if (this.welcomeHeartVeil) {
          this.welcomeHeartVeil.style.opacity = String(veilAlpha);
        }
      }
      this.welcomeBloom.update(dt);
    }

    if (!this.entered) return;

    for (const f of this.flowers) {
      f.update(dt);
    }
  }

  render() {
    if (!this.welcomeScreen.classList.contains('is-hidden') && this.welcomeBloom) {
      const ww = window.innerWidth;
      const wh = window.innerHeight;
      this.welcomeFlowerCtx.clearRect(0, 0, ww, wh);
      const baseMetrics = this.welcomeDiving ? this.welcomeStartPos : this.getWelcomeAnchorMetrics();
      const baseScale = baseMetrics.size / 360;
      const diveZoom = this.welcomeDiving ? (1 + easeInQuart(this.welcomeDiveProgress) * 5.2) : 1;
      this.welcomeBloom.draw(this.welcomeFlowerCtx, baseScale * diveZoom, false, this.viewAngle);
    }

    if (!this.entered) return;

    const { w, h } = this.getStageCenter();
    const ctx = this.stageCtx;
    ctx.clearRect(0, 0, w, h);

    const isNight = Boolean(PAPER_THEMES[this.currentPaperIdx].isNight);
    const responsiveBase = Math.max(0.68, Math.min(1.22, Math.min(w, h) / 600));
    const effectiveScale = responsiveBase * this.globalSizeScale;

    for (const f of this.flowers) {
      f.draw(ctx, effectiveScale, isNight, this.viewAngle);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new NianHuaApp();
});
