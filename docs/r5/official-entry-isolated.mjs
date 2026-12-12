/**
 * AGO-WB-REAL-002 / RESUME-09-C / P0-1 — 正式入口「隔离受控接线」候选。
 *
 * 主管阻断（7375828792）：候选 diff 仍未见正式入口调用接线，补隔离入口实际调用。
 * 本模块是「真实入口代码路径」的隔离版本：它实际调用 connectControlledSync 创建控制器，
 * 并在每次请求链上经 createControlledFetch 做传输层拒绝重定向——不是仅新增预览模块、也不是
 * 仅静态比较 URL。用它替换/并列于 docs/r5/family-preview.mjs 的预览入口，接线点即 createSyncController。
 *
 * 安全边界（全程保持）：
 *  - 只接 TEST_FAMILY（r5-selftest-family），PRODUCTION_FAMILY 永不作测试夹具；
 *  - base 必须是受控白名单（127.0.0.1/localhost 任意端口、r5-isolated.example.invalid:/r5），生产 tcloudbase 拒绝；
 *  - fetchImpl 必须由调用方注入隔离实现（假 fetch / 本地测试网关），不默认走外网，绝不写生产；
 *  - 迁移确认 + 家长确认 + 设备令牌齐备才开门，缺一 fail-closed；
 *  - 不改 main、不部署、不写生产存档/金币/碎片/权威 ledger。
 */
import {evaluateOfficialGate, connectControlledSync, createControlledFetch} from './official-sync-gate.mjs';
import {TEST_FAMILY, PRODUCTION_FAMILY} from './family-sync-controller.mjs';

/**
 * 正式入口隔离启动：返回 {ok, reason, gate, controller, controlledFetch}。
 * 调用方必须显式传入隔离 fetchImpl 与受控 baseUrl；否则 fail-closed，不创建控制器。
 */
export function bootOfficialEntryIsolated(opts = {}) {
  const base = opts.baseUrl || '';
  const fetchImpl = opts.fetchImpl;
  const gate = evaluateOfficialGate({...opts, baseUrl: base, family: TEST_FAMILY});
  if (!gate.ok) return {ok: false, reason: 'GATE_CLOSED', gate, controller: null};
  if (opts.family && opts.family !== TEST_FAMILY)
    return {ok: false, reason: 'NON_TEST_FAMILY_DENIED', gate, controller: null};
  if (opts.family === PRODUCTION_FAMILY)
    return {ok: false, reason: 'PRODUCTION_FAMILY_DENIED', gate, controller: null};
  const cf = createControlledFetch({baseUrl: base, fetchImpl});
  if (!cf.ok) return {ok: false, reason: 'CONTROLLED_FETCH_' + cf.reason, gate, controller: null};
  const wired = connectControlledSync({...opts, baseUrl: base, family: TEST_FAMILY, fetchImpl});
  if (!wired.connected) return {ok: false, reason: 'WIRE_FAILED', gate, controller: null};
  return {ok: true, reason: 'OFFICIAL_ENTRY_ISOLATED_READY', gate,
    controller: wired.controller, controlledFetch: wired.controlledFetch,
    family: TEST_FAMILY, base: base};
}

/**
 * REVIEW-RG（RF-F3）— 权威存档落地后的「游戏内刷新通知」。
 *
 * 症状：同步把权威余额写回 localStorage 后，运行中的金币 HUD 仍是同步前的旧值，
 *       刷新页面才正确（5030 → 权威 3620）。
 * 根因：真实游戏 bundle 本来就实现了 `r5-family-restored` 监听
 *       （`mo=null; So('cloud-sync'); …` → 丢弃内存 memo、按存储重读并重绘 HUD/车库），
 *       预览入口 family-preview.mjs 也一直在 dispatch 这个事件；
 *       但**正式入口 bootOfficialStartup 创建控制器时没有传 onRestore**，
 *       于是这条既有刷新技术链路在正式入口上完全没被触发。
 * 处置：只把「已存在的事件」补上，不新增游戏内 hook、不改 bundle、不改存档语义。
 */
export function notifyFamilyRestored(source = 'official-entry') {
  const detail = {at: Date.now(), source};
  try { globalThis.__R5_LAST_RESTORE__ = detail; } catch { /* ignore */ }
  try {
    if (typeof globalThis.dispatchEvent === 'function' && typeof globalThis.Event === 'function')
      globalThis.dispatchEvent(new Event('r5-family-restored'));
  } catch { /* 无 DOM 环境（Node 测试）只记录时间戳 */ }
  return detail;
}

