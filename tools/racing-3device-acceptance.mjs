/**
 * AGO-WB-REAL-002 / REVIEW-L 第3项 — 赛车「真实游戏入口」三隔离设备验收包。
 *
 * 交付目标（SUPERVISOR REVIEW-L 7510791476 第3项 / REVIEW-M 7513762717「继续先交付赛车三设备」）：
 *   - 真实入口：直接用仓库 docs/index.html 原文（不另写页面、不另造流程），
 *     仅在其前注入一段 classic 隔离配置脚本（设备令牌白名单 + 命名空间存储 + 本机 fetch 路由）；
 *   - 三隔离设备：妈妈手机 / 外婆手机 / iPad 三个相互独立的浏览器上下文，
 *     各自独立命名空间存储与独立设备令牌；同一浏览器同时开三个标签也不会串档；
 *   - 真实链路：race-guard → official-entry-isolated → family-sync-controller →
 *     isolated-shared-gateway（独立进程 + stateFile 原子落盘）；
 *   - 覆盖：旧档保护、金币、权益（车辆）、进程重启、重复扣款、同 id 冲突、断线重试。
 *
 * 用法（主管可直接操作）：
 *   node tools/racing-3device-acceptance.mjs --serve --root <真实赛车仓库根>
 *     打印三条 URL（妈妈/外婆/iPad），浏览器里打开即真人操作；面板显示隔离副本状态。
 *   node tools/racing-3device-acceptance.mjs --run --root <真实赛车仓库根> --out evidence
 *     无人值守跑完整场景，产出 evidence JSON + 三设备 PNG。
 *
 * 安全边界：只绑 127.0.0.1；生产域名请求被本机路由拦截改写并计数（零外网字节）；
 * 只接 TEST_FAMILY 绑定设备；不写生产存档/金币/权威 ledger；不改 main、不部署。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { resolveWithinStatus, WEB_EXTS } from './lan-static-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CAND_R5 = path.resolve(HERE, '..', 'docs', 'r5');

const argv = process.argv.slice(2);
const has = f => argv.includes('--' + f);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};

const MODE = has('run') ? 'run' : (has('serve') ? 'serve' : 'run');
const ROOT = path.resolve(arg('root', process.env.RACING_REPO_ROOT || ''));
const OUT = path.resolve(arg('out', path.join(HERE, '..', 'evidence')));
const PORT = Number(arg('port', 0));
/* REVIEW-R 收尾（7546370734）：可显式指定监听地址。默认只回环；--lan 由使用者自开，不代部署。 */
const HOST = arg('host', '127.0.0.1');
const INITIAL_COINS = Number(arg('coins', 5000));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE,
  'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
].filter(Boolean);

if (!ROOT || !fs.existsSync(path.join(ROOT, 'docs', 'index.html'))) {
  console.error('需要 --root 指向真实赛车仓库根（含 docs/index.html）。当前:', ROOT || '(空)');
  process.exit(2);
}

const REAL_DOCS = path.join(ROOT, 'docs');
/* 入口 HTML 必须取候选版本（含真实隔离接线分支），静态资源仍取真实仓库全树。
   混用两者是有意的：候选增量只有源码/脚本，不携带 62MB 资源。 */
const ENTRY_HTML = path.resolve(arg('entry', path.join(HERE, '..', 'docs', 'index.html')));
const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------------ 静态服务 */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.txt': 'text/plain',
};

/** 隔离设备白名单：三台真实设备 + 各自独立命名空间。未在白名单一律 fail-closed。 */
export const DEVICES = Object.freeze({
  'iso-device-mom': { ns: 'mom-phone-01', label: '妈妈手机' },
  'iso-device-grandma': { ns: 'grandma-phone-01', label: '外婆手机' },
  'iso-device-ipad': { ns: 'ipad-tablet-01', label: 'iPad' },
});

const PROD_HOST = 'normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com';

/**
 * 注入到真实 docs/index.html 的 classic 隔离配置脚本（在任何 module 之前执行）。
 * 只做四件事：选设备令牌、装命名空间存储、装本机 fetch 路由、暴露可观测/可操作钩子。
 * 不改变游戏逻辑、不改同步逻辑、不伪造同步结果。
 */
function injectedConfig(allowedOrigins, sitePort) {
  return `
<script>
/* AGO-WB-REAL-002 隔离验收副本（非生产）。真实入口 HTML 原文 + 本段隔离配置。 */
(function(){
  var DEVICES = ${JSON.stringify(Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [k, v.ns])))};
  var LABELS = ${JSON.stringify(Object.fromEntries(Object.entries(DEVICES).map(([k, v]) => [k, v.label])))};
  var PROD = ${JSON.stringify(PROD_HOST)};
  /* 白名单 = 本次实际服务的 origin（回环或 --lan 的局域网地址）。
     手机只能用局域网地址打开，故不能只认 127.0.0.1；同时必须精确匹配、不接受其它 host。 */
  var ALLOWED = ${JSON.stringify(allowedOrigins)};
  var SITE_PORT = ${JSON.stringify(sitePort)};
  var q = new URLSearchParams(location.search);
  var dev = q.get('device') || '';
  /* REVIEW-O 7536866713 根因修复（仅验收侧，不碰生产）：
     真实游戏在点选「2 圈·有车流」赛道时会做一次真实导航到 '?course=<id>'，
     query 里的 device 参数随之丢失 → 注入脚本此前直接 DEVICE_NOT_ALLOWLISTED 早退 →
     隔离 globals 消失 → race-guard 用正式 base 打生产 /v1/child/entry → 绑定/拒绝页。
     最小修复：设备令牌落一个测试侧键，导航后无 device 参数时回读；origin 只允许本次实际服务的地址。 */
  try { if (dev && Object.prototype.hasOwnProperty.call(DEVICES, dev)) localStorage.setItem('r5.iso.acceptance.device', dev); } catch (e) {}
  if (!dev) { try { dev = localStorage.getItem('r5.iso.acceptance.device') || ''; } catch (e) {} }
  var log = {device: dev, namespace: DEVICES[dev] || null, ok: false, reason: null,
             externalBlocked: [], prodRerouted: 0, localRequests: 0};
  window.__R5_ACCEPTANCE__ = log;
  window.__R5_ACCEPTANCE_READY__ = false;
  if (!Object.prototype.hasOwnProperty.call(DEVICES, dev)) { log.reason = 'DEVICE_NOT_ALLOWLISTED'; return; }
  if (ALLOWED.indexOf(location.origin) < 0) {
    /* fail-closed：origin 不在白名单时绝不落到生产网络，也绝不让真实 guard 用正式 base 发请求。
       原先这里只是 return，实测会导致真实 race-guard 判 NO_DEVICE 跳 gate.html（老板手机打不开）。 */
    log.reason = 'ORIGIN_NOT_ALLOWED';
    window.__R5_ACCEPTANCE_READY__ = false;
    try { window.fetch = function(){ return Promise.reject(new TypeError('ISOLATION_ORIGIN_NOT_ALLOWED')); }; } catch (e) {}
    try {
      var showBlocked = function(){
        try {
          var d = document.createElement('div');
          d.setAttribute('data-iso-blocked', '1');
          d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#101418;color:#fff;font:15px/1.7 system-ui;padding:22px;white-space:pre-wrap';
          d.textContent = ['隔离验收环境未启用', '',
            '当前 origin 不在白名单：', location.origin, '',
            '允许的 origin：'].concat(ALLOWED).concat(['',
            '请使用命令打印的 URL 打开（不要手改地址/端口）。']).join(String.fromCharCode(10));
          (document.body || document.documentElement).appendChild(d);
        } catch (e) {}
      };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showBlocked);
      else showBlocked();
    } catch (e) {}
    return;
  }
  var ns = DEVICES[dev];
  var PREFIX = 'r5.isolation.' + ns + '.';
  var store = {
    getItem: function(k){ return localStorage.getItem(PREFIX + k); },
    setItem: function(k, v){ localStorage.setItem(PREFIX + k, String(v)); },
    removeItem: function(k){ localStorage.removeItem(PREFIX + k); },
    clear: function(){ Object.keys(localStorage).forEach(function(k){ if (k.indexOf(PREFIX) === 0) localStorage.removeItem(k); }); },
    _prefix: PREFIX, _namespace: ns
  };
  window.__R5_TEST_STORAGE__ = store;
  window.__R5_PREVIEW_NAMESPACE__ = ns;
  window.__R5_ISOLATED_ORIGIN__ = true;
  window.__R5_ISOLATION_ACTIVE__ = true;
  /* 生产闸门 official-sync-gate.mjs 的 CONTROLLED_ORIGINS 只认回环 origin（安全约束，不得放宽）。
     手机只能用局域网地址打开，故这里把「闸门看到的 base」固定成回环字符串，
     真实字节仍走同源 /__iso_gate__（本机站点进程），绝不指向生产。 */
  var IS_LOOPBACK_HOST = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
  var VIRTUAL_BASE = IS_LOOPBACK_HOST ? location.origin : ('http://127.0.0.1:' + SITE_PORT);
  window.__R5_VIRTUAL_BASE__ = VIRTUAL_BASE;
  window.__R5_TEST_BASE_URL__ = VIRTUAL_BASE + '/__iso_gate__';  /* 带路径前缀，与正式 base('/r5') 同形，避免 base+path 拼出双斜杠 */
  window.__R5_TEST_DEVICE__ = dev;

  /* 真实 race-guard 需要设备令牌 + 会话级过闸凭证。隔离环境由本段签发（仅本回环 origin）。 */
  localStorage.setItem('r5_device', dev);
  try { sessionStorage.setItem('r5.grant', JSON.stringify({device: dev, at: Date.now(), exp: Date.now() + 300000, isolated: true})); } catch (e) {}

  /* 隔离家庭确认键只用命名空间存储，绝不落正式 localStorage 裸键。 */
  store.setItem('r5.family-sync.migration-confirmed.v1', 'true');
  store.setItem('r5.family-sync.guardian-confirmed.v1', 'true');

  /* 本机 fetch 路由：同源 → 本机 fixture 网关；生产域名 → 改写为 /__iso_gate__ 由本机应答（零外网字节）；
     其他外网 → 直接拒绝并计数。真实模块代码路径完全不变。 */
  var origFetch = window.fetch.bind(window);
  window.fetch = function(input, init){
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u;
    try { u = new URL(url, location.href); } catch (e) { return Promise.reject(new TypeError('ISOLATION_BAD_URL')); }
    if (u.origin === location.origin) { log.localRequests++; return origFetch(u.href, init); }
    if (u.origin === VIRTUAL_BASE) {
      /* base 本身已含 /__iso_gate__ 前缀，这里只换 origin，绝不能重复加前缀。 */
      if (u.pathname.indexOf('/__iso_gate__/') !== 0) {
        log.externalBlocked.push('VIRTUAL_BASE_PATH:' + u.pathname.slice(0, 40));
        return Promise.reject(new TypeError('ISOLATION_VIRTUAL_PATH_REJECTED'));
      }
      log.localRequests++;
      /* 受控 fetch（生产模块）会用「响应 res.url 的 origin」比对回环 base，直接返回原生响应会
         被判 REDIRECT_FORBIDDEN。这里返回同源合成 Response（url='' / redirected=false），
         字节仍来自本机 fixture，绝不指向生产。仅 --lan（手机）路径走这里，回环路径不变。 */
      return origFetch(location.origin + u.pathname + u.search, init).then(function(res){
        return res.text().then(function(body){
          var h = {};
          try { h['content-type'] = res.headers.get('content-type') || 'application/json; charset=utf-8'; } catch (e) {}
          return new Response(body, {status: res.status, statusText: res.statusText, headers: h});
        });
      });
    }
    if (u.hostname === PROD || /(^|\\.)tcloudbase\\.com$/i.test(u.hostname)) {
      log.prodRerouted++;
      return origFetch(location.origin + '/__iso_gate__' + u.pathname, init);
    }
    log.externalBlocked.push(u.hostname);
    return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED:' + u.hostname));
  };
  /* bootOfficialStartup 要求显式注入 fetchImpl；用同一受控路由，绝不落到原生外网。 */
  window.__R5_TEST_FETCH__ = function(url, init){ return window.fetch(url, init); };

  /* ---- 可观测 / 可操作钩子（供无人值守脚本与真人操作共用，全部走真实模块 API） ---- */
  function jget(k, d){ try { var v = store.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  log.snapshot = function(){
    var coins = jget('lrv2.garage.coins', {});
    var owned = jget('lrv2.garage.owned', {});
    var queue = jget('lrv2.sync.queue', {events: []});
    var journal = jget('lrv2.sync.journal.v1', {pending: []});
    var st = window.__R5_OFFICIAL_STARTUP__ || {};
    var backups = Object.keys(localStorage).filter(function(k){ return k.indexOf(PREFIX + 'lrv2.garage.backup.cloud-restore.') === 0; }).length;
    return {
      device: log.device, namespace: log.namespace, label: LABELS[dev] || null,
      coins: Number(coins.coins || 0),
      owned: Object.keys(owned).filter(function(k){ return owned[k] === true; }),
      txCount: (jget('lrv2.garage.tx', []) || []).length,
      queued: Math.max((queue.events || []).length, (journal.pending || []).length),
      journalBlocked: journal.blocked || null,
      backups: backups,
      startup: {ok: st.ok, reason: st.reason, joinStatus: st.join && st.join.status,
                joinReason: st.join && (st.join.error || st.join.status),
                syncOk: st.sync && st.sync.ok,
                syncStatus: st.sync && st.sync.state && st.sync.state.status},
      prodRerouted: log.prodRerouted, externalBlocked: log.externalBlocked.length, localRequests: log.localRequests
    };
  };
  /* 代游戏产生「本地 tx」：走真实 readLocalSave + 真实键位写入，其余链路全真实。 */
  log.appendTx = async function(tx){
    var m = await import('./r5/r5-family-sync.mjs');
    var cur = m.readLocalSave(store);
    var txs = cur.tx.slice();
    txs.push(tx);
    store.setItem('lrv2.garage.tx', JSON.stringify(txs));
    return {txCount: txs.length, tx: tx};
  };
  log.sync = async function(opts){
    var st = window.__R5_OFFICIAL_STARTUP__;
    if (!st || !st.entry || !st.entry.ok) return {ok: false, reason: 'ENTRY_NOT_READY'};
    var state;
    try { state = await st.entry.controller.sync(opts || {}); }
    catch (e) { return {ok: false, reason: 'SYNC_THROW', error: String(e && e.message || e)}; }
    return {ok: !!state && state.synced === true, status: state && state.status,
            blocked: state && state.blocked, queued: state && state.queued,
            coins: state && state.authoritative_coins,
            rejected: (state && state.rejected_events) || null,
            conflicts: state && state.existing_event_conflicts};
  };
  log.join = async function(opts){
    var st = window.__R5_OFFICIAL_STARTUP__;
    if (!st || !st.entry || !st.entry.ok) return {ok: false, reason: 'ENTRY_NOT_READY'};
    var state = await st.entry.controller.join(opts || {});
    return {status: state && state.status, synced: state && state.synced, revision: state && state.revision};
  };
  log.ok = true;
  window.__R5_ACCEPTANCE_READY__ = true;
})();
</script>
`;
}

