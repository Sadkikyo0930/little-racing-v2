/**
 * P0-1 跨设备同步 · 字段权威/合并策略回归（隔离，纯内存 storage，零网络）
 *
 * 断言对象：docs/r5/r5-family-sync.mjs 的 writeLocalSave()
 * 对照基线：main@3b57b7ec 的旧实现（本文件内 legacyWriteLocalSave 逐字符照抄，用于 A/B 证明
 *          「服务端返回缺字段时旧实现会把本地剧情/学习/成就/申请/金币清空」不是推测）
 *
 * 不入库、不联网、不触碰生产 family。
 */
import assert from 'node:assert/strict';
import {writeLocalSave, readLocalSave, pickField, advanceChapter, BIRTHDAY_IDS}
  from '../docs/r5/r5-family-sync.mjs';

let pass = 0, fail = 0;
const ok = (id, desc, fn, extra) => {
  try { fn(); pass++; console.log('  OK   ' + id + ' ' + desc); }
  catch (e) { fail++; console.log('  FAIL ' + id + ' ' + desc + ' :: ' + e.message + (extra ? ' :: ' + JSON.stringify(extra) : '')); }
};

const memory = initial => {
  const m = new Map(Object.entries(initial));
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    get length() { return m.size; }, key: i => [...m.keys()][i], dump: () => Object.fromEntries(m) };
};
const j = (storage, k, d) => { try { return JSON.parse(storage.getItem(k)) ?? d; } catch { return d; } };
const putJ = (storage, k, v) => storage.setItem(k, JSON.stringify(v));

/* ---------- 旧实现（main@3b57b7ec 逐字符照抄，仅改名） ---------- */
const asObjL = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
const asArrL = v => Array.isArray(v) ? v : [];
const CH = ['idle', 'playing', 'done'];
function legacyWriteLocalSave(storage, save) {
  const s = asObjL(save);
  if (!Object.keys(s).length) return { written: 0, skipped: true };
  const owned = Object.assign({}, asObjL(s.owned));
  for (const id of BIRTHDAY_IDS) delete owned[id];
  let current = typeof s.current_vehicle === 'string' ? s.current_vehicle : 'red';
  if (BIRTHDAY_IDS.includes(current)) current = 'red';
  const at = Date.now();
  const put = (k, v) => storage.setItem(k, JSON.stringify(v));
  put('lrv2.garage.coins', { coins: Number(s.coins_balance || 0), updatedAt: at, appliedRewards: asArrL(s.coin_rewards) });
  put('lrv2.garage.owned', owned);
  put('lrv2.garage.current', { vehicle: current, updatedAt: at });
  put('lrv2.garage.rewards.story', asObjL(s.story));
  put('lrv2.garage.rewards.study', asObjL(s.study));
  put('lrv2.garage.claims', asArrL(s.claims).slice(-60));
  put('lrv2.garage.achievements', asObjL(s.achievements));
  put('lrv2.garage.reward-ledger', asObjL(s.reward_ledger));
  put('littleRacingV2.story.chapter1', { state: CH.includes(s.chapter1_state) ? s.chapter1_state : 'idle', updatedAt: at });
  put('littleRacingV2.story.chapter2', { state: CH.includes(s.chapter2_state) ? s.chapter2_state : 'idle', updatedAt: at });
  storage.setItem('lrv2.vehicle', current);
  let written = 11;
  for (const field of ['items', 'fragments']) {
    if (s[field] && typeof s[field] === 'object' && !Array.isArray(s[field])) { put('lrv2.garage.' + field, asObjL(s[field])); written++; }
  }
  return { written, skipped: false, birthday_excluded: true };
}

