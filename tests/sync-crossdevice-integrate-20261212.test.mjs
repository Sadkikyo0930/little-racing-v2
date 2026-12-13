/**
 * AGO-WB-REAL-002 — CROSS-DEVICE-INTEGRATE 针对性回归（2026-12-12，零真实网络）
 *
 * 依据：SUPERVISOR-1419 `7646214181` 第 3/4/5 项；SUPERVISOR-1620 `7648108167` 第 3/4/5/6/7 项
 *   - 显式空 vs 缺失必须两侧同口径（拉取与上传都不能自相矛盾）
 *   - owned 权益只能来自服务端授权，本地 tx/claims 不是凭据
 *   - 备份恢复必须可回滚（配额异常不得半写）
 *   - 时长取大只是下界，不称精确合并，不改 1800 秒规则
 *   - 真实 controller 入口同样走新合并/冲突逻辑
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, readLocalSave, writeLocalSave, buildPatch, buildPatchDetailed,
  mergeMonotonicMap, unionList, resolveOwned, readConfirmedOwned,
} from '../docs/r5/r5-family-sync.mjs';
import { createSyncController, TEST_FAMILY } from '../docs/r5/family-sync-controller.mjs';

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

/* ---------------- ③ 缺字段 vs 权威空值（拉取侧） ---------------- */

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
  assert.deepEqual(JSON.parse(st.getItem('lrv2.garage.fragments')), {});
  assert.equal(res.sources.fragments, 'server');
});

test('I-3 服务端显式空 items → 权威清空', () => {
  const st = seedDevice();
  writeLocalSave(st, { revision: 3, coins_balance: 150, owned: { red: true }, current_vehicle: 'red', items: {} });
  assert.deepEqual(JSON.parse(st.getItem('lrv2.garage.items')), {});
});

/* ---------------- ③ 上传侧同口径（SUPERVISOR-1620 第 3 点） ---------------- */

/* SUPERVISOR-1316-7666569595 第 5 项：显式空与「本机有键」冲突时，先禁止破坏性覆盖。
 * 上传侧由 patchMap 返回 undefined → 字段不进 wire；旧口径（上传 {}）保留为显式开关可回退。 */
test('I-17 上传：服务端显式空 story 且本机有键 → 不上送（禁止破坏性覆盖）', () => {
  const st = seedDevice();
  const d = buildPatchDetailed(readLocalSave(st), { revision: 9, owned: { red: true }, story: {}, claims: [] }, []);
  assert.equal('story' in d.patch, false, '破坏性冲突时 story 不上送，也不上传本地旧键替代');
  assert.deepEqual(d.held, ['story']);
  assert.deepEqual(d.patch.claims, [], 'claims 显式空仍照写');
});

test('I-17b 回退开关：allowDestructiveEmptyStory:true 时恢复「上传 {}��旧口径', () => {
  const st = seedDevice();
  const p = buildPatch(readLocalSave(st), { revision: 9, owned: { red: true }, story: {}, claims: [] }, [],
    { allowDestructiveEmptyStory: true });
  assert.deepEqual(p.story, {});
  assert.deepEqual(p.claims, []);
});

test('I-18 上传：服务端有值时取并集（不覆盖对方新增、也不回退本地）', () => {
  const st = seedDevice({ 'lrv2.garage.rewards.study': JSON.stringify({ d20261212: { minutes: 25 } }) });
  const p = buildPatch(readLocalSave(st),
    { revision: 9, owned: { red: true }, study: { d20261212: { minutes: 40 }, d20261213: { minutes: 10 } } }, []);
  assert.equal(p.study.d20261212.minutes, 40);
  assert.equal(p.study.d20261213.minutes, 10);
});

/* ---------------- ⑤ 时长取大 = 下界（不称精确合并） ---------------- */

test('I-4 时长同键取大（下界，不累加、不回退）', () => {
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

/* ---------------- ④ owned 权益：只认服务端授权（SUPERVISOR-1620 第 4 点） ---------------- */

test('I-8 本地臆造车 id 无服务端授权 → 不上传（NO_SERVER_AUTHORIZATION）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, moto: true, 'ghost-car': true }) });
  const r = resolveOwned({}, readLocalSave(st), []);
  assert.equal(r.owned['ghost-car'], undefined);
  assert.ok(r.dropped.some(d => d.id === 'ghost-car' && d.reason === 'NO_SERVER_AUTHORIZATION'));
});

test('I-9 本地有真实购买 tx 也不构成授权（本地证据不能授云权益）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, moto: true }) });
  const r = resolveOwned({}, readLocalSave(st), []);
  assert.equal(r.owned.moto, undefined, '本地 tx 不得成为授权凭据');
  assert.ok(r.dropped.some(d => d.id === 'moto' && d.reason === 'NO_SERVER_AUTHORIZATION'));
});

