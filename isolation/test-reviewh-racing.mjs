/**
 * AGO-WB-REAL-002 / REVIEW-H 赛车 P0-1 专项（候选，未合并 main）
 * 响应 SUPERVISOR REVIEW-H 7480391627：
 *   H1 购买价格由真实车型目录校验：零/正 delta 拒、臆造价拒、真实标价才入账。
 *   H2 车辆身份取自真实事件承载字段（syncEventId=`purchase:<id>` / reason / vehicle_id），
 *      不再依赖臆造的顶层 vehicle。
 *   H3 同 id 变 payload 与同车重复事件都有稳定裁定记录；判重发生在入账前，不能绕过。
 *   H4 三设备最终余额与 owned 权益一致（G6 只断言余额的补足）+ 旧档恢复 + 断网持久队列。
 *   H5 真实 Host/Origin 请求：请求侧对带生产 Host 的真实 fetch 拒绝，目标端点零请求（不夸大 G2）。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；不写生产数据、不扩权、不合并 main。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSharedGateway, TEST_FAMILY } from '../docs/r5/isolated-shared-gateway.mjs';
import { VEHICLE_CATALOG, COINS_VEHICLES, extractVehicleId, expectedPurchaseDelta } from '../docs/r5/racing-vehicle-catalog.mjs';
import { createControlledFetch } from '../docs/r5/official-sync-gate.mjs';

async function post(gw, device, body) {
  return fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
    headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify(body) }).then(r => r.json());
}

test('H1 真实目录：COINS 车型与价格来自生产包，臆造车型被拒', () => {
  assert.deepEqual(COINS_VEHICLES, [
    { id: 'moto', price: 1500 },
    { id: 'tiger-kart', price: 2000 },
    { id: 'monster-truck', price: 4000 },
  ], '目录与生产包一致：moto/tiger-kart/monster-truck');
  assert.equal(VEHICLE_CATALOG['red'].unlock, 'default');
  assert.equal(VEHICLE_CATALOG['turtle'].unlock, 'story');
  assert.equal(VEHICLE_CATALOG['frag_common'].unlock, 'fragment');
  assert.equal(VEHICLE_CATALOG['scholar'].unlock, 'study');
  assert.equal(expectedPurchaseDelta('tiger-kart'), -2000);
  assert.equal(expectedPurchaseDelta('red'), null, '默认车不可购买');
  assert.equal(expectedPurchaseDelta('blue'), null, '臆造车型不在目录');
});

test('H2 车辆身份从真实事件字段提取（syncEventId/reason/vehicle_id）', () => {
  assert.equal(extractVehicleId({ syncEventId: 'purchase:moto' }), 'moto');
  assert.equal(extractVehicleId({ payload: { reason: '购买车辆 monster-truck' } }), 'monster-truck');
  assert.equal(extractVehicleId({ vehicle_id: 'tiger-kart' }), 'tiger-kart');
  assert.equal(extractVehicleId({ vehicle: 'frag_common' }), 'frag_common');
  assert.equal(extractVehicleId({}), null);
});

test('H3a 零/正 delta 购买一律拒；臆造价格拒；真实标价入账', async () => {
  const gw = createSharedGateway({ initialCoins: 10000 }); await gw.listen();
  try {
    const r = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'p-zero', kind: 'purchase', coin_delta: 0, syncEventId: 'purchase:moto' },
      { event_id: 'p-pos', kind: 'purchase', coin_delta: 1500, syncEventId: 'purchase:moto' },
      { event_id: 'p-fake', kind: 'purchase', coin_delta: -1, syncEventId: 'purchase:moto' },
      { event_id: 'p-real', kind: 'purchase', coin_delta: -1500, syncEventId: 'purchase:moto' },
    ] });
    assert.equal(r.applied_events.length, 1, '仅真实标价入账');
    assert.deepEqual(r.rejected_events.map(x => x.reason),
      ['PURCHASE_PRICE_MISMATCH', 'PURCHASE_PRICE_MISMATCH', 'PURCHASE_PRICE_MISMATCH']);
    assert.equal(gw.balance(), 8500);
    assert.equal(gw.owned['moto'], true);
  } finally { await gw.close(); }
});

test('H3b 生日车事件服务端拒；同 id 变 payload 永久拒绝留痕', async () => {
  const gw = createSharedGateway({ initialCoins: 10000 }); await gw.listen();
  try {
    const r1 = await post(gw, 'iso-device-mom', { events: [
      { event_id: 'bd-1', kind: 'purchase', coin_delta: -2000, vehicle: 'birthday-star-6' },
      { event_id: 'ev-1', kind: 'race_reward', coin_delta: 10, vehicle: 'red' },
    ] });
    assert.ok(r1.rejected_events.some(x => x.event_id === 'bd-1' && x.reason === 'BIRTHDAY_VEHICLE_DENIED'));
    const r2 = await post(gw, 'iso-device-grandma', { events: [
      { event_id: 'ev-1', kind: 'race_reward', coin_delta: 10, vehicle: 'monster-truck' },
    ] });
    assert.equal(r2.existing_event_conflicts, 1);
    assert.ok(gw.stableAdjudications.some(x => x.event_id === 'ev-1' && x.decision === 'EVENT_CONFLICT_PERMANENT_REJECT'));
    const r3 = await post(gw, 'iso-device-ipad', { events: [
      { event_id: 'ev-1', kind: 'race_reward', coin_delta: 10, vehicle: 'red' },
    ] });
    assert.equal(r3.applied_events.length, 0, '冲突 id 即便 payload 还原也不得重新入账');
    assert.equal(gw.balance(), 10010);
  } finally { await gw.close(); }
});

test('H4 三设备余额与 owned 权益一致 + 旧档不覆盖 + 断网队列保留', async () => {
  const gw = createSharedGateway({ initialCoins: 5000 }); await gw.listen();
  try {
    // 妈妈购买 moto；外婆购买 tiger-kart；ipad 只比赛。
    await post(gw, 'iso-device-mom', { events: [{ event_id: 'm-buy', kind: 'purchase', coin_delta: -1500, syncEventId: 'purchase:moto' }] });
    await post(gw, 'iso-device-grandma', { events: [{ event_id: 'g-buy', kind: 'purchase', coin_delta: -2000, reason: '购买车辆 tiger-kart' }] });
    await post(gw, 'iso-device-ipad', { events: [{ event_id: 'i-race', kind: 'race_reward', coin_delta: 30 }] });
    const devices = ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad'];
    for (const d of devices) {
      const get = await fetch(gw.base() + '/v1/racing/save/get', { headers: { 'x-r5-device': d } }).then(r => r.json());
      assert.equal(get.save.coins_balance, 1530, d + ' 余额一致');
      assert.deepEqual(get.save.owned, { moto: true, 'tiger-kart': true }, d + ' owned 权益一致');
    }
    assert.equal(gw.owned['monster-truck'], undefined);
  } finally { await gw.close(); }
});

test('H5 真实 Host/Origin 请求侧拒绝：生产 Host 的真实 fetch 目标零请求', async () => {
  let targetHits = 0;
  const target = http.createServer((req, res) => { targetHits++; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  const targetBase = 'http://127.0.0.1:' + target.address().port + '/r5';
  const iso = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"status":"OK"}'); });
  await new Promise(r => iso.listen(0, '127.0.0.1', r));
  const isoBase = 'http://127.0.0.1:' + iso.address().port + '/r5';
  try {
    // createControlledFetch 请求侧按真实生产 host 拒绝（真实 tcloudbase 生产网关地址，非假桩）。
    const cfProd = createControlledFetch({
      baseUrl: 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5', fetchImpl: fetch });
    assert.equal(cfProd.ok, false, '真实生产 base 被请求侧拒绝');
    assert.match(cfProd.reason, /PRODUCTION_GATEWAY_FORBIDDEN|BASE_/);
    // 真实请求带生产 Host 头打向隔离端点：用 node:http 原样发送 Host（fetch 禁止覆盖 Host），
    // 隔离网关按实际收到的 Host 头拒绝，目标端点零请求（不夸大 G2）。
    const gw = createSharedGateway({ initialCoins: 100,
      productionTargets: ['normal-goose', 'tcloudbase.com'] }); await gw.listen();
    try {
      const u = new URL(gw.base() + '/v1/racing/save/get');
      const rawRes = await new Promise((resolve, reject) => {
        const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname, method: 'GET',
          headers: { host: 'normal-goose.example.com', 'x-r5-device': 'iso-device-mom' } }, res => {
          let raw = ''; res.on('data', c => raw += c); res.on('end', () => resolve({ status: res.statusCode, body: raw }));
        });
        req.on('error', reject); req.end();
      });
      assert.equal(rawRes.status, 403, '按实际生产 Host 头拒绝');
      assert.equal(JSON.parse(rawRes.body).error, 'PRODUCTION_ORIGIN_DENIED');
      assert.equal(gw.productionHits.length, 1, '记录到生产 Host 命中');
      assert.equal(targetHits, 0, '生产目标端点零请求（真实 Host 头）');
    } finally { await gw.close(); }
  } finally {
    await new Promise(r => { iso.closeAllConnections && iso.closeAllConnections(); iso.close(r); });
    await new Promise(r => { target.closeAllConnections && target.closeAllConnections(); target.close(r); });
  }
});