/* 一台「已经玩出进度」的设备本地快照 */
const progressedDevice = () => memory({
  'lrv2.garage.coins': JSON.stringify({ coins: 180, updatedAt: 1, appliedRewards: [{ id: 'r1', amount: 30 }] }),
  'lrv2.garage.owned': JSON.stringify({ kart_blue: { at: 1 }, moto: { at: 2 } }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'moto', updatedAt: 2 }),
  'lrv2.garage.rewards.story': JSON.stringify({ ch1_node3: true, ch2_node1: true }),
  'lrv2.garage.rewards.study': JSON.stringify({ d20261210: { minutes: 25 } }),
  'lrv2.garage.claims': JSON.stringify([{ id: 'c1', at: 1 }]),
  'lrv2.garage.achievements': JSON.stringify({ first_win: { at: 3 } }),
  'lrv2.garage.reward-ledger': JSON.stringify({ s1: { at: 4 } }),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'done', updatedAt: 3 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'playing', updatedAt: 3 }),
  'lrv2.garage.items': JSON.stringify({ nitro: 2 }),
  'lrv2.garage.fragments': JSON.stringify({ kart_blue: 3 }),
  'lrv2.vehicle': 'moto',
  'lrv2.garage.tx': JSON.stringify([{ id: 't1', amount: 50, kind: 'race' }]),
});

console.log('== A. 服务端存档「缺字段」不得清空本地（A/B 对照） ==');
ok('FA-1', 'A/B：旧实现遇缺字段会清空本地剧情（证明缺陷真实存在，不是推测）', () => {
  const st = progressedDevice();
  legacyWriteLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {} });
  assert.deepEqual(j(st, 'lrv2.garage.rewards.story', null), {}, 'legacy 应清空 story');
  assert.equal(j(st, 'lrv2.garage.claims', []).length, 0, 'legacy 应清空 claims');
});
ok('FA-2', '新实现：服务端缺 story/study/claims/achievements/ledger → 本地全部保留', () => {
  const st = progressedDevice();
  const r = writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: { moto: { at: 2 } } });
  assert.deepEqual(j(st, 'lrv2.garage.rewards.story'), { ch1_node3: true, ch2_node1: true });
  assert.deepEqual(j(st, 'lrv2.garage.rewards.study'), { d20261210: { minutes: 25 } });
  assert.deepEqual(j(st, 'lrv2.garage.claims'), [{ id: 'c1', at: 1 }]);
  assert.deepEqual(j(st, 'lrv2.garage.achievements'), { first_win: { at: 3 } });
  assert.deepEqual(j(st, 'lrv2.garage.reward-ledger'), { s1: { at: 4 } });
  assert.equal(r.sources.story, 'local');
  assert.equal(r.sources.claims, 'local');
});
ok('FA-3', 'A/B：旧实现遇缺 coins_balance 会把金币清成 0（灾难性）', () => {
  const st = progressedDevice();
  legacyWriteLocalSave(st, { family_id: 'f', revision: 2, owned: { moto: { at: 2 } } });
  assert.equal(j(st, 'lrv2.garage.coins').coins, 0);
});
ok('FA-4', '新实现：缺 coins_balance / 非法值 → 保留本地金币与 appliedRewards', () => {
  for (const bad of [undefined, null, -1, 'abc', 1.5, NaN]) {
    const st = progressedDevice();
    writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: bad, owned: { moto: { at: 2 } } });
    assert.equal(j(st, 'lrv2.garage.coins').coins, 180, 'bad=' + String(bad));
    assert.deepEqual(j(st, 'lrv2.garage.coins').appliedRewards, [{ id: 'r1', amount: 30 }]);
  }
});
ok('FA-5', '新实现：服务端给了合法余额 → 以服务端 ledger 为准（金币仍是服务端权威）', () => {
  const st = progressedDevice();
  const r = writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 400, current_vehicle: 'moto', owned: {} });
  assert.equal(j(st, 'lrv2.garage.coins').coins, 400);
  assert.equal(r.sources.coins, 'server');
});
ok('FA-6', '新实现：0 是合法余额（真实花光），必须写 0，不能当成缺字段', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 3, coins_balance: 0, current_vehicle: 'moto', owned: {} });
  assert.equal(j(st, 'lrv2.garage.coins').coins, 0);
});

