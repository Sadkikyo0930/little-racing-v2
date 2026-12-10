/**
 * AGO-WB-REAL-002 — 赛车同步「字段权威 / 并发冲突」探针（测试侧，隔离，仅 127.0.0.1）
 *
 * 为什么需要本轮做这个：
 *   P0 要求覆盖「金币、车辆、碎片、剧情、学习记录、每日时长」并明确「不得简单取最大金币或
 *   覆盖新存档」。但既有隔离验收网关 docs/r5/isolated-shared-gateway.mjs **完全不读 patch**
 *   （源码中 patch/items/fragments/story/study/achievements 出现次数均为 0），返回的 save 只有
 *   coins_balance / owned / current_vehicle='red' / tx=[]。也就是说：除金币与车辆外，
 *   剧情、学习记录、碎片、道具从未在隔离验收中被端到端验证过。
 *
 * 本探针做两件事（生产代码零改动，只用真实客户端模块 docs/r5/r5-family-sync.mjs）：
 *   A. 覆盖矩阵：客户端 buildPatch 真正上送的字段 vs 既有隔离网关实际应用/回读的字段。
 *   B. 并发与合并：用一个「会真正应用 patch + expected_revision CAS」的测试侧网关，
 *      对比 wholesale（整块覆盖）与 union-mono（并集+单调）两种**测试侧策略假设**，
 *      量化「陈旧 patch 是否会覆盖新存档」，并验证真实客户端的 REVISION_CONFLICT 重试路径。
 *
 * 诚实标注：
 *   - 服务端合并策略（union / max / 逐字段权威）属**业务口径**，仓库内没有生产同步服务实现
 *     （services/r5-gateway/index.js 只做参数 allowlist，无 /save/sync 分支），本探针里的
 *     union-mono 只是**测试侧假设**，用于展示「若服务端是整块覆盖会怎样」，不构成业务裁定。
 *   - 客户端运行在 Node（模块本身支持注入 storage/fetchImpl），不是浏览器；storage 为 Map 实现，
 *     与浏览器 localStorage 同接口。浏览器三设备已在既有 17/17、13/13 证据中覆盖。
 *   - 不写生产、不合并、不部署；只绑 127.0.0.1。
 *
 * 用法：node tools/racing-field-sync-probe.mjs [--json]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFamilySync, buildPatch, readLocalSave, writeLocalSave, inspectSave, eventsFromTx } from '../docs/r5/r5-family-sync.mjs';
import { createSharedGateway } from '../docs/r5/isolated-shared-gateway.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const JSON_OUT = process.argv.includes('--json');

const results = [];
function check(id, name, ok, detail) {
  results.push({ id, name, ok: ok === true, detail });
  if (!JSON_OUT) console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${id} ${name} — ${detail}`);
}

/* ------------------------------------------------------------ Map 版 localStorage */
function makeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    _dump() { return Object.fromEntries(m); },
  };
}

function seedLocal({ coins = 5000, owned = {}, study = {}, story = {}, tx = [], current = 'red', chapter1 = 'idle', fragments = null }) {
  const s = {};
  s['lrv2.garage.coins'] = JSON.stringify({ coins, updatedAt: 1, appliedRewards: [] });
  s['lrv2.garage.owned'] = JSON.stringify(owned);
  s['lrv2.garage.current'] = JSON.stringify({ vehicle: current, updatedAt: 1 });
  s['lrv2.garage.rewards.study'] = JSON.stringify(study);
  s['lrv2.garage.rewards.story'] = JSON.stringify(story);
  s['lrv2.garage.tx'] = JSON.stringify(tx);
  s['lrv2.garage.claims'] = JSON.stringify([]);
  s['lrv2.garage.achievements'] = JSON.stringify({});
  s['lrv2.garage.reward-ledger'] = JSON.stringify({});
  s['lrv2.garage.meta'] = JSON.stringify({ version: 4 });
  s['littleRacingV2.story.chapter1'] = JSON.stringify({ state: chapter1, updatedAt: 1 });
  s['littleRacingV2.story.chapter2'] = JSON.stringify({ state: 'idle', updatedAt: 1 });
  s['lrv2.vehicle'] = current;
  if (fragments) s['lrv2.garage.fragments'] = JSON.stringify(fragments);
  return s;
}

