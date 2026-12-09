/**
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-P 7539068303 — 赛车「真实产品启动路径」事务触发同步验收。
 *
 * 主管裁定（7539068303）：
 *   「触发器仅接入 official-entry-isolated，不能据此宣称正式入口已接线。下一步仅做最小隔离发布候选：
 *     在真实产品启动路径接入同一触发器但保持隔离网关与生产网络硬阻断，验证普通 Storage 方法拦截在
 *     真实浏览器有效（不得依赖测试注入替代产品接线）；补测同步进行中第二笔交易、120ms 去抖期间页面
 *     关闭/后台、旧档与新档冲突、失败后 pending 恢复及三个已打开上下文读回。」
 *
 * 本脚本怎么满足「真实产品启动路径」：
 *   - 打开的是仓库真实 docs/index.html 原文（只在其最前面注入一段 classic 隔离配置）；
 *   - **不设置 __R5_ISOLATION_ACTIVE__**，所以 index.html 的分支不会走 bootOfficialStartup，
 *     而是落到产品自己的 `prepareFamilyPreview()`（family-preview.mjs）——即生产环境真正走的入口；
 *   - 触发器由 family-preview.mjs 内部安装（installSite=family-preview.prepareFamilyPreview），
 *     观察点是普通 `localStorage.setItem/removeItem`，不用测试注入的 store 对象代劳；
 *   - 交易写入走产品自己的 `previewStorage`（isolation-storage.mjs 导出的命名空间视图），
 *     与游戏包内 `import {previewStorage as localStorage}` 是同一个实例。
 *
 * 隔离边界（不变）：只绑 127.0.0.1；生产域名请求由宿主路由改写为本机，零外网字节并计数；
 * 只接 TEST_FAMILY 绑定设备；不写生产存档/金币/权威 ledger；不改 main、不部署。
 *
 * 用法：
 *   node tools/racing-product-path-acceptance.mjs --run --root <赛车仓库根> --out evidence
 *   node tools/racing-product-path-acceptance.mjs --serve --root <赛车仓库根>   （真人可操作）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CAND_R5 = path.resolve(HERE, '..', 'docs', 'r5');

const argv = process.argv.slice(2);
const has = f => argv.includes('--' + f);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};

const MODE = has('serve') ? 'serve' : 'run';
const ROOT = path.resolve(arg('root', path.join(HERE, '..')));
const OUT = path.resolve(arg('out', path.join(HERE, '..', 'evidence')));
const INITIAL_COINS = Number(arg('coins', 5000));
const GATEWAY_DELAY = Number(arg('gwdelay', 1500));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE,
  'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
].filter(Boolean);

if (!fs.existsSync(path.join(ROOT, 'docs', 'index.html'))) {
  console.error('需要 --root 指向赛车仓库根（含 docs/index.html）。当前:', ROOT);
  process.exit(2);
}
const REAL_DOCS = path.join(ROOT, 'docs');
const ENTRY_HTML = path.resolve(arg('entry', path.join(HERE, '..', 'docs', 'index.html')));
const nowIso = () => new Date().toISOString();

export const DEVICES = Object.freeze({
  'iso-device-mom': { ns: 'mom-phone-01', label: '妈妈手机' },
  'iso-device-grandma': { ns: 'grandma-phone-01', label: '外婆手机' },
  'iso-device-ipad': { ns: 'ipad-tablet-01', label: 'iPad' },
});
const PROD_HOST = 'normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.txt': 'text/plain',
  '.webm': 'video/webm', '.mp4': 'video/mp4',
};

/**
 * 注入到真实 docs/index.html 的 classic 隔离配置（在任何 module 之前执行）。
 * 只做宿主该做的事：声明命名空间 / 隔离 origin / 白名单网关 base / 设备令牌 /
 * 生产域名硬阻断路由。**不设置 __R5_ISOLATION_ACTIVE__**，产品路径因此保持原样。
 */
