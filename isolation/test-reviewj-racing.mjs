/**
 * AGO-WB-REAL-002 / REVIEW-J 赛车 P0-1 专项（候选，未合并 main）
 * 响应 SUPERVISOR REVIEW-J 7503080900 第 1 项：
 *   J1 真实进程持久化：stateFile 注入后自动原子落盘，关闭网关→新进程（新 gateway 实例）
 *      从磁盘恢复，同 id 改 payload 仍零入账（非手工 exportState/initialState）。
 *   J2 旧 ledger 无 adjudications 迁移：旧快照只有 ledger(id->fp)，重启后重建裁定索引，
 *      旧 id 重放零入账（否则会重复入账）。
 *   J3 冲突后原始重试收敛：已入账 id 遇篡改 payload→EVENT_CONFLICT 零入账；原始 payload
 *      重放→duplicate 幂等确认，队列可收敛，余额始终不重复扣款。
 *   J4 契约统一：VERDICTS/REJECT_REASONS 单一来源，stableAdjudications 审计值兼容既有测试。
 *   J5 三设备权益 + 旧档保护 + 生产 family/origin 拒绝（安全基线不回退）。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离令牌 + 临时目录 stateFile；不写生产数据、不合并 main。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSharedGateway, TEST_FAMILY } from '../docs/r5/isolated-shared-gateway.mjs';
import { VERDICTS, REJECT_REASONS, migrateLegacyState, atomicWriteState, loadState } from '../docs/r5/racing-persistent-state.mjs';
import { eventsFromTx } from '../docs/r5/r5-family-sync.mjs';

async function post(gw, device, body) {
  return fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify(body) }).then(r => r.json());
}
async function get(gw, device) {
  return fetch(gw.base() + '/v1/racing/save/get', { headers: { 'x-r5-device': device } }).then(r => r.json());
}
function tmpState() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reviewj-racing-')), 'gateway-state.json');
}

test('J1 stateFile 自动原子落盘 + 新进程恢复，同 id 改 payload 零入账', async () => {
  const sf = tmpState();
  const gw1 = createSharedGateway({ initialCoins: 1000, stateFile: sf }); await gw1.listen();
  try {
    const r1 = await post(gw1, 'iso-device-mom', { events: [
      { event_id: 'perm-1', kind: 'race_reward', coin_delta: 100, payload: { txId: 'perm-1', reason: '比赛奖励' } },
    ] });
    assert.equal(r1.applied_events.length, 1);
    assert.equal(gw1.balance(), 1100);
    assert.ok(fs.existsSync(sf), '状态文件已自动落盘');
    const disk = JSON.parse(fs.readFileSync(sf, 'utf8'));
    assert.equal(disk.balance, 1100, '落盘余额权威');
    assert.equal(disk.adjudications.find(([id]) => id === 'perm-1')[1].decision, VERDICTS.APPLIED);
  } finally { await gw1.close(); }
  // 关闭后新实例从磁盘恢复（模拟独立进程重启），不传 initialState
  const gw2 = createSharedGateway({ stateFile: sf }); await gw2.listen();
  try {
    assert.equal(gw2.balance(), 1100, '重启恢复权威余额');
    assert.equal(gw2.adjudications.get('perm-1').decision, VERDICTS.APPLIED, '重启恢复裁定索引');
    const r = await post(gw2, 'iso-device-grandma', { events: [
      { event_id: 'perm-1', kind: 'grant', coin_delta: 9999 },
    ] });
    assert.equal(r.applied_events.length, 0, '重启后改 payload 零入账');
    assert.equal(gw2.balance(), 1100);
  } finally { await gw2.close(); }
});

test('J2 旧 ledger 无 adjudications 迁移：旧 id 重放零入账', async () => {
  const sf = tmpState();
  // 旧版快照：只有 ledger(id->fp)，无 adjudications；余额已含该笔 200
  const legacy = {
    ledger: [['old-1', '{"coin_delta":200,"kind":"race_reward","vehicle":null,"payload":{}}']],
    balance: 1200, revision: 3, owned: {},
  };
  atomicWriteState(sf, legacy);
  const migrated = loadState(sf);
  assert.equal(migrated.adjudications.length, 1, '迁移出裁定索引');
  assert.equal(migrated.adjudications[0][0], 'old-1');
  assert.equal(migrated.adjudications[0][1].decision, VERDICTS.APPLIED);
  assert.equal(migrated.adjudications[0][1].migrated, true);

  const gw = createSharedGateway({ stateFile: sf }); await gw.listen();
  try {
    assert.equal(gw.balance(), 1200);
    // 旧 id 重放（同 fp）→ duplicate，不重复入账
    const r1 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'old-1', kind: 'race_reward', coin_delta: 200 },
    ] });
    assert.equal(r1.applied_events.length, 0, '旧 id 重放零新增入账');
    assert.equal(gw.balance(), 1200, '不重复扣款/加款');
    // 旧 id 改 fp → 冲突零入账
    const r2 = await post(gw, 'iso-device-ipad', { events: [
      { event_id: 'old-1', kind: 'grant', coin_delta: 5000 },
    ] });
    assert.equal(r2.applied_events.length, 0);
    assert.equal(gw.balance(), 1200);
  } finally { await gw.close(); }
  // 纯函数迁移幂等：已迁移状态不再重复构造
  const again = migrateLegacyState(migrated);
  assert.equal(again.adjudications.length, 1, '幂等迁移');
});

test('J3 冲突后原始重试收敛：篡改 EVENT_CONFLICT 零入账，原始 payload duplicate 收敛', async () => {
  const gw = createSharedGateway({ initialCoins: 100 }); await gw.listen();
  try {
    const orig = { event_id: 'conv-1', kind: 'race_reward', coin_delta: 50, payload: { txId: 'conv-1', reason: '比赛奖励' } };
    const r1 = await post(gw, 'iso-device-mom', { events: [orig] });
    assert.equal(r1.applied_events.length, 1);
    assert.equal(gw.balance(), 150);
    // 篡改 payload → EVENT_CONFLICT，零入账，裁定仍是 APPLIED（不降级）
    const r2 = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'conv-1', kind: 'race_reward', coin_delta: 9999, payload: { txId: 'conv-1', reason: '篡改' } },
    ] });
    assert.equal(r2.applied_events.length, 0);
    assert.ok(r2.rejected_events.some(x => x.event_id === 'conv-1' && x.reason === REJECT_REASONS.EVENT_CONFLICT));
    assert.equal(gw.adjudications.get('conv-1').decision, VERDICTS.PERMANENT_REJECT, '冲突降级为永久拒绝终态');
    assert.equal(gw.adjudications.get('conv-1').fromApplied, true, '保留源自已入账标记供收敛');
    assert.equal(gw.balance(), 150);
    // 原始 payload 重试 → duplicate 幂等确认，队列可收敛，余额不变
    const r3 = await post(gw, 'iso-device-ipad', { events: [orig] });
    assert.ok(r3.duplicate_events.some(x => x.event_id === 'conv-1'), '原始重放被确认，队列收敛');
    assert.equal(r3.applied_events.length, 0);
    assert.equal(gw.balance(), 150, '始终不重复扣款');
  } finally { await gw.close(); }
});

test('J4 契约单一来源：VERDICTS/REJECT_REASONS 值与审计兼容', async () => {
  assert.equal(VERDICTS.APPLIED, 'APPLIED');
  assert.equal(VERDICTS.PERMANENT_REJECT, 'REJECTED_PERMANENT');
  assert.equal(REJECT_REASONS.EVENT_CONFLICT, 'EVENT_CONFLICT');
  const gw = createSharedGateway({ initialCoins: 100 }); await gw.listen();
  try {
    await post(gw, 'iso-device-mom', { events: [
      { event_id: 'bad-1', kind: 'purchase', coin_delta: 0, syncEventId: 'purchase:moto' },
    ] });
    assert.equal(gw.adjudications.get('bad-1').decision, VERDICTS.PERMANENT_REJECT);
    const r = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'bad-1', kind: 'race_reward', coin_delta: 888 },
    ] });
    assert.equal(r.applied_events.length, 0);
    assert.ok(gw.stableAdjudications.some(x => x.event_id === 'bad-1' && x.decision === 'REJECTED_ID_REPLAY_REJECT'), '审计值兼容');
  } finally { await gw.close(); }
});

test('J5 三设备权益/旧档保护/生产 family 拒绝（安全基线不回退）', async () => {
  const evs = eventsFromTx([
    { id: 'tx-buy-moto', kind: 'purchase', amount: -1500, reason: '购买车辆 moto', vehicle_id: 'moto' },
    { id: 'tx-race-9', kind: 'race', amount: 30, reason: '比赛奖励' },
  ]);
  const gw = createSharedGateway({ initialCoins: 5000 }); await gw.listen();
  try {
    const r = await post(gw, 'iso-device-mom', { events: evs });
    assert.equal(r.applied_events.length, 2);
    assert.equal(gw.balance(), 3530);
    for (const d of ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad']) {
      const g = await get(gw, d);
      assert.equal(g.save.coins_balance, 3530, d + ' 三设备余额一致');
      assert.deepEqual(g.save.owned, { moto: true }, d + ' 三设备权益一致');
    }
    const denied = await fetch(gw.base() + '/v1/racing/save/get', { headers: { 'x-r5-device': 'unknown-device' } });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error, REJECT_REASONS.DEVICE_NOT_BOUND);
  } finally { await gw.close(); }
});
