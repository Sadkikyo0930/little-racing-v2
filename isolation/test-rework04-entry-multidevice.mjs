// REWORK-03 / P0-1: REAL entry + REAL controller + mock gateway, 3 devices.
// docs/index.html calls prepareFamilyPreview()/scheduleFamilySync(); this harness
// imports the very same modules (fresh copy per device) and drives those exports.
// No production cloud, no production family, no real ledger, no GitHub writes.
import assert from 'node:assert/strict';
import {mkdirSync, copyFileSync, rmSync, readdirSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// RESUME-22: 夹具目录不再假定「仓库根下必有 .workbuddy/tmp」（会拼出 .workbuddy/tmp/.workbuddy/tmp）。
const TMP = process.env.RACING_TEST_TMP
  ? path.resolve(process.env.RACING_TEST_TMP)
  : path.join(os.tmpdir(), 'ago-racing-rework04-devices');
// 依赖闭包整体复制（手写清单曾漏项）。
const MODULES = readdirSync(path.join(ROOT, 'docs', 'r5')).filter(f => f.endsWith('.mjs'));
const BASE = 'https://selftest.invalid/r5';
const TEST_FAMILY = 'r5-selftest-family';
let pass = 0;
const ok = name => { pass++; console.log('  PASS', name); };
const realSetTimeout = globalThis.setTimeout;
const tick = ms => new Promise(r => realSetTimeout(r, ms));

rmSync(TMP, {recursive: true, force: true});
mkdirSync(TMP, {recursive: true});

// ---- Shared mock gateway: revision CAS + event_id idempotency + fault injection ----
const cloud = {
  save: {revision: 1, coins_balance: 200, current_vehicle: 'red', owned: {red: {}},
    chapter1_state: 'idle', chapter2_state: 'idle', family_id: TEST_FAMILY, coin_rewards: []},
  seen: new Set(), offline: false, rejectOnce: new Set(), calls: 0,
  // RESUME-22: REWORK-05/07 契约要求家长审批绑定网关签发的真实会话回执（session_id + live verify）。
  sessions: new Map(), sessSeq: 0,
};
const fetchImpl = async (url, init = {}) => {
  cloud.calls++;
  if (cloud.offline) throw new Error('OFFLINE');
  const body = JSON.parse(init.body || '{}');
  if (url.endsWith('/save/get')) {
    return Response.json({api: 'r5_racing_save', status: 'OK', save: cloud.save, revision: cloud.save.revision});
  }
  // REWORK-04: real parent-session endpoint on the ISOLATED gateway only.
  if (url.endsWith('/v1/parent/session')) {
    if (body.family_id !== TEST_FAMILY) return Response.json({api:'r5_parent_session', authorized:false, remaining_seconds:0}, {status:403});
    const okCred = ['growth_mom','growth_dad','growth_grandma'].includes(body.account) && body.password === 'correct-parent-password';
    if (!okCred) return Response.json({api:'r5_parent_session', authorized:false, remaining_seconds:0}, {status:401});
    const sid = 'sess-r4-' + (++cloud.sessSeq).toString(16).padStart(8, '0');
    cloud.sessions.set(sid, {family_id: body.family_id, device: body.device, account: body.account,
      operation: body.operation, remaining_seconds: 1800});
    return Response.json({api:'r5_parent_session', authorized: true, session_id: sid, remaining_seconds: 1800});
  }
  if (url.endsWith('/v1/parent/session/verify')) {
    const ses = cloud.sessions.get(body.session_id);
    if (!ses || ses.device !== body.device || ses.family_id !== body.family_id) {
      return Response.json({api:'r5_parent_session_verify', valid:false});
    }
    return Response.json({api:'r5_parent_session_verify', valid:true, device: ses.device,
      family_id: ses.family_id, account: ses.account, operation: ses.operation,
      remaining_seconds: ses.remaining_seconds});
  }
  if (url.endsWith('/save/sync')) {
    const applied = [], duplicate = [], rejected = [];
    for (const e of (body.events || [])) {
      if (cloud.seen.has(e.event_id)) { duplicate.push(e.event_id); continue; }
      if (body.expected_revision !== cloud.save.revision || cloud.rejectOnce.has(e.event_id)) {
        rejected.push({event_id: e.event_id, reason: cloud.rejectOnce.has(e.event_id) ? 'EVENT_CONFLICT' : 'REVISION_CONFLICT'});
        continue;
      }
      const delta = Number(e.coin_delta || 0);
      if (cloud.save.coins_balance + delta < 0) { rejected.push({event_id: e.event_id, reason: 'COINS_INSUFFICIENT'}); continue; }
      cloud.seen.add(e.event_id); applied.push(e.event_id);
      cloud.save.coins_balance += delta;
      if (delta > 0) cloud.save.coin_rewards.push(e.event_id);
    }
    cloud.rejectOnce.clear();
    cloud.save.revision++;
    return Response.json({api: 'r5_racing_save', status: 'APPLIED', save: cloud.save,
      revision: cloud.save.revision, applied_events: applied, duplicate_events: duplicate, rejected_events: rejected});
  }
  throw new Error('UNEXPECTED_ROUTE ' + url);
};

function memory() {
  const m = new Map();
  return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), _m: m};
}
function makeDom() {
  const nodes = new Map();
  const createElement = tag => {
    let id = '';
    const n = {tagName: tag, style: {cssText: ''}, dataset: {}, children: [], textContent: '', href: '',
      type: '', onclick: null, appendChild(c) { this.children.push(c); return c; },
      append(...cs) { this.children.push(...cs); }, replaceChildren() { this.children = []; },
      remove() { if (id) nodes.delete(id); }, addEventListener() {}, click() { this.onclick?.(); }};
    Object.defineProperty(n, 'id', {get: () => id, set: v => { id = v; if (v) nodes.set(v, n); }});
    return n;
  };
  const body = createElement('body');
  const document = {body, hidden: false, createElement, getElementById: id => nodes.get(id) || null, addEventListener() {}};
  return {document, nodes};
}
function makeEventBus() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of (listeners.get(ev.type) || [])) fn(ev); return true; },
    count(type) { return listeners.get(type)?.size || 0; },
  };
}
async function makeDevice(id, {isolated = true, offline = false, oldSave = false} = {}) {
  const dir = path.join(TMP, id, 'r5');
  mkdirSync(dir, {recursive: true});
  for (const f of MODULES) copyFileSync(path.join(ROOT, 'docs', 'r5', f), path.join(dir, f));
  const storage = memory(), session = memory(), dom = makeDom(), bus = makeEventBus();
  // RESUME-22: 隔离宿主注入项（REWORK-05+ 契约：来源/命名空间/设备凭证/网关白名单）。
  const isolatedOrigin = isolated;
  const namespace = isolated ? 'r5-r4-ns-' + id.slice(0, 12) : undefined;
  const deviceToken = isolated ? 'dev-' + id + '-token0123' : undefined;
  if (isolated) storage.setItem('r5.isolation.enabled', 'true');
  // 旧档写进模块实际读取的命名空间（否则 hasOldProgress 恒 false）。
  if (oldSave) storage.setItem('r5.isolation.' + namespace + '.lrv2.garage.coins', JSON.stringify({coins: 456}));
  storage.setItem('r5_device', 'dev-' + id + '-token0123');
  const statuses = [];
  bus.addEventListener('r5-sync-status', e => statuses.push(e.detail?.status));
  useGlobals({storage, session, dom, bus, statuses, isolatedOrigin, namespace, deviceToken});
  const mod = await import(pathToFileURL(path.join(dir, 'family-preview.mjs')).href + '?dev=' + id);
  const iso = await import(pathToFileURL(path.join(dir, 'isolation-storage.mjs')).href + '?dev=' + id);
  return {id, storage, session, dom, bus, statuses, mod, iso, isolatedOrigin, namespace, deviceToken};
}
function useGlobals(d) {
  globalThis.localStorage = d.storage;
  globalThis.sessionStorage = d.session;
  globalThis.document = d.dom.document;
  globalThis.location = {replace(u) { this.replaced = u; }};
  globalThis.addEventListener = d.bus.addEventListener;
  globalThis.removeEventListener = d.bus.removeEventListener;
  globalThis.dispatchEvent = d.bus.dispatchEvent;
  globalThis.fetch = fetchImpl;
  globalThis.__R5_TEST_BASE_URL__ = BASE;
  globalThis.__R5_ISOLATION__ = true;
  // RESUME-22: 真实 family-preview 自 REWORK-05 起必须同时具备 isolatedOrigin +
  // declaredNamespace + 注入设备凭证 + 网关白名单，由隔离宿主注入，缺项 fail-closed。
  globalThis.__R5_ISOLATED_ORIGIN__ = d.isolatedOrigin === true;
  globalThis.__R5_PREVIEW_NAMESPACE__ = d.namespace;
  globalThis.__R5_TEST_DEVICE__ = d.deviceToken;
  globalThis.__R5_ALLOWED_TEST_BASES__ = [BASE];
  // REWORK-05: 凭据由宿主回调在请求时提供（契约要求 function，不落全局明文字符串）。
  globalThis.__R5_PARENT_CREDENTIALS__ = () => ({account: 'growth_mom', password: 'correct-parent-password'});
  globalThis.setInterval = () => 0; // no background timers in the harness
  globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, 0); // bounded backoff runs immediately
  globalThis.URL.createObjectURL = () => 'blob:test';
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.Blob = class {constructor() {}};
}
// RESUME-22: 模块经命名空间隔离存储读写（前缀 r5.isolation.<ns>.），断言必须读同一命名空间。
const nsk = (d, key) => 'r5.isolation.' + d.namespace + '.' + key;
const raw = (d, key) => d.storage.getItem(nsk(d, key));
const addTx = (d, id, kind, amount) => {
  const tx = JSON.parse(raw(d, 'lrv2.garage.tx') || '[]');
  tx.push({id, kind, amount, reason: 'harness', at: Date.now(), syncEventId: id});
  d.storage.setItem(nsk(d, 'lrv2.garage.tx'), JSON.stringify(tx));
};
const coins = d => JSON.parse(raw(d, 'lrv2.garage.coins') || '{}').coins;