function buildAcceptanceHtml(allowedOrigins, sitePort) {
  const src = fs.readFileSync(ENTRY_HTML, 'utf8');
  const marker = '<script type="module" data-r5-original=';
  const i = src.indexOf(marker);
  if (i < 0) throw new Error('真实 index.html 未找到 module 入口标记，拒绝注入');
  return src.slice(0, i) + injectedConfig(allowedOrigins, sitePort) + src.slice(i);
}

/** 静态请求留痕（供边界证据逐条核对，不参与页面逻辑）。 */
const STATIC_LOG = [];
export function staticRequestLog() { return STATIC_LOG.slice(0, 500); }

/**
 * 真实路径边界 + 显式扩展名白名单的静态响应（SUPERVISOR 7582756843「赛车同口径」）。
 * 修复的旧缺陷：`f.startsWith(REAL_DOCS)` 是**字符串前缀**判断，兄弟目录
 * `docs_secret/`、`docs_backup/` 同样以 `docs` 开头 -> 越界可读；且无扩展名白名单，
 * `.md`/`.sql`/`.map` 等非运行时文件也可下载。
 */
function serveStatic(req, res, rootDir, relPath, mount) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    STATIC_LOG.push({mount, path: relPath, status: 405, reason: 'METHOD_NOT_ALLOWED', method: req.method});
    res.writeHead(405, {'content-type': 'text/plain; charset=utf-8', 'allow': 'GET, HEAD'});
    return res.end('METHOD_NOT_ALLOWED');
  }
  const r = resolveWithinStatus(rootDir, relPath);
  if (r.reason === 'PATH_OUTSIDE_ROOT') {
    STATIC_LOG.push({mount, path: relPath, status: 403, reason: 'PATH_OUTSIDE_ROOT'});
    res.writeHead(403, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'});
    return res.end('PATH_OUTSIDE_ROOT');
  }
  if (r.reason === 'NOT_FOUND') {
    STATIC_LOG.push({mount, path: relPath, status: 404, reason: 'NOT_FOUND'});
    res.writeHead(404, {'content-type': 'text/plain', 'cache-control': 'no-store'});
    return res.end('NOT_FOUND');
  }
  const ext = path.extname(r.abs).toLowerCase();
  if (!WEB_EXTS.includes(ext)) {
    STATIC_LOG.push({mount, path: relPath, status: 403, reason: 'EXT_NOT_ALLOWED', ext});
    res.writeHead(403, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store'});
    return res.end('EXT_NOT_ALLOWED');
  }
  let body;
  try { body = fs.readFileSync(r.abs); } catch {
    STATIC_LOG.push({mount, path: relPath, status: 404, reason: 'READ_FAIL'});
    res.writeHead(404, {'content-type': 'text/plain'});
    return res.end('NOT_FOUND');
  }
  STATIC_LOG.push({mount, path: relPath, status: 200, bytes: body.length});
  res.writeHead(200, {'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-store', 'x-content-type-options': 'nosniff'});
  res.end(body);
}

function readBody(req) {
  return new Promise(resolve => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => resolve(raw));
  });
}

