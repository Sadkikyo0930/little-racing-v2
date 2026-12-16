/**
 * AGO-WB-REAL-002 — F6b「缺字段=清空本地」最小修复的针对性回归（测试侧，无网络、无浏览器）
 *
 * 授权依据：SUPERVISOR `7550598518`（「P0新增阻塞：F6b 缺字段清空本地……批准在隔离候选最小修复
 * 缺失字段保留本地（区分缺失与显式空/删除，权威金币/车辆/生日车及旧档保护不变；缺关键权威字段
 * 应拒绝或安全重读，不伪报 SYNCED），补针对性回归」），并由 `7574844924` 再次明确「同步 F6b/F4a-b
 * 仍按 7550598518 推进」。
 *
 * 缺陷事实（父提交 ea21e0d0 的 docs/r5/r5-family-sync.mjs）：`writeLocalSave()` 无条件写 11 个键，
 * 服务端 `save` 少给的键一律写成默认值 → 剧情/学习记录/权益/成就/账本/章节被抹成 `{}`/`[]`/`idle`，
 * 金币被写成 0。既有隔离网关 docs/r5/isolated-shared-gateway.mjs 只返回
 * `{family_id, revision, coins_balance, current_vehicle, owned, tx}` 六键，因此该缺陷在既有 84/84
 * 回归里是「一直存在但没被断言」的状态（探针 F6b 已实测 study {math:20} → {}）。
 *
 * 本测试只验证客户端「缺失 vs 显式空」的处置与状态口径：
 *   - 不裁定服务端合并策略（不引入 max / 并集 / 增量任何业务口径，服务端侧仍属待主管裁决的 F4）；
 *   - 不改金币权威、生日车、设备私有键、旧档备份等既有规则；
 *   - 用注入的 storage(Map) 与 fetchImpl 桩，零真实网络。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFamilySync, readLocalSave, writeLocalSave,
  AUTHORITATIVE_SAVE_FIELDS, missingAuthoritativeFields, hasSaveField,
} from '../docs/r5/r5-family-sync.mjs';

/* ---------------- 注入用 storage（与浏览器 localStorage 同接口） ---------------- */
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

/* 一台上已有真实进度的设备：金币 5000、拥有 red+moto、剧情/学习记录/成就/账本/章节都不空 */
function seedDevice(over = {}) {
  const s = {
    'r5_device': 'dev-A',
    'lrv2.garage.coins': JSON.stringify({ coins: 5000, updatedAt: 1, appliedRewards: ['reward-1'] }),
    'lrv2.garage.owned': JSON.stringify({ red: true, moto: true }),
    'lrv2.garage.current': JSON.stringify({ vehicle: 'moto', updatedAt: 1 }),
    'lrv2.vehicle': 'moto',
    'lrv2.garage.rewards.story': JSON.stringify({ ch1: 3 }),
    'lrv2.garage.rewards.study': JSON.stringify({ math: 20 }),
    'lrv2.garage.claims': JSON.stringify([{ id: 'c1', at: 1 }]),
    'lrv2.garage.achievements': JSON.stringify({ firstWin: 1 }),
    'lrv2.garage.reward-ledger': JSON.stringify({ 'reward-1': 1 }),
    'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 1 }),
    'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 1 }),
    'lrv2.garage.items': JSON.stringify({ boost: 2 }),
    'lrv2.garage.fragments': JSON.stringify({ ferrari: 4 }),
    'lrv2.garage.tx': JSON.stringify([{ id: 'tx-1', kind: 'purchase', amount: -1500 }]),
    'lrv2.garage.meta': JSON.stringify({ version: 4 }),
    'littleRacingV2.music': '0.4',
    'lrv2.driverSkin': 'classic',
  };
  return makeStorage({ ...s, ...over });
}

/* 岸端桩：可编排 GET / save/sync 的返回序列，逐次记录请求 */
function stubFetch(script) {
  const calls = [];
  const impl = async (url, init) => {
    const route = url.replace('https://stub.local/r5', '');
    const body = init && init.body ? JSON.parse(init.body) : null;
    calls.push({ route, body });
    const reply = script(route, calls);
    const status = reply.http || 200;
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(reply.json) };
  };
  impl.calls = calls;
  return impl;
}

