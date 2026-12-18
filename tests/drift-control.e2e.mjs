#!/usr/bin/env node
/**
 * tests/drift-control.e2e.mjs — 漂移操控与 112/180 实际限速隔离 e2e（指令 7798801145 第③项）
 *
 * 隔离：本机 HTTP 托管真实 docs/，仅注入既有隔离桩（__R5_ISOLATED_ORIGIN__/本机 __iso_gate__），
 * 所有非本机请求被路由拦截计数（零外网/零生产写入）。真实 Chromium 1148 + 本机既有 Playwright。
 *
 * 覆盖：
 *   S 静态：bundle/css/清单一致；简单=旧普通速度档+112 硬上限、普通=1.6/1.15/.42+180 硬上限；
 *           漂移分层（简单浅侧滑单档、普通三档）、撞墙取消未释放小喷、独立漂移按钮与旧手势保留。
 *   A 实际车速（真实浏览器 HUD，HUD=物理速度×3.6）：普通 180 封顶（默认/速度车手）；简单默认≈106、速度车手≈110 且≤112；老城/沙滩无页面错误。
 *   B 手机横屏触摸（844×390, hasTouch）：#btnDrift ≥88px 命中/不遮挡；显式按钮按住+转向→漂移蓄力→松手小喷
 *     （boostBar 蓄力态与释放后加速可观测）；旧点-放-点+转向手势仍可触发。
 *   C 漂移撞墙：满舵撞墙后不结算未释放小喷（无 boost 速度跃升）。
 * 用法：node tests/drift-control.e2e.mjs [--out=<json>]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const PREFIX = '/little-racing-v2/';
const outArg = process.argv.find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : null;
const CHROME_CANDIDATES = [
  process.env.RACING_CHROME,
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe',
].filter(Boolean);
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE,
  'C:/Users/Administrator/WorkBuddy/2026-11-13-09-09-50/ae86/e2e/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  path.join(ROOT, 'node_modules/playwright'),
].filter(Boolean);
function loadPlaywright() {
  for (const c of PW_CANDIDATES) {
    try { return createRequire(path.join(c, 'noop.js'))('playwright'); } catch { /* next */ }
  }
  return null;
}
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p));
const sha256 = p => crypto.createHash('sha256').update(fs.readFileSync(p).toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff',
};
const SESSION_HEX = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const CLOUD_SAVE = JSON.stringify({family_id: 'r5-selftest-family', coins_balance: 0, revision: 1, owned: {}, current_vehicle: 'red',
  coin_rewards: [], claims: [], story: {}, study: {}, achievements: {}, reward_ledger: {}, chapter1_state: 'idle', chapter2_state: 'idle',
  items: {}, fragments: {}});