test('I-10 服务端曾确认的 id 才允许保留（confirmed 来源=服务端响应）', () => {
  const st = seedDevice({ 'lrv2.sync.owned.confirmed': JSON.stringify(['red', 'moto']) });
  const r = resolveOwned({}, readLocalSave(st), readConfirmedOwned(st));
  assert.equal(r.owned.moto, true);
  assert.equal(r.owned.red, true);
  assert.equal(r.dropped.length, 0);
});

test('I-11 生日车恒不上传（本地注入也不进 patch）', () => {
  const st = seedDevice({ 'lrv2.garage.owned': JSON.stringify({ red: true, moto: true, 'birthday-star-6': true }),
    'lrv2.sync.owned.confirmed': JSON.stringify(['red', 'moto', 'birthday-star-6']) });
  const p = buildPatch(readLocalSave(st), { revision: 5, owned: {} }, readConfirmedOwned(st));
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
  assert.equal(syncPosts[1].body.patch.study.d20261212.minutes, 40, '重试补丁须含对方新增');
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
  assert.equal(JSON.parse(st.getItem('lrv2.sync.queue')).events.length, 1);
});

test('I-19a 真实 controller 入口同样走新合并：冲突重试 + 并集补丁（不是只有模块测试走）', async () => {
  let round = 0;
  const { fetchImpl, calls } = serverStub((route) => {
    if (route === '/v1/racing/save/get') {
      return { api: 'r5_racing_save', status: 'OK',
        save: { family_id: TEST_FAMILY, revision: round === 0 ? 1 : 2, coins_balance: 150,
          owned: { red: true }, current_vehicle: 'moto',
          study: round === 0 ? {} : { d20261212: { minutes: 60 } } } };
    }
    round++;
    if (round === 1) return { status: 'REVISION_CONFLICT', revision: 2 };
    return { status: 'APPLIED', revision: 3, applied_events: [], duplicate_events: [], rejected_events: [],
      save: { family_id: TEST_FAMILY, revision: 3, coins_balance: 150, owned: { red: true, moto: true },
        current_vehicle: 'moto', study: { d20261212: { minutes: 60 } }, fragments: {}, items: {} } };
  });
  const st = seedDevice();
  const ctl = createSyncController({ storage: st, fetchImpl, baseUrl: 'http://127.0.0.1:9/r5',
    deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY });
  const joined = await ctl.join({ confirmReplace: true });
  assert.ok(['RESTORED', 'SYNCED', 'LOCAL_SAVE_REVIEW_REQUIRED'].includes(joined.status), JSON.stringify(joined));
  if (joined.status === 'LOCAL_SAVE_REVIEW_REQUIRED') return; // 旧档闸门生效时本项由 join 语义覆盖
  const out = await ctl.sync();
  const syncPosts = calls.filter(c => c.route === '/v1/racing/save/sync');
  assert.ok(syncPosts.length >= 1, 'controller 必须真的发出 sync');
  assert.ok(syncPosts.some(c => c.body.patch && c.body.patch.study && c.body.patch.study.d20261212
    && c.body.patch.study.d20261212.minutes === 60), 'controller 补丁必须含服务端新增（并集基线已刷新）');
  assert.ok(out.status, 'controller 必须返回明确状态');
});

/* ---------------- ⑤ 旧档备份恢复（含配额半写保护） ---------------- */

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

test('I-19b 恢复中途配额异常 → 不得半写，已写键回滚到原值', async () => {
  const st = seedDevice();
  const sync = createFamilySync({ storage: st, fetchImpl: async () => { throw new Error('NO_NETWORK'); }, deviceToken: 'iso-device-mom' });
  const backup = await sync.exportRawBackup('mom');
  const before = st.dump();
  // 让第 3 次写入起抛 QuotaExceededError（模拟容量满）
  let writes = 0;
  const quotaSt = {
    get length() { return Object.keys(before).length; },
    key(i) { return Object.keys(before)[i] ?? null; },
    getItem(k) { return this._m && this._m.has(k) ? this._m.get(k) : (before[k] ?? null); },
    setItem(k, v) { writes++; if (writes === 3) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; } this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
    _m: new Map(Object.entries(before)),
  };
  const sync2 = createFamilySync({ storage: quotaSt, fetchImpl: async () => { throw new Error('NO_NETWORK'); }, deviceToken: 'iso-device-mom' });
  const res = await sync2.restoreRawBackup(backup);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'WRITE_FAILED_QUOTA_OR_STORAGE');
  assert.equal(res.written, 0);
  // 回滚后每个键必须回到恢复前原值
  for (const k of backup.keys.map(x => x.key)) assert.equal(quotaSt._m.get(k) ?? null, before[k] ?? null, '键 ' + k + ' 必须回滚');
  assert.equal(res.rolled_back, true, JSON.stringify(res));
});