console.log('== B. 车辆权益/当前车：并集、生日车剔除、缺字段不清车 ==');
ok('FA-7', 'A/B：旧实现 owned 整体替换 → 服务端缺该车时会丢已购车辆', () => {
  const st = progressedDevice();
  legacyWriteLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'red', owned: {} });
  assert.deepEqual(Object.keys(j(st, 'lrv2.garage.owned')), []);
});
ok('FA-8', '新实现：owned 取并集 → 已购车辆不因服务端缺字段消失', () => {
  const st = progressedDevice();
  const r = writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: { kart_green: { at: 9 } } });
  assert.deepEqual(Object.keys(j(st, 'lrv2.garage.owned')).sort(), ['kart_blue', 'kart_green', 'moto']);
  assert.equal(r.sources.owned, 'union');
});
ok('FA-9', '新实现：并集后生日车仍被剔除（六星车绝不入 owned/current）', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'birthday-star-6',
    owned: { 'six-star-supercar-2026': { at: 1 }, moto: { at: 2 } } });
  const owned = j(st, 'lrv2.garage.owned');
  for (const id of BIRTHDAY_IDS) assert.equal(owned[id], undefined, id);
  assert.equal(j(st, 'lrv2.garage.current').vehicle, 'red');
  assert.equal(st.getItem('lrv2.vehicle'), 'red');
});
ok('FA-10', '新实现：服务端缺 current_vehicle → 保留本地当前车（不把新换的车打回红色）', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, owned: {} });
  assert.equal(j(st, 'lrv2.garage.current').vehicle, 'moto');
  assert.equal(st.getItem('lrv2.vehicle'), 'moto');
});

console.log('== C. 剧情闸门：只前进不后退（三设备并发时旧设备不得回退剧情） ==');
ok('FA-11', 'advanceChapter：done 不会被 idle/playing 回退，playing 不会被 idle 回退', () => {
  assert.equal(advanceChapter('idle', 'done'), 'done');
  assert.equal(advanceChapter('playing', 'done'), 'done');
  assert.equal(advanceChapter('idle', 'playing'), 'playing');
  assert.equal(advanceChapter('done', 'idle'), 'done');
  assert.equal(advanceChapter('playing', 'idle'), 'playing');
});
ok('FA-12', 'A/B：旧实现按服务端 chapter=idle 直接回退本地 done（第二台设备一同步就把剧情打回去）', () => {
  const st = progressedDevice();
  legacyWriteLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {}, chapter1_state: 'idle' });
  assert.equal(j(st, 'littleRacingV2.story.chapter1').state, 'idle');
});
ok('FA-13', '新实现：同样输入下 chapter1 保持 done，chapter2 保持 playing', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {},
    chapter1_state: 'idle', chapter2_state: 'idle' });
  assert.equal(j(st, 'littleRacingV2.story.chapter1').state, 'done');
  assert.equal(j(st, 'littleRacingV2.story.chapter2').state, 'playing');
});
ok('FA-14', '新实现：服务端推进到 done 时仍能前进', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {}, chapter1_state: 'done', chapter2_state: 'done' });
  assert.equal(j(st, 'littleRacingV2.story.chapter2').state, 'done');
});

console.log('== D. 碎片/道具：服务端有才覆盖，缺字段保留；不做 max 复活 ==');
ok('FA-15', 'A/B：旧实现缺 items/fragments 时保留（该分支本来就有条件判断）——新实现同样保留', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {} });
  assert.deepEqual(j(st, 'lrv2.garage.fragments'), { kart_blue: 3 });
  assert.deepEqual(j(st, 'lrv2.garage.items'), { nitro: 2 });
});
ok('FA-16', '新实现：服务端 fragments 明确给出更少时以服务端为准（消耗掉的不复活）', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 200, current_vehicle: 'moto', owned: {},
    fragments: { kart_blue: 0 } });
  assert.deepEqual(j(st, 'lrv2.garage.fragments'), { kart_blue: 0 });
});
ok('FA-17', 'pickField：空对象视为「无数据」，非空对象视为「有数据」', () => {
  assert.equal(pickField({}, { a: 1 }).from, 'local');
  assert.equal(pickField({ b: 2 }, { a: 1 }).from, 'server');
  assert.equal(pickField([], [{ c: 1 }], 'array').from, 'local');
  assert.equal(pickField([{ c: 1 }], [], 'array').from, 'server');
});

