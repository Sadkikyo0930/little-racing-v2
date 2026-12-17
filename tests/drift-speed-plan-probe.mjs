#!/usr/bin/env node
/**
 * tests/drift-speed-plan-probe.mjs — 漂移操控方案/速度上限只读基线核验（隔离本机，零外网/零生产）
 *
 * 只读：不修改 docs/ 运行时资源，仅由本机 HTTP 代理 docs/ 并注入既有隔离桩
 * （同 random-track.e2e.mjs 的 __R5_ISOLATED_ORIGIN__/本机 __iso_gate__ 夹具），
 * 用本机既有 Playwright + Chromium 真实渲染并操作游戏：
 *   A) 实际车速：轻松/普通模式、默认车手/速度型车手，在高速/老城赛道实测 HUD 时速（HUD=物理速度×3.6）
 *   B) 手机操控：横屏触摸（844×390, hasTouch）下触控区尺寸/命中、转向拖动、双指“点-放-点+转向”漂移手势
 *   C) 碰撞：全油门不转向撞墙，比较轻松/普通模式的 HUD 时速下降幅度
 * 用法：node tests/drift-speed-plan-probe.mjs [--out=<json>]
 * 依赖：本机既有 Playwright + Chromium（不安装软件）；缺失则明确 SKIP（退出码 2）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
  '<script>',
  '(function(){',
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
  '})();',
  '</script>',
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
function readBody(req) {
  return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); });
}
function startServer(log) {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname.startsWith('/__iso_gate__/')) {
          const raw = await readBody(req);
          let action = null;
          try { action = JSON.parse(raw || '{}').action || null; } catch { /* keep */ }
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
      } catch (e) {
        res.writeHead(500, {'content-type': 'text/plain'}); res.end('ERR ' + String(e && e.message || e));
      }
    });
    server.listen(0, '127.0.0.1', () => resolve({server, port: server.address().port}));
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const startedAt = new Date().toISOString();
  const pw = loadPlaywright();
  if (!pw || !CHROME) {
    console.log(JSON.stringify({skipped: true, reason: !pw ? 'PLAYWRIGHT_NOT_FOUND' : 'CHROMIUM_NOT_FOUND', started_at: startedAt}));
    process.exitCode = 2; return;
  }
  const checks = [];
  const check = (id, ok, detail) => {
    checks.push({id, ok: !!ok, detail});
    console.log('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + ' — ' + JSON.stringify(detail));
  };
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
    await sleep(120);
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
    await page.goto(base + 'index.html?course=' + course, {waitUntil: 'domcontentloaded', timeout: 120000});
    await page.waitForFunction(() => {
      const b = document.getElementById('playBtn'); const t = document.getElementById('title');
      return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden'));
    }, null, {timeout: 120000});
    await page.locator('.modeBtn[data-mode="' + mode + '"]').click({force: true});
    await clickCenter(page, '#playBtn');
    await page.waitForFunction(() => !document.getElementById('courseSelect').classList.contains('hidden'), null, {timeout: 20000});
    await clickCenter(page, '#courseGrid .course[data-id="' + course + '"]');
    await page.waitForFunction(() => {
      const s = document.getElementById('select');
      return !!(s && !s.classList.contains('hidden')) || document.documentElement.classList.contains('in-race');
    }, null, {timeout: 30000});
    const selVisible = await page.evaluate(() => !document.getElementById('select').classList.contains('hidden'));
    if (selVisible) await page.evaluate(i => { document.querySelectorAll('#charGrid .char')[i].click(); }, driver || 0);
    await waitRace(page);
  };
  const hudSpeed = page => page.evaluate(() => Number(document.getElementById('speedValue').textContent));

  const result = {started_at: startedAt, bundle_sha256: null, speed: {}, mobile: {}, collision: {}, checks, limits: {
    real_device_3: null, real_phone_touch: null, safari: null, audio: null, production_write: 0, merged: false, deployed: false}};

  try {
    // 解析终端速度：HUD km/h = 3.6 * min(s, v_eq)，v_eq 解 24*accel*(.35+.65*(1-v/s)^.8) = .42*cd*v^2/s，s=33*profile.speed*stats.speed
    const terminalKph = (profile, ss, as_) => {
      const s = 33 * profile.speed * ss, c = 24 * as_ * profile.accel, d = .42 * profile.coastDrag;
      const f = v => c * (.35 + .65 * Math.pow(Math.max(0, 1 - v / s), .8)) - d * v * v / s;
      if (f(s * .9999) > 0) return s * 3.6;
      let lo = 0, hi = s;
      for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) lo = mid; else hi = mid; }
      return lo * 3.6;
    };
    const DRIVERS = {coqui: [1, 1], vejigante: [1.06, .9], piraguero: [.95, 1.14], garita: [.98, 1.02],
      flamboyan: [1.1, .92], salsero: [1, 1], cafetero: [1.04, .94], marejada: [1.02, 1]};
    const KIDS = {speed: .6, accel: .72, coastDrag: .55}, NORMAL = {speed: 1, accel: 1, coastDrag: 1};
    result.speed_model = {formula: 'HUD km/h = 3.6*|speed|; topSpeed = 33*profile.speed*stats.speed (*offroad .52 * surfaceGrip * shrink .66) + boost',
      current_analytic_kph: Object.fromEntries(Object.entries(DRIVERS).map(([k, [ss, as_]]) =>
        [k, {kids: +terminalKph(KIDS, ss, as_).toFixed(1), normal: +terminalKph(NORMAL, ss, as_).toFixed(1)}]))};
    result.bundle_sha256 = fs.existsSync(path.join(DOCS, 'production-sha256.json'))
      ? (JSON.parse(fs.readFileSync(path.join(DOCS, 'production-sha256.json'), 'utf8'))['assets/index-Cam3Integrated.js'] || null) : null;

    /* A. 实际车速（HUD 由物理速度×3.6 直接得出） */
    const speedCases = [
      {key: 'normal_expreso_coqui', mode: 'normal', course: 'expreso', driver: 0},
      {key: 'normal_expreso_flamboyan', mode: 'normal', course: 'expreso', driver: 4},
      {key: 'kids_expreso_coqui', mode: 'kids', course: 'expreso', driver: 0},
      {key: 'normal_viejo_coqui', mode: 'normal', course: 'viejo', driver: 0},
      {key: 'kids_viejo_coqui', mode: 'kids', course: 'viejo', driver: 0},
    ];
    for (const c of speedCases) {
      const ctx = await makeCtx({viewport: {width: 900, height: 600}});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, c);
      await page.keyboard.down('ArrowUp');
      await page.waitForFunction(() => Number(document.getElementById('speedValue').textContent) >= 5, null, {timeout: 45000});
      const t0 = Date.now();
      const series = [];
      let max = 0, maxAt = 0, resultsSeen = false;
      for (let i = 0; i < 110; i++) {
        await sleep(100);
        const d = await page.evaluate(() => ({v: Number(document.getElementById('speedValue').textContent),
          res: !document.getElementById('results').classList.contains('hidden')}));
        series.push(d.v);
        if (d.v > max) { max = d.v; maxAt = Date.now() - t0; }
        if (d.res) { resultsSeen = true; break; }
      }
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      // steady plateau = 长直道后段平台：取最大值前连续平台（达到最大值的采样数/末段）
      const plateauCount = series.slice(-30).filter(v => v >= max - 1 && v <= max).length;
      result.speed[c.key] = {mode: c.mode, course: c.course, driver: c.driver, max_hud_kmh: max, maxAtMs: maxAt,
        samples: series.length, plateauSamples: plateauCount, series_500ms: series.filter((_, i) => i % 5 === 0), pageErrors: errs};
    }
    const sp = result.speed;
    check('A1 普通模式高速默认车手实速平台 105–106 km/h（非仅显示：HUD=物理速度×3.6）',
      sp.normal_expreso_coqui.max_hud_kmh >= 104 && sp.normal_expreso_coqui.max_hud_kmh <= 107, sp.normal_expreso_coqui.max_hud_kmh);
    check('A2 轻松模式高速默认车手实速平台 = 71 km/h（19.8 m/s 硬上限）',
      sp.kids_expreso_coqui.max_hud_kmh >= 70 && sp.kids_expreso_coqui.max_hud_kmh <= 72, sp.kids_expreso_coqui.max_hud_kmh);
    check('A3 速度型车手（火焰小橙 speed×1.1）实跑无错误且峰值 ≥ 95 km/h（不转向时受车流/护栏截断，终端值见解析表）',
      sp.normal_expreso_flamboyan.max_hud_kmh >= 95 && sp.normal_expreso_flamboyan.pageErrors.length === 0,
      {max: sp.normal_expreso_flamboyan.max_hud_kmh, errors: sp.normal_expreso_flamboyan.pageErrors.length});
    check('A4 老城赛道双模式均可实际驱动（有速度采样、无页面错误）',
      sp.normal_viejo_coqui.max_hud_kmh >= 60 && sp.kids_viejo_coqui.max_hud_kmh >= 50 &&
      sp.normal_viejo_coqui.pageErrors.length === 0 && sp.kids_viejo_coqui.pageErrors.length === 0,
      {normal: sp.normal_viejo_coqui.max_hud_kmh, kids: sp.kids_viejo_coqui.max_hud_kmh});

    /* B. 手机操控（横屏触摸） */
    {
      const ctx = await makeCtx({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 3});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, {mode: 'kids', course: 'viejo'});
      const cdp = await ctx.newCDPSession(page);
      const info = await page.evaluate(() => {
        const r = id => {
          const e = document.getElementById(id); if (!e) return null;
          const b = e.getBoundingClientRect(); const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
          const top = document.elementFromPoint(cx, cy);
          return {x: +b.x.toFixed(1), y: +b.y.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1),
            cx: +cx.toFixed(1), cy: +cy.toFixed(1), hidden: e.classList.contains('hidden'), hitId: top && top.id};
        };
        return {htmlClass: document.documentElement.className, viewport: [innerWidth, innerHeight],
          touch: r('touch'), steerPad: r('steerPad'), btnGas: r('btnGas'), btnBrake: r('btnBrake'), btnItem: r('btnItem'), btnReset: r('btnReset')};
      });
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints: pts.map(p => ({x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1}))});
      const gas = {x: info.btnGas.cx, y: info.btnGas.cy, id: 1};
      const pad = {x: info.steerPad.cx, y: info.steerPad.cy, id: 2};
      const state = () => page.evaluate(() => ({
        sp: Number(document.getElementById('speedValue').textContent),
        gasCls: document.getElementById('btnGas').className,
        padWrapCls: document.getElementById('steerPad').parentElement.className,
        knob: document.getElementById('steerKnob').style.transform,
      }));
      // 1) 按住油门
      await touch('touchStart', [gas]);
      await sleep(250);
      const gasDown = await state();
      let moved = false, accelSeries = [];
      for (let i = 0; i < 130; i++) {
        await sleep(100);
        const s = await state();
        if (s.sp >= 5) { moved = true; }
        if (moved) accelSeries.push(s.sp);
        if (accelSeries.length >= 16) break;
      }
      // 2) 双指：油门保持 + 方向拖动
      await touch('touchStart', [gas, {...pad}]);
      await touch('touchMove', [gas, {...pad, x: pad.x + 50}]);
      await sleep(500);
      const steerRight = await state();
      await touch('touchMove', [gas, {...pad, x: pad.x - 50}]);
      await sleep(500);
      const steerLeft = await state();
      await touch('touchEnd', []);
      await sleep(250);
      // 3) 漂移手势：短按油门(>90ms)释放→400ms 内再按(进入 armed)→转向>0.22 → drift；松手结束
      await touch('touchStart', [gas]); await sleep(180); await touch('touchEnd', []);
      await sleep(120);
      await touch('touchStart', [gas]); await sleep(120);
      const armed = await state();
      await touch('touchStart', [gas, {...pad}]);
      await touch('touchMove', [gas, {...pad, x: pad.x + 45}]);
      await sleep(480);
      const drifting = await state();
      await sleep(1000);
      const charging = await state();
      await touch('touchEnd', []);
      await sleep(180);
      const released = await state();
      const postRelease = [];
      for (let i = 0; i < 12; i++) { await sleep(100); postRelease.push((await state()).sp); }
      await ctx.close();
      result.mobile = {info, gasDown, moved, accelSeries, steerRight, steerLeft, armed, drifting, charging, released,
        postRelease, pageErrors: errs};
      check('B1 横屏触摸 HUD 触控区可见且命中正确（油门/刹车/道具/重置/转向盘）',
        info.touch && !info.touch.hidden && ['btnGas', 'btnBrake', 'btnItem', 'btnReset', 'steerPad']
          .every(k => info[k] && info[k].hidden === false && info[k].hitId === k),
        {gas: info.btnGas && [info.btnGas.w, info.btnGas.h], brake: info.btnBrake && [info.btnBrake.w, info.btnBrake.h],
          item: info.btnItem && [info.btnItem.w, info.btnItem.h], reset: info.btnReset && [info.btnReset.w, info.btnReset.h],
          steerPad: info.steerPad && [info.steerPad.w, info.steerPad.h]});
      check('B2 单指按住油门可实际起步加速（HUD 速度随时间上升）',
        moved && /on/.test(gasDown.gasCls) && Math.max(...accelSeries) >= 20,
        {gasDownCls: gasDown.gasCls, max: Math.max(...accelSeries), series: accelSeries});
      check('B3 双指同时：油门保持 + 拖动转向（旋钮左右偏移且 steering 生效）',
        /steering/.test(steerRight.padWrapCls) && /steering/.test(steerLeft.padWrapCls) &&
        /translateX\((?!-?0(?:px|\.))/.test(steerRight.knob) && /translateX\(-/.test(steerLeft.knob),
        {right: {knob: steerRight.knob, cls: steerRight.padWrapCls}, left: {knob: steerLeft.knob, cls: steerLeft.padWrapCls}});
      check('B4 现有点-放-点+转向手势可触发漂移（armed → drift → 松手结束）',
        /armed/.test(armed.gasCls) && /drift/.test(drifting.gasCls) && /drift/.test(charging.gasCls) &&
        !/drift/.test(released.gasCls),
        {armed: armed.gasCls, drifting: drifting.gasCls, charging: charging.gasCls, released: released.gasCls, post: postRelease});
    }

    /* C. 碰撞：全油门不转向撞墙，轻松 vs 普通 时速下降 */
    for (const mode of ['kids', 'normal']) {
      const ctx = await makeCtx({viewport: {width: 900, height: 600}});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 200)));
      await prepRace(page, {mode, course: 'viejo', driver: 0});
      await page.keyboard.down('ArrowUp');
      const series = [], toasts = [];
      for (let i = 0; i < 145; i++) {
        await sleep(100);
        const d = await page.evaluate(() => ({v: Number(document.getElementById('speedValue').textContent),
          toast: (document.getElementById('toast') || {}).innerText || ''}));
        series.push(d.v);
        if (d.toast && !toasts.includes(d.toast)) toasts.push(d.toast.slice(0, 30));
      }
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      let max = 0, drop = null;
      for (let i = 0; i < series.length; i++) {
        if (series[i] > max) max = series[i];
        if (max >= 30 && series[i] < max) {
          const d = max - series[i];
          if (!drop || d > drop.delta) drop = {atMs: i * 100, from: max, to: series[i], delta: d};
        }
      }
      result.collision[mode] = {series_500ms: series.filter((_, i) => i % 5 === 0), max, drop, toasts, pageErrors: errs};
    }
    const ck = result.collision;
    check('C1 全油门不转向撞墙：两模式均出现明显减速（碰撞生效）',
      ck.kids.drop && ck.normal.drop && ck.kids.drop.delta >= 20 && ck.normal.drop.delta >= 30,
      {kids: ck.kids.drop, normal: ck.normal.drop});
    check('C2 轻松模式撞墙减速幅度小于普通模式（wallScrub .35 vs 1 / wallBounce .15 vs 1）',
      ck.kids.drop && ck.normal.drop && ck.kids.drop.delta < ck.normal.drop.delta,
      {kidsDelta: ck.kids.drop && ck.kids.drop.delta, normalDelta: ck.normal.drop && ck.normal.drop.delta});

    result.external_aborted = external.slice();
    result.gate_requests = log.length;
    result.gate_actions = [...new Set(log.map(x => x.action).filter(Boolean))];
    result.finished_at = new Date().toISOString();
    result.ok = checks.every(c => c.ok);
    console.log('SUMMARY ' + JSON.stringify({ok: result.ok, passed: checks.filter(c => c.ok).length, total: checks.length,
      bundle: result.bundle_sha256}));
  } finally {
    await browser.close();
    server.close();
  }
  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), {recursive: true});
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    console.log('WROTE ' + OUT);
  }
  process.exitCode = result.ok ? 0 : 1;
}
main().catch(e => { console.error('FATAL', e); process.exitCode = 1; });