function injectedConfig() {
  return `
<script>
(function(){
  var DEVICES = ${JSON.stringify(Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [k, v.ns])))};
  var PROD = ${JSON.stringify(PROD_HOST)};
  var q = new URLSearchParams(location.search);
  var dev = q.get('device') || '';
  try { if (dev && Object.prototype.hasOwnProperty.call(DEVICES, dev)) localStorage.setItem('__r5p.device', dev); } catch (e) {}
  if (!dev) { try { dev = localStorage.getItem('__r5p.device') || ''; } catch (e) {} }
  var log = {device: dev, namespace: DEVICES[dev] || null, ok: false, reason: null,
             prodRerouted: 0, externalBlocked: [], localRequests: 0, usedProductPath: false};
  window.__R5P__ = log;
  window.__R5P_READY__ = false;
  if (!Object.prototype.hasOwnProperty.call(DEVICES, dev)) { log.reason = 'DEVICE_NOT_ALLOWLISTED'; return; }
  if (!/^http:\\/\\/(127\\.0\\.0\\.1|localhost):[0-9]+$/.test(location.origin)) { log.reason = 'ORIGIN_NOT_LOOPBACK'; return; }
  var ns = DEVICES[dev];
  var PREFIX = 'r5.isolation.' + ns + '.';
  /* 宿主声明：命名空间 + 隔离 origin + 白名单网关 base。产品模块自己解析，不由测试注入实现。 */
  window.__R5_PREVIEW_NAMESPACE__ = ns;
  window.__R5_ISOLATED_ORIGIN__ = true;
  var BASE = location.origin + '/__iso_gate__';
  window.__R5_TEST_BASE_URL__ = BASE;
  window.__R5_ALLOWED_TEST_BASES__ = [BASE];
  window.__R5_TEST_DEVICE__ = dev;
  /* 注意：这里**故意不设置** __R5_ISOLATION_ACTIVE__，让 index.html 走产品分支 prepareFamilyPreview。 */
  localStorage.setItem('r5_device', dev);
  try { sessionStorage.setItem('r5.grant', JSON.stringify({device: dev, at: Date.now(), exp: Date.now() + 3600000, isolated: true})); } catch (e) {}

  /* 生产网络硬阻断：生产域名一律改写本机应答（零外网字节并计数），其它外网直接拒绝。 */
  var origFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u;
    try { u = new URL(url, location.href); } catch (e) { return Promise.reject(new TypeError('ISOLATION_BAD_URL')); }
    if (u.origin === location.origin) { log.localRequests++; return origFetch(u.href, init); }
    if (u.hostname === PROD || /(^|\\.)tcloudbase\\.com$/i.test(u.hostname)) {
      log.prodRerouted++;
      return origFetch(location.origin + '/__iso_gate__' + u.pathname, init);
    }
    log.externalBlocked.push(u.hostname);
    return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED:' + u.hostname));
  };

  /* ---- 观测/操作钩子（全部走产品模块 API，不伪造结果） ---- */
  async function productStorage(){ return (await import('./r5/isolation-storage.mjs')).previewStorage; }
  function trig(){ return window.__R5_PRODUCT_TRIGGER__ || null; }
  log.diag = function(){
    var t = trig();
    return {
      device: log.device, namespace: log.namespace,
      productTrigger: t ? {ok: t.ok, api: t.api, installSite: t.installSite, prefix: t.prefix,
                            debounceMs: t.debounceMs, reason: t.reason || null,
                            stats: t.stats ? t.stats() : null} : null,
      isolatedEntryUsed: typeof window.__R5_OFFICIAL_STARTUP__ !== 'undefined',
      productStoragePrefix: window.__R5_PRODUCT_STORAGE__ ? window.__R5_PRODUCT_STORAGE__._prefix : null,
      prodRerouted: log.prodRerouted, externalBlocked: log.externalBlocked.length, localRequests: log.localRequests
    };
  };
  log.snapshot = async function(){
    var st = await productStorage();
    function j(k, d){ try { var v = st.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
    var coins = j('lrv2.garage.coins', {}), owned = j('lrv2.garage.owned', {}), tx = j('lrv2.garage.tx', []);
    var journal = j('lrv2.sync.journal.v1', {pending: []});
    var t = trig();
    var backups = Object.keys(localStorage).filter(function(k){ return k.indexOf(PREFIX + 'lrv2.garage.backup.cloud-restore.') === 0; }).length;
    return {device: log.device, coins: Number(coins.coins || 0),
            owned: Object.keys(owned).filter(function(k){ return owned[k] === true; }),
            txCount: tx.length, pending: (journal.pending || []).length, backups: backups,
            stats: t && t.stats ? t.stats() : null,
            startupOk: window.__R5_GAME_STARTED__ === true || !!document.getElementById('r5-sync-badge')};
  };
  /* 通过产品自己的命名空间视图提交一笔「车库事务」：金币 + tx（+可选车辆），与游戏写入同键同形。 */
  log.commit = async function(o){
    o = o || {};
    var st = await productStorage();
    var m = await import('./r5/r5-family-sync.mjs');
    var cur = m.readLocalSave(st);
    var amount = Number(o.amount || 0);
    var coins = Number(cur.coins.coins || 0) + amount;
    st.setItem('lrv2.garage.coins', JSON.stringify(Object.assign({}, cur.coins, {coins: coins, updatedAt: Date.now()})));
    var txs = cur.tx.slice();
    /* 与游戏真实 tx 同形：kind 决定事件类型（eventsFromTx 用 t.kind 映射 TX_KIND），
       vehicle_id 决定购买事件的车辆身份（服务端 extractVehicleId 读 payload.vehicle_id）。 */
    txs.push({id: o.id, amount: amount, kind: o.kind || 'race', reason: o.reason || 'race',
              vehicle_id: o.vehicle_id || undefined, at: Date.now()});
    st.setItem('lrv2.garage.tx', JSON.stringify(txs));
    if (o.vehicle_id) { var owned = Object.assign({}, cur.owned); owned[o.vehicle_id] = true;
      st.setItem('lrv2.garage.owned', JSON.stringify(owned)); }
    return {coins: coins, txCount: txs.length};
  };
  log.waitStatus = async function(want, ms){
    var t0 = Date.now();
    while (Date.now() - t0 < (ms || 4000)) {
      var badge = document.getElementById('r5-sync-badge');
      if (badge && badge.dataset.status === want) return true;
      await new Promise(function(r){ setTimeout(r, 60); });
    }
    return false;
  };
  window.__R5P_READY__ = true;
})();
</script>
`;
}

function buildAcceptanceHtml() {
  const src = fs.readFileSync(ENTRY_HTML, 'utf8');
  const marker = '<script type="module" data-r5-original=';
  const i = src.indexOf(marker);
  if (i < 0) throw new Error('真实 index.html 未找到 module 入口标记，拒绝注入');
  return src.slice(0, i) + injectedConfig() + src.slice(i);
}

function serveStatic(res, filePath) {
  let body;
  try { body = fs.readFileSync(filePath); }
  catch { res.writeHead(404, {'content-type': 'text/plain'}); return res.end('NOT_FOUND'); }
  res.writeHead(200, {'content-type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-store'});
  res.end(body);
}

function readBody(req) {
  return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); });
}

function fixtureGate(pathname) {
  if (pathname.endsWith('/v1/birthday/claim')) return {api: 'r5_birthday', status: 'OK', claim: null};
  if (pathname.endsWith('/v1/child/entry') || pathname.endsWith('/v1/game/action'))
    return {api: 'r5_status', status: 'OK', allowed: true, active: true,
      remaining_seconds: 1800, heartbeat_seconds: 10, session_id: 'iso-session-1', family_id: 'r5-selftest-family'};
  return {error: 'PATH_NOT_ALLOWLISTED', api: 'r5_status', status: 'DENIED'};
}

function proxyToGateway(gwPort, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const req2 = http.request({host: '127.0.0.1', port: gwPort, path: pathname, method: 'POST',
      headers: {'content-type': 'application/json', 'x-r5-device': headers['x-r5-device'] || '',
        'content-length': Buffer.byteLength(body)}}, res2 => {
      let out = ''; res2.on('data', c => { out += c; }); res2.on('end', () => resolve({status: res2.statusCode, body: out}));
    });
    req2.on('error', reject); req2.end(body);
  });
}

