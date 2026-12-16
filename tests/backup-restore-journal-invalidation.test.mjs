/**
 * AGO-WB-REAL-002 — 存档整体替换（恢复旧档 / 重置）后的同步基线失效（2026-12-13，零真实网络）
 *
 * 缺陷（隔离实测，非推测）：旧实现 `restoreRawBackup` 只写 SYNC_KEYS，**不碰同步日志**。
 * 于是恢复旧档之后：
 *   ① 下一轮 sync() 以「已接入」的旧基线继续，恢复前的 pending 事件照样上传；
 *   ② 云端存档随后覆盖恢复结果，state 仍报 SYNCED（实测本机 500 → 5000，无任何提示）。
 * 修法（fail-closed，不改金币/权益/合并口径/1800 秒/80% 闸门）：
 *   `invalidateSyncJournal()` 把日志置 joined:false, seen:[], pending:[]（保留 quarantined/excluded 审计），
 *   并置 RESTORE_REVIEW_KEY；controller 的 join()/run() 见到该标记即零请求返回
 *   LOCAL_SAVE_REVIEW_REQUIRED，只有 join({confirmReplace:true}) 真正以云端重建基线成功后才撤销。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, invalidateSyncJournal, SYNC_JOURNAL_KEY, RESTORE_REVIEW_KEY,
} from '../docs/r5/r5-family-sync.mjs';
import { createSyncController, TEST_FAMILY } from '../docs/r5/family-sync-controller.mjs';

function makeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
  };
}

const OLD_SAVE = {
  'r5_device': 'iso-device-mom',
  'lrv2.garage.coins': JSON.stringify({ coins: 500, updatedAt: 1, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({ red: true }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 1 }),
  'lrv2.vehicle': 'red',
  'lrv2.garage.rewards.story': JSON.stringify({ ch1: 1 }),
  'lrv2.garage.rewards.study': JSON.stringify({}),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 1 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 1 }),
  'lrv2.garage.items': JSON.stringify({}),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.tx': JSON.stringify([{ id: 'tx-old-1', kind: 'race', amount: 100, reason: 'old race' }]),
};

const CLOUD = {
  api: 'r5_racing_save', family_id: TEST_FAMILY, revision: 7,
  coins_balance: 5000, owned: { red: true }, current_vehicle: 'red',
  story: { ch1: 1 }, study: {}, claims: [], achievements: {}, reward_ledger: {},
  items: {}, fragments: {}, chapter1_state: 'playing', chapter2_state: 'idle',
};

function stubGateway(save = CLOUD) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    let sent = [];
    try { sent = (JSON.parse((init && init.body) || '{}').events || []).map(e => e.event_id); } catch (_) {}
    const isGet = String(url).includes('/save/get');
    const body = isGet
      ? { status: 'OK', api: 'r5_racing_save', save }
      : { status: 'APPLIED', api: 'r5_racing_save', save, applied_events: sent, duplicate_events: [] };
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  return { fetchImpl, calls };
}

/** 造一台「已经接入过、且备份之后又玩了一段时间」的设备 */
async function deviceAfterRestore() {
  const st = makeStorage(OLD_SAVE);
  const exportSync = createFamilySync({ storage: st, fetchImpl: async () => { throw new Error('OFF'); }, deviceToken: 'iso-device-mom' });
  const backup = await exportSync.exportRawBackup('mom');
  // 备份之后的新进度 + 已接入的同步日志（seen 含新旧两条 tx，pending 里压着一条 +4400）
  st.setItem('lrv2.garage.coins', JSON.stringify({ coins: 5000, updatedAt: 9, appliedRewards: [] }));
  st.setItem('lrv2.garage.tx', JSON.stringify([
    { id: 'tx-old-1', kind: 'race', amount: 100, reason: 'old race' },
    { id: 'tx-new-2', kind: 'race', amount: 4400, reason: 'new race' },
  ]));
  st.setItem(SYNC_JOURNAL_KEY, JSON.stringify({
    joined: true, seen: ['tx-old-1', 'tx-new-2'], pending: [{ event_id: 'tx-new-2' }],
    current: 'red', currentDirty: false,
    quarantined: [{ event: { id: 'bad-1' }, reason: 'LOCAL_EVENT_INVALID', at: 1 }],
    excluded: [{ event: { id: 'bday-1' }, reason: 'BIRTHDAY_EXCLUDED', at: 2 }],
  }));
  return { st, backup, exportSync };
}

test('J1 恢复旧档成功 → 同步日志置未接入，审计记录保留', async () => {
  const { st, backup, exportSync } = await deviceAfterRestore();
  const res = await exportSync.restoreRawBackup(backup);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.journal_invalidated, true);
  const j = JSON.parse(st.getItem(SYNC_JOURNAL_KEY));
  assert.equal(j.joined, false, '恢复后不得再声称已接入');
  assert.deepEqual(j.seen, [], 'seen 必须清空（否则旧档里未上送的 tx 永不上送）');
  assert.deepEqual(j.pending, [], 'pending 必须清空（回滚掉的进度不得继续上传）');
  assert.equal(j.quarantined.length, 1, '脏 tx 审计记录必须保留');
  assert.equal(j.excluded.length, 1, '生日车排除记录必须保留');
  assert.equal(j.invalidated.reason, 'LOCAL_BACKUP_RESTORED');
  assert.ok(st.getItem(RESTORE_REVIEW_KEY), '必须留下待家长复核标记');
});