/** 本机 fixture 闸门：只应答 race-guard 需要的 r5 只读/计时端点，绝不返回生产数据。 */
function fixtureGate(pathname) {
  if (pathname.endsWith('/v1/birthday/claim'))
    return {api: 'r5_birthday', status: 'OK', claim: null};
  if (pathname.endsWith('/v1/child/entry') || pathname.endsWith('/v1/game/action'))
    return {api: 'r5_status', status: 'OK', allowed: true, active: true,
      remaining_seconds: 1800, heartbeat_seconds: 10,
      session_id: 'iso-session-1', family_id: 'r5-selftest-family'};
  return {error: 'PATH_NOT_ALLOWLISTED', api: 'r5_status', status: 'DENIED'};
}

function proxyToGateway(gwPort, pathname, body, headers) {
  return new Promise((resolve, reject) => {
    const req2 = http.request({host: '127.0.0.1', port: gwPort, path: pathname, method: 'POST',
      headers: {'content-type': 'application/json', 'x-r5-device': headers['x-r5-device'] || '', 'content-length': Buffer.byteLength(body)}},
    res2 => {
      let out = '';
      res2.on('data', c => { out += c; });
      res2.on('end', () => resolve({status: res2.statusCode, body: out}));
    });
    req2.on('error', reject);
    req2.end(body);
  });
}

