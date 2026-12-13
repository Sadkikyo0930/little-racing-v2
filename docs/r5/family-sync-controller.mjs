import {createFamilySync, readLocalSave, writeLocalSave, eventsFromTxDetailed, buildPatch,
  missingAuthoritativeFields, inspectSave, classifyTx, TX_SKIP_REASONS, SYNC_KEYS, QUEUE_KEY,
  RESTORE_REVIEW_KEY, RESTORE_GATE_KEY, readRestoreGate, readSyncGeneration, diffLocalVsCloud,
  beginRestoreGate, finishRestoreGate, assessRestoreGate} from './r5-family-sync.mjs';
import {retainRejected, replayRejected, bridgeCloudCoins} from './sync-retry.mjs';

// The production family's ID is not a test fixture. Tests must inject the isolated family.
export const PRODUCTION_FAMILY = 'little-growth-family-001';
export const TEST_FAMILY = 'r5-selftest-family';
export const JOURNAL = 'lrv2.sync.journal.v1';
const parse = (s, fallback) => { try { return JSON.parse(s) ?? fallback; } catch { return fallback; } };
const copy = x => JSON.parse(JSON.stringify(x));
/**
 * REVIEW-RG（RF-F2）：旧版把「生日车事件按设计不上送」当成 LOCAL_EVENT_INVALID 入 quarantined
 * 并置 blocked=REVIEW_REQUIRED，于是一台设备只要出现过一条合法排除记录，整机同步永久卡住。
 * 这里把历史 journal 里的这类记录一次性归位到 excluded（保留原始 tx 供审计），
 * 只有「真正的脏 tx」才继续留在 quarantined 等家长检查。
 */
function normalizeExcluded(journal) {
  if (!journal || !Array.isArray(journal.quarantined) || !journal.quarantined.length) return false;
  const keep = [], moved = [];
  for (const q of journal.quarantined) {
    if (q && q.reason === 'LOCAL_EVENT_INVALID' && classifyTx(q.event).outcome === 'birthday_excluded') {
      moved.push({event: q.event, reason: TX_SKIP_REASONS.BIRTHDAY_EXCLUDED, at: q.at || Date.now()});
      continue;
    }
    keep.push(q);
  }
  if (!moved.length) return false;
  journal.quarantined = keep;
  journal.excluded = [...(journal.excluded || []), ...moved];
  if (!keep.length && journal.blocked === 'REVIEW_REQUIRED') delete journal.blocked;
  return true;
}

const memory = initial => {
  const m = new Map(Object.entries(initial));
  return {getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,String(v)), removeItem: k => m.delete(k)};
};
export function hasOldProgress(storage) {
  const l = readLocalSave(storage);
  return Number(l.coins.coins || 0) !== 0 || l.tx.length > 0 || Object.keys(l.owned).length > 0 ||
    l.claims.length > 0 || Object.keys(l.achievements).length > 0 || Object.keys(l.rewardLedger).length > 0 ||
    Object.keys(l.items).length > 0 || Object.keys(l.fragments).length > 0 ||
    Object.keys(l.story).length > 0 || Object.keys(l.study).length > 0 ||
    [l.chapter1.state, l.chapter2.state].some(s => s && s !== 'idle') ||
    !!storage.getItem('lrv2.vehicle') || !!storage.getItem('lrv2.driverSkin');
}

/* SUPERVISOR-1316：门禁与代际检查点。
 *  - 门禁 phase=applying 表示「恢复已开始但没走完」（含页面被杀、日志写入失败）：
 *    此时任何同步都可能把半恢复的存档继续推上去，一律 fail-closed。
 *  - 代际不一致表示「本次请求发出后，存档被整体替换过」：响应再合法也已过期，
 *    绝不能拿它 writeLocalSave 覆盖刚恢复的存档。 */
export function restoreGateBlocked(storage) {
  const gate = readRestoreGate(storage);
  return Boolean(gate && gate.phase === 'applying');
}

