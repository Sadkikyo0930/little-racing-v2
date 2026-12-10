/**
 * AGO-WB-REAL-002 — F6b 最小修复的「生产同步控制器」侧回归（测试侧，零网络）
 *
 * 客户端 writeLocalSave 修好后，控制器 docs/r5/family-sync-controller.mjs 仍有两处会「照写云端存档
 * 并报 RESTORED / SYNCED」；本轮同步改为：缺关键权威字段时 join 直接拒绝（一个键都不写）、run 不报 SYNCED。
 * 本文件只验证这两处状态口径与本地数据保护，不改任何合并策略（F4 服务端口径仍待主管裁决）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSyncController, TEST_FAMILY, hasOldProgress } from '../docs/r5/family-sync-controller.mjs';
import { readLocalSave } from '../docs/r5/r5-family-sync.mjs';

function memStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), dump: () => Object.fromEntries(m),
  };
}

/* 可控云：st.save 为可变存档；GET 返回它，sync 递增 revision 并返回它 */
function cloudHost(initial) {
  const st = { save: { ...initial }, applied: [] };
  const fetchImpl = async (url, init) => {
    const body = JSON.parse((init && init.body) || '{}');
    if (url.endsWith('/save/get')) {
      return Response.json({ api: 'r5_racing_save', status: 'OK', revision: st.save.revision, save: st.save });
    }
    if (url.endsWith('/save/sync')) {
      const ids = (body.events || []).map(e => e.event_id);
      st.applied.push(...ids);
      st.save = { ...st.save, revision: Number(st.save.revision) + 1 };
      return Response.json({ api: 'r5_racing_save', status: 'APPLIED', save: st.save, revision: st.save.revision,
        applied_events: ids, duplicate_events: [], rejected_events: [] });
    }
    throw new Error('unexpected route ' + url);
  };
  return { st, fetchImpl };
}

/* 只看「存档数据键」：状态记录键 lrv2.sync.state 本来就会被写（如实记录失败原因），不算存档被改 */
const dataKeys = storage => Object.fromEntries(Object.entries(storage.dump()).filter(([k]) => !k.startsWith('lrv2.sync.')));

const ctrlOpts = (storage, fetchImpl, token) => ({ storage, expectedFamily: TEST_FAMILY,
  baseUrl: 'https://selftest.invalid', deviceToken: token, fetchImpl });

/* 既有隔离网关实际返回的 6 键存档 */
const GATEWAY_SAVE = {
  family_id: TEST_FAMILY, revision: 5, coins_balance: 5120,
  current_vehicle: 'red', owned: { red: true }, tx: [],
};

test('C1 控制器 join：云端只回 6 键时仍 RESTORED，但本地剧情/学习记录/碎片全部存活', async () => {
  const storage = memStorage({
    'lrv2.garage.coins': JSON.stringify({ coins: 5000 }),
    'lrv2.garage.claims': JSON.stringify([{ id: 'c1' }]),
    'lrv2.garage.rewards.study': JSON.stringify({ math: 20 }),
    'lrv2.garage.rewards.story': JSON.stringify({ ch1: 3 }),
    'lrv2.garage.fragments': JSON.stringify({ ferrari: 4 }),
  });
  assert.equal(hasOldProgress(storage), true, '场景前提：设备上有旧进度');
  const { fetchImpl } = cloudHost(GATEWAY_SAVE);
  const ctrl = await createSyncController(ctrlOpts(storage, fetchImpl, 'dev-A'));
  const st = await ctrl.join({ confirmReplace: true });
  const after = readLocalSave(storage);

  assert.equal(st.status, 'RESTORED', '关键权威字段齐全 → 保持既有 RESTORED 语义');
  assert.equal(after.coins.coins, 5120, '金币取云端权威');
  assert.deepEqual(after.study, { math: 20 }, '学习记录不得被清空');
  assert.deepEqual(after.story, { ch1: 3 }, '剧情不得被清空');
  assert.deepEqual(after.fragments, { ferrari: 4 }, '碎片不得被清空');
  assert.equal(after.claims.length, 1, '领取记录不得被清空');
  assert.equal(ctrl.joined(), true);
});

test('C2 控制器 join：云端缺 owned（权益）时拒绝恢复，一个键都不写，不报 RESTORED', async () => {
  const storage = memStorage({
    'lrv2.garage.coins': JSON.stringify({ coins: 5000 }),
    'lrv2.garage.rewards.study': JSON.stringify({ math: 20 }),
  });
  const dataKeysBefore = dataKeys(storage);
  const { fetchImpl } = cloudHost({ family_id: TEST_FAMILY, revision: 5, coins_balance: 5120, current_vehicle: 'red' });
  const ctrl = await createSyncController(ctrlOpts(storage, fetchImpl, 'dev-A'));
  const st = await ctrl.join({ confirmReplace: true });

  assert.equal(st.status, 'SAVE_INCOMPLETE_AUTHORITATIVE', '缺关键权威字段 → 明确失败，不伪报');
  assert.deepEqual(st.missing_authoritative, ['owned']);
  assert.deepEqual(dataKeys(storage), dataKeysBefore, '拒绝恢复时本地存档一个键都不能被改（含旧档备份）');
  assert.equal(ctrl.joined(), false, '未完成恢复不得标记为已加入');
});

test('C2b 控制器 join：云端缺 coins_balance 时由既有 getCloud 校验直接拒绝（INVALID_CLOUD_BALANCE）', async () => {
  const storage = memStorage({ 'lrv2.garage.coins': JSON.stringify({ coins: 5000 }) });
  const dataKeysBefore = dataKeys(storage);
  const { fetchImpl } = cloudHost({ family_id: TEST_FAMILY, revision: 5, owned: { red: true }, current_vehicle: 'red' });
  const ctrl = await createSyncController(ctrlOpts(storage, fetchImpl, 'dev-A'));
  const st = await ctrl.join({ confirmReplace: true });

  assert.equal(st.status, 'ERROR');
  assert.equal(st.error, 'INVALID_CLOUD_BALANCE', '金币权威字段缺失去由既有校验拒绝（本轮不改这条规则）');
  assert.deepEqual(dataKeys(storage), dataKeysBefore, '拒绝时本地存档不写');
  assert.equal(ctrl.joined(), false);
});

test('C3 控制器 run：同步返回的 save 缺 current_vehicle 时不以 SYNCED 收尾，本地当前车保留', async () => {
  const storage = memStorage({ 'lrv2.garage.coins': JSON.stringify({ coins: 5000 }) });
  const { st: cloud, fetchImpl } = cloudHost({ ...GATEWAY_SAVE, revision: 5, coins_balance: 5000 });
  const ctrl = await createSyncController(ctrlOpts(storage, fetchImpl, 'dev-A'));
  assert.equal((await ctrl.join({ confirmReplace: true })).status, 'RESTORED');
  delete cloud.save.current_vehicle;                        // 这次服务端没给车辆字段
  const st = await ctrl.sync();
  assert.equal(st.status, 'SAVE_INCOMPLETE_AUTHORITATIVE', '缺关键权威字段时控制器也必须明确失败');
  assert.deepEqual(st.missing_authoritative, ['current_vehicle']);
  assert.equal(readLocalSave(storage).current.vehicle, 'red', '本地当前车保留，不被写成默认/空');
});