// === 1. Real entry + real controller: three devices join one shared cloud ===
const A = await makeDevice('a'), B = await makeDevice('b'), C = await makeDevice('c');
for (const d of [A, B, C]) { useGlobals(d); assert.equal(await d.mod.prepareFamilyPreview(), true); }
assert.equal(coins(A), 200); assert.equal(coins(B), 200); assert.equal(coins(C), 200);
ok('real docs/index.html entry creates controller and bridges cloud coins on all 3 devices');

// === 2. Concurrent gameplay: purchase / race reward / duplicate reward / two-way deltas ===
for (const d of [A, B, C]) useGlobals(d);
addTx(A, 'purchase:blue', 'purchase', -10);
addTx(B, 'race:r1', 'race', 30);
addTx(C, 'race:r2', 'race', 20);
addTx(C, 'race:r2', 'race', 20); // same syncEventId must not double-apply
await Promise.all([A, B, C].map(d => { useGlobals(d); d.mod.scheduleFamilySync(); return tick(40); }));
// simulate the app's 15s periodic refresh so lagging devices converge
await Promise.all([A, B, C].map(d => { useGlobals(d); d.mod.scheduleFamilySync(); return tick(40); }));
assert.equal(cloud.save.coins_balance, 240, '200 -10 +30 +20, duplicate ignored');
for (const d of [A, B, C]) { useGlobals(d); assert.equal(coins(d), 240); }
ok('3-device concurrent purchase/reward/duplicate: one cloud balance, no double charge');

