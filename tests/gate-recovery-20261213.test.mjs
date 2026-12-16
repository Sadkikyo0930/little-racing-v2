/**
 * AGO-WB-REAL-002 — 门禁死锁诊断 + 受限解除（2026-12-13，零真实网络、零生产写入）
 *
 * 缺陷（真实可达，隔离内复现）：restoreRawBackup 把备份键全部写入并逐键校验通过之后，
 * invalidateSyncJournal 抛错 → 门禁留在 applying。此后 join()/run() 一律 RESTORE_INCOMPLETE，
 * 而**没有任何代码路径**能把 applying 改掉；页面当时给的唯一建议是「手动清空站点数据」，
 * 也就是用一个整档丢失去解一个档其实已经写对了的锁。
 *
 * 本轮验证：
 *   R1 无门禁不阻塞；applying 才阻塞。
 *   R2 有完整「已实质完成」证据 → APPLIED_UNCOMMITTED，可受限解除。
 *   R3 证据是上一次恢复的旧痕迹（invalidated.at 早于 gate.at）→ INTERRUPTED，拒绝解除。
 *   R4 缺 review 标记 / 代际不匹配 → INTERRUPTED。
 *   R5 未家长确认 → 拒绝，门禁与存档零变化。
 *   R6 INTERRUPTED 下即使确认也拒绝，只回 REAPPLY_SAME_BACKUP_REQUIRED。
 *   R7 解除成功：门禁 completed-after-crash、先落快照、存档键逐字节不变、review 仍要求确认。
 *   R8 解除后控制器仍 LOCAL_SAVE_REVIEW_REQUIRED 且零请求（不因解除就放行同步）。
 *   R9 控制器 RESTORE_INCOMPLETE 带上只读分类，且零请求。
 *   R10 快照写不进 → 拒绝解除，门禁保持 applying。
 *   R11 真实链路：写入成功但日志失效失败 → INTERRUPTED；用同一份备份重恢复 → 门禁 completed、锁解除。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, invalidateSyncJournal, readSyncGeneration, readRestoreGate, beginRestoreGate,
  finishRestoreGate, assessRestoreGate, resolveRestoreGate, readLocalSave,
  RESTORE_GATE_KEY, RESTORE_REVIEW_KEY, RESTORE_GATE_RESOLVE_LOG_KEY, SYNC_JOURNAL_KEY, SYNC_KEYS,
} from '../docs/r5/r5-family-sync.mjs';
import { createSyncController, TEST_FAMILY } from '../docs/r5/family-sync-controller.mjs';

const HASH = 'x'.repeat(64);

function makeStorage(seed = {}, failKeys = new Set()) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) {
      if (failKeys.has(k)) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, String(v));
    },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
    fail(k) { failKeys.add(k); },
    unset(k) { m.delete(k); },
  };
}

const SAVE = {
  r5_device: 'iso-device-ipad',
  'lrv2.garage.coins': JSON.stringify({ coins: 420, updatedAt: 2, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({ red: true }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 2 }),
  'lrv2.vehicle': 'red',
  'lrv2.garage.rewards.story': JSON.stringify({ ch1: 1 }),
  'lrv2.garage.rewards.study': JSON.stringify({ d20261213: { minutes: 25 } }),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 2 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 2 }),
  'lrv2.garage.items': JSON.stringify({}),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.tx': JSON.stringify([{ id: 'tx-restored-1', kind: 'race', amount: 120, reason: 'restored' }]),
};

const BACKUP = {
  tool: 'lrv2-backup-restore', version: '2.0', device: 'ipad',
  manifestSha256: HASH,
  keys: [
    { key: 'lrv2.garage.coins', value: JSON.stringify({ coins: 420, updatedAt: 2, appliedRewards: [] }), sha256: HASH },
    { key: 'lrv2.garage.owned', value: JSON.stringify({ red: true }), sha256: HASH },
    { key: 'lrv2.garage.tx', value: JSON.stringify([{ id: 'tx-restored-1', kind: 'race', amount: 120, reason: 'restored' }]), sha256: HASH },
  ],
};

const CLOUD = {
  api: 'r5_racing_save', family_id: TEST_FAMILY, revision: 9,
  coins_balance: 5000, owned: { red: true }, current_vehicle: 'red',
  story: {}, study: {}, claims: [], achievements: {}, reward_ledger: {}, items: {}, fragments: {},
  chapter1_state: 'playing', chapter2_state: 'idle',
};

function syncOf(storage) {
  return createFamilySync({
    baseUrl: 'https://stub.local/r5', storage, deviceToken: 'dev-A',
    hashImpl: async () => HASH, fetchImpl: async () => { throw new Error('NO_NETWORK_EXPECTED'); },
  });
}

/** 造一个「替换已实质完成、只差门禁收尾」的存储：门禁 applying + 日志失效 + review 标记 */
function appliedUncommitted(seed = SAVE) {
  const storage = makeStorage(seed);
  const begun = beginRestoreGate(storage, { source: 'restoreRawBackup' });
  assert.equal(begun.ok, true);
  invalidateSyncJournal(storage, 'LOCAL_BACKUP_RESTORED'); // 写日志 + review 标记 + 代际
  // 收尾那一步失败（配额 / 页面被杀），门禁停在 applying
  return { storage, gateId: begun.gate.id };
}