function newSync(storage, fetchImpl, opts = {}) {
  return createFamilySync({ baseUrl: 'https://stub.local/r5', storage, fetchImpl, deviceToken: 'dev-A',
    hashImpl: async () => 'x'.repeat(64) });
}

/* SUPERVISOR-1316-7666569595 第 5 项：story/study「缺失 vs 显式空」未裁决前，
 * 云端显式空不得抹掉本机独有的剧情/学习记录（writeLocalSave 第三参 allowDestructiveEmptyStory）。
 * 这里直接调用 writeLocalSave 验证两种口径，避免把 createFamilySync 的默认参数改成隐藏开关。 */
function writeStory(storage, save, opts) {
  return writeLocalSave(storage, save, opts);
}

/* 既有隔离网关实际返回的 6 键存档（docs/r5/isolated-shared-gateway.mjs） */
const GATEWAY_SAVE = {
  family_id: 'r5-selftest-family', revision: 7, coins_balance: 5120,
  current_vehicle: 'red', owned: { red: true, moto: true }, tx: [],
};

const getJson = save => ({ json: { api: 'r5_racing_save', status: 'OK', revision: save.revision, save } });
const appliedJson = save => ({ json: { api: 'r5_racing_save', status: 'APPLIED', revision: save.revision, save,
  applied_events: [], duplicate_events: [], rejected_events: [], warnings: [] } });

/* ---------------- T1：字段在场判定口径 ---------------- */
test('T1 缺失 vs 显式空：null/undefined/缺键=缺失，{}/[] 视为在场', () => {
  assert.equal(hasSaveField({ story: {} }, 'story'), true, '显式空对象算在场');
  assert.equal(hasSaveField({ claims: [] }, 'claims'), true, '显式空数组算在场');
  assert.equal(hasSaveField({ coins_balance: null }, 'coins_balance'), false, 'null 视为缺失');
  assert.equal(hasSaveField({}, 'coins_balance'), false, '缺键视为缺失');
  assert.deepEqual(AUTHORITATIVE_SAVE_FIELDS, ['coins_balance', 'owned', 'current_vehicle']);
  assert.deepEqual(missingAuthoritativeFields(GATEWAY_SAVE), [], '既有网关 6 键含全部关键权威字段');
  assert.deepEqual(missingAuthoritativeFields({ revision: 1, coins_balance: 10 }), ['owned', 'current_vehicle']);
});

/* ---------------- T2：核心缺陷——部分字段不得清空本地 ---------------- */
test('T2 网关只回 6 键时，剧情/学习记录/碎片/成就/账本/章节/道具保留本地原值', async () => {
  const storage = seedDevice();
  const before = readLocalSave(storage);
  const f = stubFetch(route => route.endsWith('/save/get') ? getJson(GATEWAY_SAVE) : appliedJson(GATEWAY_SAVE));
  const st = await newSync(storage, f).sync();
  const after = readLocalSave(storage);

  assert.equal(st.status, 'SYNCED', '权威字段齐全 → 仍应 SYNced');
  assert.equal(st.synced, true);
  assert.equal(after.coins.coins, 5120, '金币按服务端权威更新');
  assert.deepEqual(after.current.vehicle, 'red');
  assert.deepEqual(after.story, before.story, '剧情不得被清空');
  assert.deepEqual(after.study, before.study, '学习记录不得被清空（F6b 原始复现点）');
  assert.deepEqual(after.fragments, before.fragments, '碎片不得被清空');
  assert.deepEqual(after.items, before.items, '道具不得被清空');
  assert.deepEqual(after.achievements, before.achievements, '成就不得被清空');
  assert.deepEqual(after.rewardLedger, before.rewardLedger, '奖励账本不得被清空');
  assert.deepEqual(after.claims, before.claims, '领取记录不得被清空');
  assert.deepEqual(after.chapter1.state, 'playing', '章节进度不得被重置为 idle');
  assert.deepEqual(after.tx, before.tx, '本地 tx 仍保留');
  for (const k of ['story', 'study', 'claims', 'achievements', 'reward_ledger', 'items', 'fragments', 'chapter1_state']) {
    assert.ok(st.preserved_fields.includes(k), `状态应如实列出保留字段：${k}`);
  }
});

