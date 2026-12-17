/**
 * r5/random-track.mjs — 开始游戏时随机抽取「已完成、可玩」赛道（隔离候选，未上线）
 *
 * 需求（Issue30 指令 7672376160 第 4 项 / 7672529287 第 6 项 / 7791281371 第②项）：
 *   常规赛道入口取消「选择赛道」步骤，点「开始游戏」时从已完成可玩的赛道中随机抽取一条；
 *   不抽未完工赛道（冰雪大冒险候选未并入正式赛道注册表，保持排除）；
 *   不影响自由探索、故事模式、?course= / ?chapter= 深链入口。
 *
 * 实现边界：
 *   - 不修改游戏构建产物 docs/assets/index-Cam3Integrated.js（零补丁、零重打包）；
 *   - 仅由 docs/index.html 的唯一 module loader 在加载游戏包前安装本模块；
 *   - 通过拦截 #playBtn 的捕获阶段点击，复用游戏原有「当前赛道」进入逻辑：
 *       · 抽中当前赛道 → 直接触发原按钮并同步点击 #courseGrid 中对应赛道，跳过选择界面；
 *       · 抽中其他赛道 → 交给游戏原有 `?course=` 整页切换机制（附 r5track=1 自动启动一次）；
 *   - URL 显式携带 ?course=（未带 r5track=1）或 ?chapter= 时保持原行为，作为深链/调试/故事入口。
 *
 * 安全：不联网、不读写存档/金币/碎片/权威 ledger、不依赖隔离网关；仅使用 DOM + sessionStorage
 * （记录上次抽中赛道以实现「连续两局不重复」）。
 */

export const RANDOM_TRACK_VERSION = '1.0.1';
export const RANDOM_TRACK_API = 'r5-random-track-v1';

/**
 * 已完成可玩赛道白名单（与 main 构建产物 Gs = [...Us, Ws] 一致：viejo / expreso / beach）。
 * 未完工或未并入正式注册表的赛道（如冰雪候选）不得加入此表。
 */
export const PLAYABLE_TRACKS = Object.freeze(['viejo', 'expreso', 'beach']);

export const DEFAULT_TRACK = 'viejo';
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

/** 判断入口模式：random = 常规入口（点开始即随机抽取）；auto = 随机抽中其他赛道后的自动启动；explicit = 深链/故事入口保持原样。 */
export function resolveMode(search = '') {
  const q = new URLSearchParams(search);
  const hasCourse = q.has('course');
  const hasChapter = q.has('chapter');
  const auto = q.get(AUTO_PARAM) === AUTO_VALUE;
  if (hasChapter) return 'explicit';
  if (auto && hasCourse) {
    const id = q.get('course');
    return PLAYABLE_TRACKS.includes(id) ? 'auto' : 'explicit';
  }
  if (hasCourse) return 'explicit';
  return 'random';
}

/** 当前页面已加载的赛道 id（与构建产物 Ks() 的回落规则一致：未知/缺失回落默认赛道）。 */
export function currentTrackFromSearch(search = '') {
  const q = new URLSearchParams(search);
  const id = q.get('course');
  return PLAYABLE_TRACKS.includes(id) ? id : DEFAULT_TRACK;
}

/**
 * 纯函数抽取：从 pool 中等概率抽取，pool 多于 1 条且 last 在池内时排除 last（连续两局不重复）。
 * 空池返回 null；rand 由调用方注入（默认 Math.random），并夹紧到 [0,1)。
 */
export function pickRandomTrack(pool = PLAYABLE_TRACKS, last = null, rand = Math.random) {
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
  // 本页实际加载的赛道：游戏包在主模块求值时用初始 location.search 计算一次（tp = Ks(course)），
  // 之后即使 finishAuto 用 replaceState 清掉 URL 中的 course、或游戏内返回首页不重新加载，tp 也不会变。
  // 因此必须在安装时固化，不能每次从当前 location.search 反推（否则会误把 expreso/beach 当成 viejo）。
  const loadedTrack = currentTrackFromSearch(loc.search || '');

  const state = {
    api: RANDOM_TRACK_API,
    version: RANDOM_TRACK_VERSION,
    ok: true,
    mode,
    status: mode === 'explicit' ? 'EXPLICIT_LINK_DORMANT' : 'INSTALLED',
    pool: PLAYABLE_TRACKS.slice(),
    draws: 0,
    last: safeGet(storage, LAST_KEY),
    chosen: null,
    loadedTrack,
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
   * 复用游戏原有「点击开始 → 隐藏标题 → rm() → showCourses(Gs, tp.id, cb)」链路，
   * 再同步点击当前（= 抽中）赛道的网格按钮，使原回调直接进入选车手/发车分支。
   * 若游戏 UI 未就绪或找不到赛道按钮，则保持原选择界面可见（安全降级，不困住用户）。
   */
  function enterCourse(chosen) {
    const btn = doc.getElementById('playBtn');
    const title = doc.getElementById('title');
    if (!btn || typeof btn.onclick !== 'function') return false;
    if (!title || title.classList.contains('hidden')) return false;
    bypass = true;
    try {
      btn.click();
      const grid = doc.getElementById('courseGrid');
      const target = grid && grid.querySelector('.course[data-id="' + chosen + '"]');
      if (!target) { state.status = 'FALLBACK_SELECT'; return false; }
      target.click();
      hideCourseSelect();
      markChosen(chosen);
      state.status = currentMode === 'auto' ? 'AUTO_STARTED' : 'RANDOM_STARTED';
      return true;
    } finally {
      bypass = false;
    }
  }

  function finishAuto(chosen) {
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
    const last = safeGet(storage, LAST_KEY);
    const chosen = pickRandomTrack(PLAYABLE_TRACKS, last, rng);
    if (!chosen) return;
    safeSet(storage, LAST_KEY, chosen);
    state.draws += 1;
    state.last = chosen;
    // 必须对比本页实际加载并固化的 loadedTrack，而不是清理后的 location.search：
    // 游戏内返回首页（$p()）不重新加载，tp.id 仍是本页最初加载的赛道。
    if (chosen === loadedTrack) {
      enterCourse(chosen);
      return;
    }
    markChosen(chosen);
    state.status = 'NAVIGATING_TO_RANDOM_TRACK';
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
    const btn = doc.getElementById('playBtn');
    const title = doc.getElementById('title');
    if (!btn || typeof btn.onclick !== 'function' || !title || title.classList.contains('hidden')) return;
    const chosen = loadedTrack;
    if (enterCourse(chosen)) {
      finishAuto(chosen);
      if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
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
  bundleSha256: '7e62c67331b1d4802256d6f1524a348b4cc67bf45f78232ef392b7c5b1ed41ec',
});
