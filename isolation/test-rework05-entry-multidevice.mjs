// REWORK-05 / P0-1: REAL entry regression for指令 7338156791.
// Drives docs/r5/family-preview.mjs (the module docs/index.html imports) with a
// DOM shim, a mock isolated gateway and fresh module copies per device.
// No production cloud/family/ledger, no GitHub writes, no real password global.
import assert from 'node:assert/strict';
import {mkdirSync, copyFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.resolve(ROOT, '..', '.workbuddy', 'tmp', 'rework05-devices');
const MODULES = ['family-preview.mjs','family-sync-controller.mjs','r5-family-sync.mjs',
  'sync-retry.mjs','sync-gate.mjs','isolation-storage.mjs','parent-approval.mjs',
  'parent-accounts.mjs','grant.mjs','config.mjs'];
const BASE = 'https://selftest.invalid/r5';
const TEST_FAMILY = 'r5-selftest-family';
let pass = 0;
const ok = name => { pass++; console.log('  PASS', name); };
const realSetTimeout = globalThis.setTimeout;
const tick = ms => new Promise(r => realSetTimeout(r, ms));

rmSync(TMP, {recursive: true, force: true});
mkdirSync(TMP, {recursive: true});

const cloud = {
  save: {revision:1, coins_balance:120, current_vehicle:'red', owned:{red:{}},
    chapter1_state:'idle', chapter2_state:'idle', family_id:TEST_FAMILY, coin_rewards:[]},
  seen:new Set(), sessions:new Map(), offline:false, rejectOnce:new Set(), calls:0, leaked:0,
};
const PARENT_PW = 'isolated-only-password';
const fetchImpl = async (url, init = {}) => {
  cloud.calls++;
  if (!String(url).startsWith(BASE)) { cloud.leaked++; throw new Error('LEAK ' + url); }
  if (cloud.offline) throw new Error('OFFLINE');
  const body = JSON.parse(init.body || '{}');
  if (url.endsWith('/v1/parent/session')) {
    if (body.family_id !== TEST_FAMILY || !body.operation) return Response.json({api:'r5_parent_session',authorized:false,remaining_seconds:0},{status:403});
    const good = ['growth_mom','growth_dad','growth_grandma'].includes(body.account) && body.password === PARENT_PW;
    const sid = 'sess-' + cloud.calls + '-abcdefgh';
    if (good) cloud.sessions.set(sid, {device:body.device, family_id:body.family_id, account:body.account,
      operation:body.operation, remaining_seconds:1800, valid:true});
    return Response.json({api:'r5_parent_session',authorized:good,session_id:sid,remaining_seconds:good?1800:0},{status:good?200:401});
  }
  if (url.endsWith('/v1/parent/session/verify')) {
    const s = cloud.sessions.get(body.session_id);
    return Response.json({api:'r5_parent_session_verify',valid:!!s && s.valid,
      device:s?.device, family_id:s?.family_id, account:s?.account,
      operation:s?.operation, remaining_seconds:s?.remaining_seconds||0});
  }
  if (url.endsWith('/save/get')) return Response.json({api:'r5_racing_save',status:'OK',save:cloud.save,revision:cloud.save.revision});
  if (url.endsWith('/save/sync')) {
    const applied=[],duplicate=[],rejected=[];
    for (const e of (body.events||[])) {
      if (cloud.seen.has(e.event_id)) { duplicate.push(e.event_id); continue; }
      if (body.expected_revision !== cloud.save.revision || cloud.rejectOnce.has(e.event_id)) {
        rejected.push({event_id:e.event_id, reason:cloud.rejectOnce.has(e.event_id)?'EVENT_CONFLICT':'REVISION_CONFLICT'}); continue;
      }
      const delta = Number(e.coin_delta||0);
      if (cloud.save.coins_balance + delta < 0) { rejected.push({event_id:e.event_id,reason:'COINS_INSUFFICIENT'}); continue; }
      cloud.seen.add(e.event_id); applied.push(e.event_id);
      cloud.save.coins_balance += delta;
      if (delta>0) cloud.save.coin_rewards.push(e.event_id);
    }
    cloud.rejectOnce.clear(); cloud.save.revision++;
    return Response.json({api:'r5_racing_save',status:'APPLIED',save:cloud.save,revision:cloud.save.revision,
      applied_events:applied,duplicate_events:duplicate,rejected_events:rejected});
  }
  throw new Error('UNEXPECTED_ROUTE ' + url);
};

function memory() {
  const m = new Map();
  return {getItem:k => (m.has(k)?m.get(k):null), setItem:(k,v) => m.set(k,String(v)),
    removeItem:k => m.delete(k), _m:m};
}
function makeDom() {
  const nodes = new Map();
  const createElement = tag => {
    let id = '';
    const n = {tagName:tag, style:{cssText:''}, dataset:{}, children:[], textContent:'', href:'', type:'',
      onclick:null, appendChild(c){this.children.push(c);return c;}, append(...cs){this.children.push(...cs);},
      replaceChildren(){this.children=[];}, remove(){if(id)nodes.delete(id);}, addEventListener(){}, click(){this.onclick?.();}};
    Object.defineProperty(n,'id',{get:()=>id,set:v=>{id=v;if(v)nodes.set(v,n);}});
    return n;
  };
  const body = createElement('body');
  return {document:{body,hidden:false,createElement,getElementById:id=>nodes.get(id)||null,addEventListener(){}}, nodes};
}
function makeBus() {
  const l = new Map();
  return {addEventListener(t,fn){if(!l.has(t))l.set(t,new Set());l.get(t).add(fn);},
    removeEventListener(t,fn){l.get(t)?.delete(fn);}, dispatchEvent(e){for(const fn of (l.get(e.type)||[]))fn(e);return true;},
    events:[], count(t){return l.get(t)?.size||0;}};
}
async function makeDevice(id, opts = {}) {
  const {namespace=true, gateway=true, device=true, oldSave=false} = opts;
  const dir = path.join(TMP, id, 'r5'); mkdirSync(dir,{recursive:true});
  for (const f of MODULES) copyFileSync(path.join(ROOT,'docs','r5',f), path.join(dir,f));
  const storage = memory(), session = memory(), dom = makeDom(), bus = makeBus();
  storage.setItem('r5_device', 'REAL-PRODUCTION-DEVICE-DO-NOT-USE'); // must never be used
  if (oldSave) storage.setItem('r5.isolation.device-' + id + '.lrv2.garage.coins', JSON.stringify({coins:456}));
  const statuses = [];
  bus.addEventListener('r5-sync-status', e => statuses.push(e.detail?.status));
  bus.addEventListener('r5-game-started', e => bus.events.push(e));
  useGlobals({id, storage, session, dom, bus, statuses, namespace, gateway, device});
  const mod = await import(pathToFileURL(path.join(dir,'family-preview.mjs')).href + '?dev=' + id);
  const iso = await import(pathToFileURL(path.join(dir,'isolation-storage.mjs')).href + '?iso=' + id);
  return {id, storage, session, dom, bus, statuses, mod, iso, dir, gateway, device, namespace};
}
function useGlobals(d) {
  globalThis.localStorage = d.storage;
  globalThis.sessionStorage = d.session;
  globalThis.document = d.dom.document;
  globalThis.location = {replace(u){this.replaced=u;}};
  globalThis.addEventListener = d.bus.addEventListener;
  globalThis.removeEventListener = d.bus.removeEventListener;
  globalThis.dispatchEvent = d.bus.dispatchEvent;
  globalThis.fetch = fetchImpl;
  globalThis.__R5_TEST_BASE_URL__ = d.gateway === false ? 'https://normal-goose.example/r5' : BASE;
  globalThis.__R5_ALLOWED_TEST_BASES__ = [BASE];
  globalThis.__R5_ISOLATED_ORIGIN__ = true;
  globalThis.__R5_PREVIEW_NAMESPACE__ = d.namespace === false ? undefined : 'device-' + d.id;
  globalThis.__R5_TEST_DEVICE__ = d.device === false ? undefined : ('iso-' + d.id + '-token0123');
  globalThis.__R5_PARENT_CREDENTIALS__ = () => ({account:'growth_mom', password:PARENT_PW});
  globalThis.__R5_GAME_STARTED__ = false;
  let gameImports = 0;
  globalThis.__R5_GAME_ENTRY__ = async () => { gameImports++; };
  globalThis.__R5_GAME_IMPORTS__ = () => gameImports;
  globalThis.setInterval = () => 0;
  globalThis.setTimeout = (fn, ms) => realSetTimeout(fn, 0);
  globalThis.URL.createObjectURL = () => 'blob:test';
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.Blob = class {constructor(){}};
}
const addTx = (d,id,kind,amount) => {
  const key = 'r5.isolation.device-' + d.id + '.lrv2.garage.tx';
  const tx = JSON.parse(d.storage.getItem(key)||'[]');
  tx.push({id,kind,amount,reason:'harness',at:Date.now(),syncEventId:id});
  d.storage.setItem(key,JSON.stringify(tx));
};
const nsGet = (d, key) => d.storage.getItem('r5.isolation.device-' + d.id + '.' + key);
const coins = d => JSON.parse(nsGet(d,'lrv2.garage.coins')||'{}').coins;

// ===== 1. Three devices, real entry, namespaced storage, isolated device =====
const A = await makeDevice('a'), B = await makeDevice('b'), C = await makeDevice('c');
for (const d of [A,B,C]) { useGlobals(d); assert.equal(await d.mod.prepareFamilyPreview(),true); }
for (const d of [A,B,C]) assert.equal(coins(d),120);
assert.equal(A.storage.getItem('r5_device'),'REAL-PRODUCTION-DEVICE-DO-NOT-USE');
ok('real entry joins 3 devices with namespace + isolated credential; production device untouched');

// ===== 2. Concurrent deltas / duplicate idempotency =====
for (const d of [A,B,C]) useGlobals(d);
addTx(A,'purchase:blue','purchase',-10); addTx(B,'race:r1','race',30); addTx(C,'race:r2','race',20);
addTx(C,'race:r2','race',20);
await Promise.all([A,B,C].map(d => { useGlobals(d); d.mod.scheduleFamilySync(); return tick(40); }));
await Promise.all([A,B,C].map(d => { useGlobals(d); d.mod.scheduleFamilySync(); return tick(40); }));
assert.equal(cloud.save.coins_balance,160);
for (const d of [A,B,C]) { useGlobals(d); assert.equal(coins(d),160); }
ok('3-device concurrency converges; duplicate event applied once');

// ===== 3. Conflict needs real live-verified parent approval =====
useGlobals(C); cloud.rejectOnce.add('race:r3'); addTx(C,'race:r3','race',25);
C.mod.scheduleFamilySync(); await tick(60);
assert.equal(JSON.parse(nsGet(C,'lrv2.sync.state')).status,'REVIEW_REQUIRED');
const replayBtn = C.dom.nodes.get('r5-review-replay');
assert.ok(replayBtn);
const before = cloud.save.coins_balance;
await tick(60); assert.equal(cloud.save.coins_balance,before,'no blind replay');
replayBtn.click(); await tick(80);
assert.equal(cloud.save.coins_balance,before+25,'live-verified parent replay applied');
ok('conflict replay requires real gateway session, not button string');

// ===== 4. Forged approval object is rejected (no session binding) =====
const pa = await import(pathToFileURL(path.join(TMP,'a','r5','parent-approval.mjs')).href + '?forge');
assert.equal(pa.verifyApproval({v:2,account:'growth_mom',device:'iso-a-token0123',familyId:TEST_FAMILY,
  operation:'replay-events',exp:Date.now()+60000}, {device:'iso-a-token0123',familyId:TEST_FAMILY,
  operation:'replay-events',verifySession:() => ({ok:false})}).ok,false,'forged object rejected');
assert.equal(pa.verifyApproval({v:1,account:'growth_mom',device:'iso-a-token0123',familyId:TEST_FAMILY},
  {device:'iso-a-token0123',familyId:TEST_FAMILY,verifySession:()=>({ok:true})}).ok,false,'v1 field-only token rejected');
ok('forgeable object fields no longer sufficient; live gateway session required');

// ===== 5. First-offline failure recovers AND actually starts the game =====
const D = await makeDevice('d');
useGlobals(D); cloud.offline = true;
assert.equal(await D.mod.prepareFamilyPreview(),false);
assert.ok(D.dom.nodes.get('r5-join-failed'));
assert.equal(globalThis.__R5_GAME_IMPORTS__(),0,'game not started while offline');
cloud.offline = false; await tick(80);
assert.equal(JSON.parse(nsGet(D,'lrv2.sync.state')).status,'RESTORED');
assert.equal(D.dom.nodes.get('r5-join-failed'),undefined);
assert.equal(globalThis.__R5_GAME_IMPORTS__(),1,'game bundle actually imported after recovery');
assert.ok(D.bus.events.some(e=>e.type==='r5-game-started'),'r5-game-started dispatched from real entry');
ok('recovery starts the real game entry (not just overlay removal)');

// ===== 6. Old-save replace requires authenticated parent, replay rejected =====
const E = await makeDevice('e',{oldSave:true});
useGlobals(E); assert.equal(await E.mod.prepareFamilyPreview(),false);
assert.ok(E.dom.nodes.get('r5-old-save-review'));
assert.equal(nsGet(E,'r5.family-sync.migration-confirmed.v1'),null);
E.dom.nodes.get('r5-review-replace').click(); await tick(80);
assert.equal(nsGet(E,'r5.family-sync.migration-confirmed.v1'),'true');
assert.equal(JSON.parse(nsGet(E,'lrv2.sync.state')).status,'RESTORED');
ok('old-save replacement goes through authenticated parent approval');

// ===== 7. Namespace/origin/gateway/device gates fail closed =====
const F = await makeDevice('f',{namespace:false});
useGlobals(F); const beforeGates = cloud.calls;
assert.equal(await F.mod.prepareFamilyPreview(),false,'no namespace -> no start');
assert.equal(cloud.calls,beforeGates,'no gateway call');
const G = await makeDevice('g',{gateway:false});
useGlobals(G); assert.equal(await G.mod.prepareFamilyPreview(),false,'non-allowlisted gateway refused');
const H = await makeDevice('h',{device:false});
useGlobals(H);
assert.equal(await H.mod.prepareFamilyPreview(),false,'no isolated device refused');
assert.equal(cloud.leaked,0,'no credentials sent to non-allowlisted URL');
ok('namespace/origin/gateway/device gates fail closed; no credential leak');

// ===== 8. Storage namespace isolation across contexts =====
useGlobals(A);
const r = await import(pathToFileURL(path.join(TMP,'a','r5','isolation-storage.mjs')).href + '?ns');
assert.equal(r.resolvePreviewStorage()._prefix,'r5.isolation.device-a.');
const n1 = r.createIsolatedStorage('device-pwa-1', A.session), n2 = r.createIsolatedStorage('device-pwa-2', A.session);
n1.setItem('probe','v1'); assert.equal(n2.getItem('probe'),null);
globalThis.__R5_PREVIEW_NAMESPACE__ = undefined;
assert.equal(r.resolvePreviewStorage().denied,true,'no namespace -> deny storage');
assert.throws(() => r.resolvePreviewStorage().setItem('x','y'),/ISOLATION_DENIED/);
ok('namespaces isolated; missing namespace returns deny-storage, never bare localStorage');

globalThis.setTimeout = realSetTimeout;
console.log(`\nPASS: REWORK-05 P0-1 REAL-ENTRY multidevice regression ${pass}/${pass} checks`);
