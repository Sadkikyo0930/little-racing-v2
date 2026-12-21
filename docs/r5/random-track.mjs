/**
 * r5/random-track.mjs — 开始游戏时随机抽取「游戏正式注册且开放的可玩常规赛道」
 *
 * 需求（Issue30 指令 7672376160 第 4 项 / 7672529287 第 6 项 / 7791281371 第②项 /
 *       7792763775 随机赛道复核 / 7798996399 老板追加：单一真实注册来源）：
 *   常规赛道入口取消「选择赛道」步骤，点「开始游戏」时直接读取游戏自身由正式注册表渲染出的
 *   可玩常规赛道列表（即游戏 `showCourses(注册表, 当前赛道, cb)` 写入 `#courseGrid` 的按钮），
 *   从其中随机抽取一条。本模块**不维护任何固定赛道名单**：新增并开放第 4/5 条常规赛道时，
 *   只要游戏正式开放常规注册来源把它渲染进赛道网格，就会自动进入随机池，无需修改抽取逻辑。
 *
 *   唯一契约（`7801630107`）：随机池 = 游戏「正式开放常规注册来源」经真实注册→渲染路径
 *   （`showCourses(openRegistry, tp.id, cb)` → `#courseGrid`）实际渲染出的可选赛道按钮。
 *   未开放/未完工、剧情专用、自由探索地图不属于该开放条目：它们不应进入该注册来源；
 *   若游戏在注册表中保留它们，则必须由真实渲染/筛选状态（disabled / hidden / aria-disabled /
 *   真实 class 或 data-* 开放标记）在渲染结果中排除，本模块只据此过滤，不维护第二份名单。
 *   不影响自由探索、故事模式、?course= / ?chapter= 深链入口。
 *
 * 实现边界：
 *   - 不改注册表；由 docs/index.html 在游戏包完成初始化后安装本模块；
 *   - 点击「开始游戏」时在捕获阶段同步调用原按钮 onclick（= 原 rm() → showCourses），
 *     从渲染出的赛道网格读取注册表条目与「当前实际加载赛道」（.course.on，由游戏按 tp.id 标记），
 *     有同页加载能力的赛道沿用此次点击激活的音频；其他跨赛道走原 `?course=` 整页切换机制；
 *   - 显式携带 ?course=（未带 r5track=1）或 ?chapter= 时保持原行为，作为深链/调试/故事入口。
 *   - auto 启动必须核对「URL 请求的 course」=== 本次真实渲染的 `.course.on`（游戏 `Ks` 解析结果）
 *     才点击启动；若请求赛道缺失/已关闭/旧缓存导致 `Ks` 回落默认赛道，则不自动启动、不写
 *     「上局」记录，取消自动计时并清理 URL，保留游戏原赛道选择界面作为安全回退（`7801630107`）。
 *   - 上局记录（LAST_KEY）仅在赛道实际加载并成功启动后写入（同页直达成功 / auto 校验一致后），
 *     避免跳转失败或 Ks 回落时把从未加载的赛道写成上局。
 *   - 游戏初始化就绪门控（指令 7832840440）：真实 bundle 先显示标题并绑定 #playBtn.onclick（rm），
 *     到初始化末尾 #boot 标记 done 的同一同步段才 zm(Hp()) 应用车库所选车型。随机入口在
 *     isGameReady(doc)（#boot done/隐藏/移除）之前不点选赛道、不调用 rm()，避免旧 loader 顺序
 *     或提前点击时 Z.vehicle 仍为默认红车而弹出旧版八色赛车手选择页；默认红车原选择路径不变。
 *
 * 安全：不联网、不读写存档/金币/碎片/权威 ledger、不依赖隔离网关；仅使用 DOM + sessionStorage
 * （记录上次抽中赛道以实现「连续两局不重复」）。
 */

export const RANDOM_TRACK_VERSION = '2.2.0';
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

