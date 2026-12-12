#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 — CD-20「生产 baseUrl 必须零 fetch」真实浏览器证据（2026-12-12）
 *
 * 背景：候选 `49c0ada` 的 browser e2e 里 CD-20 断言的是「已知缺口」——controller 不拦生产域名，
 * fetchCalls=1。SUPERVISOR-1419 `7646214181` 要求「CD-20 必须零 fetch」。
 *
 * 本轮把 a4c074ea 链上的 official-sync-gate / productionBlocked / gatewayBlocked 整合进新分支后，
 * 该断言应反转为真实断言：productionBlocked() 与 REAL_GATEWAY 回退拦截都在**本地**生效，
 * 调用 join() 一次网络请求都不发。
 *
 * 边界：只跑 127.0.0.1；controller 的 fetchImpl 被注入为「计数即抛」，绝不真的打生产；
 *       不写生产存档/金币/ledger，不改 main，不部署。
 *
 * 用法：node tools/racing-cd20-prodblock-probe.mjs [--out evidence]
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {startSite, startGateway, stopGateway} from './racing-3device-acceptance.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, '..', 'evidence')));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE, 'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
].filter(Boolean);
const PROD_BASE = 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5';

const CHECKS = [];
const check = (id, name, pass, detail) => {
  CHECKS.push({id, name, pass: pass === true, detail: detail === undefined ? null : detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + (detail ? ' :: ' + JSON.stringify(detail) : ''));
  return pass === true;
};
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const c of PW_CANDIDATES) { try { const m = require(c); if (m && m.chromium) return m; } catch { /* next */ } }
  return null;
}

const run = async () => {
  fs.mkdirSync(OUT, {recursive: true});
  const pw = loadPlaywright();
  if (!pw) { check('C0', '本机 playwright 可用', false, {reason: 'PLAYWRIGHT_UNAVAILABLE'}); return; }
  const stateFile = path.join(OUT, 'cd20-gateway-state.json');
  try { fs.rmSync(stateFile, {force: true}); } catch { /* ignore */ }

  const gw = await startGateway({port: 0, stateFile, coins: 100, cas: 'strict'});
  const site = await startSite();
  site.setGatewayPort(gw.port);
  const origin = 'http://127.0.0.1:' + site.port;
  const browser = await pw.chromium.launch({executablePath: CHROME, headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox']});
  const page = await (await browser.newContext({viewport: {width: 390, height: 844}})).newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));

  try {
    await page.goto(origin + '/docs/index.html', {waitUntil: 'domcontentloaded', timeout: 60000});
    check('C1', '真实游戏页在隔离 origin 打开', true, {origin});

    // 场景 1：生产 family（默认 expectedFamily=PRODUCTION_FAMILY）→ productionBlocked()
    const prodFamily = await page.evaluate(async (base) => {
      const mod = await import('/r5/family-sync-controller.mjs');
      let fetchCalls = 0;
      const c = mod.createSyncController({storage: localStorage, baseUrl: base,
        deviceToken: 'iso-device-mom',
        fetchImpl: () => { fetchCalls++; throw new Error('SHOULD_NOT_CALL'); }});
      const st = await c.join({confirmReplace: true});
      return {st, fetchCalls, prodFamily: mod.PRODUCTION_FAMILY, testFamily: mod.TEST_FAMILY};
    }, PROD_BASE);
    check('C2', 'CD-20a 生产 family 默认拒同步（SYNC_DISABLED_PROD）',
      prodFamily.st && prodFamily.st.status === 'SYNC_DISABLED_PROD', prodFamily.st);
    check('C3', 'CD-20b 生产 family 下 join() 零 fetch', prodFamily.fetchCalls === 0, {fetchCalls: prodFamily.fetchCalls});

    // 场景 2：测试 family + 真实生产 gateway baseUrl → gatewayBlocked()（禁止回退生产网关）
    const testFamily = await page.evaluate(async (base) => {
      const mod = await import('/r5/family-sync-controller.mjs');
      let fetchCalls = 0;
      const c = mod.createSyncController({storage: localStorage, baseUrl: base,
        deviceToken: 'iso-device-mom', expectedFamily: mod.TEST_FAMILY,
        fetchImpl: () => { fetchCalls++; throw new Error('SHOULD_NOT_CALL'); }});
      const st = await c.join({confirmReplace: true});
      const st2 = await c.sync();
      return {join: st, sync: st2, fetchCalls};
    }, PROD_BASE);
    check('C4', 'CD-20c 测试 family 指向生产网关 → join() 被本地拦截',
      testFamily.join && testFamily.join.status === 'SYNC_DISABLED_PROD', testFamily.join);
    check('C5', 'CD-20d 生产网关回退拦截后 sync() 也零 fetch',
      testFamily.sync && testFamily.sync.status === 'SYNC_DISABLED_PROD', testFamily.sync);
    check('C6', 'CD-20 生产 baseUrl 全程零 fetch', testFamily.fetchCalls === 0, {fetchCalls: testFamily.fetchCalls});

    const hits = gw.productionHits ? gw.productionHits.length : 0;
    check('C7', '隔离网关零生产目标命中', hits === 0, {productionHits: hits});
    check('C8', '页面无脚本错误', pageErrors.length === 0, {count: pageErrors.length, first: pageErrors.slice(0, 3)});

    const report = {tool: 'racing-cd20-prodblock-probe', at: new Date().toISOString(), origin,
      chromium: CHROME, prodBase: PROD_BASE, checks: CHECKS,
      passed: CHECKS.filter(c => c.pass).length, total: CHECKS.length,
      note: 'controller fetchImpl 注入为计数即抛：任何真实请求都会立即失败并计数，不会真的打到生产域名。',
      pageErrors};
    fs.writeFileSync(path.join(OUT, 'CD20-prodblock-probe.json'), JSON.stringify(report, null, 2));
    console.log('\nSUMMARY ' + report.passed + '/' + report.total + ' → ' + path.join(OUT, 'CD20-prodblock-probe.json'));
  } finally {
    try { await browser.close(); } catch { /* ignore */ }
    try { await new Promise(r => site.server.close(r)); } catch { /* ignore */ }
    await stopGateway(gw.child);
  }
};

run().then(() => process.exit(CHECKS.every(c => c.pass) ? 0 : 1))
  .catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });
