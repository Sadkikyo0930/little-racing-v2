import {resolvePreviewStorage, declaredNamespace, isolationOrigin, ISOLATION_FLAG} from './isolation-storage.mjs';
import {createSyncController, hasOldProgress, TEST_FAMILY} from './family-sync-controller.mjs';
import {needsMigrationConfirm, confirmIsolatedBaseline, confirmWithReview} from './sync-gate.mjs';
import {retryDecision} from './sync-retry.mjs';
import {requestParentApproval, verifyApproval} from './parent-approval.mjs';
import {SYNC_KEYS} from './r5-family-sync.mjs';

// REWORK-05 / P0-1: the isolated entry is the ONLY caller of the sync controller.
// Every gate is explicit: isolated origin + declared namespace + allowlisted
// isolated gateway + isolated device credential. No real getDevice()/bind.html
// path here, and no bare localStorage key access.
const storage = resolvePreviewStorage();
const ISOLATED_BASE = globalThis.__R5_TEST_BASE_URL__;
const FAMILY_ID = TEST_FAMILY;

let controller, timer, captureQueued = false, retryAttempt = 0, retryTimer = null;
let retryWatcherInstalled = false, startupDone = false, parentReplaceApproved = false;
/* REVIEW-P 7539068303：产品启动路径安装的事务触发句柄（幂等，重入不重复安装）。 */
let productTrigger = null;
const MAX_RETRY_ATTEMPTS = 6;
const statusSubscribers = new Set();
const labels = {SYNCING:'正在同步', SYNCED:'已同步', RESTORED:'已从云端恢复',
  OFFLINE:'离线，进度保存在本机', ERROR:'同步失败，保留本机进度', DENIED:'设备未授权，未同步', PENDING:'有进度待同步',
  COINS_INSUFFICIENT:'金币不足，本次消费未生效', EVENT_CONFLICT:'奖励事件冲突，需家长检查', REVISION_CONFLICT:'版本冲突，进度仍保存在本机',
  REVIEW_REQUIRED:'同步需检查，保留本机进度', LOCAL_SAVE_REVIEW_REQUIRED:'发现旧存档，需家长检查',
  SYNC_DISABLED_PROD:'隔离保护：禁止正式家庭', MIGRATION_NOT_CONFIRMED:'测试家庭尚未建立基线',
  PARENT_AUTH_REQUIRED:'需家长认证', PARENT_AUTH_FAILED:'家长认证失败'};