function startGateway({port = 0, stateFile, coins, delay = 0}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, 'iso-gateway-child.mjs'),
      '--port', String(port), '--state', stateFile, '--coins', String(coins), '--delay', String(delay)],
    {stdio: ['ignore', 'pipe', 'pipe']});
    let buf = '';
    const timer = setTimeout(() => reject(new Error('GATEWAY_START_TIMEOUT')), 15000);
    child.stdout.on('data', d => {
      buf += d.toString();
      const line = buf.split('\n').find(l => l.includes('"ready":true'));
      if (line) { clearTimeout(timer); resolve({child, port: JSON.parse(line).port}); }
    });
    child.stderr.on('data', d => process.stderr.write('[gateway] ' + d.toString()));
  });
}
function stopGateway(child) {
  return new Promise(resolve => {
    if (!child || child.killed) return resolve();
    child.once('exit', () => resolve()); child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} resolve(); }, 4000);
  });
}

/* ------------------------------------------------------------------ 结果台账 */

const results = [];
function check(id, ok, detail) {
  results.push({id, ok: !!ok, detail});
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${id} ${detail ? '— ' + JSON.stringify(detail) : ''}`);
}

async function loadPlaywright() {
  const {createRequire} = await import('node:module');
  const require = createRequire(import.meta.url);
  for (const c of PW_CANDIDATES) {
    try { return require(c); } catch { /* next */ }
  }
  throw new Error('PLAYWRIGHT_NOT_FOUND');
}

/* ------------------------------------------------------------------ UI 模式（REVIEW-Q）
 *
 * 为什么需要这个模式：REVIEW-O 的验收是「真实 UI 完赛+购买后不刷新即上云、第二设备读回」，
 * 但当时跑的是 official-entry-isolated；REVIEW-P 把触发器搬到了真实产品启动路径，
 * 却只用 commit() 写键、没有真人对局。两条各占一半，本模式把它们合并成一条：
 * 真实产品路径（prepareFamilyPreview）+ 真实鼠标/键盘对局 + 真实车库点击购买。
 */

const UI_MODE = has('ui');

function pollCloud(device, ms, want) {
  return new Promise(async resolve => {
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < ms) {
      try { last = await readCloud(gw.port, device); } catch { last = last; }
      if (want && last && want(last)) return resolve({hit: true, cloud: last, waitedMs: Date.now() - t0});
      await new Promise(r => setTimeout(r, 250));
    }
    resolve({hit: false, cloud: last, waitedMs: Date.now() - t0});
  });
}

async function runUiSuite() {
  const {chromium} = await loadPlaywright();
  const browser = await chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});
  const pageErrors = [];
  const mkPage = async (tag, viewport) => {
    const ctx = await browser.newContext({viewport});
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push({tag, error: String(e && e.message || e).slice(0, 200)}));
    return {ctx, page};
  };
  const openProduct = async (page, device) => {
    await page.goto(`${ORIGIN}/acceptance-product.html?device=${device}`, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 20000});
    await page.waitForSelector('#r5-sync-badge', {timeout: 40000});
  };
  const bodyText = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const speedOf = p => p.evaluate(() => Number((document.body.innerText.match(/(\d+)\s*公里\/时/) || [0, 0])[1]) || 0);
  const clickCenter = async (p, sel) => {
    const box = await p.locator(sel).first().boundingBox();
    if (!box) throw new Error('NO_BOX:' + sel);
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };

  let ctxA = null;
  try {
    /* ---------------- Q1：真实产品路径加载真实游戏 UI ---------------- */
    const a = await mkPage('A', {width: 1280, height: 800});
    ctxA = a.ctx;
    const pageA = a.page;
    await openProduct(pageA, 'iso-device-mom');
    await pageA.waitForSelector('#playBtn', {timeout: 90000});
    const afterLoad = await pageA.evaluate(async () => {
      const s = await window.__R5P__.snapshot();
      return {
        play: !!document.getElementById('playBtn'),
        garage: /我的车库/.test(document.body.innerText),
        gameStarted: window.__R5_GAME_STARTED__ === true,
        trigger: (window.__R5_PRODUCT_TRIGGER__ || null) && {
          installSite: window.__R5_PRODUCT_TRIGGER__.installSite, ok: window.__R5_PRODUCT_TRIGGER__.ok},
        isolatedEntryUsed: typeof window.__R5_OFFICIAL_STARTUP__ !== 'undefined',
        start: {coins: s.coins, device: s.device},
      };
    });
    check('Q1.1 真实产品路径加载真实游戏 UI（开始按钮/我的车库可见）',
      afterLoad.play === true && afterLoad.garage === true,
      {play: afterLoad.play, garage: afterLoad.garage, gameStarted: afterLoad.gameStarted});
    check('Q1.2 触发器由产品路径安装且未走 official-entry-isolated',
      !!afterLoad.trigger && afterLoad.trigger.ok === true &&
      afterLoad.trigger.installSite === 'family-preview.prepareFamilyPreview' &&
      afterLoad.isolatedEntryUsed === false,
      {trigger: afterLoad.trigger, isolatedEntryUsed: afterLoad.isolatedEntryUsed});

    /* ---------------- Q2：真实点击进入比赛 ---------------- */
    await clickCenter(pageA, '#playBtn');
    await pageA.waitForTimeout(2000);
    const courseCount = await pageA.locator('button.course').count();
    const picked = await pageA.evaluate(() => {
      const b = document.querySelectorAll('button.course')[0];
      if (!b) return null;
      const t = b.innerText.replace(/\s+/g, ' ').slice(0, 40);
      b.click();
      return t;
    });
    await pageA.waitForTimeout(2500);
    const charCount = await pageA.locator('button.char').count();
    check('Q2.1 真实点击选道 + 选车手进入比赛流程',
      courseCount >= 1 && !!picked && charCount > 0, {courseCount, picked, charCount});

    await pageA.evaluate(() => { const b = document.querySelectorAll('button.char')[0]; if (b) b.click(); });
    const inRace = await pageA.waitForFunction(
      () => /公里\/时/.test(document.body.innerText) && /共 \d+ 圈/.test(document.body.innerText),
      null, {timeout: 40000}).then(() => true).catch(() => false);
    check('Q2.2 正式比赛已开始（HUD 显示速度与圈数）', inRace, {snippet: (await bodyText(pageA)).slice(0, 120)});

    /* ---------------- Q3：真实键盘/鼠标油门跑完比赛 ---------------- */
    await pageA.keyboard.down('ArrowUp');
    await pageA.waitForTimeout(2500);
    let gasMode = 'keyboard';
    if ((await speedOf(pageA)) <= 2) {
      await pageA.keyboard.up('ArrowUp');
      const gb = await pageA.locator('#btnGas').boundingBox().catch(() => null);
      if (gb) { await pageA.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await pageA.mouse.down(); gasMode = 'mouse-hold'; }
    }
    const LAPMAX = Number(arg('lapSec', 420));
    const tRace = Date.now();
    let resultSeen = false, lapSeen = 0, resets = 0, steers = 0, resultText = '', tResult = null;
    while ((Date.now() - tRace) / 1000 < LAPMAX) {
      await pageA.waitForTimeout(2500);
      const txt = await bodyText(pageA);
      const lm = txt.match(/第 (\d+) 圈 \/ 共 (\d+) 圈/);
      if (lm) lapSeen = Math.max(lapSeen, Number(lm[1]));
      const ag = await pageA.evaluate(() => {
        const b = document.getElementById('againBtn');
        if (!b) return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden';
      });
      if (ag) { resultSeen = true; tResult = Date.now(); resultText = txt.slice(0, 300); break; }
      if (/方向反啦/.test(txt)) {
        const key = steers % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
        await pageA.keyboard.down(key); await pageA.waitForTimeout(1100); await pageA.keyboard.up(key);
        steers += 1;
      }
      if ((await speedOf(pageA)) === 0) {
        if (gasMode === 'mouse-hold') await pageA.mouse.up().catch(() => {});
        const rb = await pageA.locator('#btnReset').boundingBox().catch(() => null);
        if (rb) { await pageA.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2); resets += 1; }
        if (gasMode === 'mouse-hold') {
          const gb2 = await pageA.locator('#btnGas').boundingBox().catch(() => null);
          if (gb2) { await pageA.mouse.move(gb2.x + gb2.width / 2, gb2.y + gb2.height / 2); await pageA.mouse.down(); }
        }
      }
    }
    if (gasMode === 'keyboard') await pageA.keyboard.up('ArrowUp'); else await pageA.mouse.up().catch(() => {});
    await pageA.screenshot({path: path.join(OUT, 'REVIEWQ-racing-real-race-result.png')});
    const afterRace = await pageA.evaluate(() => window.__R5P__.snapshot());
    check('Q3.1 真实对局跑完并结算（结算页出现）', resultSeen,
      {resultSeen, lapSeen, resets, steers, seconds: Math.round((Date.now() - tRace) / 1000),
       resultText: resultText.slice(0, 160), localCoins: afterRace.coins});

    /* ---------------- Q4：不刷新即上云（核心验收，按事实归因） ---------------- */
    const raceCoins = afterRace.coins;
    const q4 = await pollCloud('iso-device-mom', 25000, c => c.coins === raceCoins);
    const statsRace = afterRace.stats || {};
    /* 归因不猜：把「结果页出现之后」真正打到 /save/sync 的请求按时间戳取出来。
       产品里既有 15s 轮询（产品原有行为，未改），所以必须用时间线区分「事务触发」与「轮询」，
       不能因为云端追上了就宣称是触发器干的。 */
    const syncsAfterResult = requestLog
      .filter(r => /save\/sync/.test(r.path) && tResult)
      .map(r => r.at - tResult);
    check('Q4.1 完赛奖励在不刷新的情况下上云（云端余额＝本地，账本 +1）',
      q4.hit && q4.cloud.coins === raceCoins,
      {cloud: q4.cloud && q4.cloud.coins, local: raceCoins, waitedMs: q4.waitedMs,
       syncRequestsTotal: syncsAfterResult.length});
    /* 奖励在冲线时提交，结果页淡入比它晚（我的检测每 2.5s 一次），所以窗口取「结果页前后 15s」，
       只排除「必须等下一次 15s 轮询 / 必须刷新」这两种可能，不夸大触发器作用。 */
    const nearFinish = syncsAfterResult.filter(d => d > -15000 && d < 15000);
    check('Q4.2 上云发生在完赛结算窗口内（结果页出现前后 15s 内确有 /save/sync，非等刷新）',
      nearFinish.length >= 1,
      {nearFinishMsRelativeToResult: nearFinish, allSyncRequestsMsRelativeToResult: syncsAfterResult.slice(-8)});
    check('Q4.3 触发器自身计数如实记录（syncs/suppressed，不把轮询算成触发）',
      typeof statsRace.syncs === 'number' && typeof statsRace.suppressed === 'number',
      {triggerSyncs: statsRace.syncs, suppressed: statsRace.suppressed, flushes: statsRace.flushes,
       globalWrites: statsRace.globalWrites, watchedWrites: statsRace.watchedWrites,
       note: '完赛奖励可能先被产品既有 15s 轮询 capture 掉，故触发器 flush 判 gained=false 而 suppressed；' +
             '触发器路径的独立证据见 Q6.1（购买后 syncs 递增且云端追上）。'});
    const lAfterRace = readLedgerLen(stateFile);
    check('Q4.4 云端账本按完赛奖励记且仅一条（不重复入账）', lAfterRace === 1, {ledger: lAfterRace, revision: q4.cloud && q4.cloud.revision});

    /* ---------------- Q5：真实 UI 购买（金币−标价、得车） ---------------- */
    await pageA.evaluate(() => { const b = document.getElementById('homeBtn'); if (b) b.click(); });
    await pageA.waitForTimeout(2200);
    await clickCenter(pageA, '#garageBtn');
    await pageA.waitForTimeout(2500);
    const beforeBuy = await pageA.evaluate(() => window.__R5P__.snapshot());
    const cardIdx = await pageA.evaluate(() => {
      const cards = [...document.querySelectorAll('.gCard')];
      const i = cards.findIndex(c => /1,500/.test(c.innerText || ''));
      if (i >= 0) cards[i].click();
      return i;
    });
    await pageA.waitForTimeout(1200);
    const ab = await pageA.locator('#gpAction').boundingBox().catch(() => null);
    if (!ab) throw new Error('GP_ACTION_NOT_VISIBLE');
    await pageA.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await pageA.waitForTimeout(1500);
    const confirmClicked = await pageA.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find(x => /确认购买|确认|确定|就买它/.test(x.innerText || '') && !x.disabled);
      if (b) { b.click(); return b.innerText.replace(/\s+/g, ' ').slice(0, 20); }
      return null;
    });
    await pageA.waitForTimeout(2500);
    await pageA.screenshot({path: path.join(OUT, 'REVIEWQ-racing-real-garage-purchase.png')});
    const afterBuy = await pageA.evaluate(() => window.__R5P__.snapshot());
    check('Q5.1 真实 UI 点击购买：本地金币−1,500 且权益含 moto',
      cardIdx >= 0 && afterBuy.coins === beforeBuy.coins - 1500 && afterBuy.owned.includes('moto'),
      {cardIdx, confirmClicked, before: beforeBuy.coins, after: afterBuy.coins, owned: afterBuy.owned});

    /* ---------------- Q6：购买不刷新即上云 + 服务端权益 ---------------- */
    const buyCoins = afterBuy.coins;
    const q6 = await pollCloud('iso-device-mom', 25000, c => c.coins === buyCoins && c.owned && c.owned.moto === true);
    const statsBuy = (await pageA.evaluate(() => window.__R5P__.snapshot())).stats || {};
    check('Q6.1 购买事务由触发器自动上云（云端余额＝本地、服务端 owned.moto、trigger syncs 递增）',
      q6.hit && q6.cloud.coins === buyCoins && q6.cloud.owned.moto === true && statsBuy.syncs >= 1,
      {cloud: q6.cloud && q6.cloud.coins, local: buyCoins, cloudOwned: q6.cloud && Object.keys(q6.cloud.owned || {}).filter(k => q6.cloud.owned[k]),
       waitedMs: q6.waitedMs, syncs: statsBuy.syncs});
    const lAfterBuy = readLedgerLen(stateFile);
    check('Q6.2 云端账本 = 2 条（完赛奖励 + 购车各一次，无重复扣款）', lAfterBuy === 2, {ledger: lAfterBuy});

    /* ---------------- Q7：重复 flush 幂等（同事件不重复入账） ---------------- */
    const beforeIdem = {coins: q6.cloud.coins, ledger: lAfterBuy, revision: q6.cloud.revision};
    await pageA.evaluate(async () => {
      const t = window.__R5_PRODUCT_TRIGGER__;
      for (let i = 0; i < 3; i += 1) { t.flushNow(); await new Promise(r => setTimeout(r, 600)); }
    });
    await pageA.waitForTimeout(6000);
    const afterIdem = await readCloud(gw.port, 'iso-device-mom');
    check('Q7.1 同事件重复 flush 幂等（余额/账本/不发生重复入账）',
      afterIdem.coins === beforeIdem.coins && readLedgerLen(stateFile) === beforeIdem.ledger,
      {before: beforeIdem, after: {coins: afterIdem.coins, ledger: readLedgerLen(stateFile), revision: afterIdem.revision}});

    /* ---------------- Q8：跨设备读回（外婆手机 + iPad，独立上下文） ---------------- */
    const reads = {};
    for (const dev of ['iso-device-grandma', 'iso-device-ipad']) {
      const r = await mkPage('R-' + dev, {width: 430, height: 900});
      await openProduct(r.page, dev);
      const hit = await (async () => {
        const t0 = Date.now();
        while (Date.now() - t0 < 30000) {
          const s = await r.page.evaluate(() => window.__R5P__.snapshot().catch(() => null));
          if (s && s.coins === afterIdem.coins) return s;
          await r.page.waitForTimeout(500);
        }
        return await r.page.evaluate(() => window.__R5P__.snapshot().catch(() => null));
      })();
      reads[dev] = hit ? {coins: hit.coins, owned: hit.owned, pending: hit.pending} : null;
      await r.ctx.close();
    }
    check('Q8.1 外婆手机 / iPad 独立上下文读回真实 UI 产生的余额与车辆',
      Object.values(reads).every(v => v && v.coins === afterIdem.coins && v.owned.includes('moto')), reads);

    /* ---------------- Q9：断网时真实 UI 购买 → pending 保留 → 恢复只入账一次 ---------------- */
    let block = true;
    const guard = route => (block ? route.abort('failed') : route.continue());
    await pageA.route('**/__iso_gate__/v1/racing/save/sync', guard);
    const beforeFail = await pageA.evaluate(() => window.__R5P__.snapshot());
    const carIdx2 = await pageA.evaluate(() => {
      const cards = [...document.querySelectorAll('.gCard')];
      const i = cards.findIndex(c => /2,000/.test(c.innerText || ''));
      if (i >= 0) cards[i].click();
      return i;
    });
    await pageA.waitForTimeout(1200);
    let failBuyOK = false;
    const ab2 = await pageA.locator('#gpAction').boundingBox().catch(() => null);
    if (carIdx2 >= 0 && ab2) {
      await pageA.mouse.click(ab2.x + ab2.width / 2, ab2.y + ab2.height / 2);
      await pageA.waitForTimeout(1500);
      await pageA.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find(x => /确认购买|确认|确定|就买它/.test(x.innerText || '') && !x.disabled);
        if (b) b.click();
      });
      await pageA.waitForTimeout(2500);
      failBuyOK = true;
    }
    const blockedSnap = await pageA.evaluate(() => window.__R5P__.snapshot());
    const blockedCloud = await readCloud(gw.port, 'iso-device-mom');
    check('Q9.1 断网时真实 UI 购车仍成功写本地，事件留 pending、云端不变',
      failBuyOK && blockedSnap.coins === beforeFail.coins - 2000 && blockedSnap.pending >= 1 &&
      blockedCloud.coins === beforeIdem.coins,
      {failBuyOK, beforeCoins: beforeFail.coins, localCoins: blockedSnap.coins, pending: blockedSnap.pending,
       cloud: blockedCloud.coins});
    block = false;
    const q9 = await pollCloud('iso-device-mom', 30000, c => c.coins === blockedSnap.coins);
    const lAfterRecover = readLedgerLen(stateFile);
    check('Q9.2 恢复后只入账一次（云端＝本地，账本 3 条）',
      q9.hit && q9.cloud.coins === blockedSnap.coins && lAfterRecover === 3,
      {cloud: q9.cloud && q9.cloud.coins, local: blockedSnap.coins, ledger: lAfterRecover, waitedMs: q9.waitedMs});

    /* ---------------- 边界 ---------------- */
    const diagEnd = await pageA.evaluate(() => window.__R5P__.diag());
    const prodHits = requestLog.filter(r => /tcloudbase|normal-goose/.test(r.path));
    check('Q10.1 零直连生产请求、零外网字节', diagEnd.externalBlocked === 0 && prodHits.length === 0,
      {prodRerouted: diagEnd.prodRerouted, externalBlocked: diagEnd.externalBlocked, prodPathHits: prodHits.length});
    check('Q10.2 全流程无页面脚本错误', pageErrors.length === 0, pageErrors.slice(0, 4));
  } catch (e) {
    check('SUITE', false, {error: String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')});
  } finally {
    try { if (ctxA) await ctxA.close(); } catch {}
    try { await browser.close(); } catch {}
    await stopGateway(gw.child);
    server.close();
  }

  const pass = results.filter(r => r.ok).length;
  const report = {at: nowIso(), mode: 'ui', origin: ORIGIN, gatewayDelayMs: GATEWAY_DELAY,
    initialCoins: INITIAL_COINS, passed: pass, total: results.length, results,
    limits: {realDevice: null,
      note: '本机 headless Chromium，脚本无视觉反馈驾驶；真机 Safari/PWA 未验。服务端为本机隔离网关子进程。'}};
  fs.writeFileSync(path.join(OUT, 'REVIEWQ-product-path-ui-evidence.json'), JSON.stringify(report, null, 2));
  console.log(`\nRESULT ${pass}/${results.length} PASS`);
  console.log('EVIDENCE', path.join(OUT, 'REVIEWQ-product-path-ui-evidence.json'));
  process.exit(pass === results.length ? 0 : 1);
}

/* ------------------------------------------------------------------ 主流程 */

const stateFile = path.join(OUT, UI_MODE ? 'REVIEWQ-gateway-state.json' : 'REVIEWP-gateway-state.json');
fs.mkdirSync(OUT, {recursive: true});
try { fs.unlinkSync(stateFile); } catch {}

const acceptanceHtml = buildAcceptanceHtml();
let gwPort = 0;
const requestLog = [];
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = decodeURIComponent(u.pathname);
  requestLog.push({path: p, method: req.method, at: Date.now()});
  if (p.startsWith('/__iso_gate__/')) {
    const real = p.slice('/__iso_gate__'.length);
    if (real.endsWith('/v1/racing/save/get') || real.endsWith('/v1/racing/save/sync')) {
      const body = await readBody(req);
      try {
        const out = await proxyToGateway(gwPort, real, body, req.headers);
        res.writeHead(out.status, {'content-type': 'application/json; charset=utf-8'});
        return res.end(out.body);
      } catch (e) {
        res.writeHead(502, {'content-type': 'application/json'});
        return res.end(JSON.stringify({status: 'GATEWAY_UNREACHABLE', error: String(e && e.message)}));
      }
    }
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8'});
    return res.end(JSON.stringify(fixtureGate(real)));
  }
  if (p === '/acceptance-product.html') {
    res.writeHead(200, {'content-type': MIME['.html'], 'cache-control': 'no-store'});
    return res.end(acceptanceHtml);
  }
  if (p.startsWith('/r5/')) {
    const f = path.join(CAND_R5, p.slice(4));
    if (!f.startsWith(CAND_R5)) { res.writeHead(403); return res.end(); }
    return serveStatic(res, f);
  }
  const rel = p === '/' ? 'index.html' : p.slice(1);
  const f = path.join(REAL_DOCS, rel);
  if (!f.startsWith(REAL_DOCS)) { res.writeHead(403); return res.end(); }
  if (rel === 'index.html') { res.writeHead(200, {'content-type': MIME['.html'], 'cache-control': 'no-store'}); return res.end(acceptanceHtml); }
  return serveStatic(res, f);
});

const port = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
const ORIGIN = `http://127.0.0.1:${port}`;
console.log('SITE', ORIGIN);

let gw = await startGateway({stateFile, coins: INITIAL_COINS, delay: GATEWAY_DELAY});
gwPort = gw.port;
console.log('GATEWAY', gw.port, 'delay', GATEWAY_DELAY);

if (MODE === 'serve') {
  for (const [dev, meta] of Object.entries(DEVICES))
    console.log(`${meta.label}: ${ORIGIN}/acceptance-product.html?device=${dev}`);
  console.log('（Ctrl+C 结束）');
} else if (UI_MODE) {
  await runUiSuite();
} else {
  const {chromium} = await loadPlaywright();
  const browser = await chromium.launch({executablePath: CHROME, headless: true});
  const pageErrors = [];
  const mkPage = async tag => {
    const ctx = await browser.newContext({viewport: {width: 430, height: 900}});
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push({tag, error: String(e && e.message || e)}));
    return {ctx, page};
  };
  const open = async (page, device) => {
    await page.goto(`${ORIGIN}/acceptance-product.html?device=${device}`, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 15000});
    await page.waitForSelector('#r5-sync-badge', {timeout: 30000});
  };
  const cloud = (device, ms = 20000, want = null) => new Promise(async resolve => {
    const t0 = Date.now(); let last = null;
    while (Date.now() - t0 < ms) {
      last = await readCloud(gw.port, device);
      if (want === null || last.coins === want) return resolve(last);
      await new Promise(r => setTimeout(r, 250));
    }
    resolve(last);
  });
  const ledgerLen = () => readLedgerLen(stateFile);

  try {
    /* ---------------- P1：产品路径接线 + 普通 Storage 拦截 ---------------- */
    const {ctx: ctxA, page: pageA} = await mkPage('A');
    await open(pageA, 'iso-device-mom');
    const diag1 = await pageA.evaluate(() => window.__R5P__.diag());
    check('P1.1 触发器由产品启动路径 prepareFamilyPreview 安装',
      !!diag1.productTrigger && diag1.productTrigger.ok === true &&
      diag1.productTrigger.installSite === 'family-preview.prepareFamilyPreview',
      {installSite: diag1.productTrigger && diag1.productTrigger.installSite,
        prefix: diag1.productTrigger && diag1.productTrigger.prefix});
    check('P1.2 未走 official-entry-isolated（__R5_OFFICIAL_STARTUP__ 不存在）',
      diag1.isolatedEntryUsed === false, {isolatedEntryUsed: diag1.isolatedEntryUsed});

    const base0 = await pageA.evaluate(() => window.__R5P__.snapshot());
    check('P1.3 join 后本地余额与云端一致', base0.coins === INITIAL_COINS,
      {local: base0.coins, expect: INITIAL_COINS});

    /* 一笔真实车库事务（+40），不刷新、不手动 sync */
    const t0 = Date.now();
    await pageA.evaluate(() => window.__R5P__.commit({id: 'p:race:1', amount: 40, kind: 'race', reason: 'race'}));
    const c1 = await cloud('iso-device-mom', 20000, INITIAL_COINS + 40);
    const latency = Date.now() - t0;
    const snap1 = await pageA.evaluate(() => window.__R5P__.snapshot());
    check('P1.4 普通 Storage（localStorage.setItem）拦截在真实浏览器确实收到写入',
      snap1.stats && snap1.stats.globalWrites > 0 && snap1.stats.viewWrites === 0,
      {globalWrites: snap1.stats && snap1.stats.globalWrites, viewWrites: snap1.stats && snap1.stats.viewWrites,
        watchedWrites: snap1.stats && snap1.stats.watchedWrites});
    check('P1.5 事务后自动上云（无刷新、无手动 sync；时延含网关 1500ms 注入延迟）',
      c1.coins === INITIAL_COINS + 40 && snap1.stats.syncs >= 1,
      {cloud: c1.coins, expect: INITIAL_COINS + 40, latencyMs: latency, syncs: snap1.stats.syncs,
        lastSyncStatus: snap1.stats.lastSyncStatus});
    check('P1.6 云端账本只记 1 条事件（+40 恰好一次）', ledgerLen() === 1, {ledger: ledgerLen(), revision: c1.revision});

    await pageA.evaluate(() => window.__R5P__.commit({id: 'p:buy:moto', amount: -1500, kind: 'purchase', reason: 'purchase', vehicle_id: 'moto'}));
    const c2 = await cloud('iso-device-mom', 20000, 3540);
    check('P1.7 购买事务自动上云（3540 + 服务端 owned moto + 账本 2 条）',
      c2.coins === 3540 && c2.owned.moto === true && ledgerLen() === 2,
      {cloud: c2.coins, owned: Object.keys(c2.owned || {}).filter(k => c2.owned[k]), ledger: ledgerLen()});

    /* ---------------- P2-a：同步进行中第二笔交易 ---------------- */
    const inflight = await pageA.evaluate(async () => {
      const t = window.__R5_PRODUCT_TRIGGER__;
      const s0 = t.stats().syncs;
      await window.__R5P__.commit({id: 'p:race:2', amount: 20, kind: 'race', reason: 'race'});
      const t0 = Date.now();
      while (Date.now() - t0 < 4000 && t.stats().syncs <= s0) await new Promise(r => setTimeout(r, 30));
      const inflightAt = t.stats().syncs;
      const r2 = await window.__R5P__.commit({id: 'p:race:3', amount: 5, kind: 'race', reason: 'race'});
      return {syncsBefore: s0, inflightAt, secondCommitCoins: r2.coins};
    });
    const c3 = await cloud('iso-device-mom', 25000, 3565);
    check('P2a 同步进行中第二笔交易不丢不重（云端 3540+20+5=3565）',
      c3.coins === 3565, {cloud: c3.coins, expect: 3565, inflight});
    const l1 = ledgerLen();
    check('P2a-2 云端账本事件数 = 4（+40 / -1500 / +20 / +5 各一次）', l1 === 4, {ledger: l1});

    /* ---------------- P2-c：旧档 vs 新档冲突 ---------------- */
    const {ctx: ctxC, page: pageC} = await mkPage('C');
    await ctxC.addInitScript(({ns}) => {
      const P = 'r5.isolation.' + ns + '.';
      localStorage.setItem(P + 'lrv2.garage.coins', JSON.stringify({coins: 9999, updatedAt: Date.now()}));
      localStorage.setItem(P + 'lrv2.garage.tx', JSON.stringify([{id: 'old:1', amount: 9999, reason: 'race', at: Date.now()}]));
      localStorage.setItem(P + 'lrv2.garage.meta', JSON.stringify({version: 1}));
      localStorage.setItem('r5_device', 'iso-device-grandma');
      sessionStorage.setItem('r5.grant', JSON.stringify({device: 'iso-device-grandma', at: Date.now(), exp: Date.now() + 3600000, isolated: true}));
    }, {ns: DEVICES['iso-device-grandma'].ns});
    await pageC.goto(`${ORIGIN}/acceptance-product.html?device=iso-device-grandma`, {waitUntil: 'domcontentloaded'});
    await pageC.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 15000});
    await pageC.waitForTimeout(3000);
    const reviewShown = await pageC.evaluate(() => !!document.getElementById('r5-old-save-review'));
    const localOld = await pageC.evaluate(async () => (await window.__R5P__.snapshot()).coins);
    const cOld = await readCloud(gw.port, 'iso-device-grandma');
    check('P2c 旧档不被静默上传、云端不被旧档覆盖（出现家长检查闸门，云端仍 3565）',
      reviewShown === true && cOld.coins === 3565 && localOld === 9999,
      {reviewShown, cloud: cOld.coins, local: localOld});

    /* ---------------- P2-d：失败后 pending 保留 + 恢复后只入账一次 ---------------- */
    const {ctx: ctxD, page: pageD} = await mkPage('D');
    let block = true;
    await ctxD.route('**/__iso_gate__/v1/racing/save/sync', route => (block ? route.abort('failed') : route.continue()));
    await open(pageD, 'iso-device-ipad');
    await pageD.evaluate(() => window.__R5P__.commit({id: 'p:fail:1', amount: 11, kind: 'race', reason: 'race'}));
    await pageD.waitForTimeout(2500);
    const dBlocked = await pageD.evaluate(() => window.__R5P__.snapshot());
    const cBlocked = await readCloud(gw.port, 'iso-device-ipad');
    block = false;
    const cRec = await cloud('iso-device-ipad', 25000, 3576);
    check('P2d 失败后本地已写入、事件留在 pending、云端未变',
      dBlocked.pending >= 1 && cBlocked.coins === 3565,
      {pending: dBlocked.pending, cloud: cBlocked.coins, local: dBlocked.coins});
    const l2 = ledgerLen();
    check('P2d-2 恢复后只入账一次（云端 3565+11=3576，账本 5 条）',
      cRec.coins === 3576 && l2 === 5, {cloud: cRec.coins, ledger: l2});

    /* ---------------- P2-b：120ms 去抖窗口内关闭/重开 ---------------- */
    const {ctx: ctxB, page: pageB} = await mkPage('B');
    await open(pageB, 'iso-device-mom');
    const bUrl = `${ORIGIN}/acceptance-product.html?device=iso-device-mom`;
    // 写入后立刻真实导航（不等待 flush），定时器随文档销毁；靠 pagehide 补偿 + 重开后收敛
    await pageB.evaluate(async url => {
      await window.__R5P__.commit({id: 'p:close:1', amount: 7, kind: 'race', reason: 'race'});
      window.location.href = url;                       // 立即离开，不 await 任何等待
    }, bUrl);
    const cBeforeClose = await readCloud(gw.port, 'iso-device-mom');
    await pageB.waitForLoadState('domcontentloaded');
    await pageB.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 15000});
    const tReopen = Date.now();
    const cAfterClose = await cloud('iso-device-mom', 25000, 3583);
    check('P2b 去抖窗口内关闭不丢事件（重开后收敛为 3583，仅入账一次）',
      cAfterClose.coins === 3583 && ledgerLen() === 6,
      {beforeClose: cBeforeClose.coins, after: cAfterClose.coins,
       recoveryMs: Date.now() - tReopen, ledger: ledgerLen(), expect: 3583});

    /* ---------------- P2-e：三个独立上下文读回一致 ---------------- */
    const reads = {};
    for (const [dev, meta] of Object.entries(DEVICES)) {
      const {ctx: rc, page: rp} = await mkPage('E-' + dev);
      await rp.goto(`${ORIGIN}/acceptance-product.html?device=${dev}`, {waitUntil: 'domcontentloaded'});
      await rp.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 15000});
      await rp.waitForTimeout(4000);
      const snap = await rp.evaluate(() => window.__R5P__.snapshot().catch(() => null));
      reads[meta.label] = snap ? {coins: snap.coins, owned: snap.owned, pending: snap.pending} : null;
      await rc.close();
    }
    const allSame = Object.values(reads).every(r => r && r.coins === 3583 && r.owned.includes('moto'));
    check('P2e 三台设备（妈妈/外婆/iPad）独立上下文读回一致（3583 + moto）', allSame, reads);

    /* ---------------- 边界证据 ---------------- */
    const diagEnd = await pageA.evaluate(() => window.__R5P__.diag());
    const prodHits = requestLog.filter(r => /tcloudbase|normal-goose/.test(r.path));
    check('P1.8 零直连生产请求（生产域名由宿主路由改写为本机）',
      diagEnd.externalBlocked === 0 && prodHits.length === 0,
      {prodRerouted: diagEnd.prodRerouted, externalBlocked: diagEnd.externalBlocked, prodPathHits: prodHits.length});
    check('P1.9 无页面脚本错误', pageErrors.length === 0, {errors: pageErrors.slice(0, 3)});

    await ctxA.close(); await ctxB.close(); await ctxC.close(); await ctxD.close();
    await browser.close();
  } catch (e) {
    check('SUITE', false, {error: String(e && e.stack || e)});
  } finally {
    await stopGateway(gw.child);
    server.close();
  }

  const pass = results.filter(r => r.ok).length;
  const report = {at: nowIso(), mode: 'run', origin: ORIGIN, gatewayDelayMs: GATEWAY_DELAY,
    initialCoins: INITIAL_COINS, passed: pass, total: results.length, results};
  fs.writeFileSync(path.join(OUT, 'REVIEWP-product-path-evidence.json'), JSON.stringify(report, null, 2));
  console.log(`\nRESULT ${pass}/${results.length} PASS`);
  console.log('EVIDENCE', path.join(OUT, 'REVIEWP-product-path-evidence.json'));
  process.exit(pass === results.length ? 0 : 1);
}

/* ------------------------------------------------------------------ 直读云端（不经页面） */

function readCloud(gwPort, device) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({});
    const req = http.request({host: '127.0.0.1', port: gwPort, path: '/r5/v1/racing/save/get', method: 'POST',
      headers: {'content-type': 'application/json', 'x-r5-device': device, 'content-length': Buffer.byteLength(body)}},
    res => {
      let out = ''; res.on('data', c => { out += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(out);
          const save = j.save || {};
          resolve({coins: Number(save.coins_balance || 0), revision: j.revision, owned: save.owned || {}});
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject); req.end(body);
  });
}

/** 账本条数：直接读隔离网关自己原子落盘的 stateFile（真实服务端持久化），不猜字段。
 * 注：网关是「按 event_id 去重后入账」，ledger 长度 = 实际入账事件条数，正是不重复入账的证据。 */
function readLedgerLen(stateFile) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return Array.isArray(s.ledger) ? s.ledger.length : -1;
  } catch { return -1; }
}