// The supplied SDK handles the protocol and retry. This adapter provides durable
// observation and a frozen storage snapshot so an in-flight response cannot erase
// newer gameplay. No migration, backup upload or production-family write exists here.
export function createSyncController({storage, fetchImpl = globalThis.fetch.bind(globalThis),
  baseUrl, allowedBase, deviceToken, expectedFamily = PRODUCTION_FAMILY, onStatus = () => {}, onRestore = () => {},
  onEvent = () => {}, verifyApproval}) {
  let journal = parse(storage.getItem(JOURNAL), {joined: false, seen: [], pending: [], current: 'red', currentDirty: false});
  journal.quarantined ||= [];
  journal.excluded ||= [];
  if (normalizeExcluded(journal)) storage.setItem(JOURNAL, JSON.stringify(journal));
  let flight, rerun = false, lastStatus;
  const persist = () => storage.setItem(JOURNAL, JSON.stringify(journal));
  // REWORK-03: never join/sync a production family from this isolated candidate.
  const productionBlocked = () => expectedFamily === PRODUCTION_FAMILY;
  const emit = (name, detail) => {
    storage.setItem('lrv2.sync.last-event', JSON.stringify({name, detail, at: Date.now()}));
    onEvent(name, detail);
  };
  const state = (status, extra = {}) => {
    lastStatus = {status, synced: status === 'SYNCED', ...extra};
    storage.setItem('lrv2.sync.state', JSON.stringify(lastStatus)); onStatus(lastStatus); return lastStatus;
  };
  async function guardedFetch(url, init) {
    // REWORK-05: credentials may NEVER be sent to an arbitrary URL. Only the
    // explicitly allowlisted isolated gateway base is accepted.
    const allow = allowedBase || baseUrl;
    if (!allow || String(url).replace(/\/$/, '') !== String(allow).replace(/\/$/, '') &&
        !String(url).startsWith(String(allow).replace(/\/$/, '') + '/'))
      throw new Error('CREDENTIAL_TARGET_NOT_ALLOWLISTED');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetchImpl(url, {...init, signal: ctrl.signal});
      const text = await res.text();
      let body; try { body = JSON.parse(text); } catch { throw new Error('BAD_RESPONSE'); }
      if (!res.ok) { const error = new Error(body.error || `HTTP_${res.status}`); error.status = res.status; throw error; }
      if (body.status === 'OK' || body.save) {
        if (body.api !== 'r5_racing_save' || body.save?.family_id !== expectedFamily) throw new Error('ISOLATION_FAMILY_DENIED');
        if (!Number.isSafeInteger(Number(body.save.coins_balance)) || Number(body.save.coins_balance) < 0) throw new Error('INVALID_CLOUD_BALANCE');
      }
      return {ok: true, status: res.status, text: async () => text};
    } finally { clearTimeout(timer); }
  }
  // REWORK-04: no silent fallback to the real gateway. The isolated candidate
  // must be given an explicit test base and must never target the production
  // family. Production defaults are blocked below by productionBlocked().
  const REAL_GATEWAY = 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5';
  const gatewayBlocked = () => expectedFamily === TEST_FAMILY &&
    (!baseUrl || String(baseUrl).includes('normal-goose'));
  const base = gatewayBlocked() ? '' : (baseUrl || REAL_GATEWAY);
  async function getCloud() {
    if (!deviceToken) throw new Error('R5_DEVICE_REQUIRED');
    return JSON.parse(await (await guardedFetch(base + '/v1/racing/save/get', {
      method: 'POST', headers: {'content-type': 'application/json', 'x-r5-device': deviceToken}, body: '{}',
    })).text());
  }
  function capture() {
    if (!journal.joined) return;
    const local = readLocalSave(storage), seen = new Set(journal.seen);
    for (const tx of local.tx) {
      if (seen.has(tx.id)) continue;
      seen.add(tx.id);
      // REVIEW-RG（RF-F2）：合法排除（生日车相关，按设计永不上送）与真无效必须分开处置。
      const detail = eventsFromTxDetailed([{...tx, id: tx.syncEventId || tx.id}]);
      if (!detail.events.length) {
        const skip = detail.skipped[0] || {outcome: 'invalid', reason: TX_SKIP_REASONS.INVALID_TX_ID};
        if (skip.outcome === 'birthday_excluded') {
          journal.excluded.push({event: copy(tx), reason: skip.reason, at: Date.now()});
        } else {
          journal.quarantined.push({event: copy(tx), reason: skip.reason || 'LOCAL_EVENT_INVALID', at: Date.now()});
          journal.blocked = 'REVIEW_REQUIRED';
        }
        continue;
      }
      for (const event of detail.events) if (!journal.pending.some(e => e.event_id === event.event_id)) journal.pending.push(event);
    }
    journal.seen = [...seen];
    const current = local.current.vehicle || 'red';
    if (current !== journal.current) { journal.current = current; journal.currentDirty = true; }
    persist();
  }
  async function join({confirmReplace = false} = {}) {
    if (productionBlocked()) return state('SYNC_DISABLED_PROD', {family: expectedFamily});
    if (gatewayBlocked()) return state('SYNC_DISABLED_PROD', {reason: 'REAL_GATEWAY_FALLBACK_BLOCKED'});
    if (restoreGateBlocked(storage)) return state('RESTORE_INCOMPLETE',
      {reason: 'RESTORE_GATE_APPLYING', gate: readRestoreGate(storage), gate_assessment: assessRestoreGate(storage)});
    const genAtStart = readSyncGeneration(storage);
    // 恢复旧档 / 重置之后：日志已置「未接入」，接入前必须家长显式确认，
    // 否则下一次同步会拿云端存档静默覆盖刚恢复的旧档（见 invalidateSyncJournal 段）。
    const reviewRaw = storage.getItem(RESTORE_REVIEW_KEY);
    if (reviewRaw && !confirmReplace) return state('LOCAL_SAVE_REVIEW_REQUIRED',
      {reason: 'LOCAL_BACKUP_RESTORED', restore_review: parse(reviewRaw, null)});
    // confirmReplace 时同样要真的重新走一次 GET→写入（不能因为内存里 journal.joined 还是 true 就跳过），
    // 否则「确认」只是把标记清掉、恢复结果仍被旧基线绕过。
    if (journal.joined && !reviewRaw) return sync();
    if (hasOldProgress(storage) && !confirmReplace) return state('LOCAL_SAVE_REVIEW_REQUIRED');
    try {
      const cloud = await getCloud();
      if (cloud.status !== 'OK' || !cloud.save) return state(cloud.status || 'ERROR');
      // F6b：云端存档缺关键权威字段时拒绝恢复（不写本地、不报 RESTORED），避免「缺字段=空」抹掉旧档。
      const joinCheck = inspectSave(cloud.save);
      if (joinCheck.missing.length || joinCheck.invalid.length) {
        return state(joinCheck.invalid.length ? 'SAVE_INVALID_AUTHORITATIVE' : 'SAVE_INCOMPLETE_AUTHORITATIVE',
          {missing_authoritative: joinCheck.missing, invalid_authoritative: joinCheck.invalid, phase: 'join'});
      }
      // 在途请求可能在家长点「替换」之后才回来：写任何本地键之前必须确认代际没变、门禁没挂。
      // 注意：confirmReplace 是唯一被授权清除 review 标记的路径，因此这里只比对代际与门禁，
      // 不再看 review 标记（否则家长确认永远走不通）。
      if (readSyncGeneration(storage) !== genAtStart || restoreGateBlocked(storage))
        return state('STALE_GENERATION', {reason: 'SAVE_REPLACED_AFTER_REQUEST', phase: 'join'});
      // Local immutable safety copy precedes any restore. It never goes to cloud.
      storage.setItem('lrv2.garage.backup.cloud-restore.' + Date.now(), JSON.stringify({at:Date.now(),tag:'before-cloud-restore',keys:Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]))}));
      const before = Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]));
      try {
        writeLocalSave(storage, cloud.save);
        bridgeCloudCoins(storage, cloud.save, emit);
        storage.setItem('lrv2.garage.meta', JSON.stringify({version:4,createdAt:Date.now(),migratedAt:Date.now()}));
        // SDK intentionally preserves .tx; history belongs to the old device,
        // and must never be replayed into the new baseline.
        // SUPERVISOR-1316 第 3 项：待处理金币事件不重放、不丢弃 —— 搬进 pending_audit 留审计。
        const carried = copy(journal.pending).map(e => ({event: e, reason: 'BASELINE_REPLACED_NOT_REPLAYED', at: Date.now()}));
        journal = {joined: true, seen: readLocalSave(storage).tx.map(t => t.id), pending: [],
          current: cloud.save.current_vehicle || 'red', currentDirty: false,
          quarantined: copy(journal.quarantined), excluded: copy(journal.excluded || []),
          pending_audit: [...(journal.pending_audit || []), ...carried].slice(-200)};
        persist();
        // 只有真正以云端为基线重建成功后才撤销 review 标记（失败路径保持 fail-closed）
        storage.removeItem(RESTORE_REVIEW_KEY);
      } catch (error) {
        for (const [k,v] of Object.entries(before)) v == null ? storage.removeItem(k) : storage.setItem(k,v);
        throw error;
      }
      onRestore(); return state('RESTORED', {revision: cloud.save.revision});
    } catch (error) { return state('ERROR', {error: error.message}); }
  }
  async function run(retryBlocked = false) {
    if (productionBlocked()) return state('SYNC_DISABLED_PROD', {family: expectedFamily});
    if (gatewayBlocked()) return state('SYNC_DISABLED_PROD', {reason: 'REAL_GATEWAY_FALLBACK_BLOCKED'});
    if (restoreGateBlocked(storage)) return state('RESTORE_INCOMPLETE',
      {reason: 'RESTORE_GATE_APPLYING', gate: readRestoreGate(storage), gate_assessment: assessRestoreGate(storage)});
    // review 标记优先于一切同步动作：恢复/重置之后未获家长确认前，零请求、零写入。
    const reviewRaw = storage.getItem(RESTORE_REVIEW_KEY);
    if (reviewRaw) return state('LOCAL_SAVE_REVIEW_REQUIRED',
      {reason: 'LOCAL_BACKUP_RESTORED', restore_review: parse(reviewRaw, null)});
    if (!journal.joined) return join();
    if (journal.blocked && (!retryBlocked || ['REVIEW_REQUIRED','EVENT_CONFLICT'].includes(journal.blocked))) return state(journal.blocked, {queued:journal.pending.length, authoritative_coins:journal.authoritativeCoins});
    // Serialize one browser's calls, including periodic refresh and reconnect.
    for (let batch = 0; batch < 20; batch++) {
      capture();
      if (journal.blocked === 'REVIEW_REQUIRED') return state('REVIEW_REQUIRED', {quarantined:journal.quarantined.length});
      const genAtStart = readSyncGeneration(storage);
      const frozen = Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]));
      const pending = copy(journal.pending);
      const frozenCurrentDirty = journal.currentDirty;
      const snapshot = memory({...frozen, 'lrv2.garage.tx': '[]', [QUEUE_KEY]: JSON.stringify({events: pending})});
      let response;
      const api = createFamilySync({storage: snapshot, deviceToken, baseUrl: base,
        fetchImpl: async (url, init) => {
          if (url.endsWith('/save/sync')) {
            const body = JSON.parse(init.body);
            if (!frozenCurrentDirty) delete body.patch.current_vehicle;
            init = {...init, body: JSON.stringify(body)};
          }
          const res = await guardedFetch(url, init);
          const text = await res.text();
          if (url.endsWith('/save/sync')) response = JSON.parse(text);
          return {ok: res.ok, status: res.status, text: async () => text};
        }});
      state('SYNCING');
      const result = await api.sync();
      const rejected = (response?.rejected_events || []).filter(r => r.reason !== 'DUPLICATE_EVENT_ID_IN_REQUEST');
      if (rejected.length) {
        // REWORK-03: the controller itself uses retainRejected, keeping the FULL
        // event so a parent-approved replay can really re-submit it.
        const kept = retainRejected(journal, rejected);
        journal.quarantined = kept.quarantined;
        journal.pending = kept.pending;
        journal.blocked = 'REVIEW_REQUIRED'; persist();
      }
      if (response?.status !== 'APPLIED' || !response?.save) {
        if (['COINS_INSUFFICIENT','EVENT_CONFLICT','DENIED'].includes(result.status)) journal.blocked = result.status;
        journal.authoritativeCoins = response?.save?.coins_balance ?? journal.authoritativeCoins;
        persist();
        return state(journal.blocked || (result.status === 'OFFLINE' && result.http ? 'ERROR' : result.status), {
          error:result.error, queued:journal.pending.length, quarantined:journal.quarantined.length,
          authoritative_coins:journal.authoritativeCoins, rejected_events:rejected,
          existing_event_conflicts:response?.existing_event_conflicts || 0});
      }
      // REVIEW-F: applied_events/duplicate_events may be id strings or {event_id} objects.
      // Normalise to ids; keep all 09D safety guards (productionBlocked/gatewayBlocked/allowedBase/sync-retry).
      const confirmedIds = (arr) => (Array.isArray(arr) ? arr : [])
        .map(x => (typeof x === 'string' ? x : (x && typeof x === 'object' ? x.event_id : '')))
        .filter(x => typeof x === 'string' && x.length > 0);
      const confirmed = new Set([...confirmedIds(response.applied_events), ...confirmedIds(response.duplicate_events)]);
      /* CLOSEOUT-20261210：事件出队与存档写入的先后关系
       *   1) 先判 response.save 是否「完整 + 类型合法」。不可用 → 立即返回，**不出队**，
       *      队列保留原事件（event_id 幂等，下轮重发不会被重复入账），本地存档不动；
       *   2) 通过校验后才出队 → 再写本地。因此任何「部分响应 / 脏值响应」都不会
       *      出现「事件已被清掉但存档没落地」；
       *   3) 本地写入失败时回滚全部 SYNC_KEYS 并报 ERROR（此时事件已出队，但服务端已确认入账，
       *      权威余额会随下一次 GET 回读，不会丢钱）。 */
      const saveCheck = inspectSave(response.save);
      if (!saveCheck.ok) {
        journal.blocked = saveCheck.invalid.length ? 'SAVE_INVALID_AUTHORITATIVE' : 'SAVE_INCOMPLETE_AUTHORITATIVE';
        persist();
        return state(journal.blocked, {missing_authoritative: saveCheck.missing,
          invalid_authoritative: saveCheck.invalid, queued: journal.pending.length,
          reason: 'PARTIAL_OR_INVALID_AUTHORITATIVE_SAVE'});
      }
      /* 代际检查点（在途响应拦截）：GET/POST 期间存档被整体替换 → 本次响应已过期。
       * 不写本地、不出队、不重置日志（日志以存储中的新日志为准），只如实报 STALE_GENERATION；
       * 服务端已入账的事件仍留在队列里，靠 event_id 幂等重发，不会丢钱也不会重复加钱。 */
      if (readSyncGeneration(storage) !== genAtStart || restoreGateBlocked(storage) ||
          storage.getItem(RESTORE_REVIEW_KEY)) {
        journal = parse(storage.getItem(JOURNAL), {joined: false, seen: [], pending: [], current: 'red', currentDirty: false});
        journal.quarantined ||= []; journal.excluded ||= [];
        return state('STALE_GENERATION', {reason: 'SAVE_REPLACED_DURING_SYNC', queued: (journal.pending || []).length});
      }
      capture();
      journal.pending = journal.pending.filter(e => !confirmed.has(e.event_id)); persist();
      if (rejected.length || (response.warnings || []).length) {
        journal.blocked = 'REVIEW_REQUIRED'; persist();
        return state('REVIEW_REQUIRED', {rejected_events: response.rejected_events, warnings: response.warnings});
      }
      const changed = SYNC_KEYS.some(k => storage.getItem(k) !== frozen[k]);
      if (changed || journal.pending.length) continue;
      const before = Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]));
      try {
        writeLocalSave(storage, response.save);
        // REWORK-03: cloud authoritative coins are actually bridged into the
        // local game key by the controller, not only by a test helper.
        const bridged = bridgeCloudCoins(storage, response.save, emit);
        journal.coinBridge = {at: Date.now(), ok: bridged.ok, coins: bridged.coins ?? null};
        journal.current = readLocalSave(storage).current.vehicle || 'red'; journal.currentDirty = false; delete journal.blocked; delete journal.authoritativeCoins; persist();
      } catch (error) {
        for (const [k,v] of Object.entries(before)) v == null ? storage.removeItem(k) : storage.setItem(k,v);
        return state('ERROR', {error: 'LOCAL_RESTORE_FAILED'});
      }
      onRestore();
      // F6b：写回后若仍缺关键权威字段，沿用客户端判定，不把本次结果报成 SYNCED。
      if (result.status !== 'SYNCED') return state('SAVE_INCOMPLETE_AUTHORITATIVE', {
        missing_authoritative: result.missing_authoritative || [],
        invalid_authoritative: result.invalid_authoritative || [], revision: result.revision, queued: 0});
      return state('SYNCED', {revision: result.revision, queued: 0});
    }
    return state('PENDING', {queued: journal.pending.length});
  }
  function sync({retryBlocked = false} = {}) {
    if (flight) { rerun = true; return flight; }
    flight = run(retryBlocked).catch(error => state('ERROR', {error: error.message})).finally(() => {
      flight = null;
      if (rerun) { rerun = false; queueMicrotask(() => sync()); }
    });
    return flight;
  }
  /** 家长确认前的差异预览：只读 GET + 只写一份本地安全副本，绝不改 SYNC_KEYS */
  async function previewJoinDiff() {
    if (productionBlocked()) return state('SYNC_DISABLED_PROD', {family: expectedFamily});
    if (gatewayBlocked()) return state('SYNC_DISABLED_PROD', {reason: 'REAL_GATEWAY_FALLBACK_BLOCKED'});
    const backupKey = 'lrv2.garage.backup.cloud-restore.' + Date.now();
    try {
      const cloud = await getCloud();
      if (cloud.status !== 'OK' || !cloud.save) return state(cloud.status || 'ERROR');
      const check = inspectSave(cloud.save);
      const raw = JSON.stringify({at: Date.now(), tag: 'before-cloud-restore', keys: Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]))});
      let backupOk = true;
      try { storage.setItem(backupKey, raw); backupOk = storage.getItem(backupKey) === raw; }
      catch (_) { backupOk = false; }
      return {...state('REVIEW_DIFF_READY', {revision: cloud.save.revision}),
        diff: diffLocalVsCloud(readLocalSave(storage), cloud.save),
        backup_key: backupOk ? backupKey : null, backup_ok: backupOk,
        cloud_complete: check.ok, missing_authoritative: check.missing, invalid_authoritative: check.invalid};
    } catch (error) { return state('ERROR', {error: error.message}); }
  }
  return {join, sync, previewJoinDiff, capture, getState: () => lastStatus, joined: () => journal.joined,
    blocked: () => journal.blocked || null, pending: () => copy(journal.pending), quarantined: () => copy(journal.quarantined),
    excluded: () => copy(journal.excluded || []), pendingAudit: () => copy(journal.pending_audit || []),
    replayQuarantined(eventIds, approval) {
      // REWORK-04: real parent-session token required; a bare button string is
      // rejected by replayRejected once a verifier is supplied.
      const result = replayRejected(journal, eventIds, approval, verifyApproval);
      if (!result.ok) return result;
      journal = result.journal; persist(); state('PENDING', {queued: journal.pending.length});
      emit('r5-sync-replay', {eventIds: [...eventIds], account: approval?.account || null});
      return result;
    },
    queueEvent(event) { if (!journal.joined) throw new Error('RESTORE_REQUIRED'); journal.pending.push(copy(event)); persist(); state('PENDING'); },
    exportPending: () => JSON.stringify({journal, raw:Object.fromEntries(SYNC_KEYS.map(k => [k,storage.getItem(k)]))},null,2)};
}
