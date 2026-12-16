#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / REVIEW-RG（RF-F3）— 「运行中金币 HUD 与权威余额一致」真实浏览器证据。
 *
 * 主管 7605091655 的同步收尾项：同步把权威余额写回后，**不刷新页面**的金币 HUD 必须与权威余额一致。
 *
 * 复现的真实序列（不是注入伪状态）：
 *   1) 妈妈手机（真实游戏页，隔离命名空间）首屏 join → RESTORED，HUD = 云端 5000；
 *   2) 另一台设备（外婆手机设备令牌，同一隔离网关、同一契约校验）真实扣款购买 moto −1500 → 云端 3500；
 *   3) 妈妈手机在**同一个 document**里跑一次真实 controller.sync() → 权威 3500；
 *   4) 妈妈手机本地产生一笔真实比赛奖励 tx(+30) → 再 sync → 权威 3530。
 * 断言：每一步之后 HUD 文本 == 权威余额 == 本地存档 coins，且过程中没有重载页面。
 *
 * 边界：只跑 127.0.0.1 + TEST_FAMILY + 隔离设备令牌；不写生产、不部署、不改 main；
 *       外婆侧不另开浏览器，而是用同一网关的真实 REST 契约提交（同一套 kind/delta/车辆校验），
 *       报告中明确标注这一点，不冒充第二台真机。
 *
 * 用法：
 *   node tools/racing-authoritative-hud-probe.mjs --root <赛车仓库根> --entry <候选 index.html> --out evidence
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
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
const INITIAL = 5000;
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

/** 另一台设备在服务端推进权威余额：走同一隔离网关的真实 REST 契约（不是改状态文件）。 */
function postJson(port, pathname, body, device) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(JSON.stringify(body));
    const req = http.request({host: '127.0.0.1', port, path: pathname, method: 'POST',
      headers: {'content-type': 'application/json', 'x-r5-device': device, 'content-length': payload.length}},
    res => {
      let out = '';
      res.on('data', c => { out += c; });
      res.on('end', () => { try { resolve({status: res.statusCode, body: JSON.parse(out)}); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function otherDeviceSpend(gwPort, {device, eventId, vehicle, delta}) {
  const view = await postJson(gwPort, '/r5/v1/racing/save/get', {}, device);
  const revision = Number(view.body && view.body.revision) || 0;
  const event = {event_id: eventId, kind: 'purchase', coin_delta: -Math.abs(delta),
    payload: {txId: eventId, reason: '购买车辆 ' + vehicle, vehicle_id: vehicle}};
  const sync = await postJson(gwPort, '/r5/v1/racing/save/sync',
    {expected_revision: revision, events: [event], patch: {}}, device);
  return {revision, sync: sync.body, http: sync.status};
}

const run = async () => {
  fs.mkdirSync(OUT, {recursive: true});
  const pw = loadPlaywright();
  if (!pw) { check('R0', '本机 playwright 可用', false, {reason: 'PLAYWRIGHT_UNAVAILABLE'}); return; }
  const stateFile = path.join(OUT, 'reviewrg-gateway-state.json');
  try { fs.rmSync(stateFile, {force: true}); } catch { /* ignore */ }

  const gw = await startGateway({port: 0, stateFile, coins: INITIAL, cas: 'strict'});
  const site = await startSite();
  site.setGatewayPort(gw.port);
  const origin = 'http://127.0.0.1:' + site.port;
  const browser = await pw.chromium.launch({executablePath: CHROME, headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox']});
  const errors = [];
  let page;
  try {
    const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1});
    page = await ctx.newPage();
    page.on('pageerror', e => errors.push({type: 'pageerror', message: String(e && e.message).slice(0, 300)}));
    page.on('console', m => { if (m.type() === 'error') errors.push({type: 'console', message: m.text().slice(0, 300)}); });

    const t0 = Date.now();
    await page.goto(origin + '/acceptance-3device.html?device=iso-device-mom', {waitUntil: 'domcontentloaded', timeout: 45000});
    await page.waitForFunction(() => {
      const s = globalThis.__R5_OFFICIAL_STARTUP__;
      return s && s.reason === 'OFFICIAL_STARTUP';
    }, null, {timeout: 120000});
    const startup = await page.evaluate(() => {
      const s = globalThis.__R5_OFFICIAL_STARTUP__;
      return {ok: s.ok, reason: s.reason, join: s.join && s.join.status, sync: s.sync && s.sync.state && s.sync.state.status,
        entryOk: !!(s.entry && s.entry.ok)};
    });
    check('R1', '妈妈手机真实游戏页启动（隔离入口 OFFICIAL_STARTUP）', startup.reason === 'OFFICIAL_STARTUP' && startup.entryOk === true, {...startup, ms: Date.now() - t0});

    const hudText = () => page.evaluate(() => {
      const el = document.getElementById('garageBtnCoinsNum');
      return el ? String(el.textContent || '').trim() : null;
    });
    const num = s => Number(String(s == null ? '' : s).replace(/[^0-9]/g, ''));
    const waitHud = async (expected, timeout = 20000) => {
      const t = Date.now();
      let seen = null;
      while (Date.now() - t < timeout) {
        seen = await hudText();
        if (num(seen) === expected) return {ok: true, text: seen, ms: Date.now() - t};
        await new Promise(r => setTimeout(r, 250));
      }
      return {ok: false, text: seen, ms: Date.now() - t};
    };
    const storageCoins = () => page.evaluate(() => window.__R5_ACCEPTANCE__.snapshot().coins);
    const snapshot = () => page.evaluate(() => window.__R5_ACCEPTANCE__.snapshot());

    // 游戏 HUD 只有在真实 UI 建好后才存在
    await page.waitForFunction(() => !!document.getElementById('garageBtnCoinsNum'), null, {timeout: 150000});
    const hud0 = await waitHud(INITIAL, 30000);
    check('R2', '首屏（云端 5000，join RESTORED）HUD = 5000', hud0.ok, {hud: hud0.text, storage: await storageCoins()});

    // ---- 另一台设备真实扣款 ----
    const spend = await otherDeviceSpend(gw.port, {device: 'iso-device-grandma', eventId: 'tx_rg_grandma_buy_1', vehicle: 'moto', delta: 1500});
    check('R3', '外婆设备真实购买 moto −1500 被网关接受（云端 3500）',
      spend.sync && spend.sync.status === 'APPLIED' && Number(spend.sync.save && spend.sync.save.coins_balance) === 3500,
      {http: spend.http, status: spend.sync && spend.sync.status, balance: spend.sync && spend.sync.save && spend.sync.save.coins_balance});

    // ---- 妈妈手机在同一个 document 里同步（不刷新） ----
    await page.evaluate(() => { globalThis.__RG_DOC__ = 'mom-' + Date.now(); });
    const sync1 = await page.evaluate(() => window.__R5_ACCEPTANCE__.sync());
    const after1 = await waitHud(3500, 20000);
    const snap1 = await snapshot();
    const docAlive1 = await page.evaluate(() => typeof globalThis.__RG_DOC__ === 'string');
    check('R4', '妈妈同步后本地存档 = 权威 3500', snap1.coins === 3500, {storage: snap1.coins, sync: sync1 && sync1.status});
    check('R5', '妈妈运行中 HUD 跟随权威值变为 3500（未重载页面）', after1.ok && docAlive1 === true,
      {hud: after1.text, expected: 3500, ms: after1.ms, sameDocument: docAlive1});
    const restore1 = await page.evaluate(() => globalThis.__R5_LAST_RESTORE__ || null);
    check('R6', '权威存档落地时真实派发既有 r5-family-restored 通知', !!restore1 && restore1.source === 'official-startup', restore1);

    // ---- 反向：本地真实比赛奖励 +30 → 云端 3530 ----
    const tx = await page.evaluate(() => window.__R5_ACCEPTANCE__.appendTx(
      {id: 'tx_rg_mom_race_1', kind: 'race', amount: 30, reason: '完赛奖励 REVIEW-RG', at: Date.now(), syncEventId: 'tx_rg_mom_race_1'}));
    const sync2 = await page.evaluate(() => window.__R5_ACCEPTANCE__.sync());
    const after2 = await waitHud(3530, 20000);
    const snap2 = await snapshot();
    check('R7', '妈妈真实比赛奖励 +30 上送后云端 3530、本地 3530',
      snap2.coins === 3530 && Number(snap2.queued) === 0, {storage: snap2.coins, queued: snap2.queued, txCount: tx && tx.txCount, sync: sync2 && sync2.status});
    check('R8', '妈妈运行中 HUD 跟随权威值变为 3530', after2.ok, {hud: after2.text, expected: 3530, ms: after2.ms});

    // ---- 隔离与安全 ----
    const final = await snapshot();
    /* 口径说明（不夸大）：注入层的 prodRerouted 计的是「页面想打生产域名、被本机改写成 /__iso_gate__」，
       externalBlocked 才是「被直接拒绝的外网请求」。因此本项断言 = 外网零放行 + 生产域调用全部落在本机。 */
    check('R9', '生产域名调用全部被本机改写（零外网字节、零放行外网请求）',
      final.externalBlocked === 0 && final.localRequests > 0,
      {prodRerouted: final.prodRerouted, externalBlocked: final.externalBlocked, localRequests: final.localRequests});
    check('R10', '页面无脚本错误（仅隔离侧拒绝类日志不计）', errors.length === 0, {errors: errors.slice(0, 5), count: errors.length});

    const gwState = (() => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return null; } })();
    const report = {startedAt: new Date().toISOString(), origin, checks: CHECKS,
      passed: CHECKS.filter(c => c.pass).length, total: CHECKS.length,
      gateway: gwState ? {balance: gwState.balance, revision: gwState.revision, applied: (gwState.applied || []).length} : null,
      hud: {initial: hud0.text, afterSpend: after1.text, afterRace: after2.text},
      pageErrors: errors};
    fs.writeFileSync(path.join(OUT, 'reviewrg-hud-probe.json'), JSON.stringify(report, null, 2));
    console.log('\nSUMMARY ' + report.passed + '/' + report.total + ' → ' + path.join(OUT, 'reviewrg-hud-probe.json'));
  } finally {
    try { await browser.close(); } catch { /* ignore */ }
    try { await new Promise(r => site.server.close(r)); } catch { /* ignore */ }
    await stopGateway(gw.child);
  }
};

run().then(() => process.exit(CHECKS.every(c => c.pass) ? 0 : 1))
  .catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });
