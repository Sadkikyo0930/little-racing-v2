/**
 * r5/random-track.mjs — 开始游戏时随机抽取「游戏正式注册且开放的可玩常规赛道」（隔离候选，未上线）
 *
 * 需求（Issue30 指令 7672376160 第 4 项 / 7672529287 第 6 项 / 7791281371 第②项 /
 *       7792763775 随机赛道复核 / 7798996399 老板追加：单一真实注册来源）：
 *   常规赛道入口取消「选择赛道」步骤，点「开始游戏」时直接读取游戏自身由正式注册表渲染出的
 *   可玩常规赛道列表（即游戏 `showCourses(注册表, 当前赛道, cb)` 写入 `#courseGrid` 的按钮），
 *   从其中随机抽取一条。本模块**不维护任何固定赛道名单**：新增并开放第 4/5 条常规赛道时，
 *   只要游戏注册表把它渲染进赛道网格，就会自动进入随机池，无需修改抽取逻辑。
 *   未开放/未完工（按钮 disabled / locked / hidden / data-open=false 等）、剧情专用
 *   （data-mode=story）及自由探索（data-mode=explore/free）不会被抽取。
 *   不影响自由探索、故事模式、?course= / ?chapter= 深链入口。
 *
 * 实现边界：
 *   - 不修改游戏构建产物，不改注册表；仅由 docs/index.html 的唯一 module loader 在加载游戏包前安装本模块；
 *   - 点击「开始游戏」时在捕获阶段同步调用原按钮 onclick（= 原 rm() → showCourses），
 *     从渲染出的赛道网格读取注册表条目与「当前实际加载赛道」（.course.on，由游戏按 tp.id 标记），
 *     随即同步点选抽中的赛道按钮；跨赛道走游戏原有 `?course=` 整页切换机制（附 r5track=1 自动启动一次）；
 *   - 显式携带 ?course=（未带 r5track=1）或 ?chapter= 时保持原行为，作为深链/调试/故事入口。
 *
 * 安全：不联网、不读写存档/金币/碎片/权威 ledger、不依赖隔离网关；仅使用 DOM + sessionStorage
 * （记录上次抽中赛道以实现「连续两局不重复」）。
 */

export const RANDOM_TRACK_VERSION = '2.0.0';
export const RANDOM_TRACK_API = 'r5-random-track-v2';

export const LAST_KEY = 'r5.randomTrack.last';
export const AUTO_PARAM = 'r5track';
export const AUTO_VALUE = '1';
const INSTALL_FLAG = 'r5RandomTrackInstalled';
const ID_RE = /^[a-z0-9_-]+$/;

function safeGet(storage, key) {
  try { return storage && typeof storage.getItem === 'function' ? storage.getItem(key) : null; }
  catch { return null; }
}
function safeSet(storage, key, value) {
  try { if (storage && typeof storage.setItem === 'function') storage.setItem(key, value); }
  catch { /* 隐私模式或存储满：仅失去「不重复」记忆，不影响抽取 */ }
}
function classHas(el, name) {
  try { return !!(el && el.classList && typeof el.classList.contains === 'function' && el.classList.contains(name)); }
  catch { return false; }
}
function attr(el, name) {
  try { return el && typeof el.getAttribute === 'function' ? el.getAttribute(name) : null; }
  catch { return null; }
}

/** 判断入口模式：random = 常规入口（点开始即随机抽取）；auto = 随机抽中其他赛道后的自动启动；explicit = 深链/故事入口保持原样。 */
export function resolveMode(search = '') {
  const q = new URLSearchParams(search);
  const hasCourse = q.has('course');
  const hasChapter = q.has('chapter');
  const auto = q.get(AUTO_PARAM) === AUTO_VALUE;
  if (hasChapter) return 'explicit';
  if (auto && hasCourse) {
    const id = q.get('course') || '';
    return ID_RE.test(id) ? 'auto' : 'explicit';
  }
  if (hasCourse) return 'explicit';
  return 'random';
}