function notify(state) {
  for (const fn of statusSubscribers) { try { fn(state); } catch {} }
  try { dispatchEvent(new CustomEvent('r5-sync-status', {detail: state})); } catch {}
}
function button(id, text, handler) {
  const b = document.createElement('button'); b.id = id; b.textContent = text; b.onclick = handler; return b;
}
function render(state) {
  notify(state);
  let badge = document.getElementById('r5-sync-badge');
  if (!badge) {
    badge = document.createElement('button'); badge.id = 'r5-sync-badge'; badge.type = 'button';
    badge.style.cssText = 'position:fixed;bottom:calc(env(safe-area-inset-bottom,0px) + 6px);left:8px;z-index:2147483002;max-width:70vw;border:1px solid #789;border-radius:12px;padding:6px 10px;background:#102841e8;color:white;font:12px sans-serif';
    badge.addEventListener('click', () => controller?.sync({retryBlocked:true})); document.body.appendChild(badge);
  }
  badge.textContent = '家庭存档 · ' + (labels[state.status] || '尚未同步');
  badge.dataset.status = state.status;
  let review = document.getElementById('r5-sync-review');
  if (['COINS_INSUFFICIENT','EVENT_CONFLICT','REVIEW_REQUIRED','PARENT_AUTH_REQUIRED','PARENT_AUTH_FAILED'].includes(state.status)) {
    if (!review) {
      review = document.createElement('div'); review.id = 'r5-sync-review';
      review.style.cssText = 'position:fixed;inset:0;z-index:2147483602;display:grid;place-items:center;background:#102841ed;color:white;padding:24px;font:16px/1.7 system-ui';
      document.body.appendChild(review);
    }
    review.replaceChildren(); const panel = document.createElement('div');panel.style.maxWidth='480px';
    const title = document.createElement('h2');title.textContent=labels[state.status];
    const text=document.createElement('p');text.textContent='本机进度和未确认操作仍保留，已暂停自动重试。' + (state.authoritative_coins != null ? '云端金币：'+state.authoritative_coins+'。':'') + (state.error?'（'+state.error+'）':'') + '请先导出待检查记录，或由家长确认后重放完整事件。';
    const backup=button('r5-review-export','导出本机待检查记录',()=>{
      const blob=new Blob([controller.exportPending()],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='r5-isolated-pending-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    panel.append(title,text,backup);
    if (state.status==='COINS_INSUFFICIENT') panel.append(button('r5-review-retry','重新读取云端并重试',()=>controller.sync({retryBlocked:true})));
    if (state.status==='REVIEW_REQUIRED') {
      const replayable = (controller?.quarantined() || []).filter(q => q.replayable && q.event).map(q => q.event_id);
      if (replayable.length) panel.append(button('r5-review-replay','家长确认后重放完整事件（'+replayable.length+'）',async()=>{
        const approval = await requestParentApproval({device: isolatedDevice(), familyId: FAMILY_ID,
          operation: 'replay-events', baseUrl: ISOLATED_BASE, fetchImpl: globalThis.fetch});
        if (!approval.ok) { render({status:'PARENT_AUTH_FAILED', error: approval.reason}); return; }
        const live = await sessionChecker()(approval.token.sessionId);
        const ok = verifyApproval(approval.token, {device: isolatedDevice(), familyId: FAMILY_ID,
          operation: 'replay-events', verifySession: () => live});
        if (!ok.ok) { render({status:'PARENT_AUTH_FAILED', error: ok.reason}); return; }
        // REWORK-07/P0-1: 仅绑定真实服务端 verify 回执（含真实 remaining_seconds），
        // 供 controller 同步重放校验使用；禁止任何人工构造的 ok:true。
        approval.token.__liveVerify = live;
        approval.token.__verified = {device: isolatedDevice(), familyId: FAMILY_ID, operation: 'replay-events'};
        const r = controller.replayQuarantined(replayable, approval.token);
        approval.token.used = true;
        if (r.ok) controller.sync({retryBlocked:true});
      }));
    }
    review.append(panel);
  } else if (['SYNCED','RESTORED'].includes(state.status)) {
    review?.remove();
    document.getElementById('r5-join-failed')?.remove();
  }
}

/** Isolated device credential comes from the injected host, never real r5_device/bind. */
function isolatedDevice() {
  const v = globalThis.__R5_TEST_DEVICE__;
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(v) ? v : '';
}

/** REWORK-05: gateway must be explicitly allowlisted by the isolated host. */
function gatewayAllowed(base) {
  if (!base || typeof base !== 'string') return false;
  if (String(base).includes('normal-goose')) return false;
  const allow = globalThis.__R5_ALLOWED_TEST_BASES__;
  return Array.isArray(allow) && allow.includes(base);
}

/** Live gateway session checker used by verifyApproval (no field-only trust). */
function sessionChecker() {
  return async sessionId => {
    try {
      const res = await globalThis.fetch(ISOLATED_BASE.replace(/\/$/, '') + '/v1/parent/session/verify', {
        method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({session_id: sessionId, family_id: FAMILY_ID, device: isolatedDevice()}),
      });
      if (!res.ok) return {ok:false};
      const p = typeof res.json === 'function' ? await res.json() : JSON.parse(await res.text());
      return p && p.api === 'r5_parent_session_verify' && p.valid === true ? {
        ok:true, device:p.device, familyId:p.family_id, account:p.account,
        operation:p.operation, remaining_seconds:p.remaining_seconds} : {ok:false};
    } catch { return {ok:false}; }
  };
}

/** REWORK-05: real browser entry proof — the game bundle is actually imported. */
export async function startGame() {
  if (globalThis.__R5_GAME_STARTED__ === true) return;
  globalThis.__R5_GAME_STARTED__ = true;
  try { dispatchEvent(new CustomEvent('r5-game-started', {detail:{at:Date.now()}})); } catch {}
  const loader = globalThis.__R5_GAME_ENTRY__;
  if (typeof loader === 'function') await loader();
  else await import('../assets/index-Cam3Integrated.js');
}

/**
 * REVIEW-P 7539068303 — 把事务触发同步装到**真实产品启动路径**（本函数就是 docs/index.html
 * 非隔离直连时调用的产品入口 prepareFamilyPreview），而不是只装在 official-entry-isolated。
 *
 * 观察点只有一层：真实 `localStorage.setItem/removeItem`（普通 Storage 方法）。游戏侧用的是
 * `previewStorage`（isolation-storage.mjs 导出的命名空间视图），它最终调用 backing.setItem，
 * 因此这一层拦截即是产品链路本身，不需要测试注入的 store 对象代劳；prefix 过滤保证不把裸键
 * 或其它设备键计进来。同步/记账逻辑、闸门、旧档保护、权威余额全部原样不动。
 *
 * 隔离边界不变：仍只接 TEST_FAMILY、只走宿主注入的白名单隔离网关（生产域名由宿主路由硬阻断）。
 */
async function installProductTransactionTrigger() {
  if (productTrigger && productTrigger.ok === true) { globalThis.__R5_PRODUCT_TRIGGER__ = productTrigger; return productTrigger; }
  try {
    const {installSyncTransactionTrigger} = await import('./sync-transaction-trigger.mjs');
    productTrigger = installSyncTransactionTrigger({
      controller,
      storage: null,                       // 不靠注入视图代劳：只观察普通 Storage 方法
      globalStorage: globalThis.localStorage,
      prefix: (storage && storage._prefix) || '',
      debounceMs: 120,
      installSite: 'family-preview.prepareFamilyPreview',
      // 产品自带 scheduleFamilySync 已排程（captureQueued / 300ms 定时器）→ 触发器让位，不重复同步
      productSyncScheduled: () => captureQueued === true || timer !== null,
    });
  } catch (error) {
    productTrigger = {ok: false, reason: 'TRIGGER_INSTALL_FAILED', stats: () => ({}),
      error: String(error && error.message || error)};
  }
  globalThis.__R5_PRODUCT_TRIGGER__ = productTrigger;
  globalThis.__R5_PRODUCT_STORAGE__ = storage;
  return productTrigger;
}

/** Game/online hooks installed once; recovery ALSO starts the game. */
function completeStartup() {
  if (startupDone) return;
  startupDone = true;
  addEventListener('online', () => controller.sync());
  addEventListener('pagehide', () => controller.capture());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) controller.sync(); });
  setInterval(() => { if (!document.hidden) controller.sync(); }, 15000);
  Promise.resolve(startGame()).catch(() => { globalThis.__R5_GAME_STARTED__ = false; });
}

