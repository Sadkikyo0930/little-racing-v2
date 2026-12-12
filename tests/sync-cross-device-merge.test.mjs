/**
 * P0-1 跨设备同步 · 学习/剧情/认领记录的跨设备合并（L3：真实 HTTP 往返，非内存模拟）
 *
 * 断言对象：
 *   - docs/r5/r5-family-sync.mjs   buildPatch(local, serverSave) / writeLocalSave() / mergeMonotonicMap()
 *   - docs/r5/family-sync-controller.mjs   三设备真实同步链路（journal + capture + sync + writeLocalSave）
 *   - tests/fixtures/isolated-shared-gateway.mjs  patchMode='replace' | 'union' 两种服务端语义
 *
 * 为什么要两种服务端语义：生产服务端对 `patch` 各字段到底是「整块替换」还是「并集」**没有验证过**
 * （生产只读通道不在会话内，见 docs/r5/SYNC-CROSS-DEVICE-MERGE.md §5）。所以客户端不能假设其一：
 * 本测试证明「客户端先并集再上传」在两种语义下都不丢记录，而旧实现（只按本地那份上传）在 replace
 * 语义下会丢。全部走 127.0.0.1 隔离网关 + TEST_FAMILY，不触碰生产存档/金币/权威 ledger。
 */
import assert from 'node:assert/strict';
import { createSharedGateway, TEST_FAMILY } from './fixtures/isolated-shared-gateway.mjs';
import { buildPatch, writeLocalSave, readLocalSave, mergeMonotonicMap, unionList }
  from '../docs/r5/r5-family-sync.mjs';
import { createFamilySync } from '../docs/r5/r5-family-sync.mjs';
import { createSyncController } from '../docs/r5/family-sync-controller.mjs';

let pass = 0, fail = 0;
const ok = (id, desc, fn) => {
  try { const r = fn(); if (r && typeof r.then === 'function') throw new Error('ASYNC_TEST_USE_AWAIT'); pass++; console.log('  OK   ' + id + ' ' + desc); }
  catch (e) { fail++; console.log('  FAIL ' + id + ' ' + desc + ' :: ' + e.message); }
};
const okA = async (id, desc, fn) => {
  try { await fn(); pass++; console.log('  OK   ' + id + ' ' + desc); }
  catch (e) { fail++; console.log('  FAIL ' + id + ' ' + desc + ' :: ' + e.message); }
};

const memory = (initial = {}) => {
  const m = new Map(Object.entries(initial));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), get length() { return m.size; }, key: i => [...m.keys()][i],
    dump: () => Object.fromEntries(m) };
};
const J = (storage, k, d) => { try { const v = storage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };

/* 旧实现（上一版候选 / main 的等价形）逐字符照抄：patch 只按本地那份构造 */
function legacyBuildPatch(local) {
  const l = local;
  const owned = Object.assign({}, l.owned);
  let current = (l.current && l.current.vehicle) || 'red';
  return {
    owned, current_vehicle: current,
    chapter1_state: (l.chapter1 && l.chapter1.state) || 'idle',
    chapter2_state: (l.chapter2 && l.chapter2.state) || 'idle',
    story: l.story || {}, study: l.study || {}, achievements: l.achievements || {},
    reward_ledger: l.rewardLedger || {}, claims: l.claims || [],
    coin_rewards: (l.coins && l.coins.appliedRewards) || [],
  };
}

const DEVICES = { mom: 'iso-device-mom', grandma: 'iso-device-grandma', ipad: 'iso-device-ipad' };
const seededJournal = () => JSON.stringify({ joined: true, seen: [], pending: [], current: 'red', currentDirty: false, quarantined: [] });

/* 一台设备：带本地记录 + 已配对（journal joined） → 模拟「日常在用的第二台设备」 */
const deviceStorage = (extra = {}) => memory(Object.assign({
  'lrv2.sync.journal.v1': seededJournal(),
  'lrv2.garage.coins': JSON.stringify({ coins: 100, updatedAt: 1, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({}),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 1 }),
  'lrv2.garage.tx': JSON.stringify([]),
  'lrv2.garage.rewards.story': JSON.stringify({}),
  'lrv2.garage.rewards.study': JSON.stringify({}),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'idle' }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle' }),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.items': JSON.stringify({}),
}, extra));

const controllerFor = (storage, device, baseUrl) => createSyncController({
  storage, baseUrl, deviceToken: device, expectedFamily: TEST_FAMILY,
});

async function withGateway(opts, fn) {
  const gw = createSharedGateway(opts);
  const port = await gw.listen();
  try { return await fn(gw, 'http://127.0.0.1:' + port + '/r5'); }
  finally { await gw.close(); }
}

