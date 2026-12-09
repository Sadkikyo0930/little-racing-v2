/**
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-O 7536866713 — 事务触发同步（隔离候选最小返工）
 *
 * 主管裁定（REVIEW-O）：U8 PASS 只是缺口复现——真实完赛 +40 / 购买 -1500 后云端仍 5000，
 * 必须刷新才 3540。批准的最小返工是：**在真实完赛奖励与购买成功的持久化事务之后**触发既有
 * 同步控制器，且保持原有事件 ID 与幂等、旧档保护、离线队列、权威余额与冲突策略；
 * 并发同步请求合并；失败保留待发；不阻塞游戏、不重复扣款；
 * 可用恢复在线/前台作为补偿，**不以刷新或定时轮询代替事务触发**。
 *
 * 本模块只做「事务提交后的触发」，不实现任何同步/记账逻辑：
 *  - 观察真实存档写入（真实 localStorage 的命名空间键 / 注入 store），写入是原子提交点；
 *  - 用一次短去抖把同一事务的多键写合并成一次 flush（去抖≠轮询：没有写入就没有任何定时器）；
 *  - flush 里调用真实 controller.capture()（纯本地、同步、幂等）计算是否有**新事件**；
 *  - 仅当「待发事件变多」或「当前车辆变化」时才调用既有 controller.sync()；
 *  - 不 await、不抛错到游戏代码（不阻塞游戏）；失败时事件仍留在 journal.pending（保留待发），
 *    由恢复在线 / 回到前台作为补偿重试；不新增任何重试计时器。
 *
 * 安全：不写生产键、不改概率/闸门/权威余额逻辑。
 *
 * REVIEW-P 7539068303（本轮）：主管裁定「触发器仅接入 official-entry-isolated，不能据此宣称
 * 正式入口已接线」。因此本模块改为**由真实产品启动路径 family-preview.mjs 的
 * prepareFamilyPreview() 安装**，并在安装时记录 installSite，供验收断言「装的人是谁」。
 * 同时把观察点收敛到**普通 Storage 方法**（真实 localStorage.setItem/removeItem）一层，
 * 不再依赖测试注入的 store 对象代劳；为此新增按来源分计的计数 viewWrites / globalWrites，
 * 使验收能直接证明「裸 Storage 拦截在真实浏览器里确实收到了游戏写入」。
 */
import {SYNC_KEYS} from './r5-family-sync.mjs';

export const SYNC_TRIGGER_API = 'r5-sync-transaction-trigger-v1';
/** 与真实存档一致的可观察键（金额、交易、权益、车辆、剧情、学习、碎片…）。 */
export const WATCHED_KEYS = Object.freeze([...SYNC_KEYS]);
const WATCH = new Set(WATCHED_KEYS);

/**
 * 安装事务触发。返回句柄：{ok, stats(), flushNow(), disarm()}。
 * @param {object} opts
 *  - controller：真实 createSyncController 实例（只用 capture()/sync()/pending()）
 *  - storage：控制器自己的存储视图（隔离命名空间 store）；写入也会被观察
 *  - globalStorage：游戏真实写入目标（默认 localStorage），按 prefix 过滤命名空间键
 *  - prefix：命名空间前缀（如 'r5.isolation.mom-phone-01.'）；空串表示裸键（仅生产语义）
 *  - debounceMs：同一事务多键写的合并窗口（默认 120ms，仅在写入后才会挂一个定时器）
 */