/* ---------------- T3：显式空 vs 本机独有键——未裁决前禁止破坏性覆盖 ----------------
 * SUPERVISOR-1316-7666569595 第 5 项明确要求：「story/study 缺失与显式空冲突先禁止破坏性覆盖」。
 * 因此 T3 的口径由「显式空必须照写为空」改为「本机有键时先不清，并如实回报 held」；
 * 旧的「显式空=权威清空」并未删除，改由 T3b 用 allowDestructiveEmptyStory:true 显式验证（可一键回退）。 */
test('T3 story/study 显式空而本机有键：保留本机、如实回报 held，其余字段照旧', async () => {
  const storage = seedDevice();
  const before = readLocalSave(storage);
  const full = { ...GATEWAY_SAVE, story: {}, study: {}, claims: [], achievements: {}, reward_ledger: {},
    chapter1_state: 'done', chapter2_state: 'idle', items: {}, fragments: {}, coin_rewards: ['reward-1'] };
  const res = writeLocalSave(storage, full);
  const after = readLocalSave(storage);

  assert.deepEqual(after.story, before.story, '本机独有剧情不得被一次空 patch 抹掉');
  assert.deepEqual(after.study, before.study, '本机独有学习记录不得被一次空 patch 抹掉');
  assert.deepEqual(res.held, ['story', 'study'], 'held 必须如实列出被挡下的字段');
  assert.deepEqual(res.destructive_empty_held, ['story', 'study']);
  assert.equal(res.sources.story, 'held_local_conflict', '来源不得伪报成 server');
  assert.ok(res.conflicts >= 2, '冲突计数必须体现');
  assert.deepEqual(after.claims, [], 'claims 仍按显式空照写');
  assert.equal(after.chapter1.state, 'done', '章节只前进不后退');
  assert.deepEqual(after.items, {}, 'items 仍维持显式空=清空');
});

/* T3b：口径裁决后的一键回退路径（旧行为仍在，可验证可回退） */
test('T3b allowDestructiveEmptyStory:true 时恢复旧口径：显式空照写为空', async () => {
  const storage = seedDevice();
  const full = { ...GATEWAY_SAVE, story: {}, study: {}, claims: [], achievements: {}, reward_ledger: {},
    chapter1_state: 'done', chapter2_state: 'idle', items: {}, fragments: {} };
  const res = writeLocalSave(storage, full, {allowDestructiveEmptyStory: true});
  const after = readLocalSave(storage);
  assert.deepEqual(after.story, {}, '显式空照写为空');
  assert.deepEqual(after.study, {});
  assert.deepEqual(res.held, []);
});

/* ---------------- T4：缺关键权威字段 → 不伪报 SYNCED + 一次安全重读 ---------------- */
test('T4 服务端 save 缺 coins_balance 时：拒绝报 SYNCED，且只重读一次、金币不被写成 0', async () => {
  const storage = seedDevice();
  const partial = { revision: 8, owned: { red: true, moto: true }, current_vehicle: 'moto', story: {} };
  let getCount = 0;
  const f = stubFetch(route => {
    if (route.endsWith('/save/get')) { getCount++; return getJson(partial); }
    return appliedJson(partial);
  });
  const st = await newSync(storage, f).sync();
  const after = readLocalSave(storage);

  assert.equal(st.status, 'SAVE_INCOMPLETE_AUTHORITATIVE', '缺关键权威字段必须明确失败');
  assert.notEqual(st.status, 'SYNCED');
  assert.equal(st.synced, false);
  assert.deepEqual(st.missing_authoritative, ['coins_balance']);
  assert.equal(st.coins, null, '不知道金币就不报金币数');
  assert.equal(getCount, 2, '首读 1 次 + 安全重读 1 次，不多次重试');
  assert.equal(after.coins.coins, 5000, '本地金币绝不能被写成 0');
  assert.deepEqual(after.study, { math: 20 }, '非权威字段仍按在场规则写（story 显式空已清，study 缺失保留）');
  assert.deepEqual(after.owned, { red: true, moto: true });
});

