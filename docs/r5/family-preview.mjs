import {previewStorage, resolvePreviewStorage, ISOLATION_FLAG} from './isolation-storage.mjs';
import {getDevice} from './grant.mjs';
import {createSyncController, hasOldProgress, TEST_FAMILY} from './family-sync-controller.mjs';
import {needsMigrationConfirm, confirmIsolatedBaseline, confirmWithReview} from './sync-gate.mjs';
import {retryDecision} from './sync-retry.mjs';
import {requestParentApproval, verifyApproval} from './parent-approval.mjs';
import {SYNC_KEYS} from './r5-family-sync.mjs';

// REWORK-04: the real entry uses the namespace-resolved storage, not the bare
// globalThis.localStorage binding that REWORK-03 left in place.
const storage = resolvePreviewStorage();
const ISOLATED_BASE = globalThis.__R5_TEST_BASE_URL__;
const FAMILY_ID = TEST_FAMILY;

let controller, timer, captureQueued = false, retryAttempt = 0, retryTimer = null;
let retryWatcherInstalled = false, startupDone = false, parentReplaceApproved = false;
const MAX_RETRY_ATTEMPTS = 6;
const statusSubscribers = new Set();
const labels = {SYNCING:'正在同步', SYNCED:'已同步', RESTORED:'已从云端恢复',
  OFFLINE:'离线，进度保存在本机', ERROR:'同步失败，保留本机进度', DENIED:'设备未授权，未同步', PENDING:'有进度待同步',
  COINS_INSUFFICIENT:'金币不足，本次消费未生效', EVENT_CONFLICT:'奖励事件冲突，需家长检查', REVISION_CONFLICT:'版本冲突，进度仍保存在本机',
  REVIEW_REQUIRED:'同步需检查，保留本机进度', LOCAL_SAVE_REVIEW_REQUIRED:'发现旧存档，需家长检查',
  SYNC_DISABLED_PROD:'隔离保护：禁止正式家庭', MIGRATION_NOT_CONFIRMED:'测试家庭尚未建立基线'};

function notify(state) {
  // The retry watcher is a local subscriber, so recovery works even where the
  // host has no DOM event bus (Node harness / Safari private mode).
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
  if (['COINS_INSUFFICIENT','EVENT_CONFLICT','REVIEW_REQUIRED'].includes(state.status)) {
    if (!review) {
      review = document.createElement('div'); review.id = 'r5-sync-review';
      review.style.cssText = 'position:fixed;inset:0;z-index:2147483602;display:grid;place-items:center;background:#102841ed;color:white;padding:24px;font:16px/1.7 system-ui';
      document.body.appendChild(review);
    }
    review.replaceChildren(); const panel = document.createElement('div');panel.style.maxWidth='480px';
    const title = document.createElement('h2');title.textContent=labels[state.status];
    const text=document.createElement('p');text.textContent='本机进度和未确认操作仍保留，已暂停自动重试。' + (state.authoritative_coins != null ? '云端金币：'+state.authoritative_coins+'。':'') + '请先导出待检查记录，或由家长确认后重放完整事件。';
    const backup=button('r5-review-export','导出本机待检查记录',()=>{
      const blob=new Blob([controller.exportPending()],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download='r5-isolated-pending-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    });
    panel.append(title,text,backup);
    if (state.status==='COINS_INSUFFICIENT') panel.append(button('r5-review-retry','重新读取云端并重试',()=>controller.sync({retryBlocked:true})));
    if (state.status==='REVIEW_REQUIRED') {
      const replayable = (controller?.quarantined() || []).filter(q => q.replayable && q.event).map(q => q.event_id);
      if (replayable.length) panel.append(button('r5-review-replay','家长确认后重放完整事件（'+replayable.length+'）',async()=>{
        // REWORK-04: real parent session via the isolated gateway, not a button string.
        const cred = globalThis.__R5_PARENT_CREDENTIALS__;
        const account = cred?.account, password = cred?.password;
        if (!account || !password) { render({status:'PARENT_AUTH_REQUIRED'}); return; }
        const approval = await requestParentApproval({account, password, device: getDevice(),
          familyId: FAMILY_ID, baseUrl: ISOLATED_BASE, fetchImpl: globalThis.fetch});
        if (!approval.ok) { render({status:'PARENT_AUTH_FAILED', error: approval.reason}); return; }
        const r = controller.replayQuarantined(replayable, approval.token);
        if (r.ok) controller.sync({retryBlocked:true});
      }));
    }
    review.append(panel);
  } else if (['SYNCED','RESTORED'].includes(state.status)) {
    review?.remove();
    // REWORK-04: after a failed first join recovered by the retry watcher,
    // remove the stale failure overlay so the game can actually start.
    document.getElementById('r5-join-failed')?.remove();
  }
}

/** Game/online hooks are installed once, even if recovery happens after a failed join. */
function completeStartup() {
  if (startupDone || !controller) return;
  startupDone = true;
  addEventListener('online', () => controller.sync());
  addEventListener('pagehide', () => controller.capture());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) controller.sync(); });
  setInterval(() => { if (!document.hidden) controller.sync(); }, 15000);
}

