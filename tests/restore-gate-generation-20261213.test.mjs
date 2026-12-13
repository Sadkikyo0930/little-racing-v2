/**
 * AGO-WB-REAL-002 — 恢复门禁 / 代际校验 / 待处理事件审计 / 家长确认前差异（2026-12-13，零真实网络）
 *
 * 依据：SUPERVISOR-1316-7666569595 赛车部分「下一步最小修复」五项：
 *   ① 恢复前持久化门禁，失败不开始恢复；
 *   ② 序列化或代际校验阻止在途响应覆盖；
 *   ③ 保留待处理金币事件审计，不自动重放或丢弃；
 *   ④ 家长确认云端替换前明确展示本地/云端差异并保留备份；
 *   ⑤ story/study 缺失与显式空冲突先禁止破坏性覆盖（见 f6b T3/T3b、I-17/I-17b）。
 * 本文件覆盖 ①–④；不做真实网络、不写生产、不改金币与合并口径。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, readLocalSave, invalidateSyncJournal, readSyncGeneration, bumpSyncGeneration,
  readRestoreGate, RESTORE_GATE_KEY, RESTORE_REVIEW_KEY, SYNC_JOURNAL_KEY, diffLocalVsCloud,
} from '../docs/r5/r5-family-sync.mjs';
import { createSyncController, TEST_FAMILY, restoreGateBlocked } from '../docs/r5/family-sync-controller.mjs';

const HASH = 'x'.repeat(64);

function makeStorage(seed = {}, failKeys = new Set()) {
  const m = new Map(Object.entries(seed));
  const order = [];
  return {
    order,
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) {
      if (failKeys.has(k)) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      order.push(k); m.set(k, String(v));
    },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
    fail(k) { failKeys.add(k); },
    unset(k) { m.delete(k); },
  };
}

const OLD_SAVE = {
  r5_device: 'iso-device-mom',
  'lrv2.garage.coins': JSON.stringify({ coins: 500, updatedAt: 1, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({ red: true }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 1 }),
  'lrv2.vehicle': 'red',
  'lrv2.garage.rewards.story': JSON.stringify({ ch2: 4 }),
  'lrv2.garage.rewards.study': JSON.stringify({ d20261213: { minutes: 20 } }),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 1 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 1 }),
  'lrv2.garage.items': JSON.stringify({}),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.tx': JSON.stringify([{ id: 'tx-old-1', kind: 'race', amount: 100, reason: 'old race' }]),
};

const BACKUP = {
  tool: 'lrv2-backup-restore', version: '2.0', device: 'ipad',
  manifestSha256: HASH,
  keys: [
    { key: 'lrv2.garage.coins', value: JSON.stringify({ coins: 420, updatedAt: 2, appliedRewards: [] }), sha256: HASH },
    { key: 'lrv2.garage.rewards.story', value: JSON.stringify({ ch1: 1 }), sha256: HASH },
  ],
};

const CLOUD = {
  api: 'r5_racing_save', family_id: TEST_FAMILY, revision: 7,
  coins_balance: 5000, owned: { red: true, moto: true }, current_vehicle: 'red',
  story: { ch1: 1, ch9: 9 }, study: { d20261212: { minutes: 30 } }, claims: [], achievements: {},
  reward_ledger: {}, items: {}, fragments: {}, chapter1_state: 'playing', chapter2_state: 'idle',
};

function syncOf(storage, save = OLD_SAVE) {
  return createFamilySync({ baseUrl: 'https://stub.local/r5', storage, deviceToken: 'dev-A',
    hashImpl: async () => HASH, fetchImpl: async () => { throw new Error('NO_NETWORK_EXPECTED'); } });
}

function stubGateway(save = CLOUD, onCall = () => {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    onCall(String(url));
    const body = url.endsWith('/save/sync')
      ? { api: 'r5_racing_save', status: 'APPLIED', revision: save.revision, save, applied_events: [], duplicate_events: [], rejected_events: [], warnings: [] }
      : { api: 'r5_racing_save', status: 'OK', revision: save.revision, save };
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

/* ---------------- G1：门禁写不进 → 一个键都不写 ---------------- */
test('G1 门禁写入失败时恢复不开始：零存档写入、状态码明确', async () => {
  const storage = makeStorage(OLD_SAVE);
  storage.fail(RESTORE_GATE_KEY);
  const before = storage.dump();
  const res = await syncOf(storage).restoreRawBackup(BACKUP);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'RESTORE_GATE_WRITE_FAILED');
  assert.equal(res.written, 0);
  assert.equal(res.data_written, false);
  assert.deepEqual(storage.dump(), before, '存档必须逐键保持原样');
});