function installRetryWatcher() {
  if (retryWatcherInstalled) return;
  retryWatcherInstalled = true;
  statusSubscribers.add(state => {
    if (['SYNCED','RESTORED'].includes(state?.status)) { retryAttempt = 0; clearTimeout(retryTimer); completeStartup(); return; }
    const d = retryDecision(state?.status, retryAttempt);
    clearTimeout(retryTimer);
    if (!d.retry || retryAttempt >= MAX_RETRY_ATTEMPTS) return;
    retryTimer = setTimeout(() => { retryAttempt++; controller?.sync({retryBlocked:true}); }, d.delayMs);
  });
}

function backupOldSave(store) {
  const at = Date.now();
  const prefix = 'r5.backup.' + at + '.';
  const keys = {};
  for (const k of SYNC_KEYS) {
    const v = store.getItem(k);
    keys[k] = v;
    if (v != null) store.setItem(prefix + k, v);
  }
  let verified = true;
  for (const k of SYNC_KEYS) {
    const v = store.getItem(k);
    if (v != null && store.getItem(prefix + k) !== v) verified = false;
  }
  return {ok: verified, at, keyCount: Object.keys(keys).length};
}

/** Old-save replace may NEVER proceed on an unauthenticated button click. */
function showOldSaveReview() {
  let box = document.getElementById('r5-old-save-review');
  if (!box) {
    box = document.createElement('div'); box.id = 'r5-old-save-review';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483603;background:#102841;color:white;padding:32px;font:18px sans-serif';
    document.body.appendChild(box);
  }
  box.replaceChildren();
  const p = document.createElement('p'); p.textContent = '本机已有进度。必须由家长通过隔离网关认证后选择；未认证前游戏不启动、旧档不上传。';
  box.append(p,
    button('r5-review-replace','家长认证后：仅以隔离测试云档替换本机副本',async()=>{
      const approval = await requestParentApproval({device: isolatedDevice(), familyId: FAMILY_ID,
        operation: 'replace-with-cloud', baseUrl: ISOLATED_BASE, fetchImpl: globalThis.fetch});
      if (!approval.ok) { render({status:'PARENT_AUTH_FAILED', error: approval.reason}); return; }
      const live = await sessionChecker()(approval.token.sessionId);
      const verified = verifyApproval(approval.token, {device: isolatedDevice(), familyId: FAMILY_ID,
        operation: 'replace-with-cloud', verifySession: () => live});
      if (!verified.ok) { render({status:'PARENT_AUTH_FAILED', error: verified.reason}); return; }
      const backup = backupOldSave(storage);
      if (!backup.ok) { render({status:'ERROR', error:'BACKUP_VERIFY_FAILED'}); return; }
      approval.token.used = true;
      const decision = confirmWithReview(storage, 'replace-with-cloud');
      parentReplaceApproved = decision.ok; box.remove(); await prepareFamilyPreview();
    }),
    button('r5-review-keep','保留本机旧档并退出隔离测试',()=>{
      confirmWithReview(storage, 'keep-local'); box.remove(); render({status:'LOCAL_SAVE_REVIEW_REQUIRED'});
    }));
}