// === 3. Conflict: full event retained, no blind retry, parent-approved replay via real UI ===
useGlobals(C);
cloud.rejectOnce.add('race:r3');
addTx(C, 'race:r3', 'race', 25);
C.mod.scheduleFamilySync(); await tick(60);
assert.equal(JSON.parse(raw(C, 'lrv2.sync.state')).status, 'REVIEW_REQUIRED', 'conflict must block');
const review = C.dom.nodes.get('r5-sync-review');
assert.ok(review, 'review panel rendered from real entry');
const replayBtn = C.dom.nodes.get('r5-review-replay');
assert.ok(replayBtn, 'parent replay entry exists');
const beforeReplay = cloud.save.coins_balance;
await tick(60); // bounded watcher must NOT auto-retry conflict
assert.equal(cloud.save.coins_balance, beforeReplay, 'no automatic replay before parent approval');
replayBtn.click(); await tick(80);
assert.equal(cloud.save.coins_balance, beforeReplay + 25, 'full event replayed after parent approval');
ok('conflict quarantine holds full event; no blind retry; parent UI replay applies once');

// === 4. First-offline failure: pre-registered watcher recovers without a manual click ===
const D = await makeDevice('d');
useGlobals(D);
cloud.offline = true;
assert.equal(await D.mod.prepareFamilyPreview(), false);
assert.equal(JSON.parse(raw(D, 'lrv2.sync.state')).status, 'ERROR', 'first offline join reports ERROR');
assert.equal(raw(D, 'lrv2.garage.coins'), null, 'offline never writes local save');
assert.ok(D.dom.nodes.get('r5-join-failed'), 'REWORK-04: failure overlay present while offline');
cloud.offline = false;
await tick(80);
assert.equal(JSON.parse(raw(D, 'lrv2.sync.state')).status, 'RESTORED', 'pre-registered watcher recovered first offline failure');
assert.equal(coins(D), 265, 'restored from cloud after recovery');
assert.equal(D.dom.nodes.get('r5-join-failed'), undefined, 'REWORK-04: stale failure overlay removed after recovery so game can start');
ok('first-offline join recovers via pre-registered bounded retry; DENIED/SYNCING never retried; overlay cleared');
assert.equal((await import(pathToFileURL(path.join(TMP, 'a', 'r5', 'sync-retry.mjs')).href)).retryDecision('DENIED', 0).retry, false);
assert.equal((await import(pathToFileURL(path.join(TMP, 'a', 'r5', 'sync-retry.mjs')).href)).retryDecision('SYNCING', 0).retry, false);
assert.equal((await import(pathToFileURL(path.join(TMP, 'a', 'r5', 'sync-retry.mjs')).href)).retryDecision('SYNCED', 9).retry, false);
ok('retry policy: DENIED/SYNCING/success are not blindly retried');

