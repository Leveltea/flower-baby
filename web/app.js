(() => {
  'use strict';

  const STORAGE_KEY = 'huabao_beauty_pet_v3';
  const DAY_MS = 86400000;
  const VALID_SCALES = [0.8, 1, 1.25, 1.5];

  // Official Beauty Kingdom 6 forms (3 Normal + 3 Miracle)
  // Stage duration rules:
  //   Stage 1 (婴儿 / 奇妙一阶): 7 days  (days 0..6  -> evolves at day 7)
  //   Stage 2 (成长 / 奇妙二阶): 14 days (days 7..20 -> evolves at day 21)
  //   Stage 3 (完美 / 奇妙三阶): 21 days (days 21..41 -> at day 42 Normal unlocks optional Miracle evolution!)
  const FORMS = {
    'normal-baby':     { label: '婴儿阶段',   chip: '美丽国 · 婴儿阶段',   miracle: false, swfDir: './assets/swf/beauty/normal-baby',     fallback: './assets/beauty/normal-baby.png' },
    'normal-growth':   { label: '成长阶段',   chip: '美丽国 · 成长阶段',   miracle: false, swfDir: './assets/swf/beauty/normal-growth',   fallback: './assets/beauty/normal-growth.png' },
    'normal-perfect':  { label: '完美阶段',   chip: '美丽国 · 完美阶段',   miracle: false, swfDir: './assets/swf/beauty/normal-perfect',  fallback: './assets/beauty/normal-perfect.png' },
    'miracle-baby':    { label: '奇妙一阶',   chip: '美丽国 · 奇妙一阶',   miracle: true,  swfDir: './assets/swf/beauty/miracle-baby',    fallback: './assets/beauty/miracle-baby.png' },
    'miracle-growth':  { label: '奇妙二阶',   chip: '美丽国 · 奇妙二阶',   miracle: true,  swfDir: './assets/swf/beauty/miracle-growth',  fallback: './assets/beauty/miracle-growth.png' },
    'miracle-perfect': { label: '奇妙三阶',   chip: '美丽国 · 奇妙三阶',   miracle: true,  swfDir: './assets/swf/beauty/miracle-perfect', fallback: './assets/beauty/miracle-perfect.png' }
  };

  const VALID_FORMS = Object.keys(FORMS);
  const IDLE_PHRASES = [
    '美丽湖东赏花中',
    '梳理玫瑰花瓣裙',
    '调配香甜花粉中',
    '收集晨露花蜜中'
  ];

  const DEFAULT_STATE = {
    name: '菲菲',
    autoGrow: true,
    isMiracle: false,
    manualForm: 'normal-baby',
    adoptedAt: Date.now(),
    miracleStartedAt: null,
    hunger: 86,
    clean: 90,
    mood: 88,
    health: 96,
    scale: 1,
    alwaysShowBar: false,
    muted: false,
    lastSavedAt: Date.now()
  };

  let state = { ...DEFAULT_STATE };
  let customAssets = {};
  let panelOpen = false;
  let activeTab = 'stats';
  let currentAction = null;
  let actionTimer = null;
  let fxInterval = null;
  let hoverHideTimer = null;
  let isDragging = false;
  let pointerDown = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastPointerX = 0;
  let swayResetTimer = null;
  let lastInteractionAt = Date.now();
  let phraseIndex = 0;
  let audioCtx = null;
  let rufflePlayer = null;
  let ruffleReady = false;
  let currentSwfUrl = '';

  // DOM References
  const appShell = document.getElementById('app-shell');
  const sidePanel = document.getElementById('side-panel');
  const panelCloseBtn = document.getElementById('panel-close-btn');
  const panelTabs = Array.from(document.querySelectorAll('.panel-tab'));
  const tabStats = document.getElementById('tab-stats');
  const tabGrowth = document.getElementById('tab-growth');
  const petCol = document.getElementById('pet-column');
  const stageEl = document.getElementById('pet-stage');
  const swayEl = document.getElementById('huabao-sway');
  const ruffleHostEl = document.getElementById('ruffle-host');
  const petVectorEl = document.getElementById('pet-vector');
  const moodBadgeEl = document.getElementById('mood-badge');
  const fxLayer = document.getElementById('fx-layer');
  const toastLayer = document.getElementById('toast-layer');
  const nameEl = document.getElementById('pet-name');
  const statusEl = document.getElementById('pet-status');
  const actionButtons = Array.from(document.querySelectorAll('.action-btn'));
  const metaStageChip = document.getElementById('meta-stage-chip');
  const barHunger = document.getElementById('bar-hunger');
  const barClean = document.getElementById('bar-clean');
  const barMood = document.getElementById('bar-mood');
  const barHealth = document.getElementById('bar-health');
  const barGrowth = document.getElementById('bar-growth');
  const valHunger = document.getElementById('val-hunger');
  const valClean = document.getElementById('val-clean');
  const valMood = document.getElementById('val-mood');
  const valHealth = document.getElementById('val-health');
  const growthLabelEl = document.getElementById('growth-label');
  const growthDaysTextEl = document.getElementById('growth-days-text');
  const growthHintEl = document.getElementById('growth-hint');
  const muteBtn = document.getElementById('mute-btn');
  const scaleButtons = Array.from(document.querySelectorAll('.scale-btn'));
  const stageButtons = Array.from(document.querySelectorAll('.stage-btn'));
  const autoGrowCheckbox = document.getElementById('auto-grow-checkbox');
  const toggleMiracleBtn = document.getElementById('toggle-miracle-btn');

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function postHostMessage(payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.petHost) {
        window.webkit.messageHandlers.petHost.postMessage(payload);
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ===== 7 / 14 / 21-Day Growth & Miracle Calculation =====
  function computeGrowthProgress() {
    const now = Date.now();
    const normalDays = Math.max(0, (now - state.adoptedAt) / DAY_MS);
    const miracleDays = state.isMiracle && state.miracleStartedAt
      ? Math.max(0, (now - state.miracleStartedAt) / DAY_MS)
      : 0;

    // 7d baby + 14d growth (day 21) + 21d perfect (day 42)
    const normalCanAwakenMiracle = normalDays >= 42;

    if (!state.autoGrow) {
      const f = FORMS[state.manualForm] || FORMS['normal-baby'];
      return {
        formId: state.manualForm,
        isMiracle: f.miracle,
        stageLabel: f.label,
        progressLabel: '手动预览形态',
        daysText: f.miracle ? '奇妙花宝' : '普通花宝',
        pct: 100,
        normalCanAwakenMiracle
      };
    }

    const prefix = state.isMiracle ? 'miracle' : 'normal';
    const elapsed = state.isMiracle ? miracleDays : normalDays;

    if (elapsed < 7) {
      const dayNum = Math.floor(elapsed) + 1;
      return {
        formId: `${prefix}-baby`,
        isMiracle: state.isMiracle,
        stageLabel: FORMS[`${prefix}-baby`].label,
        progressLabel: state.isMiracle ? '奇妙一阶进度' : '婴儿期进度',
        daysText: `第 ${dayNum} / 7 天`,
        pct: clamp((elapsed / 7) * 100, 6, 100),
        normalCanAwakenMiracle
      };
    }

    if (elapsed < 21) {
      const inStage = elapsed - 7;
      const dayNum = Math.floor(inStage) + 1;
      return {
        formId: `${prefix}-growth`,
        isMiracle: state.isMiracle,
        stageLabel: FORMS[`${prefix}-growth`].label,
        progressLabel: state.isMiracle ? '奇妙二阶进度' : '成长期进度',
        daysText: `第 ${dayNum} / 14 天`,
        pct: clamp((inStage / 14) * 100, 6, 100),
        normalCanAwakenMiracle
      };
    }

    const inPerfect = elapsed - 21;
    const dayNum = Math.min(21, Math.floor(inPerfect) + 1);
    const completed = inPerfect >= 21;
    return {
      formId: `${prefix}-perfect`,
      isMiracle: state.isMiracle,
      stageLabel: FORMS[`${prefix}-perfect`].label,
      progressLabel: completed
        ? (state.isMiracle ? '奇妙完美圆满' : '可觉醒奇妙花宝!')
        : (state.isMiracle ? '奇妙三阶进度' : '完美期进度'),
      daysText: completed ? '已满 21 天 ✿' : `第 ${dayNum} / 21 天`,
      pct: clamp((inPerfect / 21) * 100, 6, 100),
      normalCanAwakenMiracle
    };
  }

  // ===== Soft Synthesized Fairy Chimes =====
  function playChime(notes, volume = 0.075) {
    if (state.muted) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      notes.forEach(([freq, delay, dur]) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + delay);
        gain.gain.setValueAtTime(0.0001, now + delay);
        gain.gain.exponentialRampToValueAtTime(volume, now + delay + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + delay);
        osc.stop(now + delay + dur + 0.03);
      });
    } catch (_) {}
  }

  function playActionSound(action) {
    if (action === 'feed') {
      playChime([[523.25, 0, 0.13], [659.25, 0.09, 0.14], [783.99, 0.18, 0.2]]);
    } else if (action === 'clean') {
      playChime([[587.33, 0, 0.11], [739.99, 0.08, 0.11], [880, 0.16, 0.13], [1174.66, 0.24, 0.22]], 0.06);
    } else if (action === 'play') {
      playChime([[659.25, 0, 0.09], [783.99, 0.08, 0.09], [987.77, 0.16, 0.11], [1046.5, 0.25, 0.24]], 0.07);
    } else if (action === 'pet') {
      playChime([[698.46, 0, 0.13], [880, 0.1, 0.2]], 0.06);
    }
  }

  // ===== Persistence & Layout Sync =====
  function saveState() {
    state.lastSavedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
    postHostMessage({ type: 'saveState', state });
  }

  function syncWindowLayout() {
    document.documentElement.style.setProperty('--pet-scale', String(state.scale));
    appShell.dataset.panelOpen = panelOpen ? 'true' : 'false';
    sidePanel.classList.toggle('hidden', !panelOpen);
    postHostMessage({ type: 'setLayout', panelOpen, scale: state.scale });
  }

  function applyLoadedState(raw) {
    if (!raw || typeof raw !== 'object') return;
    const scale = VALID_SCALES.includes(Number(raw.scale)) ? Number(raw.scale) : DEFAULT_STATE.scale;
    const manualForm = VALID_FORMS.includes(raw.manualForm) ? raw.manualForm : DEFAULT_STATE.manualForm;

    const merged = {
      ...DEFAULT_STATE,
      ...raw,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 10) : DEFAULT_STATE.name,
      autoGrow: raw.autoGrow === undefined ? DEFAULT_STATE.autoGrow : Boolean(raw.autoGrow),
      isMiracle: Boolean(raw.isMiracle),
      manualForm,
      adoptedAt: Number(raw.adoptedAt) || Date.now(),
      miracleStartedAt: raw.miracleStartedAt ? Number(raw.miracleStartedAt) : null,
      scale,
      alwaysShowBar: Boolean(raw.alwaysShowBar),
      hunger: clamp(Number(raw.hunger ?? DEFAULT_STATE.hunger), 0, 100),
      clean: clamp(Number(raw.clean ?? DEFAULT_STATE.clean), 0, 100),
      mood: clamp(Number(raw.mood ?? DEFAULT_STATE.mood), 0, 100),
      health: clamp(Number(raw.health ?? DEFAULT_STATE.health), 0, 100),
      muted: Boolean(raw.muted)
    };

    const elapsedHours = Math.max(0, (Date.now() - Number(raw.lastSavedAt || Date.now())) / 3600000);
    if (elapsedHours > 0.25) {
      merged.hunger = Math.round(clamp(merged.hunger - Math.min(35, elapsedHours * 4), 22, 100));
      merged.clean = Math.round(clamp(merged.clean - Math.min(30, elapsedHours * 3), 25, 100));
      merged.mood = Math.round(clamp(merged.mood - Math.min(28, elapsedHours * 3), 28, 100));
      if (merged.hunger < 35 || merged.clean < 35) {
        merged.health = Math.round(clamp(merged.health - Math.min(20, elapsedHours * 2), 40, 100));
      }
    }

    state = merged;
    renderAll();
    syncWindowLayout();
  }

  // ===== Hover Reveal Logic =====
  function revealTools() {
    clearTimeout(hoverHideTimer);
    appShell.classList.add('tools-visible');
  }

  function scheduleHideTools() {
    clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => {
      if (!panelOpen && !isDragging && nameEl.getAttribute('contenteditable') !== 'true') {
        appShell.classList.remove('tools-visible');
      }
    }, 260);
  }

  petCol.addEventListener('mouseenter', revealTools);
  petCol.addEventListener('mouseleave', scheduleHideTools);
  sidePanel.addEventListener('mouseenter', revealTools);
  sidePanel.addEventListener('mouseleave', scheduleHideTools);

  // ===== Visual State & Rendering =====
  function computePassiveState() {
    if (state.hunger < 32 || state.mood < 28 || state.health < 45) return 'hungry';
    if (Date.now() - lastInteractionAt > 240000) return 'sleep';
    return 'idle';
  }

  function computeStatusInfo() {
    if (currentAction === 'feed') return { text: '咔嚓吃莲蓬~', attention: false };
    if (currentAction === 'clean') return { text: '露珠泡泡浴~', attention: false };
    if (currentAction === 'play') return { text: '花仙魔法转圈~', attention: false };
    if (currentAction === 'pet') return { text: '开心蹭蹭主人', attention: false };
    if (isDragging) return { text: '飞高高啦!', attention: false };

    if (state.health < 45) return { text: '快去孤儿院啦!', attention: true };
    if (state.hunger < 35) return { text: '想吃莲蓬啦', attention: true };
    if (state.clean < 35) return { text: '花粉沾满翅膀啦', attention: true };
    if (state.mood < 35) return { text: '想玩花仙魔法球', attention: true };
    if (computePassiveState() === 'sleep') return { text: '花蕊里打盹 zZ', attention: false };

    return { text: IDLE_PHRASES[phraseIndex % IDLE_PHRASES.length], attention: false };
  }

  function initRufflePlayer() {
    if (rufflePlayer || !window.RufflePlayer) return;
    try {
      const ruffle = window.RufflePlayer.newest();
      if (!ruffle) return;
      rufflePlayer = ruffle.createPlayer();
      ruffleHostEl.innerHTML = '';
      ruffleHostEl.appendChild(rufflePlayer);
      ruffleReady = true;
    } catch (_) {
      ruffleReady = false;
    }
  }

  function resolveOfficialSwf(formId, visualState) {
    const meta = FORMS[formId] || FORMS['normal-baby'];
    const dir = meta.swfDir;
    // Care actions (feed / clean / play) all play native 500x400 centered game Flash animations!
    if (visualState === 'feed')  return { url: `${dir}/feed.swf`,  wideCenter: true,  nativeAction: true };
    if (visualState === 'clean') return { url: `${dir}/clean.swf`, wideCenter: true,  nativeAction: true };
    if (visualState === 'play')  return { url: `${dir}/play.swf`,  wideCenter: true,  nativeAction: true };

    // Normal stages have compact init SWFs for happy / hungry / dirty / normal
    if (!meta.miracle) {
      if (visualState === 'pet')    return { url: `${dir}/happy.swf`,  wideCenter: false, nativeAction: false };
      if (visualState === 'hungry') return { url: `${dir}/hungry.swf`, wideCenter: false, nativeAction: false };
      if (state.clean < 38)         return { url: `${dir}/dirty.swf`,  wideCenter: false, nativeAction: false };
      return { url: `${dir}/normal.swf`, wideCenter: false, nativeAction: false };
    }

    // Miracle stages use tightly-framed big.swf as normal.swf for idle/pet/hungry/dirty
    return { url: `${dir}/normal.swf`, wideCenter: false, nativeAction: false };
  }

  function updateVisualBody(formId, visualState) {
    const customUrl = customAssets[visualState] || customAssets[formId] || customAssets.idle;
    if (customUrl) {
      ruffleHostEl.classList.add('hidden');
      petCol.classList.remove('swf-native-action');
      petVectorEl.classList.remove('hidden');
      if (petVectorEl.getAttribute('src') !== customUrl) petVectorEl.setAttribute('src', customUrl);
      return;
    }

    if (!ruffleReady) initRufflePlayer();

    if (ruffleReady && rufflePlayer) {
      petVectorEl.classList.add('hidden');
      ruffleHostEl.classList.remove('hidden');
      const swf = resolveOfficialSwf(formId, visualState);
      ruffleHostEl.classList.toggle('swf-wide-center', swf.wideCenter);
      petCol.classList.toggle('swf-native-action', swf.nativeAction);

      if (currentSwfUrl !== swf.url) {
        currentSwfUrl = swf.url;
        rufflePlayer.load({
          url: swf.url,
          wmode: 'transparent',
          backgroundColor: null,
          autoplay: 'on',
          unmuteOverlay: 'hidden',
          contextMenu: 'off',
          splashScreen: false,
          preloader: false,
          letterbox: 'off',
          scale: 'showAll',
          quality: 'high'
        }).catch(() => {
          // Graceful fallback to PNG if SWF fails to load
          ruffleHostEl.classList.add('hidden');
          petCol.classList.remove('swf-native-action');
          petVectorEl.classList.remove('hidden');
          const fb = (FORMS[formId] || FORMS['normal-baby']).fallback;
          petVectorEl.setAttribute('src', fb);
        });
      }
      return;
    }

    // Browser file:// fallback
    ruffleHostEl.classList.add('hidden');
    petCol.classList.remove('swf-native-action');
    petVectorEl.classList.remove('hidden');
    const fb = (FORMS[formId] || FORMS['normal-baby']).fallback;
    if (petVectorEl.getAttribute('src') !== fb) petVectorEl.setAttribute('src', fb);
  }

  function applyCustomIcons() {
    document.querySelectorAll('.custom-btn-icon').forEach((img) => {
      const slot = img.dataset.iconSlot;
      const svg = img.parentElement.querySelector('.btn-svg');
      if (slot && customAssets[slot]) {
        img.src = customAssets[slot];
        img.classList.remove('hidden');
        if (svg) svg.classList.add('hidden');
      } else {
        img.classList.add('hidden');
        if (svg) svg.classList.remove('hidden');
      }
    });
  }

  function renderAll() {
    const g = computeGrowthProgress();
    const formMeta = FORMS[g.formId] || FORMS['normal-baby'];
    const visualState = isDragging ? 'drag' : (currentAction || computePassiveState());

    appShell.classList.toggle('always-show-bar', state.alwaysShowBar);
    petCol.dataset.state = visualState;
    petCol.dataset.miracle = g.isMiracle ? 'true' : 'false';

    // Render pure-vector Beauty Huabao SVG (or optional user custom override)
    updateVisualBody(g.formId, visualState);

    // Subtle floating mood badge for hungry/dirty/sleep when not in an active animation
    if (!currentAction && !isDragging) {
      if (state.hunger < 35) {
        moodBadgeEl.textContent = '想吃莲蓬';
        moodBadgeEl.classList.remove('hidden');
      } else if (state.clean < 35) {
        moodBadgeEl.textContent = '想洗香香';
        moodBadgeEl.classList.remove('hidden');
      } else if (visualState === 'sleep') {
        moodBadgeEl.textContent = 'zZ';
        moodBadgeEl.classList.remove('hidden');
      } else {
        moodBadgeEl.classList.add('hidden');
      }
    } else {
      moodBadgeEl.classList.add('hidden');
    }

    // Caption badge
    if (nameEl.getAttribute('contenteditable') !== 'true') {
      nameEl.textContent = state.name;
    }
    const statusInfo = computeStatusInfo();
    statusEl.textContent = statusInfo.text;
    statusEl.dataset.attention = statusInfo.attention ? 'true' : 'false';

    // Tab 1: Stats & Growth Progress
    metaStageChip.textContent = formMeta.chip;
    barHunger.style.width = `${state.hunger}%`;
    barClean.style.width = `${state.clean}%`;
    barMood.style.width = `${state.mood}%`;
    barHealth.style.width = `${state.health}%`;
    valHunger.textContent = String(Math.round(state.hunger));
    valClean.textContent = String(Math.round(state.clean));
    valMood.textContent = String(Math.round(state.mood));
    valHealth.textContent = String(Math.round(state.health));

    growthLabelEl.textContent = g.progressLabel;
    growthDaysTextEl.textContent = g.daysText;
    barGrowth.style.width = `${g.pct}%`;

    // Tab 2: Stage buttons & Miracle evolution toggle
    autoGrowCheckbox.checked = state.autoGrow;
    stageButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.form === g.formId);
    });

    toggleMiracleBtn.classList.toggle('is-miracle', g.isMiracle);
    toggleMiracleBtn.textContent = g.isMiracle ? '切回普通' : '觉醒奇妙';
    if (state.autoGrow) {
      if (state.isMiracle) {
        growthHintEl.textContent = '当前处于奇妙花宝按天成长中（7 / 14 / 21 天），随时可切回普通形态或手动预览。';
      } else if (g.normalCanAwakenMiracle) {
        growthHintEl.textContent = '普通完美阶段已满 21 天！可点击右上角「觉醒奇妙」开启奇妙花宝成长。';
      } else {
        const daysLeft = Math.max(1, Math.ceil(42 - (Date.now() - state.adoptedAt) / DAY_MS));
        growthHintEl.textContent = `按真实天数成长（7/14/21天），距完美满21天可选觉醒奇妙还有约 ${daysLeft} 天；点任意阶段可立刻预览。`;
      }
    } else {
      growthHintEl.textContent = '当前为手动形态模式（可自由体验全部 6 个官方阶段）；勾选右上角「按天成长」恢复计时。';
    }

    // Controls active states
    muteBtn.textContent = state.muted ? '🔕' : '🔔';
    scaleButtons.forEach((btn) => btn.classList.toggle('is-active', Number(btn.dataset.scale) === state.scale));
    actionButtons.forEach((btn) => {
      const a = btn.dataset.action;
      btn.classList.toggle('is-active', (a === 'panel' && panelOpen) || a === currentAction);
    });
  }

  // ===== Particles & Toasts =====
  function showToast(text) {
    const pill = document.createElement('div');
    pill.className = 'toast-pill';
    pill.textContent = text;
    toastLayer.appendChild(pill);
    setTimeout(() => pill.remove(), 1500);
  }

  function spawnSymbolParticle(symbol, x, y, dx, dy, color, size = 13, dur = 1.15) {
    const el = document.createElement('span');
    el.className = 'fx-particle';
    el.textContent = symbol;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.fontSize = `${size}px`;
    el.style.color = color;
    el.style.setProperty('--dx', `${dx}px`);
    el.style.setProperty('--dy', `${dy}px`);
    el.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 60)}deg`);
    el.style.setProperty('--dur', `${dur}s`);
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), dur * 1000 + 80);
  }

  function spawnBubble(x, y) {
    const el = document.createElement('span');
    el.className = 'fx-bubble';
    const sz = 8 + Math.random() * 11;
    el.style.width = `${sz}px`;
    el.style.height = `${sz}px`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 34)}px`);
    el.style.setProperty('--dy', `${-44 - Math.round(Math.random() * 34)}px`);
    el.style.setProperty('--dur', `${1.05 + Math.random() * 0.45}s`);
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1550);
  }

  function spawnWaterDrop(x, y) {
    const el = document.createElement('span');
    el.className = 'fx-drop';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 720);
  }

  function startActionFx(action) {
    stopActionFx();
    const emitBurst = () => {
      if (action === 'feed') {
        const syms = ['♥', '✦', '✿'];
        const cols = ['#ff73a5', '#ffc857', '#ff99bd'];
        for (let i = 0; i < 2; i++) {
          const i0 = Math.floor(Math.random() * syms.length);
          spawnSymbolParticle(syms[i0], 62 + Math.random() * 44, 56 + Math.random() * 20, (Math.random() - 0.5) * 38, -38 - Math.random() * 24, cols[i0], 13);
        }
      } else if (action === 'clean') {
        for (let i = 0; i < 3; i++) spawnWaterDrop(86 + Math.random() * 26, 26 + Math.random() * 12);
        for (let i = 0; i < 2; i++) spawnBubble(44 + Math.random() * 76, 62 + Math.random() * 44);
      } else if (action === 'play') {
        const syms = ['✿', '♪', '✦', '❀'];
        const cols = ['#ff7aa8', '#ffd166', '#ff9ec9', '#c78cff'];
        for (let i = 0; i < 3; i++) {
          const i0 = Math.floor(Math.random() * syms.length);
          spawnSymbolParticle(syms[i0], 38 + Math.random() * 88, 46 + Math.random() * 54, (Math.random() - 0.5) * 54, -36 - Math.random() * 34, cols[i0], 13, 1.25);
        }
      } else if (action === 'pet') {
        for (let i = 0; i < 2; i++) {
          spawnSymbolParticle(i === 0 ? '♥' : '✿', 54 + Math.random() * 52, 44 + Math.random() * 20, (Math.random() - 0.5) * 34, -36 - Math.random() * 22, '#ff6e9f', 13);
        }
      }
    };
    emitBurst();
    fxInterval = setInterval(emitBurst, 340);
  }

  function stopActionFx() {
    if (fxInterval) {
      clearInterval(fxInterval);
      fxInterval = null;
    }
  }

  // ===== Care Actions =====
  function triggerAction(action) {
    if (action === 'panel') {
      togglePanel();
      return;
    }

    lastInteractionAt = Date.now();
    if (actionTimer) {
      clearTimeout(actionTimer);
      actionTimer = null;
    }

    currentAction = action;
    playActionSound(action);

    let duration = 2600;
    if (action === 'feed') {
      duration = 4800;
      const before = state.hunger;
      state.hunger = clamp(state.hunger + 25, 0, 100);
      state.mood = clamp(state.mood + 5, 0, 100);
      state.health = clamp(state.health + 4, 0, 100);
      const gained = Math.round(state.hunger - before);
      showToast(gained > 0 ? `莲蓬 饱食 +${gained}` : '已经吃得饱饱啦~');
    } else if (action === 'clean') {
      duration = 5200;
      const before = state.clean;
      state.clean = clamp(state.clean + 30, 0, 100);
      state.mood = clamp(state.mood + 6, 0, 100);
      state.health = clamp(state.health + 5, 0, 100);
      const gained = Math.round(state.clean - before);
      showToast(gained > 0 ? `清洁 +${gained} · 香喷喷` : '翅膀已经亮晶晶啦~');
    } else if (action === 'play') {
      duration = 5200;
      const before = state.mood;
      state.mood = clamp(state.mood + 25, 0, 100);
      state.hunger = clamp(state.hunger - 3, 0, 100);
      state.health = clamp(state.health + 3, 0, 100);
      const gained = Math.round(state.mood - before);
      showToast(gained > 0 ? `心情 +${gained} · 好开心!` : '美丽湖东最开心啦!');
    } else if (action === 'pet') {
      duration = 2400;
      const before = state.mood;
      state.mood = clamp(state.mood + 14, 0, 100);
      const gained = Math.round(state.mood - before);
      showToast(gained > 0 ? `心情 +${gained} · 贴贴~` : '最喜欢主人啦~');
    }

    startActionFx(action);
    renderAll();
    saveState();

    actionTimer = setTimeout(() => {
      currentAction = null;
      stopActionFx();
      renderAll();
    }, duration);
  }

  // ===== Side Panel Toggle & Tabs =====
  function setPanelOpen(open, tabName) {
    panelOpen = Boolean(open);
    if (tabName) switchTab(tabName);
    if (panelOpen) revealTools();
    syncWindowLayout();
    renderAll();
  }

  function togglePanel(tabName) {
    setPanelOpen(!panelOpen, tabName);
  }

  function switchTab(tabName) {
    activeTab = tabName === 'growth' ? 'growth' : 'stats';
    panelTabs.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.tab === activeTab));
    tabStats.classList.toggle('hidden', activeTab !== 'stats');
    tabGrowth.classList.toggle('hidden', activeTab !== 'growth');
  }

  panelTabs.forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  panelCloseBtn.addEventListener('click', () => setPanelOpen(false));

  // ===== Form & Evolution Controls =====
  function setManualForm(formId) {
    if (!VALID_FORMS.includes(formId)) return;
    state.autoGrow = false;
    state.manualForm = formId;
    state.isMiracle = FORMS[formId].miracle;
    playChime([[783.99, 0, 0.12], [1046.5, 0.08, 0.2]], 0.06);
    showToast(`切换：${FORMS[formId].label}`);
    renderAll();
    saveState();
  }

  function toggleMiracleForm() {
    const g = computeGrowthProgress();
    if (g.isMiracle) {
      // Return to Normal form
      state.isMiracle = false;
      if (!state.autoGrow) {
        state.manualForm = state.manualForm.replace('miracle-', 'normal-');
      }
      playChime([[783.99, 0, 0.12], [659.25, 0.1, 0.18]], 0.06);
      showToast('已切回普通美丽花宝');
    } else {
      // Awaken into Miracle Huabao!
      state.isMiracle = true;
      if (!state.miracleStartedAt) state.miracleStartedAt = Date.now();
      if (!state.autoGrow) {
        state.manualForm = state.manualForm.replace('normal-', 'miracle-');
      }
      playChime([[659.25, 0, 0.1], [783.99, 0.09, 0.1], [1046.5, 0.18, 0.26]], 0.075);
      showToast('✨ 觉醒为奇妙花宝!');
    }
    renderAll();
    saveState();
  }

  stageButtons.forEach((btn) => btn.addEventListener('click', () => setManualForm(btn.dataset.form)));
  toggleMiracleBtn.addEventListener('click', toggleMiracleForm);

  autoGrowCheckbox.addEventListener('change', () => {
    state.autoGrow = autoGrowCheckbox.checked;
    if (state.autoGrow && state.isMiracle && !state.miracleStartedAt) {
      state.miracleStartedAt = Date.now();
    }
    showToast(state.autoGrow ? '已开启 7/14/21 天自动成长' : '已切换为手动预览模式');
    renderAll();
    saveState();
  });

  // ===== Quick Bar, Scale, Mute, Name Edit =====
  actionButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerAction(btn.dataset.action);
    });
  });

  statusEl.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePanel('stats');
  });

  stageEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    togglePanel('stats');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panelOpen) setPanelOpen(false);
  });

  function setScale(nextScale) {
    const num = Number(nextScale);
    if (!VALID_SCALES.includes(num)) return;
    state.scale = num;
    syncWindowLayout();
    renderAll();
    saveState();
  }

  scaleButtons.forEach((btn) => btn.addEventListener('click', () => setScale(btn.dataset.scale)));

  muteBtn.addEventListener('click', () => {
    state.muted = !state.muted;
    renderAll();
    saveState();
    if (!state.muted) playChime([[880, 0, 0.14]], 0.06);
  });

  nameEl.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    nameEl.setAttribute('contenteditable', 'true');
    nameEl.focus();
    const range = document.createRange();
    range.selectNodeContents(nameEl);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });

  function commitNameEdit() {
    if (nameEl.getAttribute('contenteditable') !== 'true') return;
    nameEl.removeAttribute('contenteditable');
    const cleaned = nameEl.textContent.trim().slice(0, 10);
    state.name = cleaned || DEFAULT_STATE.name;
    renderAll();
    saveState();
  }

  nameEl.addEventListener('blur', commitNameEdit);
  nameEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitNameEdit();
    } else if (e.key === 'Escape') {
      nameEl.removeAttribute('contenteditable');
      renderAll();
    }
  });

  // ===== Dragging & Click Pet =====
  stageEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pointerDown = true;
    isDragging = false;
    dragStartX = e.screenX;
    dragStartY = e.screenY;
    lastPointerX = e.screenX;
    stageEl.setPointerCapture(e.pointerId);
    postHostMessage({ type: 'dragPrepare' });
  });

  stageEl.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    const dist = Math.hypot(e.screenX - dragStartX, e.screenY - dragStartY);
    if (!isDragging && dist > 5) {
      isDragging = true;
      if (panelOpen) setPanelOpen(false);
      if (actionTimer) {
        clearTimeout(actionTimer);
        actionTimer = null;
      }
      currentAction = null;
      stopActionFx();
      postHostMessage({ type: 'dragStart' });
      renderAll();
    }

    if (isDragging) {
      const vx = e.screenX - lastPointerX;
      lastPointerX = e.screenX;
      const tilt = clamp(-vx * 1.15, -18, 18);
      swayEl.style.transform = `rotate(${tilt.toFixed(1)}deg)`;
      clearTimeout(swayResetTimer);
      swayResetTimer = setTimeout(() => {
        swayEl.style.transform = 'rotate(0deg)';
      }, 120);
      postHostMessage({ type: 'dragMove' });
    }
  });

  function finishPointer(e) {
    if (!pointerDown) return;
    pointerDown = false;
    try { stageEl.releasePointerCapture(e.pointerId); } catch (_) {}

    if (isDragging) {
      isDragging = false;
      swayEl.style.transform = 'rotate(0deg)';
      postHostMessage({ type: 'dragEnd' });
      lastInteractionAt = Date.now();
      renderAll();
    } else {
      triggerAction('pet');
    }
  }

  stageEl.addEventListener('pointerup', finishPointer);
  stageEl.addEventListener('pointercancel', finishPointer);

  // ===== Organic Blink, Ambient Phrase Cycle & Live Gentle Decay =====
  function scheduleNextBlink() {
    setTimeout(() => {
      if (!currentAction && !isDragging && computePassiveState() === 'idle') {
        petCol.classList.add('is-blinking');
        setTimeout(() => {
          petCol.classList.remove('is-blinking');
          if (Math.random() < 0.25) {
            setTimeout(() => {
              petCol.classList.add('is-blinking');
              setTimeout(() => petCol.classList.remove('is-blinking'), 100);
            }, 120);
          }
        }, 110);
      }
      scheduleNextBlink();
    }, 2600 + Math.random() * 3200);
  }
  scheduleNextBlink();

  setInterval(() => {
    phraseIndex += 1;
    if (!currentAction && !isDragging) renderAll();
  }, 10000);

  setInterval(() => {
    state.hunger = clamp(state.hunger - 1, 0, 100);
    state.clean = clamp(state.clean - 0.6, 0, 100);
    state.mood = clamp(state.mood - 0.7, 0, 100);
    if (state.hunger < 30 || state.clean < 30) {
      state.health = clamp(state.health - 0.8, 0, 100);
    } else if (state.hunger > 70 && state.clean > 70) {
      state.health = clamp(state.health + 0.5, 0, 100);
    }
    renderAll();
    saveState();
  }, 120000);

  // ===== Native macOS Host Bridge Hooks =====
  window.__huabaoLoadState = function (savedState) {
    applyLoadedState(savedState);
  };

  window.__huabaoSetPanelSide = function (side) {
    appShell.dataset.panelSide = side === 'right' ? 'right' : 'left';
  };

  window.__huabaoSetForm = function (formId) {
    setManualForm(formId);
  };

  window.__huabaoSetScale = function (scale) {
    setScale(scale);
  };

  window.__huabaoSetAlwaysShowBar = function (flag) {
    state.alwaysShowBar = Boolean(flag);
    renderAll();
    saveState();
  };

  window.__huabaoTriggerAction = function (action) {
    triggerAction(action);
  };

  window.__huabaoApplyCustomAssets = function (assetMap) {
    customAssets = assetMap && typeof assetMap === 'object' ? assetMap : {};
    applyCustomIcons();
    renderAll();
  };

  // Init
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) applyLoadedState(JSON.parse(saved));
  } catch (_) {}
  renderAll();
  syncWindowLayout();
  postHostMessage({ type: 'ready' });
})();