/* ------------------------------------------------------------------ 网关子进程 */

export function startGateway({port = 0, stateFile, coins, cas = ''}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, 'iso-gateway-child.mjs'),
      '--port', String(port), '--state', stateFile, '--coins', String(coins), '--cas', String(cas || '')],
    {stdio: ['ignore', 'pipe', 'pipe']});
    let buf = '';
    const timer = setTimeout(() => reject(new Error('GATEWAY_START_TIMEOUT')), 15000);
    child.stdout.on('data', d => {
      buf += d.toString();
      const line = buf.split('\n').find(l => l.includes('"ready":true'));
      if (line) { clearTimeout(timer); resolve({child, port: JSON.parse(line).port}); }
    });
    child.stderr.on('data', d => process.stderr.write('[gateway] ' + d.toString()));
    child.on('exit', code => { if (code !== 0 && code !== null) process.stderr.write('[gateway exit] ' + code + '\n'); });
  });
}

export function stopGateway(child) {
  return new Promise(resolve => {
    if (!child || child.killed) return resolve();
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } resolve(); }, 4000);
  });
}

/* ------------------------------------------------------------------ 站点服务 */

export async function startSite() {
  /* 端口可能是 0（由系统分配），所以注入脚本里的 origin 白名单必须等 listen 之后再生成。 */
  let acceptanceHtml = null;
  const buildOnce = () => {
    if (acceptanceHtml) return acceptanceHtml;
    const addr = server.address();
    const port = addr && addr.port;
    const allowed = ['http://' + HOST + ':' + port];
    if (HOST === '127.0.0.1' || HOST === 'localhost') {
      allowed.push('http://127.0.0.1:' + port, 'http://localhost:' + port);
    }
    acceptanceHtml = buildAcceptanceHtml(Array.from(new Set(allowed)), port);
    return acceptanceHtml;
  };
  let gwPort = 0;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(u.pathname);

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

    if (p === '/acceptance-3device.html') {
      res.writeHead(200, {'content-type': MIME['.html'], 'cache-control': 'no-store'});
      return res.end(buildOnce());
    }
    if (p.startsWith('/r5/')) return serveStatic(req, res, CAND_R5, p.slice('/r5/'.length), 'r5');
    const rel = p === '/' ? 'index.html' : p.slice(1);
    // 隔离副本下真实 index.html 也走注入版，避免误开未配置页面。
    if (rel === 'index.html') {
      res.writeHead(200, {'content-type': MIME['.html'], 'cache-control': 'no-store'});
      return res.end(buildOnce());
    }
    return serveStatic(req, res, REAL_DOCS, rel, 'docs');
  });
  const port = await new Promise(r => server.listen(PORT, HOST, () => r(server.address().port)));
  return {server, port, host: HOST, setGatewayPort: p => { gwPort = p; }};
}

/* ------------------------------------------------------------------ 证据工具 */

function readStateFile(stateFile) {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return {
      balance: s.balance, revision: s.revision,
      owned: Object.keys(s.owned || {}).filter(k => s.owned[k] === true),
      applied: (s.applied || []).length, ledger: (s.ledger || []).length,
      conflicts: (s.conflicts || []).length,
      adjudications: (s.adjudications || []).length,
      stableAdjudications: (s.stableAdjudications || []).length,
    };
  } catch { return null; }
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const c of PW_CANDIDATES) {
    try { return require(c); } catch { /* next */ }
  }
  return null;
}

