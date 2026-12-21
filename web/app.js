(() => {
  'use strict';

  const STORAGE_KEY = 'huabao_beauty_pet_v5';
  const DAY_MS = 86400000;
  const SICK_DELAY_MS = 24 * 3600 * 1000; // 健康值 <= 0 持续 24h 生病
  const FOCUS_DURATION_SEC = 40 * 60;     // 40 分钟专注倒计时
  const WORK_BEANS_PER_HOUR = 300;        // 打工：300 仙豆 / 小时（按秒精确计费防中断）
  const WORK_BEANS_PER_SEC = WORK_BEANS_PER_HOUR / 3600;
  const WORK_ENERGY_PER_HOUR = 12;        // 打工精力消耗：12 / 小时（满精力可连打约 8 小时，匹配 10:30-18:30）
  const WORK_ENERGY_PER_SEC = WORK_ENERGY_PER_HOUR / 3600;
  const SLEEP_ENERGY_PER_SEC = 10 / 60;   // 睡觉恢复精力：10 / 分钟（约 10 分钟睡饱）
  const SLEEP_HEALTH_PER_SEC = 2 / 3600;  // 健康自然恢复：+2 / 小时（饱食与清洁均 >= 20 时）
  const AWAKE_HUNGER_PER_HOUR = 6.0;      // 平时清醒衰减：饱食 -6 / 小时
  const AWAKE_CLEAN_PER_HOUR = 4.5;       // 平时清醒衰减：清洁 -4.5 / 小时
  const AWAKE_MOOD_PER_HOUR = 4.0;        // 平时清醒衰减：心情 -4 / 小时
  const AWAKE_ENERGY_PER_HOUR = 5.0;      // 平时清醒衰减：精力 -5 / 小时（非打工/非睡觉）
  const SLEEP_HUNGER_PER_HOUR = 0.5;      // 睡觉极慢衰减：饱食 -0.5 / 小时（通宵 16h 仅掉 8 点）
  const SLEEP_CLEAN_PER_HOUR = 0.3;       // 睡觉极慢衰减：清洁 -0.3 / 小时
  const SLEEP_MOOD_PER_HOUR = 0.25;       // 睡觉极慢衰减：心情 -0.25 / 小时
  const DAY_SLEEP_WAKE_CHECK_SEC = 30;    // 10:30-18:30 睡满后每 30 秒概率自醒判定
  const DAY_SLEEP_WAKE_PROB = 0.25;       // 每次判定 25% 概率自己醒来
  const STAT_DECAY_TICK_MS = 120000;      // 每 2 分钟结算一次在线自然变化（与离线统一速率）
  const STAT_DECAY_TICK_HOURS = STAT_DECAY_TICK_MS / 3600000;
  const WORK_START_MINS = 10 * 60 + 30;   // 10:30
  const WORK_END_MINS = 18 * 60 + 30;     // 18:30
  const WORK_MAX_MS = 8 * 3600 * 1000;    // 单日最多 8 小时（10:30-18:30）
  const VALID_SCALES = [0.8, 1, 1.2];
  const VALID_IDLE_INTERVALS = [10, 30, 60, 180, 300, 600];

  const KINGDOMS = {
    love:    { id: 'love',    name: '爱心国', homePlace: '仙藤树梢' },
    beauty:  { id: 'beauty',  name: '美丽国', homePlace: '美丽湖东' },
    wisdom:  { id: 'wisdom',  name: '智慧国', homePlace: '智慧古树' },
    courage: { id: 'courage', name: '勇气国', homePlace: '勇气古堡' }
  };
  const VALID_KINGDOMS = Object.keys(KINGDOMS);

  // 7 Official 《小花仙》 Random Work Locations (each with official map signboard / lotus SWF fixed in top-left!)
  const WORK_LOCATIONS = {
    news:      { place: '叶子报馆',       swf: './assets/swf/work/work-news.swf' },
    orphanage: { place: '花宝孤儿院',     swf: './assets/swf/work/work-orphanage.swf' },
    lake:      { place: '美丽湖东',       swf: './assets/swf/work/lake-lotus.swf' },
    cook:      { place: '烹饪屋',         swf: './assets/swf/work/work-cook.swf' },
    museum:    { place: '博物馆',         swf: './assets/swf/work/work-museum.swf' },
    theater:   { place: '花精灵选美剧院', swf: './assets/swf/work/work-theater.swf' },
    cloth:     { place: '服装店',         swf: './assets/swf/work/work-cloth.swf' }
  };
  const VALID_WORK_LOCS = Object.keys(WORK_LOCATIONS);

  function pickRandomWorkLocation(excludeKey = null) {
    const pool = excludeKey ? VALID_WORK_LOCS.filter((k) => k !== excludeKey) : VALID_WORK_LOCS;
    return pool[Math.floor(Math.random() * pool.length)] || 'news';
  }

  // Calm, appropriate looping companion animations for 40-min Focus (NO parachute/trampoline!)
  const FOCUS_MODES = [
    { clipId: 'happy',  label: '元气陪伴' },
    { clipId: 'normal', label: '安静陪伴' }
  ];

  const FORMS = {
    'normal-baby':     { label: '婴儿阶段', miracle: false, swfDir: './assets/swf/beauty/normal-baby',     fallback: './assets/beauty/normal-baby.png' },
    'normal-growth':   { label: '成长阶段', miracle: false, swfDir: './assets/swf/beauty/normal-growth',   fallback: './assets/beauty/normal-growth.png' },
    'normal-perfect':  { label: '完美阶段', miracle: false, swfDir: './assets/swf/beauty/normal-perfect',  fallback: './assets/beauty/normal-perfect.png' },
    'miracle-baby':    { label: '奇妙一阶', miracle: true,  swfDir: './assets/swf/beauty/miracle-baby',    fallback: './assets/beauty/miracle-baby.png' },
    'miracle-growth':  { label: '奇妙二阶', miracle: true,  swfDir: './assets/swf/beauty/miracle-growth',  fallback: './assets/beauty/miracle-growth.png' },
    'miracle-perfect': { label: '奇妙三阶', miracle: true,  swfDir: './assets/swf/beauty/miracle-perfect', fallback: './assets/beauty/miracle-perfect.png' }
  };
  const VALID_FORMS = Object.keys(FORMS);

  // 100% Official 《小花仙》 Item Names, Icons & Prices (from hua_2013.sql)
  const FEED_ITEMS = [
    { id: 'feed-1', icon: './assets/swf/icons/800001.swf', name: '露水奶瓶', price: 5,  hunger: 22, mood: 4, health: 3, desc: '5仙豆 · 饱食 +22' },
    { id: 'feed-2', icon: './assets/swf/icons/800002.swf', name: '浆果',     price: 7,  hunger: 24, mood: 5, health: 3, desc: '7仙豆 · 饱食 +24' },
    { id: 'feed-3', icon: './assets/swf/icons/800003.swf', name: '莲蓬',     price: 9,  hunger: 28, mood: 7, health: 4, desc: '9仙豆 · 美丽国最爱 饱食 +28' },
    { id: 'feed-4', icon: './assets/swf/icons/800017.swf', name: '滴答果',   price: 12, hunger: 25, mood: 5, health: 4, desc: '12仙豆 · 饱食 +25' },
    { id: 'feed-5', icon: './assets/swf/icons/800026.swf', name: '蓝莓果冻', price: 16, hunger: 26, mood: 7, health: 3, desc: '16仙豆 · 饱食 +26' },
    { id: 'feed-6', icon: './assets/swf/icons/800041.swf', name: '咖啡松饼', price: 19, hunger: 30, mood: 8, health: 2, desc: '19仙豆 · 饱食 +30' }
  ];

  const CLEAN_ITEMS = [
    { id: 'clean-1', icon: './assets/swf/icons/800016.swf', name: '泡泡肥皂',   price: 14, clean: 26, mood: 4, health: 4, desc: '14仙豆 · 清洁 +26' },
    { id: 'clean-2', icon: './assets/swf/icons/800029.swf', name: '莲蓬花洒',   price: 13, clean: 30, mood: 5, health: 5, desc: '13仙豆 · 清洁 +30' },
    { id: 'clean-3', icon: './assets/swf/icons/800030.swf', name: '美白雪花膏', price: 17, clean: 34, mood: 7, health: 5, desc: '17仙豆 · 清洁 +34' },
    { id: 'clean-4', icon: './assets/swf/icons/800036.swf', name: '蜂胶淋浴露', price: 8,  clean: 28, mood: 6, health: 4, desc: '8仙豆 · 清洁 +28' }
  ];

  const MED_ITEMS = [
    { id: 'med-1', icon: './assets/swf/icons/800018.swf', name: '药用雪莲', price: 25, health: 55, bonus: 25, desc: '25仙豆 · 治愈生病并回复全部状态' }
  ];

  const PET_ZONES = {
    head:   { clipId: 'pet-head',   icon: './assets/swf/icons/800014.swf', label: '摸头',   mood: 15, toast: '摸摸头好舒服~ 心情 +15' },
    cheek:  { clipId: 'pet-cheek',  icon: './assets/swf/icons/800019.swf', label: '亲脸蛋', mood: 18, toast: '亲亲脸蛋羞羞~ 心情 +18' },
    tickle: { clipId: 'pet-tickle', icon: './assets/swf/icons/800020.swf', label: '挠痒痒', mood: 15, toast: '挠痒痒咯咯笑~ 心情 +15' }
  };

  // Stage-authentic Spontaneous Idle Actions (ONLY props officially available to each kingdom & stage!)
  const IDLE_PROP_LABELS = {
    '800004': '偷吃杏仁饼~',     '800005': '偷吃蓝莓蛋糕~',   '800006': '偷吃荷叶饼~',
    '800007': '咔嚓吃露珠饼干~', '800008': '品尝蜂蜜饼~',     '800009': '吃向日葵饼~',
    '800010': '吃蘑菇小饼~',     '800011': '吃雪花蛋糕~',     '800012': '吃草莓小饼~',
    '800013': '吃石榴蛋糕~',     '800015': '摇拨浪鼓叮咚响~', '800021': '吹七彩泡泡机~',
    '800022': '在蹦蹦床上跳跳~', '800023': '享受花瓣香香浴~', '800027': '品尝小点心~',
    '800028': '享用花露零食~',   '800030': '擦擦亮晶晶小脸~', '800031': '玩蒲公英降落伞~',
    '800032': '在弹簧床上蹦哒哒~', '800033': '吃美味花果点心~', '800034': '擦擦花瓣小脸~',
    '800035': '洗个露珠小澡~',   '800036': '梳梳小翅膀~',     '800037': '开心玩耍中~',
    '800038': '品尝爱心甜点~',   '800039': '品尝奇妙甜点~',   '800040': '吃花蜜小点心~',
    '800042': '吃香甜小点心~',   '800043': '偷吃小零食~',     '800044': '品尝智慧果饼~',
    '800045': '品尝蓝莓小饼~',   '800046': '享用花露布丁~',   '800047': '品尝勇气饼干~',
    '800048': '偷吃蜂蜜烤饼~',   '800049': '玩转小玩具~',     '800050': '转圈圈蹦跳中~',
    '800051': '举起小风车奔跑~', '800052': '挥舞小魔法棒~',   '800053': '开心转圈圈~',
    '800054': '洗个香香泡泡澡~', '800055': '擦干亮晶晶翅膀~', '800056': '品尝元气点心~',
    '800057': '开怀大笑玩耍中~', '800058': '享用果味小零食~'
  };

  const KINGDOM_IDLE_PROP_IDS = {
    beauty: {
      'normal-baby':     ['800004','800005','800006','800027','800028','800042','800043','800034','800035','800015','800031','800032','800050'],
      'normal-growth':   ['800007','800008','800009','800010','800027','800028','800033','800042','800043','800021','800031','800032','800037','800050'],
      'normal-perfect':  ['800011','800012','800013','800033','800042','800023','800022','800031','800032','800037','800050'],
      'miracle-baby':    ['800004','800005','800006','800027','800028','800042','800043','800034','800035','800015','800031','800032','800050'],
      'miracle-growth':  ['800007','800008','800009','800010','800027','800028','800033','800039','800042','800043','800021','800031','800032','800037','800050'],
      'miracle-perfect': ['800007','800008','800009','800010','800011','800012','800013','800027','800028','800033','800039','800042','800023','800021','800022','800031','800032','800037','800050']
    },
    love: {
      'normal-baby':     ['800004','800005','800006','800027','800028','800038','800039','800040','800030','800034','800035','800036','800015','800032','800050'],
      'normal-growth':   ['800007','800008','800009','800010','800027','800028','800033','800038','800039','800040','800030','800036','800021','800032','800037','800050'],
      'normal-perfect':  ['800011','800012','800013','800033','800039','800040','800023','800022','800032','800037','800050'],
      'miracle-baby':    ['800004','800005','800006','800027','800028','800038','800039','800030','800034','800035','800036','800015','800032','800050'],
      'miracle-growth':  ['800007','800008','800009','800010','800027','800028','800033','800038','800039','800030','800036','800021','800032','800037','800050'],
      'miracle-perfect': ['800007','800008','800009','800010','800011','800012','800013','800027','800028','800033','800038','800039','800023','800030','800036','800021','800022','800032','800037','800050']
    },
    wisdom: {
      'normal-baby':     ['800004','800005','800006','800027','800028','800044','800045','800046','800030','800034','800035','800036','800015','800032','800050'],
      'normal-growth':   ['800007','800008','800009','800010','800027','800028','800033','800044','800045','800046','800030','800036','800021','800032','800037','800050'],
      'normal-perfect':  ['800011','800012','800013','800033','800044','800046','800023','800022','800032','800037','800050'],
      'miracle-baby':    ['800004','800005','800006','800027','800028','800044','800045','800046','800030','800034','800035','800036','800015','800032','800050'],
      'miracle-growth':  ['800007','800008','800009','800010','800027','800028','800033','800044','800045','800046','800030','800036','800021','800032','800037','800050'],
      'miracle-perfect': ['800007','800008','800009','800010','800011','800012','800013','800027','800028','800033','800044','800045','800046','800023','800030','800036','800021','800022','800032','800037','800050']
    },
    courage: {
      'normal-baby':     ['800004','800005','800006','800044','800047','800048','800049','800056','800058','800054','800055','800032','800050','800051','800057','800052','800053'],
      'normal-growth':   ['800007','800008','800009','800010','800033','800044','800047','800048','800049','800056','800058','800054','800055','800032','800037','800050','800051','800057','800052','800053'],
      'normal-perfect':  ['800011','800012','800013','800023','800033','800044','800047','800054','800022','800032','800037','800051','800057','800053'],
      'miracle-baby':    ['800004','800005','800006','800047','800048','800049','800056','800058','800054','800055','800032','800050','800051','800057','800052','800053'],
      'miracle-growth':  ['800007','800008','800009','800010','800047','800048','800049','800056','800058','800054','800055','800032','800050','800051','800057','800052','800053'],
      'miracle-perfect': ['800007','800008','800009','800010','800011','800012','800013','800047','800048','800049','800056','800058','800023','800054','800055','800032','800050','800051','800057','800052','800053']
    }
  };

  function pickStageIdleAction(formId) {
    const kMap = KINGDOM_IDLE_PROP_IDS[state.kingdom] || KINGDOM_IDLE_PROP_IDS.beauty;
    const ids = kMap[formId] || kMap['normal-baby'];
    const pool = ids.map((id) => ({
      clipId: `idle-${id}`,
      wide: true,
      label: IDLE_PROP_LABELS[id] || '开心玩耍中~',
      dur: 4800
    }));
    pool.push({ clipId: 'happy', wide: false, label: '开心扑扇小翅膀~', dur: 3600 });
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // Flower Angel Tarot Deck (12 Classic Arcana with Flower Language)
  const TAROT_DECK = [
    { name: '0 · 愚者',   flower: '蒲公英 · 自由与新旅程', up: '适合大胆尝试新事物，保持好奇心，会有意外的小惊喜降临。', rev: '行动前多留一份细心，别被一时冲动带偏了节奏。' },
    { name: 'I · 魔术师', flower: '星辰花 · 灵感与创造',   up: '今天思维敏捷、创意满满，手里正在推进的事情会非常顺利！', rev: '想法很多但容易分心，先挑最重要的一件事完成吧。' },
    { name: 'II · 女祭司', flower: '月见草 · 直觉与宁静',  up: '倾听内心的声音，安静独处反而能帮你看清真正的答案。', rev: '别把小烦恼闷在心里，和信任的人聊聊会轻松很多。' },
    { name: 'III · 女皇', flower: '山茶花 · 丰盛与温柔',   up: '被爱与好运包围的一天，适合犒劳自己、享受美食与好心情。', rev: '记得先把自己的电量充满，再照顾别人的情绪哦。' },
    { name: 'VI · 恋人',  flower: '铃兰 · 默契与选择',     up: '人际与情感运超棒，真诚表达会收获温暖的回应。', rev: '面临二选一时不必焦虑，选让你心里更踏实的那个。' },
    { name: 'VII · 战车', flower: '向日葵 · 突破与胜利',   up: '行动力爆棚！咬定目标往前冲，很快就会看到漂亮的结果。', rev: '稍微放慢脚步调整方向，比盲目加速更有效率。' },
    { name: 'IX · 隐士',  flower: '雪莲 · 沉淀与自省',     up: '适合专注学习、复盘总结，沉淀下来的力量会让你更闪耀。', rev: '别太苛求完美，偶尔给自己放个小假也很好。' },
    { name: 'X · 命运之轮', flower: '四叶草 · 转机与好运', up: '幸运的风吹向你啦！顺势而为，可能会遇到意想不到的好机会。', rev: '小插曲只是暂时的，保持平常心很快就会雨过天晴。' },
    { name: 'XIV · 节制', flower: '薰衣草 · 平衡与治愈',   up: '身心节奏刚刚好，适合整理生活、与人和解、温柔推进计划。', rev: '注意劳逸结合，别熬夜也别给自己排太满的日程。' },
    { name: 'XVII · 星星', flower: '蓝风铃 · 希望与星光',  up: '心怀期待就会有回响，你坚持的小目标正在悄悄发芽。', rev: '别因为一时没看到结果就怀疑自己，星光一直都在。' },
    { name: 'XIX · 太阳', flower: '金盏花 · 灿烂与喜悦',   up: '元气满满的大吉之日！笑容会为你吸引来双倍的好运与赞美。', rev: '虽然有点小疲惫，但好消息已经在路上了，别灰心。' },
    { name: 'XXI · 世界', flower: '拉贝尔圣花 · 圆满与收获', up: '阶段性的努力迎来圆满收尾，准备好迎接更精彩的下一章吧！', rev: '离终点只差最后一步小收尾，再坚持一下就完美啦。' }
  ];

  const DEFAULT_STATE = {
    name: '菲菲',
    kingdom: 'beauty',
    kingdomChosen: false,
    autoGrow: true,
    isMiracle: false,
    manualForm: 'normal-baby',
    adoptedAt: Date.now(),
    miracleStartedAt: null,
    beans: 500,
    inventory: { 'feed-3': 2, 'clean-1': 1 },
    workStartedAt: null,
    workLocation: 'news',
    workBankedBeans: 0,
    sleepStartedAt: null,
    lastTarot: null,
    lastLetterGenDate: '',
    letters: [],
    memos: [],
    weatherCity: '',
    hunger: 86,
    clean: 90,
    mood: 88,
    energy: 90,
    health: 96,
    healthZeroSince: null,
    isSick: false,
    scale: 1,
    alwaysShowBar: false,
    muted: false,
    idleAnimEnabled: true,
    idleAnimIntervalSec: 30,
    lastSavedAt: Date.now()
  };

  let state = { ...DEFAULT_STATE, inventory: { ...DEFAULT_STATE.inventory } };
  let activePanel = null; // null | 'status' | 'growth' | 'feed' | 'clean' | 'event'
  let currentAction = null; // { kind: 'feed'|'clean'|'med'|'pet'|'idle-anim', clipId, label, wide }
  let actionTimer = null;
  let idleAnimTimer = null;
  let hoverHideTimer = null;
  let isDragging = false;
  let pointerDown = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let lastPointerX = 0;
  let swayResetTimer = null;
  let phraseTick = 0;
  let audioCtx = null;

  // Focus Timer State
  let focusRemainingSec = FOCUS_DURATION_SEC;
  let focusRunning = false;
  let focusInterval = null;
  let focusAnimIndex = 0;

  // Ruffle State
  let rufflePlayer = null;
  let ruffleReady = false;
  let currentSwfUrl = '';
  let activeIconPlayers = [];

  // DOM References
  const appShell = document.getElementById('app-shell');
  const sidePanel = document.getElementById('side-panel');
  const panelTitleEl = document.getElementById('panel-title');
  const panelBeansNum = document.getElementById('panel-beans-num');
  const panelGrowthBtn = document.getElementById('panel-growth-btn');
  const panelBackBtn = document.getElementById('panel-back-btn');
  const panelCloseBtn = document.getElementById('panel-close-btn');
  const views = {
    status:   document.getElementById('view-status'),
    growth:   document.getElementById('view-growth'),
    ceremony: document.getElementById('view-ceremony'),
    feed:     document.getElementById('view-feed'),
    clean:    document.getElementById('view-clean'),
    health:   document.getElementById('view-health'),
    event:    document.getElementById('view-event'),
    focus:    document.getElementById('view-focus'),
    tarot:    document.getElementById('view-tarot'),
    letter:   document.getElementById('view-letter'),
    memo:     document.getElementById('view-memo'),
    weather:  document.getElementById('view-weather')
  };
  const EVENT_SUBVIEWS = ['focus', 'tarot', 'letter', 'memo', 'weather'];
  let openLetterIdx = null;
  let lastWeatherData = null;
  const petCol = document.getElementById('pet-column');
  const stageEl = document.getElementById('pet-stage');
  const huabaoRigEl = document.getElementById('huabao-rig');
  const swayEl = document.getElementById('huabao-sway');
  const ruffleHostEl = document.getElementById('ruffle-host');
  const petVectorEl = document.getElementById('pet-vector');
  const workPropLayer = document.getElementById('work-prop-layer');
  const mailFloatBtn = document.getElementById('mail-float-btn');
  const mailFloatCount = document.getElementById('mail-float-count');
  const sleepZzzLayer = document.getElementById('sleep-zzz-layer');
  const focusFloatPill = document.getElementById('focus-float-pill');
  const fxLayer = document.getElementById('fx-layer');
  const toastLayer = document.getElementById('toast-layer');
  const speechBubbleEl = document.getElementById('speech-bubble');
  const speechBubbleText = document.getElementById('speech-bubble-text');
  const speechBubbleReward = document.getElementById('speech-bubble-reward');
  const petZoneFxEl = document.getElementById('pet-zone-fx');
  const nameDisplayEl = document.getElementById('pet-name');
  const statusDisplayEl = document.getElementById('pet-status');
  const actionButtons = Array.from(document.querySelectorAll('.action-btn'));
  const healthAlertDot = document.getElementById('health-alert-dot');
  const eventAlertDot = document.getElementById('event-alert-dot');

  // Status & Growth Controls
  const nameInput = document.getElementById('name-input');
  const nameSaveBtn = document.getElementById('name-save-btn');
  const barHunger = document.getElementById('bar-hunger');
  const barClean = document.getElementById('bar-clean');
  const barMood = document.getElementById('bar-mood');
  const barEnergy = document.getElementById('bar-energy');
  const barHealth = document.getElementById('bar-health');
  const barGrowth = document.getElementById('bar-growth');
  const valHunger = document.getElementById('val-hunger');
  const valClean = document.getElementById('val-clean');
  const valMood = document.getElementById('val-mood');
  const valEnergy = document.getElementById('val-energy');
  const valHealth = document.getElementById('val-health');
  const healthMedSlot = document.getElementById('health-med-slot');
  const medBuyPlus = document.getElementById('med-buy-plus');
  const healthHoverHint = document.getElementById('health-hover-hint');
  const sleepStatusTag = document.getElementById('sleep-status-tag');
  const sleepSlotName = document.getElementById('sleep-slot-name');
  const sleepSlotSub = document.getElementById('sleep-slot-sub');
  const sleepToggleBtn = document.getElementById('sleep-toggle-btn');
  const statusGrowthBox = document.getElementById('status-growth-box');
  const growthStageLabel = document.getElementById('growth-stage-label');
  const growthDaysText = document.getElementById('growth-days-text');
  const growthRealLabel = document.getElementById('growth-real-label');
  const growthRealText = document.getElementById('growth-real-text');
  const barGrowthReal = document.getElementById('bar-growth-real');
  const scaleButtons = Array.from(document.querySelectorAll('.scale-btn'));
  const muteBtn = document.getElementById('mute-btn');
  const muteSlash = document.getElementById('mute-slash');
  const idleAnimToggle = document.getElementById('idle-anim-toggle');
  const idleAnimInterval = document.getElementById('idle-anim-interval');
  const autoGrowCheckbox = document.getElementById('auto-grow-checkbox');
  const stageButtons = Array.from(document.querySelectorAll('.stage-btn'));
  const toggleMiracleBtn = document.getElementById('toggle-miracle-btn');
  const kingdomButtons = Array.from(document.querySelectorAll('.kingdom-btn'));
  const ceremonyCards = Array.from(document.querySelectorAll('.ceremony-card'));
  const growthHintEl = document.getElementById('growth-hint');

  // Item & Event Controls
  const feedGrid = document.getElementById('feed-grid');
  const feedHint = document.getElementById('feed-hint');
  const cleanGrid = document.getElementById('clean-grid');
  const cleanHint = document.getElementById('clean-hint');
  const tileWork = document.getElementById('tile-work');
  const tileWorkBadge = document.getElementById('tile-work-badge');
  const tileWorkLabel = document.getElementById('tile-work-label');
  const tileFocus = document.getElementById('tile-focus');
  const tileFocusBadge = document.getElementById('tile-focus-badge');
  const tileFocusLabel = tileFocus.querySelector('.tile-label');
  const tileTarot = document.getElementById('tile-tarot');
  const tileLetter = document.getElementById('tile-letter');
  const tileLetterBadge = document.getElementById('tile-letter-badge');
  const tileMemo = document.getElementById('tile-memo');
  const tileWeather = document.getElementById('tile-weather');
  const eventSummaryHint = document.getElementById('event-summary-hint');
  const focusPanelClock = document.getElementById('focus-panel-clock');
  const focusToggleBtn = document.getElementById('focus-toggle-btn');
  const focusResetBtn = document.getElementById('focus-reset-btn');
  const tarotCardName = document.getElementById('tarot-card-name');
  const tarotOrientTag = document.getElementById('tarot-orient-tag');
  const tarotFlowerLine = document.getElementById('tarot-flower-line');
  const tarotMeaning = document.getElementById('tarot-meaning');
  const tarotDrawBtn = document.getElementById('tarot-draw-btn');
  const mailboxList = document.getElementById('mailbox-list');
  const letterDetail = document.getElementById('letter-detail');
  const letterTitle = document.getElementById('letter-title');
  const letterDate = document.getElementById('letter-date');
  const letterBody = document.getElementById('letter-body');
  const letterSign = document.getElementById('letter-sign');
  const letterBackListBtn = document.getElementById('letter-back-list-btn');
  const memoInput = document.getElementById('memo-input');
  const memoAddBtn = document.getElementById('memo-add-btn');
  const memoList = document.getElementById('memo-list');
  const weatherCityInput = document.getElementById('weather-city-input');
  const weatherQueryBtn = document.getElementById('weather-query-btn');
  const weatherCityTitle = document.getElementById('weather-city-title');
  const weatherDateTag = document.getElementById('weather-date-tag');
  const weatherMainLine = document.getElementById('weather-main-line');
  const weatherTipLine = document.getElementById('weather-tip-line');

  function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

  function todayDateKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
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

  // ===== Sickness Check =====
  function updateSicknessTracker() {
    if (state.isSick) return;
    if (state.health <= 0) {
      if (!state.healthZeroSince) state.healthZeroSince = Date.now();
      else if (Date.now() - state.healthZeroSince >= SICK_DELAY_MS) {
        state.isSick = true;
        showToast('健康值归零满24小时，花宝生病啦!');
      }
    } else {
      state.healthZeroSince = null;
    }
  }

  // ===== Strict 7/14/21-Day Growth (Progress ALWAYS Preserved!) =====
  function computeRealGrowth() {
    const now = Date.now();
    const normalDays = Math.max(0, (now - state.adoptedAt) / DAY_MS);
    const normalPerfectFull = normalDays >= 42; // 7 + 14 + 21 = 42 days

    // Only accumulate Miracle growth if Normal Perfect is full AND user awakened Miracle!
    const activeMiracleGrowth = normalPerfectFull && state.isMiracle && state.miracleStartedAt;
    if (activeMiracleGrowth) {
      const mDays = Math.max(0, (now - state.miracleStartedAt) / DAY_MS);
      if (mDays < 7) {
        return {
          realFormId: 'miracle-baby',
          realStageLabel: '奇妙一阶',
          realDaysText: `第 ${Math.floor(mDays) + 1} / 7 天`,
          realPct: clamp((mDays / 7) * 100, 6, 100),
          normalPerfectFull: true,
          activeMiracleGrowth: true
        };
      }
      if (mDays < 21) {
        const inS = mDays - 7;
        return {
          realFormId: 'miracle-growth',
          realStageLabel: '奇妙二阶',
          realDaysText: `第 ${Math.floor(inS) + 1} / 14 天`,
          realPct: clamp((inS / 14) * 100, 6, 100),
          normalPerfectFull: true,
          activeMiracleGrowth: true
        };
      }
      const inP = mDays - 21;
      const done = inP >= 21;
      return {
        realFormId: 'miracle-perfect',
        realStageLabel: '奇妙三阶',
        realDaysText: done ? '奇妙圆满 ✿' : `第 ${Math.min(21, Math.floor(inP) + 1)} / 21 天`,
        realPct: clamp((inP / 21) * 100, 6, 100),
        normalPerfectFull: true,
        activeMiracleGrowth: true
      };
    }

    // Normal 7 / 14 / 21 days
    if (normalDays < 7) {
      return {
        realFormId: 'normal-baby',
        realStageLabel: '婴儿阶段',
        realDaysText: `第 ${Math.floor(normalDays) + 1} / 7 天`,
        realPct: clamp((normalDays / 7) * 100, 6, 100),
        normalPerfectFull: false,
        activeMiracleGrowth: false
      };
    }
    if (normalDays < 21) {
      const inS = normalDays - 7;
      return {
        realFormId: 'normal-growth',
        realStageLabel: '成长阶段',
        realDaysText: `第 ${Math.floor(inS) + 1} / 14 天`,
        realPct: clamp((inS / 14) * 100, 6, 100),
        normalPerfectFull: false,
        activeMiracleGrowth: false
      };
    }
    const inP = normalDays - 21;
    return {
      realFormId: 'normal-perfect',
      realStageLabel: '完美阶段',
      realDaysText: normalPerfectFull ? '满21天 · 可觉醒奇妙!' : `第 ${Math.min(21, Math.floor(inP) + 1)} / 21 天`,
      realPct: clamp((inP / 21) * 100, 6, 100),
      normalPerfectFull,
      activeMiracleGrowth: false
    };
  }

  function resolveDisplayForm() {
    const real = computeRealGrowth();
    const formId = state.autoGrow ? real.realFormId : (FORMS[state.manualForm] ? state.manualForm : real.realFormId);
    const meta = FORMS[formId] || FORMS['normal-baby'];
    return { ...real, formId, isMiracle: meta.miracle, displayLabel: meta.label };
  }

  // ===== Work Shift Calculations (300 Xiandou/h, 10:30-18:30 Only, Per-Second Interruption-Proof) =====
  let lastMenuBarText = null;
  function syncMenuBarEarnings(text) {
    if (lastMenuBarText === text) return;
    lastMenuBarText = text;
    postHostMessage({ type: 'updateMenuBar', text });
  }

  // Chinese Statutory Holidays & Official Makeup Workdays (2025-2027) — No working on weekends or statutory holidays!
  const CN_HOLIDAYS = new Set([
    // 2025
    '2025-01-01',
    '2025-01-28','2025-01-29','2025-01-30','2025-01-31','2025-02-01','2025-02-02','2025-02-03','2025-02-04',
    '2025-04-04','2025-04-05','2025-04-06',
    '2025-05-01','2025-05-02','2025-05-03','2025-05-04','2025-05-05',
    '2025-05-31','2025-06-01','2025-06-02',
    '2025-10-01','2025-10-02','2025-10-03','2025-10-04','2025-10-05','2025-10-06','2025-10-07','2025-10-08',
    // 2026
    '2026-01-01','2026-01-02','2026-01-03',
    '2026-02-15','2026-02-16','2026-02-17','2026-02-18','2026-02-19','2026-02-20','2026-02-21','2026-02-22','2026-02-23',
    '2026-04-04','2026-04-05','2026-04-06',
    '2026-05-01','2026-05-02','2026-05-03','2026-05-04','2026-05-05',
    '2026-06-19','2026-06-20','2026-06-21',
    '2026-09-25','2026-09-26','2026-09-27',
    '2026-10-01','2026-10-02','2026-10-03','2026-10-04','2026-10-05','2026-10-06','2026-10-07',
    // 2027
    '2027-01-01','2027-01-02','2027-01-03',
    '2027-02-05','2027-02-06','2027-02-07','2027-02-08','2027-02-09','2027-02-10','2027-02-11',
    '2027-04-04','2027-04-05','2027-04-06',
    '2027-05-01','2027-05-02','2027-05-03','2027-05-04','2027-05-05',
    '2027-06-09','2027-06-10','2027-06-11',
    '2027-09-15','2027-09-16','2027-09-17',
    '2027-10-01','2027-10-02','2027-10-03','2027-10-04','2027-10-05','2027-10-06','2027-10-07'
  ]);

  const CN_MAKEUP_WORKDAYS = new Set([
    '2025-01-26','2025-02-08','2025-04-27','2025-09-28','2025-10-11',
    '2026-01-04','2026-02-14','2026-02-28','2026-05-09','2026-09-20','2026-10-10'
  ]);

  function getWorkDayBlockReason(d = new Date()) {
    const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (CN_HOLIDAYS.has(ymd)) return '今天是法定节假日，花宝放假不打工，陪你玩吧~';
    const dow = d.getDay();
    if ((dow === 0 || dow === 6) && !CN_MAKEUP_WORKDAYS.has(ymd)) {
      return '周末花宝也要休息不打工，一起放松一下吧~';
    }
    return null;
  }

  function isWithinWorkHours(d = new Date()) {
    if (getWorkDayBlockReason(d)) return false;
    const mins = d.getHours() * 60 + d.getMinutes();
    return mins >= WORK_START_MINS && mins < WORK_END_MINS;
  }

  function isNightSleepHours(d = new Date()) {
    const mins = d.getHours() * 60 + d.getMinutes();
    return mins < WORK_START_MINS || mins >= WORK_END_MINS;
  }

  function todayMorningWakeMs(d = new Date()) {
    const wake = new Date(d);
    wake.setHours(10, 30, 0, 0);
    return wake.getTime();
  }

  function workCutoffMsForStart(startedAt) {
    const d = new Date(startedAt);
    d.setHours(18, 30, 0, 0);
    return d.getTime();
  }

  function getWorkStats() {
    const loc = WORK_LOCATIONS[state.workLocation] || WORK_LOCATIONS.news;
    if (!state.workStartedAt) return { working: false, elapsedSec: 0, earnedExact: 0, loc };
    const effectiveNow = Math.min(Date.now(), workCutoffMsForStart(state.workStartedAt));
    const elapsedMs = clamp(effectiveNow - state.workStartedAt, 0, WORK_MAX_MS);
    const elapsedSec = Math.floor(elapsedMs / 1000);
    const earnedExact = elapsedSec * WORK_BEANS_PER_SEC;
    return { working: true, elapsedSec, earnedExact, loc };
  }

  function enforceWorkHours(autoNotify = true) {
    if (!state.workStartedAt) return false;
    const pastCutoff = Date.now() >= workCutoffMsForStart(state.workStartedAt) || !isWithinWorkHours();
    if (!pastCutoff) return false;
    const earned = settleWorkEarnings(true);
    if (autoNotify) {
      playChime([[659.25, 0, 0.1], [880, 0.1, 0.22]], 0.065);
      showToast(`已过 18:30，花宝下班啦！自动结算 +${earned.toFixed(2)} 豆`);
    }
    saveState();
    return true;
  }

  // ===== Soft Chimes =====
  function playChime(notes, volume = 0.07) {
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

  // ===== Persistence & Window Layout =====
  function saveState() {
    state.lastSavedAt = Date.now();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
    postHostMessage({ type: 'saveState', state });
  }

  function effectiveVisualScale(scale) {
    if (scale <= 0.85) return 0.8;
    if (scale >= 1.15) return 1.2;
    return 1.0;
  }

  function effectivePanelScale(scale) {
    if (scale <= 0.85) return 0.82;
    if (scale >= 1.15) return 1.06;
    return 0.94;
  }

  function syncWindowLayout() {
    document.documentElement.style.setProperty('--pet-scale', String(effectiveVisualScale(state.scale)));
    document.documentElement.style.setProperty('--panel-scale', String(effectivePanelScale(state.scale)));
    const open = activePanel !== null;
    appShell.dataset.panelOpen = open ? 'true' : 'false';
    sidePanel.classList.toggle('hidden', !open);
    postHostMessage({ type: 'setLayout', panelOpen: open, scale: state.scale });
  }

  function applyLoadedState(raw) {
    if (!raw || typeof raw !== 'object') return;
    const scale = VALID_SCALES.includes(Number(raw.scale)) ? Number(raw.scale) : 1;
    const manualForm = VALID_FORMS.includes(raw.manualForm) ? raw.manualForm : DEFAULT_STATE.manualForm;

    const merged = {
      ...DEFAULT_STATE,
      ...raw,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 10) : DEFAULT_STATE.name,
      kingdom: VALID_KINGDOMS.includes(raw.kingdom) ? raw.kingdom : 'beauty',
      kingdomChosen: raw.kingdomChosen === undefined ? true : Boolean(raw.kingdomChosen),
      autoGrow: raw.autoGrow === undefined ? true : Boolean(raw.autoGrow),
      isMiracle: Boolean(raw.isMiracle),
      manualForm,
      adoptedAt: Number(raw.adoptedAt) || Date.now(),
      miracleStartedAt: raw.miracleStartedAt ? Number(raw.miracleStartedAt) : null,
      beans: Math.max(0, Number(raw.beans ?? DEFAULT_STATE.beans)),
      inventory: raw.inventory && typeof raw.inventory === 'object' ? { ...raw.inventory } : { ...DEFAULT_STATE.inventory },
      workStartedAt: raw.workStartedAt ? Number(raw.workStartedAt) : null,
      workLocation: VALID_WORK_LOCS.includes(raw.workLocation) ? raw.workLocation : 'news',
      workBankedBeans: Math.max(0, Number(raw.workBankedBeans || 0)),
      sleepStartedAt: raw.sleepStartedAt ? Number(raw.sleepStartedAt) : null,
      lastTarot: raw.lastTarot && typeof raw.lastTarot === 'object' ? raw.lastTarot : null,
      lastLetterGenDate: typeof raw.lastLetterGenDate === 'string' ? raw.lastLetterGenDate : '',
      letters: Array.isArray(raw.letters) ? raw.letters.slice(0, 24) : [],
      memos: Array.isArray(raw.memos) ? raw.memos.slice(0, 40) : [],
      weatherCity: typeof raw.weatherCity === 'string' ? raw.weatherCity : '',
      scale,
      alwaysShowBar: Boolean(raw.alwaysShowBar),
      hunger: clamp(Number(raw.hunger ?? DEFAULT_STATE.hunger), 0, 100),
      clean: clamp(Number(raw.clean ?? DEFAULT_STATE.clean), 0, 100),
      mood: clamp(Number(raw.mood ?? DEFAULT_STATE.mood), 0, 100),
      energy: clamp(Number(raw.energy ?? DEFAULT_STATE.energy), 0, 100),
      health: clamp(Number(raw.health ?? DEFAULT_STATE.health), 0, 100),
      healthZeroSince: raw.healthZeroSince ? Number(raw.healthZeroSince) : null,
      isSick: Boolean(raw.isSick),
      muted: Boolean(raw.muted),
      idleAnimEnabled: raw.idleAnimEnabled === undefined ? true : Boolean(raw.idleAnimEnabled),
      idleAnimIntervalSec: VALID_IDLE_INTERVALS.includes(Number(raw.idleAnimIntervalSec)) ? Number(raw.idleAnimIntervalSec) : DEFAULT_STATE.idleAnimIntervalSec
    };

    // Unified offline decay & recovery (capped at 24h, identical per-hour rates as online!)
    const nowMs = Date.now();
    const elapsedSecTotal = clamp((nowMs - Number(raw.lastSavedAt || nowMs)) / 1000, 0, 24 * 3600);
    const elapsedHours = elapsedSecTotal / 3600;
    const isSleeping = Boolean(merged.sleepStartedAt);
    if (elapsedHours > 0.02) {
      merged.hunger = clamp(merged.hunger - elapsedHours * (isSleeping ? SLEEP_HUNGER_PER_HOUR : AWAKE_HUNGER_PER_HOUR), 0, 100);
      merged.clean  = clamp(merged.clean  - elapsedHours * (isSleeping ? SLEEP_CLEAN_PER_HOUR  : AWAKE_CLEAN_PER_HOUR),  0, 100);
      merged.mood   = clamp(merged.mood   - elapsedHours * (isSleeping ? SLEEP_MOOD_PER_HOUR   : AWAKE_MOOD_PER_HOUR),   0, 100);
      if (isSleeping) {
        merged.energy = clamp(merged.energy + elapsedSecTotal * SLEEP_ENERGY_PER_SEC, 0, 100);
        const wake1030 = todayMorningWakeMs(new Date(nowMs));
        if (!isNightSleepHours(new Date(nowMs))) {
          // Crossed 10:30 from overnight sleep -> auto wake up!
          if (merged.sleepStartedAt < wake1030 && nowMs >= wake1030) {
            merged.sleepStartedAt = null;
          } else if (merged.energy >= 100 && Math.random() < 0.5) {
            // Daytime nap (10:30-18:30) past full energy -> probabilistic self-wake
            merged.sleepStartedAt = null;
          }
        }
      } else if (merged.workStartedAt) {
        const effNow = Math.min(nowMs, workCutoffMsForStart(merged.workStartedAt));
        const workSec = Math.max(0, (effNow - Number(raw.lastSavedAt || nowMs)) / 1000);
        merged.energy = clamp(merged.energy - workSec * WORK_ENERGY_PER_SEC, 0, 100);
      } else {
        merged.energy = clamp(merged.energy - elapsedHours * AWAKE_ENERGY_PER_HOUR, 0, 100);
      }
      if (merged.hunger < 20 || merged.clean < 20) {
        merged.health = clamp(merged.health - elapsedHours * 6.0, 0, 100);
      } else if (!merged.isSick) {
        merged.health = clamp(merged.health + elapsedHours * 2.0, 0, 100);
      }
    }

    state = merged;
    updateSicknessTracker();
    enforceWorkHours(false);
    ensureDailyLetters();
    nameInput.value = state.name;
    weatherCityInput.value = state.weatherCity;
    renderAll();
    syncWindowLayout();
    rescheduleIdleAction();
  }

  // ===== Hover Reveal =====
  function revealTools() {
    clearTimeout(hoverHideTimer);
    appShell.classList.add('tools-visible');
  }

  function scheduleHideTools() {
    clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => {
      if (!activePanel && !isDragging) appShell.classList.remove('tools-visible');
    }, 260);
  }

  petCol.addEventListener('mouseenter', revealTools);
  petCol.addEventListener('mouseleave', scheduleHideTools);
  sidePanel.addEventListener('mouseenter', revealTools);
  sidePanel.addEventListener('mouseleave', scheduleHideTools);

  // ===== Dynamic Stat-Driven Status Text =====
  function computeStatusInfo() {
    if (currentAction) {
      if (currentAction.kind === 'feed') return { text: `正在吃${currentAction.label}~`, attention: false };
      if (currentAction.kind === 'clean') return { text: `用${currentAction.label}洗香香~`, attention: false };
      if (currentAction.kind === 'med') return { text: `服用${currentAction.label}治病中~`, attention: false };
      if (currentAction.kind === 'pet') return { text: `${currentAction.label}好开心~`, attention: false };
      if (currentAction.kind === 'idle-anim') return { text: currentAction.label, attention: false };
    }
    if (isDragging) return { text: '飞高高啦!', attention: false };
    if (state.isSick) return { text: '生病发烧啦，快去治病!', attention: true };
    if (state.health <= 0 && state.healthZeroSince) {
      const leftH = Math.max(1, Math.ceil((SICK_DELAY_MS - (Date.now() - state.healthZeroSince)) / 3600000));
      return { text: `快生病了(${leftH}h)，快照顾我!`, attention: true };
    }
    const work = getWorkStats();
    if (work.working) return { text: `打工中：${work.loc.place}`, attention: false };
    if (state.sleepStartedAt) return { text: '香香睡觉中... Zzz', attention: false };
    if (focusRunning) return { text: `专注 ${formatMMSS(focusRemainingSec)}`, attention: false };
    if (isNightSleepHours()) return { text: '天黑啦，点我哄花宝睡觉~', attention: true, bedtimePrompt: true };
    if (state.energy < 20) return { text: '困困啦，想去睡一觉~', attention: true };
    if (state.hunger < 35) return { text: '肚子饿扁啦，想吃莲蓬~', attention: true };
    if (state.clean < 35) return { text: '翅膀脏兮兮，想洗泡泡澡~', attention: true };
    if (state.mood < 35) return { text: '有点孤单，点我摸摸嘛~', attention: true };
    if (state.hunger < 62) return { text: '有点嘴馋，想吃小点心', attention: false };
    if (state.clean < 62) return { text: '沾了点花粉，想擦擦翅膀', attention: false };
    if (state.mood < 62) return { text: '在美丽湖东等你摸摸~', attention: false };

    const happyPhrases = ['元气满满在美丽湖东赏花', '香喷喷地梳理花瓣裙', '心情超好，花露亮晶晶'];
    return { text: happyPhrases[phraseTick % happyPhrases.length], attention: false };
  }

  // ===== Ruffle SWF Player (Single Persistent WASM Player + Bytes Cache + Serialized Load Queue) =====
  const swfBytesCache = new Map();
  let swfLoadBusy = false;
  let pendingSwfRequest = null;

  async function fetchSwfBytes(url) {
    const cached = swfBytesCache.get(url);
    if (cached) return cached;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const bytes = new Uint8Array(await resp.arrayBuffer());
    if (bytes.length < 8 || !((bytes[0] === 0x43 || bytes[0] === 0x46) && bytes[1] === 0x57 && bytes[2] === 0x53)) {
      throw new Error('Invalid SWF header');
    }
    if (swfBytesCache.size > 100) {
      const firstKey = swfBytesCache.keys().next().value;
      if (firstKey) swfBytesCache.delete(firstKey);
    }
    swfBytesCache.set(url, bytes);
    return bytes;
  }

  function prewarmKingdomSwfs(formId) {
    VALID_KINGDOMS.forEach((k) => {
      fetchSwfBytes(`./assets/swf/${k}/${formId}/normal.swf`).catch(() => {});
      fetchSwfBytes(`./assets/swf/icons/kingdom-${k}.swf`).catch(() => {});
    });
  }

  function pumpSwfLoadQueue() {
    if (swfLoadBusy || !pendingSwfRequest || !rufflePlayer) return;
    const req = pendingSwfRequest;
    pendingSwfRequest = null;
    swfLoadBusy = true;

    fetchSwfBytes(req.url).then((bytes) => {
      // If a newer request arrived while fetching, skip loading the stale bytes!
      if (pendingSwfRequest) return;
      return rufflePlayer.load({
        data: bytes.slice(),
        swfFileName: req.url,
        preferredRenderer: 'canvas',
        wmode: 'transparent',
        backgroundColor: null,
        autoplay: 'on',
        unmuteOverlay: 'hidden',
        contextMenu: 'off',
        splashScreen: false,
        preloader: false,
        letterbox: 'off',
        scale: 'showAll',
        quality: 'high',
        warnOnUnsupportedContent: false,
        showSwfDownload: false
      });
    }).catch(() => {
      if (pendingSwfRequest) return;
      ruffleHostEl.classList.add('hidden');
      petCol.classList.remove('swf-native-action');
      petVectorEl.classList.remove('hidden');
      petVectorEl.setAttribute('src', (FORMS[req.formId] || FORMS['normal-baby']).fallback);
    }).finally(() => {
      swfLoadBusy = false;
      if (pendingSwfRequest) pumpSwfLoadQueue();
    });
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
    } catch (_) { ruffleReady = false; }
  }

  function resolveOfficialSwf(formId) {
    const meta = FORMS[formId] || FORMS['normal-baby'];
    const kId = VALID_KINGDOMS.includes(state.kingdom) ? state.kingdom : 'beauty';
    const dir = `./assets/swf/${kId}/${formId}`;

    if (currentAction) {
      if (currentAction.kind === 'idle-anim') {
        return { url: `${dir}/${currentAction.clipId}.swf`, wideCenter: true, miracleHappy: false, nativeAction: Boolean(currentAction.wide || meta.miracle) };
      }
      return { url: `${dir}/${currentAction.clipId}.swf`, wideCenter: true, miracleHappy: false, nativeAction: true };
    }

    if (state.isSick) {
      return meta.miracle
        ? { url: `${dir}/normal.swf`, wideCenter: true, miracleHappy: false, nativeAction: false }
        : { url: `${dir}/ill.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
    }

    if (state.sleepStartedAt) {
      return { url: `${dir}/sleep.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
    }

    if (state.workStartedAt) {
      return { url: `${dir}/happy.swf`, wideCenter: true, miracleHappy: false, nativeAction: Boolean(meta.miracle) };
    }

    if (focusRunning) {
      const mode = FOCUS_MODES[focusAnimIndex % FOCUS_MODES.length];
      if (mode.clipId === 'happy') {
        return { url: `${dir}/happy.swf`, wideCenter: true, miracleHappy: false, nativeAction: Boolean(meta.miracle) };
      }
      return { url: `${dir}/normal.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
    }

    if (!meta.miracle) {
      if (state.hunger < 35) return { url: `${dir}/hungry.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
      if (state.clean < 35)  return { url: `${dir}/dirty.swf`,  wideCenter: true, miracleHappy: false, nativeAction: false };
      if (state.mood < 35)   return { url: `${dir}/unhappy.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
    }
    return { url: `${dir}/normal.swf`, wideCenter: true, miracleHappy: false, nativeAction: false };
  }

  function updateVisualBody(formId) {
    if (!ruffleReady) initRufflePlayer();
    if (ruffleReady && rufflePlayer) {
      petVectorEl.classList.add('hidden');
      ruffleHostEl.classList.remove('hidden');
      const swf = resolveOfficialSwf(formId);
      ruffleHostEl.classList.toggle('swf-wide-center', Boolean(swf.wideCenter));
      ruffleHostEl.classList.toggle('swf-miracle-happy', Boolean(swf.miracleHappy));
      petCol.classList.toggle('swf-native-action', Boolean(swf.nativeAction));

      if (currentSwfUrl !== swf.url) {
        currentSwfUrl = swf.url;
        pendingSwfRequest = { url: swf.url, formId };
        pumpSwfLoadQueue();
      }
      return;
    }

    ruffleHostEl.classList.add('hidden');
    petVectorEl.classList.remove('hidden');
    petVectorEl.setAttribute('src', (FORMS[formId] || FORMS['normal-baby']).fallback);
  }

  // ===== Render Everything =====
  function renderAll() {
    const g = resolveDisplayForm();
    const work = getWorkStats();
    const visualState = isDragging
      ? 'drag'
      : (currentAction ? currentAction.kind : (state.isSick ? 'sick' : (state.sleepStartedAt ? 'sleep' : (state.hunger < 35 ? 'hungry' : 'idle'))));

    appShell.classList.toggle('always-show-bar', state.alwaysShowBar);
    appShell.classList.toggle('is-working', Boolean(work.working));
    appShell.classList.toggle('is-sleeping', Boolean(state.sleepStartedAt));
    appShell.classList.toggle('is-focusing', Boolean(focusRunning));
    sleepZzzLayer.classList.toggle('hidden', !(state.sleepStartedAt && !currentAction && !isDragging));
    petCol.dataset.state = visualState;
    petCol.dataset.miracle = g.isMiracle ? 'true' : 'false';
    updateVisualBody(g.formId);

    // Official Game Map Signboard / Lotus SWF in Top-Left of Huabao during Work
    if (work.working && !currentAction && !isDragging && !state.isSick) {
      const propKey = state.workLocation;
      if (workPropLayer.dataset.propKey !== propKey) {
        workPropLayer.dataset.propKey = propKey;
        workPropLayer.innerHTML = '';
        if (window.RufflePlayer) {
          const ruffle = window.RufflePlayer.newest();
          if (ruffle) {
            const player = ruffle.createPlayer();
            workPropLayer.appendChild(player);
            player.load({
              url: work.loc.swf, preferredRenderer: 'canvas', wmode: 'transparent', backgroundColor: null,
              autoplay: 'on', unmuteOverlay: 'hidden', contextMenu: 'off', splashScreen: false, preloader: false, letterbox: 'off', scale: 'showAll', quality: 'high'
            }).catch(() => {});
          }
        }
      }
      workPropLayer.classList.remove('hidden');
    } else {
      workPropLayer.classList.add('hidden');
    }

    // No floating pill above head (Focus & Work both use always-visible bottom status slot!)
    focusFloatPill.classList.add('hidden');
    if (work.working) {
      syncMenuBarEarnings(`+${work.earnedExact.toFixed(2)}豆`);
    } else {
      syncMenuBarEarnings('');
    }

    // Borderless caption
    nameDisplayEl.textContent = state.name;
    const statusInfo = computeStatusInfo();
    statusDisplayEl.textContent = statusInfo.text;
    statusDisplayEl.dataset.attention = statusInfo.attention ? 'true' : 'false';
    appShell.classList.toggle('is-bedtime', Boolean(statusInfo.bedtimePrompt));

    // Alert dots: Lotus (Health/Energy) vs Event (Unread Mail)
    const unreadMails = state.letters.filter((m) => !m.read).length;
    healthAlertDot.classList.toggle('hidden', !(state.isSick || state.health <= 0 || state.energy < 20));
    eventAlertDot.classList.toggle('hidden', unreadMails === 0);

    // Floating clickable official mail icon above Huabao's head when unread letters exist
    const showHeadMail = unreadMails > 0 && !isDragging;
    mailFloatBtn.classList.toggle('hidden', !showHeadMail);
    if (showHeadMail) {
      mailFloatCount.textContent = String(unreadMails);
      ensureMailFloatSwfMounted();
    }

    // Panel Header & Xiandou Balance
    const titleMap = {
      status: '花宝状态', growth: '成长阶段', ceremony: '选择你的小花宝', feed: '喂食用品', clean: '清洁用品',
      health: '精力与健康', event: '花宝事件', focus: '专注陪伴',
      tarot: '塔罗牌占卜', letter: '花宝信箱', memo: '花宝备忘录', weather: '明日天气'
    };
    if (activePanel) panelTitleEl.textContent = titleMap[activePanel] || '花宝状态';
    panelBeansNum.textContent = String(Math.floor(state.beans));
    panelGrowthBtn.classList.toggle('hidden', activePanel !== 'status');
    panelBackBtn.classList.toggle('hidden', !(activePanel === 'growth' || activePanel === 'ceremony' || EVENT_SUBVIEWS.includes(activePanel)));
    Object.keys(views).forEach((k) => views[k].classList.toggle('hidden', activePanel !== k));

    // Status View (ALWAYS shows preserved real growth progress bar!)
    if (document.activeElement !== nameInput) nameInput.value = state.name;
    barHunger.style.width = `${state.hunger}%`;
    barClean.style.width = `${state.clean}%`;
    barMood.style.width = `${state.mood}%`;
    barEnergy.style.width = `${state.energy}%`;
    barHealth.style.width = `${state.health}%`;
    valHunger.textContent = String(Math.round(state.hunger));
    valClean.textContent = String(Math.round(state.clean));
    valMood.textContent = String(Math.round(state.mood));
    valEnergy.textContent = String(Math.round(state.energy));
    valHealth.textContent = String(Math.round(state.health));

    // Health & Energy 2-Card View (Left: Snow Lotus, Right: Rest)
    const isSleeping = Boolean(state.sleepStartedAt);
    healthMedSlot.classList.toggle('is-sick', state.isSick);
    sleepToggleBtn.classList.toggle('is-running', isSleeping);
    sleepStatusTag.classList.toggle('hidden', !isSleeping);
    sleepSlotName.textContent = isSleeping ? '醒来' : '休息';
    sleepSlotSub.textContent = isSleeping ? '睡觉中' : '回复精力';

    const showStatusGrowth = Boolean(state.autoGrow) && (!g.isMiracle || g.activeMiracleGrowth);
    statusGrowthBox.classList.toggle('hidden', !showStatusGrowth);
    if (showStatusGrowth) {
      growthStageLabel.textContent = g.realStageLabel;
      growthDaysText.textContent = g.realDaysText;
      barGrowth.style.width = `${g.realPct}%`;
    }

    // Growth View
    growthRealLabel.textContent = `成长进度 · ${g.realStageLabel}`;
    growthRealText.textContent = g.realDaysText;
    barGrowthReal.style.width = `${g.realPct}%`;
    autoGrowCheckbox.checked = state.autoGrow;
    stageButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.form === g.formId));
    kingdomButtons.forEach((btn) => btn.classList.toggle('is-active', btn.dataset.kingdom === state.kingdom));
    toggleMiracleBtn.classList.toggle('is-miracle', g.isMiracle);
    toggleMiracleBtn.textContent = g.isMiracle ? '切回普通' : '觉醒奇妙';
    if (g.normalPerfectFull) {
      growthHintEl.textContent = g.activeMiracleGrowth
        ? '已正式觉醒奇妙花宝并按 7/14/21 天累计奇妙成长！'
        : '普通完美进度条已满！点「觉醒奇妙」即可开启奇妙成长。';
    } else if (state.autoGrow) {
      const left = Math.max(1, Math.ceil(42 - (Date.now() - state.adoptedAt) / DAY_MS));
      growthHintEl.textContent = `按天成长中（距普通完美满21天约 ${left} 天）；未满前切奇妙会自动取消按天成长并保留进度。`;
    } else {
      growthHintEl.textContent = '当前为预览模式（成长进度已保留，未累计奇妙成长）；勾选「按天成长」恢复真实形态。';
    }

    muteBtn.classList.toggle('is-muted', state.muted);
    muteSlash.classList.toggle('hidden', !state.muted);
    scaleButtons.forEach((btn) => btn.classList.toggle('is-active', Number(btn.dataset.scale) === state.scale));
    idleAnimToggle.checked = state.idleAnimEnabled;
    idleAnimInterval.value = String(state.idleAnimIntervalSec);
    idleAnimInterval.disabled = !state.idleAnimEnabled;

    // Update Inventory Counts on Item Cards
    document.querySelectorAll('[data-qty-for]').forEach((el) => {
      const id = el.dataset.qtyFor;
      const qty = state.inventory[id] || 0;
      el.textContent = `×${qty}`;
      el.classList.toggle('zero', qty === 0);
    });

    // Event 3×2 Tile View
    const openNow = isWithinWorkHours();
    tileWork.classList.toggle('is-active-tile', work.working);
    tileWorkBadge.classList.toggle('hidden', !work.working);
    tileWorkBadge.textContent = work.working ? `+${work.earnedExact.toFixed(1)}` : '';
    tileWorkLabel.textContent = work.working ? '结束领薪' : '花宝打工';

    tileFocus.classList.toggle('is-active-tile', focusRunning);
    tileFocusBadge.classList.toggle('hidden', !focusRunning);
    tileFocusBadge.textContent = formatMMSS(focusRemainingSec);
    if (tileFocusLabel) tileFocusLabel.textContent = focusRunning ? '取消专注' : '专注陪伴';

    tileLetterBadge.classList.toggle('hidden', unreadMails === 0);
    tileLetterBadge.textContent = String(unreadMails);

    if (work.working) {
      eventSummaryHint.textContent = `打工中：${work.loc.place}（待领 +${work.earnedExact.toFixed(2)} 豆）`;
    } else if (focusRunning) {
      eventSummaryHint.textContent = `专注陪伴中：剩余 ${formatMMSS(focusRemainingSec)}`;
    } else {
      eventSummaryHint.textContent = openNow ? '每日 10:30–18:30 可打工（300豆/h）' : '打工开放时间：每日 10:30–18:30';
    }

    // Event Sub-view: Focus
    focusPanelClock.textContent = formatMMSS(focusRemainingSec);
    focusToggleBtn.textContent = focusRunning ? '暂停专注' : (focusRemainingSec < FOCUS_DURATION_SEC ? '继续专注' : '开始专注');
    focusToggleBtn.classList.toggle('is-running', focusRunning);

    // Event Sub-view: Tarot (1 draw per day; hide button after drawing today!)
    const drewToday = Boolean(state.lastTarot && state.lastTarot.date === todayDateKey());
    if (drewToday) {
      tarotCardName.textContent = state.lastTarot.name;
      tarotOrientTag.textContent = state.lastTarot.upright ? '正位' : '逆位';
      tarotFlowerLine.textContent = `✿ ${state.lastTarot.flower}`;
      tarotMeaning.textContent = state.lastTarot.meaning;
      tarotDrawBtn.classList.add('hidden');
    } else {
      tarotCardName.textContent = '拉贝尔花语塔罗';
      tarotOrientTag.textContent = '每日一签';
      tarotFlowerLine.textContent = '点击下方抽取今日花语指引 ✨';
      tarotMeaning.textContent = '默念你此刻的心愿，让美丽国小花宝为你翻开一张花语塔罗牌吧~';
      tarotDrawBtn.classList.remove('hidden');
    }

    actionButtons.forEach((btn) => {
      const a = btn.dataset.action;
      const isStatusSub = a === 'status' && (activePanel === 'status' || activePanel === 'growth');
      const isEventSub = a === 'event' && (activePanel === 'event' || EVENT_SUBVIEWS.includes(activePanel));
      btn.classList.toggle('is-active', isStatusSub || isEventSub || activePanel === a);
    });
  }

  // ===== Toasts & Particles =====
  function showToast(text) {
    const pill = document.createElement('div');
    pill.className = 'toast-pill';
    pill.textContent = text;
    toastLayer.appendChild(pill);
    setTimeout(() => pill.remove(), 1650);
  }

  function spawnFx(char, x, y, size = 20) {
    const el = document.createElement('span');
    el.className = 'fx-particle';
    el.textContent = char;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.fontSize = `${size}px`;
    el.style.color = '#ff7ab0';
    el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 32)}px`);
    el.style.setProperty('--dy', `${-30 - Math.round(Math.random() * 20)}px`);
    el.style.setProperty('--dur', '1.1s');
    fxLayer.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  function spawnHearts() {
    for (let i = 0; i < 4; i++) {
      const el = document.createElement('span');
      el.className = 'fx-particle';
      el.textContent = i % 2 === 0 ? '♥' : '✿';
      el.style.left = `${44 + Math.random() * 58}px`;
      el.style.top = `${36 + Math.random() * 24}px`;
      el.style.fontSize = `${12 + Math.random() * 4}px`;
      el.style.color = i % 2 === 0 ? '#ff699e' : '#ff9cc4';
      el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 38)}px`);
      el.style.setProperty('--dy', `${-34 - Math.round(Math.random() * 24)}px`);
      el.style.setProperty('--dur', `${1.0 + Math.random() * 0.35}s`);
      fxLayer.appendChild(el);
      setTimeout(() => el.remove(), 1400);
    }
  }

  // ===== Buy & Consume Official Items =====
  function buyItem(item, silent = false) {
    if (state.beans < item.price) {
      showToast(`仙豆不足（需 ${item.price} 仙豆），去打工赚仙豆吧~`);
      return false;
    }
    state.beans -= item.price;
    state.inventory[item.id] = (state.inventory[item.id] || 0) + 1;
    if (!silent) {
      playChime([[783.99, 0, 0.1], [1046.5, 0.08, 0.14]], 0.055);
      showToast(`已购入 ${item.name}（-${item.price}仙豆）`);
      renderAll();
      saveState();
    }
    return true;
  }

  function ensureAndConsume(item) {
    const qty = state.inventory[item.id] || 0;
    if (qty <= 0) {
      showToast(`没有${item.name}，请先点左上角「+」购买~`);
      return { ok: false };
    }
    state.inventory[item.id] = qty - 1;
    return { ok: true };
  }

  function runOneShotAction(kind, clipId, label, durationMs, wide = true) {
    if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
    currentAction = { kind, clipId, label, wide };
    renderAll();
    actionTimer = setTimeout(() => {
      currentAction = null;
      renderAll();
    }, durationMs);
  }

  function useFeedItem(item) {
    if (state.hunger >= 99.5) {
      showToast('花宝已经吃饱啦，不需要再喂哦~');
      return;
    }
    const res = ensureAndConsume(item);
    if (!res.ok) return;
    const before = state.hunger;
    state.hunger = clamp(state.hunger + item.hunger, 0, 100);
    state.mood = clamp(state.mood + item.mood, 0, 100);
    state.energy = clamp(state.energy + 4, 0, 100);
    if (!state.isSick) state.health = clamp(state.health + item.health, 0, 100);
    updateSicknessTracker();
    playChime([[523.25, 0, 0.12], [659.25, 0.09, 0.14], [783.99, 0.18, 0.2]]);
    const gained = Math.round(state.hunger - before);
    showToast(`喂食${item.name} · 饱食 +${gained}`);
    runOneShotAction('feed', item.id, item.name, 4800, true);
    saveState();
  }

  function useCleanItem(item) {
    if (state.clean >= 99.5) {
      showToast('花宝已经香喷喷啦，不需要清洁哦~');
      return;
    }
    const res = ensureAndConsume(item);
    if (!res.ok) return;
    const before = state.clean;
    state.clean = clamp(state.clean + item.clean, 0, 100);
    state.mood = clamp(state.mood + item.mood, 0, 100);
    if (!state.isSick) state.health = clamp(state.health + item.health, 0, 100);
    updateSicknessTracker();
    playChime([[587.33, 0, 0.1], [739.99, 0.08, 0.11], [880, 0.16, 0.13], [1174.66, 0.24, 0.2]], 0.06);
    const gained = Math.round(state.clean - before);
    showToast(`使用${item.name} · 清洁 +${gained}`);
    runOneShotAction('clean', item.id, item.name, 5200, true);
    saveState();
  }

  function useMedicineItem(item) {
    if (!state.isSick) {
      showToast('未生病不需要使用');
      return;
    }
    const res = ensureAndConsume(item);
    if (!res.ok) return;
    state.isSick = false;
    state.healthZeroSince = null;
    state.health = clamp(state.health + item.health, 0, 100);
    state.hunger = clamp(state.hunger + item.bonus, 0, 100);
    state.clean = clamp(state.clean + item.bonus, 0, 100);
    state.mood = clamp(state.mood + item.bonus, 0, 100);
    state.energy = clamp(state.energy + item.bonus, 0, 100);
    playChime([[523.25, 0, 0.12], [659.25, 0.1, 0.12], [783.99, 0.2, 0.14], [1046.5, 0.3, 0.26]], 0.075);
    showToast(`${item.name}生效，花宝痊愈啦!`);
    runOneShotAction('med', item.id, item.name, 4600, true);
    saveState();
  }

  // ===== Zone Petting =====
  let zoneFxTimer = null;
  function showZonePetIcon(iconUrl, xPx, yPx) {
    clearTimeout(zoneFxTimer);
    petZoneFxEl.innerHTML = '';
    petZoneFxEl.style.left = `${clamp(xPx, 68, 200)}px`;
    petZoneFxEl.style.top = `${clamp(yPx, 58, 174)}px`;
    petZoneFxEl.classList.remove('hidden');
    void petZoneFxEl.offsetWidth;
    if (window.RufflePlayer) {
      const ruffle = window.RufflePlayer.newest();
      if (ruffle) {
        const player = ruffle.createPlayer();
        petZoneFxEl.appendChild(player);
        player.load({
          url: iconUrl, preferredRenderer: 'canvas', wmode: 'transparent', backgroundColor: null,
          autoplay: 'on', unmuteOverlay: 'hidden', contextMenu: 'off', splashScreen: false, preloader: false, letterbox: 'off', scale: 'showAll', quality: 'high', warnOnUnsupportedContent: false
        }).catch(() => {});
      }
    }
    zoneFxTimer = setTimeout(() => { petZoneFxEl.classList.add('hidden'); petZoneFxEl.innerHTML = ''; }, 1850);
  }

  function petHuabaoAt(clientX, clientY) {
    const rigRect = huabaoRigEl.getBoundingClientRect();
    const stageRect = stageEl.getBoundingClientRect();
    const relY = clamp((clientY - rigRect.top) / (rigRect.height || 1), 0, 1);
    const relXStage = (clientX - stageRect.left) / (stageRect.width || 1);
    const relYStage = (clientY - stageRect.top) / (stageRect.height || 1);
    const zoneKey = relY < 0.46 ? 'head' : (relY < 0.72 ? 'cheek' : 'tickle');
    const zone = PET_ZONES[zoneKey];

    state.mood = clamp(state.mood + zone.mood, 0, 100);
    if (!state.isSick && state.hunger > 50 && state.clean > 50) state.health = clamp(state.health + 2, 0, 100);
    updateSicknessTracker();
    playChime([[698.46, 0, 0.12], [880, 0.1, 0.2]], 0.06);
    spawnHearts();
    showZonePetIcon(zone.icon, relXStage * 268, relYStage * 192);
    showToast(zone.toast);

    if (!focusRunning && !state.workStartedAt && !state.isSick) {
      runOneShotAction('pet', zone.clipId, zone.label, 4200, true);
    } else {
      renderAll();
    }
    saveState();
  }

  // ===== Health 2-Card Hover & Click Bindings (Fixed footer line -> zero height twitching!) =====
  const DEFAULT_HEALTH_HINT = '雪莲：治病 · 休息：回复精力';
  healthMedSlot.addEventListener('mouseenter', () => { healthHoverHint.textContent = '药用雪莲：治病（25仙豆，生病时使用）'; });
  healthMedSlot.addEventListener('mouseleave', () => { healthHoverHint.textContent = DEFAULT_HEALTH_HINT; });
  healthMedSlot.addEventListener('click', () => useMedicineItem(MED_ITEMS[0]));
  medBuyPlus.addEventListener('click', (e) => {
    e.stopPropagation();
    buyItem(MED_ITEMS[0]);
  });

  sleepToggleBtn.addEventListener('mouseenter', () => { healthHoverHint.textContent = '休息：睡觉回复精力与健康'; });
  sleepToggleBtn.addEventListener('mouseleave', () => { healthHoverHint.textContent = DEFAULT_HEALTH_HINT; });

  // ===== Event 3×2 Tiles & Sub-view Bindings =====
  function settleWorkEarnings(silent = false) {
    if (!state.workStartedAt) return 0;
    const w = getWorkStats();
    state.workStartedAt = null;
    state.workBankedBeans = (state.workBankedBeans || 0) + w.earnedExact;
    const whole = Math.floor(state.workBankedBeans);
    if (whole > 0) {
      state.beans += whole;
      state.workBankedBeans = Math.round((state.workBankedBeans - whole) * 10000) / 10000;
    }
    if (!silent) {
      playChime([[659.25, 0, 0.1], [880, 0.1, 0.22]], 0.07);
      const bankedNote = state.workBankedBeans > 0.005 ? `（余 ${state.workBankedBeans.toFixed(2)} 豆已暂存）` : '';
      showToast(`${w.loc.place}打工结束：+${w.earnedExact.toFixed(2)} 豆${bankedNote}`);
    }
    return w.earnedExact;
  }

  function startSleep() {
    if (state.sleepStartedAt) return;
    if (state.workStartedAt) settleWorkEarnings(true);
    if (focusRunning) {
      focusRunning = false;
      clearInterval(focusInterval);
      focusInterval = null;
    }
    stopIdleAnimTimer();
    if (currentAction && currentAction.kind === 'idle-anim') {
      if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
      currentAction = null;
    }
    state.sleepStartedAt = Date.now();
    playChime([[523.25, 0, 0.14], [440, 0.14, 0.22]], 0.055);
    showToast('花宝盖好花瓣被子睡着啦 Zzz');
    renderAll();
    saveState();
  }

  function wakeUpSleep(toastMsg = '花宝伸个懒腰醒来啦~') {
    if (!state.sleepStartedAt) return;
    state.sleepStartedAt = null;
    rescheduleIdleAction();
    playChime([[659.25, 0, 0.1], [880, 0.1, 0.18]], 0.065);
    showToast(toastMsg);
    renderAll();
    saveState();
  }

  sleepToggleBtn.addEventListener('click', () => {
    if (state.sleepStartedAt) wakeUpSleep('花宝伸个懒腰醒来啦~');
    else startSleep();
  });

  tileWork.addEventListener('click', () => {
    if (state.workStartedAt) {
      settleWorkEarnings(false);
    } else {
      const dayBlock = getWorkDayBlockReason();
      if (dayBlock) {
        showToast(dayBlock);
        return;
      }
      if (!isWithinWorkHours()) {
        showToast('仅限工作日 10:30–18:30 之间打工，现在先休息一下吧~');
        return;
      }
      if (state.energy < 10) {
        showToast('花宝精力不足，先点雪莲图标休息回复吧~');
        return;
      }
      if (state.sleepStartedAt) state.sleepStartedAt = null;
      if (focusRunning) {
        focusRunning = false;
        clearInterval(focusInterval);
        focusInterval = null;
      }
      state.workLocation = pickRandomWorkLocation(state.workLocation);
      state.workStartedAt = Date.now();
      const loc = WORK_LOCATIONS[state.workLocation] || WORK_LOCATIONS.news;
      playChime([[587.33, 0, 0.1], [783.99, 0.1, 0.18]], 0.065);
      showToast(`打工中：${loc.place}`);
    }
    renderAll();
    saveState();
  });

  // Clicking floating mail icon above Huabao opens mailbox directly (without dragging/petting)
  mailFloatBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
  mailFloatBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    activePanel = 'letter';
    openLetterIdx = null;
    clearActiveIconPlayers();
    ensureDailyLetters();
    revealTools();
    syncWindowLayout();
    renderMailbox();
    renderAll();
  });

  tileFocus.addEventListener('click', toggleFocusTimer);
  tileTarot.addEventListener('click', () => { activePanel = 'tarot'; clearActiveIconPlayers(); renderAll(); });
  tileLetter.addEventListener('click', () => {
    activePanel = 'letter';
    openLetterIdx = null;
    clearActiveIconPlayers();
    ensureDailyLetters();
    renderMailbox();
    renderAll();
  });
  tileMemo.addEventListener('click', () => { activePanel = 'memo'; clearActiveIconPlayers(); renderMemos(); renderAll(); });
  tileWeather.addEventListener('click', () => {
    activePanel = 'weather';
    clearActiveIconPlayers();
    renderAll();
    if (!lastWeatherData) requestTomorrowWeather();
  });

  // Tarot Draw (Strictly 1 draw per day, button hides after drawing!)
  tarotDrawBtn.addEventListener('click', () => {
    const today = todayDateKey();
    if (state.lastTarot && state.lastTarot.date === today) return;
    const card = TAROT_DECK[Math.floor(Math.random() * TAROT_DECK.length)];
    const upright = Math.random() >= 0.35;
    state.lastTarot = {
      name: card.name,
      flower: card.flower,
      upright,
      meaning: upright ? card.up : card.rev,
      date: today
    };
    playChime([[659.25, 0, 0.1], [783.99, 0.09, 0.12], [1046.5, 0.18, 0.24]], 0.07);
    showToast(`抽到「${card.name}·${upright ? '正位' : '逆位'}」✨`);
    renderAll();
    saveState();
  });

  // ===== Huabao Automatic Daily Mailbox (1-3 Random Letters/Day, No Manual Receive Button!) =====
  function ensureDailyLetters() {
    const today = todayDateKey();
    if (state.lastLetterGenDate === today && state.letters.length > 0) return 0;
    state.lastLetterGenDate = today;
    const count = 1 + Math.floor(Math.random() * 3); // 1 ~ 3 封
    const pool = [
      { title: '温馨提示：记得多喝温水呀', body: `忙起来也别忘了站起来伸个懒腰、喝口温水哦！眼睛看屏幕久了可以眨眨眼看看窗外，我一直在这里陪着你~` },
      { title: '天气小叮嘱 · 照顾好自己', body: `早晚温差变化大的时候容易着凉，明天出门前记得点「明日天气」看看气温，带好小伞或外套呀！` },
      { title: '在美丽湖东看到超美荷花！', body: `今天风吹过湖面的时候，我收集了亮晶晶的晨露。不管你今天顺不顺利，我都觉得你超级棒！` },
      { title: '关于今天的小小见闻', body: `刚才偷偷路过叶子报馆和甜品屋，闻到好香的咖啡松饼味~ 赚到的仙豆我都乖乖帮你存着啦！` },
      { title: '给努力发光的你 ✿', body: `拉贝尔大陆的每一朵花都有自己的花期，不用着急呀！累了就点雪莲图标让我陪你一起休息一会儿吧。` },
      { title: '今晚也要早点睡哦~', body: `熬夜会让精力掉得很快哒！把手头的小事写进备忘录，晚上早点钻进被窝做个甜甜的花仙梦吧。` }
    ];
    // Shuffle and pick `count` distinct letters
    const shuffled = pool.slice().sort(() => Math.random() - 0.5).slice(0, count);
    shuffled.forEach((item) => {
      state.letters.unshift({ title: item.title, body: item.body, date: today, read: false });
    });
    if (state.letters.length > 24) state.letters.length = 24;
    return shuffled.length;
  }

  function checkAndNotifyDailyLetters() {
    const added = ensureDailyLetters();
    if (added > 0) {
      if (activePanel === 'letter') renderMailbox();
      renderAll();
      saveState();
      playChime([[659.25, 0, 0.09], [880, 0.08, 0.16]], 0.055);
      showToast(`花宝给你送来 ${added} 封新信件 ✉`);
    }
    return added;
  }

  function renderMailbox() {
    if (openLetterIdx !== null && state.letters[openLetterIdx]) {
      const cur = state.letters[openLetterIdx];
      mailboxList.classList.add('hidden');
      letterDetail.classList.remove('hidden');
      letterTitle.textContent = cur.title;
      letterDate.textContent = cur.date;
      letterBody.textContent = cur.body;
      letterSign.textContent = `—— ${state.name} ✿`;
      return;
    }
    letterDetail.classList.add('hidden');
    mailboxList.classList.remove('hidden');
    mailboxList.innerHTML = '';
    if (state.letters.length === 0) {
      mailboxList.innerHTML = '<div class="memo-empty">信箱暂时空空的~</div>';
      return;
    }
    state.letters.forEach((mail, idx) => {
      const btn = document.createElement('button');
      btn.className = `mail-row${mail.read ? ' is-read' : ''}`;
      btn.type = 'button';
      btn.innerHTML = `
        <span class="mail-row-left">
          ${mail.read ? '' : '<span class="mail-unread-dot"></span>'}
          <span class="mail-row-title"></span>
        </span>
        <span class="mail-row-date">${mail.date.slice(5)}</span>
      `;
      btn.querySelector('.mail-row-title').textContent = mail.title;
      btn.addEventListener('click', () => {
        state.letters[idx].read = true;
        openLetterIdx = idx;
        renderMailbox();
        renderAll();
        saveState();
      });
      mailboxList.appendChild(btn);
    });
  }

  letterBackListBtn.addEventListener('click', () => {
    openLetterIdx = null;
    renderMailbox();
  });

  // ===== Tomorrow Weather Query (via Native macOS URLSession) =====
  function requestTomorrowWeather() {
    const city = weatherCityInput.value.trim();
    state.weatherCity = city;
    weatherCityTitle.textContent = city ? `${city} · 明日天气` : '正在查询明日天气...';
    weatherMainLine.textContent = '花宝正在飞去观星台查看天气~';
    weatherTipLine.textContent = '请稍等片刻...';
    saveState();
    const sent = postHostMessage({ type: 'fetchWeather', city });
    if (!sent) {
      weatherMainLine.textContent = '请在桌面端小花宝中使用天气查询~';
    }
  }

  weatherQueryBtn.addEventListener('click', requestTomorrowWeather);
  weatherCityInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); requestTomorrowWeather(); } });

  window.__huabaoWeatherResult = function (res) {
    if (!res || !res.ok) {
      weatherCityTitle.textContent = '明日天气';
      weatherMainLine.textContent = '查询失败，请检查网络或换个城市名试试~';
      weatherTipLine.textContent = (res && res.error) || '稍后再试';
      return;
    }
    lastWeatherData = res;
    weatherCityTitle.textContent = `${res.city} · 明日天气`;
    if (res.date && res.date.length >= 10) {
      const parts = res.date.split('-');
      weatherDateTag.textContent = `${Number(parts[1])}月${Number(parts[2])}日`;
    } else {
      weatherDateTag.textContent = '明天';
    }
    weatherMainLine.textContent = `${res.desc} · ${res.minC}°C ~ ${res.maxC}°C`;
    const rain = Number(res.rainChance || 0);
    const minT = Number(res.minC);
    let tip = '天气很舒服，适合好心情出门呀 ✿';
    if (rain >= 40 || String(res.desc).includes('雨')) tip = `降雨概率约 ${rain}%，明天出门记得带上小伞哦~`;
    else if (!Number.isNaN(minT) && minT <= 8) tip = '明天有点冷飕飕的，记得多穿一件暖暖的外套呀~';
    else if (!Number.isNaN(minT) && minT >= 26) tip = '明天比较热，注意防晒多喝清凉花露水~';
    weatherTipLine.textContent = tip;
  };

  // Memo Checklist
  function renderMemos() {
    memoList.innerHTML = '';
    if (!state.memos || state.memos.length === 0) {
      memoList.innerHTML = '<div class="memo-empty">还没有备忘事项，在上方输入添加吧~</div>';
      return;
    }
    state.memos.forEach((m, i) => {
      const row = document.createElement('div');
      row.className = `memo-item${m.done ? ' is-done' : ''}`;
      row.innerHTML = `
        <label class="memo-left">
          <input type="checkbox" ${m.done ? 'checked' : ''} />
          <span></span>
        </label>
        <button class="memo-del" title="删除">×</button>
      `;
      row.querySelector('span').textContent = m.text;
      row.querySelector('input').addEventListener('change', (e) => {
        state.memos[i].done = e.target.checked;
        renderMemos();
        saveState();
      });
      row.querySelector('.memo-del').addEventListener('click', () => {
        state.memos.splice(i, 1);
        renderMemos();
        saveState();
      });
      memoList.appendChild(row);
    });
  }

  function addMemoFromInput() {
    const text = memoInput.value.trim().slice(0, 40);
    if (!text) return;
    state.memos.unshift({ text, done: false });
    if (state.memos.length > 40) state.memos.length = 40;
    memoInput.value = '';
    renderMemos();
    saveState();
  }
  memoAddBtn.addEventListener('click', addMemoFromInput);
  memoInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addMemoFromInput(); } });

  const FOCUS_COMPLETE_LINES = [
    '专注满 40 分钟啦！快站起来走两步、喝口温水，休息 5 分钟再继续吧~',
    '哇，好认真呀！现在休息 5 分钟，伸个大懒腰、看看窗外放松下眼睛吧✿',
    '40 分钟达成！离开屏幕活动一下肩膀，去倒杯水润润喉咙，休息 5 分钟哦~',
    '辛苦啦！花宝监督你休息 5 分钟：站起来溜达一圈、喝几口水，充好电再出发！',
    '叮咚~ 专注完成！眨眨眼睛、转转脖子，顺便喝杯水歇 5 分钟吧♡',
    '太棒啦！已经专心工作 40 分钟了，快起身舒展一下身体，给自己放 5 分钟小假~',
    '专注计时结束啦！去接杯水喝、原地走动一下，让大脑和眼睛休息 5 分钟吧✿',
    '小花宝为你鼓掌！先停下手头的事，站起来伸展 5 分钟、喝口水再回来哦~'
  ];

  let speechBubbleTimer = null;
  function hideSpeechBubble() {
    if (speechBubbleTimer) { clearTimeout(speechBubbleTimer); speechBubbleTimer = null; }
    speechBubbleEl.classList.add('hidden');
  }
  function showSpeechBubble(text, rewardText = '', durationMs = 16000) {
    if (speechBubbleTimer) { clearTimeout(speechBubbleTimer); speechBubbleTimer = null; }
    speechBubbleText.textContent = text;
    if (rewardText) {
      speechBubbleReward.textContent = rewardText;
      speechBubbleReward.classList.remove('hidden');
    } else {
      speechBubbleReward.classList.add('hidden');
    }
    speechBubbleEl.classList.remove('hidden');
    speechBubbleTimer = setTimeout(hideSpeechBubble, durationMs);
  }
  speechBubbleEl.addEventListener('click', (e) => { e.stopPropagation(); hideSpeechBubble(); });

  function toggleFocusTimer() {
    if (focusRunning) {
      focusRunning = false;
      clearInterval(focusInterval);
      focusInterval = null;
      focusRemainingSec = FOCUS_DURATION_SEC;
      rescheduleIdleAction();
      showToast('已取消专注陪伴');
      renderAll();
      return;
    }
    if (state.sleepStartedAt) state.sleepStartedAt = null;
    if (state.workStartedAt) {
      // Auto-settle active work shift when switching to focus (zero seconds lost!)
      settleWorkEarnings(true);
    }
    // Cancel any pending or active spontaneous idle animation during Focus
    stopIdleAnimTimer();
    if (currentAction && currentAction.kind === 'idle-anim') {
      if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
      currentAction = null;
    }
    focusRemainingSec = FOCUS_DURATION_SEC;
    focusRunning = true;
    focusAnimIndex = Math.floor(Math.random() * FOCUS_MODES.length);
    playChime([[659.25, 0, 0.12], [880, 0.1, 0.2]], 0.065);
    showToast('开始 40 分钟专注陪伴~');
    renderAll();

    focusInterval = setInterval(() => {
      focusRemainingSec -= 1;
      if (focusRemainingSec > 0 && focusRemainingSec % 300 === 0) {
        focusAnimIndex = (focusAnimIndex + 1 + Math.floor(Math.random() * Math.max(1, FOCUS_MODES.length - 1))) % FOCUS_MODES.length;
      }
      if (focusRemainingSec <= 0) {
        focusRemainingSec = 0;
        focusRunning = false;
        clearInterval(focusInterval);
        focusInterval = null;
        rescheduleIdleAction();
        state.mood = clamp(state.mood + 20, 0, 100);
        if (!state.isSick) state.health = clamp(state.health + 10, 0, 100);
        const rewardFood = FEED_ITEMS[Math.floor(Math.random() * FEED_ITEMS.length)];
        const rewardClean = CLEAN_ITEMS[Math.floor(Math.random() * CLEAN_ITEMS.length)];
        state.inventory[rewardFood.id] = (state.inventory[rewardFood.id] || 0) + 1;
        state.inventory[rewardClean.id] = (state.inventory[rewardClean.id] || 0) + 1;
        const restLine = FOCUS_COMPLETE_LINES[Math.floor(Math.random() * FOCUS_COMPLETE_LINES.length)];
        playChime([[523.25, 0, 0.12], [659.25, 0.1, 0.12], [783.99, 0.2, 0.14], [1046.5, 0.32, 0.3]], 0.08);
        spawnFx('✨', 100, 96, 26);
        spawnFx('✿', 168, 96, 24);
        showSpeechBubble(restLine, `🎁 奖励：${rewardFood.name} ×1、${rewardClean.name} ×1`, 16000);
        saveState();
      }
      renderAll();
    }, 1000);
  }

  focusToggleBtn.addEventListener('click', toggleFocusTimer);
  focusResetBtn.addEventListener('click', () => {
    focusRunning = false;
    clearInterval(focusInterval);
    focusInterval = null;
    focusRemainingSec = FOCUS_DURATION_SEC;
    rescheduleIdleAction();
    renderAll();
  });

  // ===== Official SWF Icon Mounting (Static Quick-Bar + Xiandou + Dynamic Panel Grids) =====
  function mountSingleStaticSwf(box) {
    if (!box || box.dataset.mounted === 'true' || !window.RufflePlayer) return;
    const ruffle = window.RufflePlayer.newest();
    if (!ruffle) return;
    box.dataset.mounted = 'true';
    box.innerHTML = '';
    const player = ruffle.createPlayer();
    player.style.pointerEvents = 'none';
    box.appendChild(player);
    player.load({
      url: box.dataset.staticSwf, preferredRenderer: 'canvas', wmode: 'transparent', backgroundColor: null,
      autoplay: 'on', unmuteOverlay: 'hidden', contextMenu: 'off', splashScreen: false, preloader: false, letterbox: 'off', scale: 'showAll', quality: 'high'
    }).catch(() => {});
  }

  function ensureMailFloatSwfMounted() {
    const box = mailFloatBtn && mailFloatBtn.querySelector('[data-static-swf]');
    if (!box || mailFloatBtn.classList.contains('hidden')) return;
    if (box.dataset.mounted !== 'true') mountSingleStaticSwf(box);
  }

  function mountStaticSwfIcons() {
    if (!window.RufflePlayer) return;
    document.querySelectorAll('[data-static-swf]').forEach((box) => {
      // Skip hidden floating mail button at startup; mount it the moment it becomes visible so Ruffle canvas never initializes at 0x0
      if (mailFloatBtn && mailFloatBtn.contains(box) && mailFloatBtn.classList.contains('hidden')) return;
      mountSingleStaticSwf(box);
    });
  }

  function clearActiveIconPlayers() {
    activeIconPlayers.forEach((p) => { try { p.remove(); } catch (_) {} });
    activeIconPlayers = [];
  }

  function mountPanelSwfIcons(panelName) {
    clearActiveIconPlayers();
    if (!panelName || !views[panelName] || !window.RufflePlayer) return;
    const ruffle = window.RufflePlayer.newest();
    if (!ruffle) return;
    views[panelName].querySelectorAll('.swf-icon-box[data-icon-swf]').forEach((box) => {
      box.innerHTML = '';
      const player = ruffle.createPlayer();
      player.style.pointerEvents = 'none';
      box.appendChild(player);
      activeIconPlayers.push(player);
      fetchSwfBytes(box.dataset.iconSwf).then((bytes) => {
        if (!box.contains(player)) return;
        return player.load({
          data: bytes.slice(), preferredRenderer: 'canvas', wmode: 'transparent', backgroundColor: null,
          autoplay: 'on', unmuteOverlay: 'hidden', contextMenu: 'off', splashScreen: false, preloader: false,
          letterbox: 'off', scale: 'showAll', quality: 'high', warnOnUnsupportedContent: false, showSwfDownload: false
        });
      }).catch(() => {});
    });
  }

  // Build Shop + Inventory Grids
  function buildItemGrid(items, container, hintEl, onUse) {
    items.forEach((item) => {
      const slot = document.createElement('div');
      slot.className = 'item-slot';
      slot.setAttribute('role', 'button');
      slot.innerHTML = `
        <button class="item-buy-plus" title="花费 ${item.price} 仙豆购买 1 个">+</button>
        <span class="item-qty" data-qty-for="${item.id}">×0</span>
        <div class="swf-icon-box" data-icon-swf="${item.icon}"></div>
        <span class="item-name">${item.name}</span>
        <span class="item-price">${item.price}豆</span>
      `;
      slot.addEventListener('mouseenter', () => { hintEl.textContent = item.desc; });
      slot.addEventListener('click', () => onUse(item));
      slot.querySelector('.item-buy-plus').addEventListener('click', (e) => {
        e.stopPropagation();
        buyItem(item);
      });
      container.appendChild(slot);
    });
  }

  buildItemGrid(FEED_ITEMS, feedGrid, feedHint, useFeedItem);
  buildItemGrid(CLEAN_ITEMS, cleanGrid, cleanHint, useCleanItem);

  // ===== Panel & Strict Growth Bindings =====
  function openPanel(panelName) {
    if (activePanel === panelName) {
      activePanel = null;
      clearActiveIconPlayers();
    } else {
      activePanel = panelName;
      revealTools();
    }
    syncWindowLayout();
    renderAll();
    if (activePanel === 'growth' || activePanel === 'feed' || activePanel === 'clean' || activePanel === 'health' || activePanel === 'event' || activePanel === 'ceremony') {
      mountPanelSwfIcons(activePanel);
      if (activePanel === 'growth') prewarmKingdomSwfs(resolveDisplayForm().formId);
    } else {
      clearActiveIconPlayers();
    }
  }

  // ===== 4 Kingdoms Switcher & Opening Baby Huabao Picker =====
  function openCeremony(isRetest = false) {
    activePanel = 'ceremony';
    revealTools();
    syncWindowLayout();
    renderAll();
    mountPanelSwfIcons('ceremony');
    if (isRetest) showToast('选择一只婴儿小花宝体验开局领养✿');
  }

  kingdomButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.kingdom;
      if (!VALID_KINGDOMS.includes(k) || state.kingdom === k) return;
      if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
      currentAction = null;
      state.kingdom = k;
      state.kingdomChosen = true;
      currentSwfUrl = '';
      const kInfo = KINGDOMS[k];
      playChime([[659.25, 0, 0.1], [880, 0.09, 0.18]], 0.065);
      spawnFx('✿', 100, 96, 24);
      spawnFx('✨', 168, 96, 24);
      showToast(`已切换为「${kInfo.name}」小花宝！`);
      renderAll();
      saveState();
    });
  });

  ceremonyCards.forEach((card) => {
    card.addEventListener('click', () => {
      const k = card.dataset.ceremonyKingdom;
      if (!VALID_KINGDOMS.includes(k)) return;
      const kInfo = KINGDOMS[k] || KINGDOMS.beauty;
      state.kingdom = k;
      state.kingdomChosen = true;
      currentSwfUrl = '';
      activePanel = null;
      clearActiveIconPlayers();
      syncWindowLayout();
      renderAll();
      saveState();
      playChime([[523.25, 0, 0.1], [659.25, 0.09, 0.1], [783.99, 0.18, 0.12], [1046.5, 0.28, 0.3]], 0.08);
      spawnFx('🌸', 94, 86, 26);
      spawnFx('✨', 134, 72, 28);
      spawnFx('✿', 174, 86, 26);
      showSpeechBubble(`你好呀！我是来自${kInfo.name}的小花宝，以后请多多关照✿`, `🌸 已领养${kInfo.name}婴儿小花宝`, 9000);
    });
  });

  actionButtons.forEach((btn) => btn.addEventListener('click', (e) => { e.stopPropagation(); openPanel(btn.dataset.action); }));
  statusDisplayEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const st = computeStatusInfo();
    if (st.bedtimePrompt) { startSleep(); return; }
    if (state.isSick || state.sleepStartedAt || state.energy < 20) openPanel('health');
    else if (state.workStartedAt || focusRunning) openPanel('event');
    else openPanel('status');
  });
  stageEl.addEventListener('contextmenu', (e) => { e.preventDefault(); openPanel('status'); });
  panelCloseBtn.addEventListener('click', () => { activePanel = null; clearActiveIconPlayers(); syncWindowLayout(); renderAll(); });
  panelGrowthBtn.addEventListener('click', () => {
    activePanel = 'growth';
    renderAll();
    mountPanelSwfIcons('growth');
    prewarmKingdomSwfs(resolveDisplayForm().formId);
  });
  panelBackBtn.addEventListener('click', () => {
    const wasCeremony = activePanel === 'ceremony';
    const backToEvent = EVENT_SUBVIEWS.includes(activePanel);
    activePanel = wasCeremony ? 'growth' : (backToEvent ? 'event' : 'status');
    renderAll();
    if (backToEvent) mountPanelSwfIcons('event');
    else if (wasCeremony) mountPanelSwfIcons('growth');
    else clearActiveIconPlayers();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && activePanel) { activePanel = null; clearActiveIconPlayers(); syncWindowLayout(); renderAll(); } });

  function commitNameFromInput() {
    const cleaned = nameInput.value.trim().slice(0, 10);
    state.name = cleaned || DEFAULT_STATE.name;
    nameInput.value = state.name;
    showToast(`花宝改名为「${state.name}」`);
    renderAll();
    saveState();
  }
  nameSaveBtn.addEventListener('click', commitNameFromInput);
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitNameFromInput(); nameInput.blur(); } });

  function setScale(val) {
    const num = Number(val);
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

  idleAnimToggle.addEventListener('change', () => {
    state.idleAnimEnabled = idleAnimToggle.checked;
    if (!state.idleAnimEnabled && currentAction && currentAction.kind === 'idle-anim') {
      if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
      currentAction = null;
    }
    rescheduleIdleAction();
    showToast(state.idleAnimEnabled ? `已开启待机自主动作` : '已关闭待机自主动作');
    renderAll();
    saveState();
  });

  idleAnimInterval.addEventListener('change', () => {
    const val = Number(idleAnimInterval.value);
    if (!VALID_IDLE_INTERVALS.includes(val)) return;
    state.idleAnimIntervalSec = val;
    rescheduleIdleAction();
    const label = val < 60 ? `${val} 秒` : `${val / 60} 分钟`;
    showToast(`待机动作间隔：每 ${label}`);
    renderAll();
    saveState();
  });

  // Strict Stage Switching: switching manually cancels autoGrow, NEVER loses real progress!
  function setManualForm(formId) {
    if (!VALID_FORMS.includes(formId)) return;
    const real = computeRealGrowth();
    state.autoGrow = false;
    state.manualForm = formId;
    playChime([[783.99, 0, 0.12], [1046.5, 0.08, 0.2]], 0.06);
    if (FORMS[formId].miracle && !real.normalPerfectFull) {
      showToast('完美未满21天，已切预览模式（进度保留）');
    } else {
      showToast(`预览：${FORMS[formId].label}（进度已保留）`);
    }
    renderAll();
    saveState();
  }

  stageButtons.forEach((btn) => btn.addEventListener('click', () => setManualForm(btn.dataset.form)));

  autoGrowCheckbox.addEventListener('change', () => {
    const real = computeRealGrowth();
    state.autoGrow = autoGrowCheckbox.checked;
    if (state.autoGrow && !real.normalPerfectFull) {
      state.isMiracle = false;
    }
    showToast(state.autoGrow ? '已恢复按天成长（进度保留）' : '已切预览模式（进度保留）');
    renderAll();
    saveState();
  });

  toggleMiracleBtn.addEventListener('click', () => {
    const g = resolveDisplayForm();
    if (g.isMiracle) {
      state.isMiracle = false;
      if (!state.autoGrow) state.manualForm = g.realFormId;
      showToast('已切回普通美丽花宝');
    } else if (g.normalPerfectFull) {
      // Officially unlocked! Awaken Miracle & start accumulating Miracle growth days!
      state.autoGrow = true;
      state.isMiracle = true;
      if (!state.miracleStartedAt) state.miracleStartedAt = Date.now();
      playChime([[659.25, 0, 0.1], [783.99, 0.09, 0.1], [1046.5, 0.18, 0.26]], 0.08);
      showToast('✨ 正式觉醒奇妙花宝，开始奇妙成长!');
    } else {
      // Normal Perfect NOT full yet -> switch to Miracle preview & cancel autoGrow, keep progress!
      state.autoGrow = false;
      state.manualForm = 'miracle-baby';
      showToast('完美未满21天，已取消按天成长切为奇妙预览');
    }
    renderAll();
    saveState();
  });

  // (Simulation sick button removed per user request)

  // ===== Dragging & Zone Click =====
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
      if (activePanel) { activePanel = null; clearActiveIconPlayers(); syncWindowLayout(); }
      postHostMessage({ type: 'dragStart' });
      renderAll();
    }
    if (isDragging) {
      const vx = e.screenX - lastPointerX;
      lastPointerX = e.screenX;
      const tilt = clamp(-vx * 1.15, -18, 18);
      swayEl.style.transform = `rotate(${tilt.toFixed(1)}deg)`;
      clearTimeout(swayResetTimer);
      swayResetTimer = setTimeout(() => { swayEl.style.transform = 'rotate(0deg)'; }, 120);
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
      renderAll();
    } else {
      petHuabaoAt(e.clientX, e.clientY);
    }
  }

  stageEl.addEventListener('pointerup', finishPointer);
  stageEl.addEventListener('pointercancel', finishPointer);

  // ===== Spontaneous Idle Desktop Actions (Toggleable + Configurable 10s - 10min, Disabled During Focus) =====
  function stopIdleAnimTimer() {
    if (idleAnimTimer) {
      clearTimeout(idleAnimTimer);
      idleAnimTimer = null;
    }
  }

  function rescheduleIdleAction() {
    stopIdleAnimTimer();
    if (!state.idleAnimEnabled || focusRunning) return;
    const waitMs = Math.max(5000, state.idleAnimIntervalSec * 1000);
    idleAnimTimer = setTimeout(() => {
      idleAnimTimer = null;
      const isFreeIdle = state.idleAnimEnabled && !isDragging && !currentAction && !state.isSick && !state.sleepStartedAt && !focusRunning && !state.workStartedAt && state.hunger >= 35 && state.clean >= 35;
      if (isFreeIdle) {
        const g = resolveDisplayForm();
        const pick = pickStageIdleAction(g.formId);
        runOneShotAction('idle-anim', pick.clipId, pick.label, pick.dur, pick.wide);
      }
      rescheduleIdleAction();
    }, waitMs);
  }
  rescheduleIdleAction();

  // Live 1s ticker: Work earnings & energy drain + 10:30-18:30 auto-stop + Sleep schedule & recovery
  let sleepFullTickSec = 0;
  setInterval(() => {
    if (state.workStartedAt) {
      sleepFullTickSec = 0;
      if (!enforceWorkHours(true)) {
        state.energy = clamp(state.energy - WORK_ENERGY_PER_SEC, 0, 100);
        if (state.energy <= 0) {
          const earned = settleWorkEarnings(true);
          playChime([[523.25, 0, 0.14], [440, 0.14, 0.22]], 0.065);
          showToast(`精力耗尽自动下班！结算 +${earned.toFixed(2)} 豆，快去睡觉吧~`);
          saveState();
        }
      }
      renderAll();
    } else if (state.sleepStartedAt) {
      state.energy = clamp(state.energy + SLEEP_ENERGY_PER_SEC, 0, 100);
      if (!state.isSick && state.hunger >= 20 && state.clean >= 20) {
        state.health = clamp(state.health + SLEEP_HEALTH_PER_SEC, 0, 100);
        updateSicknessTracker();
      }
      const now = new Date();
      if (!isNightSleepHours(now)) {
        // Daytime (10:30 - 18:30):
        // 1) If slept from overnight (before today 10:30), automatically wake at 10:30!
        if (state.sleepStartedAt < todayMorningWakeMs(now)) {
          sleepFullTickSec = 0;
          wakeUpSleep('早安！10:30 啦，花宝精力满满醒来啦~');
          return;
        }
        // 2) Daytime nap: once energy is full, probabilistic self-wake every 30s
        if (state.energy >= 100) {
          sleepFullTickSec += 1;
          if (sleepFullTickSec >= DAY_SLEEP_WAKE_CHECK_SEC) {
            sleepFullTickSec = 0;
            if (Math.random() < DAY_SLEEP_WAKE_PROB) {
              wakeUpSleep('花宝睡饱啦，伸个懒腰自己醒来啦！');
              return;
            }
          }
        } else {
          sleepFullTickSec = 0;
        }
      } else {
        // Nighttime (18:30 - 10:30): NEVER auto-wake!
        sleepFullTickSec = 0;
      }
      renderAll();
    } else {
      sleepFullTickSec = 0;
    }
  }, 1000);

  setInterval(() => {
    phraseTick += 1;
    if (checkAndNotifyDailyLetters() > 0) return;
    if (!currentAction && !isDragging) renderAll();
  }, 12000);

  window.addEventListener('focus', () => { checkAndNotifyDailyLetters(); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkAndNotifyDailyLetters();
  });

  // Unified online natural decay (lively awake pace, ultra-low sleep decay)
  setInterval(() => {
    const h = STAT_DECAY_TICK_HOURS;
    const sleeping = Boolean(state.sleepStartedAt);
    state.hunger = clamp(state.hunger - h * (sleeping ? SLEEP_HUNGER_PER_HOUR : AWAKE_HUNGER_PER_HOUR), 0, 100);
    state.clean  = clamp(state.clean  - h * (sleeping ? SLEEP_CLEAN_PER_HOUR  : AWAKE_CLEAN_PER_HOUR),  0, 100);
    state.mood   = clamp(state.mood   - h * (sleeping ? SLEEP_MOOD_PER_HOUR   : AWAKE_MOOD_PER_HOUR),   0, 100);
    if (!sleeping && !state.workStartedAt) {
      state.energy = clamp(state.energy - h * AWAKE_ENERGY_PER_HOUR, 0, 100);
    }
    if (state.hunger < 20 || state.clean < 20) {
      state.health = clamp(state.health - h * 6.0, 0, 100);
    } else if (!state.isSick) {
      state.health = clamp(state.health + h * 2.0, 0, 100);
    }
    updateSicknessTracker();
    renderAll();
    saveState();
  }, STAT_DECAY_TICK_MS);

  // ===== Native macOS Host Bridge =====
  window.__huabaoLoadState = function (savedState) { applyLoadedState(savedState); };
  window.__huabaoSetPanelSide = function (side) { appShell.dataset.panelSide = side === 'right' ? 'right' : 'left'; };
  window.__huabaoSetForm = function (formId) { setManualForm(formId); };
  window.__huabaoSetKingdom = function (k) {
    if (!VALID_KINGDOMS.includes(k) || state.kingdom === k) return;
    if (actionTimer) { clearTimeout(actionTimer); actionTimer = null; }
    currentAction = null;
    state.kingdom = k;
    state.kingdomChosen = true;
    currentSwfUrl = '';
    const kInfo = KINGDOMS[k];
    playChime([[659.25, 0, 0.1], [880, 0.09, 0.18]], 0.065);
    spawnFx('✿', 100, 96, 24);
    spawnFx('✨', 168, 96, 24);
    showToast(`已切换为「${kInfo.name}」小花宝！`);
    renderAll();
    saveState();
  };
  window.__huabaoSetScale = function (scale) { setScale(scale); };
  window.__huabaoSetAlwaysShowBar = function (flag) { state.alwaysShowBar = Boolean(flag); renderAll(); saveState(); };
  window.__huabaoTriggerAction = function (action) {
    if (!action) return;
    if (action === 'panel' || action === 'status') { openPanel('status'); return; }
    if (action === 'event') { openPanel('event'); return; }
    if (action.startsWith('open:')) {
      const target = action.slice(5);
      if (target === 'growth') {
        activePanel = 'growth';
        revealTools();
        syncWindowLayout();
        renderAll();
        mountPanelSwfIcons('growth');
        prewarmKingdomSwfs(resolveDisplayForm().formId);
      } else if (EVENT_SUBVIEWS.includes(target)) {
        if (target === 'letter') {
          ensureDailyLetters();
          openLetterIdx = null;
          renderMailbox();
          saveState();
        }
        activePanel = target;
        revealTools();
        syncWindowLayout();
        renderAll();
        clearActiveIconPlayers();
        if (target === 'weather' && !lastWeatherData) requestTomorrowWeather();
      } else {
        if (activePanel !== target) openPanel(target);
      }
      return;
    }
    if (action.startsWith('feed:')) {
      const item = FEED_ITEMS.find((x) => x.id === action.slice(5));
      if (item) useFeedItem(item);
      return;
    }
    if (action.startsWith('clean:')) {
      const item = CLEAN_ITEMS.find((x) => x.id === action.slice(6));
      if (item) useCleanItem(item);
      return;
    }
    if (action.startsWith('pet:')) {
      const zone = action.slice(4);
      if (PET_ZONES[zone]) {
        const z = PET_ZONES[zone];
        state.mood = clamp(state.mood + z.mood, 0, 100);
        playChime([[659.25, 0, 0.08], [880, 0.07, 0.14]], 0.06);
        spawnHearts();
        showToast(z.toast);
        runOneShotAction('pet', z.clipId, z.label, 3600, true);
        renderAll();
        saveState();
      }
      return;
    }
    if (action === 'toggle:sleep') {
      if (state.sleepStartedAt) wakeUpSleep('花宝伸个懒腰醒来啦~');
      else startSleep();
      return;
    }
    if (action === 'use:med') {
      healthMedSlot.click();
      return;
    }
    if (action === 'toggle:work') {
      tileWork.click();
      return;
    }
    if (action === 'toggle:focus') {
      toggleFocusTimer();
      return;
    }
    if (action === 'toggle:mute') {
      muteBtn.click();
      return;
    }
    if (action.startsWith('idle:')) {
      const sec = Number(action.slice(5));
      if (sec <= 0) {
        state.idleAnimEnabled = false;
        stopIdleAnimTimer();
        showToast('已关闭待机自主动作');
      } else if (VALID_IDLE_INTERVALS.includes(sec)) {
        state.idleAnimEnabled = true;
        state.idleAnimIntervalSec = sec;
        rescheduleIdleAction();
        const label = sec < 60 ? `${sec} 秒` : `${sec / 60} 分钟`;
        showToast(`待机自主动作：每 ${label}`);
      }
      renderAll();
      saveState();
      return;
    }
    if (action === 'toggle:idleAnim') {
      state.idleAnimEnabled = !state.idleAnimEnabled;
      if (state.idleAnimEnabled) rescheduleIdleAction();
      else stopIdleAnimTimer();
      showToast(state.idleAnimEnabled ? '已开启待机自主动作' : '已关闭待机自主动作');
      renderAll();
      saveState();
    }
  };
  window.__huabaoApplyCustomAssets = function () {};

  // Init
  let hadSaved = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) { applyLoadedState(JSON.parse(saved)); hadSaved = true; }
  } catch (_) {}
  ensureDailyLetters();
  mountStaticSwfIcons();
  renderAll();
  syncWindowLayout();
  postHostMessage({ type: 'ready' });
  // Brand-new users (no saved state & kingdom not chosen yet) start with 4-kingdom baby picker!
  const previewMode = new URLSearchParams(window.location.search).get('preview');
  if (previewMode) {
    document.body.style.background = '#fff9fc';
    state.alwaysShowBar = true;
    state.scale = 1;
    if (previewMode === 'kingdoms') {
      state.kingdom = 'beauty'; state.autoGrow = true;
      openCeremony(false);
    } else if (previewMode === 'status') {
      state.kingdom = 'beauty'; state.autoGrow = false; state.manualForm = 'miracle-perfect';
      state.kingdomChosen = true; currentSwfUrl = '';
      openPanel('status');
    } else if (previewMode === 'growth') {
      state.kingdom = 'wisdom'; state.autoGrow = false; state.manualForm = 'miracle-growth';
      state.kingdomChosen = true; currentSwfUrl = '';
      activePanel = 'growth'; revealTools(); syncWindowLayout(); renderAll(); mountPanelSwfIcons('growth');
    } else if (previewMode === 'event') {
      state.kingdom = 'love'; state.autoGrow = false; state.manualForm = 'miracle-perfect';
      state.kingdomChosen = true; currentSwfUrl = '';
      openPanel('event');
    } else if (previewMode === 'feed') {
      state.kingdom = 'beauty'; state.autoGrow = false; state.manualForm = 'normal-baby';
      state.kingdomChosen = true; currentSwfUrl = '';
      openPanel('feed');
    } else if (previewMode === 'clean') {
      state.kingdom = 'love'; state.autoGrow = false; state.manualForm = 'normal-growth';
      state.kingdomChosen = true; currentSwfUrl = '';
      openPanel('clean');
    } else if (previewMode === 'health') {
      state.kingdom = 'courage'; state.autoGrow = false; state.manualForm = 'normal-perfect';
      state.kingdomChosen = true; currentSwfUrl = '';
      openPanel('health');
    }
  } else {
    setTimeout(() => {
      if (!hadSaved && !state.kingdomChosen && activePanel === null) {
        openCeremony(false);
      }
    }, 450);
  }
})();
