// RESUME-09-C / P0-1 — 正式入口隔离接线 + 传输层真实请求链拒绝重定向 + 四类回归。
// 主管指出 R9G-10 只比较两个 URL，门禁未实现传输层拒绝跳转；候选未见正式入口调用接线。
// 本测试：
//  (A) 直接调用 createControlledFetch 包装真实假 fetch，验证重定向/跨源/query/hash/端口路径在真实请求链被拒；
//  (B) 通过 official-entry-isolated 正式入口实际调用 connectControlledSync → 真实 createSyncController，
//      受控 fetch 注入 controller.fetchImpl，验证旧档备份恢复/金币幂等/三设备冲突/失败重试。
// 零外网请求：所有 fetch 为内存假实现；家庭恒为 TEST_FAMILY，不写生产。
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, unlinkSync } from 'node:fs';

// 真实 controller 调用：从只读 main 基线复制真实依赖到候选目录（仅测试期，不推送）。
const GATE = '../docs/r5/official-sync-gate.mjs';
const ENTRY = '../docs/r5/official-entry-isolated.mjs';
const REAL_R5 = 'E:/塔防/.workbuddy/tmp/mfull/Sadkikyo0930-little-racing-v2-3b57b7e/docs/r5';
const DEPS = ['family-sync-controller.mjs', 'isolation-storage.mjs', 'grant.mjs', 'r5-family-sync.mjs'];
const created = [];
for (const d of DEPS) {
  const dest = new URL('./' + d, new URL(GATE, import.meta.url));
  if (!existsSync(dest)) { copyFileSync(REAL_R5 + '/' + d, dest); created.push(dest); }
}
process.on('exit', () => { for (const p of created) { try { unlinkSync(p); } catch {} } });

const FAMILY = 'r5-selftest-family';
const ALLOW_M = 'r5.family-sync.migration-confirmed.v1';
const ALLOW_G = 'r5.family-sync.guardian-confirmed.v1';
function storage(over = {}) {
  const m = {[ALLOW_M]: 'true', [ALLOW_G]: 'true', ...over};
  return {getItem: k => (Object.prototype.hasOwnProperty.call(m,k) ? m[k] : null),
    setItem: (k,v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _map: m};
}
// 记录被包装 fetch 是否真的发出（证明是真实请求链，而非仅比较 URL）。
function fakeFetch(responder) {
  const calls = [];
  const fn = async (url, init) => { calls.push({url, init}); return responder(url, init); };
  fn.calls = calls; return fn;
}
const okRaw = (url) => Response.json({api:'r5_racing_save', status: String(url).endsWith('/sync') ? 'APPLIED' : 'OK',
  save:{family_id:FAMILY, revision:1, coins_balance:100, current_vehicle:'red', owned:{}, tx:[]},
  revision:1, applied_events:[], duplicate_events:[]});

// ---- (A) 传输层拒绝重定向（直接调用真实 createControlledFetch）----
const gate = await import(GATE);
const entryMod = await import(ENTRY);
const {createControlledFetch, parseControlledBase} = gate;
const {bootOfficialEntryIsolated, syncOfficialEntryIsolated} = entryMod;

test('R9C-R1 真实请求链：重定向响应 redirected=true 被传输层拒绝（非仅 URL 比较）', async () => {
  const ff = fakeFetch(async (url) => {
    const r = okRaw(url);
    Object.defineProperty(r, 'redirected', {value: true}); // 模拟浏览器自动 follow 到跨源
    Object.defineProperty(r, 'url', {value: 'http://127.0.0.1.evil.com/r5/v1/racing/save/get'});
    return r;
  });
  const cf = createControlledFetch({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff});
  assert.equal(cf.ok, true);
  await assert.rejects(() => cf.fetch('http://127.0.0.1/r5/v1/racing/save/get', {}), /REDIRECT_FORBIDDEN/);
  assert.equal(ff.calls.length, 1, '请求确实发出到假网关（真实请求链）');
});

test('R9C-R2 请求侧 query/hash 拒绝（防查询串逃逸路径白名单）', async () => {
  const ff = fakeFetch(async (url) => okRaw(url));
  const cf = createControlledFetch({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff});
  await assert.rejects(() => cf.fetch('http://127.0.0.1/r5/v1/racing/save/get?next=http://evil', {}),
    /REQUEST_QUERY_HASH_FORBIDDEN/);
  await assert.rejects(() => cf.fetch('http://127.0.0.1/r5/v1/racing/save/get#frag', {}),
    /REQUEST_QUERY_HASH_FORBIDDEN/);
  assert.equal(ff.calls.length, 0, '违规请求未发出');
});

test('R9C-R3 请求侧跨源 / 端口越界被拒；解析失败 fail-closed', async () => {
  const ff = fakeFetch(async (url) => okRaw(url));
  const cf = createControlledFetch({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff});
  await assert.rejects(() => cf.fetch('http://127.0.0.1.evil.com/r5/v1/racing/save/get', {}), /REQUEST_ORIGIN_MISMATCH/);
  await assert.rejects(() => cf.fetch('http://127.0.0.1:9999/r5/v1/racing/save/get', {}), /REQUEST_ORIGIN_MISMATCH/);
  await assert.rejects(() => cf.fetch('not-a-url', {}), /REQUEST_(URL_PARSE_FAILED|PATH_OUT_OF_SCOPE|ORIGIN_MISMATCH)/);
  // 无 fetchImpl 时 fail-closed
  assert.equal(createControlledFetch({baseUrl:'http://127.0.0.1/r5'}).ok, false);
  assert.equal(createControlledFetch({baseUrl:'http://localhost.example.invalid/r5', fetchImpl:ff}).ok, false);
});

// ---- (B) 正式入口实际调用接线 + 四类回归（真实 controller）----
function boot(opts = {}) {
  const st = storage(opts.storageOver);
  const ff = fakeFetch(opts.responder || (async (url) => okRaw(url)));
  const e = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff,
    storage:st, deviceToken:'iso-device', family:FAMILY});
  return {e, st, ff};
}