/* ------------------------------------------------------------ 测试侧 patch 网关 */
const CH_ORDER = { idle: 0, playing: 1, done: 2 };
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);

/** union-mono：owned 并集（true 优先）；数值叶子取 max；章节按进展；数组按 id 并集。
 *  ⚠ 测试侧假设，非业务裁定。 */
function mergeUnionMono(prev, incoming) {
  const out = JSON.parse(JSON.stringify(prev || {}));
  const walk = (a, b) => {
    for (const k of Object.keys(b)) {
      const bv = b[k], av = a[k];
      if (isObj(bv) && isObj(av)) { a[k] = walk(av, bv); continue; }
      if (typeof bv === 'number' && typeof av === 'number') { a[k] = Math.max(av, bv); continue; }
      if (av === true || bv === true) { a[k] = av === true || bv === true; continue; }
      if (av === undefined || bv !== null) a[k] = bv;
    }
    return a;
  };
  return walk(out, incoming || {});
}

function mergeClaims(prev, incoming) {
  const key = c => JSON.stringify(c && (c.id || c.claim_id || c));
  const seen = new Set((prev || []).map(key));
  const out = [...(prev || [])];
  for (const c of incoming || []) if (!seen.has(key(c))) { seen.add(key(c)); out.push(c); }
  return out;
}