/**
 * 游戏是否已完成顶层初始化（启动遮罩 #boot 已标记 done / 隐藏，或已移除）。
 * 真实 bundle 在初始化末尾先给 #boot 加 done，随后同一同步段才 zm(Hp()) 把车库所选车型应用到
 * Z.vehicle；在此之前标题页已经显示且 #playBtn.onclick 已绑定 rm()，但 Z.vehicle 仍是默认红车。
 * 若旧缓存 loader 顺序（random-track 先于 bundle 安装）或任何提前点击发生在这个窗口，
 * rm() 的 `jp.includes(Z.vehicle)` 会误判为默认红车而弹出旧版八色赛车手选择页（点一下后才用真实车型开赛）。
 * 因此随机赛道入口在点选赛道前必须等待游戏初始化完成（无 #boot 的测试夹具视为已就绪）。
 */
export function isGameReady(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return false;
  let boot = null;
  try { boot = doc.getElementById('boot'); } catch { return true; }
  if (!boot) return true;
  return classHas(boot, 'done') || classHas(boot, 'hidden');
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

/** 解析 URL 请求的 course 赛道 id（auto 模式用于与真实渲染的 .course.on 核对）；非法/缺失返回 null。 */
export function requestedTrackFromSearch(search = '') {
  try {
    const id = new URLSearchParams(search || '').get('course') || '';
    return ID_RE.test(id) ? id : null;
  } catch { return null; }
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
export function buildAutoSearch(search, chosen, mode = 'kids') {
  const q = new URLSearchParams(search || '');
  q.delete('chapter');
  q.set('course', chosen);
  q.set(AUTO_PARAM, AUTO_VALUE);
  // A different map loads a new document. Carry only the race difficulty
  // selected on the title screen, never a preference in a family save.
  if (mode === 'normal') q.set('raceMode', 'normal');
  else q.delete('raceMode');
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
    requested: null,
    loadedTrack: null,
    autoStarted: false,
    waitedReady: false,
    at: Date.now(),
  };
  doc.documentElement.dataset[INSTALL_FLAG] = '1';
  globalThis.__R5_RANDOM_TRACK__ = state;
  if (mode === 'explicit') return state;

  let bypass = false;
  let autoTimer = null;
  let autoDeadline = 0;
  let pendingReadyTimer = null;
  let preparing = false;
  let currentMode = mode;
  state.requested = requestedTrackFromSearch(loc.search || '');

  function hideCourseSelect() {
    const cs = doc.getElementById('courseSelect');
    if (cs) cs.classList.add('hidden');
  }

  function markChosen(chosen) {
    state.chosen = chosen;
    state.last = chosen; // 仅内存态（诊断/本页继续操作）；持久化 LAST_KEY 只在 commitLast 成功启动后写入
    try { doc.documentElement.dataset.r5RandomTrack = chosen; } catch { /* ignore */ }
  }

  /** 仅在赛道实际加载并成功启动后写入「上局」记录（跨页跳转/回落失败时不写错上局）。 */
  function commitLast(chosen) {
    state.last = chosen;
    safeSet(storage, LAST_KEY, chosen);
  }

  /**
   * 调用游戏原「开始游戏」onclick：隐藏标题 → rm() → showCourses(注册表, 当前赛道, cb)，
   * 同步把注册表选项渲染进 #courseGrid。随后读取网格中的开放常规赛道与游戏标记的当前赛道。
   */
  function openRegisteredGrid() {
    const btn = doc.getElementById('playBtn');
    const title = doc.getElementById('title');
    if (!isGameReady(doc)) { state.waitedReady = true; return null; }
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

  /** 查找网格中任意同名条目（含未开放/禁用），用于识别 auto 请求了被真实渲染状态排除的赛道。 */
  function findAnyButton(grid, id) {
    if (!id) return null;
    try {
      const list = grid.querySelectorAll('.course[data-id]');
      for (const b of Array.from(list || [])) {
        if (b && b.dataset && b.dataset.id === id) return b;
      }
    } catch { /* ignore */ }
    return null;
  }

  /** 在当前已渲染的注册网格中点选指定赛道（同页直达 / auto 校验一致后）；成功后记录上局。 */
  function clickRegisteredTrack(grid, chosen) {
    const target = findButton(grid, chosen);
    if (!target) return false;
    if (typeof target.onclick !== 'function') return false;
    hideCourseSelect();
    markChosen(chosen);
    state.status = currentMode === 'auto' ? 'AUTO_STARTED' : 'RANDOM_STARTED';
    commitLast(chosen);
    target.click();
    hideCourseSelect();
    return true;
  }

  /**
   * auto 回退：请求的 course 与实际渲染的 .on 不一致（Ks 回落默认：缺失/已关闭/旧缓存）
   * 或点击未能启动时使用。不自动启动、不写 LAST_KEY、取消自动计时、清理 URL，
   * 保留游戏原赛道选择界面供用户手动选择（不困住用户，不把错误抽图当成功）。
   */
  function fallbackFromAuto() {
    if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
    currentMode = 'explicit';
    state.mode = 'explicit';
    state.status = 'AUTOSTART_MISMATCH';
    try {
      if (historyObj && typeof historyObj.replaceState === 'function') {
        const u = new URL(loc.href);
        u.searchParams.delete(AUTO_PARAM);
        u.searchParams.delete('course');
        u.searchParams.delete('raceMode');
        historyObj.replaceState(historyObj.state, '', u.pathname + (u.search || '') + (u.hash || ''));
      }
    } catch { /* 清理失败不影响安全回退：模式已切为 explicit，不再自动点击 */ }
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
        u.searchParams.delete('raceMode');
        historyObj.replaceState(historyObj.state, '', u.pathname + (u.search || '') + (u.hash || ''));
      }
    } catch { /* 清理失败不影响后续：session 模式仍按 random 处理 */ }
  }

  function restoreTitleAndHideGrid(title) {
    if (title) title.classList.remove('hidden');
    hideCourseSelect();
  }

  /** 等游戏初始化完成（#boot done/移除）后只执行一次 fn；测试夹具无 #boot 时同步执行。 */
  function waitGameReady(fn) {
    if (isGameReady(doc)) { fn(); return; }
    state.waitedReady = true;
    if (pendingReadyTimer) return;
    let tries = 0;
    pendingReadyTimer = win.setInterval(() => {
      tries += 1;
      if (isGameReady(doc)) {
        win.clearInterval(pendingReadyTimer);
        pendingReadyTimer = null;
        fn();
        return;
      }
      if (tries >= 750) { win.clearInterval(pendingReadyTimer); pendingReadyTimer = null; }
    }, 40);
  }

  // Keep the user-activated document alive while the game loads a new world.
  // Only the original open button may commit the switch and start the race.
  async function prepareInPlace(target, grid, chosen, title) {
    preparing = true;
    state.status = 'PREPARING_TRACK';
    hideCourseSelect();
    try {
      const activate = await target.prepareRace();
      const guard = win.__R5_GUARD__;
      if (!preparing || typeof activate !== 'function' ||
          guard?.isLocked() || guard?.isExpired() ||
          target !== findButton(grid, chosen) || typeof target.onclick !== 'function') return;
      if (activate() === false || readCurrentTrack(grid) !== chosen) return;
      state.loadedTrack = chosen;
      if (clickRegisteredTrack(grid, chosen)) return;
    } catch (error) {
      console.warn('[race] Could not prepare the selected course', error);
      state.status = 'PREPARATION_FAILED';
    } finally {
      preparing = false;
      if (state.status !== 'RANDOM_STARTED') {
        if (state.status === 'PREPARING_TRACK') state.status = 'PREPARATION_CANCELLED';
        restoreTitleAndHideGrid(title);
      }
    }
  }

  function startRandomFromTitle() {
    if (currentMode !== 'random' || preparing) return;
    const title = doc.getElementById('title');
    if (!title || title.classList.contains('hidden')) return;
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
    state.draws += 1;
    // 当前实际加载赛道取自游戏本次渲染的 .course.on（由 tp.id 决定，不受 URL 清理/不重载影响）
    const loaded = current || state.loadedTrack;
    if (chosen === loaded) {
      // 同页直达：确认按钮来自本次真实渲染且已启动后才记录上局
      if (clickRegisteredTrack(grid, chosen)) return;
      state.status = 'FALLBACK_SELECT';
      return;
    }
    const target = findButton(grid, chosen);
    if (typeof target?.prepareRace === 'function') {
      prepareInPlace(target, grid, chosen, titleEl);
      return;
    }
    // 跨页前把抽中的赛道告知守卫。凭证只在同一标签页内交接，不进 URL。
    // 若浏览器不允许写入，就沿用本页已经通过验证的赛道，避免丢失本局。
    try {
      const mode = titleEl.querySelector?.('.modeBtn.on')?.dataset?.mode;
      const next = buildAutoSearch(loc.search || '', chosen, mode);
      if (win.__R5_NAV__?.arm?.(chosen) === false) {
        if (!current || !clickRegisteredTrack(grid, current)) state.status = 'FALLBACK_SELECT';
        return;
      }
      // 新页校验 course === .on 并实际启动后才写 LAST_KEY。
      markChosen(chosen);
      state.status = 'NAVIGATING_TO_RANDOM_TRACK';
      restoreTitleAndHideGrid(titleEl);
      loc.search = next;
    } catch {
      win.__R5_NAV__?.cancel?.();
      restoreTitleAndHideGrid(titleEl);
      state.status = 'NAVIGATION_FAILED';
    }
  }

  function onDocumentClick(ev) {
    if (bypass || ev?.defaultPrevented) return;
    if (currentMode !== 'random') return;
    const target = ev && ev.target;
    const btn = target && typeof target.closest === 'function' ? target.closest('#playBtn') : null;
    if (!btn) return;
    const title = doc.getElementById('title');
    if (title && title.classList.contains('hidden')) return;
    if (typeof btn.onclick !== 'function') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    // 标题已出现但 bundle 尚未完成初始化（Z.vehicle 仍是默认红车）时，先等 #boot done 再随机抽图/发车，
    // 避免误入旧版八色赛车手选择页。
    if (!isGameReady(doc)) {
      state.status = 'WAITING_GAME_READY';
      waitGameReady(startRandomFromTitle);
      return;
    }
    startRandomFromTitle();
  }

  doc.addEventListener('click', onDocumentClick, true);

  function autoStartTick() {
    if (currentMode !== 'auto') return;
    if (Date.now() > autoDeadline) {
      if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
      state.status = 'AUTOSTART_TIMEOUT';
      return;
    }
    const requested = requestedTrackFromSearch(loc.search || '');
    state.requested = requested;
    if (!isGameReady(doc)) {
      // 等 bundle 顶层初始化完成（含 zm(Hp()) 应用车库所选车型）后再自动点选赛道
      state.waitedReady = true;
      state.status = 'AUTOSTART_WAITING';
      return;
    }
    const opened = openRegisteredGrid();
    if (!opened) return;
    const {grid, current, title} = opened;
    if (!current) {
      if (requested && findAnyButton(grid, requested)) {
        // 请求赛道已在真实网格渲染但被开放状态排除（未开放/隐藏/禁用）：不等待、不自动启动
        fallbackFromAuto();
        return;
      }
      // 网格尚未就绪或无开放赛道：恢复标题让下个 tick 重试（避免标题停留隐藏）
      restoreTitleAndHideGrid(title);
      state.status = 'AUTOSTART_WAITING';
      return;
    }
    if (!requested || requested !== current) {
      // 请求赛道缺失/已关闭/旧缓存 → Ks 回落默认（.on !== 请求）：不自动启动、不写错上局
      fallbackFromAuto();
      return;
    }
    if (clickRegisteredTrack(grid, current)) {
      finishAuto();
      if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
    } else {
      fallbackFromAuto();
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
    preparing = false;
    if (autoTimer) { win.clearInterval(autoTimer); autoTimer = null; }
    if (pendingReadyTimer) { win.clearInterval(pendingReadyTimer); pendingReadyTimer = null; }
    try { doc.removeEventListener('click', onDocumentClick, true); } catch { /* ignore */ }
    try { delete doc.documentElement.dataset[INSTALL_FLAG]; } catch { /* ignore */ }
  };
  return state;
}

export const RANDOM_TRACK_STATIC = Object.freeze({
  bundle: 'assets/index-Cam3Integrated.js',
  entry: 'index.html',
  source: 'game-course-grid',
  bundleSha256: 'a41946834ba63911cef94b3ebac82f79ae492154a0939cb51785c65567e1d0ef',
});
