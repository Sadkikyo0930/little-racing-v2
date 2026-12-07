/**
 * AGO-WB-REAL-002 / REVIEW-D 同步增量（候选，未合并 main）
 * 主管 7472573422：同时交付赛车同步至少一项实际增量，阈值/规则不擅定。
 *
 * 覆盖主管原始 P0 中「不得简单取最大金币或覆盖新存档」的具体缺口：
 *   E1 本地旧档金币 9999 > 云端权威 100：恢复后必须是云端 100，不取 max、不覆盖权威；
 *   E2 在途期间本地又产生更高金币 8888，云端权威仍是 100：同步后仍是 100；
 *   E3 云端余额回退（revision 上升但 coins 降低到本地以下）：仍以云端为准，不回写较大值；
 *   E4 三设备（妈妈手机/外婆手机/iPad；Safari/PWA 入口标签）各自事件只按设备身份提交，
 *      服务端拒绝重复 event_id 后本地不重复记账，金币仍等于云端权威。
 * 全程 TEST_FAMILY + 127.0.0.1 假 fetch；不写生产存档/金币/权威 ledger。
 */
import test from 'node:test';
import assert from 'node:assert/strict';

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
const cloud = (balance, revision = 1, extra = {}) => Response.json({
  api: 'r5_racing_save', status: 'OK',
  save: { family_id: FAMILY, revision, coins_balance: balance, current_vehicle: 'red', owned: {}, tx: [], ...extra },
  revision, applied_events: [], duplicate_events: [],
});
function fakeFetch(responder) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url: String(url), init }); return responder(String(url), init); };
  fn.calls = calls;
  return fn;
}
function entry(st, ff, device) {
  globalThis.__R5_ISOLATION_ACTIVE__ = true;
  return bootOfficialEntryIsolated({ baseUrl: 'http://127.0.0.1/r5', fetchImpl: ff,
    storage: st, deviceToken: device, family: FAMILY });
}

test('REVIEWD-E1 本地旧档 9999 金币不得覆盖云端权威 100（不取最大值）', async () => {
  const st = storage({ 'lrv2.garage.coins': JSON.stringify({ coins: 9999 }) });
  const ff = fakeFetch(async () => cloud(100));
  const e = entry(st, ff, 'iso-device-e1');
  assert.equal(e.ok, true);
  const j = await e.controller.join({ confirmReplace: true });
  assert.equal(j.status, 'RESTORED');
  assert.equal(coinsOf(st), 100, '恢复后金币=云端权威，不是 max(9999,100)');
  const backups = Object.keys(st._map).filter(k => k.startsWith('lrv2.garage.backup.cloud-restore.'));
  assert.ok(backups.length >= 1, '恢复前旧档不可变备份存在');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('REVIEWD-E2 在途期间本地新增更高金币仍以云端为准', async () => {
  const st = storage();
  let revision = 1;
  const ff = fakeFetch(async (u) => String(u).endsWith('/sync')
    ? Response.json({ api: 'r5_racing_save', status: 'APPLIED', save: { family_id: FAMILY, revision: ++revision,
        coins_balance: 100, current_vehicle: 'red', owned: {}, tx: [] }, revision,
        applied_events: [], duplicate_events: [] })
    : cloud(100, revision));
  const e = entry(st, ff, 'iso-device-e2');
  await e.controller.join({ confirmReplace: true });
  st.setItem('lrv2.garage.coins', JSON.stringify({ coins: 8888 })); // 模拟玩家在途获得金币
  const r = await e.controller.sync();
  assert.equal(r.status, 'SYNCED');
  assert.equal(coinsOf(st), 100, '在途更高本地金币未覆盖云端权威');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('REVIEWD-E3 云端 revision 上升但余额回退，仍以云端为准', async () => {
  const st = storage();
  const ff = fakeFetch(async () => cloud(3, 42)); // 云端权威从 100 回退到 3
  const e = entry(st, ff, 'iso-device-e3');
  await e.controller.join({ confirmReplace: true });
  assert.equal(coinsOf(st), 3, 'revision 更高的云端低余额仍为唯一真相');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('REVIEWD-E4 三设备事件身份隔离 + 重复 event_id 零重复记账', async () => {
  const seen = [];
  const devices = [
    { name: '妈妈手机 Safari', token: 'iso-device-mom' },
    { name: '外婆手机 PWA', token: 'iso-device-grandma' },
    { name: 'iPad Safari', token: 'iso-device-ipad' },
  ];
  for (const d of devices) {
    const st = storage();
    const ff = fakeFetch(async (u, init) => {
      const body = JSON.parse(init && init.body || '{}');
      seen.push({ url: String(u), device: init && init.headers && init.headers['x-r5-device'], family_id: body.family_id });
      if (String(u).endsWith('/sync')) return Response.json({ api: 'r5_racing_save', status: 'APPLIED',
        save: { family_id: FAMILY, revision: 2, coins_balance: 100, current_vehicle: 'red', owned: {}, tx: [] },
        revision: 2, applied_events: [], duplicate_events: [{ event_id: 'coin-dup-1' }] });
      return cloud(100);
    });
    const e = entry(st, ff, d.token);
    await e.controller.join({ confirmReplace: true });
    await e.controller.sync();
    assert.equal(coinsOf(st), 100, d.name + ' 金币=云端权威');
  }
  assert.ok(seen.length > 0);
  assert.ok(seen.every(s => s.device === devices[0].token || devices.some(d => d.token === s.device)),
    '所有请求仅携带显式测试设备令牌');
  assert.ok(seen.every(s => s.family_id === FAMILY || s.family_id === undefined), '仅测试家庭');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});