/**
 * 判断赛道网格中的某个按钮是否是「正式注册且开放的可玩常规赛道」。
 * 仅依据游戏渲染结果与通用开放标记过滤；不按任何具体赛道 id 白名单/黑名单筛选。
 */
export function isOpenRegularTrackButton(btn) {
  if (!btn || !btn.dataset) return false;
  const id = btn.dataset.id;
  if (typeof id !== 'string' || !ID_RE.test(id)) return false;
  if (btn.disabled === true || btn.hidden === true) return false;
  if (attr(btn, 'disabled') !== null || attr(btn, 'hidden') !== null) return false;
  if (attr(btn, 'aria-disabled') === 'true') return false;
  for (const c of ['hidden', 'locked', 'disabled', 'closed', 'unopened', 'unavailable', 'coming-soon']) {
    if (classHas(btn, c)) return false;
  }
  const ds = btn.dataset;
  if (ds.open === 'false' || ds.open === '0' || ds.locked === '1' || ds.locked === 'true' ||
      ds.unopened === '1' || ds.unopened === 'true' || ds.available === 'false' || ds.available === '0') return false;
  // 剧情专用 / 自由探索地图即使混入网格也不参与随机
  for (const k of [ds.mode, ds.kind, ds.type, attr(btn, 'data-mode'), attr(btn, 'data-kind')]) {
    if (typeof k === 'string' && /^(story|chapter|explore|free|exploration)/i.test(k)) return false;
  }
  if (classHas(btn, 'story') || classHas(btn, 'explore') || classHas(btn, 'free')) return false;
  return true;
}