/** 供正式入口在存档恢复/同步时调用（真实 controller 方法，非预览桩）。 */
export async function syncOfficialEntryIsolated(entry, retryBlocked = false) {
  if (!entry || !entry.ok || !entry.controller) return {ok: false, reason: 'ENTRY_NOT_READY'};
  const state = await entry.controller.sync({retryBlocked});
  return {ok: state.synced === true, state, controller: entry.controller};
}

/**
 * RESUME-09-D / P0-1 — 正式游戏 HTML 启动生命周期实际调用的受控同步入口。
 * docs/index.html 的唯一 module loader 在隔离标志打开时调用本函数；
 * 非隔离环境（无 __R5_ISOLATION_ACTIVE__）一律返回 false，不改变正式入口行为。
 * 所有依赖必须由隔离宿主显式注入（base / fetchImpl / storage / deviceToken），默认无外网。
 */
export async function bootOfficialStartup(opts = {}) {
  if (globalThis.__R5_ISOLATION_ACTIVE__ !== true) {
    globalThis.__R5_OFFICIAL_STARTUP__ = {ok: false, reason: 'NOT_ISOLATED'};
    return false;
  }
  const baseUrl = opts.baseUrl || globalThis.__R5_TEST_BASE_URL__;
  const fetchImpl = opts.fetchImpl || globalThis.__R5_TEST_FETCH__;
  const storage = opts.storage || globalThis.__R5_TEST_STORAGE__;
  const deviceToken = opts.deviceToken || globalThis.__R5_TEST_DEVICE__;
  if (!baseUrl || typeof fetchImpl !== 'function' || !storage || !deviceToken) {
    globalThis.__R5_OFFICIAL_STARTUP__ = {ok: false, reason: 'ISOLATED_DEPS_REQUIRED'};
    return false;
  }
  const entry = bootOfficialEntryIsolated({baseUrl, fetchImpl, storage, deviceToken, family: TEST_FAMILY,
    // REVIEW-RG（RF-F3）：把权威存档落地通知接回真实游戏既有监听；
    // 调用方显式传入 onRestore 时以其为准（不重复覆盖）。
    onRestore: opts.onRestore || (() => notifyFamilyRestored('official-startup'))});
  globalThis.__R5_OFFICIAL_STARTUP__ = entry;
  if (!entry.ok) return false;
  // 启动生命周期：先恢复（旧档需家长确认，未确认则 join 返回 LOCAL_SAVE_REVIEW_REQUIRED，不启动游戏），
  // 恢复后再跑一轮真实 sync。
  const join = await entry.controller.join({confirmReplace: opts.confirmReplace === true});
  let sync = {ok: false, state: join};
  if (['SYNCED', 'RESTORED'].includes(join.status)) sync = await syncOfficialEntryIsolated(entry, false);
  // REVIEW-O 7536866713：游戏内真实事务（完赛奖励 / 购买成功）持久化之后立即触发既有同步控制器。
  // 只观察存档写入这一个事务提交点，不靠刷新、不靠定时轮询；失败保留 pending，由在线/前台补偿。
  let trigger = null;
  try {
    const {installSyncTransactionTrigger} = await import('./sync-transaction-trigger.mjs');
    trigger = installSyncTransactionTrigger({
      controller: entry.controller, storage, prefix: (storage && storage._prefix) || '',
      debounceMs: Number(opts.triggerDebounceMs) || 120,
    });
  } catch (error) {
    trigger = {ok: false, reason: 'TRIGGER_INSTALL_FAILED', error: String(error && error.message || error)};
  }
  globalThis.__R5_SYNC_TRIGGER__ = trigger;
  globalThis.__R5_OFFICIAL_STARTUP__ = {ok: sync.ok, reason: 'OFFICIAL_STARTUP', join, sync, entry, trigger};
  // 生命周期钩子（浏览器启动时安装；Node 测试无 addEventListener 时跳过）。
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('online', () => entry.controller.sync());
    globalThis.addEventListener('pagehide', () => entry.controller.capture());
  }
  return sync.ok === true;
}

export const OFFICIAL_ENTRY_API = 'r5-official-entry-isolated-v1';