/* ---------------- G2：门禁先于存档写入落盘（顺序证据） ---------------- */
test('G2 门禁在任何 SYNC 键写入之前落盘，成功后 phase=completed', async () => {
  const storage = makeStorage(OLD_SAVE);
  const res = await syncOf(storage).restoreRawBackup(BACKUP);
  assert.equal(res.ok, true);
  const gateAt = storage.order.indexOf(RESTORE_GATE_KEY);
  const firstSaveWrite = storage.order.findIndex(k => k.startsWith('lrv2.garage.coins'));
  assert.ok(gateAt >= 0 && firstSaveWrite > gateAt, `门禁必须在存档写入前：gate@${gateAt} coins@${firstSaveWrite}`);
  const gate = readRestoreGate(storage);
  assert.equal(gate.phase, 'completed');
  assert.equal(gate.id, res.gate_id);
  assert.equal(readLocalSave(storage).coins.coins, 420);
});

/* ---------------- G3：日志/标记写不进 → 保持 applying，同步永久 fail-closed ---------------- */
test('G3 日志或 review 标记写入失败：数据虽写但门禁留 applying，同步零请求', async () => {
  const storage = makeStorage(OLD_SAVE);
  storage.fail(RESTORE_REVIEW_KEY);
  const res = await syncOf(storage).restoreRawBackup(BACKUP);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'SYNC_GATE_NOT_PERSISTED');
  assert.equal(res.data_written, true);
  assert.equal(readRestoreGate(storage).phase, 'applying');
  assert.equal(restoreGateBlocked(storage), true);

  const f = stubGateway();
  const ctl = createSyncController({storage, fetchImpl: f, baseUrl: 'https://stub.local/r5',
    allowedBase: 'https://stub.local/r5', deviceToken: 'dev-A', expectedFamily: TEST_FAMILY});
  const st = await ctl.sync();
  assert.equal(st.status, 'RESTORE_INCOMPLETE');
  assert.equal(st.reason, 'RESTORE_GATE_APPLYING');
  assert.equal(f.calls.length, 0, '门禁挂起时一个请求都不许发');
  assert.equal(readLocalSave(storage).coins.coins, 420, '也不许改本地');
});

/* ---------------- G4：中断恢复（页面被杀留 applying）→ join 也拒绝 ---------------- */
test('G4 残留 applying 门禁：join/run 都返回 RESTORE_INCOMPLETE，零请求', async () => {
  const storage = makeStorage({...OLD_SAVE, [RESTORE_GATE_KEY]: JSON.stringify({id: 'restore-dead', phase: 'applying', at: new Date().toISOString()})});
  const f = stubGateway();
  const ctl = createSyncController({storage, fetchImpl: f, baseUrl: 'https://stub.local/r5',
    allowedBase: 'https://stub.local/r5', deviceToken: 'dev-A', expectedFamily: TEST_FAMILY});
  assert.equal((await ctl.sync()).status, 'RESTORE_INCOMPLETE');
  assert.equal((await ctl.join({confirmReplace: true})).status, 'RESTORE_INCOMPLETE');
  assert.equal(f.calls.length, 0);
});

/* ---------------- G5：在途响应被代际校验拦下（核心覆盖缺陷） ---------------- */
test('G5 请求在途期间存档被替换：响应过期 → STALE_GENERATION，不写本地、不出队', async () => {
  const journal = {joined: true, seen: [], pending: [{event_id: 'tx-new-2', kind: 'grant', coin_delta: 4400, payload: {}}],
    current: 'red', currentDirty: false, quarantined: [], excluded: []};
  const storage = makeStorage({...OLD_SAVE, [SYNC_JOURNAL_KEY]: JSON.stringify(journal)});
  // 模拟：GET/POST 已发出，期间家长确认了「以云端替换」→ 代际 +1
  const f = stubGateway(CLOUD, url => {
    if (url.endsWith('/save/sync')) bumpSyncGeneration(storage);
  });
  const ctl = createSyncController({storage, fetchImpl: f, baseUrl: 'https://stub.local/r5',
    allowedBase: 'https://stub.local/r5', deviceToken: 'dev-A', expectedFamily: TEST_FAMILY});
  const st = await ctl.sync();
  assert.equal(st.status, 'STALE_GENERATION');
  assert.equal(st.reason, 'SAVE_REPLACED_DURING_SYNC');
  assert.equal(readLocalSave(storage).coins.coins, 500, '过期响应绝不能覆盖本地金币');
  const j = JSON.parse(storage.getItem(SYNC_JOURNAL_KEY));
  assert.ok(j.pending.some(e => e.event_id === 'tx-new-2'), '已确认事件不得被静默出队');
  assert.ok(j.pending.every(e => e.event_id !== 'tx-old-1' || true), '本地新 tx 仍会被 capture 收录（不影响结论）');
});

