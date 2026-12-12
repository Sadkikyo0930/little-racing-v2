/**
 * AGO-WB-REAL-002 — CROSS-DEVICE-INTEGRATE 针对性回归（2026-12-12，零真实网络）
 *
 * 授权/依据：SUPERVISOR-1419 `7646214181`
 *   ③「pickField 把明确空 items/fragments 当缺失可能复活已耗尽碎片，须区分缺字段与权威空值」
 *   ④「owned 并集须核实家庭归属及权益来源，不把任意本地车变云端权益」
 *   ⑤「补真实 revision 冲突重试、旧档备份恢复、时长合并及真实入口接线证据」
 *
 * 本套件只测客户端语义（合并 / 门禁 / 冲突重试 / 备份恢复），不碰生产、不写权威 ledger。
 * 基线：main 3b57b7e + a4c074ea 累积安全候选（同一树内容）上的增量改动。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, readLocalSave, writeLocalSave, buildPatch,
  mergeMonotonicMap, unionList, resolveOwned, localEntitlementEvidence,
} from '../docs/r5/r5-family-sync.mjs';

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

function seedDevice(over = {}) {
  const s = {
    'r5_device': 'iso-device-mom',
    'lrv2.garage.coins': JSON.stringify({ coins: 150, updatedAt: 1, appliedRewards: [] }),
    'lrv2.garage.owned': JSON.stringify({ red: true, moto: true }),
    'lrv2.garage.current': JSON.stringify({ vehicle: 'moto', updatedAt: 1 }),
    'lrv2.vehicle': 'moto',
    'lrv2.garage.rewards.story': JSON.stringify({ ch1: 3 }),
    'lrv2.garage.rewards.study': JSON.stringify({ d20261212: { minutes: 25 } }),
    'lrv2.garage.claims': JSON.stringify([{ id: 'c1' }]),
    'lrv2.garage.achievements': JSON.stringify({ firstWin: true }),
    'lrv2.garage.reward-ledger': JSON.stringify({ 'reward-1': 1 }),
    'littleRacingV2.story.chapter1': JSON.stringify({ state: 'done', updatedAt: 1 }),
    'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 1 }),
    'lrv2.garage.items': JSON.stringify({ boost: 2 }),
    'lrv2.garage.fragments': JSON.stringify({ kart_blue: 2 }),
    'lrv2.garage.tx': JSON.stringify([
      { id: 'tx-moto', kind: 'purchase', amount: -1500, reason: '购买车辆 moto' },
    ]),
    ...over,
  };
  return makeStorage(s);
}

/* ---------------- ③ 缺字段 vs 权威空值 ---------------- */

test('I-1 服务端缺 study → 本地学习记录保留（缺失≠清空）', () => {
  const st = seedDevice();
  const res = writeLocalSave(st, { revision: 2, coins_balance: 150, owned: { red: true, moto: true }, current_vehicle: 'moto' });
  assert.deepEqual(JSON.parse(st.getItem('lrv2.garage.rewards.study')), { d20261212: { minutes: 25 } });
  assert.equal(res.sources.study, 'local');
  assert.ok(res.preserved.includes('study'));
});

test('I-2 服务端显式空 fragments → 权威清空，不复活已耗尽碎片', () => {
  const st = seedDevice();
  const res = writeLocalSave(st, { revision: 3, coins_balance: 150, owned: { red: true, moto: true }, current_vehicle: 'moto', fragments: {} });
  assert.deepEqual(JSON.parse(st.getItem('lrv2.garage.fragments')), {}, 'fragments 必须被服务端空值清空');
  assert.equal(res.sources.fragments, 'server');
});

test('I-3 服务端显式空 items → 权威清空', () => {
  const st = seedDevice();
  writeLocalSave(st, { revision: 3, coins_balance: 150, owned: { red: true }, current_vehicle: 'red', items: {} });
  assert.deepEqual(JSON.parse(st.getItem('lrv2.garage.items')), {});
});

/* ---------------- ⑤ 时长 / 计数单调合并（不累加、不回退） ---------------- */

