/**
 * AGO-WB-REAL-002 / REVIEW-E 赛车真实事件接线验收（候选，未合并 main）
 *
 * 响应 SUPERVISOR REVIEW-E 7474774865 赛车阻断：
 *   E2 旧测试直接改余额非真实金币事件；E4 假服务直接返回 duplicate_events 且未真实提交重复事件。
 *   本测试用真实共享隔离 HTTP 网关 + 真实 createSyncController + 真实本地 tx 键：
 *     R1 本地 tx(lrv2.garage.tx) -> capture() 生成真实 event_id 入队 -> sync() 提交 -> 服务端权威应用；
 *     R2 旧档备份在新设备恢复后真实重放同一 event_id -> 服务端权威判 duplicate -> 金币不重复记账；
 *     R3 三设备（妈妈手机/外婆手机/iPad）共享网关，各自真实事件入队，设备凭证严格隔离；
 *     R4 未确认事件（网关关闭）保留队列，不被云余额覆盖丢失；
 *     R5 旧档恢复前不可变备份存在，恢复后金币=云端权威（不取 max）。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；浏览器/真机=null。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSharedGateway } from '../docs/r5/isolated-shared-gateway.mjs';

const FAMILY = 'r5-selftest-family';
const ALLOW_M = 'r5.family-sync.migration-confirmed.v1';
const ALLOW_G = 'r5.family-sync.guardian-confirmed.v1';
const { bootOfficialEntryIsolated } = await import('../docs/r5/official-entry-isolated.mjs');

function storage(over = {}) {
  const m = { [ALLOW_M]: 'true', [ALLOW_G]: 'true', ...over };
  return { getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _map: m };
}
const coinsOf = (st) => JSON.parse(st.getItem('lrv2.garage.coins') || '{}').coins;
function entry(base, st, device) {
  globalThis.__R5_ISOLATION_ACTIVE__ = true;
  const e = bootOfficialEntryIsolated({ baseUrl: base, fetchImpl: fetch, storage: st, deviceToken: device, family: FAMILY });
  assert.equal(e.ok, true, '隔离入口打开失败: ' + JSON.stringify(e.gate));
  return e;
}
async function start(base, device, over = {}) {
  const st = storage(over);
  const e = entry(base, st, device);
  const j = await e.controller.join({ confirmReplace: true });
  assert.equal(j.status, 'RESTORED', 'join 失败: ' + JSON.stringify(j));
  return { st, e };
}
// 真实本地交易写入真实存储键：比赛奖励/购买（负 delta）
const TX = (id, amount, kind) => ({ id, amount, kind, reason: 'isolated-test', at: Date.now() });
function localTx(st, txs, localCoins) {
  st.setItem('lrv2.garage.tx', JSON.stringify(txs));
  if (localCoins !== undefined) st.setItem('lrv2.garage.coins', JSON.stringify({ coins: localCoins }));
}
async function finish(gw) { if (gw) await gw.close(); globalThis.__R5_ISOLATION_ACTIVE__ = false; }

test('REVIEWE-R1 真实 tx -> capture 入队 -> sync 提交 -> 服务端权威应用金币', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen(); const base = gw.base();
  try {
    const { st, e } = await start(base, 'iso-device-mom');
    assert.equal(coinsOf(st), 100, '恢复后云端权威 100');
    // 本地未确认脏余额 777；服务端必须按真实事件重算为 100+50-20=130，不取 max
    localTx(st, [TX('race-iso-1', 50, 'race'), TX('purchase-iso-1', -20, 'purchase')], 777);
    e.controller.capture();
    assert.equal(e.controller.pending().length, 2, '真实事件已入队: ' + JSON.stringify(e.controller.pending()));
    const r = await e.controller.sync();
    assert.equal(r.status, 'SYNCED', 'sync 结果: ' + JSON.stringify(r));
    assert.equal(coinsOf(st), 130, '服务端权威应用 +50-20 = 130（非本地脏 777）');
    assert.equal(gw.balance(), 130, '服务端账本余额一致');
    assert.ok(gw.applied.some(x => x.event_id === 'race-iso-1'));
    assert.ok(gw.applied.some(x => x.event_id === 'purchase-iso-1'));
  } finally { await finish(gw); }
});

test('REVIEWE-R2 旧档重放同一 event_id -> 服务端判 duplicate -> 不重复记账', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen(); const base = gw.base();
  try {
    const { st, e } = await start(base, 'iso-device-grandma');
    localTx(st, [TX('race-dup-1', 60, 'race')], 160);
    e.controller.capture();
    const r1 = await e.controller.sync();
    assert.equal(r1.status, 'SYNCED');
    assert.equal(coinsOf(st), 160);
    // 真实重复：新设备先 join 云端基线，随后从旧档备份恢复含同一 id 的 tx，再次入队并真实提交
    const { e: e2, st: st2 } = await start(base, 'iso-device-ipad');
    localTx(st2, [TX('race-dup-1', 60, 'race')], 160); // 旧档备份恢复
    e2.controller.capture();
    assert.ok(e2.controller.pending().some(x => x.event_id === 'race-dup-1'), '旧档事件真实入队');
    const r2 = await e2.controller.sync();
    assert.equal(r2.status, 'SYNCED');
    assert.equal(coinsOf(st2), 160, '重复 event_id 不重复记账，仍为 160');
    assert.equal(gw.balance(), 160, '服务端余额仍 160');
    assert.equal(gw.applied.filter(x => x.event_id === 'race-dup-1').length, 1, '服务端账本只应用一次');
    assert.ok(gw.requestLog.filter(r => (r.event_ids || []).includes('race-dup-1')).length >= 2, '重复事件确实真实发出两次');
  } finally { await finish(gw); }
});

test('REVIEWE-R3 三设备真实事件入队 + 设备凭证严格隔离 + 共享网关', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen(); const base = gw.base();
  try {
    const devices = [
      { name: '妈妈手机 Safari', token: 'iso-device-mom', txid: 'race-mom-1', amt: 10 },
      { name: '外婆手机 PWA', token: 'iso-device-grandma', txid: 'race-grandma-1', amt: 20 },
      { name: 'iPad Safari', token: 'iso-device-ipad', txid: 'race-ipad-1', amt: 30 },
    ];
    for (const d of devices) {
      const { st, e } = await start(base, d.token);
      localTx(st, [TX(d.txid, d.amt, 'race')], 100 + d.amt);
      e.controller.capture();
      assert.ok(e.controller.pending().some(x => x.event_id === d.txid), d.name + ' 事件真实入队');
      const r = await e.controller.sync();
      assert.equal(r.status, 'SYNCED', d.name + ' 同步成功: ' + JSON.stringify(r));
    }
    for (const d of devices) assert.ok(gw.applied.some(x => x.event_id === d.txid), d.name + ' 事件已入账');
    assert.ok(gw.requestLog.every(r => ['iso-device-mom','iso-device-grandma','iso-device-ipad'].includes(r.device)),
      '所有请求仅携带隔离设备令牌');
    assert.equal(gw.balance(), 160, '共享权威余额 = 100+10+20+30');
  } finally { await finish(gw); }
});

test('REVIEWE-R4 网关关闭时未确认事件保留，不被云余额覆盖', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen(); const base = gw.base();
  try {
    const { st, e } = await start(base, 'iso-device-mom');
    localTx(st, [TX('race-offline-1', 40, 'race')], 140);
    e.controller.capture();
    await gw.close(); // 真实断网
    const r = await e.controller.sync();
    assert.notEqual(r.status, 'SYNCED', '离线不假报成功: ' + JSON.stringify(r));
    assert.ok(e.controller.pending().some(x => x.event_id === 'race-offline-1'), '未确认事件保留在队列');
    assert.equal(coinsOf(st), 140, '本地未确认余额不被云余额覆盖丢失');
  } finally { await finish(null); }
});

test('REVIEWE-R5 旧档恢复前不可变备份 + 金币=云端权威不取 max', async () => {
  const gw = createSharedGateway({ initialCoins: 100 });
  await gw.listen(); const base = gw.base();
  try {
    const { st } = await start(base, 'iso-device-ipad', { 'lrv2.garage.coins': JSON.stringify({ coins: 9999 }) });
    assert.equal(coinsOf(st), 100, '旧档 9999 不覆盖云端权威 100');
    const backups = Object.keys(st._map).filter(k => k.startsWith('lrv2.garage.backup.cloud-restore.'));
    assert.ok(backups.length >= 1, '恢复前不可变备份存在');
  } finally { await finish(gw); }
});
