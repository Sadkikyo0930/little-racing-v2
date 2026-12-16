/**
 * AGO-WB-REAL-002 / REVIEW-R 收尾 — 赛车「事务触发器让位」真实整页 A/B 复核。
 *
 * 为什么要这个脚本（上一轮自认的缺口）：
 *   REVIEW-R 的 6/6（O4/O5/O6）是 Node 级假 controller 测试，只能证明逻辑；
 *   主管口径要求「真实整页」证明两件事：
 *     A) 产品路径自己排程（游戏包每次写入都调 family-preview.scheduleFamilySync）时，
 *        本触发器必须**让位**，同一笔事务只产生 1 次 /save/sync，不双写、不重复入账；
 *     B) 产品没有排程时（例如官方隔离入口 / 旧页面），触发器仍**兜底**，1 次 sync 上云。
 *
 * 观测口径（不猜）：
 *   - 同步请求次数取**服务端** requestLog（本脚本静态服务器真实收到的 /save/sync），
 *     不取客户端计数，避免「自我证明」；
 *   - 触发器自身计数取 window.__R5_PRODUCT_TRIGGER__.stats()（handedOff / syncs）；
 *   - A 分支的「产品排程」调的是**产品自己导出的** scheduleFamilySync()（游戏包 lo() 里调的同一个函数），
 *     不是测试伪造；B 分支只写键、不调它。
 *
 * 隔离边界：只绑 127.0.0.1；生产域名由宿主路由改写本机并计数；只接 TEST_FAMILY 绑定设备；
 * 不写生产存档/金币/权威 ledger；不改 main、不部署。
 *
 * 用法：node tools/racing-trigger-handoff-ab.mjs --root <赛车仓库根> [--out evidence] [--gwdelay 200]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CAND_R5 = path.resolve(HERE, '..', 'docs', 'r5');

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};

const ROOT = path.resolve(arg('root', path.join(HERE, '..')));
const OUT = path.resolve(arg('out', path.join(HERE, '..', 'evidence')));
const INITIAL_COINS = Number(arg('coins', 5000));
const GW_DELAY = Number(arg('gwdelay', 200));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE,
  'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
].filter(Boolean);

const REAL_DOCS = path.join(ROOT, 'docs');
if (!fs.existsSync(path.join(REAL_DOCS, 'index.html'))) {
  console.error('需要 --root 指向赛车仓库根（含 docs/index.html）。当前:', ROOT);
  process.exit(2);
}

const DEVICES = Object.freeze({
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

/** 注入到真实 docs/index.html 的 classic 隔离配置；**故意不设 __R5_ISOLATION_ACTIVE__**（走产品分支）。 */
function injectedConfig() {
  return `
<script>
(function(){
  var DEVICES = ${JSON.stringify(Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [k, v.ns])))};
  var PROD = ${JSON.stringify(PROD_HOST)};
  var q = new URLSearchParams(location.search);
  var dev = q.get('device') || '';
  if (!dev) { try { dev = localStorage.getItem('__r5p.device') || ''; } catch (e) {} }
  var log = {device: dev, namespace: DEVICES[dev] || null, ok: false, reason: null,
             prodRerouted: 0, externalBlocked: [], localRequests: 0, clientSyncCalls: 0};
  window.__R5P__ = log;
  window.__R5P_READY__ = false;
  if (!Object.prototype.hasOwnProperty.call(DEVICES, dev)) { log.reason = 'DEVICE_NOT_ALLOWLISTED'; return; }
  if (!/^http:\\/\\/(127\\.0\\.0\\.1|localhost):[0-9]+$/.test(location.origin)) { log.reason = 'ORIGIN_NOT_LOOPBACK'; return; }
  var ns = DEVICES[dev];
  var PREFIX = 'r5.isolation.' + ns + '.';
  window.__R5_PREVIEW_NAMESPACE__ = ns;
  window.__R5_ISOLATED_ORIGIN__ = true;
  var BASE = location.origin + '/__iso_gate__';
  window.__R5_TEST_BASE_URL__ = BASE;
  window.__R5_ALLOWED_TEST_BASES__ = [BASE];
  window.__R5_TEST_DEVICE__ = dev;
  try { localStorage.setItem('r5_device', dev); } catch (e) {}
  try { sessionStorage.setItem('r5.grant', JSON.stringify({device: dev, at: Date.now(), exp: Date.now() + 3600000, isolated: true})); } catch (e) {}

  var origFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u;
    try { u = new URL(url, location.href); } catch (e) { return Promise.reject(new TypeError('ISOLATION_BAD_URL')); }
    if (/\\/v1\\/racing\\/save\\/sync/.test(u.pathname)) log.clientSyncCalls++;
    if (u.origin === location.origin) { log.localRequests++; return origFetch(u.href, init); }
    if (u.hostname === PROD || /(^|\\.)tcloudbase\\.com$/i.test(u.hostname)) {
      log.prodRerouted++;
      return origFetch(location.origin + '/__iso_gate__' + u.pathname, init);
    }
    log.externalBlocked.push(u.hostname);
    return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED:' + u.hostname));
  };

  async function productStorage(){ return (await import('./r5/isolation-storage.mjs')).previewStorage; }
  function trig(){ return window.__R5_PRODUCT_TRIGGER__ || null; }
  log.diag = function(){
    var t = trig();
    return {device: log.device, namespace: log.namespace,
      productTrigger: t ? {ok: t.ok, api: t.api, installSite: t.installSite, prefix: t.prefix,
                            debounceMs: t.debounceMs, reason: t.reason || null,
                            stats: t.stats ? t.stats() : null} : null,
      isolatedEntryUsed: typeof window.__R5_OFFICIAL_STARTUP__ !== 'undefined',
      clientSyncCalls: log.clientSyncCalls,
      prodRerouted: log.prodRerouted, externalBlocked: log.externalBlocked.length};
  };
  log.snapshot = async function(){
    var st = await productStorage();
    function j(k, d){ try { var v = st.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
    var coins = j('lrv2.garage.coins', {}), owned = j('lrv2.garage.owned', {}), tx = j('lrv2.garage.tx', []);
    var journal = j('lrv2.sync.journal.v1', {pending: []});
    var t = trig();
    return {device: log.device, coins: Number(coins.coins || 0),
            owned: Object.keys(owned).filter(function(k){ return owned[k] === true; }),
            txCount: tx.length, pending: (journal.pending || []).length,
            stats: t && t.stats ? t.stats() : null,
            clientSyncCalls: log.clientSyncCalls,
            startupOk: window.__R5_GAME_STARTED__ === true || !!document.getElementById('r5-sync-badge')};
  };
  /* 通过产品自己的命名空间视图提交一笔车库事务（与游戏写入同键同形）。 */
  log.commit = async function(o){
    o = o || {};
    var st = await productStorage();
    var m = await import('./r5/r5-family-sync.mjs');
    var cur = m.readLocalSave(st);
    var amount = Number(o.amount || 0);
    var coins = Number(cur.coins.coins || 0) + amount;
    st.setItem('lrv2.garage.coins', JSON.stringify(Object.assign({}, cur.coins, {coins: coins, updatedAt: Date.now()})));
    var txs = cur.tx.slice();
    txs.push({id: o.id, amount: amount, kind: o.kind || 'race', reason: o.reason || 'race',
              vehicle_id: o.vehicle_id || undefined, at: Date.now()});
    st.setItem('lrv2.garage.tx', JSON.stringify(txs));
    if (o.vehicle_id) { var owned = Object.assign({}, cur.owned); owned[o.vehicle_id] = true;
      st.setItem('lrv2.garage.owned', JSON.stringify(owned)); }
    return {coins: coins, txCount: txs.length};
  };
  /* A 分支：调用**产品自己导出的** scheduleFamilySync（游戏包 lo() 里调的同一个函数）。 */
  log.scheduleProduct = async function(){
    var m = await import('./r5/family-preview.mjs');
    if (typeof m.scheduleFamilySync !== 'function') return {ok: false, reason: 'NO_EXPORT'};
    m.scheduleFamilySync();
    return {ok: true, at: Date.now()};
  };
  window.__R5P_READY__ = true;
})();
</script>
`;
}