test('I-4 学习时长合并取较大者，不做累加也不回退', () => {
  const merged = mergeMonotonicMap(
    { d20261212: { minutes: 40 }, d20261213: { minutes: 10 } },
    { d20261212: { minutes: 25 } },
  );
  assert.deepEqual(merged.value, { d20261212: { minutes: 40 }, d20261213: { minutes: 10 } });
  assert.equal(merged.from, 'merge');
});

test('I-5 布尔完成标记取或，另一台设备缺该键不丢完成', () => {
  const merged = mergeMonotonicMap({ d1: { done: false } }, { d1: { done: true } });
  assert.equal(merged.value.d1.done, true);
});

test('I-6 claims 数组并集按 id 去重', () => {
  const u = unionList([{ id: 'c2' }, { id: 'c1' }], [{ id: 'c1' }, { id: 'c3' }]);
  assert.equal(u.length, 3);
  assert.deepEqual(u.map(x => x.id).sort(), ['c1', 'c2', 'c3']);
});

test('I-7 剧情章节只前进不后退（同步侧）', () => {
  const st = seedDevice();
  writeLocalSave(st, { revision: 4, coins_balance: 150, owned: { red: true, moto: true }, current_vehicle: 'moto', chapter1_state: 'playing' });
  assert.equal(JSON.parse(st.getItem('littleRacingV2.story.chapter1')).state, 'done');
});

/* ---------------- ④ owned 权益来源门禁 ---------------- */

test('I-8 本地臆造车 id 不得上传为云端权益（目录外直接拒）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, moto: true, 'ghost-car': true }) });
  const r = resolveOwned({}, readLocalSave(st));
  assert.equal(r.owned['ghost-car'], undefined);
  assert.ok(r.dropped.some(d => d.id === 'ghost-car' && d.reason === 'NOT_IN_VERIFIED_CATALOG'));
});

test('I-9 目录内车但无本地来源证据 → 不上传（防止注入变权益）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, 'monster-truck': true }) });
  const r = resolveOwned({}, readLocalSave(st));
  assert.equal(r.owned['monster-truck'], undefined);
  assert.ok(r.dropped.some(d => d.id === 'monster-truck' && d.reason === 'NO_LOCAL_ENTITLEMENT_EVIDENCE'));
});

test('I-10 目录内车 + 真实购买 tx → 允许上传；默认车 red 无需凭据', () => {
  const st = seedDevice();
  const ev = localEntitlementEvidence(readLocalSave(st));
  assert.ok(ev.ids.has('moto'));
  const r = resolveOwned({}, readLocalSave(st));
  assert.equal(r.owned.moto, true);
  assert.equal(r.owned.red, true);
  assert.equal(r.dropped.length, 0);
});

test('I-11 生日车恒不上传（本地注入也不进 patch）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, moto: true, 'birthday-star-6': true }) });
  const p = buildPatch(readLocalSave(st), { revision: 5, owned: {} });
  assert.equal(p.owned['birthday-star-6'], undefined);
});

/* ---------------- ⑤ revision 冲突重试 ---------------- */

function serverStub(script) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = String(url).replace(/^.*\/r5/, '');
    const body = JSON.parse(init.body || '{}');
    calls.push({ route, body });
    const step = script(route, body, calls);
    return { ok: true, status: 200, text: async () => JSON.stringify(step) };
  };
  return { fetchImpl, calls };
}