function makeProbeGateway({ policy, dirty }) {
  const st = {
    revision: 0, coins: 5000, owned: {},
    story: {}, study: {}, achievements: {}, reward_ledger: {}, claims: [], coin_rewards: [],
    current_vehicle: 'red', chapter1: 'idle', chapter2: 'idle',
    items: {}, fragments: {},
    ledger: new Map(),      // event_id -> applied
    requests: [],           // {route, device, body}
    applied: [],
  };
  const saveRaw = () => ({
    family_id: 'r5-selftest-family', revision: st.revision, coins_balance: st.coins,
    current_vehicle: st.current_vehicle, owned: { ...st.owned },
    story: { ...st.story }, study: { ...st.study }, achievements: { ...st.achievements },
    reward_ledger: { ...st.reward_ledger }, claims: [...st.claims], coin_rewards: [...st.coin_rewards],
    chapter1_state: st.chapter1, chapter2_state: st.chapter2,
    items: { ...st.items }, fragments: { ...st.fragments }, tx: [],
  });
  // CLOSEOUT-20261210：可选「脏响应」注入，用于验证部分响应/非法值不会被当成可写入存档。
  const save = () => { const s = saveRaw(); return typeof dirty === 'function' ? dirty(s) : s; };

  function applyPatch(patch) {
    const p = isObj(patch) ? patch : {};
    if (policy === 'wholesale') {
      if (isObj(p.owned)) st.owned = { ...p.owned };
      if (isObj(p.story)) st.story = JSON.parse(JSON.stringify(p.story));
      if (isObj(p.study)) st.study = JSON.parse(JSON.stringify(p.study));
      if (isObj(p.achievements)) st.achievements = JSON.parse(JSON.stringify(p.achievements));
      if (isObj(p.reward_ledger)) st.reward_ledger = { ...p.reward_ledger };
      if (Array.isArray(p.claims)) st.claims = [...p.claims];
      if (isObj(p.items)) st.items = { ...p.items };
      if (isObj(p.fragments)) st.fragments = { ...p.fragments };
      if (typeof p.current_vehicle === 'string') st.current_vehicle = p.current_vehicle;
      if (typeof p.chapter1_state === 'string') st.chapter1 = p.chapter1_state;
      if (typeof p.chapter2_state === 'string') st.chapter2 = p.chapter2_state;
      return;
    }
    st.owned = mergeUnionMono(st.owned, p.owned);
    st.story = mergeUnionMono(st.story, p.story);
    st.study = mergeUnionMono(st.study, p.study);
    st.achievements = mergeUnionMono(st.achievements, p.achievements);
    st.reward_ledger = mergeUnionMono(st.reward_ledger, p.reward_ledger);
    st.claims = mergeClaims(st.claims, p.claims);
    if (isObj(p.items)) st.items = mergeUnionMono(st.items, p.items);
    if (isObj(p.fragments)) st.fragments = mergeUnionMono(st.fragments, p.fragments);
    // 章节：只前进不回退
    if (typeof p.chapter1_state === 'string' && (CH_ORDER[p.chapter1_state] ?? 0) >= (CH_ORDER[st.chapter1] ?? 0))
      st.chapter1 = p.chapter1_state;
    if (typeof p.chapter2_state === 'string' && (CH_ORDER[p.chapter2_state] ?? 0) >= (CH_ORDER[st.chapter2] ?? 0))
      st.chapter2 = p.chapter2_state;
    if (typeof p.current_vehicle === 'string' && p.current_vehicle) st.current_vehicle = p.current_vehicle;
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* ignore */ }
      const device = String(req.headers['x-r5-device'] || '');
      const route = req.url.split('?')[0];
      const send = (code, obj) => {
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(obj));
      };
      st.requests.push({ route, device, body: JSON.parse(JSON.stringify(body)), at: Date.now() });
      if (route.endsWith('/v1/racing/save/get')) return send(200, { api: 'r5_racing_save', status: 'OK', revision: st.revision, save: save() });
      if (!route.endsWith('/v1/racing/save/sync')) return send(403, { status: 'DENIED', error: 'PATH_NOT_ALLOWLISTED' });
      const expected = Number(body.expected_revision ?? -1);
      if (expected !== st.revision) return send(200, { status: 'REVISION_CONFLICT', revision: st.revision });
      const applied = [], dup = [], rejected = [];
      for (const ev of Array.isArray(body.events) ? body.events : []) {
        const id = String(ev && ev.event_id || '');
        const delta = Number(ev && ev.coin_delta || 0);
        if (!id || !Number.isInteger(delta)) { rejected.push({ event_id: id, reason: 'INVALID_EVENT' }); continue; }
        if (st.ledger.has(id)) { dup.push({ event_id: id }); continue; }
        if (st.coins + delta < 0) { rejected.push({ event_id: id, reason: 'BALANCE_WOULD_GO_NEGATIVE' }); continue; }
        if (String(ev.kind) === 'purchase' && st.owned[String(ev.payload && ev.payload.vehicle_id || '')] === true) {
          st.ledger.set(id, 'dup'); dup.push({ event_id: id, reason: 'VEHICLE_ALREADY_OWNED' }); continue;
        }
        st.coins += delta;
        if (String(ev.kind) === 'purchase' && ev.payload && ev.payload.vehicle_id) st.owned[String(ev.payload.vehicle_id)] = true;
        st.ledger.set(id, 'applied');
        st.applied.push({ event_id: id, delta, device, kind: ev.kind });
        applied.push({ event_id: id });
      }
      applyPatch(body.patch);
      st.revision += 1;
      return send(200, {
        status: 'APPLIED', revision: st.revision, save: save(),
        applied_events: applied, duplicate_events: dup, rejected_events: rejected,
      });
    });
  });

  return {
    st,
    async listen() {
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      return server.address().port;
    },
    base(port) { return `http://127.0.0.1:${port}/r5`; },
    async close() { await new Promise(r => server.close(r)); },
  };
}

