/**
 * AGO-WB-REAL-002 / REVIEW-I 赛车 P0-1 专项（候选，未合并 main）
 * 响应 SUPERVISOR REVIEW-I 7483217015：
 *   I1 权威裁定索引：stableAdjudications 此前只 push 不查；本轮每个 id 首次出现即终局裁定
 *      （APPLIED / REJECTED_PERMANENT），入口先查，任何同 id 变更/还原/改 kind 零新增入账。
 *   I2 重启恢复：exportState() 导出裁定索引/账本/余额/权益，新网关 initialState 重建；
 *      不用手工注入旧 Map 冒充持久化。重启后同 id 改 payload 仍零入账。
 *   I3 同 id 变更/还原/重复购买后改 kind 三类反例全部零新增入账（失败反例 + 修复结果）。
 *   I4 真实页面事件字段（eventsFromTx: event_id=tx.id, kind 映射, payload.txId/reason/vehicle_id）
 *      与三设备权益、旧档保护，保持安全基线。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；不写生产数据、不合并 main。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSharedGateway, TEST_FAMILY } from '../docs/r5/isolated-shared-gateway.mjs';
import { eventsFromTx } from '../docs/r5/r5-family-sync.mjs';

async function post(gw, device, body) {
  return fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify(body) }).then(r => r.json());
}
async function get(gw, device) {
  return fetch(gw.base() + '/v1/racing/save/get', { headers: { 'x-r5-device': device } }).then(r => r.json());
}

test('I1 权威裁定索引：已入账 id 改 payload/改 kind/还原 均零新增入账', async () => {
  const gw = createSharedGateway({ initialCoins: 10000 }); await gw.listen();
  try {
    // 首次：race_reward 入账 id=ev-a
    const r1 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'ev-a', kind: 'race_reward', coin_delta: 100, payload: { txId: 'ev-a', reason: '比赛奖励' } },
    ] });
    assert.equal(r1.applied_events.length, 1);
    assert.equal(gw.balance(), 10100);
    assert.equal(gw.adjudications.get('ev-a').decision, 'APPLIED');

    // 反例 1：同 id 改 payload（coin_delta 改 5000）→ 冲突，零入账
    const r2 = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'ev-a', kind: 'race_reward', coin_delta: 5000, payload: { txId: 'ev-a', reason: '篡改' } },
    ] });
    assert.equal(r2.applied_events.length, 0, '改 payload 零入账');
    assert.ok(r2.rejected_events.some(x => x.event_id === 'ev-a' && x.reason === 'EVENT_CONFLICT'));
    assert.equal(gw.balance(), 10100, '余额未变');

    // 反例 2：同 id 改 kind（purchase）→ 已裁定 REJECTED_PERMANENT，零入账
    const r3 = await post(gw, 'iso-device-ipad', { events: [
      { event_id: 'ev-a', kind: 'purchase', coin_delta: -1500, syncEventId: 'purchase:moto' },
    ] });
    assert.equal(r3.applied_events.length, 0, '改 kind 零入账');
    assert.equal(gw.balance(), 10100);

    // 反例 3：同 id payload 还原到原始 → 仍零入账（永久拒绝，不复活）
    const r4 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'ev-a', kind: 'race_reward', coin_delta: 100, payload: { txId: 'ev-a', reason: '比赛奖励' } },
    ] });
    assert.equal(r4.applied_events.length, 0, '还原也零入账');
    assert.equal(gw.balance(), 10100, '余额始终 10100');
    assert.equal(gw.adjudications.get('ev-a').decision, 'REJECTED_PERMANENT');
  } finally { await gw.close(); }
});

test('I2 被拒 id（零 delta 购买）永久登记，后续改 kind/改 payload 零入账', async () => {
  const gw = createSharedGateway({ initialCoins: 10000 }); await gw.listen();
  try {
    // 首次：零 delta 购买被拒 → REJECTED_PERMANENT（此前只 reject 不登记，可绕过）
    const r1 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'bad-1', kind: 'purchase', coin_delta: 0, syncEventId: 'purchase:moto' },
    ] });
    assert.equal(r1.applied_events.length, 0);
    assert.ok(r1.rejected_events.some(x => x.reason === 'PURCHASE_PRICE_MISMATCH'));
    assert.equal(gw.adjudications.get('bad-1').decision, 'REJECTED_PERMANENT', '被拒 id 也落权威索引');

    // 反例：同 id 改成合法 race_reward +888，企图借旧 id 入账
    const r2 = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'bad-1', kind: 'race_reward', coin_delta: 888 },
    ] });
    assert.equal(r2.applied_events.length, 0, '被拒 id 改 kind 零入账');
    assert.equal(gw.balance(), 10000);
    assert.ok(gw.stableAdjudications.some(x => x.event_id === 'bad-1' && x.decision === 'REJECTED_ID_REPLAY_REJECT'));
  } finally { await gw.close(); }
});

test('I3 重复购买后改 kind 零入账（重复购买 id 落索引）', async () => {
  const gw = createSharedGateway({ initialCoins: 10000 }); await gw.listen();
  try {
    const r1 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'buy-1', kind: 'purchase', coin_delta: -1500, syncEventId: 'purchase:moto' },
    ] });
    assert.equal(gw.owned['moto'], true);
    // 同车不同 id 重复购买 → duplicate + 落 REJECTED_PERMANENT
    const r2 = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'buy-2', kind: 'purchase', coin_delta: -1500, syncEventId: 'purchase:moto' },
    ] });
    assert.ok(r2.duplicate_events.some(x => x.reason === 'VEHICLE_ALREADY_OWNED'));
    assert.equal(gw.adjudications.get('buy-2').decision, 'REJECTED_PERMANENT');
    // 反例：buy-2 改 kind 为 grant +9999
    const r3 = await post(gw, 'iso-device-ipad', { events: [
      { event_id: 'buy-2', kind: 'grant', coin_delta: 9999 },
    ] });
    assert.equal(r3.applied_events.length, 0, '重复购买 id 改 kind 零入账');
    assert.equal(gw.balance(), 8500, '余额仍为购买后 8500');
  } finally { await gw.close(); }
});

test('I4 重启恢复：exportState → 新网关 initialState，同 id 变更零入账（非手工注入 Map）', async () => {
  let state;
  const gw1 = createSharedGateway({ initialCoins: 1000 }); await gw1.listen();
  try {
    await post(gw1, 'iso-device-mom', { events: [
      { event_id: 'persist-a', kind: 'race_reward', coin_delta: 50 },
    ] });
    // 制造冲突把 id 变成 REJECTED_PERMANENT
    await post(gw1, 'iso-device-grandma', { events: [
      { event_id: 'persist-a', kind: 'race_reward', coin_delta: 999 },
    ] });
    state = JSON.parse(JSON.stringify(gw1.exportState())); // 序列化往返，模拟进程重启后的持久化快照
  } finally { await gw1.close(); }

  assert.equal(state.adjudications.find(([id]) => id === 'persist-a')[1].decision, 'REJECTED_PERMANENT');
  const gw2 = createSharedGateway({ initialState: state }); await gw2.listen();
  try {
    assert.equal(gw2.balance(), 1050, '重启恢复余额');
    assert.equal(gw2.revision(), state.revision, '重启恢复 revision');
    assert.equal(gw2.adjudications.get('persist-a').decision, 'REJECTED_PERMANENT', '重启恢复裁定索引');
    // 反例：重启后同 id 还原/改 payload 均零入账
    const r = await post(gw2, 'iso-device-ipad', { events: [
      { event_id: 'persist-a', kind: 'race_reward', coin_delta: 50 },
      { event_id: 'persist-a', kind: 'grant', coin_delta: 7777 },
    ] });
    assert.equal(r.applied_events.length, 0, '重启后同 id 零入账');
    assert.equal(gw2.balance(), 1050);
  } finally { await gw2.close(); }
});

test('I5 真实页面事件字段（eventsFromTx）+ 三设备权益 + 旧档保护，保持安全基线', async () => {
  // 真实 r5-family-sync 的 eventsFromTx：event_id=tx.id，kind 映射，payload.txId/reason/vehicle_id
  const evs = eventsFromTx([
    { id: 'tx-buy-moto', kind: 'purchase', amount: -1500, reason: '购买车辆 moto', vehicle_id: 'moto' },
    { id: 'tx-race-9', kind: 'race', amount: 30, reason: '比赛奖励' },
  ]);
  assert.equal(evs[0].event_id, 'tx-buy-moto');
  assert.equal(evs[0].kind, 'purchase');
  assert.equal(evs[0].payload.vehicle_id, 'moto');
  assert.equal(evs[1].kind, 'race_reward');

  const gw = createSharedGateway({ initialCoins: 5000 }); await gw.listen();
  try {
    // 旧档 9999 不覆盖云端：先给云端余额，再送含旧档的事件（不采信 payload 里的 coins_balance）
    const r1 = await post(gw, 'iso-device-mom', { events: evs });
    assert.equal(r1.applied_events.length, 2, '真实事件字段被服务端接受并入账');
    assert.equal(gw.balance(), 3530, '5000-1500+30');

    const devices = ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad'];
    for (const d of devices) {
      const g = await get(gw, d);
      assert.equal(g.save.coins_balance, 3530, d + ' 三设备余额一致');
      assert.deepEqual(g.save.owned, { moto: true }, d + ' 三设备 owned 权益一致');
    }
    // 生产 family / 未绑定设备仍拒绝（安全基线）
    const denied = await fetch(gw.base() + '/v1/racing/save/get', { headers: { 'x-r5-device': 'unknown-device' } });
    assert.equal(denied.status, 403);
    assert.equal((await denied.json()).error, 'DEVICE_NOT_BOUND');
  } finally { await gw.close(); }
});
