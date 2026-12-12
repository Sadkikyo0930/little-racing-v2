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
// RESUME-22: 夹具目录不再假定「仓库根下必有 .workbuddy/tmp」（真实仓库无此目录，
// 会导致 .workbuddy/tmp/.workbuddy/tmp 双拼路径）。默认落系统临时目录，可用
// RACING_TEST_TMP 显式覆盖，便于主管在干净克隆里复跑。
const TMP = process.env.RACING_TEST_TMP
  ? path.resolve(process.env.RACING_TEST_TMP)
  : path.join(os.tmpdir(), 'ago-racing-rework03-devices');
// 依赖闭包整体复制，避免手写清单漏项（曾漏 parent-approval.mjs 导致 import 失败）。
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
  // RESUME-22: REWORK-05/07 起家长审批必须绑定真实网关签发的会话回执，
  // 夹具网关需实现 /v1/parent/session 与 /v1/parent/session/verify（隔离宿主职责）。
  sessions: new Map(), sessSeq: 0,
};
const fetchImpl = async (url, init = {}) => {
  cloud.calls++;
  if (cloud.offline) throw new Error('OFFLINE');
  const body = JSON.parse(init.body || '{}');
  if (url.endsWith('/v1/parent/session')) {
    const sid = 'sess-' + (++cloud.sessSeq).toString(16).padStart(8, '0');
    cloud.sessions.set(sid, {family_id: body.family_id, device: body.device,
      account: body.account, operation: body.operation, remaining_seconds: 300});
    return Response.json({api: 'r5_parent_session', authorized: true, session_id: sid, remaining_seconds: 300});
  }
  if (url.endsWith('/v1/parent/session/verify')) {
    const ses = cloud.sessions.get(body.session_id);
    if (!ses || ses.device !== body.device || ses.family_id !== body.family_id) {
      return Response.json({api: 'r5_parent_session_verify', valid: false});
    }
    return Response.json({api: 'r5_parent_session_verify', valid: true, device: ses.device,
      family_id: ses.family_id, account: ses.account, operation: ses.operation,
      remaining_seconds: ses.remaining_seconds});
  }
  if (url.endsWith('/save/get')) {
    return Response.json({api: 'r5_racing_save', status: 'OK', save: cloud.save, revision: cloud.save.revision});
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
  // 非隔离设备（isolated:false）不注入任何一项，用于生产边界负向断言。
  const isolatedOrigin = isolated;
  const namespace = isolated ? 'r5-selftest-ns-' + id.slice(0, 12) : undefined;
  const deviceToken = isolated ? 'dev-' + id + '-token0123' : undefined;
  if (isolated) storage.setItem('r5.isolation.enabled', 'true');
  // 旧档必须写在模块实际读取的命名空间内（否则 hasOldProgress 恒为 false，旧档用例失效）。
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
  // 隔离宿主注入的家长凭据读取函数（契约要求 function，不落全局明文字符串）。
  globalThis.__R5_PARENT_CREDENTIALS__ = () => ({account: 'growth_mom', password: 'correct-parent-password'});
  // RESUME-22: 真实 family-preview.mjs 自 REWORK-05 起不再只认单一 flag，
  // 必须同时具备 isolatedOrigin + declaredNamespace + 注入设备凭证 + 网关白名单。
  // 由「隔离宿主」注入；缺任一项即 fail-closed（见第 7 段负向断言）。
  globalThis.__R5_ISOLATED_ORIGIN__ = d.isolatedOrigin === true;
  globalThis.__R5_PREVIEW_NAMESPACE__ = d.namespace;
  globalThis.__R5_TEST_DEVICE__ = d.deviceToken;
  globalThis.__R5_ALLOWED_TEST_BASES__ = [BASE];
  globalThis.setInterval = () => 0; // no background timers in the harness
  globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, 0); // bounded backoff runs immediately
  globalThis.URL.createObjectURL = () => 'blob:test';
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.Blob = class {constructor() {}};
}
// RESUME-22: 模块自 REWORK-05 起经命名空间隔离存储读写（键前缀 r5.isolation.<ns>.），
// 断言必须读同一命名空间；直接读裸键会恒为空（曾把 200 金币误判为 undefined）。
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
cloud.offline = false;
await tick(80);
assert.equal(JSON.parse(raw(D, 'lrv2.sync.state')).status, 'RESTORED', 'pre-registered watcher recovered first offline failure');
assert.equal(coins(D), 265, 'restored from cloud after recovery');
ok('first-offline join recovers via pre-registered bounded retry; DENIED/SYNCING never retried');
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

// restore globals for the runner
globalThis.setTimeout = realSetTimeout;
console.log(`\nPASS: REWORK-03 P0-1 REAL-ENTRY multidevice regression ${pass}/${pass} checks`);