// === 5. Old-save devices: game never starts without a real parent decision ===
const E = await makeDevice('e', {oldSave: true});
useGlobals(E);
assert.equal(await E.mod.prepareFamilyPreview(), false);
assert.ok(E.dom.nodes.get('r5-old-save-review'), 'old-save review entry rendered');
assert.ok(E.dom.nodes.get('r5-review-replace') && E.dom.nodes.get('r5-review-keep'));
assert.equal(raw(E, 'r5.family-sync.migration-confirmed.v1'), null);
E.dom.nodes.get('r5-review-replace').click(); await tick(80);
assert.equal(raw(E, 'r5.family-sync.migration-confirmed.v1'), 'true');
assert.equal(JSON.parse(raw(E, 'lrv2.sync.state')).status, 'RESTORED', 'parent-approved replace starts real controller');
ok('old save cannot auto-start; parent authorization entry wires confirmWithReview');

// === 6. Production boundary + Safari/PWA style storage partition ===
const F = await makeDevice('f', {isolated: false});
useGlobals(F);
globalThis.__R5_ISOLATION__ = false;
const callsBefore = cloud.calls;
assert.equal(await F.mod.prepareFamilyPreview(), false);
assert.equal(cloud.calls, callsBefore, 'no gateway call from production context');
assert.ok(F.statuses.includes('SYNC_DISABLED_PROD'));
ok('production entry without isolation marker is fail-closed (no production-family write)');
useGlobals(A);
const ns1 = A.iso.createIsolatedStorage('pwa-a-ns', A.session), ns2 = A.iso.createIsolatedStorage('pwa-b-ns', A.session);
ns1.setItem('lrv2.garage.coins', '{"coins":1}');
assert.equal(ns2.getItem('lrv2.garage.coins'), null);
assert.equal(A.session.getItem('r5.isolation.pwa-a-ns.lrv2.garage.coins'), '{"coins":1}');
ok('isolated storage namespaces do not leak across PWA/browser contexts');

// === 7. REWORK-04: real entry uses namespace-resolved isolated storage =====
{
  const dir = path.join(TMP, 'r4ns', 'r5'); mkdirSync(dir, {recursive: true});
  for (const f of MODULES) copyFileSync(path.join(ROOT, 'docs', 'r5', f), path.join(dir, f));
  const storage = memory(), session = memory(), dom = makeDom(), bus = makeEventBus();
  storage.setItem('r5.isolation.enabled', 'true');
  storage.setItem('r5_device', 'dev-r4ns-token0123');
  useGlobals({storage, session, dom, bus, statuses: []});
  globalThis.__R5_PREVIEW_NAMESPACE__ = 'device-r4ns'; // real entry now resolves this
  const nsMod = await import(pathToFileURL(path.join(dir, 'isolation-storage.mjs')).href + '?r4ns');
  const resolved = nsMod.resolvePreviewStorage();
  assert.equal(resolved._prefix, 'r5.isolation.device-r4ns.');
  resolved.setItem('probe', 'v1');
  assert.equal(storage.getItem('r5.isolation.device-r4ns.probe'), 'v1', 'writes land in namespaced keys');
  assert.equal(storage.getItem('probe'), null, 'no bare key written to real localStorage');
  globalThis.__R5_PREVIEW_NAMESPACE__ = undefined;
  ok('REWORK-04: real entry resolves namespaced isolated storage, not bare localStorage');
}

