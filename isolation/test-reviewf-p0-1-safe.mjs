/**
 * AGO-WB-REAL-002 / REVIEW-F 赛车安全回退修复验收（候选，未合并 main）
 *
 * 响应 SUPERVISOR REVIEW-F 7477287736 对 0262e515 的严重安全回退阻断。
 * 本测试直接断言被阻断候选删除的 09D 防护在正确候选（基于 a8d18722）中全部存在且真实生效：
 *   F1 静态安全守护：productionBlocked/gatewayBlocked/allowedBase/sync-retry/retainRejected/bridgeCloudCoins 全在；
 *   F2 生产 family / 缺参 / 任意 origin 默认拒绝，正式网关目标端点零请求；
 *   F3 严格 allowlist：未绑定设备 / 显式生产 family / 生产 origin 一律 403 且不入账；
 *   F4 同 event_id 不同 payload → EVENT_CONFLICT（非 duplicate），不重复入账；
 *   F5 负余额事件拒绝，不截断到 0 后仍确认；
 *   F6 真实并发：三设备同时提交不同事件，权威账本一致、无重复、无丢失；
 *   F7 车辆购买权益：purchase 负 delta 登记 owned，余额权威；
 *   F8 旧档恢复：本地脏 9999 不覆盖云端权威，冲突事件留存可审计。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；真实 createSyncController + 真实 HTTP 网关。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createSharedGateway, TEST_FAMILY, PRODUCTION_FAMILY } from '../docs/r5/isolated-shared-gateway.mjs';
import { createSyncController, TEST_FAMILY as CTRL_TEST_FAMILY, PRODUCTION_FAMILY as CTRL_PROD_FAMILY } from '../docs/r5/family-sync-controller.mjs';
import { evaluateOfficialGate, createControlledFetch } from '../docs/r5/official-sync-gate.mjs';

const ROOT = new URL('../docs/r5/family-sync-controller.mjs', import.meta.url);
const ALLOW_M = 'r5.family-sync.migration-confirmed.v1';
const ALLOW_G = 'r5.family-sync.guardian-confirmed.v1';
function storage(over = {}) {
  const m = { [ALLOW_M]: 'true', [ALLOW_G]: 'true', ...over };
  return { getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _map: m };
}
const coinsOf = st => JSON.parse(st.getItem('lrv2.garage.coins') || '{}').coins;
const TX = (id, amount, kind, vehicle) => ({ id, amount, kind, reason: 'reviewf-test', at: Date.now(), vehicle_id: vehicle });
function localTx(st, txs, localCoins) {
  st.setItem('lrv2.garage.tx', JSON.stringify(txs));
  if (localCoins !== undefined) st.setItem('lrv2.garage.coins', JSON.stringify({ coins: localCoins }));
}
function makeController(st, base, device, expectedFamily = CTRL_TEST_FAMILY) {
  const cf = createControlledFetch({ baseUrl: base, fetchImpl: fetch });
  assert.equal(cf.ok, true, '受控 fetch 打开失败: ' + cf.reason);
  return createSyncController({ storage: st, fetchImpl: cf.fetch, baseUrl: base,
    deviceToken: device, expectedFamily });
}
async function start(gw, device, over = {}) {
  const st = storage(over);
  const c = makeController(st, gw.base(), device);
  const j = await c.join({ confirmReplace: true });
  assert.equal(j.status, 'RESTORED', 'join 失败: ' + JSON.stringify(j));
  return { st, c };
}

test('F1 静态安全守护：09D 四大防护在正确候选全部存在', () => {
  const src = fs.readFileSync(ROOT, 'utf8');
  for (const kw of ['productionBlocked', 'gatewayBlocked', 'allowedBase',
    "from './sync-retry.mjs'", 'retainRejected', 'bridgeCloudCoins', 'replayRejected',
    'ISOLATION_FAMILY_DENIED', 'CREDENTIAL_TARGET_NOT_ALLOWLISTED']) {
    assert.ok(src.includes(kw), '缺失安全守护: ' + kw);
  }
  // 不得恢复正式网关默认 fallback（0262e515 的回退）
  assert.ok(!/const base = baseUrl \|\| 'https:\/\/normal-goose/.test(src), '不得默认 fallback 到正式网关');
  // ID 归一修复仍在
  assert.ok(src.includes('confirmedIds'), 'ID 归一修复缺失');
  // 被阻断候选的裸回退写法不得出现
  assert.ok(!/journal\.quarantined\.push\(\{\s*event: copy\(journal\.pending\.find/.test(src), '拒绝事件未走 retainRejected');
});

test('F2 生产 family / 缺参 / 任意 origin 默认拒绝；正式网关端点零请求', async () => {
  // 注入一个「伪正式网关」端点，任何到达它的请求都记录；正确候选永不触达
  let prodHits = 0;
  const prod = http.createServer((req, res) => { prodHits++; res.writeHead(200, {'content-type':'application/json'}); res.end('{}'); });
  await new Promise(r => prod.listen(0, '127.0.0.1', r));
  const prodBase = 'http://127.0.0.1:' + prod.address().port + '/r5';
  try {
    // 生产 family：controller 直接拒绝（SYNC_DISABLED_PROD），不发任何请求
    const st1 = storage();
    const c1 = createSyncController({ storage: st1, fetchImpl: fetch, baseUrl: prodBase,
      deviceToken: 'iso-device-mom', expectedFamily: CTRL_PROD_FAMILY });
    const j1 = await c1.join({ confirmReplace: true });
    assert.equal(j1.status, 'SYNC_DISABLED_PROD');
    // 缺 deviceToken：受控门禁不开（显式内存 storage，避免基线 denyStorage 干扰）
    const memStore = storage();
    const gate = evaluateOfficialGate({ baseUrl: prodBase, family: TEST_FAMILY, deviceToken: '', storage: memStore });
    assert.equal(gate.ok, false);
    assert.equal(gate.checks.deviceTokenPresent, false);
    // 任意 origin（非白名单）：受控门禁拒绝
    const gate2 = evaluateOfficialGate({ baseUrl: 'https://evil.example.com/r5', family: TEST_FAMILY, deviceToken: 'iso-device-mom', storage: memStore });
    assert.equal(gate2.ok, false);
    assert.equal(gate2.checks.controlledBase, false);
    // transport 层拒绝重定向到生产
    const cf = createControlledFetch({ baseUrl: prodBase, fetchImpl: async (url, init) => ({ status: 302, redirected: true, url: prodBase, ok: true, text: async () => '' }) });
    await assert.rejects(() => cf.fetch(prodBase + '/v1/racing/save/get', {}), /REDIRECT_FORBIDDEN/);
    assert.equal(prodHits, 0, '伪正式网关端点零请求');
  } finally { await new Promise(r => { if (prod.closeAllConnections) prod.closeAllConnections(); prod.close(r); }); }
});

test('F3 严格 allowlist：未绑定设备 / 显式生产 family / 生产 origin 一律拒绝且不入账', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen();
  try {
    const post = async (path, device, body) => {
      const r = await fetch(gw.base() + path, { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-r5-device': device }, body: JSON.stringify(body) });
      return { status: r.status, j: await r.json() };
    };
    const ev = { event_id: 'allow-1', kind: 'race_reward', coin_delta: 50 };
    const r1 = await post('/v1/racing/save/sync', 'unknown-device', { events: [ev] });
    assert.equal(r1.status, 403); assert.equal(r1.j.error, 'DEVICE_NOT_BOUND');
    const r2 = await post('/v1/racing/save/sync', 'iso-device-mom', { family_id: PRODUCTION_FAMILY, events: [ev] });
    assert.equal(r2.status, 403); assert.equal(r2.j.error, 'PRODUCTION_FAMILY_DENIED');
    const r3 = await post('/v1/racing/save/sync', 'iso-device-mom', { family_id: 'some-other-family', events: [ev] });
    assert.equal(r3.status, 403); assert.equal(r3.j.error, 'FAMILY_NOT_ALLOWLISTED');
    assert.equal(gw.balance(), 100, '被拒请求零入账');
    assert.equal(gw.applied.length, 0);
  } finally { await gw.close(); }
});

test('F4 同 event_id 不同 payload → EVENT_CONFLICT（非 duplicate），不重复入账', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen();
  try {
    const post = async (body) => {
      const r = await fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' }, body: JSON.stringify(body) });
      return r.json();
    };
    const a = await post({ events: [{ event_id: 'conflict-1', kind: 'race_reward', coin_delta: 50, payload: { txId: 'conflict-1' } }] });
    assert.equal(a.status, 'APPLIED'); assert.equal(a.applied_events.length, 1);
    // 同 id 完全同 payload → duplicate
    const b = await post({ events: [{ event_id: 'conflict-1', kind: 'race_reward', coin_delta: 50, payload: { txId: 'conflict-1' } }] });
    assert.equal(b.duplicate_events.length, 1); assert.equal(b.rejected_events.length, 0);
    // 同 id 不同 coin_delta → EVENT_CONFLICT
    const c = await post({ events: [{ event_id: 'conflict-1', kind: 'race_reward', coin_delta: 999, payload: { txId: 'conflict-1' } }] });
    assert.equal(c.existing_event_conflicts, 1);
    assert.ok(c.rejected_events.some(r => r.event_id === 'conflict-1' && r.reason === 'EVENT_CONFLICT'));
    assert.equal(c.duplicate_events.length, 0, '冲突不得当 duplicate');
    assert.equal(gw.balance(), 150, '冲突不重复入账');
    assert.equal(gw.conflicts.length, 1);
  } finally { await gw.close(); }
});

test('F5 负余额事件拒绝，不截断到 0 后仍确认', async () => {
  const gw = createSharedGateway({ initialCoins: 10 });
  await gw.listen();
  try {
    const r = await fetch(gw.base() + '/v1/racing/save/sync', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' },
      body: JSON.stringify({ events: [{ event_id: 'neg-1', kind: 'purchase', coin_delta: -50, vehicle: 'tiger' }] }) });
    const j = await r.json();
    assert.equal(j.applied_events.length, 0);
    assert.ok(j.rejected_events.some(x => x.reason === 'BALANCE_WOULD_GO_NEGATIVE'));
    assert.equal(gw.balance(), 10, '余额不得被截断为 0 后确认');
    assert.equal(gw.owned.tiger, undefined, '负余额拒绝后不得登记车辆权益');
  } finally { await gw.close(); }
});

test('F6 真实并发：三设备同时提交不同事件，权威账本一致无重复无丢失', async () => {
  const gw = createSharedGateway({ initialCoins: 100, delayMs: 10 });
  await gw.listen();
  try {
    const devices = [
      { token: 'iso-device-mom', txid: 'race-mom-1', amt: 10 },
      { token: 'iso-device-grandma', txid: 'race-grandma-1', amt: 20 },
      { token: 'iso-device-ipad', txid: 'race-ipad-1', amt: 30 },
    ];
    const posts = devices.map(d => async () => {
      const { st, c } = await start(gw, d.token);
      localTx(st, [TX(d.txid, d.amt, 'race')], 100 + d.amt);
      c.capture();
      const r = await c.sync();
      return { d, r, st, c };
    });
    const results = await Promise.all(posts.map(f => f()));
    for (const { d, r } of results) assert.equal(r.status, 'SYNCED', d.token + ' 并发同步: ' + JSON.stringify(r));
    assert.equal(gw.balance(), 160, '并发后权威余额 = 100+10+20+30');
    for (const d of devices) assert.ok(gw.applied.some(x => x.event_id === d.txid), d.txid + ' 入账');
    assert.equal(new Set(gw.applied.map(x => x.event_id)).size, 3, '无重复入账');
  } finally { await gw.close(); }
});

test('F7 车辆购买权益：purchase 真实目录价负 delta 登记 owned，余额权威', async () => {
  const gw = createSharedGateway({ initialCoins: 3000 });
  await gw.listen();
  try {
    const { st, c } = await start(gw, 'iso-device-mom');
    // REVIEW-H: tiger-kart 真实目录标价 2000，臆造价 -100 应被拒。
    localTx(st, [TX('purchase-tiger-1', -2000, 'purchase', 'tiger-kart')], 3000);
    c.capture();
    const r = await c.sync();
    assert.equal(r.status, 'SYNCED');
    assert.equal(coinsOf(st), 1000, '购买后余额权威 1000');
    assert.equal(gw.balance(), 1000);
    assert.equal(gw.owned['tiger-kart'], true, '购买权益登记在服务端权威 owned');
  } finally { await gw.close(); }
});

test('F8 旧档恢复：本地脏 9999 不覆盖云端权威，冲突事件留存可审计', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen();
  try {
    const st = storage({ 'lrv2.garage.coins': JSON.stringify({ coins: 9999 }) });
    const c = makeController(st, gw.base(), 'iso-device-ipad');
    const j = await c.join({ confirmReplace: true });
    assert.equal(j.status, 'RESTORED');
    assert.equal(coinsOf(st), 100, '旧档 9999 不覆盖云端权威 100');
    const backups = Object.keys(st._map).filter(k => k.startsWith('lrv2.garage.backup.cloud-restore.'));
    assert.ok(backups.length >= 1, '恢复前不可变备份存在');
    // 制造一个被拒事件，确认 retainRejected 留存完整事件（不静默丢弃）
    localTx(st, [TX('bad-id-!!!', 5, 'race')], 100);
    c.capture();
    const r = await c.sync();
    assert.ok(c.quarantined().length >= 1, '被拒事件留存: ' + JSON.stringify(c.quarantined()));
  } finally { await gw.close(); }
});
