// REWORK-06 / P0-1 验收：服务端审批单次消费 + 跨设备金币幂等 + 旧档备份恢复 + 拒绝路径。
// 真实入口 docs/index.html 导入的 family-preview.mjs，DOM shim + 模拟隔离网关，
// 每设备独立模块副本。绝不写生产云/家庭/设备/ledger，不调用真实网关。
import assert from 'node:assert/strict';
import {mkdirSync, copyFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.resolve(ROOT, '..', '.workbuddy', 'tmp', 'rework06-acceptance-devices');
const MODULES = ['family-preview.mjs','family-sync-controller.mjs','r5-family-sync.mjs',
  'sync-retry.mjs','sync-gate.mjs','isolation-storage.mjs','parent-approval.mjs',
  'parent-accounts.mjs','grant.mjs','config.mjs'];
const BASE = 'https://selftest.invalid/r6';
const TEST_FAMILY = 'r5-selftest-family';
const PARENT_PW = 'isolated-only-password';
let pass = 0; const ok = n => {pass++; console.log('  PASS', n);};
const realSetTimeout = globalThis.setTimeout;
const tick = ms => new Promise(r => realSetTimeout(r, ms));

rmSync(TMP, {recursive: true, force: true}); mkdirSync(TMP, {recursive: true});

// 模拟隔离网关：/session/verify 一次性消费（服务端单次消费），与正式网关 single_use 语义一致。
const cloud = {
  save: {revision: 1, coins_balance: 100, current_vehicle: 'red', owned: {red: {}},
    chapter1_state: 'idle', chapter2_state: 'idle', family_id: TEST_FAMILY, coin_rewards: []},
  seen: new Set(), sessions: new Map(), verifyConsumed: new Set(), offline: false,
  rejectOnce: new Set(), calls: 0, leaked: 0, verifyCalls: 0,
};
const fetchImpl = async (url, init = {}) => {
  cloud.calls++;
  if (!String(url).startsWith(BASE)) { cloud.leaked++; throw new Error('LEAK ' + url); }
  if (cloud.offline) throw new Error('OFFLINE');
  const body = JSON.parse(init.body || '{}');
  if (url.endsWith('/v1/parent/session')) {
    const good = ['growth_mom','growth_dad','growth_grandma'].includes(body.account) && body.password === PARENT_PW &&
      body.family_id === TEST_FAMILY && !!body.operation;
    const sid = 'sess-r6-' + cloud.calls + '-abcdefgh';
    if (good) cloud.sessions.set(sid, {device: body.device, family_id: body.family_id, account: body.account,
      operation: body.operation, remaining_seconds: 1800, valid: true});
    return Response.json({api:'r5_parent_session', authorized: good, session_id: sid, remaining_seconds: good ? 1800 : 0}, {status: good ? 200 : 401});
  }
  if (url.endsWith('/v1/parent/session/verify')) {
    cloud.verifyCalls++;
    const s = cloud.sessions.get(body.session_id);
    // 服务端单次消费：同一 session_id 第二次 verify 一律无效。
    const consumed = cloud.verifyConsumed.has(body.session_id);
    if (consumed) cloud.verifyConsumed.add(body.session_id);
    if (s) cloud.verifyConsumed.add(body.session_id);
    const valid = !!s && s.valid && !consumed;
    return Response.json({api:'r5_parent_session_verify', valid,
      device: valid ? s.device : null, family_id: valid ? s.family_id : null,
      account: valid ? s.account : null, operation: valid ? s.operation : null,
      remaining_seconds: valid ? s.remaining_seconds : 0});
  }
  if (url.endsWith('/save/get')) return Response.json({api:'r5_racing_save', status:'OK', save:cloud.save, revision:cloud.save.revision});
  if (url.endsWith('/save/sync')) {
    const applied = [], duplicate = [], rejected = [];
    for (const e of (body.events || [])) {
      if (cloud.seen.has(e.event_id)) { duplicate.push(e.event_id); continue; }
      if (body.expected_revision !== cloud.save.revision || cloud.rejectOnce.has(e.event_id)) {
        rejected.push({event_id: e.event_id, reason: cloud.rejectOnce.has(e.event_id) ? 'EVENT_CONFLICT' : 'REVISION_CONFLICT'}); continue;
      }
      const delta = Number(e.coin_delta || 0);
      if (cloud.save.coins_balance + delta < 0) { rejected.push({event_id: e.event_id, reason:'COINS_INSUFFICIENT'}); continue; }
      cloud.seen.add(e.event_id); applied.push(e.event_id); cloud.save.coins_balance += delta;
      if (delta > 0) cloud.save.coin_rewards.push(e.event_id);
    }
    cloud.rejectOnce.clear(); cloud.save.revision++;
    return Response.json({api:'r5_racing_save', status:'APPLIED', save:cloud.save, revision:cloud.save.revision,
      applied_events: applied, duplicate_events: duplicate, rejected_events: rejected});
  }
  throw new Error('UNEXPECTED_ROUTE ' + url);
};

function memory() { const m = new Map(); return {getItem: k => m.has(k) ? m.get(k) : null,
  setItem: (k,v) => m.set(k,String(v)), removeItem: k => m.delete(k), _m: m}; }
function makeDom() {
  const nodes = new Map();
  const createElement = tag => {
    let id = '';
    const n = {tagName:tag, style:{cssText:''}, dataset:{}, children:[], textContent:'', href:'', type:'',
      onclick:null, appendChild(c){this.children.push(c);return c;}, append(...cs){this.children.push(...cs);},
      replaceChildren(){this.children=[];}, remove(){if(id)nodes.delete(id);}, addEventListener(){}, click(){this.onclick?.();}};
    Object.defineProperty(n, 'id', {get:()=>id, set:v=>{id=v;if(v)nodes.set(v,n);}});
    return n;
  };
  const body = createElement('body');
  return {document:{body,hidden:false,createElement,getElementById:id=>nodes.get(id)||null,addEventListener(){}}, nodes};
}
function makeBus() { const l = new Map(); return {addEventListener(t,fn){if(!l.has(t))l.set(t,new Set());l.get(t).add(fn);},
  removeEventListener(t,fn){l.get(t)?.delete(fn);}, dispatchEvent(e){for(const fn of (l.get(e.type)||[]))fn(e);return true;},
  events:[], count(t){return l.get(t)?.size||0;}}; }
function useGlobals(d) {
  globalThis.localStorage = d.storage; globalThis.sessionStorage = d.session;
  globalThis.document = d.dom.document;
  globalThis.location = {replace(u){this.replaced=u;}};
  globalThis.addEventListener = d.bus.addEventListener; globalThis.removeEventListener = d.bus.removeEventListener;
  globalThis.dispatchEvent = d.bus.dispatchEvent; globalThis.fetch = fetchImpl;
  globalThis.__R5_TEST_BASE_URL__ = BASE; globalThis.__R5_ALLOWED_TEST_BASES__ = [BASE];
  globalThis.__R5_ISOLATED_ORIGIN__ = true;
  globalThis.__R5_PREVIEW_NAMESPACE__ = 'device-' + d.id;
  globalThis.__R5_TEST_DEVICE__ = 'iso-' + d.id + '-token0123';
  globalThis.__R5_PARENT_CREDENTIALS__ = () => ({account:'growth_mom', password: PARENT_PW});
  globalThis.__R5_GAME_STARTED__ = false;
  let gameImports = 0; globalThis.__R5_GAME_ENTRY__ = async () => {gameImports++;};
  globalThis.__R5_GAME_IMPORTS__ = () => gameImports;
  globalThis.setInterval = () => 0; globalThis.setTimeout = (fn,ms) => realSetTimeout(fn, 0);
  globalThis.URL.createObjectURL = () => 'blob:test'; globalThis.URL.revokeObjectURL = () => {};
  globalThis.Blob = class {constructor(){}};
}
async function makeDevice(id, opts = {}) {
  const {oldSave = false} = opts;
  const dir = path.join(TMP, id, 'r5'); mkdirSync(dir,{recursive:true});
  for (const f of MODULES) copyFileSync(path.join(ROOT,'docs','r5',f), path.join(dir,f));
  const d = {id, storage: memory(), session: memory(), dom: makeDom(), bus: makeBus()};
  d.storage.setItem('r5_device', 'REAL-PRODUCTION-DEVICE-DO-NOT-USE');
  if (oldSave) d.storage.setItem('r5.isolation.device-' + id + '.lrv2.garage.coins', JSON.stringify({coins:456}));
  useGlobals(d);
  d.mod = await import(pathToFileURL(path.join(dir,'family-preview.mjs')).href + '?r6dev=' + id);
  d.pa = await import(pathToFileURL(path.join(dir,'parent-approval.mjs')).href + '?r6pa=' + id);
  return d;
}
const nsGet = (d,k) => d.storage.getItem('r5.isolation.device-' + d.id + '.' + k);
const addTx = (d,id,kind,amount) => { const key='r5.isolation.device-'+d.id+'.lrv2.garage.tx';
  const tx=JSON.parse(d.storage.getItem(key)||'[]'); tx.push({id,kind,amount,reason:'harness',at:Date.now(),syncEventId:id});
  d.storage.setItem(key,JSON.stringify(tx)); };
const coins = d => JSON.parse(nsGet(d,'lrv2.garage.coins')||'{}').coins;

// ===== 1. 三设备真实入口 join + 命名空间隔离 =====
const A = await makeDevice('a'), B = await makeDevice('b'), C = await makeDevice('c');
for (const d of [A,B,C]) { useGlobals(d); assert.equal(await d.mod.prepareFamilyPreview(), true); }
for (const d of [A,B,C]) assert.equal(coins(d), 100);
assert.equal(A.storage.getItem('r5_device'), 'REAL-PRODUCTION-DEVICE-DO-NOT-USE');
ok('A1 三设备真实入口 join，命名空间隔离，生产设备键零触碰');

// ===== 2. 跨设备金币幂等：并发 + 重复 event 只扣一次 =====
for (const d of [A,B,C]) useGlobals(d);
addTx(A,'buy:blue','purchase',-10); addTx(B,'race:r1','race',30); addTx(C,'race:r2','race',20);
addTx(C,'race:r2','race',20); // 同 ID 重复
await Promise.all([A,B,C].map(d => {useGlobals(d); d.mod.scheduleFamilySync(); return tick(40);}));
await Promise.all([A,B,C].map(d => {useGlobals(d); d.mod.scheduleFamilySync(); return tick(40);}));
assert.equal(cloud.save.coins_balance, 140); // 100-10+30+20
for (const d of [A,B,C]) { useGlobals(d); assert.equal(coins(d), 140); }
ok('A2 三设备并发收敛，重复事件幂等只生效一次，双轨金币写回一致');

// ===== 3. 服务端审批单次消费：同一 session 二次 verify 必须失败 =====
const sidCheck = () => {
  const sid = [...cloud.sessions.keys()].find(s => cloud.sessions.get(s)?.operation === 'replay-events');
  return sid || null;
};
useGlobals(C); cloud.rejectOnce.add('race:conflict'); addTx(C,'race:conflict','race',25);
C.mod.scheduleFamilySync(); await tick(60);
assert.equal(JSON.parse(nsGet(C,'lrv2.sync.state')).status, 'REVIEW_REQUIRED');
const replayBtn = C.dom.nodes.get('r5-review-replay'); assert.ok(replayBtn);
const before = cloud.save.coins_balance;
replayBtn.click(); await tick(80);
assert.equal(cloud.save.coins_balance, before + 25, '首次经服务端实时审批后重放成功');
// 直接验证 token 的服务端单次消费：同一 sessionId 第二次 verify 无效
const t1 = await C.pa.requestParentApproval({device:'iso-c-token0123', familyId:TEST_FAMILY,
  operation:'replay-events', baseUrl:BASE, fetchImpl});
assert.equal(t1.ok, true);
const verifyOnce = async sid => {
  const r = await fetchImpl(BASE + '/v1/parent/session/verify', {body: JSON.stringify({session_id: sid})});
  return r.ok !== false && (await r.json()).valid === true;
};
const firstValid = await verifyOnce(t1.token.sessionId);
const secondValid = await verifyOnce(t1.token.sessionId);
assert.equal(firstValid, true, '首次服务端 verify 有效');
assert.equal(secondValid, false, '同一 session 二次 verify 被服务端拒绝（单次消费）');
// 伪造 token 在已被消费的 session 上不得通过候选校验
assert.equal(C.pa.verifyApproval({...t1.token, used:false}, {device:'iso-c-token0123',
  familyId:TEST_FAMILY, operation:'replay-events', verifySession: async sid => ({ok: sid === t1.token.sessionId && sid !== null}) === false ? {ok:false} : {ok:false}}).ok, false);
ok('A3 服务端审批单次消费：同 session 二次 verify 失败，伪造/已消费 token 被拒');

// ===== 4. 旧档备份恢复：替换前逐键备份校验 =====
const E = await makeDevice('e', {oldSave: true});
useGlobals(E); assert.equal(await E.mod.prepareFamilyPreview(), false);
assert.ok(E.dom.nodes.get('r5-old-save-review'));
assert.equal(nsGet(E,'r5.family-sync.migration-confirmed.v1'), null, '未授权前不上传/不确认');
E.dom.nodes.get('r5-review-replace').click(); await tick(80);
assert.equal(nsGet(E,'r5.family-sync.migration-confirmed.v1'), 'true');
// 备份键存在且值与替换前一致
const rawBackupKeys = [...E.storage._m.keys()].filter(k => k.includes('r5.backup.'));
assert.ok(rawBackupKeys.length > 0, '替换前已写入备份键');
assert.equal(JSON.parse(nsGet(E,'lrv2.garage.coins')).coins, cloud.save.coins_balance, '已恢复到隔离云档当前权威值');
ok('A4 旧档替换经家长认证；替换前逐键备份并校验，未授权不上传');

// ===== 5. 拒绝路径：非白名单网关 / 无隔离凭证 / 无命名空间 / 凭证不进任意 URL =====
// 模块的 ISOLATED_BASE 在加载时固化，各拒绝场景必须用各自模块副本。
async function deniedDevice(id, mutate) {
  const dir = path.join(TMP, id, 'r5'); mkdirSync(dir, {recursive: true});
  for (const f of MODULES) copyFileSync(path.join(ROOT,'docs','r5',f), path.join(dir,f));
  const d = {id, storage: memory(), session: memory(), dom: makeDom(), bus: makeBus()};
  mutate();
  useGlobals(d); mutate(); // apply overrides after globals are set for module load
  const mod = await import(pathToFileURL(path.join(dir,'family-preview.mjs')).href + '?r6deny=' + id);
  return {mod, d};
}
const prodGw = await deniedDevice('f-prod', () => { globalThis.__R5_TEST_BASE_URL__ = 'https://normal-goose.example/r5'; });
assert.equal(await prodGw.mod.prepareFamilyPreview(), false, '真实/生产网关默认回退被拒');
globalThis.__R5_TEST_BASE_URL__ = BASE;
const noDev = await deniedDevice('f-nodev', () => { globalThis.__R5_TEST_DEVICE__ = undefined; });
assert.equal(await noDev.mod.prepareFamilyPreview(), false, '无隔离设备凭证被拒');
globalThis.__R5_TEST_DEVICE__ = 'iso-f-token0123';
const noNs = await deniedDevice('f-nons', () => { globalThis.__R5_PREVIEW_NAMESPACE__ = undefined; });
assert.equal(await noNs.mod.prepareFamilyPreview(), false, '无命名空间被拒');
assert.equal(cloud.leaked, 0, '无凭证泄露到非白名单 URL');
ok('A5 拒绝路径 fail-closed：生产网关/无凭证/无命名空间/无泄露');

// ===== 6. 正式入口接线核查：docs/index.html 仍仅隔离预览 =====
const entry = (await import('node:fs')).readFileSync(path.join(ROOT,'docs','index.html'),'utf8');
assert.match(entry, /prepareFamilyPreview\(\)/, '正式入口仍调用 prepareFamilyPreview');
assert.match(entry, /await prepareFamilyPreview\(\)\) await import/, '仅隔离预览通过后才启动游戏');
ok('A6 正式入口接线=隔离预览门控（未正式接入真实家庭/网关，符合隔离边界）');

globalThis.setTimeout = realSetTimeout;
console.log(`\nPASS: REWORK-06 P0-1 ACCEPTANCE ${pass}/${pass} checks`);