// === 8. REWORK-04: no silent fallback to real gateway ======================
{
  const G = await makeDevice('g');
  useGlobals(G);
  globalThis.__R5_TEST_BASE_URL__ = 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5';
  // family-preview captured ISOLATED_BASE at import time, so re-import with real base
  const dir = path.join(TMP, 'g', 'r5');
  const before = cloud.calls;
  const mod2 = await import(pathToFileURL(path.join(dir, 'family-preview.mjs')).href + '?realbase');
  assert.equal(await mod2.prepareFamilyPreview(), false, 'real gateway must be refused');
  assert.equal(cloud.calls, before, 'no gateway call when base falls back to real');
  useGlobals(G);
  ok('REWORK-04: real gateway default fallback is fail-closed');
}

// === 9. REWORK-04: bare-string parent approval is rejected =================
{
  const pa = await import(pathToFileURL(path.join(TMP, 'a', 'r5', 'parent-approval.mjs')).href);
  // RESUME-22 契约强化（REWORK-05/07，主管已批准）：审批必须是 v:2 且绑定真实网关 live verify。
  // 旧断言把「v:1 字段令牌 + 无 verifySession」当作合法并期望 true —— 那正是可伪造授权，
  // 现改为全部 fail-closed，并保留一条持有真实 live 回执才通过的强断言（加强非削弱）。
  const base = {account: 'growth_mom', device: 'dev-a-token0123', familyId: TEST_FAMILY,
    operation: 'replay-events', at: Date.now(), exp: Date.now() + 60000, used: false};
  const ctx = {device: 'dev-a-token0123', familyId: TEST_FAMILY, operation: 'replay-events'};
  assert.equal(pa.verifyApproval('parent-approved', ctx).ok, false, 'button 字符串不是合法审批');
  assert.equal(pa.verifyApproval({...base, v: 1}, ctx).ok, false, 'v:1 旧版字段令牌被拒（APPROVAL_REQUIRED）');
  assert.equal(pa.verifyApproval({...base, v: 2, sessionId: 'sess-r4-00000001'}, ctx).ok, false,
    'v:2 但无 live verify 会话校验被拒（APPROVAL_SESSION_UNVERIFIED）');
  const live = {ok: true, device: 'dev-a-token0123', familyId: TEST_FAMILY,
    account: 'growth_mom', operation: 'replay-events', remaining_seconds: 300};
  const goodToken = {...base, v: 2, sessionId: 'sess-r4-00000001'};
  assert.equal(pa.verifyApproval(goodToken, {...ctx, verifySession: () => live}).ok, true,
    '真实 live 回执 + 上下文一致才通过');
  assert.equal(pa.verifyApproval(goodToken, {...ctx, verifySession: () => ({...live, device: 'OTHER'})}).ok, false,
    '跨设备 live 回执被拒');
  assert.equal(pa.verifyApproval({...goodToken, device: 'OTHER'}, {...ctx, verifySession: () => live}).ok, false,
    '跨设备令牌被拒');
  assert.equal(pa.verifyApproval({...goodToken, used: true}, {...ctx, verifySession: () => live}).ok, false,
    '已使用令牌重放被拒');
  ok('REWORK-04: 审批 v:2 + 真实 live verify 才通过，字符串/v:1/无会话/跨设备/重放全部 fail-closed');
}

// === 10. REWORK-04: old-save backup verified before replace ================
{
  const H = await makeDevice('h', {oldSave: true});
  useGlobals(H);
  assert.equal(await H.mod.prepareFamilyPreview(), false);
  H.dom.nodes.get('r5-review-replace').click(); await tick(80);
  // 备份同样经命名空间存储写入，键为 r5.isolation.<ns>.r5.backup.<ts>（裸键前缀过滤会漏判）。
  const backupKeys = [...H.storage._m.keys()].filter(k => k.includes('r5.backup.'));
  assert.ok(backupKeys.length > 0, 'backup written before replace');
  assert.equal(JSON.parse(raw(H, 'lrv2.sync.state')).status, 'RESTORED');
  ok('REWORK-04: old local save backed up and verified before cloud replace');
}

// restore globals for the runner
globalThis.setTimeout = realSetTimeout;
console.log(`\nPASS: REWORK-04 P0-1 REAL-ENTRY multidevice regression ${pass}/${pass} checks`);