test('R1 无门禁不阻塞；applying 才阻塞', () => {
  const clean = makeStorage(SAVE);
  assert.equal(assessRestoreGate(clean).blocking, false);

  const { storage } = appliedUncommitted();
  const a = assessRestoreGate(storage);
  assert.equal(a.blocking, true);
  assert.equal(a.gate.phase, 'applying');

  finishRestoreGate(storage, a.gate.id, 'completed', {});
  assert.equal(assessRestoreGate(storage).blocking, false);
});

test('R2 完整「已实质完成」证据 → APPLIED_UNCOMMITTED，可受限解除', () => {
  const { storage } = appliedUncommitted();
  const a = assessRestoreGate(storage);
  assert.equal(a.classification, 'APPLIED_UNCOMMITTED');
  assert.equal(a.resolution, 'RESOLVE_APPLIED');
  assert.equal(a.evidence.journal_joined, false);
  assert.ok(a.evidence.generation > 0);
  assert.equal(a.evidence.newer_than_gate, true);
});

test('R3 日志失效是上一次恢复的旧痕迹 → INTERRUPTED（不拿旧证据放行）', () => {
  const storage = makeStorage(SAVE);
  invalidateSyncJournal(storage, 'LOCAL_BACKUP_RESTORED'); // 上一轮恢复留下的痕迹
  // 新一轮恢复刚开始就被杀：门禁时刻晚于旧痕迹
  const begun = beginRestoreGate(storage, { source: 'restoreRawBackup' });
  assert.equal(begun.ok, true);
  // 人为把门禁时刻推到旧痕迹之后（同秒竞态下也要求严格不早于）
  const g = readRestoreGate(storage);
  storage.setItem(RESTORE_GATE_KEY, JSON.stringify({ ...g, at: '2999-01-01T00:00:00.000Z' }));
  const a = assessRestoreGate(storage);
  assert.equal(a.classification, 'INTERRUPTED');
  assert.equal(a.resolution, 'REAPPLY_SAME_BACKUP');
  assert.equal(a.evidence.newer_than_gate, false);
});

test('R4 缺 review 标记 / 代际不匹配 → INTERRUPTED', () => {
  const noReview = appliedUncommitted();
  noReview.storage.unset(RESTORE_REVIEW_KEY);
  assert.equal(assessRestoreGate(noReview.storage).classification, 'INTERRUPTED');

  const staleGen = appliedUncommitted();
  const j = JSON.parse(staleGen.storage.getItem(SYNC_JOURNAL_KEY));
  j.joined = true; // 日志仍声称已接入 → 不是「换基线」状态
  staleGen.storage.setItem(SYNC_JOURNAL_KEY, JSON.stringify(j));
  assert.equal(assessRestoreGate(staleGen.storage).classification, 'INTERRUPTED');
});

test('R5 未家长确认 → 拒绝且门禁/存档零变化', () => {
  const { storage } = appliedUncommitted();
  const before = storage.dump();
  const r = resolveRestoreGate(storage, { decision: 'COMMIT_APPLIED' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'PARENT_CONFIRMATION_REQUIRED');
  assert.deepEqual(storage.dump(), before);

  const r2 = resolveRestoreGate(storage, { confirm: true, decision: 'CLEAR_ANYWAY' });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'DECISION_NOT_SUPPORTED');
  assert.deepEqual(storage.dump(), before);
});