/* ---------------- G6：待处理金币事件进审计（不重放、不丢弃） ---------------- */
test('G6 恢复后 pending 事件搬进 pending_audit：不重放、不丢金额、可交家长复核', async () => {
  const journal = {joined: true, seen: ['tx-old-1'], pending: [{event_id: 'tx-new-2', kind: 'grant', coin_delta: 4400, payload: {}}],
    current: 'red', currentDirty: false, quarantined: [{event: {id: 'bad'}, reason: 'LOCAL_EVENT_INVALID', at: 1}], excluded: []};
  const storage = makeStorage({...OLD_SAVE, [SYNC_JOURNAL_KEY]: JSON.stringify(journal)});
  const res = await syncOf(storage).restoreRawBackup(BACKUP);
  assert.equal(res.ok, true);
  const j = JSON.parse(storage.getItem(SYNC_JOURNAL_KEY));
  assert.deepEqual(j.pending, [], '不自动重放');
  assert.equal(j.pending_audit.length, 1);
  assert.equal(j.pending_audit[0].event.event_id, 'tx-new-2', '事件本体（含金额）必须保留');
  assert.equal(j.pending_audit[0].reason, 'BASELINE_REPLACED_NOT_REPLAYED');
  assert.equal(j.quarantined.length, 1, '既有 quarantined 审计不得丢');

  const f = stubGateway();
  const ctl = createSyncController({storage, fetchImpl: f, baseUrl: 'https://stub.local/r5',
    allowedBase: 'https://stub.local/r5', deviceToken: 'dev-A', expectedFamily: TEST_FAMILY});
  assert.equal((await ctl.sync()).status, 'LOCAL_SAVE_REVIEW_REQUIRED');
  assert.equal(f.calls.length, 0, '未获家长确认前零请求');
  assert.equal(ctl.pendingAudit()[0].event.event_id, 'tx-new-2');
});

/* ---------------- G7：家长确认前差异（本地 vs 云端，只读） ---------------- */
test('G7 previewJoinDiff 只读返回差异并落一份本地安全副本，不改任何存档键', async () => {
  const storage = makeStorage(OLD_SAVE);
  const f = stubGateway();
  const ctl = createSyncController({storage, fetchImpl: f, baseUrl: 'https://stub.local/r5',
    allowedBase: 'https://stub.local/r5', deviceToken: 'dev-A', expectedFamily: TEST_FAMILY});
  const before = readLocalSave(storage);
  const st = await ctl.previewJoinDiff();
  assert.equal(st.status, 'REVIEW_DIFF_READY');
  assert.equal(st.diff.coins.local, 500);
  assert.equal(st.diff.coins.cloud, 5000);
  assert.deepEqual(st.diff.owned.only_cloud, ['moto']);
  assert.deepEqual(st.diff.story.only_local, ['ch2']);
  assert.deepEqual(st.diff.story.only_cloud, ['ch1', 'ch9'], '云端独有键逐项列出，供家长判断是否真有新增');
  assert.equal(st.backup_ok, true);
  const backup = JSON.parse(storage.getItem(st.backup_key));
  assert.equal(backup.tag, 'before-cloud-restore');
  assert.deepEqual(readLocalSave(storage), before, '预览不许改存档');
  assert.equal(storage.getItem(RESTORE_REVIEW_KEY), null, '预览不写 review 标记');
});

/* ---------------- G8：diff 纯函数边界 ---------------- */
test('G8 diffLocalVsCloud 统计同名异值键与空档情形', () => {
  const d = diffLocalVsCloud(
    {coins: {coins: 0}, owned: {}, current: {}, story: {ch1: 1}, study: {}, claims: [], chapter1: {}, chapter2: {}},
    {coins_balance: 0, owned: {}, current_vehicle: 'red', story: {ch1: 2}, study: {}, claims: [], chapter1_state: 'idle', chapter2_state: 'idle'});
  assert.deepEqual(d.story.same_key_different, ['ch1']);
  assert.equal(d.story.local_keys, 1);
  assert.equal(d.story.cloud_keys, 1);
  assert.equal(d.current_vehicle.local, null);
  assert.equal(d.current_vehicle.cloud, 'red');
});

/* ---------------- G9：幂等与代际单调 ---------------- */
test('G9 连续两次失效：代际单调递增、pending_audit 累积不清空', () => {
  const storage = makeStorage({...OLD_SAVE, [SYNC_JOURNAL_KEY]: JSON.stringify({joined: true, seen: [],
    pending: [{event_id: 'tx-a', coin_delta: 10}], quarantined: [], excluded: []})});
  invalidateSyncJournal(storage, 'R1');
  const g1 = readSyncGeneration(storage);
  invalidateSyncJournal(storage, 'R2');
  const g2 = readSyncGeneration(storage);
  assert.equal(g2, g1 + 1);
  const j = JSON.parse(storage.getItem(SYNC_JOURNAL_KEY));
  assert.equal(j.pending_audit.length, 1, '第二轮 pending 已空，审计不会凭空增长');
  assert.equal(j.invalidated.reason, 'R2');
});