/* ============ A. 契约层 A/B：同一 HTTP 网关，两种客户端 patch ============ */
console.log('== A. patch 上传语义 A/B（真实 127.0.0.1 网关，patchMode=replace） ==');
await okA('CM-1', 'A/B：旧客户端（只按本地那份上传）在 replace 语义下抹掉另一台设备的学习/剧情记录', async () => {
  await withGateway({ patchMode: 'replace' }, async (gw, base) => {
    // mom 先写两条学习记录并同步
    const mom = createFamilySync({ storage: deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }) }),
      fetchImpl: fetch, baseUrl: base, deviceToken: DEVICES.mom });
    const r1 = await mom.sync();
    assert.equal(r1.status, 'SYNCED', 'mom 首次同步应成功: ' + JSON.stringify(r1));
    const afterMom = gw.patchFields().study;
    assert.equal(Object.prototype.hasOwnProperty.call(afterMom, '2026-12-10'), true);

    // grandma 本地只有自己那天的记录（还没拉到 mom 的）→ 旧客户端上传
    const grandmaLocal = readLocalSave(deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }) }));
    const res = await fetch(base + '/v1/racing/save/sync', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-r5-device': DEVICES.grandma },
      body: JSON.stringify({ expected_revision: gw.revision(), events: [], patch: Object.assign(legacyBuildPatch(grandmaLocal), { family: undefined }) }),
    }).then(r => r.json());
    assert.equal(res.status, 'APPLIED');
    const study = gw.patchFields().study;
    assert.equal(study['2026-12-10'], undefined, '旧客户端下 mom 的 12-10 记录应被抹掉（缺陷复现）');
    assert.deepEqual(study['2026-12-11'], { minutes: 30 });
  });
});

await okA('CM-2', '新客户端（patch 以服务端状态为基线取并集）在 replace 语义下不丢任何一条记录', async () => {
  await withGateway({ patchMode: 'replace' }, async (gw, base) => {
    const mom = createFamilySync({ storage: deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }),
      'lrv2.garage.rewards.story': JSON.stringify({ ch1_node3: true }) }),
      fetchImpl: fetch, baseUrl: base, deviceToken: DEVICES.mom });
    assert.equal((await mom.sync()).status, 'SYNCED');
    const grandma = createFamilySync({ storage: deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }),
      'lrv2.garage.claims': JSON.stringify([{ id: 'c-g' }]) }),
      fetchImpl: fetch, baseUrl: base, deviceToken: DEVICES.grandma });
    assert.equal((await grandma.sync()).status, 'SYNCED');
    const study = gw.patchFields().study;
    assert.deepEqual(Object.keys(study).sort(), ['2026-12-10', '2026-12-11'], '两台设备的学习记录都应留在服务端');
    assert.equal(gw.patchFields().story.ch1_node3, true);
    assert.deepEqual(gw.patchFields().claims.map(c => c.id).sort(), ['c-g']);
  });
});

await okA('CM-3', 'union 语义下新旧客户端都不丢（客户端并集是幂等的，不放大记录）', async () => {
  for (const client of ['legacy', 'new']) {
    await withGateway({ patchMode: 'union' }, async (gw, base) => {
      const mom = createFamilySync({ storage: deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }) }),
        fetchImpl: fetch, baseUrl: base, deviceToken: DEVICES.mom });
      assert.equal((await mom.sync()).status, 'SYNCED');
      if (client === 'legacy') {
        const gLocal = readLocalSave(deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }) }));
        await fetch(base + '/v1/racing/save/sync', { method: 'POST',
          headers: { 'content-type': 'application/json', 'x-r5-device': DEVICES.grandma },
          body: JSON.stringify({ expected_revision: gw.revision(), events: [], patch: legacyBuildPatch(gLocal) }) }).then(r => r.json());
      } else {
        const grandma = createFamilySync({ storage: deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }) }),
          fetchImpl: fetch, baseUrl: base, deviceToken: DEVICES.grandma });
        assert.equal((await grandma.sync()).status, 'SYNCED');
      }
      assert.deepEqual(Object.keys(gw.patchFields().study).sort(), ['2026-12-10', '2026-12-11'], client);
    });
  }
});

/* ============ B. 三设备真实链路（controller 全链路） ============ */
console.log('== B. 三设备真实同步链路（mom / grandma 已配对 + iPad 首次加入） ==');
await okA('CM-4', 'mom 写 12-10、grandma 写 12-11 后，新加入的 iPad 两台设备的记录都能看到', async () => {
  await withGateway({ patchMode: 'replace' }, async (gw, base) => {
    const momSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }) });
    const mom = controllerFor(momSt, DEVICES.mom, base);
    assert.equal((await mom.sync()).status, 'SYNCED');

    const gSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }),
      'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing' }) });
    const grandma = controllerFor(gSt, DEVICES.grandma, base);
    assert.equal((await grandma.sync()).status, 'SYNCED');

    const ipadSt = memory({ 'lrv2.garage.tx': JSON.stringify([]) });   // 全新设备，无旧进度
    const ipad = controllerFor(ipadSt, DEVICES.ipad, base);
    const st = await ipad.join();
    assert.equal(st.status, 'RESTORED', JSON.stringify(st));
    const study = J(ipadSt, 'lrv2.garage.rewards.study', {});
    assert.deepEqual(Object.keys(study).sort(), ['2026-12-10', '2026-12-11'], 'iPad 应同时看到两台设备的学习记录');
    assert.equal(J(ipadSt, 'littleRacingV2.story.chapter1', {}).state, 'playing');
  });
});

