#!/usr/bin/env node
/**
 * tests/drift-ground.e2e.mjs — 地面侧滑漂移原型隔离 e2e（指令 7802266394，老板漂移反馈返工）
 *
 * 真实 Chromium + 真实 docs 构建产物（本机 HTTP 托管，路由拦截零外网/零生产写入，不安装软件）。
 * 覆盖：静态契约（速度参数冻结 112/180、无跳跃/无独立漂移按钮/无旧搓手手势）；真实老城赛道左弯
 *   普通模式地面侧滑（蓄力→小喷→收稳→180 上限）；简单模式浅侧滑单档；普通模式反打 S 弯切换；
 *   刹车轻点触发负例（直行轻刹 / 持续刹车+转向 / 低速）；撞墙取消未释放小喷；手机横屏触摸触发；
 *   全程记录真实速度向量/车身朝向夹角/轨迹/离地/竖直速度/退出与小喷，产出 JSON 证据、截图与录屏。
 *
 * 用法：node tests/drift-ground.e2e.mjs [--out=evidence/DRIFT-GROUND-20261217.json] [--media=evidence/drift-ground-20261217]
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
const OUT = path.resolve(outArg ? outArg.slice(6) : 'evidence/DRIFT-GROUND-20261217.json');
const mediaArg = process.argv.find(a => a.startsWith('--media='));
const MEDIA = path.resolve(mediaArg ? mediaArg.slice(8) : 'evidence/drift-ground-20261217');
fs.mkdirSync(MEDIA, {recursive: true});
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

/* ---------- telemetry analysis helpers (independent recompute from raw velocity vector & yaw) ---------- */
function analyze(rec, opts = {}) {
  const rows = rec.map(r => {
    const sinY = Math.sin(r.yaw), cosY = Math.cos(r.yaw);
    const vFwd = r.vel_x * sinY + r.vel_z * cosY;
    const vRight = r.vel_x * cosY - r.vel_z * sinY;
    const slipCalc = Math.atan2(vRight, vFwd) * 180 / Math.PI;
    return {...r, vFwd, vRight, slipCalc};
  });
  const drift = rows.filter(r => r.drifting);
  const startIdx = rows.findIndex(r => r.drifting);
  const lastDrift = [...rows].reverse().findIndex(r => r.drifting);
  const endIdx = lastDrift < 0 ? -1 : rows.length - 1 - lastDrift;
  const first = startIdx >= 0 ? rows[startIdx] : null;
  const during = startIdx >= 0 ? rows.slice(startIdx, endIdx + 1) : [];
  const absSlip = drift.map(r => Math.abs(r.slipCalc));
  const post = endIdx >= 0 ? rows.slice(endIdx + 1) : [];
  const maxSlip = absSlip.length ? Math.max(...absSlip) : 0;
  const sustain = th => {
    let best = 0, cur = 0, prevT = null;
    for (const r of drift) {
      if (Math.abs(r.slipCalc) >= th) { cur = prevT == null ? 0.08 : cur + Math.max(0, r.t - prevT); best = Math.max(best, cur); }
      else cur = 0;
      prevT = r.t;
    }
    return +best.toFixed(2);
  };
  const dirs = [...new Set(drift.map(r => r.driftDir).filter(Boolean))];
  const speed = rows.length ? rows[rows.length - 1].speed * 3.6 : 0;
  const maxV = Math.max(...rows.map(r => Math.abs(r.speed) * 3.6), 0);
  const cap = opts.cap || 999;
  const slipErr = drift.length ? Math.max(...drift.map(r => Math.abs(Math.abs(r.slipCalc) - Math.abs(r.slip_deg)))) : 0;
  return {
    samples: rows.length,
    drift_samples: drift.length,
    drift_dir_sequence: dirs,
    first_drift: first ? {t: +first.t.toFixed(2), speed_kmh: +(first.speed * 3.6).toFixed(1), vy_phys: first.vy_phys, grounded: first.grounded, slip: +first.slipCalc.toFixed(2), steer: first.steer} : null,
    max_abs_slip_deg: +maxSlip.toFixed(2),
    slip_calc_vs_telemetry_max_err_deg: +slipErr.toFixed(3),
    sustain_ge_3deg_s: sustain(3), sustain_ge_5deg_s: sustain(5), sustain_ge_8deg_s: sustain(8), sustain_ge_10deg_s: sustain(10),
    grounded_ratio_during_drift: drift.length ? +(drift.filter(r => r.grounded).length / drift.length).toFixed(2) : null,
    max_vy_phys_during_drift: drift.length ? +Math.max(...drift.map(r => r.vy_phys)).toFixed(3) : null,
    min_vy_phys_during_drift: drift.length ? +Math.min(...drift.map(r => r.vy_phys)).toFixed(3) : null,
    max_abs_lateral_during_drift: drift.length ? +Math.max(...drift.map(r => Math.abs(r.lateral))).toFixed(2) : 0,
    max_drift_tier: drift.length ? Math.max(...drift.map(r => r.driftTier)) : 0,
    max_drift_charge: drift.length ? +Math.max(...drift.map(r => r.driftCharge)).toFixed(2) : 0,
    max_wall_hit_during_drift: drift.length ? +Math.max(...drift.map(r => r.wallHit)).toFixed(2) : 0,
    path: during.filter((_, i) => i % 2 === 0).map(r => ({t: +r.t.toFixed(2), x: +r.pos_x.toFixed(2), z: +r.pos_z.toFixed(2), slip: +r.slipCalc.toFixed(1), d: r.driftDir})),
    post_exit: {
      exit_t: endIdx >= 0 ? +rows[endIdx].t.toFixed(2) : null,
      boostTime_at_exit: endIdx >= 0 ? +rows[endIdx].boostTime.toFixed(2) : 0,
      boostPower_at_exit: endIdx >= 0 ? +rows[endIdx].boostPower.toFixed(1) : 0,
      slip_abs_after_0_5s: (() => { if (endIdx < 0) return null; const t0 = rows[endIdx].t; const r = post.find(x => x.t - t0 >= 0.5); return r ? +Math.abs(r.slipCalc).toFixed(2) : null; })(),
      lateral_abs_after_0_6s: (() => { if (endIdx < 0) return null; const t0 = rows[endIdx].t; const r = post.find(x => x.t - t0 >= 0.6); return r ? +Math.abs(r.lateral).toFixed(2) : null; })(),
      max_boostTime_after: post.length ? +Math.max(...post.map(r => r.boostTime)).toFixed(2) : 0,
      max_boostPower_after: post.length ? +Math.max(...post.map(r => r.boostPower)).toFixed(1) : 0,
      max_speed_after_kmh: post.length ? +Math.max(...post.map(r => Math.abs(r.speed) * 3.6)).toFixed(1) : 0,
    },
    max_abs_speed_kmh: +maxV.toFixed(1),
    speed_le_cap: cap >= 999 ? null : maxV <= cap + 0.6,
  };
}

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
  const bundlePath = path.join(DOCS, 'assets/index-Cam3Integrated.js');
  const cssPath = path.join(DOCS, 'assets/index-kD1WGGM6.css');
  const bundle = fs.readFileSync(bundlePath, 'utf8');
  const css = fs.readFileSync(cssPath, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'production-sha256.json'), 'utf8'));
  const bundleSha = sha256(bundlePath), cssSha = sha256(cssPath), indexSha = sha256(path.join(DOCS, 'index.html'));

  /* ---------- S. 静态契约 ---------- */
  check('S1 清单一致：候选 bundle/css LF 哈希已登记；index.html 未改动（保持 main 基线）',
    manifest['assets/index-Cam3Integrated.js'] === bundleSha && manifest['assets/index-kD1WGGM6.css'] === cssSha &&
    indexSha === '8979351c8f1d943b2e210684b8ea8faa48fbe9b458fb4bf0bf678fec3aeb91d9',
    {bundleSha, cssSha, manifestJs: manifest['assets/index-Cam3Integrated.js'], manifestCss: manifest['assets/index-kD1WGGM6.css'], indexSha});
  check('S2 认可速度参数冻结：简单 speed1/accel1/coastDrag1+topKph112；普通 speed1.6/accel1.15/coastDrag.42+topKph180；clamp/topSpeed 限速保留',
    bundle.includes('speed:1,accel:1,brake:.9,rollResist:.5,coastDrag:1,yawRate:.82') &&
    bundle.includes('topKph:112,') && bundle.includes('speed:1.6,accel:1.15,brake:1,rollResist:1,coastDrag:.42,yawRate:1') &&
    bundle.includes('topKph:180,') &&
    bundle.includes('Math.min(s,this.profile.topKph?this.profile.topKph/3.6:1/0)') &&
    bundle.includes('this.boostTime>0&&(e+=this.boostPower)'), true);
  check('S3 取消跳跃式漂移：无 vy=hopImpulse 入漂、无 X.hop() 播放；_startDrift 不修改 vy/grounded；真正坡道物理（gravity/grounded/airTime）保留',
    !bundle.includes('this.vy=vu.hopImpulse') && !bundle.includes('X.hop()') &&
    /_startDrift\(e\)\{[^}]*\}/.test(bundle) && !/_startDrift\(e\)\{[^}]*vy/.test(bundle) &&
    bundle.includes('this.vy-=vu.gravity*e') && bundle.includes('this.grounded=!1,this.airTime+=e'), true);
  check('S4 无独立漂移按钮/无旧搓手手势：HTML/CSS 无 btnDrift；触控 t.drift 恒为 false；刹车轻点+转向触发（driftTapMax .26 / minSpeed 8|9）',
    !bundle.includes('btnDrift') && !css.includes('btnDrift') && bundle.includes('t.drift=!1}}') &&
    bundle.includes('this._brakeHeld<=(this.profile.driftTapMax??.26)') &&
    bundle.includes('driftMinSpeed:8') && bundle.includes('driftMinSpeed:9') &&
    bundle.includes('driftSwitch:!0,driftSwitchTime:.22'), true);
  check('S5 侧滑参数分层：简单浅侧滑单档(driftGrip3.2/slide.62/lateralMax5.5/yawBase.32/auto exit .12s)；普通(driftGrip2.4/slide.56/lateralMax16/yawBase.44/三档)',
    bundle.includes('driftGrip:3.2,driftSlide:.62,driftYawBase:.32,driftYawSteer:.22') &&
    bundle.includes('driftLateralMax:5.5,driftTiers:[.6],driftPower:[7.5],driftTime:[.6]') &&
    bundle.includes('driftGrip:2.4,driftSlide:.56,driftYawBase:.44,driftYawSteer:.42') &&
    bundle.includes('driftTiers:[.85,1.7,2.8],driftPower:[7.5,11,15],driftTime:[.85,1.35,1.9]'), true);

  const log = [];
  const {server, port} = await startServer(log);
  const origin = 'http://127.0.0.1:' + port;
  const base = origin + PREFIX;
  const browser = await pw.chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});
  const external = [];
  const makeCtx = async (opts = {}) => {
    const ctx = await browser.newContext({viewport: opts.viewport || {width: 1280, height: 720}, hasTouch: !!opts.hasTouch,
      isMobile: !!opts.isMobile, deviceScaleFactor: opts.deviceScaleFactor || 1,
      recordVideo: opts.recordVideo ? {dir: opts.recordVideo, size: opts.videoSize || {width: 1280, height: 720}} : undefined});
    await ctx.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin === origin) return route.continue();
      external.push(u.href); return route.abort('blockedbyclient');
    });
    return ctx;
  };
  const prepRace = async (page, {mode, course, driver}) => {
    await page.goto(base + 'index.html?course=' + course, {waitUntil: 'domcontentloaded', timeout: 120000});
    await page.waitForFunction(() => {
      const b = document.getElementById('playBtn'); const t = document.getElementById('title');
      return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden'));
    }, null, {timeout: 120000});
    await page.locator('.modeBtn[data-mode="' + mode + '"]').click({force: true});
    await page.evaluate(() => document.getElementById('playBtn').click());
    await page.waitForFunction(() => !document.getElementById('courseSelect').classList.contains('hidden'), null, {timeout: 20000});
    await page.evaluate(c => document.querySelector('#courseGrid .course[data-id="' + c + '"]').click(), course);
    await page.waitForFunction(() => {
      const s = document.getElementById('select');
      return !!(s && !s.classList.contains('hidden')) || document.documentElement.classList.contains('in-race');
    }, null, {timeout: 30000});
    await page.evaluate(d => document.querySelectorAll('#charGrid .char')[d || 0].click(), driver || 0);
    await page.waitForFunction(() => document.documentElement.classList.contains('in-race') &&
      !document.getElementById('hud').classList.contains('hidden') && document.getElementById('results').classList.contains('hidden'), null, {timeout: 60000});
    await page.evaluate(() => { globalThis.__R5_DRIFT_PROBE__ = true; globalThis.__R5_DRIFT_RECORD__ = []; });
  };
  const rec = page => page.evaluate(() => (globalThis.__R5_DRIFT_RECORD__ || []).map(x => JSON.parse(JSON.stringify(x))));
  const telem = page => page.evaluate(() => globalThis.__R5_DRIFT_TELEMETRY__ ? JSON.parse(JSON.stringify(globalThis.__R5_DRIFT_TELEMETRY__)) : null);
  const waitTele = (page, fn, arg, timeout = 40000) => page.waitForFunction(fn, arg, {timeout, polling: 16});

  /* 驱动一段漂移：加速度阈值与阶段时序全部在页面内按 rAF/高精度计时调度（避免 CDP 往返抖动），
   * 通过 window 派发 KeyboardEvent 命中游戏同一 keydown/keyup 处理器（e.code）；
   * ArrowUp 油门仍由 CDP 真实按键保持按下。首阶段 100ms 后轻点刹车 tapMs。 */
  async function runScript(page, {waitSpd, phases, tapMs = 70, waitLow = null}) {
    return page.evaluate(async ({waitSpd, phases, tapMs, waitLow}) => {
      const held = new Set();
      const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true, cancelable: true}));
      const setKey = (code, on) => {
        if (on && !held.has(code)) { held.add(code); send('keydown', code); }
        else if (!on && held.has(code)) { held.delete(code); send('keyup', code); }
      };
      const sleepUntil = t => new Promise(res => {
        const loop = () => { const now = performance.now(); if (now >= t) res(); else setTimeout(loop, Math.max(1, Math.min(8, t - now))); };
        loop();
      });
      const tel = () => globalThis.__R5_DRIFT_TELEMETRY__;
      const t0 = performance.now();
      await new Promise((res, rej) => {
        const deadline = performance.now() + 40000;
        const chk = () => {
          const t = tel();
          if (waitLow ? (t && Math.abs(t.speed) > waitLow[0] && Math.abs(t.speed) < waitLow[1])
                      : (t && t.grounded && Math.abs(t.speed) > waitSpd)) return res();
          if (performance.now() > deadline) return rej(new Error('WAIT_SPEED_TIMEOUT'));
          requestAnimationFrame(chk);
        };
        chk();
      });
      let first = true;
      for (const [k, ms] of phases) {
        const pStart = performance.now();
        if (k === 'L') { setKey('ArrowRight', false); setKey('ArrowLeft', true); }
        else if (k === 'R') { setKey('ArrowLeft', false); setKey('ArrowRight', true); }
        else if (k === 'C') { setKey('ArrowLeft', false); setKey('ArrowRight', false); }
        else if (k === 'TAP' || k === 'BRAKE') { setKey('ArrowDown', true); await sleepUntil(pStart + ms); setKey('ArrowDown', false); continue; }
        if (first) {
          first = false;
          await sleepUntil(pStart + 100);
          setKey('ArrowDown', true);
          await sleepUntil(pStart + 100 + tapMs);
          setKey('ArrowDown', false);
        }
        await sleepUntil(pStart + ms);
      }
      setKey('ArrowLeft', false); setKey('ArrowRight', false); setKey('ArrowDown', false);
      return {elapsed_ms: Math.round(performance.now() - t0), keys_released: [...held]};
    }, {waitSpd, phases, tapMs, waitLow});
  }

  const result = {version: 'drift-ground-prototype-0.1.0', started_at: startedAt, instruction_ids: ['7802266394'],
    bundle_sha256: bundleSha, css_sha256: cssSha, runs: {}, limits: {real_device: null, safari: null, real_audio: null, production_write: 0, merged: false, deployed: false}};

  try {
    /* ---------- T1 普通模式：老城左弯地面侧滑（真实弯道录屏） ---------- */
    {
      const vidDir = path.join(MEDIA, 'video');
      const ctx = await makeCtx({recordVideo: vidDir});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.keyboard.down('ArrowUp');
      await sleep(180); // 稍等发车
      // 等速度到 11 m/s 且接地，再进入左弯漂移脚本：左转→轻点刹车→保持→回正→小喷
      await runScript(page, {waitSpd: 11, phases: [['L', 1080], ['C', 500], ['C', 400]]});
      await sleep(300);
      const r1 = await rec(page);
      fs.writeFileSync(path.join(MEDIA, 'telemetry-normal-curve.json'), JSON.stringify(r1));
      const a = analyze(r1, {cap: 180});
      result.runs.normal_curve = {...a, page_errors: errs.length};
      const shotA = path.join(MEDIA, 'normal-curve-exit.png');
      await page.screenshot({path: shotA});
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      const video = page.video();
      let videoPath = null;
      if (video) { try { videoPath = path.join(MEDIA, 'normal-curve-drift.webm'); await video.saveAs(videoPath); } catch { /* ignore */ } }
      result.runs.normal_curve.video = videoPath ? path.relative(ROOT, videoPath) : null;
      result.runs.normal_curve.screenshot = path.relative(ROOT, shotA);
      check('T1.1 普通模式真实左弯轻点刹车+转向触发地面侧滑（无按钮，drifting=true）',
        a.drift_samples >= 6 && a.first_drift && a.first_drift.vy_phys <= 0.01 && errs.length === 0,
        {drift_samples: a.drift_samples, first: a.first_drift, errors: errs});
      check('T1.2 入漂不赋竖直速度/不 hop：整个漂移期间 vy_phys ≤ 0（仅赛道坡道造成真实短暂离地，无向上弹起）',
        a.max_vy_phys_during_drift <= 0.01 && a.grounded_ratio_during_drift >= 0.25,
        {max_vy_phys: a.max_vy_phys_during_drift, min_vy: a.min_vy_phys_during_drift, grounded_ratio: a.grounded_ratio_during_drift});
      check('T1.3 持续真实侧滑：速度向量与车身朝向夹角独立复算与遥测一致，峰值≥8°、≥5°持续≥0.5s，轨迹明显转弯',
        a.slip_calc_vs_telemetry_max_err_deg <= 0.6 && a.max_abs_slip_deg >= 8 && a.sustain_ge_5deg_s >= 0.5 && a.path.length >= 4 && errs.length === 0,
        {max_slip: a.max_abs_slip_deg, sustain5: a.sustain_ge_5deg_s, sustain8: a.sustain_ge_8deg_s, calcErr: a.slip_calc_vs_telemetry_max_err_deg, path: a.path.slice(0, 8)});
      check('T1.4 回正自然恢复抓地 + 小喷奖励：出漂后退出、侧滑衰减、boostTime>0 且速度达 180 上限不超',
        a.post_exit.exit_t != null && a.post_exit.max_boostTime_after > 0 && a.post_exit.max_boostPower_after >= 7.4 &&
        a.post_exit.slip_abs_after_0_5s != null && a.post_exit.slip_abs_after_0_5s <= 3 &&
        a.post_exit.max_speed_after_kmh >= 179 && a.post_exit.max_speed_after_kmh <= 180.7 && a.max_drift_tier >= 1,
        {post: a.post_exit, max_tier: a.max_drift_tier, max_speed: a.max_abs_speed_kmh});
    }

    /* ---------- T2 简单模式：浅侧滑单档自动收稳 + 112 上限 ---------- */
    {
      const ctx = await makeCtx();
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      await page.keyboard.down('ArrowUp');
      await sleep(180);
      await runScript(page, {waitSpd: 9, phases: [['L', 900], ['C', 500], ['C', 400]]});
      await sleep(250);
      const r2 = await rec(page);
      fs.writeFileSync(path.join(MEDIA, 'telemetry-kids-curve.json'), JSON.stringify(r2));
      const a = analyze(r2, {cap: 112});
      result.runs.kids_curve = {...a, page_errors: errs.length};
      await page.screenshot({path: path.join(MEDIA, 'kids-curve-exit.png')});
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      check('T2.1 简单模式浅侧滑（单档/横向受限）：0<峰值夹角≤12°，|lateral|≤5.6，分类单档 tier≤1',
        a.drift_samples >= 6 && a.max_abs_slip_deg > 1 && a.max_abs_slip_deg <= 12 && a.max_abs_lateral_during_drift <= 5.6 && a.max_drift_tier <= 1,
        {max_slip: a.max_abs_slip_deg, max_lat: a.max_abs_lateral_during_drift, tier: a.max_drift_tier, sustain3: a.sustain_ge_3deg_s});
      check('T2.2 简单模式无 hop/接地、回正自动收稳、小喷保留且全程 ≤112 上限',
        a.max_vy_phys_during_drift <= 0.01 && a.grounded_ratio_during_drift >= 0.25 && a.max_abs_speed_kmh <= 112.6 &&
        a.post_exit.max_boostTime_after > 0 && a.post_exit.slip_abs_after_0_5s != null && a.post_exit.slip_abs_after_0_5s <= 4 && errs.length === 0,
        {max_vy: a.max_vy_phys_during_drift, grounded: a.grounded_ratio_during_drift, max_speed: a.max_abs_speed_kmh, post: a.post_exit, errors: errs});
    }

    /* ---------- T3 普通模式反打 S 弯切换 ---------- */
    {
      const ctx = await makeCtx();
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.keyboard.down('ArrowUp');
      await sleep(180);
      await runScript(page, {waitSpd: 11, phases: [['L', 500], ['R', 700], ['C', 600]]});
      await sleep(200);
      const r3 = await rec(page);
      const a = analyze(r3, {cap: 180});
      result.runs.switch = {...a, page_errors: errs.length};
      const flipIdx = r3.findIndex((r, i) => i > 0 && r.drifting && r3[i - 1].drifting && r.driftDir !== r3[i - 1].driftDir);
      const switched = flipIdx > 0 && r3[flipIdx - 1].driftDir === 1 && r3[flipIdx].driftDir === -1 &&
        r3.slice(0, flipIdx).some(r => r.drifting && r.lateral < -1) && r3.slice(flipIdx).some(r => r.drifting && r.lateral > 1);
      result.runs.switch.flip = flipIdx > 0 ? {t: +r3[flipIdx].t.toFixed(2), charge_before: +r3[flipIdx - 1].driftCharge.toFixed(2), charge_after: +r3[flipIdx].driftCharge.toFixed(2), dir_before: r3[flipIdx - 1].driftDir, dir_after: r3[flipIdx].driftDir} : null;
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      check('T3.1 普通模式反打 S 弯切换：漂移连续不中断，dir 1→-1，侧滑方向由负转正，蓄力重置为 60% 首档',
        switched && a.drift_samples >= 8 && a.max_abs_slip_deg >= 8 && a.max_vy_phys_during_drift <= 0.01 && errs.length === 0,
        {switched, flip: result.runs.switch.flip, dirs: a.drift_dir_sequence, max_slip: a.max_abs_slip_deg, errors: errs});
    }

    /* ---------- T4 负例：直行轻刹 / 持续刹车+转向 / 低速 不误触 ---------- */
    {
      // T4a 直行轻点刹车（无转向）
      const ctx = await makeCtx();
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.keyboard.down('ArrowUp');
      await sleep(180);
      await runScript(page, {waitSpd: 12, phases: [['TAP', 70], ['C', 500]]});
      const r4a = await rec(page);
      const a4a = analyze(r4a, {cap: 180});
      result.runs.neg_straight_tap = {drift_samples: a4a.drift_samples, max_abs_slip: a4a.max_abs_slip_deg, max_vy: a4a.max_vy_phys_during_drift, max_abs_speed: a4a.max_abs_speed_kmh};
      check('T4a 直行轻点刹车不误触：全程 drifting=false、无侧滑夹角、无 hop',
        a4a.drift_samples === 0 && a4a.max_abs_slip_deg < 1.0 && !r4a.some(r => r.vy_phys > 0.01) && errs.length === 0,
        {drift_samples: a4a.drift_samples, max_slip: a4a.max_abs_slip_deg, max_vy: Math.max(...r4a.map(r => r.vy_phys)), errors: errs});
      // T4b 持续刹车 + 转向（>tapMax）：正常减速不进入漂移
      await page.goto(base + 'index.html?course=viejo', {waitUntil: 'domcontentloaded', timeout: 120000});
      await page.waitForFunction(() => { const b = document.getElementById('playBtn'); const t = document.getElementById('title'); return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden')); }, null, {timeout: 120000});
      // 重新开局（不重新选模式：页面重新加载后保持之前选择的 normal? mode 默认 kids？需重选 normal）
      await page.locator('.modeBtn[data-mode="normal"]').click({force: true});
      await page.evaluate(() => document.getElementById('playBtn').click());
      await page.waitForFunction(() => !document.getElementById('courseSelect').classList.contains('hidden'), null, {timeout: 20000});
      await page.evaluate(() => document.querySelector('#courseGrid .course[data-id="viejo"]').click());
      await page.waitForFunction(() => { const s = document.getElementById('select'); return !!(s && !s.classList.contains('hidden')) || document.documentElement.classList.contains('in-race'); }, null, {timeout: 30000});
      await page.evaluate(() => document.querySelectorAll('#charGrid .char')[0].click());
      await page.waitForFunction(() => document.documentElement.classList.contains('in-race') && !document.getElementById('hud').classList.contains('hidden'), null, {timeout: 60000});
      await page.evaluate(() => { globalThis.__R5_DRIFT_PROBE__ = true; globalThis.__R5_DRIFT_RECORD__ = []; });
      await page.keyboard.down('ArrowUp');
      await sleep(180);
      const t4b = await page.evaluate(async () => {
        const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true, cancelable: true}));
        const tel = () => globalThis.__R5_DRIFT_TELEMETRY__;
        await new Promise((res, rej) => { const dl = performance.now() + 30000; const chk = () => { const t = tel(); if (t && t.grounded && Math.abs(t.speed) > 12) return res(); if (performance.now() > dl) return rej(new Error('T4B_WAIT')); requestAnimationFrame(chk); }; chk(); });
        const s0 = JSON.parse(JSON.stringify(tel()));
        send('keydown', 'ArrowLeft');
        await new Promise(r => setTimeout(r, 60));
        send('keydown', 'ArrowDown');
        await new Promise(r => setTimeout(r, 600));
        const s1 = JSON.parse(JSON.stringify(tel()));
        send('keyup', 'ArrowDown'); send('keyup', 'ArrowLeft');
        return {s0, s1};
      });
      const s0 = t4b.s0, s1 = t4b.s1;
      await page.keyboard.up('ArrowUp');
      const r4b = await rec(page);
      const a4b = analyze(r4b, {cap: 180});
      result.runs.neg_hold_brake_steer = {drift_samples: a4b.drift_samples, speed_before: +(s0.speed * 3.6).toFixed(1), speed_after: +(s1.speed * 3.6).toFixed(1), max_vy: Math.max(...r4b.map(r => r.vy_phys))};
      check('T4b 持续刹车+转向（0.6s，超过轻点窗口）不误触：正常减速、drifting=false、无 hop',
        a4b.drift_samples === 0 && (s1.speed * 3.6) < (s0.speed * 3.6) - 10 && !r4b.some(r => r.vy_phys > 0.01) && errs.length === 0,
        result.runs.neg_hold_brake_steer);
      await ctx.close();

      // T4c 低速轻点刹车+转向不误触（kids，minSpeed 8 m/s）
      const ctx2 = await makeCtx();
      const page2 = await ctx2.newPage();
      const errs2 = []; page2.on('pageerror', e => errs2.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page2, {mode: 'kids', course: 'viejo', driver: 0});
      await page2.keyboard.down('ArrowUp');
      await page2.keyboard.down('ArrowLeft');
      await sleep(60);
      const lo0 = await page2.evaluate(async () => {
        const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true, cancelable: true}));
        const tel = () => globalThis.__R5_DRIFT_TELEMETRY__;
        await new Promise((res, rej) => { const dl = performance.now() + 15000; const chk = () => { const t = tel(); if (t && Math.abs(t.speed) > 1.5) return res(); if (performance.now() > dl) return rej(new Error('T4C_WAIT')); requestAnimationFrame(chk); }; chk(); });
        const snap = JSON.parse(JSON.stringify(tel()));
        send('keydown', 'ArrowDown');
        await new Promise(r => setTimeout(r, 60));
        send('keyup', 'ArrowDown');
        await new Promise(r => setTimeout(r, 250));
        return snap;
      });
      await page2.keyboard.up('ArrowLeft'); await page2.keyboard.up('ArrowUp');
      const r4c = await rec(page2);
      const a4c = analyze(r4c, {cap: 112});
      await page2.keyboard.up('ArrowLeft'); await page2.keyboard.up('ArrowUp');
      await ctx2.close();
      result.runs.neg_low_speed = {speed_at_tap_kmh: +(lo0.speed * 3.6).toFixed(1), drift_samples: a4c.drift_samples, max_slip: a4c.max_abs_slip_deg};
      check('T4c 低速（约 5–29 km/h 区间内、低于 8 m/s 阈值）轻点刹车+转向不误触',
        (lo0.speed < 8) && a4c.drift_samples === 0 && errs2.length === 0,
        {...result.runs.neg_low_speed, errors: errs2});
    }

    /* ---------- T5 撞墙取消：不结算未释放小喷 ---------- */
    {
      let passed5 = false, best5 = null;
      for (let attempt = 1; attempt <= 3 && !passed5; attempt++) {
        const ctx = await makeCtx();
        const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
        await prepRace(page, {mode: 'kids', course: 'beach', driver: 0});
        await page.keyboard.down('ArrowUp');
        await sleep(180);
        // 沙滩持续右转漂移直至撞墙
        await runScript(page, {waitSpd: 10, phases: [['R', 1000], ['C', 300]]});
        await sleep(150);
        const r5 = await rec(page);
        const a5 = analyze(r5, {cap: 112});
        // 撞墙帧：drifting 由 true→false 且 wallHit>0.2，且之后 boostTime 与 boostPower 均为 0（没有小喷）
        const wi = r5.findIndex((r, i) => i > 0 && r5[i - 1].drifting && !r.drifting && r.wallHit > 0.2);
        const afterWall = wi > 0 ? r5.slice(wi, wi + 6) : [];
        const tierBefore = wi > 0 ? r5[wi - 1].driftTier : null;
        const wallCancel = wi > 0 && afterWall.every(r => r.boostTime === 0 && r.boostPower === 0);
        best5 = {attempt, wall_index: wi, wall_dt: wi > 0 ? +(r5[wi].t - r5[wi - 1].t).toFixed(2) : null, wallHit: wi > 0 ? +r5[wi].wallHit.toFixed(2) : null,
          tier_before_wall: tierBefore, charge_before_wall: wi > 0 ? +r5[wi - 1].driftCharge.toFixed(2) : null,
          boost_after: afterWall.map(r => r.boostTime), max_vy: Math.max(...r5.map(r => r.vy_phys)), errors: errs.length};
        passed5 = wallCancel && tierBefore >= 1 && a5.max_vy_phys_during_drift <= 0.01 && errs.length === 0;
        result.runs.wall_cancel_attempts = [...(result.runs.wall_cancel_attempts || []), best5];
        await page.keyboard.up('ArrowRight'); await page.keyboard.up('ArrowUp');
        await page.screenshot({path: path.join(MEDIA, 'wall-cancel.png')});
        await ctx.close();
      }
      result.runs.wall_cancel = best5;
      check('T5 撞墙取消未释放小喷：已蓄满档但 wallHit 取消，随后 boostTime=0/boostPower=0，无 hop/无页面错误',
        passed5, result.runs.wall_cancel);
    }

    /* ---------- T6 手机横屏触控：无独立漂移按钮；真实触摸转向拖动 + 真实触摸轻点刹车触发 ---------- */
    {
      const ctx = await makeCtx({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 1});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      await page.evaluate(() => {
        globalThis.__T6LOG__ = [];
        globalThis.__T6PAD__ = [];
        const b = document.getElementById('btnBrake');
        for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture'])
          b.addEventListener(t, e => globalThis.__T6LOG__.push({t, id: e.pointerId, pt: e.pointerType, ms: Math.round(performance.now())}), true);
        const pad = document.getElementById('steerPad');
        for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
          pad.addEventListener(t, e => globalThis.__T6PAD__.push({t, id: e.pointerId, pt: e.pointerType}), true);
      });
      const dom = await page.evaluate(() => {
        const has = id => !!document.getElementById(id);
        const rect = id => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return {x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2}; };
        const b = rect('btnBrake'), pad = rect('steerPad');
        const hit = b ? document.elementFromPoint(b.cx, b.cy) : null;
        return {btnDrift: has('btnDrift'), btnBrake: b, steerPad: pad, touchHidden: document.getElementById('touch').classList.contains('hidden'),
          gasLabel: document.getElementById('btnGas')?.getAttribute('aria-label'), hitBrake: hit ? (hit.id || hit.className || hit.tagName) : null};
      });
      const cdp = await ctx.newCDPSession(page);
      const sendTouch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {type,
        touchPoints: pts.map(p => ({x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1}))});
      const padX = dom.steerPad.cx, padY = dom.steerPad.cy;
      const brakeX = dom.btnBrake.cx, brakeY = dom.btnBrake.cy;

      // 阶段 A：发车后真实触摸拖动转向盘（CDP dispatchTouchEvent, pointerType=touch）
      await page.keyboard.down('ArrowUp');
      await sleep(180);
      await waitTele(page, v => { const t = globalThis.__R5_DRIFT_TELEMETRY__; return t && t.grounded && Math.abs(t.speed) > v; }, 4, 30000);
      await page.evaluate(() => { globalThis.__R5_DRIFT_RECORD__ = []; });
      await sendTouch('touchStart', [{x: padX, y: padY, id: 1}]);
      await sendTouch('touchMove', [{x: padX + 100, y: padY, id: 1}]);
      await sleep(100);
      const touchSteer = await telem(page);
      const rTouchSteer = await rec(page);
      await sendTouch('touchEnd', []);
      await sleep(150);
      const touchSteerPeak = Math.max(0, ...rTouchSteer.map(r => Math.abs(r.steer || 0)));

      // 阶段 B：键盘按住左转（同一 input.steer）+ 真实触摸轻点刹车触发地面侧滑
      // （CDP 合成多点触控不支持单指部分抬起：阶段 A 单独验证真实触摸转向，触发时序由键盘保持转向 + 真实 touch 轻点刹车验证）
      await waitTele(page, v => { const t = globalThis.__R5_DRIFT_TELEMETRY__; return t && t.grounded && Math.abs(t.speed) > v; }, 9.5, 30000);
      await page.keyboard.down('ArrowLeft');
      await sleep(50);
      await page.evaluate(() => { globalThis.__R5_DRIFT_RECORD__ = []; });
      const pre = await telem(page);
      // 真实触摸轻点刹车：touchStart 与 touchEnd 不逐个 await（避免页面渲染忙时 CDP 往返把轻点拖过 260ms 窗口），
      // 两帧触摸事件间隔由 sleep 控制，仍按顺序进入浏览器触摸通道
      const tapAt = Date.now();
      const tDown = sendTouch('touchStart', [{x: brakeX, y: brakeY, id: 9}]);
      await sleep(55);
      const tUp = sendTouch('touchEnd', []);
      await Promise.all([tDown, tUp]);
      const tapMs = Date.now() - tapAt;
      await sleep(120);
      const tTouch = await telem(page);
      await sleep(280);
      const post = await telem(page);
      const r6 = await rec(page);
      const a6 = analyze(r6, {cap: 112});
      await page.screenshot({path: path.join(MEDIA, 'mobile-touch-drift.png')});
      const t6log = await page.evaluate(() => globalThis.__T6LOG__);
      const padLog = await page.evaluate(() => globalThis.__T6PAD__);
      await page.keyboard.up('ArrowLeft');
      await page.keyboard.up('ArrowUp');
      await ctx.close();
      const brakeDown = t6log.find(x => x.t === 'pointerdown');
      const brakeUp = t6log.find(x => x.t === 'pointerup' || x.t === 'pointercancel');
      const brakeTouchMs = brakeDown && brakeUp ? brakeUp.ms - brakeDown.ms : null;
      result.runs.touch = {dom,
        steer_drag: {steer_value: touchSteer ? +touchSteer.steer.toFixed(2) : null, steer_peak: +touchSteerPeak.toFixed(2),
          pointer_type: (padLog.find(x => x.t === 'pointerdown') || {}).pt || null, pad_log: padLog},
        tap: {sleep_ms: 55, cdp_roundtrip_ms: tapMs, brake_pointer_type: brakeDown?.pt || null, brake_down_up_ms: brakeTouchMs, brake_log: t6log},
        drift_samples: a6.drift_samples, max_slip: a6.max_abs_slip_deg,
        pre: pre ? {speed_kmh: +(pre.speed * 3.6).toFixed(1), grounded: pre.grounded, steer: +pre.steer.toFixed(2)} : null,
        during: tTouch ? {drifting: tTouch.drifting, grounded: tTouch.grounded, vy_phys: tTouch.vy_phys, steer: +tTouch.steer.toFixed(2),
          driftDir: tTouch.driftDir, slip: +tTouch.slip_deg.toFixed(1), speed: +(tTouch.speed * 3.6).toFixed(1)} : null,
        after: post ? {drifting: post.drifting, grounded: post.grounded, speed_kmh: +(post.speed * 3.6).toFixed(1)} : null,
        page_errors: errs.length,
        brake_peak: Math.max(0, ...r6.map(r => r.brake || 0)), steer_peak: Math.max(0, ...r6.map(r => Math.abs(r.steer || 0)))};
      check('T6.1 手机横屏无 #btnDrift 独立按钮；刹车按钮可命中（≥44px）；油门按钮提示为「油门」',
        dom.btnDrift === false && dom.btnBrake && dom.btnBrake.w >= 44 && dom.btnBrake.h >= 44 &&
        dom.steerPad && !dom.touchHidden && dom.gasLabel === '油门' && dom.hitBrake === 'btnBrake', dom);
      check('T6.2 真实触摸拖动转向盘：pointerType=touch 触发，转向值达 ≥0.8（无漂移、无页面错误）',
        touchSteer && touchSteer.steer >= 0.8 && touchSteerPeak >= 0.8 &&
        (padLog.find(x => x.t === 'pointerdown') || {}).pt === 'touch' && errs.length === 0,
        {steer: result.runs.touch.steer_drag, errors: errs});
      check('T6.3 手机触控触发地面侧滑：按住转向 + 刹车按钮真实 touch 轻点约 55ms → drifting=true、接地、vy≈0、真实侧滑角',
        a6.drift_samples >= 3 && tTouch && tTouch.drifting === true && tTouch.grounded === true && Math.abs(tTouch.vy_phys) < 0.01 &&
        a6.max_abs_slip_deg > 1 && brakeDown?.pt === 'touch' && brakeTouchMs != null && brakeTouchMs <= 200 && errs.length === 0,
        {drift_samples: a6.drift_samples, during: result.runs.touch.during, max_slip: a6.max_abs_slip_deg, tap: result.runs.touch.tap, errors: errs});
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  const out = {
    generated_at_utc: new Date().toISOString(), started_at_utc: startedAt,
    candidate_branch: 'work/ago-real002-20261217-drift-ground',
    instruction_ids: ['7802266394'], base_candidate: '1c366ee775bc25ab08d79801769173346b201767',
    bundle_sha256_lf: bundleSha, css_sha256_lf: cssSha,
    frozen_speed: {kids_kph: 112, normal_kph: 180, unchanged_from: '1c366ee'},
    checks, total: checks.length, passed: checks.filter(c => c.ok).length, all_ok: checks.every(c => c.ok),
    runs: result.runs, external_aborted: external.length, gate_calls: log.length,
    media_dir: path.relative(ROOT, MEDIA),
    limits: {...result.limits, real_human_feel: '待老板手机试玩确认；参数未定稿（原型）', production: '未合并/未部署/零生产写入'},
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(out.all_ok ? `ALL_OK ${out.passed}/${out.total}` : `FAILED ${out.passed}/${out.total}`);
  if (!out.all_ok) process.exitCode = 1;
}
main().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