function fixtureGate(p) {
  if (p.endsWith('/v1/birthday/claim')) return '{"api":"r5_birthday","status":"OK","claim":null}';
  if (p.endsWith('/v1/child/entry') || p.endsWith('/v1/game/action'))
    return '{"api":"r5_status","status":"OK","allowed":true,"active":true,"remaining_seconds":1800,"heartbeat_seconds":30,"session_id":"' +
      SESSION_HEX + '","family_id":"r5-selftest-family"}';
  if (p.endsWith('/v1/racing/save/get')) return '{"api":"r5_racing_save","status":"OK","save":' + CLOUD_SAVE + '}';
  if (p.endsWith('/v1/racing/save/sync'))
    return '{"api":"r5_racing_save","status":"APPLIED","save":' + CLOUD_SAVE +
      ',"revision":1,"applied_events":[],"duplicate_events":[],"rejected_events":[],"warnings":[]}';
  return '{"error":"PATH_NOT_ALLOWLISTED","api":"r5_status","status":"DENIED"}';
}
const INJECT = [
  '<script>', '(function(){',
  '  var DEV="iso-device-mom"; var BASE=location.origin+"/__iso_gate__";',
  '  window.__R5_PREVIEW_NAMESPACE__="mom-phone-01";',
  '  window.__R5_ISOLATED_ORIGIN__=true;',
  '  window.__R5_TEST_BASE_URL__=BASE;',
  '  window.__R5_ALLOWED_TEST_BASES__=[BASE];',
  '  window.__R5_TEST_DEVICE__=DEV;',
  '  window.__R5P__={prodRerouted:0,externalBlocked:[],localRequests:0,actions:[]};',
  '  try{localStorage.setItem("r5_device",DEV);}catch(e){}',
  '  try{sessionStorage.setItem("r5.grant",JSON.stringify({device:DEV,at:Date.now(),exp:Date.now()+3600000,isolated:true}));}catch(e){}',
  '  var origFetch=window.fetch.bind(window);',
  '  window.fetch=function(input,init){',
  '    var url=typeof input==="string"?input:(input&&input.url)||"";',
  '    var u; try{u=new URL(url,location.href);}catch(e){return Promise.reject(new TypeError("BAD_URL"));}',
  '    if(u.origin===location.origin){window.__R5P__.localRequests++;return origFetch(u.href,init);}',
  '    if(/(^|\\.)tcloudbase\\.com$/i.test(u.hostname)){window.__R5P__.prodRerouted++;return origFetch(location.origin+"/__iso_gate__"+u.pathname,init);}',
  '    window.__R5P__.externalBlocked.push(u.hostname);return Promise.reject(new TypeError("ISOLATION_EXTERNAL_BLOCKED"));',
  '  };',
  '})();', '</script>',
].join('\n');
let idxCache = null;
function servedIndex() {
  if (idxCache) return idxCache;
  const src = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
  const marker = '<script type="module" data-r5-original=';
  const i = src.indexOf(marker);
  if (i < 0) throw new Error('docs/index.html missing module entry marker');
  idxCache = src.slice(0, i) + INJECT + '\n' + src.slice(i);
  return idxCache;
}
function readBody(req) { return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); }); }
function startServer(log) {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname.startsWith('/__iso_gate__/')) {
          const raw = await readBody(req);
          let action = null; try { action = JSON.parse(raw || '{}').action || null; } catch { /* keep */ }
          log.push({path: u.pathname, action});
          res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
          res.end(fixtureGate(u.pathname)); return;
        }
        if (!u.pathname.startsWith(PREFIX)) { res.writeHead(404); res.end('NOT_FOUND'); return; }
        let rel = u.pathname.slice(PREFIX.length) || 'index.html';
        if (rel === 'index.html') {
          const b = Buffer.from(servedIndex(), 'utf8');
          res.writeHead(200, {'content-type': MIME['.html'], 'content-length': b.length, 'cache-control': 'no-store'});
          res.end(b); return;
        }
        const full = path.resolve(path.join(DOCS, rel));
        if (!full.startsWith(path.resolve(DOCS) + path.sep)) { res.writeHead(403); res.end('FORBIDDEN'); return; }
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); res.end('NOT_FOUND'); return; }
        const b = fs.readFileSync(full);
        res.writeHead(200, {'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream',
          'content-length': b.length, 'cache-control': 'no-store'});
        res.end(b);
      } catch (e) { res.writeHead(500, {'content-type': 'text/plain'}); res.end('ERR ' + String(e && e.message || e)); }
    });
    server.listen(0, '127.0.0.1', () => resolve({server, port: server.address().port}));
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const startedAt = new Date().toISOString();
  const checks = [];
  const check = (id, ok, detail) => {
    checks.push({id, ok: !!ok, detail});
    console.log('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + ' — ' + JSON.stringify(detail));
  };
  const bundlePath = path.join(DOCS, 'assets/index-Cam3Integrated.js');
  const cssPath = path.join(DOCS, 'assets/index-kD1WGGM6.css');
  const bundle = fs.readFileSync(bundlePath, 'utf8');
  const css = fs.readFileSync(cssPath, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'production-sha256.json'), 'utf8'));
  const bundleSha = sha256(bundlePath), cssSha = sha256(cssPath), indexSha = sha256(path.join(DOCS, 'index.html'));

  /* ---------------- S 静态契约 ---------------- */
  // 注：main 基线 manifest 中 index.html 记录为历史值（本候选未改 index.html，保持原文件）
  const INDEX_BASELINE_SHA = 'f58f9b49d61fdcdf3d87d2c8b4e135e5d477cc9d24c818827596ec6985f20dad';
  check('S1 运行时清单一致：候选改动的 bundle/css 实际 LF 哈希已登记；index.html 未改动（保持 main 基线）',
    manifest['assets/index-Cam3Integrated.js'] === bundleSha && manifest['assets/index-kD1WGGM6.css'] === cssSha &&
    indexSha === INDEX_BASELINE_SHA, {bundleSha, cssSha, indexSha, manifestIndex: manifest['index.html']});
  const kidsSeg = 'kids:{id:`kids`,label:`轻松模式`,subtitle:`速度更慢，更容易转弯`,default:!0,speed:1,accel:1,brake:.9,rollResist:.5,coastDrag:1,yawRate:.82,steerSmoothLambda:9,autoCenter:.6,gripLateral:1.12,turnAutoBrake:.18,boostScale:.6,wallBounce:.15,wallScrub:.35,stuckThreshold:1,respawnSpeed:10,topKph:112,driftGrip:3.4,driftTiers:[.9],driftPower:[7.5],driftTime:[.6],counterSteerTime:.12}';
  const normalSeg = 'normal:{id:`normal`,label:`普通模式`,subtitle:`速度更快，更有挑战`,default:!1,speed:1.6,accel:1.15,brake:1,rollResist:1,coastDrag:.42,yawRate:1,steerSmoothLambda:30,autoCenter:0,gripLateral:1,turnAutoBrake:0,boostScale:1,wallBounce:1,wallScrub:1,stuckThreshold:1.4,respawnSpeed:8,topKph:180,driftGrip:2.4,driftTiers:[1.15,2.3,3.6],driftPower:[7.5,11,15],driftTime:[.85,1.35,1.9],counterSteerTime:.16}';
  check('S2 模式档位：简单=旧普通速度档(speed1/accel1/coastDrag1)+112上限+保留轻松辅助/浅侧滑单档(.9s,7.5/.6)；普通=1.6/1.15/.42+180上限+三档',
    bundle.includes(kidsSeg) && bundle.includes(normalSeg), {kids: bundle.includes(kidsSeg), normal: bundle.includes(normalSeg)});
  check('S3 实际物理上限：物理限速在同一 clamp 夹持 112/180（含所有小喷叠加后的最终速度）；topSpeed 保留原加速包络；撞墙取消未释放小喷（_releaseDrift(!0)）；取消路径不结算',
    bundle.includes('this.speed=P.clamp(this.speed,-vu.reverseSpeed,Math.min(s,this.profile.topKph?this.profile.topKph/3.6:1/0))') &&
    bundle.includes('this.boostTime>0&&(e+=this.boostPower),e}') &&
    bundle.includes('this.profile.topKph?Math.min(e,this.profile.topKph/3.6):e}') === false &&
    bundle.includes('this.drifting&&l>.35&&this._releaseDrift(!0),') &&
    bundle.includes('_releaseDrift(cancel){if(!cancel&&this.driftTier>0)') &&
    bundle.includes('(this.profile.driftTiers||vu.miniTurboTiers)') &&
    bundle.includes('(this.profile.driftGrip??vu.driftGrip)'), true);
  check('S4 独立漂移大按钮：触控 HTML #btnDrift + aria，CSS 96px(≥88)，显式按钮状态 OR 旧搓招手势（旧手势代码保留）',
    bundle.includes('id="btnDrift" class="tBtn drift" aria-label="漂移：按住并转向，松开小喷"') &&
    css.includes('#btnDrift{grid-area:1/1;width:96px;height:96px') &&
    bundle.includes('t.drift=!!(this._driftBtnDown||this._drifting&&this._gasDown)') &&
    bundle.includes('this._bindDrift()') && bundle.includes('_armedUntil') && bundle.includes('_bindGas()'), true);

  const result = {started_at: startedAt, bundle_sha256: bundleSha, css_sha256: cssSha, speed: {}, mobile: {}, collision: {},
    limits: {real_device_3: null, real_phone_touch: null, safari: null, audio: null, production_write: 0, merged: false, deployed: false}};

  const pw = loadPlaywright();
  if (!pw || !CHROME) {
    console.log(JSON.stringify({skipped: true, reason: !pw ? 'PLAYWRIGHT_NOT_FOUND' : 'CHROMIUM_NOT_FOUND'}));
    process.exitCode = 2; return;
  }
  const log = [];
  const {server, port} = await startServer(log);
  const origin = 'http://127.0.0.1:' + port;
  const base = origin + PREFIX;
  const browser = await pw.chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});
  const external = [];
  const makeCtx = async (opts = {}) => {
    const ctx = await browser.newContext({viewport: opts.viewport || {width: 900, height: 600}, hasTouch: !!opts.hasTouch,
      isMobile: !!opts.isMobile, deviceScaleFactor: opts.deviceScaleFactor || 1});
    await ctx.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      external.push(u.href); return route.abort('blockedbyclient');
    });
    return ctx;
  };
  const clickCenter = async (page, sel) => {
    const loc = page.locator(sel).first();
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    await sleep(80);
    const box = await loc.boundingBox();
    if (!box) throw new Error('NO_BOX:' + sel);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const waitRace = async page => {
    await page.waitForFunction(() => document.documentElement.classList.contains('in-race') &&
      !document.getElementById('hud').classList.contains('hidden') && document.getElementById('results').classList.contains('hidden'),
      null, {timeout: 60000});
  };
  const prepRace = async (page, {mode, course, driver, mobile}) => {
    if (process.env.DBG) console.log('DBG goto', mode, course);
    await page.goto(base + 'index.html?course=' + course, {waitUntil: 'domcontentloaded', timeout: 120000});
    await page.waitForFunction(() => {
      const b = document.getElementById('playBtn'); const t = document.getElementById('title');
      return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden'));
    }, null, {timeout: 120000});
    if (process.env.DBG) console.log('DBG title ready');
    await page.locator('.modeBtn[data-mode="' + mode + '"]').click({force: true});
    if (process.env.DBG) console.log('DBG mode clicked');
    await clickCenter(page, '#playBtn');
    if (process.env.DBG) console.log('DBG play clicked');
    await page.waitForFunction(() => !document.getElementById('courseSelect').classList.contains('hidden'), null, {timeout: 20000});
    if (process.env.DBG) console.log('DBG select shown');
    await clickCenter(page, '#courseGrid .course[data-id="' + course + '"]');
    await page.waitForFunction(() => {
      const s = document.getElementById('select');
      return !!(s && !s.classList.contains('hidden')) || document.documentElement.classList.contains('in-race');
    }, null, {timeout: 30000});
    if (process.env.DBG) console.log('DBG char clicked');
    const selVisible = await page.evaluate(() => !document.getElementById('select').classList.contains('hidden'));
    if (selVisible) await page.evaluate(i => { document.querySelectorAll('#charGrid .char')[i].click(); }, driver || 0);
    if (process.env.DBG) console.log('DBG waitRace');
    await waitRace(page);
    if (process.env.DBG) console.log('DBG race started');
  };
  const hudSpeed = page => page.evaluate(() => Number(document.getElementById('speedValue').textContent));

  try {
    /* ---------------- A. 实际车速 ---------------- */
    const speedCases = [
      {key: 'normal_expreso_coqui', mode: 'normal', course: 'expreso', driver: 0},
      {key: 'normal_expreso_flamboyan', mode: 'normal', course: 'expreso', driver: 4},
      {key: 'kids_expreso_coqui', mode: 'kids', course: 'expreso', driver: 0},
      {key: 'kids_expreso_flamboyan', mode: 'kids', course: 'expreso', driver: 4},
      {key: 'normal_viejo_coqui', mode: 'normal', course: 'viejo', driver: 0},
      {key: 'normal_beach_coqui', mode: 'normal', course: 'beach', driver: 0},
    ];
    const speedCasesRun = process.env.SKIP_SPEED ? [] : (process.env.ONLY_FIRST ? speedCases.slice(0, 1) : speedCases);
    for (const c of speedCasesRun) {
      if (process.env.DBG) console.log('DBG case', c.key);
      const ctx = await makeCtx({viewport: {width: 900, height: 600}});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, c);
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction(() => Number(document.getElementById('speedValue').textContent) >= 5, null, {timeout: 45000});
      const series = [];
      let max = 0, maxAt = 0, resultsSeen = false;
      for (let i = 0; i < 95; i++) {
        await sleep(100);
        const d = await page.evaluate(() => ({v: Number(document.getElementById('speedValue').textContent),
          res: !document.getElementById('results').classList.contains('hidden')}));
        series.push(d.v);
        if (d.v > max) { max = d.v; maxAt = i * 100; }
        if (d.res) { resultsSeen = true; break; }
      }
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      const atOrAbove = t => series.filter(v => v >= t).length;
      result.speed[c.key] = {mode: c.mode, course: c.course, driver: c.driver, max_hud_kmh: max, maxAtMs: maxAt,
        samples: series.length, resultsSeen, series_500ms: series.filter((_, i) => i % 5 === 0), pageErrors: errs};
      result.speed[c.key].n_ge = {t179: atOrAbove(179), t190: atOrAbove(190), t104: atOrAbove(104), t112: atOrAbove(112), t113: atOrAbove(113)};
    }
    if (!process.env.SKIP_SPEED) {
    const sp = result.speed;
    check('A1 普通模式·高速(默认车手)：实际 HUD 达到 180 km/h 上限平台（±1，且持续≥2采样）',
      sp.normal_expreso_coqui.max_hud_kmh >= 179 && sp.normal_expreso_coqui.max_hud_kmh <= 181 && sp.normal_expreso_coqui.n_ge.t179 >= 2,
      {max: sp.normal_expreso_coqui.max_hud_kmh, ge179: sp.normal_expreso_coqui.n_ge.t179, s: sp.normal_expreso_coqui.series_500ms});
    check('A2 普通模式·高速(速度型火焰小橙 speed×1.1)：车手速度属性保留但仍受 180 上限，不超 180',
      sp.normal_expreso_flamboyan.max_hud_kmh >= 179 && sp.normal_expreso_flamboyan.max_hud_kmh <= 181 &&
      sp.normal_expreso_flamboyan.n_ge.t190 === 0, {max: sp.normal_expreso_flamboyan.max_hud_kmh, n: sp.normal_expreso_flamboyan.n_ge});
    check('A3 简单模式·高速(默认车手)：沿用旧普通速度档稳态 ≈106 km/h 且全程不超过 112 上限',
      sp.kids_expreso_coqui.max_hud_kmh >= 104 && sp.kids_expreso_coqui.max_hud_kmh <= 108 && sp.kids_expreso_coqui.n_ge.t113 === 0,
      {max: sp.kids_expreso_coqui.max_hud_kmh, n: sp.kids_expreso_coqui.n_ge});
    check('A4 简单模式·高速(速度型火焰小橙)：稳态 ≈110 km/h 且不超过 112 上限',
      sp.kids_expreso_flamboyan.max_hud_kmh >= 108 && sp.kids_expreso_flamboyan.max_hud_kmh <= 112 &&
      sp.kids_expreso_flamboyan.n_ge.t113 === 0, {max: sp.kids_expreso_flamboyan.max_hud_kmh, n: sp.kids_expreso_flamboyan.n_ge});
    check('A5 普通模式老城/沙滩赛道可正常驱动且无页面错误（无赛道专属低限速；直道长度/弯道由物理与操控决定）',
      sp.normal_viejo_coqui.max_hud_kmh >= 100 && sp.normal_beach_coqui.max_hud_kmh >= 100 &&
      sp.normal_viejo_coqui.pageErrors.length === 0 && sp.normal_beach_coqui.pageErrors.length === 0,
      {viejo: sp.normal_viejo_coqui.max_hud_kmh, beach: sp.normal_beach_coqui.max_hud_kmh, errs: sp.normal_viejo_coqui.pageErrors.length + sp.normal_beach_coqui.pageErrors.length});
    }

    /* ---------------- B. 手机横屏触摸：独立漂移按钮 ---------------- */
    {
      const ctx = await makeCtx({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 3});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      const cdp = await ctx.newCDPSession(page);
      const info = await page.evaluate(() => {
        const r = id => {
          const e = document.getElementById(id); if (!e) return null;
          const b = e.getBoundingClientRect(); const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
          const top = document.elementFromPoint(cx, cy);
          return {x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1),
            cx: +cx.toFixed(1), cy: +cy.toFixed(1), hidden: e.classList.contains('hidden'), hitId: top && top.id,
            cls: e.className};
        };
        const rect = id => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return {l: b.left, t: b.top, r: b.right, b: b.bottom}; };
        const overlap = (a, b) => !!(a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b);
        const d = rect('btnDrift');
        return {viewport: [innerWidth, innerHeight], touchHidden: document.getElementById('touch').classList.contains('hidden'),
          btnDrift: r('btnDrift'), btnGas: r('btnGas'), btnBrake: r('btnBrake'), btnItem: r('btnItem'), btnReset: r('btnReset'),
          steerPad: r('steerPad'), speedo: r('speedo'),
          overlaps: {gas: overlap(d, rect('btnGas')), brake: overlap(d, rect('btnBrake')), item: overlap(d, rect('btnItem')),
            reset: overlap(d, rect('btnReset')), steerPad: overlap(d, rect('steerPad')), speedo: overlap(d, rect('speedo'))},
          inViewport: d && d.l >= 0 && d.t >= 0 && d.r <= innerWidth && d.b <= innerHeight};
      });
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints: pts.map(p => ({x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1}))});
      const snap = () => page.evaluate(() => {
        const bf = document.getElementById('boostFill');
        return {sp: Number(document.getElementById('speedValue').textContent),
          gasCls: document.getElementById('btnGas').className,
          driftCls: document.getElementById('btnDrift').className,
          boostTransform: bf ? bf.style.transform : null, boostBg: bf ? bf.style.background : null,
          hudVisible: !document.getElementById('hud').classList.contains('hidden'),
          resultsVisible: !document.getElementById('results').classList.contains('hidden')};
      });
      const gas = {x: info.btnGas.cx, y: info.btnGas.cy, id: 1};
      const dr = {x: info.btnDrift.cx, y: info.btnDrift.cy, id: 2};
      const pad = {x: info.steerPad.cx, y: info.steerPad.cy, id: 3};
      const parseScale = t => { const m = /scaleX\(([-0-9.]+)\)/.exec(t || ''); return m ? Number(m[1]) : null; };
      // 1) 单指油门加速到 ~30 km/h 起步（等待发车倒计时结束）
      await touch('touchStart', [gas]);
      let s0 = null;
      for (let i = 0; i < 900; i++) {
        await sleep(100);
        s0 = await snap();
        if (s0.sp >= 28) break;
        if (s0.resultsVisible) break;
      }
      const preDrift = s0;
      // 2) 松油门滑行入弯：两指按住「漂移大按钮」+ 方向盘右转入漂，随后反向缓打减小弧线以保持漂移蓄力到简单单档(0.9s)
      await touch('touchEnd', []);
      await sleep(80);
      await touch('touchStart', [dr, {...pad}]);
      await touch('touchMove', [dr, {x: pad.x + 45, y: pad.y, id: pad.id}]);
      await sleep(180);
      await touch('touchMove', [dr, {x: pad.x - 30, y: pad.y, id: pad.id}]);
      await sleep(200);
      const driftingEarly = await snap();
      let maxCharge = 0, driftSnaps = [];
      for (let i = 0; i < 15; i++) {
        await sleep(70);
        const s = await snap();
        driftSnaps.push(s);
        const sc = parseScale(s.boostTransform);
        if (sc != null && sc > maxCharge) maxCharge = sc;
        if (s.resultsVisible) break;
      }
      const charging = driftSnaps[driftSnaps.length - 1];
      const beforeRelease = await snap();
      const chargeBefore = parseScale(beforeRelease.boostTransform) || 0;
      // 3) 松手（松开漂移按钮+方向盘）→ 应结算小喷：boost 条变为 boostTime 指示(≈1)、速度明显跃升且不超 112
      await touch('touchEnd', []);
      const post = [];
      let maxPostSpeed = beforeRelease.sp, sawBoost = false, boostScale = 0;
      for (let i = 0; i < 16; i++) {
        await sleep(60);
        const s = await snap();
        post.push(s);
        if (s.sp > maxPostSpeed) maxPostSpeed = s.sp;
        const sc = parseScale(s.boostTransform);
        if (sc != null && sc >= 0.99) { sawBoost = true; boostScale = Math.max(boostScale, sc); }
      }
      // 5) 旧手势兼容（独立短流程：重开一局，点-放-点+转向）
      await page.reload({waitUntil: 'domcontentloaded', timeout: 120000});
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      const gas2 = await page.evaluate(() => { const b = document.getElementById('btnGas').getBoundingClientRect(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}; });
      const pad2 = await page.evaluate(() => { const b = document.getElementById('steerPad').getBoundingClientRect(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}; });
      const g2 = {...gas, x: gas2.x, y: gas2.y}, p2 = {...pad, x: pad2.x, y: pad2.y};
      await touch('touchStart', [g2]); await sleep(200); await touch('touchEnd', []);
      await sleep(120);
      await touch('touchStart', [g2]); await sleep(140);
      const armed = await snap();
      await touch('touchStart', [g2, {...p2}]);
      await touch('touchMove', [g2, {...p2, x: p2.x + 45}]);
      await sleep(350);
      const oldDrift = await snap();
      await touch('touchEnd', []);
      await sleep(120);
      const released = await snap();
      await ctx.close();
      result.mobile = {info, preDrift, driftingEarly, charging, beforeRelease, chargeBefore, boostScaleSamples: post.map(x => parseScale(x.boostTransform)),
        postSpeeds: post.map(x => x.sp), oldGesture: {armed, oldDrift, released}, pageErrors: errs};
      check('B1 手机横屏 844×390：独立漂移按钮 #btnDrift 可见、≥88px、命中自身、不遮挡其它按钮/方向盘/速度表',
        info.touchHidden === false && info.btnDrift && info.btnDrift.hidden === false &&
        info.btnDrift.w >= 88 && info.btnDrift.h >= 88 && info.btnDrift.hitId === 'btnDrift' && info.inViewport &&
        Object.values(info.overlaps).every(v => v === false),
        {btnDrift: info.btnDrift && [info.btnDrift.w, info.btnDrift.h, info.btnDrift.hitId], overlaps: info.overlaps, inViewport: info.inViewport});
      check('B2 独立漂移按钮：按住+转向进入漂移（按钮 on / 蓄力条上升），保持蓄力后松手结算小喷（加速且≤112）',
        preDrift.sp >= 25 && /on/.test(driftingEarly.driftCls) && maxCharge > 0.05 &&
        /on/.test(beforeRelease.driftCls) && chargeBefore > 0.05 && maxPostSpeed >= beforeRelease.sp + 3 && sawBoost &&
        [preDrift.sp, ...post.map(x => x.sp)].every(v => v <= 112),
        {preSpeed: preDrift.sp, driftEarlyCls: driftingEarly.driftCls, maxCharge: +maxCharge.toFixed(3), chargeBefore: +chargeBefore.toFixed(3),
          beforeSpeed: beforeRelease.sp, sawBoost, maxPostSpeed, scales: result.mobile.boostScaleSamples, p2: errs.length});
      check('B3 旧「点-放-点+转向」搓招手势仍可触发漂移（兼容保留）',
        /armed/.test(armed.gasCls) && /drift/.test(oldDrift.gasCls) && !/drift/.test(released.gasCls),
        {armed: armed.gasCls, oldDrift: oldDrift.gasCls, released: released.gasCls});
    }

    /* ---------------- C. 漂移撞墙：取消未释放小喷 ---------------- */
    {
      const ctx = await makeCtx({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 2});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints: pts.map(p => ({x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1}))});
      const geo = await page.evaluate(() => {
        const c = id => { const b = document.getElementById(id).getBoundingClientRect(); return {x: b.x + b.width / 2, y: b.y + b.height / 2}; };
        const p = document.getElementById('steerPad').getBoundingClientRect();
        return {gas: c('btnGas'), drift: c('btnDrift'), pad: {x: p.x + p.width / 2, y: p.y + p.height / 2}};
      });
      const snap = () => page.evaluate(() => {
        const bf = document.getElementById('boostFill');
        return {sp: Number(document.getElementById('speedValue').textContent), boostT: bf ? bf.style.transform : null,
          driftCls: document.getElementById('btnDrift').className};
      });
      const gas = {...geo.gas, id: 1}, dr = {...geo.drift, id: 2}, pad = {...geo.pad, id: 3};
      await touch('touchStart', [gas]);
      for (let i = 0; i < 900; i++) { await sleep(100); const s = await snap(); if (s.sp >= 28) break; if (!(await page.evaluate(() => document.getElementById('results').classList.contains('hidden')))) break; }
      // 按住漂移 + 满舵右转，持续到撞墙（速度出现明显跌落）
      await touch('touchStart', [gas, dr, {...pad}]);
      await touch('touchMove', [gas, dr, {...pad, x: pad.x + 58}]);
      const series = [];
      let hitIdx = -1, maxBeforeHit = 0;
      for (let i = 0; i < 45; i++) {
        await sleep(80);
        const s = await snap();
        series.push({...s, t: i * 80});
        if (s.sp > maxBeforeHit) maxBeforeHit = s.sp;
        if (s.sp >= 25 && maxBeforeHit - s.sp >= 10) { hitIdx = i; break; }
      }
      // 松开所有手指；若撞墙已取消漂移，则不会再结算小喷（boost 加速事件不应出现）
      const atHit = await snap();
      await touch('touchEnd', []);
      const after = [];
      for (let i = 0; i < 12; i++) { await sleep(70); after.push(await snap()); }
      await ctx.close();
      const maxAfter = Math.max(atHit.sp, ...after.map(x => x.sp));
      const boostFrames = after.filter(x => /scaleX\((0\.99|1)\)/.test(x.boostT || '')).length;
      result.collision = {hitIdx, maxBeforeHit, atHit, maxAfter, boostFrames, series_320ms: series.filter((_, i) => i % 4 === 0), pageErrors: errs};
      check('C1 漂移满舵撞墙：撞击后未结算未释放小喷（无 boost 条满指示、无加速跃升）',
        hitIdx >= 0 && boostFrames === 0 && maxAfter <= atHit.sp + 4 && errs.length === 0,
        {hitIdx, maxBeforeHit, atHitSpeed: atHit.sp, maxAfter, boostFrames, errs: errs.length});
    }

    result.external_aborted = external.slice();
    result.finished_at = new Date().toISOString();
    result.ok = checks.every(c => c.ok);
    const passed = checks.filter(c => c.ok).length;
    console.log(`\n${result.ok ? 'ALL_OK' : 'FAILED'} drift-control-e2e ${passed}/${checks.length}`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), {recursive: true});
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    console.log('WROTE ' + OUT);
  }
  process.exitCode = result.ok ? 0 : 1;
}
main().catch(e => { console.error('FATAL', e && e.stack || e); process.exitCode = 1; });