function buildAcceptanceHtml() {
  const src = fs.readFileSync(path.join(REAL_DOCS, 'index.html'), 'utf8');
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
function readLedgerLen(stateFile) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return Array.isArray(s.ledger) ? s.ledger.length : -1;
  } catch { return -1; }
}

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

/* ------------------------------------------------------------------ 主流程 */
const stateFile = path.join(OUT, 'REVIEWR-AB-gateway-state.json');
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
  if (p === '/acceptance-product.html' || p === '/') {
    res.writeHead(200, {'content-type': MIME['.html'], 'cache-control': 'no-store'});
    return res.end(acceptanceHtml);
  }
  if (p.startsWith('/r5/')) {
    const f = path.join(CAND_R5, p.slice(4));
    if (!f.startsWith(CAND_R5)) { res.writeHead(403); return res.end(); }
    return serveStatic(res, f);
  }
  const rel = p.slice(1);
  const f = path.join(REAL_DOCS, rel);
  if (!f.startsWith(REAL_DOCS)) { res.writeHead(403); return res.end(); }
  return serveStatic(res, f);
});

const port = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
const ORIGIN = `http://127.0.0.1:${port}`;
console.log('SITE', ORIGIN);

const gw = await startGateway({stateFile, coins: INITIAL_COINS, delay: GW_DELAY});
gwPort = gw.port;
console.log('GATEWAY', gw.port, 'delay', GW_DELAY);