/* ------------------------------------------------------------ 用例 */
async function main() {
  console.log('AGO-WB-REAL-002 赛车同步字段权威/并发探针（隔离，127.0.0.1）');
  console.log('='.repeat(78));

  /* F1 覆盖矩阵（静态） */
  const gwSrc = fs.readFileSync(path.join(ROOT, 'docs/r5/isolated-shared-gateway.mjs'), 'utf8');
  const patchKeys = Object.keys(buildPatch({
    owned: {}, current: { vehicle: 'red' }, chapter1: { state: 'idle' }, chapter2: { state: 'idle' },
    story: {}, study: {}, achievements: {}, rewardLedger: {}, claims: [], coins: { appliedRewards: [] },
  }));
  const untouched = patchKeys.filter(k => !new RegExp('\\b' + k + '\\b').test(gwSrc));
  const fragUntouched = !/\bfragments\b/.test(gwSrc) && !/\bitems\b/.test(gwSrc);
  check('F1a', '既有隔离网关不读 patch', !/\bpatch\b/.test(gwSrc),
    `源码 patch 出现 0 次；客户端上送 ${patchKeys.length} 个字段，其中 ${untouched.length} 个网关从未引用：${untouched.join(',')}`);
  check('F1b', '碎片/道具字段无任何云端处理', fragUntouched,
    `网关源码 items/fragments 出现 0 次（碎片仅可能以 item_grant 事件上送，网关不记数量）`);

  /* F6 用「既有隔离网关」真实跑一次带碎片/剧情/学习的同步，看云端是否权威 */
  const shared = createSharedGateway({ port: 0, host: '127.0.0.1', initialCoins: 5000 });
  const sharedPort = await shared.listen();
  const devF = makeStorage(seedLocal({
    study: { math: 20 }, story: { ch1: true }, fragments: { flame: 7 },
    tx: [{ id: 'tx-frag-1', kind: 'grant', amount: 0 }],
  }));
  const cliF = createFamilySync({
    baseUrl: `http://127.0.0.1:${sharedPort}`, storage: devF, deviceToken: 'iso-device-mom',
  });
  const stF = await cliF.sync();
  const viewF = await (await fetch(`http://127.0.0.1:${sharedPort}/v1/racing/save/get`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' }, body: '{}',
  })).json();
  const cloudKeys = Object.keys(viewF.save || {});
  check('F6a', '既有网关回读存档无 剧情/学习/碎片 字段', !cloudKeys.includes('story') && !cloudKeys.includes('study') && !cloudKeys.includes('fragments'),
    `GET save 键=${cloudKeys.join(',')}`);
  const afterF = readLocalSave(devF);
  const keptAfter = ['story', 'study', 'fragments'].filter(k => Object.keys(afterF[k] || {}).length > 0);
  check('F6b', '同步后本地剧情/学习记录/碎片保留（「缺字段」不再被当成「空」）', keptAfter.length === 3,
    `本地 study=${JSON.stringify(afterF.study)} story=${JSON.stringify(afterF.story)} fragments=${JSON.stringify(afterF.fragments)}；同步前 study={math:20} story={ch1:true} fragments={flame:7}。修复前（父提交 ea21e0d0）此三项均被清空，本项为缺陷复现；现已按 SUPERVISOR 7550598518 修复`);
  check('F6c', '权威字段齐全时仍报 SYNCED，并如实列出被保留的字段', stF.status === 'SYNCED' && (stF.preserved_fields || []).length > 0,
    `status=${stF.status} preserved=${JSON.stringify(stF.preserved_fields || [])}`);
  await shared.close();

  /* F2/F3 真实客户端并发 + CAS 重试（union-mono 测试侧策略） */
  const g1 = makeProbeGateway({ policy: 'union' });
  const p1 = await g1.listen();
  const base1 = g1.base(p1);
  const mom = makeStorage(seedLocal({
    coins: 5000,
    tx: [{ id: 'tx-moto-1', kind: 'purchase', amount: -1500, vehicle_id: 'moto', reason: 'buy' }],
  }));
  const ipad = makeStorage(seedLocal({ coins: 5000, study: { math: 20 } }));
  const cMom = createFamilySync({ baseUrl: base1, storage: mom, deviceToken: 'iso-device-mom' });
  const cIpad = createFamilySync({ baseUrl: base1, storage: ipad, deviceToken: 'iso-device-ipad' });

  const [rMom, rIpad] = await Promise.all([cMom.sync(), cIpad.sync()]);
  const syncReqs = g1.st.requests.filter(r => r.route.endsWith('/sync'));
  const conflictSeen = syncReqs.length >= 2 && g1.st.requests.filter(r => r.route.endsWith('/get')).length >= 2;
  check('F2a', '并发同基版本：一成一冲突后客户端自动重试成功', rMom.status === 'SYNCED' && rIpad.status === 'SYNCED',
    `mom=${rMom.status} ipad=${rIpad.status}；sync 请求 ${syncReqs.length} 次、get ${g1.st.requests.filter(r => r.route.endsWith('/get')).length} 次`);
  check('F2b', '并发后金币不丢不重（5000-1500=3500）', g1.st.coins === 3500, `服务端余额=${g1.st.coins}`);
  check('F2c', '并发后车辆权益保留', g1.st.owned.moto === true, `owned=${JSON.stringify(g1.st.owned)}`);
  check('F2d', '并发后学习记录保留', g1.st.study.math === 20, `study=${JSON.stringify(g1.st.study)}`);
  const appliedOnce = g1.st.applied.filter(a => a.event_id === 'tx-moto-1').length === 1;
  check('F3', '重试不重复入账（同一 event 只入账一次）', appliedOnce,
    `applied=${JSON.stringify(g1.st.applied)}；重试请求体事件数=${syncReqs.map(r => (r.body.events || []).length).join('/')}`);

  /* F5 同一客户端、同一场景，union-mono 下不丢新存档 */
  check('F5', 'union-mono（测试侧假设）下当代设备不丢他设备新存档', g1.st.owned.moto === true && g1.st.study.math === 20,
    `owned.moto=${g1.st.owned.moto} study.math=${g1.st.study.math}`);
  await g1.close();

  /* F7 两设备并发买同一辆车（不同 event_id）：只扣一次、另一笔明确判重，不静默丢 */
  const g3 = makeProbeGateway({ policy: 'union' });
  const p3 = await g3.listen();
  const base3 = g3.base(p3);
  const mkBuyer = (dev, txid) => makeStorage(seedLocal({
    coins: 5000, tx: [{ id: txid, kind: 'purchase', amount: -1500, vehicle_id: 'moto', reason: 'buy' }],
  }));
  const cM = createFamilySync({ baseUrl: base3, storage: mkBuyer('iso-device-mom', 'tx-buy-mom'), deviceToken: 'iso-device-mom' });
  const cG = createFamilySync({ baseUrl: base3, storage: mkBuyer('iso-device-grandma', 'tx-buy-gma'), deviceToken: 'iso-device-grandma' });
  const [rM, rG] = await Promise.all([cM.sync(), cG.sync()]);
  const dupCount = g3.st.ledger.size;
  check('F7', '并发重复购买同一车辆：只扣一次款、第二笔判重不收负余额',
    g3.st.coins === 3500 && g3.st.owned.moto === true && g3.st.applied.length === 1,
    `余额=${g3.st.coins}（应 3500，只扣一次）；applied=${g3.st.applied.length} 笔；裁定条目=${dupCount}；mom=${rM.status} grandma=${rG.status}`);
  await g3.close();

  /* F8 类型 / 非法值（CLOSEOUT-20261210 第 2 项：非仅键存在） */
  {
    const local = makeStorage(seedLocal({ coins: 4000, study: { math: 20 }, fragments: { flame: 7 } }));
    const before = readLocalSave(local);
    const dirty = { coins_balance: '5000', owned: [], claims: {}, current_vehicle: '',
      story: { ch1: true }, study: { math: 20 }, fragments: { flame: 7 } };
    const ins = inspectSave(dirty);
    const w = writeLocalSave(local, dirty);
    const after = readLocalSave(local);
    check('F8a', '关键字段类型/非法值被识别（字符串余额、数组 owned、对象 claims、空 current_vehicle）',
      ['coins_balance', 'owned', 'claims', 'current_vehicle'].every(k => ins.invalid.includes(k)) && ins.ok === false,
      `invalid=${JSON.stringify(ins.invalid)} ok=${ins.ok}`);
    check('F8b', '脏余额不写入本地（不产生 NaN/字符串余额），保留原 4000',
      after.coins.coins === 4000 && typeof after.coins.coins === 'number',
      `本地 coins=${JSON.stringify(after.coins.coins)}；修复前为 Number('5000')=5000 或 NaN，会把存档写成脏值却仍报 SYNCED`);
    check('F8c', '非法 owned/claims 不覆盖本地（本地原值保留）',
      JSON.stringify(after.owned) === JSON.stringify(before.owned) && JSON.stringify(after.claims) === JSON.stringify(before.claims),
      `owned=${JSON.stringify(after.owned)} claims=${JSON.stringify(after.claims)}`);
    check('F8d', 'writeLocalSave 如实回报 authoritative_invalid',
      Array.isArray(w.authoritative_invalid) && w.authoritative_invalid.length >= 4,
      `authoritative_invalid=${JSON.stringify(w.authoritative_invalid || [])}`);
    const okSave = { coins_balance: 5100, owned: { moto: true }, claims: [], coin_rewards: [],
      current_vehicle: 'moto', story: {}, study: {}, fragments: {} };
    const local2 = makeStorage(seedLocal({ coins: 4000 }));
    const w2 = writeLocalSave(local2, okSave);
    const a2 = readLocalSave(local2);
    check('F8e', '合法值照常写入（余额 5100、车辆 moto），不被类型校验误拦',
      a2.coins.coins === 5100 && a2.current.vehicle === 'moto' && (w2.authoritative_invalid || []).length === 0,
      `coins=${a2.coins.coins} vehicle=${a2.current.vehicle} invalid=${JSON.stringify(w2.authoritative_invalid || [])}`);
  }

  /* F9 生日车：不上送、不被云端写回、当前车回落 red */
  {
    const st9 = makeStorage(seedLocal({ coins: 5000, owned: { 'birthday-star-6': true, moto: true } }));
    const patch9 = buildPatch(readLocalSave(st9));
    const ev9 = eventsFromTx([{ id: 'tx-bd-1', kind: 'grant', amount: 0, vehicle_id: 'birthday-star-6' }]);
    const w9 = writeLocalSave(st9, { coins_balance: 5000, owned: { 'birthday-star-6': true, moto: true },
      current_vehicle: 'red', claims: [], coin_rewards: [] });
    const after9 = readLocalSave(st9);
    check('F9', '生日车不进 patch / 不进事件 / 不被云端写回本地 owned',
      !Object.keys(patch9.owned || {}).some(k => /birthday/.test(k)) && ev9.length === 0
        && !Object.keys(after9.owned || {}).some(k => /birthday/.test(k)) && after9.owned.moto === true,
      `patch.owned=${JSON.stringify(patch9.owned)} events=${ev9.length} local.owned=${JSON.stringify(after9.owned)}`);
  }

  /* F10 部分/脏响应：本地不落地、不报 SYNCED；恢复后重发不重复入账
   * 说明：事件队列会随服务端 applied 确认出队，但事件本身由本地 tx 派生（event_id 幂等），
   * 所以「不出队」不是安全前提；真正的安全前提是「本轮不把不可用存档写进本地 + 事件可重发」。 */
  {
    let dirtyOn = true;
    const g10 = makeProbeGateway({ policy: 'union',
      dirty: s => { if (!dirtyOn) return s; delete s.coins_balance; return s; } });
    const p10 = await g10.listen();
    const base10 = g10.base(p10);
    const dev10 = makeStorage(seedLocal({
      coins: 5000, tx: [{ id: 'tx-p10', kind: 'purchase', amount: -1500, vehicle_id: 'moto', reason: 'buy' }],
    }));
    const c10 = createFamilySync({ baseUrl: base10, storage: dev10, deviceToken: 'iso-device-mom' });
    const r10 = await c10.sync();
    const local10 = readLocalSave(dev10);
    check('F10a', '缺权威字段的响应 → SAVE_INCOMPLETE_AUTHORITATIVE，本地不写入（余额仍 5000）',
      r10.status === 'SAVE_INCOMPLETE_AUTHORITATIVE' && local10.coins.coins === 5000
        && r10.local_write === 'SKIPPED_UNUSABLE_SAVE',
      `status=${r10.status} local_write=${r10.local_write} 本地 coins=${local10.coins.coins} 服务端 coins=${g10.st.coins} applied=${g10.st.applied.length}`);
    dirtyOn = false;
    const r10b = await c10.sync();
    const local10b = readLocalSave(dev10);
    check('F10b', '网关恢复后重发即落地：SYNCED、余额 3500、moto 到手、只入账一次（不重复扣款）',
      r10b.status === 'SYNCED' && local10b.coins.coins === 3500 && local10b.owned.moto === true
        && g10.st.applied.length === 1,
      `status=${r10b.status} 本地 coins=${local10b.coins.coins} owned=${JSON.stringify(local10b.owned)} applied=${g10.st.applied.length}`);
    await g10.close();

    let dirty2 = true;
    const g11 = makeProbeGateway({ policy: 'union',
      dirty: s => { if (!dirty2) return s; return { ...s, coins_balance: '3500' }; } });
    const p11 = await g11.listen();
    const base11 = g11.base(p11);
    const dev11 = makeStorage(seedLocal({
      coins: 5000, tx: [{ id: 'tx-p11', kind: 'purchase', amount: -1500, vehicle_id: 'moto', reason: 'buy' }],
    }));
    const c11 = createFamilySync({ baseUrl: base11, storage: dev11, deviceToken: 'iso-device-ipad' });
    const r11 = await c11.sync();
    const local11 = readLocalSave(dev11);
    check('F10c', '字符串余额响应 → SAVE_INVALID_AUTHORITATIVE，本地余额保持 5000 且非 NaN',
      r11.status === 'SAVE_INVALID_AUTHORITATIVE' && local11.coins.coins === 5000
        && Number.isFinite(local11.coins.coins),
      `status=${r11.status} 本地 coins=${JSON.stringify(local11.coins.coins)} 服务端 coins=${g11.st.coins}`);
    dirty2 = false;
    const r11b = await c11.sync();
    const local11b = readLocalSave(dev11);
    check('F10d', '脏值恢复后重发：SYNCED + 余额 3500（不出现 NaN/字符串余额）',
      r11b.status === 'SYNCED' && local11b.coins.coins === 3500 && typeof local11b.coins.coins === 'number',
      `status=${r11b.status} 本地 coins=${JSON.stringify(local11b.coins.coins)}`);
    await g11.close();
  }

  /* F4 对照：wholesale 整块覆盖 → 两个更锋利的失效点（量化风险） */
  const g2 = makeProbeGateway({ policy: 'wholesale' });
  const p2 = await g2.listen();
  const base2 = g2.base(p2);
  // F4a：同一同步请求内，事件刚授予的车辆权益被该请求自带的（同步前构建的）patch 立刻覆盖
  const mom2 = makeStorage(seedLocal({
    coins: 5000, tx: [{ id: 'tx-moto-1', kind: 'purchase', amount: -1500, vehicle_id: 'moto', reason: 'buy' }],
  }));
  const cMom2 = createFamilySync({ baseUrl: base2, storage: mom2, deviceToken: 'iso-device-mom' });
  const rMom2 = await cMom2.sync();
  check('F4a', '【风险对照】wholesale 下同请求内购买被自身 patch 覆盖（扣钱不得车）',
    g2.st.coins === 3500 && g2.st.owned.moto !== true,
    `事件入账后余额=${g2.st.coins}（已扣 1500），但 owned=${JSON.stringify(g2.st.owned)}；sync=${rMom2.status}；` +
    `patch 由同步前本地状态构建，故不含本次购买的 moto`);

  // F4b：他设备陈旧 patch 覆盖已存在的权益（真实「覆盖新存档」场景）
  const mom3 = makeStorage(seedLocal({ coins: 3500, owned: { moto: true } })); // 权益已在本地并已同步过
  const cMom3 = createFamilySync({ baseUrl: base2, storage: mom3, deviceToken: 'iso-device-mom' });
  await cMom3.sync();
  const hadMoto = g2.st.owned.moto === true;
  const grandma2 = makeStorage(seedLocal({ coins: 3500, owned: {}, study: { math: 35 } }));
  const cG2 = createFamilySync({ baseUrl: base2, storage: grandma2, deviceToken: 'iso-device-grandma' });
  const rG2 = await cG2.sync();   // 外婆手机 owned={} 的陈旧 patch 后到
  check('F4b', '【风险对照】wholesale 下陈旧 patch 覆盖他设备新存档：车辆权益丢失',
    hadMoto && g2.st.owned.moto !== true,
    `覆盖前 owned.moto=${hadMoto}，覆盖后 owned=${JSON.stringify(g2.st.owned)}；金币=${g2.st.coins}（走事件未受影响）；外婆 sync=${rG2.status}`);
  await g2.close();

  const pass = results.filter(r => r.ok).length;
  console.log('='.repeat(78));
  console.log(`合计 ${pass}/${results.length} PASS`);
  const failedIds = results.filter(r => !r.ok).map(r => r.id);
  if (failedIds.length) console.log('未通过: ' + failedIds.join(', '));
  if (JSON_OUT) console.log(JSON.stringify({
    total: results.length, pass, results,
    patchKeys, untouchedByHarnessGateway: untouched,
    note: 'union-mono 为测试侧策略假设，非业务裁定；生产同步服务实现不在仓库内',
  }, null, 2));
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });
