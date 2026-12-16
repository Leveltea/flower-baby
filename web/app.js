(() => {
  'use strict';

  const STORAGE_KEY = 'huabao_pet_state_v1';
  const VALID_COLORS = ['pink', 'blue', 'yellow', 'purple'];
  const IDLE_PHRASES = [
    '花语陪伴',
    '拉贝尔微风',
    '安心陪伴中',
    '静静守着你',
    '花瓣轻轻飘'
  ];

  const DEFAULT_STATE = {
    name: '露露',
    color: 'pink',
    hunger: 85,
    clean: 90,
    mood: 88,
    exp: 0,
    muted: false,
    lastSavedAt: Date.now()
  };

  let state = { ...DEFAULT_STATE };
  let customAssets = {};
  let currentAction = null;
  let actionTimer = null;
  let fxInterval = null;
  let isDragging = false;
  let pointerDown = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastPointerX = 0;
  let swayResetTimer = null;
  let lastInteractionAt = Date.now();
  let phraseIndex = 0;
  let audioCtx = null;

  // DOM References
  const rootEl = document.getElementById('pet-root');
  const stageEl = document.getElementById('pet-stage');
  const rigEl = document.getElementById('huabao-rig');
  const swayEl = document.getElementById('huabao-sway');
  const customSpriteEl = document.getElementById('custom-sprite');
  const fxLayer = document.getElementById('fx-layer');
  const toastLayer = document.getElementById('toast-layer');
  const nameEl = document.getElementById('pet-name');
  const statusEl = document.getElementById('pet-status');
  const quickBarEl = document.getElementById('quick-bar');
  const popoverEl = document.getElementById('mini-popover');
  const levelBadgeEl = document.getElementById('level-badge');
  const muteBtn = document.getElementById('mute-btn');
  const barHunger = document.getElementById('bar-hunger');
  const barClean = document.getElementById('bar-clean');
  const barMood = document.getElementById('bar-mood');
  const valHunger = document.getElementById('val-hunger');
  const valClean = document.getElementById('val-clean');
  const valMood = document.getElementById('val-mood');
  const actionButtons = Array.from(document.querySelectorAll('.action-btn'));
  const colorDots = Array.from(document.querySelectorAll('.color-dot'));

  function clamp(num, min, max) {
    return Math.max(min, Math.min(max, num));
  }

  function postHostMessage(payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.petHost) {
        window.webkit.messageHandlers.petHost.postMessage(payload);
        return true;
      }
    } catch (_) {
      // Fallback gracefully when running in regular browser preview
    }
    return false;
  }

  // ===== Soft Synthesized Fairy Chimes (Web Audio API, no external MP3 required) =====
  function playChime(notes, volume = 0.08) {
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
    } catch (_) {
      // Ignore autoplay errors
    }
  }

  function playActionSound(action) {
    if (action === 'feed') {
      playChime([[523.25, 0, 0.14], [659.25, 0.1, 0.16], [783.99, 0.2, 0.22]]);
    } else if (action === 'clean') {
      playChime([[587.33, 0, 0.12], [739.99, 0.08, 0.12], [880, 0.16, 0.14], [1174.66, 0.24, 0.24]], 0.065);
    } else if (action === 'play') {
      playChime([[659.25, 0, 0.1], [783.99, 0.09, 0.1], [987.77, 0.18, 0.12], [1046.5, 0.28, 0.26]], 0.075);
    } else if (action === 'pet') {
      playChime([[698.46, 0, 0.15], [880, 0.11, 0.24]], 0.065);
    }
  }

  // ===== Persistence =====
  function saveState() {
    state.lastSavedAt = Date.now();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore storage quota / file-origin restrictions
    }
    postHostMessage({ type: 'saveState', state });
  }

  function applyLoadedState(raw) {
    if (!raw || typeof raw !== 'object') return;
    const merged = {
      ...DEFAULT_STATE,
      ...raw,
      color: VALID_COLORS.includes(raw.color) ? raw.color : DEFAULT_STATE.color,
      hunger: clamp(Number(raw.hunger ?? DEFAULT_STATE.hunger), 0, 100),
      clean: clamp(Number(raw.clean ?? DEFAULT_STATE.clean), 0, 100),
      mood: clamp(Number(raw.mood ?? DEFAULT_STATE.mood), 0, 100),
      exp: Math.max(0, Number(raw.exp ?? 0)),
      muted: Boolean(raw.muted),
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 12) : DEFAULT_STATE.name
    };

    // Gentle offline decay (capped so returning always feels welcoming)
    const elapsedHours = Math.max(0, (Date.now() - Number(raw.lastSavedAt || Date.now())) / 3600000);
    if (elapsedHours > 0.25) {
      merged.hunger = Math.round(clamp(merged.hunger - Math.min(35, elapsedHours * 4.5), 22, 100));
      merged.clean = Math.round(clamp(merged.clean - Math.min(30, elapsedHours * 3.0), 25, 100));
      merged.mood = Math.round(clamp(merged.mood - Math.min(28, elapsedHours * 3.2), 28, 100));
    }

    state = merged;
    renderAll();
  }

  function loadInitialState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) applyLoadedState(JSON.parse(saved));
    } catch (_) {
      // ignore
    }
    renderAll();
    postHostMessage({ type: 'ready' });
  }

  // ===== Level / Stage Calculation =====
  function getStageInfo() {
    const level = Math.floor(state.exp / 35) + 1;
    let stageName = '花苞花宝';
    if (level >= 8) stageName = '绽放花宝';
    else if (level >= 4) stageName = '成长花宝';
    else if (level >= 2) stageName = '幼年花宝';
    return { level, stageName };
  }

  // ===== Visual State & Sprite Switching =====
  function computePassiveState() {
    if (state.hunger < 32 || state.mood < 28) return 'hungry';
    const idleMs = Date.now() - lastInteractionAt;
    if (idleMs > 180000) return 'sleep';
    return 'idle';
  }

  function computeStatusPhrase() {
    if (currentAction === 'feed') return '咕嘟喝花露~';
    if (currentAction === 'clean') return '洗香香泡泡浴~';
    if (currentAction === 'play') return '开心转圈中~';
    if (currentAction === 'pet') return '好喜欢主人~';
    if (isDragging) return '哇~飞起来啦!';

    if (state.hunger < 32) return '肚子咕咕叫啦';
    if (state.clean < 35) return '想洗泡泡澡啦';
    if (state.mood < 35) return '陪我玩一会儿嘛';
    if (computePassiveState() === 'sleep') return '轻轻打盹中 zZ';
    return IDLE_PHRASES[phraseIndex % IDLE_PHRASES.length];
  }

  function updateCustomSprite(visualState) {
    const url =
      customAssets[visualState] ||
      (visualState === 'hungry' ? customAssets.sleep : null) ||
      customAssets.idle;

    if (url) {
      rigEl.classList.add('hidden');
      customSpriteEl.classList.remove('hidden');
      if (customSpriteEl.src !== url) {
        customSpriteEl.src = url;
      }
    } else {
      customSpriteEl.classList.add('hidden');
      rigEl.classList.remove('hidden');
    }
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
    // Theme color
    VALID_COLORS.forEach((c) => document.body.classList.toggle(`theme-${c}`, state.color === c));
    colorDots.forEach((dot) => dot.classList.toggle('active', dot.dataset.color === state.color));

    // Visual state
    const visualState = isDragging ? 'drag' : (currentAction || computePassiveState());
    rootEl.dataset.state = visualState;
    rootEl.classList.toggle('is-dirty', state.clean < 40 && currentAction !== 'clean');

    updateCustomSprite(visualState);

    // Name & Status
    if (nameEl.getAttribute('contenteditable') !== 'true') {
      nameEl.textContent = state.name;
    }
    statusEl.textContent = computeStatusPhrase();

    // Mini popover stats
    const { level, stageName } = getStageInfo();
    levelBadgeEl.textContent = `${stageName} Lv.${level}`;
    barHunger.style.width = `${state.hunger}%`;
    barClean.style.width = `${state.clean}%`;
    barMood.style.width = `${state.mood}%`;
    valHunger.textContent = String(Math.round(state.hunger));
    valClean.textContent = String(Math.round(state.clean));
    valMood.textContent = String(Math.round(state.mood));
    muteBtn.textContent = state.muted ? '🔕' : '🔔';

    // Active button glow
    actionButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.action === currentAction);
    });
  }

  // ===== Particle & Toast Effects =====
  function showToast(text) {
    const pill = document.createElement('div');
    pill.className = 'toast-pill';
    pill.textContent = text;
    toastLayer.appendChild(pill);
    setTimeout(() => pill.remove(), 1550);
  }

  function spawnSymbolParticle(symbol, x, y, dx, dy, color, size = 16, dur = 1.25) {
    const el = document.createElement('span');
    el.className = 'fx-particle';
    el.textContent = symbol;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.fontSize = `${size}px`;
    el.style.color = color;
    el.style.setProperty('--dx', `${dx}px`);
    el.style.setProperty('--dy', `${dy}px`);
    el.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 65)}deg`);
    el.style.setProperty('--dur', `${dur}s`);
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), dur * 1000 + 80);
  }

  function spawnBubble(x, y) {
    const el = document.createElement('span');
    el.className = 'fx-bubble';
    const sz = 10 + Math.random() * 14;
    el.style.width = `${sz}px`;
    el.style.height = `${sz}px`;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 44)}px`);
    el.style.setProperty('--dy', `${-55 - Math.round(Math.random() * 45)}px`);
    el.style.setProperty('--dur', `${1.15 + Math.random() * 0.5}s`);
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1750);
  }

  function spawnWaterDrop(x, y) {
    const el = document.createElement('span');
    el.className = 'fx-drop';
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 760);
  }

  function startActionFx(action) {
    stopActionFx();

    const emitBurst = () => {
      if (action === 'feed') {
        const symbols = ['♥', '✦', '✿', '✨'];
        const colors = ['#ff7eb8', '#ffc95c', '#ff9ec9', '#ffd966'];
        for (let i = 0; i < 2; i++) {
          const idx = Math.floor(Math.random() * symbols.length);
          spawnSymbolParticle(
            symbols[idx],
            92 + Math.random() * 52,
            82 + Math.random() * 28,
            (Math.random() - 0.5) * 46,
            -46 - Math.random() * 34,
            colors[idx],
            14 + Math.random() * 5
          );
        }
      } else if (action === 'clean') {
        for (let i = 0; i < 3; i++) {
          spawnWaterDrop(118 + Math.random() * 34, 38 + Math.random() * 16);
        }
        for (let i = 0; i < 2; i++) {
          spawnBubble(68 + Math.random() * 94, 88 + Math.random() * 56);
        }
        if (Math.random() > 0.45) {
          spawnSymbolParticle('✦', 72 + Math.random() * 88, 72 + Math.random() * 44, (Math.random() - 0.5) * 28, -36, '#84dbff', 15);
        }
      } else if (action === 'play') {
        const symbols = ['🌸', '✿', '♪', '✦', '❀'];
        const colors = ['#ff8ec4', '#c592ff', '#ffd166', '#7bd3ff', '#ff9db8'];
        for (let i = 0; i < 3; i++) {
          const idx = Math.floor(Math.random() * symbols.length);
          spawnSymbolParticle(
            symbols[idx],
            56 + Math.random() * 116,
            66 + Math.random() * 68,
            (Math.random() - 0.5) * 68,
            -42 - Math.random() * 44,
            colors[idx],
            14 + Math.random() * 6,
            1.35
          );
        }
      } else if (action === 'pet') {
        const symbols = ['♥', '♡', '✿'];
        const colors = ['#ff74b1', '#ffa3cb', '#ffbfdf'];
        for (let i = 0; i < 2; i++) {
          const idx = Math.floor(Math.random() * symbols.length);
          spawnSymbolParticle(
            symbols[idx],
            82 + Math.random() * 64,
            66 + Math.random() * 26,
            (Math.random() - 0.5) * 42,
            -44 - Math.random() * 28,
            colors[idx],
            15 + Math.random() * 4
          );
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
    lastInteractionAt = Date.now();
    if (actionTimer) {
      clearTimeout(actionTimer);
      actionTimer = null;
    }

    currentAction = action;
    playActionSound(action);

    let duration = 2600;
    if (action === 'feed') {
      duration = 2800;
      const before = state.hunger;
      state.hunger = clamp(state.hunger + 25, 0, 100);
      state.mood = clamp(state.mood + 5, 0, 100);
      state.exp += 6;
      const gained = Math.round(state.hunger - before);
      showToast(gained > 0 ? `饱食 +${gained} · 花露甜甜~` : '已经吃得饱饱啦~');
    } else if (action === 'clean') {
      duration = 3000;
      const before = state.clean;
      state.clean = clamp(state.clean + 30, 0, 100);
      state.mood = clamp(state.mood + 6, 0, 100);
      state.exp += 6;
      const gained = Math.round(state.clean - before);
      showToast(gained > 0 ? `清洁 +${gained} · 香喷喷~` : '花瓣已经亮晶晶啦~');
    } else if (action === 'play') {
      duration = 3000;
      const before = state.mood;
      state.mood = clamp(state.mood + 25, 0, 100);
      state.hunger = clamp(state.hunger - 3, 0, 100);
      state.exp += 8;
      const gained = Math.round(state.mood - before);
      showToast(gained > 0 ? `心情 +${gained} · 玩得好开心!` : '拉贝尔最开心啦!');
    } else if (action === 'pet') {
      duration = 2000;
      const before = state.mood;
      state.mood = clamp(state.mood + 14, 0, 100);
      state.exp += 3;
      const gained = Math.round(state.mood - before);
      showToast(gained > 0 ? `心情 +${gained} · 贴贴~` : '最喜欢主人摸摸啦~');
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

  // ===== Event Bindings =====
  actionButtons.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      if (action) triggerAction(action);
    });
  });

  // Toggle tiny floating stat/color popover when clicking status text or right-clicking
  function togglePopover(force) {
    const willOpen = typeof force === 'boolean' ? force : popoverEl.classList.contains('hidden');
    popoverEl.classList.toggle('hidden', !willOpen);
  }

  statusEl.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover();
  });

  quickBarEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    togglePopover();
  });

  stageEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    togglePopover();
  });

  document.addEventListener('click', (e) => {
    if (!popoverEl.classList.contains('hidden') && !popoverEl.contains(e.target) && e.target !== statusEl) {
      togglePopover(false);
    }
  });

  // Color theme switcher
  colorDots.forEach((dot) => {
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      const color = dot.dataset.color;
      if (VALID_COLORS.includes(color)) {
        state.color = color;
        playChime([[783.99, 0, 0.14], [1046.5, 0.08, 0.2]], 0.06);
        showToast('换上新花色啦 ✿');
        renderAll();
        saveState();
      }
    });
  });

  // Mute toggle
  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.muted = !state.muted;
    renderAll();
    saveState();
    if (!state.muted) playChime([[880, 0, 0.16]], 0.06);
  });

  // Inline Name Editing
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
    const cleaned = nameEl.textContent.trim().slice(0, 12);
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

  // ===== Native Window Dragging & Pet Click =====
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
      togglePopover(false);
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
    try {
      stageEl.releasePointerCapture(e.pointerId);
    } catch (_) {
      // ignore
    }

    if (isDragging) {
      isDragging = false;
      swayEl.style.transform = 'rotate(0deg)';
      postHostMessage({ type: 'dragEnd' });
      lastInteractionAt = Date.now();
      renderAll();
    } else {
      // Short click on Huabao => affectionate pet!
      triggerAction('pet');
    }
  }

  stageEl.addEventListener('pointerup', finishPointer);
  stageEl.addEventListener('pointercancel', finishPointer);

  // ===== Organic Blinking, Gentle Decay & Ambient Petals =====
  function scheduleNextBlink() {
    const wait = 2600 + Math.random() * 3200;
    setTimeout(() => {
      if (!currentAction && !isDragging && computePassiveState() === 'idle') {
        rootEl.classList.add('is-blinking');
        setTimeout(() => {
          rootEl.classList.remove('is-blinking');
          // Occasional double blink
          if (Math.random() < 0.25) {
            setTimeout(() => {
              rootEl.classList.add('is-blinking');
              setTimeout(() => rootEl.classList.remove('is-blinking'), 110);
            }, 130);
          }
        }, 120);
      }
      scheduleNextBlink();
    }, wait);
  }
  scheduleNextBlink();

  // Rotate gentle status phrase & spawn occasional ambient petal
  setInterval(() => {
    phraseIndex = (phraseIndex + 1) % IDLE_PHRASES.length;
    if (!currentAction && !isDragging) {
      renderAll();
      if (state.mood >= 65 && computePassiveState() === 'idle') {
        spawnSymbolParticle(
          Math.random() > 0.5 ? '✿' : '✦',
          64 + Math.random() * 102,
          56 + Math.random() * 54,
          (Math.random() - 0.5) * 32,
          -34,
          state.color === 'blue' ? '#8fd4ff' : state.color === 'yellow' ? '#ffd966' : state.color === 'purple' ? '#cca6ff' : '#ffa6ce',
          13,
          1.5
        );
      }
    }
  }, 9500);

  // Live gentle stat decay every 2 minutes
  setInterval(() => {
    state.hunger = clamp(state.hunger - 1, 0, 100);
    state.clean = clamp(state.clean - 0.6, 0, 100);
    state.mood = clamp(state.mood - 0.7, 0, 100);
    renderAll();
    saveState();
  }, 120000);

  // ===== Bridge Hooks Called by Native macOS Host =====
  window.__huabaoLoadState = function (savedState) {
    applyLoadedState(savedState);
  };

  window.__huabaoSetColor = function (color) {
    if (VALID_COLORS.includes(color)) {
      state.color = color;
      showToast('换上新花色啦 ✿');
      renderAll();
      saveState();
    }
  };

  window.__huabaoTriggerAction = function (action) {
    triggerAction(action);
  };

  window.__huabaoApplyCustomAssets = function (assetMap) {
    customAssets = assetMap && typeof assetMap === 'object' ? assetMap : {};
    applyCustomIcons();
    renderAll();
  };

  loadInitialState();
})();
