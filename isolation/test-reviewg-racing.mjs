/**
 * AGO-WB-REAL-002 / REVIEW-G 赛车安全回归验收（候选，未合并 main）
 *
 * 响应 SUPERVISOR REVIEW-G 7478892814：
 *   G1 真实双回环 302：隔离端点返回 302 指向生产模拟端点，用【真实 fetch】+ createControlledFetch
 *      断言 redirect:'error' 生效、302 目标端点零请求（替代 REVIEW-F 的假 fetch）。
 *   G2 真实生产 Host/Origin 请求：createControlledFetch 请求侧拒绝带生产 origin 的 URL，零请求到目标。
 *   G3 顶层 vehicle 纳入指纹：同 id 顶层 vehicle 不同 → EVENT_CONFLICT。
 *   G4 真实契约校验：未知 kind / 非整数或超大 delta / 未知车辆一律拒绝不入账。
 *   G5 同车重复购买（不同 event_id）幂等：owned 已持有时不再扣款。
 *   G6 三设备最终拉取权益余额一致 + 断网重启持久队列 + 旧档备份恢复。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；不写生产数据、不扩权、不合并 main。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSharedGateway, TEST_FAMILY } from '../docs/r5/isolated-shared-gateway.mjs';
import { createControlledFetch } from '../docs/r5/official-sync-gate.mjs';
import { createSyncController } from '../docs/r5/family-sync-controller.mjs';

const ALLOW_M = 'r5.family-sync.migration-confirmed.v1';
const ALLOW_G = 'r5.family-sync.guardian-confirmed.v1';
function storage(over = {}) {
  const m = { [ALLOW_M]: 'true', [ALLOW_G]: 'true', ...over };
  return { getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _map: m };
}
const TX = (id, amount, kind, vehicle) => ({ id, amount, kind, reason: 'reviewg-test', at: Date.now(), vehicle_id: vehicle });
function localTx(st, txs, coins) {
  st.setItem('lrv2.garage.tx', JSON.stringify(txs));
  if (coins !== undefined) st.setItem('lrv2.garage.coins', JSON.stringify({ coins }));
}
function start(gw, device) {
  const st = storage();
  const cf = createControlledFetch({ baseUrl: gw.base(), fetchImpl: fetch });
  assert.equal(cf.ok, true, cf.reason);
  const c = createSyncController({ storage: st, fetchImpl: cf.fetch, baseUrl: gw.base(), deviceToken: device, expectedFamily: TEST_FAMILY });
  return c.join({ confirmReplace: true }).then(j => { assert.equal(j.status, 'RESTORED'); return { st, c }; });
}

test('G1 真实双回环 302：隔离端点 302 到生产模拟端点，真实 fetch 下目标零请求', async () => {
  let targetHits = 0;
  const target = http.createServer((req, res) => { targetHits++; res.writeHead(200, {'content-type':'application/json'}); res.end('{"status":"OK"}'); });
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  const targetBase = 'http://127.0.0.1:' + target.address().port + '/r5';
  // 隔离端点：任何请求都 302 到生产模拟端点
  const iso = http.createServer((req, res) => { res.writeHead(302, { location: targetBase + '/v1/racing/save/get' }); res.end(); });
  await new Promise(r => iso.listen(0, '127.0.0.1', r));
  const isoBase = 'http://127.0.0.1:' + iso.address().port + '/r5';
  try {
    const cf = createControlledFetch({ baseUrl: isoBase, fetchImpl: fetch }); // 真实 fetch，非假 fetch
    assert.equal(cf.ok, true);
    await assert.rejects(() => cf.fetch(isoBase + '/v1/racing/save/get', { headers: { 'x-r5-device': 'iso-device-mom' } }),
      /REDIRECT_FORBIDDEN_FETCH_ERROR/);
    assert.equal(targetHits, 0, '302 目标端点零请求（真实双回环）');
  } finally {
    await new Promise(r => { iso.closeAllConnections && iso.closeAllConnections(); iso.close(r); });
    await new Promise(r => { target.closeAllConnections && target.closeAllConnections(); target.close(r); });
  }
});

test('G2 真实生产 Host/Origin 请求被请求侧拒绝，零请求到目标', async () => {
  let targetHits = 0;
  const target = http.createServer((req, res) => { targetHits++; res.writeHead(200); res.end('{}'); });
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  const targetBase = 'http://127.0.0.1:' + target.address().port + '/r5';
  try {
    const cf = createControlledFetch({ baseUrl: targetBase, fetchImpl: fetch });
    assert.equal(cf.ok, true);
    // 生产 origin（不同 host/port）即便传入也被请求侧 origin 校验拒绝
    await assert.rejects(() => cf.fetch('https://normal-goose.example.com/r5/v1/racing/save/get', {}), /REQUEST_ORIGIN_MISMATCH/);
    assert.equal(targetHits, 0, '生产 origin 请求零到达目标');
  } finally { await new Promise(r => { target.closeAllConnections && target.closeAllConnections(); target.close(r); }); }
});

test('G3 顶层 vehicle 纳入指纹：同 id 顶层 vehicle 不同 → EVENT_CONFLICT', async () => {
  const gw = createSharedGateway({ initialCoins: 500 });
  await gw.listen();
  try {
    const post = (body) => fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' }, body: JSON.stringify(body) }).then(r => r.json());
    await post({ events: [{ event_id: 'veh-1', kind: 'race_reward', coin_delta: 10, vehicle: 'red' }] });
    const c = await post({ events: [{ event_id: 'veh-1', kind: 'race_reward', coin_delta: 10, vehicle: 'blue' }] });
    assert.equal(c.existing_event_conflicts, 1, '顶层 vehicle 变化判冲突');
    assert.ok(c.rejected_events.some(x => x.reason === 'EVENT_CONFLICT'));
    assert.equal(gw.balance(), 510, '冲突不入账');
  } finally { await gw.close(); }
});

test('G4 真实契约校验：未知 kind / 非法 delta / 未知车辆拒绝', async () => {
  const gw = createSharedGateway({ initialCoins: 500 });
  await gw.listen();
  try {
    const post = (body) => fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' }, body: JSON.stringify(body) }).then(r => r.json());
    const bad = await post({ events: [
      { event_id: 'bad-kind', kind: 'hacker_kind', coin_delta: 10 },
      { event_id: 'bad-delta', kind: 'race_reward', coin_delta: 1.5 },
      { event_id: 'huge-delta', kind: 'race_reward', coin_delta: 99999999 },
      { event_id: 'bad-veh', kind: 'purchase', coin_delta: -10, vehicle: 'unknown-kart' },
    ] });
    const reasons = bad.rejected_events.map(x => x.reason);
    assert.ok(reasons.includes('INVALID_KIND'));
    assert.ok(reasons.includes('INVALID_DELTA'));
    assert.ok(reasons.includes('UNKNOWN_VEHICLE'));
    assert.equal(bad.applied_events.length, 0, '非法事件零入账');
    assert.equal(gw.balance(), 500);
  } finally { await gw.close(); }
});

test('G5 同车重复购买（不同 event_id）幂等：owned 已持有不再扣款（真实目录价 2000）', async () => {
  const gw = createSharedGateway({ initialCoins: 5000 });
  await gw.listen();
  try {
    const post = (body) => fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-ipad' }, body: JSON.stringify(body) }).then(r => r.json());
    // REVIEW-H: 真实目录 tiger-kart 标价 2000，delta 必须为 -2000；-100 的臆造价应被拒。
    const wrong = await post({ events: [{ event_id: 'buy-wrong', kind: 'purchase', coin_delta: -100, vehicle: 'tiger-kart' }] });
    assert.equal(wrong.applied_events.length, 0, '臆造价格 -100 拒绝');
    assert.ok(wrong.rejected_events.some(x => x.reason === 'PURCHASE_PRICE_MISMATCH'));
    const a = await post({ events: [{ event_id: 'buy-1', kind: 'purchase', coin_delta: -2000, vehicle: 'tiger-kart' }] });
    assert.equal(a.applied_events.length, 1);
    const b = await post({ events: [{ event_id: 'buy-2', kind: 'purchase', coin_delta: -2000, vehicle: 'tiger-kart' }] });
    assert.equal(b.applied_events.length, 0, '同车重复购买不再次扣款');
    assert.ok(b.duplicate_events.some(x => x.reason === 'VEHICLE_ALREADY_OWNED'));
    assert.equal(gw.balance(), 3000, '仅扣一次真实标价 2000');
    assert.equal(gw.owned['tiger-kart'], true);
    assert.ok(gw.stableAdjudications.some(x => x.event_id === 'buy-2' && x.decision === 'VEHICLE_ALREADY_OWNED'), '稳定裁定留痕');
  } finally { await gw.close(); }
});

test('G6 三设备最终拉取权益余额一致 + 断网重启队列 + 旧档备份恢复', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen();
  try {
    const devices = ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad'];
    const created = [];
    for (const d of devices) created.push(await start(gw, d));
    // 三设备各入队一个真实金币事件并同步
    const rewards = [10, 20, 30];
    created.forEach(({ st }, i) => localTx(st, [TX('g6-race-' + i, rewards[i], 'race')], 100 + rewards[i]));
    created.forEach(({ c }) => c.capture());
    for (const { c } of created) { const r = await c.sync(); assert.equal(r.status, 'SYNCED'); }
    // 断网：同设备入队后用【抛错的 fetch】模拟断网，持久队列（JOURNAL）须保留未确认事件
    const st4 = storage();
    const cf4 = createControlledFetch({ baseUrl: gw.base(), fetchImpl: fetch });
    const c4a = createSyncController({ storage: st4, fetchImpl: cf4.fetch, baseUrl: gw.base(), deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
    assert.equal((await c4a.join({ confirmReplace: true })).status, 'RESTORED');
    localTx(st4, [TX('g6-offline-1', 5, 'race')], 105);
    c4a.capture();
    const journalBefore = JSON.parse(st4.getItem('lrv2.sync.journal.v1') || '{}');
    assert.ok((journalBefore.pending || []).some(e => e.event_id === 'g6-offline-1'), '断网事件进持久队列(JOURNAL)');
    // 断网 sync：fetch 抛错 → 状态非 SYNCED，队列仍保留
    const offlineFetch = async () => { throw new Error('NETWORK_OFFLINE'); };
    const c4off = createSyncController({ storage: st4, fetchImpl: offlineFetch, baseUrl: gw.base(), deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
    const off = await c4off.sync();
    assert.notEqual(off.status, 'SYNCED', '断网未确认');
    const journalAfter = JSON.parse(st4.getItem('lrv2.sync.journal.v1') || '{}');
    assert.ok((journalAfter.pending || []).some(e => e.event_id === 'g6-offline-1'), '断网后队列不丢失');
    // 重启（新 controller 复用同一 storage）后重放
    const cf2 = createControlledFetch({ baseUrl: gw.base(), fetchImpl: fetch });
    const c4b = createSyncController({ storage: st4, fetchImpl: cf2.fetch, baseUrl: gw.base(), deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
    const r4 = await c4b.sync();
    assert.equal(r4.status, 'SYNCED');
    // 三设备最终拉取权益余额一致（本地余额键 + 服务端权威 owned）
    const finals = [];
    for (const d of devices) {
      const cf = createControlledFetch({ baseUrl: gw.base(), fetchImpl: fetch });
      const st = storage();
      const c = createSyncController({ storage: st, fetchImpl: cf.fetch, baseUrl: gw.base(), deviceToken: d, expectedFamily: TEST_FAMILY });
      const j = await c.join({ confirmReplace: true });
      assert.equal(j.status, 'RESTORED');
      finals.push(JSON.parse(st.getItem('lrv2.garage.coins') || '{}').coins);
    }
    assert.equal(new Set(finals).size, 1, '三设备拉取余额一致: ' + JSON.stringify(finals));
    assert.equal(finals[0], 165, '余额=100+10+20+30+5');
    assert.equal(gw.balance(), 165, '服务端权威余额一致');
    // 旧档备份恢复
    const dirty = storage({ 'lrv2.garage.coins': JSON.stringify({ coins: 9999 }) });
    const cfd = createControlledFetch({ baseUrl: gw.base(), fetchImpl: fetch });
    const cd = createSyncController({ storage: dirty, fetchImpl: cfd.fetch, baseUrl: gw.base(), deviceToken: 'iso-device-ipad', expectedFamily: TEST_FAMILY });
    await cd.join({ confirmReplace: true });
    assert.equal(JSON.parse(dirty.getItem('lrv2.garage.coins')).coins, 165, '旧档 9999 不覆盖云端权威');
    assert.ok(Object.keys(dirty._map).some(k => k.startsWith('lrv2.garage.backup.cloud-restore.')), '恢复前不可变备份存在');
  } finally { await gw.close(); }
});