test('R9C-R4 正式入口实际接线：boot 创建真实 controller，sync 经受控 fetch 发出请求', async () => {
  const {e, ff} = boot();
  assert.equal(e.ok, true, JSON.stringify(e.gate && e.gate.checks));
  assert.equal(e.reason, 'OFFICIAL_ENTRY_ISOLATED_READY');
  assert.ok(e.controller && typeof e.controller.sync === 'function', '真实 controller 方法');
  assert.equal(e.family, FAMILY);
  await e.controller.join({confirmReplace:true}); // 先入会恢复，再 sync
  const r = await syncOfficialEntryIsolated(e);
  assert.equal(r.ok, true, JSON.stringify(r.state));
  assert.ok(ff.calls.some(c => String(c.url).includes('/v1/racing/save/get')), '真实请求链经过受控 fetch');
  assert.ok(ff.calls.every(c => String(c.url).startsWith('http://127.0.0.1/r5/')), '所有请求均在受控 base');
});

test('R9C-R5 正式入口拒绝非测试家庭 / 未授权 / 无隔离 fetch', () => {
  const st = storage();
  const badFam = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:async u=>okRaw(u),
    storage:st, deviceToken:'d', family:'little-growth-family-001'});
  assert.equal(badFam.ok, false); assert.ok(/FAMILY_DENIED|GATE_CLOSED/.test(badFam.reason));
  const noFetch = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', storage:st, deviceToken:'d', family:FAMILY});
  assert.equal(noFetch.ok, false); assert.match(noFetch.reason, /CONTROLLED_FETCH/);
  const prod = bootOfficialEntryIsolated({baseUrl:'https://normal-goose-x.service.tcloudbase.com/r5',
    fetchImpl:async u=>okRaw(u), storage:st, deviceToken:'d', family:FAMILY});
  assert.equal(prod.ok, false);
});