/** REWORK-05: a flag alone is NOT isolation; origin + namespace are mandatory. */
function isolationReady() {
  if (!isolationOrigin()) return false;
  if (!declaredNamespace()) return false;
  try { const v = storage.getItem(ISOLATION_FLAG); return v === 'true' || v === null; }
  catch { return false; }
}

export function scheduleFamilySync() {
  if (!controller?.joined()) return;
  if (!controller.blocked()) render({status:'PENDING'});
  if (!captureQueued) {
    captureQueued = true;
    queueMicrotask(() => { captureQueued = false; try { controller.capture(); } catch { render({status:'ERROR'}); } });
  }
  clearTimeout(timer); timer = setTimeout(() => { timer = null; controller.sync(); }, 300);
}

export async function prepareFamilyPreview() {
  if (!isolationReady()) { render({status:'SYNC_DISABLED_PROD', reason:'ISOLATION_ORIGIN_OR_NAMESPACE_MISSING'}); return false; }
  if (!gatewayAllowed(ISOLATED_BASE)) { render({status:'SYNC_DISABLED_PROD', reason:'GATEWAY_NOT_ALLOWLISTED'}); return false; }
  if (needsMigrationConfirm(storage)) {
    const confirmed = confirmIsolatedBaseline(storage, hasOldProgress);
    if (!confirmed.ok) { showOldSaveReview(); return false; }
  }
  const deviceToken = isolatedDevice();
  if (!deviceToken) { render({status:'SYNC_DISABLED_PROD', reason:'ISOLATED_DEVICE_REQUIRED'}); return false; }
  controller = createSyncController({storage, deviceToken, expectedFamily: TEST_FAMILY,
    baseUrl: ISOLATED_BASE, allowedBase: ISOLATED_BASE,
    verifyApproval: (t) => {
      const v = t?.__verified;
      // REWORK-07/P0-1: 旧实现曾在此用硬编码 true 回执伪造授权（已移除）。
      // 新契约：只接受绑定在 token 上的「真实服务端 verify 回执」（__liveVerify），
      // 且字段必须与设备/家庭/操作/账号逐项一致、remaining_seconds>0；缺回执一律 fail-closed。
      const live = t?.__liveVerify;
      const bound = v && v.device === deviceToken && v.familyId === FAMILY_ID &&
        v.operation === t?.operation && live && live.ok === true &&
        live.device === deviceToken && live.familyId === FAMILY_ID &&
        live.account === t?.account && live.operation === t?.operation &&
        Number(live.remaining_seconds) > 0;
      // 不再构造 ok:true；verifySession 仅回传真实服务端回执，缺失则 ok:false（fail-closed）。
      return verifyApproval(t, {device: deviceToken, familyId: FAMILY_ID,
        operation: t?.operation, verifySession: () => bound ? live : {ok: false}});
    },
    onStatus: render, onRestore: () => { try { dispatchEvent(new Event('r5-family-restored')); } catch {} },
    onEvent: (name, detail) => { try { dispatchEvent(new CustomEvent(name, {detail})); } catch {} }});
  installRetryWatcher();
  const result = await controller.join({confirmReplace: parentReplaceApproved});
  parentReplaceApproved = false;
  if (!['SYNCED','RESTORED'].includes(result?.status)) {
    const box = document.createElement('div');
    box.id = 'r5-join-failed';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483601;background:#102841;color:white;padding:32px;font:18px sans-serif';
    const text = document.createElement('p'); text.textContent = (labels[result?.status] || '无法确认测试家庭云档') + '。未启动游戏，也未上传旧档。';
    box.append(text); document.body.appendChild(box); return false;
  }
  completeStartup();
  await installProductTransactionTrigger();
  return true;
}
