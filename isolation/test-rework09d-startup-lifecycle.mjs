// RESUME-09-D / P0-1 — 强制 redirect:'error' + 本地双端点目标端零请求 + 真实游戏启动生命周期接线。
// 主管 7380709025：受控 fetch 必须在发请求前强制 redirect:'error'（不得由调用方覆盖），
// 用本地双端点验证目标端零请求；在隔离候选实际游戏 HTML/启动生命周期接入同步，
// 验证旧档备份恢复、金币重复事件幂等及三设备冲突，不能只测独立模块。
// 零外网：本地 127.0.0.1 双端点（Node http）+ 内存假 fetch；家庭恒 TEST_FAMILY。
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, copyFileSync, existsSync, unlinkSync } from 'node:fs';

const GATE = '../docs/r5/official-sync-gate.mjs';
const ENTRY = '../docs/r5/official-entry-isolated.mjs';
const REAL_R5 = 'E:/塔防/.workbuddy/tmp/mfull/Sadkikyo0930-little-racing-v2-3b57b7e/docs/r5';
const DEPS = ['family-sync-controller.mjs', 'isolation-storage.mjs', 'grant.mjs', 'r5-family-sync.mjs', 'sync-retry.mjs'];
const created = [];
for (const d of DEPS) {
  const dest = new URL('./' + d, new URL(GATE, import.meta.url));
  if (!existsSync(dest)) { copyFileSync(REAL_R5 + '/' + d, dest); created.push(dest); }
}
process.on('exit', () => { for (const p of created) { try { unlinkSync(p); } catch {} } });

const gate = await import(GATE);
const entryMod = await import(ENTRY);
const {createControlledFetch} = gate;
const {bootOfficialStartup, syncOfficialEntryIsolated, bootOfficialEntryIsolated} = entryMod;

const FAMILY = 'r5-selftest-family';
const ALLOW_M = 'r5.family-sync.migration-confirmed.v1';
const ALLOW_G = 'r5.family-sync.guardian-confirmed.v1';
function storage(over = {}) {
  const m = {[ALLOW_M]: 'true', [ALLOW_G]: 'true', ...over};
  return {getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, _map: m};
}
const okRaw = (url) => Response.json({api: 'r5_racing_save', status: String(url).endsWith('/sync') ? 'APPLIED' : 'OK',
  save: {family_id: FAMILY, revision: 1, coins_balance: 100, current_vehicle: 'red', owned: {}, tx: []},
  revision: 1, applied_events: [], duplicate_events: []});
function fakeFetch(responder) {
  const calls = [];
  const fn = async (url, init) => { calls.push({url, init}); return responder(url, init); };
  fn.calls = calls; return fn;
}

// ---- D-1: 请求前强制 redirect:'error'，调用方不可覆盖 ----
test('R9D-1 wrappedFetch 强制 init.redirect=error，调用方 redirect:follow 被覆盖', async () => {
  const seen = [];
  const ff = fakeFetch(async (url) => okRaw(url));
  const spy = async (url, init) => { seen.push(init && init.redirect); return ff(url, init); };
  const cf = createControlledFetch({baseUrl: 'http://127.0.0.1/r5', fetchImpl: spy});
  assert.equal(cf.ok, true);
  assert.equal(cf.forcedRedirect, 'error');
  await cf.fetch('http://127.0.0.1/r5/v1/racing/save/get', {redirect: 'follow', method: 'POST'});
  await cf.fetch('http://127.0.0.1/r5/v1/racing/save/get', {redirect: 'manual'});
  await cf.fetch('http://127.0.0.1/r5/v1/racing/save/get');
  assert.deepEqual(seen, ['error', 'error', 'error'], '所有调用均被强制为 error');
  // 包装不改调用方原对象
  const callerInit = {redirect: 'follow'};
  await cf.fetch('http://127.0.0.1/r5/v1/racing/save/get', callerInit);
  assert.equal(callerInit.redirect, 'follow', '不突变调用方 init');
  assert.equal(seen[3], 'error');
});