const syncHits = since => requestLog.filter(r => /save\/sync/.test(r.path) && r.at >= since);

const {chromium} = await loadPlaywright();
const browser = await chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});
const pageErrors = [];

try {
  const ctx = await browser.newContext({viewport: {width: 430, height: 900}});
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e && e.message || e).slice(0, 200)));
  await page.goto(`${ORIGIN}/acceptance-product.html?device=iso-device-mom`, {waitUntil: 'domcontentloaded'});
  await page.waitForFunction('window.__R5P_READY__ === true', null, {timeout: 20000});
  await page.waitForSelector('#r5-sync-badge', {timeout: 40000});

  const diag0 = await page.evaluate(() => window.__R5P__.diag());
  const snap0 = await page.evaluate(() => window.__R5P__.snapshot());
  check('AB0.1 产品路径启动、触发器由 prepareFamilyPreview 安装、非隔离入口',
    diag0.productTrigger && diag0.productTrigger.ok === true &&
    diag0.productTrigger.installSite === 'family-preview.prepareFamilyPreview' &&
    diag0.isolatedEntryUsed === false,
    {installSite: diag0.productTrigger && diag0.productTrigger.installSite, isolatedEntryUsed: diag0.isolatedEntryUsed});
  check('AB0.2 join 后本地余额＝云端初值', snap0.coins === INITIAL_COINS,
    {local: snap0.coins, expect: INITIAL_COINS, pending: snap0.pending});

  /* ================= A：产品排程在场 → 触发器必须让位 ================= */
  const tA = Date.now();
  const beforeA = await page.evaluate(() => window.__R5P__.snapshot());
  const aWrite = await page.evaluate(async () => {
    const r = await window.__R5P__.commit({id: 'ab:race:1', amount: 40, kind: 'race', reason: 'race'});
    const s = await window.__R5P__.scheduleProduct();
    return {commit: r, schedule: s};
  });
  /* 等云端收敛（网关注入延迟 + 产品 300ms 定时器） */
  const cloudA = await (async () => {
    const t0 = Date.now(); let last = null;
    while (Date.now() - t0 < 20000) {
      last = await readCloud(gw.port, 'iso-device-mom');
      if (last.coins === INITIAL_COINS + 40) return {...last, waitedMs: Date.now() - t0};
      await new Promise(r => setTimeout(r, 200));
    }
    return {...(last || {}), waitedMs: Date.now() - t0};
  })();
  await page.waitForTimeout(1200);
  const afterA = await page.evaluate(() => window.__R5P__.snapshot());
  const syncA = syncHits(tA);
  const stA = afterA.stats || {}, stA0 = beforeA.stats || {};

  check('A1 产品路径排程已生效（产品函数调用成功）', aWrite.schedule && aWrite.schedule.ok === true, aWrite.schedule);
  check('A2 触发器让位：handedOff 递增、自身 syncs 未增加',
    (stA.handedOff || 0) > (stA0.handedOff || 0) && (stA.syncs || 0) === (stA0.syncs || 0),
    {handedOffBefore: stA0.handedOff || 0, handedOffAfter: stA.handedOff || 0,
     triggerSyncsBefore: stA0.syncs || 0, triggerSyncsAfter: stA.syncs || 0, flushes: stA.flushes});
  check('A3 同一笔事务只产生 1 次 /save/sync（不双写）',
    syncA.length === 1, {serverSyncRequests: syncA.length, at: syncA.map(r => r.at - tA)});
  check('A4 云端收敛且账本 +1（不重复入账）',
    cloudA.coins === INITIAL_COINS + 40 && readLedgerLen(stateFile) === 1,
    {cloud: cloudA.coins, expect: INITIAL_COINS + 40, waitedMs: cloudA.waitedMs, ledger: readLedgerLen(stateFile)});

  /* ================= B：产品未排程 → 触发器兜底 ================= */
  await page.waitForTimeout(800);
  const tB = Date.now();
  const beforeB = await page.evaluate(() => window.__R5P__.snapshot());
  await page.evaluate(() => window.__R5P__.commit({id: 'ab:race:2', amount: 60, kind: 'race', reason: 'race'}));
  const cloudB = await (async () => {
    const t0 = Date.now(); let last = null;
    while (Date.now() - t0 < 20000) {
      last = await readCloud(gw.port, 'iso-device-mom');
      if (last.coins === INITIAL_COINS + 100) return {...last, waitedMs: Date.now() - t0};
      await new Promise(r => setTimeout(r, 200));
    }
    return {...(last || {}), waitedMs: Date.now() - t0};
  })();
  await page.waitForTimeout(1200);
  const afterB = await page.evaluate(() => window.__R5P__.snapshot());
  const syncB = syncHits(tB);
  const stB = afterB.stats || {}, stB0 = beforeB.stats || {};

  check('B1 触发器兜底：自身 syncs 递增、handedOff 未增加',
    (stB.syncs || 0) > (stB0.syncs || 0) && (stB.handedOff || 0) === (stB0.handedOff || 0),
    {syncsBefore: stB0.syncs || 0, syncsAfter: stB.syncs || 0,
     handedOffBefore: stB0.handedOff || 0, handedOffAfter: stB.handedOff || 0, lastSyncStatus: stB.lastSyncStatus});
  check('B2 该笔事务同样只 1 次 /save/sync', syncB.length === 1,
    {serverSyncRequests: syncB.length, at: syncB.map(r => r.at - tB)});
  check('B3 云端收敛且账本 = 2（各一次，无重复）',
    cloudB.coins === INITIAL_COINS + 100 && readLedgerLen(stateFile) === 2,
    {cloud: cloudB.coins, expect: INITIAL_COINS + 100, waitedMs: cloudB.waitedMs, ledger: readLedgerLen(stateFile)});

  /* ================= C：静态证据——产品包确实在每次写入后调 scheduleFamilySync ================= */
  const bundle = fs.readFileSync(path.join(REAL_DOCS, 'assets', 'index-Cam3Integrated.js'), 'utf8');
  const callSites = (bundle.match(/scheduleFamilySync\(\)/g) || []).length;
  const loPattern = /function lo\(e,t\)\{try\{return so\(\)\?\.setItem\(e,t\),scheduleFamilySync\(\),!0\}/.test(bundle);
  check('C1 游戏包写入函数 lo() 写后即调 scheduleFamilySync（A 分支口径成立）',
    callSites >= 1 && loPattern, {callSites, loPattern});

  /* ================= D：边界 ================= */
  const diagEnd = await page.evaluate(() => window.__R5P__.diag());
  const prodHits = requestLog.filter(r => /tcloudbase|normal-goose/.test(r.path));
  check('D1 零直连生产请求、零外网字节',
    diagEnd.externalBlocked === 0 && prodHits.length === 0 && diagEnd.prodRerouted >= 0,
    {prodRerouted: diagEnd.prodRerouted, externalBlocked: diagEnd.externalBlocked, prodPathHits: prodHits.length});
  check('D2 全流程无页面脚本错误', pageErrors.length === 0, pageErrors.slice(0, 4));
  check('D3 客户端计数的 sync 次数与服务端一致（无隐藏重试）',
    diagEnd.clientSyncCalls === requestLog.filter(r => /save\/sync/.test(r.path)).length,
    {client: diagEnd.clientSyncCalls, server: requestLog.filter(r => /save\/sync/.test(r.path)).length});

  await ctx.close();
} catch (e) {
  check('SUITE', false, {error: String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')});
} finally {
  try { await browser.close(); } catch {}
  await stopGateway(gw.child);
  server.close();
}

const pass = results.filter(r => r.ok).length;
const report = {
  at: new Date().toISOString(), origin: ORIGIN, gatewayDelayMs: GW_DELAY, initialCoins: INITIAL_COINS,
  passed: pass, total: results.length, results,
  requestLog: requestLog.filter(r => /save\/(sync|get)/.test(r.path)).map(r => ({path: r.path, at: r.at})),
  limits: {
    realDevice: null,
    note: '本机 headless Chromium；服务端为本机隔离网关子进程；A 分支的产品排程调用的是产品导出的 scheduleFamilySync（游戏包 lo() 同一函数），不是测试伪造；B 分支为产品未排程时的兜底路径。真机 Safari/PWA 未验。',
  },
};
fs.writeFileSync(path.join(OUT, 'REVIEWR-TRIGGER-HANDOFF-AB.json'), JSON.stringify(report, null, 2));
console.log(`\nRESULT ${pass}/${results.length} PASS`);
console.log('EVIDENCE', path.join(OUT, 'REVIEWR-TRIGGER-HANDOFF-AB.json'));
process.exit(pass === results.length ? 0 : 1);