console.log('== E. 不越界：设备私有键 / tx / meta / driverSkin 一律不写 ==');
ok('FA-18', 'writeLocalSave 不触碰设备私有键与 tx/meta/driverSkin', () => {
  const st = progressedDevice();
  st.setItem('littleRacingV2.music', '0.4');
  st.setItem('r5_device', 'iso-device-mom');
  st.setItem('lrv2.driverSkin', 'red');
  const txBefore = st.getItem('lrv2.garage.tx');
  writeLocalSave(st, { family_id: 'f', revision: 5, coins_balance: 999, current_vehicle: 'moto', owned: {},
    story: { x: 1 }, driverSkin: 'blue', tx: [{ id: 'evil' }], meta: { version: 99 } });
  assert.equal(st.getItem('littleRacingV2.music'), '0.4');
  assert.equal(st.getItem('r5_device'), 'iso-device-mom');
  assert.equal(st.getItem('lrv2.driverSkin'), 'red');
  assert.equal(st.getItem('lrv2.garage.tx'), txBefore);
  assert.equal(st.getItem('lrv2.garage.meta'), null);
});
ok('FA-19', '空 save → skipped，本地一字节不改', () => {
  const st = progressedDevice();
  const before = JSON.stringify(st.dump());
  const r = writeLocalSave(st, {});
  assert.equal(r.skipped, true);
  assert.equal(JSON.stringify(st.dump()), before);
});
ok('FA-20', 'readLocalSave 能读回刚写入的 14 键（往返一致）', () => {
  const st = progressedDevice();
  writeLocalSave(st, { family_id: 'f', revision: 2, coins_balance: 321, current_vehicle: 'kart_green',
    owned: { kart_green: { at: 9 } }, story: { n: 1 }, study: { d: 5 }, claims: [{ id: 'c9' }],
    achievements: { a: 1 }, reward_ledger: { l: 1 }, chapter1_state: 'playing', chapter2_state: 'done',
    items: { nitro: 5 }, fragments: { kart_green: 2 } });
  const l = readLocalSave(st);
  assert.equal(l.coins.coins, 321);
  assert.equal(l.current.vehicle, 'kart_green');
  // 本轮（SYNC-CROSS-DEVICE-MERGE）把 story/study 从「服务端整块覆盖」改为单调 map 键并集，
  // 因此这里断言并集结果：服务端新键生效，本地独有键不被抹掉。理由与 A/B 见
  // docs/r5/SYNC-CROSS-DEVICE-MERGE.md §2（另一台设备新完成的学习/剧情记录不得消失）。
  assert.deepEqual(l.story, { ch1_node3: true, ch2_node1: true, n: 1 });
  assert.deepEqual(l.study, { d20261210: { minutes: 25 }, d: 5 });
  // claims 同样改并集：本地 c1 + 服务端 c9 都在（按 id 去重，不替换整块）
  assert.deepEqual(l.claims.map(c => c.id).sort(), ['c1', 'c9']);
  // 本地原本已 done（progressedDevice），服务端 playing 不回退 -> done；chapter2 服务端 done 前进
  assert.equal(l.chapter1.state, 'done');
  assert.equal(l.chapter2.state, 'done');
  assert.deepEqual(l.fragments, { kart_green: 2 });
});

console.log('\nRESULT sync-field-authority: pass=' + pass + ' fail=' + fail + ' total=' + (pass + fail));
if (fail) process.exitCode = 1;