/* ---------------- T5：安全重读补齐 → 可以 SYNCED，且用重读的新 revision ---------------- */
test('T5 安全重读补齐权威字段后恢复 SYNCED，revision 取重读结果', async () => {
  const storage = seedDevice();
  const partial = { revision: 8, story: { ch1: 9 } };
  const full = { ...GATEWAY_SAVE, revision: 9, coins_balance: 5300, story: { ch1: 9 } };
  const f = stubFetch(route => {
    if (route.endsWith('/save/get')) {
      const n = f.calls.filter(c => c.route.endsWith('/save/get')).length;
      return n === 1 ? getJson(partial) : getJson(full);
    }
    return appliedJson(partial);
  });
  const st = await newSync(storage, f).sync();
  const after = readLocalSave(storage);

  assert.equal(st.status, 'SYNCED');
  assert.equal(st.save_reread, 'OK');
  assert.equal(st.revision, 9, '重读成功时 revision 用新值，避免下次 CAS 用陈旧 revision');
  assert.equal(after.coins.coins, 5300);
  assert.deepEqual(after.story, { ch1: 9 }, '重读返回的存档才是最终写回依据');
});

/* ---------------- T6：生日车与设备私有键的既有保护不回归 ---------------- */
test('T6 生日车永不落盘，设备私有键永不被云端覆盖', async () => {
  const storage = seedDevice();
  const save = { ...GATEWAY_SAVE, revision: 3, coins_balance: 100,
    owned: { red: true, 'birthday-star-6': true, 'six-star-supercar-2026': true },
    current_vehicle: 'birthday-star-6' };
  const f = stubFetch(route => route.endsWith('/save/get') ? getJson(save) : appliedJson(save));
  const st = await newSync(storage, f).sync();
  const after = readLocalSave(storage);

  assert.equal(st.status, 'SYNCED');
  assert.equal(after.owned['birthday-star-6'], undefined);
  assert.equal(after.owned['six-star-supercar-2026'], undefined);
  assert.equal(after.current.vehicle, 'red', '生日车不能成为当前车');
  assert.equal(storage.getItem('lrv2.vehicle'), 'red');
  assert.equal(storage.getItem('littleRacingV2.music'), '0.4', '设备私有键不得被覆盖');
  assert.equal(storage.getItem('lrv2.driverSkin'), 'classic');
});

/* ---------------- T7：空 save 直接跳过写入 ---------------- */
test('T7 空 save 不写任何键', () => {
  const storage = seedDevice();
  const before = storage.dump();
  const r = writeLocalSave(storage, {});
  assert.equal(r.skipped, true);
  assert.equal(r.written, 0);
  assert.deepEqual(storage.dump(), before, '空 save 必须一个键都不碰');
  assert.deepEqual(r.authoritative_missing, ['coins_balance', 'owned', 'current_vehicle']);
});

/* ---------------- T8：单字段缺失时只保留该字段，其余照写 ---------------- */
test('T8 只缺 study 时：金币/权益/申请照写，学习记录保留本地', () => {
  const storage = seedDevice();
  const save = { coins_balance: 4100, owned: { red: true }, current_vehicle: 'red', 'claims_': undefined };
  const r = writeLocalSave(storage, save);
  const after = readLocalSave(storage);
  assert.deepEqual(r.authoritative_missing, []);
  assert.equal(after.coins.coins, 4100);
  assert.deepEqual(after.owned, { red: true });
  assert.deepEqual(after.study, { math: 20 });
  assert.deepEqual(after.fragments, { ferrari: 4 });
  assert.ok(r.preserved.includes('study'));
  assert.equal(after.coins.appliedRewards.includes('reward-1'), true, 'coin_rewards 缺失时保留本地已应用清单');
});