/** 从赛道网格中读取已注册且开放的常规赛道（保持游戏渲染顺序，去重）。 */
export function readTrackPool(grid) {
  if (!grid || typeof grid.querySelectorAll !== 'function') return [];
  let nodes;
  try { nodes = grid.querySelectorAll('.course[data-id]'); } catch { return []; }
  const out = [];
  const seen = new Set();
  for (const b of Array.from(nodes || [])) {
    if (!isOpenRegularTrackButton(b)) continue;
    const id = b.dataset.id;
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

/** 读取网格中游戏标记的「当前实际加载赛道」（.course.on → 构建产物 showCourses(Gs, tp.id, …) 渲染）。 */
export function readCurrentTrack(grid) {
  if (!grid || typeof grid.querySelectorAll !== 'function') return null;
  let nodes;
  try { nodes = grid.querySelectorAll('.course[data-id]'); } catch { return null; }
  for (const b of Array.from(nodes || [])) {
    if (b && b.dataset && classHas(b, 'on') && isOpenRegularTrackButton(b)) return b.dataset.id;
  }
  return null;
}

/**
 * 纯函数抽取：从 pool 中等概率抽取，pool 多于 1 条且 last 在池内时排除 last（连续两局不重复）。
 * 空池返回 null；rand 由调用方注入（默认 Math.random），并夹紧到 [0,1)。
 */
export function pickRandomTrack(pool = [], last = null, rand = Math.random) {
  const valid = Array.from(new Set((pool || []).filter(id => typeof id === 'string' && ID_RE.test(id))));
  if (!valid.length) return null;
  const choices = valid.length > 1 && last && valid.includes(last)
    ? valid.filter(id => id !== last) : valid;
  const r = typeof rand === 'function' ? Number(rand()) : Math.random();
  const clamped = Number.isFinite(r) ? Math.min(0.999999999, Math.max(0, r)) : 0;
  return choices[Math.floor(clamped * choices.length)];
}

/** 构造切换到抽中赛道的 URL：保留无关查询参数，仅覆盖 course 与 r5track。 */
export function buildAutoSearch(search, chosen) {
  const q = new URLSearchParams(search || '');
  q.delete('chapter');
  q.set('course', chosen);
  q.set(AUTO_PARAM, AUTO_VALUE);
  return '?' + q.toString();
}

/**
 * 安装随机赛道入口。返回安装回执（幂等：同一文档重复调用返回同一回执）。
 * options: {document, window, storage, rng} 仅用于隔离测试注入；正式入口不传参数。
 */
export function installRandomTrack(options = {}) {
  const doc = options.document || (typeof document !== 'undefined' ? document : null);
  if (!doc || !doc.documentElement) return {ok: false, reason: 'NO_DOCUMENT'};
  if (doc.documentElement.dataset[INSTALL_FLAG] === '1') {
    return globalThis.__R5_RANDOM_TRACK__ || {ok: true, reason: 'ALREADY_INSTALLED'};
  }
  const win = options.window || doc.defaultView || globalThis;
  const storage = options.storage || (() => { try { return win.sessionStorage; } catch { return null; } })();
  const rng = typeof options.rng === 'function' ? options.rng : () => Math.random();
  const loc = win.location || {search: '', pathname: '/', href: '/'};
  const historyObj = win.history;
  const mode = resolveMode(loc.search || '');

  const state = {
    api: RANDOM_TRACK_API,
    version: RANDOM_TRACK_VERSION,
    ok: true,
    mode,
    status: mode === 'explicit' ? 'EXPLICIT_LINK_DORMANT' : 'INSTALLED',
    source: 'game-course-grid',
    pool: [],
    draws: 0,
    last: safeGet(storage, LAST_KEY),
    chosen: null,
    loadedTrack: null,
    autoStarted: false,
    at: Date.now(),
  };
  doc.documentElement.dataset[INSTALL_FLAG] = '1';
  globalThis.__R5_RANDOM_TRACK__ = state;
  if (mode === 'explicit') return state;

  let bypass = false;
  let autoTimer = null;
  let autoDeadline = 0;
  let currentMode = mode;

  function hideCourseSelect() {
    const cs = doc.getElementById('courseSelect');
    if (cs) cs.classList.add('hidden');
  }

  function markChosen(chosen) {
    state.chosen = chosen;
    state.last = chosen;
    try { doc.documentElement.dataset.r5RandomTrack = chosen; } catch { /* ignore */ }
  }

  /**
   * 调用游戏原「开始游戏」onclick：隐藏标题 → rm() → showCourses(注册表, 当前赛道, cb)，
   * 同步把注册表选项渲染进 #courseGrid。随后读取网格中的开放常规赛道与游戏标记的当前赛道。
   */
  function openRegisteredGrid() {
    const btn = doc.getElementById('playBtn');
    const title = doc.getElementById('title');
    if (!btn || typeof btn.onclick !== 'function') return null;
    if (!title || title.classList.contains('hidden')) return null;
    bypass = true;
    try { btn.onclick(); } finally { bypass = false; }
    const grid = doc.getElementById('courseGrid');
    if (!grid) return null;
    const pool = readTrackPool(grid);
    const current = readCurrentTrack(grid);
    state.pool = pool.slice();
    if (current) state.loadedTrack = current;
    return {grid, pool, current, title};
  }

  function findButton(grid, id) {
    try {
      const list = grid.querySelectorAll('.course[data-id]');
      for (const b of Array.from(list || [])) {
        if (b && b.dataset && b.dataset.id === id && isOpenRegularTrackButton(b)) return b;
      }
    } catch { /* ignore */ }
    return null;
  }

  /** 在当前已渲染的注册网格中点选指定赛道（同页直达）。 */
  function clickRegisteredTrack(grid, chosen) {
    const target = findButton(grid, chosen);
    if (!target) return false;
    hideCourseSelect();
    markChosen(chosen);
    state.status = currentMode === 'auto' ? 'AUTO_STARTED' : 'RANDOM_STARTED';
    target.click();
    hideCourseSelect();
    return true;
  }

  function finishAuto() {
    state.autoStarted = true;
    currentMode = 'random';
    state.mode = 'random';
    try {
      if (historyObj && typeof historyObj.replaceState === 'function') {
        const u = new URL(loc.href);
        u.searchParams.delete(AUTO_PARAM);
        u.searchParams.delete('course');
        historyObj.replaceState(historyObj.state, '', u.pathname + (u.search || '') + (u.hash || ''));
      }
    } catch { /* 清理失败不影响后续：session 模式仍按 random 处理 */ }
  }

  function restoreTitleAndHideGrid(title) {
    if (title) title.classList.remove('hidden');
    hideCourseSelect();
  }

  function onDocumentClick(ev) {
    if (bypass) return;
    if (currentMode !== 'random') return;
    const target = ev && ev.target;
    const btn = target && typeof target.closest === 'function' ? target.closest('#playBtn') : null;
    if (!btn) return;
    const title = doc.getElementById('title');
    if (title && title.classList.contains('hidden')) return;
    if (typeof btn.onclick !== 'function') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const opened = openRegisteredGrid();
    if (!opened) return;
    const {grid, pool, current, title: titleEl} = opened;
    const last = safeGet(storage, LAST_KEY);
    const chosen = pickRandomTrack(pool, last, rng);
    if (!chosen) {
      // 有效赛道池为空：保留原选择界面（安全降级，不困住用户）
      state.status = 'FALLBACK_SELECT';
      return;
    }
    safeSet(storage, LAST_KEY, chosen);
    state.draws += 1;
    state.last = chosen;
    // 当前实际加载赛道取自游戏本次渲染的 .course.on（由 tp.id 决定，不受 URL 清理/不重载影响）
    const loaded = current || state.loadedTrack;
    if (chosen === loaded) {
      if (clickRegisteredTrack(grid, chosen)) return;
      state.status = 'FALLBACK_SELECT';
      return;
    }
    markChosen(chosen);
    state.status = 'NAVIGATING_TO_RANDOM_TRACK';
    restoreTitleAndHideGrid(titleEl);
    try {
      loc.search = buildAutoSearch(loc.search || '', chosen);
    } catch { /* 导航失败时保持页面原状 */ }
  }

  doc.addEventListener('click', onDocumentClick, true);

  function autoStartTick() {
    if (currentMode !== 'auto') return;
    if (Date.now() > autoDeadline) {
      if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
      state.status = 'AUTOSTART_TIMEOUT';
      return;
    }
    const opened = openRegisteredGrid();
    if (!opened) return;
    const {grid, current, title} = opened;
    if (!current) {
      // 网格尚未就绪或无开放赛道：恢复标题让下个 tick 重试（避免标题停留隐藏）
      restoreTitleAndHideGrid(title);
      state.status = 'AUTOSTART_WAITING';
      return;
    }
    if (clickRegisteredTrack(grid, current)) {
      finishAuto();
      if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
    } else {
      restoreTitleAndHideGrid(title);
    }
  }

  if (currentMode === 'auto') {
    autoDeadline = Date.now() + 30000;
    state.status = 'AUTOSTART_WAITING';
    autoTimer = win.setInterval(autoStartTick, 40);
    autoStartTick();
  }

  // 诊断/测试辅助：卸载监听与定时器（仅隔离测试调用）。
  state.dispose = () => {
    if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
    try { doc.removeEventListener('click', onDocumentClick, true); } catch { /* ignore */ }
    try { delete doc.documentElement.dataset[INSTALL_FLAG]; } catch { /* ignore */ }
  };
  return state;
}

export const RANDOM_TRACK_STATIC = Object.freeze({
  bundle: 'assets/index-Cam3Integrated.js',
  entry: 'index.html',
  source: 'game-course-grid',
  bundleSha256: '7e62c67331b1d4802256d6f1524a348b4cc67bf45f78232ef392b7c5b1ed41ec',
});