test('R6 INTERRUPTED 下即使家长确认也拒绝，只给「重恢复同一备份」指引', () => {
  const storage = makeStorage(SAVE);
  const begun = beginRestoreGate(storage, { source: 'restoreRawBackup' });
  assert.equal(begun.ok, true);
  const r = resolveRestoreGate(storage, { confirm: true, decision: 'COMMIT_APPLIED' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'REAPPLY_SAME_BACKUP_REQUIRED');
  assert.equal(r.classification, 'INTERRUPTED');
  assert.equal(readRestoreGate(storage).phase, 'applying'); // 不因拒绝而改动门禁
});

test('R7 解除成功：先落快照、门禁 completed-after-crash、存档逐字节不变、review 仍要求确认', () => {
  const { storage, gateId } = appliedUncommitted();
  const saveBefore = Object.fromEntries(SYNC_KEYS.map(k => [k, storage.getItem(k)]));
  const r = resolveRestoreGate(storage, { confirm: true, decision: 'COMMIT_APPLIED' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.phase, 'completed-after-crash');
  assert.equal(r.review_still_required, true);

  const gate = readRestoreGate(storage);
  assert.equal(gate.id, gateId);
  assert.equal(gate.phase, 'completed-after-crash');
  assert.equal(gate.reason, 'RESOLVE_APPLIED');

  const snap = JSON.parse(storage.getItem(r.snapshot));
  assert.equal(snap.tag, 'before-gate-resolve');
  assert.equal(Object.keys(snap.keys).length, SYNC_KEYS.length);

  // 解除只改门禁，不动存档键
  for (const k of SYNC_KEYS) assert.equal(storage.getItem(k), saveBefore[k], k);

  const log = JSON.parse(storage.getItem(RESTORE_GATE_RESOLVE_LOG_KEY));
  assert.equal(log.length, 1);
  assert.equal(log[0].decision, 'COMMIT_APPLIED');
  assert.equal(log[0].gate_id, gateId);
  assert.equal(readSyncGeneration(storage) >= 1, true);
});

test('R8 解除后控制器仍要求家长确认且零请求（解除 ≠ 放行同步）', async () => {
  const { storage } = appliedUncommitted();
  const r = resolveRestoreGate(storage, { confirm: true, decision: 'COMMIT_APPLIED' });
  assert.equal(r.ok, true);

  const calls = [];
  const fetchImpl = async (url) => { calls.push(String(url)); throw new Error('NO_NETWORK_EXPECTED'); };
  const c = createSyncController({
    storage, fetchImpl, baseUrl: 'https://stub.local/r5', allowedBase: 'https://stub.local/r5',
    deviceToken: 'dev-A', expectedFamily: TEST_FAMILY,
  });
  const st = await c.sync();
  assert.equal(st.status, 'LOCAL_SAVE_REVIEW_REQUIRED');
  assert.equal(calls.length, 0);
  // 本机存档仍是恢复后的那份，未被云端覆盖
  assert.equal(readLocalSave(storage).coins.coins, 420);
});

test('R9 控制器 RESTORE_INCOMPLETE 带只读分类，且零请求', async () => {
  const { storage, gateId } = appliedUncommitted();
  const calls = [];
  const fetchImpl = async (url) => { calls.push(String(url)); throw new Error('NO_NETWORK_EXPECTED'); };
  const c = createSyncController({
    storage, fetchImpl, baseUrl: 'https://stub.local/r5', allowedBase: 'https://stub.local/r5',
    deviceToken: 'dev-A', expectedFamily: TEST_FAMILY,
  });
  const st = await c.sync();
  assert.equal(st.status, 'RESTORE_INCOMPLETE');
  assert.equal(st.reason, 'RESTORE_GATE_APPLYING');
  assert.equal(st.gate_assessment.classification, 'APPLIED_UNCOMMITTED');
  assert.equal(st.gate_assessment.gate.id, gateId);
  assert.equal(calls.length, 0);

  const joined = await c.join({ confirmReplace: true });
  assert.equal(joined.status, 'RESTORE_INCOMPLETE');
  assert.equal(joined.gate_assessment.classification, 'APPLIED_UNCOMMITTED');
  assert.equal(calls.length, 0);
});

test('R10 快照写不进 → 拒绝解除，门禁保持 applying', () => {
  const { storage } = appliedUncommitted();
  const orig = storage.setItem;
  storage.setItem = (k, v) => {
    if (String(k).startsWith('lrv2.garage.backup.gate-resolve.')) {
      const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e;
    }
    return orig(k, v);
  };
  const r = resolveRestoreGate(storage, { confirm: true, decision: 'COMMIT_APPLIED' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'SNAPSHOT_WRITE_FAILED');
  assert.equal(readRestoreGate(storage).phase, 'applying');
});

test('R11 真实链路：写入成功但日志失效失败 → INTERRUPTED；重恢复同一备份即解死锁', async () => {
  const storage = makeStorage(SAVE);
  // 让 invalidateSyncJournal 的写日志失败（真实可达：配额/存储异常）
  const orig = storage.setItem;
  let blockJournal = true;
  storage.setItem = (k, v) => {
    if (blockJournal && k === SYNC_JOURNAL_KEY) {
      const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e;
    }
    return orig(k, v);
  };
  const sync = syncOf(storage);
  const res = await sync.restoreRawBackup(BACKUP);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'SYNC_GATE_NOT_PERSISTED');
  assert.equal(res.data_written, true);
  assert.equal(res.gate_phase, 'applying');

  // 数据是写对了的，但没有基线失效证据 → 不能凭「看起来对」解除
  const a = assessRestoreGate(storage);
  assert.equal(a.classification, 'INTERRUPTED');
  const refused = resolveRestoreGate(storage, { confirm: true, decision: 'COMMIT_APPLIED' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'REAPPLY_SAME_BACKUP_REQUIRED');

  // 指引可执行：同一份备份重恢复（幂等）→ 门禁正常收尾，死锁解除
  blockJournal = false;
  const again = await sync.restoreRawBackup(BACKUP);
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.equal(again.gate_phase, 'completed');
  assert.equal(assessRestoreGate(storage).blocking, false);
  assert.equal(readLocalSave(storage).coins.coins, 420);
  assert.notEqual(storage.getItem(RESTORE_REVIEW_KEY), null); // 仍需家长确认才可同步
});