/** Bounded, pre-registered retry watcher: also covers the FIRST offline join. */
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

/** REWORK-04: snapshot every sync key to a namespaced backup and verify it
 * round-trips before any old-save replacement. Backup never leaves the device. */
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

/** Old-save devices may only continue through a REAL parent decision entry. */
function showOldSaveReview() {
  let box = document.getElementById('r5-old-save-review');
  if (!box) {
    box = document.createElement('div'); box.id = 'r5-old-save-review';
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483603;background:#102841;color:white;padding:32px;font:18px sans-serif';
    document.body.appendChild(box);
  }
  box.replaceChildren();
  const p = document.createElement('p'); p.textContent = '本机已有进度。为保护生产存档，必须家长明确选择；未选择前游戏不启动、旧档不上传。';
  box.append(p,
    button('r5-review-replace','家长授权：仅以隔离测试云档替换本机副本',async()=>{
      // REWORK-04: backup + verify the old local save BEFORE replacing it.
      const backup = backupOldSave(storage);
      if (!backup.ok) { render({status:'ERROR', error:'BACKUP_VERIFY_FAILED'}); return; }
      const decision = confirmWithReview(storage, 'replace-with-cloud');
      parentReplaceApproved = decision.ok; box.remove(); await prepareFamilyPreview();
    }),
    button('r5-review-keep','保留本机旧档并退出隔离测试',()=>{
      confirmWithReview(storage, 'keep-local'); box.remove(); render({status:'LOCAL_SAVE_REVIEW_REQUIRED'});
    }));
}

function isolationReady() {
  try { return globalThis.__R5_ISOLATION__ === true || previewStorage.getItem(ISOLATION_FLAG) === 'true'; }
  catch { return false; }
}

export function scheduleFamilySync() {
  if (!controller?.joined()) return;
  if (!controller.blocked()) render({status:'PENDING'});
  if (!captureQueued) {
    captureQueued = true;
    queueMicrotask(() => { captureQueued = false; try { controller.capture(); } catch { render({status:'ERROR'}); } });
  }
  clearTimeout(timer); timer = setTimeout(() => controller.sync(), 300);
}
export async function prepareFamilyPreview() {
  // REWORK-03: fail closed unless an explicit isolated-test marker exists.
  // docs/index.html DOES call this entry; without the marker it must never
  // create a production-family sync controller or contact the real gateway.
  if (!isolationReady()) { render({status:'SYNC_DISABLED_PROD'}); return false; }
  // REWORK-04: no silent fallback to the real gateway. A test base must be
  // explicitly injected by the isolated host; otherwise fail closed.
  if (!ISOLATED_BASE || String(ISOLATED_BASE).includes('normal-goose')) {
    render({status:'SYNC_DISABLED_PROD', reason:'REAL_GATEWAY_FALLBACK_BLOCKED'}); return false;
  }
  if (needsMigrationConfirm(storage)) {
    const confirmed = confirmIsolatedBaseline(storage, hasOldProgress);
    if (!confirmed.ok) { showOldSaveReview(); return false; }
  }
  const deviceToken = getDevice();
  if (!deviceToken) { location.replace('./bind.html'); return false; }
  controller = createSyncController({storage, deviceToken, expectedFamily: TEST_FAMILY,
    baseUrl: ISOLATED_BASE, verifyApproval: (t) => verifyApproval(t, {device: deviceToken, familyId: FAMILY_ID}),
    onStatus: render, onRestore: () => { try { dispatchEvent(new Event('r5-family-restored')); } catch {} },
    onEvent: (name, detail) => { try { dispatchEvent(new CustomEvent(name, {detail})); } catch {} }});
  installRetryWatcher(); // registered BEFORE join so first offline failure can recover
  const result = await controller.join({confirmReplace: parentReplaceApproved});
  parentReplaceApproved = false;
  if (!['SYNCED','RESTORED'].includes(result?.status)) {
    const box = document.createElement('div');
    box.id = 'r5-join-failed'; // REWORK-04: removable when retry recovers
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483601;background:#102841;color:white;padding:32px;font:18px sans-serif';
    const text = document.createElement('p'); text.textContent = (labels[result?.status] || '无法确认测试家庭云档') + '。未启动游戏，也未上传旧档。';
    const link = document.createElement('a'); link.href = './bind.html'; link.textContent = '返回隔离设备设置'; link.style.color = '#ffe08a';
    box.append(text, link); document.body.appendChild(box); return false;
  }
  completeStartup();
  return true;
}