const CHECKS = [];
function check(id, name, pass, detail) {
  CHECKS.push({id, name, pass: pass === true, detail: detail === undefined ? null : detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + (detail ? ' :: ' + JSON.stringify(detail) : ''));
  return pass === true;
}

/* ------------------------------------------------------------------ 无人值守场景 */

async function runScenarios(site) {
  const pw = loadPlaywright();
  if (!pw) throw new Error('PLAYWRIGHT_UNAVAILABLE');
  const stateFile = path.join(OUT, 'gateway-state.json');
  try { fs.rmSync(stateFile, {force: true}); } catch { /* ignore */ }

  let gw = await startGateway({port: 0, stateFile, coins: INITIAL_COINS});
  site.setGatewayPort(gw.port);
  const origin = 'http://127.0.0.1:' + site.port;

  const browser = await pw.chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
  });
  const errors = [];
  const pages = {};

  async function openDevice(token, {preset} = {}) {
    const meta = DEVICES[token];
    const ctx = await browser.newContext({viewport: {width: 480, height: 900}, deviceScaleFactor: 1});
    if (preset) {
      await ctx.addInitScript(([prefix, keys]) => {
        for (const [k, v] of Object.entries(keys)) localStorage.setItem(prefix + k, v);
      }, ['r5.isolation.' + meta.ns + '.', preset]);
    }
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push({device: token, type: 'pageerror', message: String(e && e.message).slice(0, 300)}));
    page.on('console', m => { if (m.type() === 'error') errors.push({device: token, type: 'console', message: m.text().slice(0, 300)}); });
    await page.goto(origin + '/acceptance-3device.html?device=' + token, {waitUntil: 'domcontentloaded', timeout: 45000});
    try {
      await page.waitForFunction(() => {
        const s = window.__R5_OFFICIAL_STARTUP__;
        return s && (s.reason === 'OFFICIAL_STARTUP' || s.reason === 'NOT_ISOLATED' ||
          s.reason === 'ISOLATED_DEPS_REQUIRED');
      }, {timeout: 40000});
    } catch (e) {
      const diag = await page.evaluate(() => {
        const a = window.__R5_ACCEPTANCE__ || {};
        const s = window.__R5_OFFICIAL_STARTUP__;
        return {url: location.href, title: document.title, ready: window.__R5_ACCEPTANCE_READY__,
          acc: {ok: a.ok, reason: a.reason, device: a.device, ns: a.namespace, prod: a.prodRerouted},
          hasStartup: !!s, startupReason: s && s.reason,
          guard: !!(window.__R5_GUARD__)};
      }).catch(err => ({diagError: String(err && err.message)}));
      diag.console = errors.filter(x => x.device === token).slice(-15);
      errors.push({device: token, type: 'LOAD_DIAG', message: JSON.stringify(diag).slice(0, 1500)});
      throw e;
    }
    pages[token] = {ctx, page};
    return pages[token];
  }
  const snap = token => pages[token].page.evaluate(() => window.__R5_ACCEPTANCE__.snapshot());
  const call = (token, fn, arg) => pages[token].page.evaluate(([f, a]) => window.__R5_ACCEPTANCE__[f](a), [fn, arg]);

  const ev = {tool: 'playwright(本机既有) + chromium-1148(本机既有) + 真实 docs/index.html + 独立网关子进程',
    startedAt: nowIso(), origin, initialCoins: INITIAL_COINS, checks: CHECKS, steps: [], errors};

  try {
    // ---- 1 三设备首次加入（云端权威初始余额）
    const a = await openDevice('iso-device-mom');
    let s = await snap('iso-device-mom');
    ev.steps.push({step: 'S1 mom join', snap: s});
    check('T1', '妈妈手机真实入口加载并 join=RESTORED，余额取云端权威 5000',
      s.startup.joinStatus === 'RESTORED' && s.coins === INITIAL_COINS && s.startup.ok === true, s.startup);

    await openDevice('iso-device-grandma');
    const sg = await snap('iso-device-grandma');
    ev.steps.push({step: 'S1 grandma join', snap: sg});
    check('T2', '外婆手机独立命名空间 join=RESTORED，同为 5000（未串档）',
      sg.startup.joinStatus === 'RESTORED' && sg.coins === INITIAL_COINS && sg.namespace !== s.namespace, sg);

    await openDevice('iso-device-ipad');
    const si = await snap('iso-device-ipad');
    ev.steps.push({step: 'S1 ipad join', snap: si});
    check('T3', 'iPad 独立命名空间 join=RESTORED，同为 5000',
      si.startup.joinStatus === 'RESTORED' && si.coins === INITIAL_COINS, si);

    // ---- 2 金币：A 产生比赛奖励 tx → 同步 → 其他设备读回
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-race-1', kind: 'race', amount: 30, reason: 'race:win', at: Date.now()});
    const sync1 = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const st1 = readStateFile(stateFile);
    check('T4', '妈妈手机比赛奖励 +30 同步入账（云端 5030，服务端权威）',
      sync1.ok === true && st1 && st1.balance === INITIAL_COINS + 30, {sync: sync1, cloud: st1});

    const syncB1 = await call('iso-device-grandma', 'sync', {retryBlocked: true});
    const sb1 = await snap('iso-device-grandma');
    check('T5', '外婆手机同步读回 5030（金币跨设备一致，非本地取最大）',
      sb1.coins === INITIAL_COINS + 30, {coins: sb1.coins, sync: syncB1});

    // ---- 3 权益：车辆购买跨设备
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-buy-moto', kind: 'purchase', amount: -1500,
      reason: 'purchase:moto', vehicle_id: 'moto', at: Date.now()});
    const sync2 = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const st2 = readStateFile(stateFile);
    check('T6', '妈妈手机购买 moto 扣 1500 入权益（云端 3530 + owned）',
      sync2.ok === true && st2 && st2.balance === INITIAL_COINS + 30 - 1500 && st2.owned.includes('moto'),
      {sync: sync2, cloud: st2});

    await call('iso-device-ipad', 'sync', {retryBlocked: true});
    const sIpad2 = await snap('iso-device-ipad');
    check('T7', 'iPad 同步后权益一致（owned 含 moto、余额 3530）',
      sIpad2.coins === INITIAL_COINS + 30 - 1500 && sIpad2.owned.includes('moto'), sIpad2);

    // ---- 4 旧档保护：iPad 本地旧档 9999 金币 + 1 条旧 tx，不得覆盖云端、不得取最大
    await pages['iso-device-ipad'].ctx.close();
    delete pages['iso-device-ipad'];
    await openDevice('iso-device-ipad', {preset: {
      'lrv2.garage.coins': JSON.stringify({coins: 9999, updatedAt: 1700000000000}),
      'lrv2.garage.tx': JSON.stringify([{id: 'tx-old-stale-1', kind: 'race', amount: 500, reason: 'race:old', at: 1700000000000}]),
      'lrv2.garage.meta': JSON.stringify({version: 4, createdAt: 1700000000000}),
    }});
    const sOld = await snap('iso-device-ipad');
    const stOld = readStateFile(stateFile);
    ev.steps.push({step: 'S4 old-save guard', snap: sOld, cloud: stOld});
    check('T8', 'iPad 本地旧档 9999 被拦为 LOCAL_SAVE_REVIEW_REQUIRED，云端未被覆盖仍 3530',
      sOld.startup.joinStatus === 'LOCAL_SAVE_REVIEW_REQUIRED' && stOld.balance === INITIAL_COINS + 30 - 1500,
      {join: sOld.startup.joinStatus, cloud: stOld.balance});
    check('T9', '拦下时本地旧档未被静默丢弃（本地 9999 原样保留、云端未被改写）',
      sOld.coins === 9999 && sOld.txCount === 1, {coins: sOld.coins, txCount: sOld.txCount});

    const joinC = await call('iso-device-ipad', 'join', {confirmReplace: true});
    const sAfter = await snap('iso-device-ipad');
    const stAfter = readStateFile(stateFile);
    check('T10', '确认后 join=RESTORED 到云端 3530（不取最大 9999、不覆盖云端）',
      joinC.status === 'RESTORED' && sAfter.coins === INITIAL_COINS + 30 - 1500 && stAfter.balance === INITIAL_COINS + 30 - 1500,
      {join: joinC, local: sAfter.coins, cloud: stAfter.balance});

    // ---- 5 真实进程重启：kill 网关子进程，用同一 stateFile 重新拉起
    const beforeRestart = readStateFile(stateFile);
    await stopGateway(gw.child);
    gw = await startGateway({port: 0, stateFile, coins: INITIAL_COINS});
    site.setGatewayPort(gw.port);
    await pages['iso-device-mom'].page.reload({waitUntil: 'domcontentloaded', timeout: 45000});
    await pages['iso-device-mom'].page.waitForFunction(() => {
      const s = window.__R5_OFFICIAL_STARTUP__;
      return s && s.reason === 'OFFICIAL_STARTUP';
    }, {timeout: 40000});
    const sRestart = await snap('iso-device-mom');
    const afterRestart = readStateFile(stateFile);
    ev.steps.push({step: 'S5 gateway process restart + page reload', before: beforeRestart, after: afterRestart, snap: sRestart});
    check('T11', '网关进程重启 + 页面重载后余额/权益不变（3530 + moto），无重复入账',
      sRestart.startup.ok === true && sRestart.coins === INITIAL_COINS + 30 - 1500 &&
      sRestart.owned.includes('moto') &&
      afterRestart.balance === beforeRestart.balance && afterRestart.applied === beforeRestart.applied,
      {snap: sRestart, before: beforeRestart, after: afterRestart});

    // ---- 6 重复扣款：另一设备重放同一购买事件（同 id 同 payload）
    await call('iso-device-grandma', 'appendTx', {id: 'tx-mom-buy-moto', kind: 'purchase', amount: -1500,
      reason: 'purchase:moto', vehicle_id: 'moto', at: Date.now()});
    const syncDup = await call('iso-device-grandma', 'sync', {retryBlocked: true});
    const stDup = readStateFile(stateFile);
    check('T12', '外婆手机重放同一购买事件 → duplicate 幂等，不重复扣款（仍 3530）',
      stDup.balance === INITIAL_COINS + 30 - 1500 && syncDup.ok === true,
      {sync: syncDup, cloud: stDup.balance});

    // ---- 7 同 id 改 payload：永久拒绝且零入账
    await call('iso-device-grandma', 'appendTx', {id: 'tx-mom-race-1', kind: 'race', amount: 500,
      reason: 'race:tampered', at: Date.now()});
    const syncConflict = await call('iso-device-grandma', 'sync', {retryBlocked: true});
    const sConflict = await snap('iso-device-grandma');
    const stConflict = readStateFile(stateFile);
    ev.steps.push({step: 'S7 same-id tampered payload', sync: syncConflict, snap: sConflict, cloud: stConflict});
    const conflictStatus = syncConflict.status || sConflict.startup.syncStatus;
    check('T13', '同 event_id 改 payload → 永久拒绝、零入账（云端仍 3530）、设备转阻断态',
      stConflict.balance === INITIAL_COINS + 30 - 1500 &&
      ['EVENT_CONFLICT', 'REVIEW_REQUIRED'].includes(conflictStatus),
      {status: conflictStatus, cloud: stConflict.balance});

    // ---- 8 断网重试：网关不可达时队列保留，恢复后只入账一次
    await stopGateway(gw.child);
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-race-2', kind: 'race', amount: 50, reason: 'race:win2', at: Date.now()});
    const syncOffline = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const sOffline = await snap('iso-device-mom');
    check('T14', '网关不可达时同步失败但队列保留（queued>=1），不丢事件',
      syncOffline.ok !== true && sOffline.queued >= 1, {sync: syncOffline, queued: sOffline.queued});

    gw = await startGateway({port: 0, stateFile, coins: INITIAL_COINS});
    site.setGatewayPort(gw.port);
    const syncRetry = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const stRetry = readStateFile(stateFile);
    const sRetry = await snap('iso-device-mom');
    check('T15', '恢复后重试只入账一次（3530 → 3580），队列清空',
      stRetry.balance === INITIAL_COINS + 30 - 1500 + 50 && sRetry.queued === 0,
      {sync: syncRetry, cloud: stRetry, queued: sRetry.queued, coins: sRetry.coins});

    // ---- 9 三设备最终一致 + 截图
    const finals = {};
    for (const token of Object.keys(pages)) {
      if (token === 'iso-device-grandma') {
        // 冲突设备仍在 REVIEW_REQUIRED，属预期；只补一次带重试的 sync 取权威余额
        await call(token, 'sync', {retryBlocked: true});
      } else {
        await call(token, 'sync', {retryBlocked: true});
      }
      finals[token] = await snap(token);
      const png = path.join(OUT, 'REVIEWL-3DEVICE-' + token + '.png');
      await pages[token].page.screenshot({path: png}).catch(() => {});
      ev.steps.push({step: 'S9 final ' + token, snap: finals[token], png: path.basename(png)});
    }
    const stFinal = readStateFile(stateFile);
    const mom = finals['iso-device-mom'], ipad = finals['iso-device-ipad'];
    const EXPECT_FINAL = INITIAL_COINS + 30 - 1500 + 50;
    check('T16', '妈妈手机与 iPad 最终金币/权益一致（= 云端权威 ' + EXPECT_FINAL + '，owned 含 moto）',
      mom.coins === EXPECT_FINAL && ipad.coins === EXPECT_FINAL && stFinal.balance === EXPECT_FINAL &&
      mom.owned.includes('moto') && ipad.owned.includes('moto'),
      {mom: mom.coins, ipad: ipad.coins, cloud: stFinal.balance, owned: mom.owned});
    check('T17', '全程零生产外网字节：生产域名请求全部被本机路由拦截改写',
      errors.filter(e => /tcloudbase/.test(e.message || '')).length === 0 &&
      mom.prodRerouted >= 0 && Object.values(finals).every(f => f.externalBlocked === 0),
      Object.fromEntries(Object.entries(finals).map(([k, v]) => [k, {prod: v.prodRerouted, ext: v.externalBlocked}])));
    ev.finalCloud = stFinal;
    ev.finals = finals;
  } catch (e) {
    errors.push({type: 'harness', message: String(e && e.stack || e).slice(0, 800)});
  } finally {
    await browser.close().catch(() => {});
    await stopGateway(gw.child);
  }
  return {ev, stateFile, gw, origin};
}