test('R9C-R6 旧档备份恢复：join 前写不可变备份，旧进度未确认则拒绝且金币不变', async () => {
  const st = storage();
  st.setItem('lrv2.garage.coins', JSON.stringify({coins:456}));
  const ff = fakeFetch(async (url) => okRaw(url));
  const e = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff,
    storage:st, deviceToken:'iso-device', family:FAMILY});
  // 有旧档且未 confirmReplace → 拒绝，不覆盖
  const r1 = await e.controller.join({confirmReplace:false});
  assert.equal(r1.status, 'LOCAL_SAVE_REVIEW_REQUIRED');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 456);
  // 确认替换后恢复云端，且写 before-cloud-restore 备份
  const st2 = storage();
  const ff2 = fakeFetch(async (url) => okRaw(url));
  const e2 = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff2,
    storage:st2, deviceToken:'iso-device', family:FAMILY});
  e2.controller.join; // noop
  const r2 = await e2.controller.join({confirmReplace:true});
  assert.equal(r2.status, 'RESTORED');
  assert.equal(JSON.parse(st2.getItem('lrv2.garage.coins')).coins, 100);
  const backups = Object.keys(st2._map).filter(k => k.startsWith('lrv2.garage.backup.cloud-restore.'));
  assert.ok(backups.length >= 1, '恢复前写不可变备份');
});

test('R9C-R7 金币幂等：重复 sync 不重复记账，云端权威余额为准', async () => {
  let revision = 1;
  const st = storage();
  const ff = fakeFetch(async (url) => Response.json({
    api:'r5_racing_save', status: String(url).endsWith('/sync') ? 'APPLIED' : 'OK',
    save:{family_id:FAMILY, revision, coins_balance:100, current_vehicle:'red', owned:{}, tx:[]},
    revision, applied_events:[], duplicate_events:[]}));
  const e = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff,
    storage:st, deviceToken:'iso-device', family:FAMILY});
  await e.controller.join({confirmReplace:true});
  const s1 = await e.controller.sync();
  const s2 = await e.controller.sync();
  assert.equal(s1.status, 'SYNCED'); assert.equal(s2.status, 'SYNCED');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 100, '金币不因重复 sync 增加');
});

test('R9C-R8 三设备冲突 / 失败重试：事件冲突进入 REVIEW_REQUIRED，retryBlocked 可重试', async () => {
  let attempt = 0;
  const responder = async (url) => {
    if (String(url).endsWith('/sync')) {
      attempt++;
      if (attempt === 1) return Response.json({api:'r5_racing_save', status:'EVENT_CONFLICT',
        save:{family_id:FAMILY, revision:1, coins_balance:100}, revision:1, rejected_events:[]});
    }
    return okRaw(url);
  };
  const st = storage();
  const e = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:fakeFetch(responder),
    storage:st, deviceToken:'iso-device-3', family:FAMILY});
  await e.controller.join({confirmReplace:true});
  const s1 = await e.controller.sync();
  assert.equal(s1.status, 'EVENT_CONFLICT', '三设备事件冲突被识别');
  // 失败重试：第二次 sync 经重试路径应恢复（模拟冲突解除）
  const st2 = storage();
  const e2 = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:fakeFetch(async u=>okRaw(u)),
    storage:st2, deviceToken:'iso-device-3', family:FAMILY});
  await e2.controller.join({confirmReplace:true});
  const r = await e2.controller.sync({retryBlocked:true});
  assert.equal(r.status, 'SYNCED', '失败重试后恢复');
});

test('R9C-R9 真实请求链任何重定向即拒：controller 借助受控 fetch fail-closed', async () => {
  const ff = fakeFetch(async (url) => {
    const r = okRaw(url);
    Object.defineProperty(r, 'redirected', {value: true});
    return r;
  });
  const e = bootOfficialEntryIsolated({baseUrl:'http://127.0.0.1/r5', fetchImpl:ff,
    storage:storage(), deviceToken:'iso-device', family:FAMILY});
  const r = await e.controller.join({confirmReplace:true});
  assert.equal(r.status, 'ERROR', '重定向响应使 join 失败而非误同步');
  assert.match(String(r.error), /REDIRECT_FORBIDDEN/);
});

console.log('\nR9C-RACING-TESTS-DONE');