await okA('CM-5', '第二台设备同步不会把第一台设备本地已有的记录删掉（拉取侧也是并集）', async () => {
  await withGateway({ patchMode: 'replace' }, async (gw, base) => {
    const momSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }) });
    await controllerFor(momSt, DEVICES.mom, base).sync();

    // grandma 本地已有 12-11，且离线期间校准过（拉到的服务端只有 12-10 也行，本地不得被抹）
    const gSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-11': { minutes: 30 } }) });
    await controllerFor(gSt, DEVICES.grandma, base).sync();
    assert.deepEqual(Object.keys(J(gSt, 'lrv2.garage.rewards.study', {})).sort(), ['2026-12-10', '2026-12-11']);
  });
});

await okA('CM-6', '同日学习时长同键合并取较大者（不回退、不重复累加）', async () => {
  await withGateway({ patchMode: 'union' }, async (gw, base) => {
    const momSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-12': { minutes: 20 } }) });
    await controllerFor(momSt, DEVICES.mom, base).sync();
    const gSt = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-12': { minutes: 35 } }) });
    await controllerFor(gSt, DEVICES.grandma, base).sync();
    assert.equal(gw.patchFields().study['2026-12-12'].minutes, 35);
    assert.equal(J(gSt, 'lrv2.garage.rewards.study', {})['2026-12-12'].minutes, 35);
  });
});

/* ============ C. 单调闸门 / 边界 ============ */
console.log('== C. 单调闸门、认领上限、消耗类不被复活 ==');
ok('CM-7', 'buildPatch：服务端章节更靠后时以服务端为准，绝不把 done 传成 idle', () => {
  const local = readLocalSave(deviceStorage({ 'littleRacingV2.story.chapter1': JSON.stringify({ state: 'idle' }) }));
  const p = buildPatch(local, { chapter1_state: 'done', chapter2_state: 'playing' });
  assert.equal(p.chapter1_state, 'done');
  assert.equal(p.chapter2_state, 'playing');
  const p2 = buildPatch(local, { chapter1_state: 'idle' });
  assert.equal(p2.chapter1_state, 'idle');
});
ok('CM-8', 'unionList：按 id 去重且本地在前；无 id 时按规范化全文去重；claims 保留 slice(-60)', () => {
  const merged = unionList([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]);
  assert.deepEqual(merged.map(x => x.id), ['b', 'c', 'a']);
  assert.equal(unionList(['x', 'x'], ['x']).length, 1);
  const local = readLocalSave(deviceStorage({ 'lrv2.garage.claims': JSON.stringify(Array.from({ length: 70 }, (_, i) => ({ id: 'L' + i }))) }));
  const p = buildPatch(local, { claims: [{ id: 'S1' }] });
  assert.equal(p.claims.length, 60);
  assert.equal(p.claims.some(c => c.id === 'L69'), true, '本地最新一条不能被裁掉');
});
ok('CM-9', 'fragments/items 仍以服务端为准（不做并集，消耗掉的不复活）', () => {
  const st = deviceStorage({ 'lrv2.garage.fragments': JSON.stringify({ kart_blue: 3 }) });
  writeLocalSave(st, { family_id: TEST_FAMILY, revision: 2, coins_balance: 100, owned: {}, fragments: { kart_blue: 0 } });
  assert.deepEqual(J(st, 'lrv2.garage.fragments', {}), { kart_blue: 0 });
});
ok('CM-10', '同键形态冲突（一边数字一边对象）→ 保留本地并计一次冲突，不静默丢失', () => {
  const r = mergeMonotonicMap({ '2026-12-12': { minutes: 20 } }, { '2026-12-12': 7 });
  assert.equal(r.value['2026-12-12'], 7);
  assert.equal(r.conflicts, 1);
});
ok('CM-11', 'writeLocalSave：服务端空对象不清空本地，且 sources 标为 local（缺 ≠ 空 ≠ 删）', () => {
  const st = deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ '2026-12-10': { minutes: 25 } }) });
  const r = writeLocalSave(st, { family_id: TEST_FAMILY, revision: 2, coins_balance: 100, owned: {}, study: {} });
  assert.deepEqual(J(st, 'lrv2.garage.rewards.study', {}), { '2026-12-10': { minutes: 25 } });
  assert.equal(r.sources.study, 'local');
  assert.equal(r.conflicts, 0);
});
ok('CM-12', '无服务端状态时 buildPatch 仍可用（向后兼容：单参调用不抛错）', () => {
  const local = readLocalSave(deviceStorage({ 'lrv2.garage.rewards.study': JSON.stringify({ d: 1 }) }));
  const p = buildPatch(local);
  assert.deepEqual(p.study, { d: 1 });
});

console.log('\nRESULT sync-cross-device-merge: pass=' + pass + ' fail=' + fail + ' total=' + (pass + fail));
if (fail) process.exitCode = 1;