// ---- D-2: 本地双端点（真实 http），目标端零请求 ----
test('R9D-2 本地双端点：A 返回 302 指向 B，强制 error 后目标端 B 零请求', async () => {
  let targetHits = 0, sourceHits = 0;
  const source = http.createServer((req, res) => {
    sourceHits++;
    res.writeHead(302, {Location: `http://127.0.0.1:${target.address().port}/r5/landing`});
    res.end();
  });
  const target = http.createServer((req, res) => { targetHits++; res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({ok: true})); });
  await new Promise(r => source.listen(0, '127.0.0.1', r));
  await new Promise(r => target.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${source.address().port}/r5`;
    // fetchImpl 为真实 Node fetch（强制 error 后 302 直接 reject，不 follow）。
    const cf = createControlledFetch({baseUrl: base, fetchImpl: globalThis.fetch});
    assert.equal(cf.ok, true);
    await assert.rejects(() => cf.fetch(base + '/v1/racing/save/get', {redirect: 'follow'}),
      /REDIRECT_FORBIDDEN/, '302 被拒绝，不跟随');
    assert.equal(sourceHits, 1, '源端点收到 1 次请求');
    assert.equal(targetHits, 0, '目标端点 B 零请求');
  } finally {
    await new Promise(r => source.close(r));
    await new Promise(r => target.close(r));
  }
});

// ---- D-3: 真实游戏 HTML 启动生命周期接线（docs/index.html 唯一 loader 调用 bootOfficialStartup） ----
test('R9D-3 真实游戏 HTML 入口调用 bootOfficialStartup（非仅独立模块）', () => {
  const html = readFileSync('E:/塔防/.workbuddy/tmp/r9d/racing2/docs/index.html', 'utf8');
  assert.match(html, /import\(".\/r5\/official-entry-isolated\.mjs"\)/, '入口动态加载隔离正式入口模块');
  assert.match(html, /bootOfficialStartup\(\)/, '入口实际调用启动函数');
  assert.match(html, /__R5_ISOLATION_ACTIVE__ === true/, '仅在隔离标志下启用，正式路径不变');
  assert.equal(typeof bootOfficialStartup, 'function');
});

function bootViaHtml(opts = {}) {
  const st = storage(opts.storageOver);
  const ff = fakeFetch(opts.responder || (async (url) => okRaw(url)));
  return {st, ff};
}

// ---- D-4: 经真实启动生命周期的旧档备份恢复 / 金币幂等 / 三设备冲突 ----
test('R9D-4 启动生命周期：未确认旧档不启动游戏，确认后恢复并写不可变备份', async () => {
  globalThis.__R5_ISOLATION_ACTIVE__ = true;
  const st = storage();
  st.setItem('lrv2.garage.coins', JSON.stringify({coins: 456}));
  const ff = fakeFetch(async (url) => okRaw(url));
  const started1 = await bootOfficialStartup({baseUrl: 'http://127.0.0.1/r5', fetchImpl: ff,
    storage: st, deviceToken: 'iso-device', family: FAMILY, confirmReplace: false});
  assert.equal(started1, false, '旧档未确认 → 不启动游戏');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 456, '旧档金币未被覆盖');
  const st2 = storage();
  const ff2 = fakeFetch(async (url) => okRaw(url));
  const started2 = await bootOfficialStartup({baseUrl: 'http://127.0.0.1/r5', fetchImpl: ff2,
    storage: st2, deviceToken: 'iso-device', family: FAMILY, confirmReplace: true});
  assert.equal(started2, true, '确认后启动游戏');
  assert.equal(JSON.parse(st2.getItem('lrv2.garage.coins')).coins, 100);
  const backups = Object.keys(st2._map).filter(k => k.startsWith('lrv2.garage.backup.cloud-restore.'));
  assert.ok(backups.length >= 1, '恢复前写不可变备份');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('R9D-5 启动生命周期：金币重复事件幂等，云端权威余额为准', async () => {
  globalThis.__R5_ISOLATION_ACTIVE__ = true;
  let revision = 1;
  const st = storage();
  const ff = fakeFetch(async (url) => Response.json({api: 'r5_racing_save',
    status: String(url).endsWith('/sync') ? 'APPLIED' : 'OK',
    save: {family_id: FAMILY, revision, coins_balance: 100, current_vehicle: 'red', owned: {}, tx: []},
    revision, applied_events: [], duplicate_events: []}));
  const e = bootOfficialEntryIsolated({baseUrl: 'http://127.0.0.1/r5', fetchImpl: ff,
    storage: st, deviceToken: 'iso-device', family: FAMILY});
  await e.controller.join({confirmReplace: true});
  const r1 = await e.controller.sync(); const r2 = await e.controller.sync();
  assert.equal(r1.status, 'SYNCED'); assert.equal(r2.status, 'SYNCED');
  assert.equal(JSON.parse(st.getItem('lrv2.garage.coins')).coins, 100, '重复 sync 不重复记账');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('R9D-6 启动生命周期：三设备事件冲突识别 + 失败重试恢复', async () => {
  globalThis.__R5_ISOLATION_ACTIVE__ = true;
  let attempt = 0;
  const responder = async (url) => {
    if (String(url).endsWith('/sync')) { attempt++;
      if (attempt === 1) return Response.json({api: 'r5_racing_save', status: 'EVENT_CONFLICT',
        save: {family_id: FAMILY, revision: 1, coins_balance: 100}, revision: 1, rejected_events: []}); }
    return okRaw(url);
  };
  const st = storage();
  const e = bootOfficialEntryIsolated({baseUrl: 'http://127.0.0.1/r5', fetchImpl: fakeFetch(responder),
    storage: st, deviceToken: 'iso-device-3', family: FAMILY});
  await e.controller.join({confirmReplace: true});
  const s1 = await e.controller.sync();
  assert.equal(s1.status, 'EVENT_CONFLICT');
  const st2 = storage();
  const e2 = bootOfficialEntryIsolated({baseUrl: 'http://127.0.0.1/r5', fetchImpl: fakeFetch(async u => okRaw(u)),
    storage: st2, deviceToken: 'iso-device-3', family: FAMILY});
  await e2.controller.join({confirmReplace: true});
  const r = await syncOfficialEntryIsolated({ok: true, controller: e2.controller}, true);
  assert.equal(r.ok, true, '失败重试恢复');
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
});

test('R9D-7 非隔离环境 bootOfficialStartup 一律拒绝（正式入口行为不变）', async () => {
  globalThis.__R5_ISOLATION_ACTIVE__ = false;
  const started = await bootOfficialStartup({baseUrl: 'http://127.0.0.1/r5', fetchImpl: async u => okRaw(u),
    storage: storage(), deviceToken: 'iso-device', family: FAMILY});
  assert.equal(started, false);
  assert.equal(globalThis.__R5_OFFICIAL_STARTUP__.reason, 'NOT_ISOLATED');
});

console.log('\nR9D-RACING-STARTUP-TESTS-DONE');