test('J2 恢复后直接 sync → 零请求 + 不写本地（旧实现会悄悄变回 5000 并报 SYNCED）', async () => {
  const { st, backup, exportSync } = await deviceAfterRestore();
  const gw = stubGateway();
  const ctl = createSyncController({ storage: st, fetchImpl: gw.fetchImpl,
    baseUrl: 'http://127.0.0.1:9/r5', deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
  await exportSync.restoreRawBackup(backup);
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 500, '恢复后本机应为旧档金币');

  const state = await ctl.sync();
  assert.equal(state.status, 'LOCAL_SAVE_REVIEW_REQUIRED', JSON.stringify(state));
  assert.equal(state.reason, 'LOCAL_BACKUP_RESTORED');
  assert.equal(gw.calls.length, 0, '未确认前必须零请求（不得读云端、不得上传回滚前的事件）');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 500, '恢复结果不得被云端静默覆盖');
});

test('J3 恢复后家长确认（confirmReplace）→ 真正以云端重建基线，标记撤销后可继续同步', async () => {
  const { st, backup, exportSync } = await deviceAfterRestore();
  const gw = stubGateway();
  const ctl = createSyncController({ storage: st, fetchImpl: gw.fetchImpl,
    baseUrl: 'http://127.0.0.1:9/r5', deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
  await exportSync.restoreRawBackup(backup);

  const restored = await ctl.join({ confirmReplace: true });
  assert.equal(restored.status, 'RESTORED', JSON.stringify(restored));
  assert.equal(gw.calls.filter(u => u.includes('/save/get')).length, 1, '确认后应真的重新 GET 一次');
  assert.equal(st.getItem(RESTORE_REVIEW_KEY), null, '重建成功后才撤销复核标记');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 5000, '确认后以云端为权威');

  const j = JSON.parse(st.getItem(SYNC_JOURNAL_KEY));
  assert.equal(j.joined, true);

  const again = await ctl.sync();
  assert.ok(['SYNCED', 'PENDING'].includes(again.status), JSON.stringify(again));
});

test('J4 恢复失败（被篡改）→ 零写入且同步日志原样保留，不留复核标记', async () => {
  const { st, backup, exportSync } = await deviceAfterRestore();
  const before = st.getItem(SYNC_JOURNAL_KEY);
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.keys[0].value = tampered.keys[0].value + ' ';
  const res = await exportSync.restoreRawBackup(tampered);
  assert.equal(res.ok, false);
  assert.equal(res.written, 0);
  assert.equal(st.getItem(SYNC_JOURNAL_KEY), before, '失败路径不得动同步日志');
  assert.equal(st.getItem(RESTORE_REVIEW_KEY), null, '失败路径不得留下复核标记');
});

test('J5 同页「先建 controller、后恢复」：内存里 journal 仍是 joined=true 也必须被拦住', async () => {
  const { st, backup, exportSync } = await deviceAfterRestore();
  const gw = stubGateway();
  // 先建 controller（此刻读到 joined:true 并缓存在闭包里）
  const ctl = createSyncController({ storage: st, fetchImpl: gw.fetchImpl,
    baseUrl: 'http://127.0.0.1:9/r5', deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
  await exportSync.restoreRawBackup(backup);
  const state = await ctl.sync();
  assert.equal(state.status, 'LOCAL_SAVE_REVIEW_REQUIRED', JSON.stringify(state));
  assert.equal(gw.calls.length, 0, '门禁必须读存储里的复核标记，不能只信内存里的 joined');
});

test('J6 invalidateSyncJournal 幂等：重复失效不会把审计记录清掉', () => {
  const st = makeStorage({
    [SYNC_JOURNAL_KEY]: JSON.stringify({
      joined: true, seen: ['a'], pending: [{ event_id: 'a' }], current: 'red', currentDirty: true,
      quarantined: [{ reason: 'X' }], excluded: [{ reason: 'Y' }],
    }),
  });
  invalidateSyncJournal(st, 'LOCAL_SAVE_RESET');
  invalidateSyncJournal(st, 'LOCAL_SAVE_RESET');
  const j = JSON.parse(st.getItem(SYNC_JOURNAL_KEY));
  assert.equal(j.joined, false);
  assert.deepEqual(j.seen, []);
  assert.deepEqual(j.pending, []);
  assert.equal(j.current, 'red', '当前车选择保留（不是同步断言的一部分）');
  assert.equal(j.quarantined.length, 1);
  assert.equal(j.excluded.length, 1);
  assert.equal(j.invalidated.reason, 'LOCAL_SAVE_RESET');
});