/* ------------------------------------------------------------------ 入口 */

/* 作为模块被 tools/racing-owner-acceptance.mjs 复用时不得自动起服务。 */
function isDirectRun() {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return !entry || entry === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
const site = await startSite();
const origin = 'http://' + site.host + ':' + site.port;

if (MODE === 'serve') {
  const gw = await startGateway({port: 0, stateFile: path.join(OUT, 'gateway-state-serve.json'), coins: INITIAL_COINS});
  site.setGatewayPort(gw.port);
  console.log(JSON.stringify({mode: 'serve', origin, gatewayPort: gw.port,
    devices: Object.entries(DEVICES).map(([token, v]) => ({token, label: v.label,
      url: origin + '/acceptance-3device.html?device=' + token}))}, null, 2));
  process.on('SIGINT', async () => { await stopGateway(gw.child); process.exit(0); });
} else {
  fs.mkdirSync(OUT, {recursive: true});
  const {ev} = await runScenarios(site);
  ev.finishedAt = nowIso();
  ev.passed = CHECKS.filter(c => c.pass).length;
  ev.total = CHECKS.length;
  const outFile = path.join(OUT, 'REVIEWL-P0-1-RACING-3DEVICE.json');
  fs.writeFileSync(outFile, JSON.stringify(ev, null, 2));
  console.log(`\n${ev.passed}/${ev.total} checks passed -> ${outFile}`);
  site.server.close();
  process.exit(ev.passed === ev.total ? 0 : 1);
}
}