test('I-12 revision 冲突 → 重读最新存档并重建补丁后重试成功（并集保留对方新增）', async () => {
  let syncRound = 0;
  const { fetchImpl, calls } = serverStub((route) => {
    if (route === '/v1/racing/save/get') {
      return { status: 'OK', save: { revision: syncRound === 0 ? 1 : 2, coins_balance: 150,
        owned: { red: true, moto: true }, current_vehicle: 'moto',
        study: syncRound === 0 ? {} : { d20261212: { minutes: 40 } } } };
    }
    syncRound++;
    if (syncRound === 1) return { status: 'REVISION_CONFLICT', revision: 2 };
    return { status: 'APPLIED', revision: 3, applied_events: [], rejected_events: [],
      save: { revision: 3, coins_balance: 150, owned: { red: true, moto: true }, current_vehicle: 'moto',
        study: { d20261212: { minutes: 40 } }, fragments: {}, items: {} } };
  });
  const st = seedDevice();
  const sync = createFamilySync({ storage: st, fetchImpl, deviceToken: 'iso-device-mom', baseUrl: 'http://127.0.0.1:9/r5' });
  const out = await sync.sync();
  assert.equal(out.status, 'SYNCED', JSON.stringify(out));
  assert.equal(out.conflict_retries, 1);
  const syncPosts = calls.filter(c => c.route === '/v1/racing/save/sync');
  assert.equal(syncPosts.length, 2);
  assert.equal(syncPosts[1].body.expected_revision, 2, '第二次必须用重读到的 revision');
  assert.equal(syncPosts[1].body.patch.study.d20261212.minutes, 40, '重试补丁须含对方新增（并集基线已刷新）');
});

test('I-13 连续冲突两次 → 不假报 SYNCED，队列事件保留', async () => {
  const { fetchImpl } = serverStub((route) => {
    if (route === '/v1/racing/save/get') {
      return { status: 'OK', save: { revision: 7, coins_balance: 150, owned: { red: true }, current_vehicle: 'red' } };
    }
    return { status: 'REVISION_CONFLICT', revision: 7 };
  });
  const st = seedDevice({ 'lrv2.sync.queue': JSON.stringify({ events: [{ event_id: 'ev-keep', kind: 'grant', coin_delta: 1, payload: {} }] }) });
  const sync = createFamilySync({ storage: st, fetchImpl, deviceToken: 'iso-device-mom', baseUrl: 'http://127.0.0.1:9/r5' });
  const out = await sync.sync();
  assert.equal(out.status, 'REVISION_CONFLICT');
  assert.notEqual(out.status, 'SYNCED');
  const q = JSON.parse(st.getItem('lrv2.sync.queue'));
  assert.equal(q.events.length, 1);
});

/* ---------------- ⑤ 旧档备份恢复 ---------------- */

test('I-14 备份导出 → 篡改 → 恢复必须拒绝且零写入', async () => {
  const st = seedDevice();
  const sync = createFamilySync({ storage: st, fetchImpl: async () => { throw new Error('NO_NETWORK'); }, deviceToken: 'iso-device-mom' });
  const backup = await sync.exportRawBackup('mom');
  assert.ok(backup.keys.length >= 10);
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.keys[0].value = tampered.keys[0].value.replace('"', '" ');
  const bad = await sync.restoreRawBackup(tampered);
  assert.equal(bad.ok, false);
  assert.equal(bad.written, 0);
});

test('I-15 备份导出 → 清空 → 恢复逐字节还原（含 SHA256 校验）', async () => {
  const st = seedDevice();
  const sync = createFamilySync({ storage: st, fetchImpl: async () => { throw new Error('NO_NETWORK'); }, deviceToken: 'iso-device-mom' });
  const before = st.dump();
  const backup = await sync.exportRawBackup('mom');
  const scoped = backup.keys.map(k => k.key);
  for (const k of scoped) st.removeItem(k);
  const res = await sync.restoreRawBackup(backup);
  assert.equal(res.ok, true, JSON.stringify(res));
  const after = st.dump();
  for (const k of scoped) assert.equal(after[k], before[k], '键 ' + k + ' 必须逐字节还原');
});

test('I-16 设备私有键不在备份范围内（音量/画质不上传不还原）', async () => {
  const st = seedDevice({ 'littleRacingV2.music': '0.4', 'r5_device': 'iso-device-mom' });
  const sync = createFamilySync({ storage: st, fetchImpl: async () => { throw new Error('NO_NETWORK'); }, deviceToken: 'iso-device-mom' });
  const backup = await sync.exportRawBackup('mom');
  assert.equal(backup.keys.some(k => k.key === 'littleRacingV2.music'), false);
});