export function installSyncTransactionTrigger(opts = {}) {
  const controller = opts.controller;
  if (!controller || typeof controller.capture !== 'function' || typeof controller.sync !== 'function')
    return {ok: false, reason: 'CONTROLLER_REQUIRED', stats: () => ({})};
  const storage = opts.storage || null;
  const globalStorage = opts.globalStorage === undefined ? globalThis.localStorage : opts.globalStorage;
  const prefix = String(opts.prefix || '');
  const debounceMs = Number.isFinite(opts.debounceMs) ? opts.debounceMs : 120;
  const onFlush = opts.onFlush || (() => {});
  const onSync = opts.onSync || (() => {});
  const setT = opts.setTimer || setTimeout;
  const clearT = opts.clearTimer || clearTimeout;
  const installSite = String(opts.installSite || 'unknown');
  /* REVIEW-R：产品 main 的 family-preview.mjs 自带 scheduleFamilySync()（写入后
     queueMicrotask(capture) + 300ms sync），真实游戏包每次 lo() 写入都会调它。
     本触发器只在该机制**没有**接管本次写入时才行动，避免同一事务被两条机制各同步一次。
     判定函数由安装方注入，缺省视为「产品未接管」——即保留兜底能力。 */
  const productSyncScheduled = typeof opts.productSyncScheduled === 'function'
    ? opts.productSyncScheduled : () => false;

  const stats = {writes: 0, viewWrites: 0, globalWrites: 0, watchedWrites: 0, flushes: 0, syncs: 0,
    suppressed: 0, handedOff: 0, errors: 0, guardSkips: 0,
    lastError: null, lastFlushAt: null, lastSyncAt: null, lastSyncStatus: null};
  let timer = null, dirty = false, disarmed = false, flushing = false;
  let lastCurrent = null;
  /* 读也走命名空间：只有 storage 视图存在时优先用它，否则用「裸 Storage + prefix」，
     保证不因缺少注入包装就读到生产裸键。 */
  const readKey = k => {
    try {
      if (storage && typeof storage.getItem === 'function') return storage.getItem(k);
      return globalStorage ? globalStorage.getItem(prefix ? prefix + k : k) : null;
    } catch { return null; }
  };
  const currentOf = () => {
    try { const raw = readKey('lrv2.garage.current'); return raw ? (JSON.parse(raw).vehicle || 'red') : 'red'; }
    catch { return null; }
  };
  lastCurrent = currentOf();

  const flush = () => {
    timer = null;
    if (disarmed || !dirty) return;
    dirty = false;
    if (flushing) { dirty = true; return; }
    flushing = true;
    stats.flushes += 1; stats.lastFlushAt = Date.now();
    /* 让位：产品路径（scheduleFamilySync）已为本次写入排好 capture/sync → 本触发器不重复动作。 */
    let productBusy = false;
    try { productBusy = productSyncScheduled() === true; } catch { productBusy = false; }
    if (productBusy) { stats.handedOff += 1; flushing = false; return; }
    let before = 0, after = 0;
    try { before = controller.pending().length; } catch { /* ignore */ }
    try { controller.capture(); } catch (e) { stats.errors += 1; stats.lastError = String(e && e.message || e); }
    try { after = controller.pending().length; } catch { /* ignore */ }
    const cur = currentOf();
    const gained = after > before;
    const vehicleChanged = cur !== null && cur !== lastCurrent;
    onFlush({before, after, gained, vehicleChanged, current: cur});
    if (!gained && !vehicleChanged) { stats.suppressed += 1; flushing = false; return; }
    lastCurrent = cur;
    stats.syncs += 1; stats.lastSyncAt = Date.now();
    // 关键：不 await —— 游戏事务已提交，同步在后台跑；失败留在 pending，靠 online/前台补偿。
    try {
      const p = controller.sync();
      if (p && typeof p.then === 'function') {
        p.then(s => { stats.lastSyncStatus = s && s.status; onSync(s); })
          .catch(e => { stats.errors += 1; stats.lastError = String(e && e.message || e); });
      }
    } catch (e) {
      stats.errors += 1; stats.lastError = String(e && e.message || e);
    } finally { flushing = false; }
  };

  const noteWrite = (key, source = 'view') => {
    if (disarmed) return;
    stats.writes += 1;
    if (source === 'global') stats.globalWrites += 1; else stats.viewWrites += 1;
    if (!WATCH.has(String(key))) return;
    stats.watchedWrites += 1;
    dirty = true;
    if (timer === null) timer = setT(flush, debounceMs);
  };

  const wrap = (target, method, source) => {
    if (!target) return null;
    const original = target[method];
    if (typeof original !== 'function') return null;
    if (original.__r5TriggerWrapped === true) { stats.guardSkips += 1; return null; }
    const wrapped = function (key, value) {
      const out = original.call(this, key, value);
      try { noteWrite(key, source); } catch { /* 绝不因观察失败影响游戏写入 */ }
      return out;
    };
    wrapped.__r5TriggerWrapped = true;
    target[method] = wrapped;
    return original;
  };

  // 1) 控制器自己的存储视图（隔离 store）——直接键写
  const restoreStorage = storage ? [wrap(storage, 'setItem', 'view'), wrap(storage, 'removeItem', 'view')] : [null, null];
  // 2) 游戏真实写入目标（localStorage）——按命名空间前缀过滤，避免把其它设备/裸键计进来
  let restoreGlobal = [null, null];
  if (globalStorage) {
    const origSet = globalStorage.setItem;
    const origRemove = globalStorage.removeItem;
    const filtered = original => function (key, value) {
      const out = original.call(this, key, value);
      try {
        const k = String(key);
        if (!prefix || k.startsWith(prefix)) noteWrite(prefix ? k.slice(prefix.length) : k, 'global');
      } catch { /* ignore */ }
      return out;
    };
    if (typeof origSet === 'function' && origSet.__r5TriggerWrapped !== true) globalStorage.setItem = filtered(origSet);
    else if (typeof origSet === 'function') stats.guardSkips += 1;
    if (typeof origRemove === 'function' && origRemove.__r5TriggerWrapped !== true) globalStorage.removeItem = filtered(origRemove);
    else if (typeof origRemove === 'function') stats.guardSkips += 1;
    restoreGlobal = [origSet, origRemove];
  }

  // 3) 恢复在线 / 回到前台 = 允许的补偿（不是定时轮询，不代替事务触发）
  const compensate = () => {
    if (disarmed) return;
    let queued = 0;
    try { queued = controller.pending().length; } catch { /* ignore */ }
    if (queued <= 0) return;
    try {
      const p = controller.sync();
      if (p && typeof p.then === 'function') p.then(s => { stats.lastSyncStatus = s && s.status; onSync(s); }).catch(() => {});
    } catch { /* ignore */ }
  };
  const lifecycle = [];
  if (typeof globalThis.addEventListener === 'function') {
    const onVis = () => { if (globalThis.document && globalThis.document.visibilityState === 'visible') compensate(); };
    /* REVIEW-P P2b：页面在去抖窗口（120ms）内被关闭/切走时，定时器会随文档销毁而丢失。
       pagehide 时立刻把未 flush 的写入结算掉（flush 内仍走同一 capture/sync 路径），
       失败照旧留 pending，由下次打开/在线补偿收敛——只是把「最长等一次轮询」缩短为立即尝试。 */
    const onHide = () => {
      if (disarmed) return;
      if (timer !== null) { clearT(timer); timer = null; dirty = true; }
      if (dirty) flush();
      compensate();
    };
    globalThis.addEventListener('online', compensate);
    globalThis.addEventListener('visibilitychange', onVis);
    globalThis.addEventListener('pagehide', onHide);
    lifecycle.push(['online', compensate], ['visibilitychange', onVis], ['pagehide', onHide]);
  }

  return {
    ok: true, api: SYNC_TRIGGER_API, prefix, debounceMs, installSite,
    stats: () => ({...stats}),
    flushNow: () => { if (timer !== null) { clearT(timer); timer = null; } dirty = true; flush(); return {...stats}; },
    disarm() {
      disarmed = true;
      if (timer !== null) { clearT(timer); timer = null; }
      if (restoreStorage[0]) storage.setItem = restoreStorage[0];
      if (restoreStorage[1]) storage.removeItem = restoreStorage[1];
      if (restoreGlobal[0]) globalStorage.setItem = restoreGlobal[0];
      if (restoreGlobal[1]) globalStorage.removeItem = restoreGlobal[1];
      if (typeof globalThis.removeEventListener === 'function')
        for (const [n, f] of lifecycle) globalThis.removeEventListener(n, f);
    },
  };
}

export const SYNC_TRIGGER_WATCHED = WATCHED_KEYS;
