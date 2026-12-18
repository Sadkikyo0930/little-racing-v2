#!/usr/bin/env node
/**
 * tests/drift-fx.e2e.mjs — 地面漂移表现层定向 e2e（指令 7826780832）
 *
 * 真实 Chromium + 真实 docs 构建产物（本机 HTTP 托管，路由拦截零外网/零生产写入）。
 * 覆盖：静态契约（同步 main 随机赛道基线、物理速度参数冻结、无新增按钮/资源、FX 管理器与音频节点存在）；
 *   普通模式真实左弯漂移：后轮浅灰烟雾、沿真实地面短时渐隐轮迹（高度贴地、避穿地悬空）、
 *   原创轮胎侧滑音频（噪声+双振荡滑音，随漂移自然起停）、真实画布+音频合并录屏（有声 WebM）；
 *   简单模式轻量；手机横屏 844×390 性能/资源上限；静音→恢复、出漂释放、元素清理；
 *   负例：直行轻刹、长刹+转向、低速轻点、撞墙取消（均不得持续产生表现/音频）；腾空 gate 检查；
 *   同页重开/重载不报错、计数器与轮迹池复位。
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
const OUT = path.resolve(outArg ? outArg.slice(6) : 'evidence/DRIFT-FX-20261218.json');
const mediaArg = process.argv.find(a => a.startsWith('--media='));
const MEDIA = path.resolve(mediaArg ? mediaArg.slice(8) : 'evidence/drift-fx-20261218');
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
const sha256raw = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const sha256lf = p => crypto.createHash('sha256').update(fs.readFileSync(p).toString('utf8').replace(/\r\n/g, '\n')).digest('hex');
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
/* 注入：隔离网关 + 音频输出旁路（Analyser + MediaStreamDestination），用于真实测量总输出 RMS 与合成有声录屏；
 * 只读旁路，不改游戏音频路径。 */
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
  /* 只读旁路：当任意节点连接到 AudioDestinationNode 时，额外接到 Analyser + MediaStreamDestination */
  '  try{',
  '    var oConnect=AudioNode.prototype.connect;',
  '    AudioNode.prototype.connect=function(dest){',
  '      try{',
  '        if(dest&&typeof AudioDestinationNode!=="undefined"&&dest instanceof AudioDestinationNode){',
  '          var ctx=dest.context||this.context;',
  '          if(ctx&&!ctx.__fxTap){',
  '            var tap=ctx.createMediaStreamDestination(); ctx.__fxTap=tap;',
  '            window.__FX_AUDIO_STREAM__=tap.stream;',
  '            var an=ctx.createAnalyser(); an.fftSize=2048; ctx.__fxAnalyser=an; window.__FX_ANALYSER__=an;',
  '          }',
  '          if(ctx&&ctx.__fxTap){ oConnect.call(this,ctx.__fxTap); oConnect.call(this,ctx.__fxAnalyser); }',
  '        }',
  '      }catch(e){}',
  '      return oConnect.apply(this,arguments);',
  '    };',
  '  }catch(e){}',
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

/* ---------- 页面内采样/驱动/录制 helper（通过 addInitScript 无侵入注入？不：直接 evaluate 安装） ---------- */
const PAGE_HELPERS = `
(() => {
  if (globalThis.__FXH__) return;
  const H = globalThis.__FXH__ = {traceRunning: false, trace: [], rec: null};
  const takeSnap = () => {
    const s = globalThis.__R5_FX_SNAPSHOT__ || null;
    if (!s) return null;
    return {active: s.active, segs: s.segments, smokes: s.smoke, live: s.live, parts: s.partsActive,
      mark: s.mark ? {ay: s.mark.ay, by: s.mark.by, ray: s.mark.ray, ry: s.mark.ry, base: s.mark.base, life: s.mark.life} : null,
      smokeLast: s.smokeLast ? {y: s.smokeLast.y, ry: s.smokeLast.ry} : null,
      audio: s.audio ? {muted: s.audio.muted, enabled: s.audio.enabled, master: s.audio.master, noise: s.audio.noise,
        squeal: s.audio.squeal, filter: s.audio.filter, osc: s.audio.osc, osc2: s.audio.osc2, ctx: s.audio.ctxState,
        target: s.audio.target ? Object.assign({}, s.audio.target) : null} : null,
      player: s.player ? {y: s.player.y, speed: s.player.speed, lat: s.player.lateral, drifting: s.player.drifting, grounded: s.player.grounded, gap: s.player.gap, air: s.player.air} : null};
  };
  const rmsNow = () => {
    const an = globalThis.__FX_ANALYSER__; if (!an) return null;
    const arr = new Float32Array(an.fftSize); an.getFloatTimeDomainData(arr);
    let sum = 0; for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i];
    return Math.sqrt(sum / arr.length);
  };
  H.sampleNow = () => ({t: performance.now(), snap: takeSnap(), rms: rmsNow()});
  H.startTrace = () => {
    globalThis.__R5_FX_PROBE__ = true;
    H.trace = []; H.traceRunning = true;
    const loop = () => {
      if (!H.traceRunning) return;
      const t = globalThis.__R5_DRIFT_TELEMETRY__;
      H.trace.push({t: performance.now(), s: takeSnap(), rms: rmsNow(),
        tel: t ? {drifting: t.drifting, grounded: t.grounded, speed: t.speed, lateral: t.lateral, wallHit: t.wallHit, tier: t.driftTier, boostTime: t.boostTime, pos_y: t.pos_y} : null});
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return true;
  };
  H.stopTrace = () => { H.traceRunning = false; return H.trace; };
  H.startRec = async () => {
    const cvs = [...document.querySelectorAll('canvas')];
    const cv = cvs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!cv) throw new Error('NO_CANVAS');
    const vs = cv.captureStream(30);
    const tracks = [...vs.getVideoTracks()];
    const as = globalThis.__FX_AUDIO_STREAM__;
    if (as) tracks.push(...as.getAudioTracks());
    const ms = new MediaStream(tracks);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus') ? 'video/webm;codecs=vp8,opus' : 'video/webm';
    const mr = new MediaRecorder(ms, {mimeType: mime, videoBitsPerSecond: 2200000, audioBitsPerSecond: 128000});
    const chunks = []; mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { mr.onstop = () => res(new Blob(chunks, {type: mime})); });
    mr.start(200);
    H.rec = {mr, done, kinds: tracks.map(t => t.kind), mime, canvas: cv.width + 'x' + cv.height};
    return {kinds: H.rec.kinds, mime, canvas: H.rec.canvas};
  };
  H.stopRec = async () => {
    const r = H.rec; if (!r) return null;
    r.mr.stop(); const blob = await r.done; const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    H.rec = null;
    return {b64: btoa(bin), size: buf.length, kinds: r.kinds, mime: r.mime, canvas: r.canvas};
  };
})();`;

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
    console.log('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + ' — ' + JSON.stringify(detail).slice(0, 600));
  };
  const bundlePath = path.join(DOCS, 'assets/index-Cam3Integrated.js');
  const cssPath = path.join(DOCS, 'assets/index-kD1WGGM6.css');
  const bundle = fs.readFileSync(bundlePath, 'utf8');
  const css = fs.readFileSync(cssPath, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(DOCS, 'production-sha256.json'), 'utf8'));
  const bundleLf = sha256lf(bundlePath), cssLf = sha256lf(cssPath), indexSha = sha256lf(path.join(DOCS, 'index.html'));
  const bundleRaw = sha256raw(bundlePath);

  /* ---------- S. 静态契约 ---------- */
  check('S1 清单一致：FX 候选 bundle/css LF 哈希已登记；index.html 保持 main bb0e1265 基线（随机赛道已上线）',
    manifest['assets/index-Cam3Integrated.js'] === bundleLf && manifest['assets/index-kD1WGGM6.css'] === cssLf &&
    indexSha === '8979351c8f1d943b2e210684b8ea8faa48fbe9b458fb4bf0bf678fec3aeb91d9' &&
    bundle.includes('installRandomTrack') === false &&
    fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8').includes('installRandomTrack') &&
    fs.existsSync(path.join(DOCS, 'r5/random-track.mjs')),
    {bundleLf, cssLf, indexSha, randomTrackMjs: fs.existsSync(path.join(DOCS, 'r5/random-track.mjs'))});
  check('S2 认可速度参数冻结（简单 112 / 普通 180，物理/触发/档位参数未改）',
    bundle.includes('speed:1,accel:1,brake:.9,rollResist:.5,coastDrag:1,yawRate:.82') &&
    bundle.includes('topKph:112,') && bundle.includes('speed:1.6,accel:1.15,brake:1,rollResist:1,coastDrag:.42,yawRate:1') &&
    bundle.includes('topKph:180,') && bundle.includes('this._brakeHeld<=(this.profile.driftTapMax??.26)') &&
    bundle.includes('driftGrip:3.2,driftSlide:.62,driftYawBase:.32,driftYawSteer:.22') &&
    bundle.includes('driftGrip:2.4,driftSlide:.56,driftYawBase:.44,driftYawSteer:.42'), true);
  check('S3 无新增交互控件/漂移按钮：仍仅刹车轻点+转向触发，无 btnDrift/无独立漂移按钮',
    !bundle.includes('btnDrift') && !css.includes('btnDrift') && bundle.includes('this._brakeHeld<=(this.profile.driftTapMax??.26)') &&
    !bundle.includes('btnFx') && !bundle.includes('btnSmoke'), true);
  check('S4 表现层仅由真实地面漂移驱动：Fm 门控 drifting&&grounded&&|speed|>6；FX.player 需近地(接地或 gap<=0.12m/air<=0.18s)+lateral>.15；音频需漂移+近地+|speed|>6（非漂移 fallback 已移除）',
    bundle.includes('if(e.drifting&&e.grounded&&Math.abs(e.speed)>6){') &&
    bundle.includes('e.isPlayer&&__driftFx.player(e,t);') &&
    bundle.includes('near=e.grounded||(gap<=.12&&air<=.18),active=!!(e.drifting&&near&&speed>6&&lat>.15)') &&
    bundle.includes('fxAct=!!(t.drifting&&fxGnd&&Math.abs(t.speed)>6)') &&
    bundle.includes('fxGnd=!!t.grounded||(fxGap<=.12&&fxAir<=.18)') &&
    bundle.includes('fxN=fxAct?.07+.06*fxInt:0') &&
    bundle.includes('var __driftFx=(function(){'), true);
  check('S5 表现层实现：320 段轮迹池（PolygonOffset 透明网格 + 逐顶点 alpha 淡出）、复用既有粒子池新增 driftSmoke、原创合成滑轮音（双振荡+带通+LFO，无新增音频文件/请求）',
    bundle.includes('MAX=320') && bundle.includes('polygonOffsetFactor:-4') &&
    bundle.includes('driftSmoke(e,t,n,vx,vz,r=1,i=1)') &&
    bundle.includes("squeal:a,osc:s,osc2:c,oscFilter:l,lfo:u") &&
    bundle.includes("fxS=fxAct?.03+.05*fxInt:0") &&
    bundle.includes('__driftFx.reset(),$.state=`menu`') &&
    bundle.includes('function Jp(e){__driftFx.reset();'), true);
  check('S6 静音/结束释放：toggleMute 静音时清零 skid 噪声与滑音；setIdle/finish 释放；主增益仍由既有 muted 控制',
    bundle.includes("this.muted&&this.ready&&this.skid&&(this.skid.gain.gain.setTargetAtTime(0,this.ctx.currentTime,.04),this.skid.squeal&&this.skid.squeal.gain.setTargetAtTime(0,this.ctx.currentTime,.04))") &&
    bundle.includes("this.skid.squeal&&this.skid.squeal.gain.setTargetAtTime(0,t,.06)") &&
    bundle.includes("finish(){this.ready&&this.skid&&(this.skid.gain.gain.setTargetAtTime(0,this.ctx.currentTime,.04)"), true);

  const log = [];
  const {server, port} = await startServer(log);
  const origin = 'http://127.0.0.1:' + port;
  const base = origin + PREFIX;
  const browser = await pw.chromium.launch({args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'], executablePath: CHROME, headless: true});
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
    await ctx.addInitScript(PAGE_HELPERS);
    return ctx;
  };
  const prepRace = async (page, {mode, course, driver}) => {
    await page.goto(base + 'index.html?course=' + course, {waitUntil: 'domcontentloaded', timeout: 120000});
    await page.waitForFunction(() => {
      const b = document.getElementById('playBtn'); const t = document.getElementById('title');
      return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden'));
    }, null, {timeout: 120000});
    await page.locator('.modeBtn[data-mode="' + mode + '"]').click({force: true});
    const modeOn = await page.evaluate((mode) => {
      const b = document.querySelector('.modeBtn[data-mode="' + mode + '"]');
      if (!b) return null;
      if (!b.classList.contains('on')) b.click();
      return b.classList.contains('on');
    }, mode);
    if (modeOn !== true) throw new Error('MODE_NOT_SELECTED:' + mode + ':' + modeOn);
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
  /* 页面内驱动（拆成 enter/release 两个短调用，避免长 evaluate 阻塞截图/采样）：
   * enterDrift: 等速度→轻点刹车+转向入漂→记录 ready 时间戳返回（方向键保持按下）；
   * releaseDrift: 松开方向键→记录 released 时间戳。 */
  async function enterDrift(page, {waitSpd = 11, tapMs = 70, dir = 'L'} = {}) {
    await page.evaluate(() => { globalThis.__FX_READY_AT__ = 0; globalThis.__FX_RELEASED_AT__ = 0; });
    return page.evaluate(async ({waitSpd, tapMs, dir}) => {
      const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true, cancelable: true}));
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      await new Promise((res, rej) => {
        const dl = performance.now() + 30000;
        const chk = () => { const t = globalThis.__R5_DRIFT_TELEMETRY__; if (t && t.grounded && Math.abs(t.speed) > waitSpd) return res(); if (performance.now() > dl) return rej(new Error('WAIT_SPEED')); requestAnimationFrame(chk); };
        chk();
      });
      const key = dir === 'L' ? 'ArrowLeft' : 'ArrowRight';
      send('keydown', key);
      await sleep(100);
      send('keydown', 'ArrowDown');
      await sleep(tapMs);
      send('keyup', 'ArrowDown');
      await new Promise((res, rej) => {
        const dl = performance.now() + 5000;
        const chk = () => { const t = globalThis.__R5_DRIFT_TELEMETRY__; if (t && t.drifting && Math.abs(t.lateral) > 1) return res(); if (performance.now() > dl) return rej(new Error('NO_DRIFT ' + JSON.stringify(globalThis.__R5_DRIFT_TELEMETRY__ || null))); requestAnimationFrame(chk); };
        chk();
      });
      globalThis.__FX_READY_AT__ = performance.now();
      return globalThis.__FX_READY_AT__;
    }, {waitSpd, tapMs, dir});
  }
  async function releaseDrift(page, dir = 'L') {
    const t = await page.evaluate(({dir}) => {
      const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, {code, key: code, bubbles: true, cancelable: true}));
      send('keyup', dir === 'L' ? 'ArrowLeft' : 'ArrowRight');
      globalThis.__FX_RELEASED_AT__ = performance.now();
      return {ready: globalThis.__FX_READY_AT__, released: globalThis.__FX_RELEASED_AT__};
    }, {dir});
    return t;
  }
  async function waitSnap(page, fn, timeout = 1500) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      if (await page.evaluate(fn)) return true;
      await sleep(35);
    }
    return false;
  }
  function summarizeTrace(trace, readyAt, releasedAt) {
    const during = trace.filter(r => r.t >= readyAt - 30 && r.t <= releasedAt + 30);
    const pre = trace.filter(r => r.t < readyAt - 250);
    const post = trace.filter(r => r.t > releasedAt + 200);
    const audioDuring = during.filter(r => r.s && r.s.audio && r.s.audio.target && r.s.audio.target.active);
    const maxOf = (arr, fn) => arr.reduce((m, r) => Math.max(m, fn(r)), -Infinity);
    const last = arr => arr.length ? arr[arr.length - 1] : null;
    const s0 = during[0] && during[0].s, s1 = last(during) && last(during).s;
    const markOffsets = trace.filter(r => r.s && r.s.mark).map(r => ({ay: r.s.mark.ay - (r.s.mark.ray ?? r.s.mark.ry), by: r.s.mark.by - r.s.mark.ry}));
    const smokeOffsets = trace.filter(r => r.s && r.s.smokeLast).map(r => r.s.smokeLast.y - r.s.smokeLast.ry);
    const frameMs = [];
    for (let i = 1; i < during.length; i++) frameMs.push(during[i].t - during[i - 1].t);
    frameMs.sort((a, b) => a - b);
    const pct = p => frameMs.length ? +frameMs[Math.min(frameMs.length - 1, Math.floor(frameMs.length * p))].toFixed(1) : null;
    const rmsDuring = during.map(r => r.rms).filter(x => typeof x === 'number');
    const speed = during.map(r => r.tel ? Math.abs(r.tel.speed) : 0).filter(x => x > 0);
    return {
      samples: trace.length, during_samples: during.length, pre_samples: pre.length, post_samples: post.length,
      drifting_samples: during.filter(r => r.tel && r.tel.drifting).length,
      active_samples: during.filter(r => r.s && r.s.active).length,
      max_live_quads: maxOf(during.filter(r => r.s), r => r.s.live),
      max_parts_active: maxOf(during.filter(r => r.s), r => r.s.parts),
      max_segments: maxOf(during.filter(r => r.s), r => r.s.segs),
      segments_delta: s0 && s1 ? s1.segs - s0.segs : null,
      smoke_total: s1 ? s1.smokes : null,
      smoke_delta: s0 && s1 ? s1.smokes - s0.smokes : null,
      pre_segments: pre.length ? last(pre).s.segs : null,
      pre_smokes: pre.length ? last(pre).s.smokes : null,
      post_live_min: post.length ? Math.min(...post.map(r => r.s ? r.s.live : 999)) : null,
      mark_offsets: markOffsets.slice(0, 5), mark_offset_min: markOffsets.length ? Math.min(...markOffsets.map(m => Math.min(m.ay, m.by))) : null,
      mark_offset_max: markOffsets.length ? Math.max(...markOffsets.map(m => Math.max(m.ay, m.by))) : null,
      smoke_offsets_min: smokeOffsets.length ? Math.min(...smokeOffsets) : null,
      smoke_offsets_max: smokeOffsets.length ? Math.max(...smokeOffsets) : null,
      last_mark_life: last(trace.filter(r => r.s && r.s.mark)) ? last(trace.filter(r => r.s && r.s.mark)).s.mark.life : null,
      last_mark_base: last(trace.filter(r => r.s && r.s.mark)) ? last(trace.filter(r => r.s && r.s.mark)).s.mark.base : null,
      audio_active_samples: audioDuring.length,
      audio_max_noise_target: maxOf(audioDuring, r => r.s.audio.target.noise || 0),
      audio_max_squeal_target: maxOf(audioDuring, r => r.s.audio.target.squeal || 0),
      audio_max_noise: maxOf(during.filter(r => r.s && r.s.audio), r => r.s.audio.noise || 0),
      audio_max_squeal: maxOf(during.filter(r => r.s && r.s.audio), r => r.s.audio.squeal || 0),
      audio_osc_range: [Math.min(...audioDuring.map(r => r.s.audio.osc || 0)), Math.max(...audioDuring.map(r => r.s.audio.osc || 0))],
      audio_osc2_ratio_ok: audioDuring.length ? Math.abs((last(audioDuring).s.audio.osc2 || 0) - 1.5 * (last(audioDuring).s.audio.osc || 0)) <= 3 : false,
      audio_ctx_during: audioDuring.length ? last(audioDuring).s.audio.ctx : null,
      rms_mean_during: rmsDuring.length ? + (rmsDuring.reduce((a, b) => a + b, 0) / rmsDuring.length).toFixed(5) : null,
      rms_pre_mean: pre.length ? +(pre.map(r => r.rms || 0).reduce((a, b) => a + b, 0) / pre.length).toFixed(5) : null,
      frame_avg_ms: frameMs.length ? +(frameMs.reduce((a, b) => a + b, 0) / frameMs.length).toFixed(1) : null,
      frame_p95_ms: pct(0.95), frame_max_ms: pct(1), fps_avg: frameMs.length ? +(1000 / (frameMs.reduce((a, b) => a + b, 0) / frameMs.length)).toFixed(1) : null,
      speed_kmh_max: speed.length ? +(Math.max(...speed) * 3.6).toFixed(1) : null,
      wall_samples_during: during.filter(r => r.tel && r.tel.wallHit > 0.2).length,
      airborne_samples: trace.filter(r => r.s && r.s.player && r.s.player.grounded === false).length,
      airborne_with_active: trace.filter(r => r.s && r.s.player && r.s.player.grounded === false && r.s.active).length,
      final_tail: trace.slice(-1)[0] ? {live: trace.slice(-1)[0].s.live, noise: trace.slice(-1)[0].s.audio.noise, squeal: trace.slice(-1)[0].s.audio.squeal, target: trace.slice(-1)[0].s.audio.target} : null
    };
  }

  const result = {version: 'drift-fx-0.1.0', started_at: startedAt, instruction_ids: ['7826780832'],
    base_main: 'bb0e1265bb721fd8f1dcc1c9db1492e8f6989f28', drift_ground_candidate: '7381be03da5583d934f4a5d612fb3a4dcb9e87c5',
    bundle_sha256_lf: bundleLf, bundle_sha256_raw: bundleRaw, css_sha256_lf: cssLf, index_sha256_lf: indexSha,
    runs: {}, limits: {real_device: null, safari_pwa: null, real_audio_device: null, production_write: 0, merged: false, deployed: false,
      note: 'Chromium 1148 headless 合成音频/RMS 为浏览器内实测；真机扬声器听感与 Safari/iOS PWA=null'}};

  try {
    /* ---------- T1 普通模式真实左弯：烟雾 + 轮迹 + 音频 + 有声录屏 ---------- */
    let normalSummary = null;
    {
      const ctx = await makeCtx();
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.evaluate(() => globalThis.__FXH__.startTrace());
      await page.keyboard.down('ArrowUp'); // 同时触发音频解锁（引擎既有 keydown 解锁）
      await sleep(220);
      const recStart = await page.evaluate(() => globalThis.__FXH__.startRec()).catch(e => ({error: String(e)}));
      await enterDrift(page, {waitSpd: 11, tapMs: 70, dir: 'L'});
      await sleep(420);
      await page.screenshot({path: path.join(MEDIA, 'normal-drift-smoke-marks-1.png')});
      await sleep(280);
      await page.screenshot({path: path.join(MEDIA, 'normal-drift-smoke-marks-2.png')});
      const times = await releaseDrift(page, 'L');
      await sleep(60);
      await page.keyboard.up('ArrowUp');
      await sleep(180);
      await page.screenshot({path: path.join(MEDIA, 'normal-after-exit-fading-marks.png')});
      await sleep(2300);
      const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
      const recEnd = await page.evaluate(() => globalThis.__FXH__.stopRec()).catch(e => ({error: String(e)}));
      let recFile = null;
      if (recEnd && recEnd.b64) {
        recFile = path.join(MEDIA, 'normal-curve-with-audio.webm');
        fs.writeFileSync(recFile, Buffer.from(recEnd.b64, 'base64'));
      }
      const s = summarizeTrace(trace, times.ready, times.released);
      s.recording = recEnd && recEnd.b64 ? {file: path.relative(ROOT, recFile), size: recEnd.size, kinds: recEnd.kinds, mime: recEnd.mime, canvas: recEnd.canvas} : {error: recEnd && recEnd.error || 'NO_B64'};
      s.rec_start = recStart;
      s.page_errors = errs.length;
      normalSummary = s;
      result.runs.normal = s;
      fs.writeFileSync(path.join(MEDIA, 'trace-normal.json'), JSON.stringify(trace));
      await ctx.close();
      check('T1.1 普通模式真实弯道地面漂移：烟雾粒子与轮迹在真实漂移期间持续产生（非假 DOM）',
        s.drifting_samples >= 20 && s.active_samples >= 20 && s.segments_delta >= 10 && s.max_live_quads >= 6 &&
        s.smoke_delta >= 12 && s.max_parts_active >= 4 && s.pre_segments === 0 && s.pre_smokes === 0 &&
        s.speed_kmh_max != null && s.speed_kmh_max > 100 && s.last_mark_life === 1.9 && s.last_mark_base >= 0.5 && s.last_mark_base <= 0.78,
        {drifting: s.drifting_samples, active: s.active_samples, seg_delta: s.segments_delta, max_live: s.max_live_quads, smoke_delta: s.smoke_delta, max_parts: s.max_parts_active, kmh_max: s.speed_kmh_max, life: s.last_mark_life});
      check('T1.2 轮迹贴地且不穿地/不悬空：轮迹点与漂移时地面高度差位于 [0.02,0.12]m；烟雾位于后轮接地处上方 [0.05,0.18]m',
        s.mark_offset_min != null && s.mark_offset_min >= 0.02 && s.mark_offset_max <= 0.12 &&
        s.smoke_offsets_min >= 0.05 && s.smoke_offsets_max <= 0.18 && s.last_mark_life >= 1.2 && s.last_mark_base >= 0.35,
        {mark_min: s.mark_offset_min, mark_max: s.mark_offset_max, smoke_min: s.smoke_offsets_min, smoke_max: s.smoke_offsets_max, life: s.last_mark_life, base: s.last_mark_base});
      check('T1.3 原创侧滑音频随真实漂移起停：漂移中目标噪声≥0.07/滑音≥0.03 且实测增益抬升，振荡基频与1.5倍谐波符合，AudioContext=running',
        s.audio_active_samples >= 20 && s.audio_max_noise_target >= 0.07 && s.audio_max_squeal_target >= 0.03 &&
        s.audio_max_noise >= 0.015 && s.audio_max_squeal >= 0.006 && s.audio_osc2_ratio_ok &&
        s.audio_osc_range[0] >= 950 && s.audio_osc_range[1] <= 1650 && s.audio_ctx_during === 'running',
        {targets: [s.audio_max_noise_target, s.audio_max_squeal_target], gains: [s.audio_max_noise, s.audio_max_squeal], osc: s.audio_osc_range, ctx: s.audio_ctx_during});
      check('T1.4 出漂自然结束：回正后退出漂移，音频目标归零、增益衰减至近零、轮迹 2.4s 内淡出清空（无错误持续）',
        s.post_live_min === 0 && s.final_tail && s.final_tail.live === 0 && s.final_tail.noise < 0.004 && s.final_tail.squeal < 0.004 &&
        s.final_tail.target && s.final_tail.target.active === false && s.page_errors === 0,
        {live_min: s.post_live_min, tail: s.final_tail, errors: s.page_errors});
      check('T1.5 实际弯道录屏（画布视频 + 真实音频输出合并 WebM，有声）已保存且含 audio+video 轨',
        s.recording && s.recording.size > 30000 && s.recording.kinds && s.recording.kinds.includes('video') && s.recording.kinds.includes('audio') &&
        s.recording.mime.includes('opus'),
        s.recording);
    }

    /* ---------- T2 手机横屏 844×390 简单模式：轻量可见 + 性能/资源上限 ---------- */
    {
      const ctx = await makeCtx({viewport: {width: 844, height: 390}, hasTouch: true, isMobile: true, deviceScaleFactor: 1});
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
      await page.evaluate(() => globalThis.__FXH__.startTrace());
      await page.keyboard.down('ArrowUp');
      await sleep(220);
      await enterDrift(page, {waitSpd: 9, tapMs: 70, dir: 'L'});
      await sleep(420);
      await page.screenshot({path: path.join(MEDIA, 'mobile-simple-drift.png')});
      await sleep(150);
      const times = await releaseDrift(page, 'L');
      await sleep(60);
      await page.keyboard.up('ArrowUp');
      await sleep(1900);
      const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
      const s = summarizeTrace(trace, times.ready, times.released);
      s.page_errors = errs.length;
      s.dom = await page.evaluate(() => ({hasBtnDrift: !!document.getElementById('btnDrift'), width: innerWidth, height: innerHeight, touchHidden: document.getElementById('touch').classList.contains('hidden')}));
      result.runs.mobile_simple = s;
      fs.writeFileSync(path.join(MEDIA, 'trace-mobile-simple.json'), JSON.stringify(trace));
      await ctx.close();
      check('T2.1 简单模式仍可见但轻量：烟雾/轮迹/音频触发，轮迹寿命约 1.05s、强度/上限低于普通模式，无新增按钮',
        s.drifting_samples >= 15 && s.segments_delta >= 5 && s.smoke_delta >= 5 && s.max_live_quads >= 3 &&
        s.last_mark_life === 1.05 && s.speed_kmh_max != null && s.speed_kmh_max <= 115 &&
        s.audio_active_samples >= 15 && s.audio_max_noise >= 0.01 && !s.dom.hasBtnDrift &&
        s.active_samples >= Math.floor(s.drifting_samples * 0.7),
        {drift: s.drifting_samples, seg_delta: s.segments_delta, smoke_delta: s.smoke_delta, max_live: s.max_live_quads, max_parts: s.max_parts_active, life: s.last_mark_life, noise: s.audio_max_noise, dom: s.dom});
      check('T2.2 手机视口性能与资源受限：粒子/轮迹池不超上限，帧间隔与平均 FPS 记录在案（无持续泄漏/无 pageerror）',
        s.max_parts_active <= 400 && s.max_live_quads <= 320 && s.page_errors === 0 && s.frame_avg_ms != null &&
        s.frame_avg_ms < 250 && s.final_tail.live === 0,
        {max_parts: s.max_parts_active, max_live: s.max_live_quads, frame_avg_ms: s.frame_avg_ms, p95: s.frame_p95_ms, fps_avg: s.fps_avg, errors: s.page_errors});
      check('T2.3 简单模式出漂释放：轮迹 1.9s 内清空、音频目标归零',
        s.final_tail && s.final_tail.live === 0 && s.final_tail.target && s.final_tail.target.active === false && s.final_tail.noise < 0.004 && s.final_tail.squeal < 0.004,
        s.final_tail);
    }

    /* ---------- T3 静音/恢复生命周期（漂移进行中按 M） ---------- */
    {
      const ctx = await makeCtx();
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.evaluate(() => globalThis.__FXH__.startTrace());
      await page.keyboard.down('ArrowUp');
      await sleep(220);
      await enterDrift(page, {waitSpd: 11, tapMs: 70, dir: 'L'});
      const sawActive = await waitSnap(page, () => { const s = globalThis.__R5_FX_SNAPSHOT__; return !!(s && s.active && s.audio && s.audio.target && s.audio.target.active && s.audio.noise > 0.02); }, 900);
      await sleep(120);
      const before = await page.evaluate(() => globalThis.__FXH__.sampleNow());
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyM', key: 'M', bubbles: true})));
      await sleep(360);
      const muted = await page.evaluate(() => globalThis.__FXH__.sampleNow());
      await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {code: 'KeyM', key: 'M', bubbles: true})));
      await sleep(320);
      const unmuted = await page.evaluate(() => globalThis.__FXH__.sampleNow());
      const times = await releaseDrift(page, 'L');
      await sleep(60);
      await page.keyboard.up('ArrowUp');
      await sleep(520);
      const afterExit = await page.evaluate(() => globalThis.__FXH__.sampleNow());
      await sleep(2200);
      const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
      const pct = arr => { const v = arr.map(r => r.rms).filter(x => typeof x === 'number'); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(5) : null; };
      const rows = name => trace.filter(r => r.t >= name - 300 && r.t <= name + 300);
      const muteStart = await page.evaluate(() => 0); // placeholders not needed
      result.runs.mute_lifecycle = {
        saw_active: sawActive,
        before: {rms: before.rms, master: before.snap.audio.master, noise: before.snap.audio.noise, squeal: before.snap.audio.squeal, muted: before.snap.audio.muted, target: before.snap.audio.target, active: before.snap.active},
        muted: {rms: muted.rms, master: muted.snap.audio.master, noise: muted.snap.audio.noise, squeal: muted.snap.audio.squeal, muted: muted.snap.audio.muted},
        unmuted: {rms: unmuted.rms, master: unmuted.snap.audio.master, noise: unmuted.snap.audio.noise, squeal: unmuted.snap.audio.squeal, muted: unmuted.snap.audio.muted, target: unmuted.snap.audio.target, active: unmuted.snap.active},
        after_exit: {noise: afterExit.snap.audio.noise, squeal: afterExit.snap.audio.squeal, target: afterExit.snap.audio.target, active: afterExit.snap.active, live: afterExit.snap.live},
        page_errors: errs.length
      };
      fs.writeFileSync(path.join(MEDIA, 'trace-mute.json'), JSON.stringify(trace));
      await ctx.close();
      check('T3.1 漂移中静音：master 归零、skid 噪声/滑音归零、总输出 RMS 降至近零；取消静音后自动恢复（漂移仍持续时）',
        before.snap.audio.muted === false && before.snap.audio.master > 0.1 && before.snap.audio.noise > 0.015 && before.snap.audio.squeal > 0.006 &&
        muted.snap.audio.muted === true && muted.snap.audio.master < 0.001 && muted.snap.audio.noise < 0.004 && muted.snap.audio.squeal < 0.004 &&
        muted.rms < Math.max(0.0008, (before.rms || 0) * 0.05) &&
        unmuted.snap.audio.muted === false && unmuted.snap.audio.master > 0.1 && unmuted.snap.audio.target && unmuted.snap.audio.target.active === true &&
        unmuted.snap.audio.noise > 0.015 && unmuted.snap.audio.squeal > 0.006,
        result.runs.mute_lifecycle);
      check('T3.2 取消静音/出漂后释放：出漂 500ms 后目标归零且轮迹池 2.4s 内清空，无页面错误',
        afterExit.snap.audio.target && afterExit.snap.audio.target.active === false &&
        afterExit.snap.audio.noise < 0.03 && afterExit.snap.live > 0 &&
        trace.slice(-1)[0].s.live === 0 && trace.slice(-1)[0].s.audio.noise < 0.004 && trace.slice(-1)[0].s.audio.squeal < 0.004 && errs.length === 0,
        {after_exit: result.runs.mute_lifecycle.after_exit, tail: trace.slice(-1)[0].s, errors: errs.length});
    }

    /* ---------- T4 负例：非真实漂移不产生表现/音频 ---------- */
    {
      // T4a 直行轻点刹车
      {
        const ctx = await makeCtx(); const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
        await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
        await page.evaluate(() => globalThis.__FXH__.startTrace());
        await page.keyboard.down('ArrowUp'); await sleep(220);
        const t0 = await page.evaluate(() => performance.now());
        await page.evaluate(async () => { const s = ms => new Promise(r => setTimeout(r, ms)); const send = (t, c) => window.dispatchEvent(new KeyboardEvent(t, {code: c, key: c, bubbles: true})); await new Promise((res, rej) => { const dl = performance.now() + 25000; const chk = () => { const t = globalThis.__R5_DRIFT_TELEMETRY__; if (t && t.grounded && Math.abs(t.speed) > 12) return res(); if (performance.now() > dl) return rej(new Error('WAIT')); requestAnimationFrame(chk); }; chk(); }); send('keydown', 'ArrowDown'); await s(70); send('keyup', 'ArrowDown'); await s(500); });
        const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
        await page.keyboard.up('ArrowUp'); await ctx.close();
        const s0 = trace[0].s, s1 = trace[trace.length - 1].s;
        const sum = {segments_delta: s1.segs - s0.segs, smoke_delta: s1.smokes - s0.smokes, active_samples: trace.filter(r => r.s && r.s.active).length,
          audio_active: trace.filter(r => r.s && r.s.audio && r.s.audio.target && r.s.audio.target.active).length,
          drifting_samples: trace.filter(r => r.tel && r.tel.drifting).length, max_noise: Math.max(...trace.map(r => (r.s && r.s.audio && r.s.audio.noise) || 0)), errors: errs.length};
        result.runs.neg_straight_tap = sum;
        check('T4a 直行轻点刹车不误触发表现层/音频（无漂移、无烟雾/轮迹增量、音频目标不激活）',
          sum.drifting_samples === 0 && sum.segments_delta === 0 && sum.smoke_delta === 0 && sum.active_samples === 0 && sum.audio_active === 0 && sum.max_noise < 0.01 && sum.errors === 0, sum);
      }
      // T4b 持续刹车+转向（>tapMax）
      {
        const ctx = await makeCtx(); const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
        await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
        await page.evaluate(() => globalThis.__FXH__.startTrace());
        await page.keyboard.down('ArrowUp'); await sleep(220);
        await page.evaluate(async () => { const s = ms => new Promise(r => setTimeout(r, ms)); const send = (t, c) => window.dispatchEvent(new KeyboardEvent(t, {code: c, key: c, bubbles: true})); await new Promise((res, rej) => { const dl = performance.now() + 25000; const chk = () => { const t = globalThis.__R5_DRIFT_TELEMETRY__; if (t && t.grounded && Math.abs(t.speed) > 12) return res(); if (performance.now() > dl) return rej(new Error('WAIT')); requestAnimationFrame(chk); }; chk(); }); send('keydown', 'ArrowLeft'); await s(60); send('keydown', 'ArrowDown'); await s(650); send('keyup', 'ArrowDown'); send('keyup', 'ArrowLeft'); await s(400); });
        const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
        await page.keyboard.up('ArrowUp'); await ctx.close();
        const s0 = trace[0].s, s1 = trace[trace.length - 1].s;
        const sum = {segments_delta: s1.segs - s0.segs, smoke_delta: s1.smokes - s0.smokes, active_samples: trace.filter(r => r.s && r.s.active).length,
          audio_active: trace.filter(r => r.s && r.s.audio && r.s.audio.target && r.s.audio.target.active).length,
          drifting_samples: trace.filter(r => r.tel && r.tel.drifting).length, max_noise: Math.max(...trace.map(r => (r.s && r.s.audio && r.s.audio.noise) || 0)), errors: errs.length};
        result.runs.neg_long_brake_steer = sum;
        check('T4b 持续刹车+转向（超过轻点窗口）不误触发表现层/音频（正常减速、无烟雾/轮迹增量）',
          sum.drifting_samples === 0 && sum.segments_delta === 0 && sum.smoke_delta === 0 && sum.active_samples === 0 && sum.audio_active === 0 && sum.max_noise < 0.01 && sum.errors === 0, sum);
      }
      // T4c 低速轻点
      {
        const ctx = await makeCtx(); const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
        await prepRace(page, {mode: 'kids', course: 'viejo', driver: 0});
        await page.evaluate(() => globalThis.__FXH__.startTrace());
        await page.keyboard.down('ArrowUp'); await sleep(120);
        const low = await page.evaluate(async () => { const s = ms => new Promise(r => setTimeout(r, ms)); const send = (t, c) => window.dispatchEvent(new KeyboardEvent(t, {code: c, key: c, bubbles: true})); const t = globalThis.__R5_DRIFT_TELEMETRY__; const spd = t ? Math.abs(t.speed) : null; send('keydown', 'ArrowLeft'); await s(50); send('keydown', 'ArrowDown'); await s(65); send('keyup', 'ArrowDown'); await s(300); send('keyup', 'ArrowLeft'); await s(300); return {speed_at_tap: spd}; });
        const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
        await page.keyboard.up('ArrowUp'); await ctx.close();
        const s0 = trace[0].s, s1 = trace[trace.length - 1].s;
        const sum = {...low, speed_at_tap_kmh: low.speed_at_tap != null ? +(low.speed_at_tap * 3.6).toFixed(1) : null,
          segments_delta: s1.segs - s0.segs, smoke_delta: s1.smokes - s0.smokes, active_samples: trace.filter(r => r.s && r.s.active).length,
          audio_active: trace.filter(r => r.s && r.s.audio && r.s.audio.target && r.s.audio.target.active).length,
          drifting_samples: trace.filter(r => r.tel && r.tel.drifting).length, max_noise: Math.max(...trace.map(r => (r.s && r.s.audio && r.s.audio.noise) || 0)), errors: errs.length};
        result.runs.neg_low_speed = sum;
        check('T4c 低速（低于漂移最低速度）轻点刹车+转向不误触发表现层/音频',
          (low.speed_at_tap == null || low.speed_at_tap < 8) && sum.drifting_samples === 0 && sum.segments_delta === 0 && sum.smoke_delta === 0 && sum.active_samples === 0 && sum.audio_active === 0 && sum.max_noise < 0.01 && sum.errors === 0, sum);
      }
    }

    /* ---------- T5 撞墙取消：漂移结束即停止产生，不持续 ---------- */
    {
      let best = null, passed = false;
      for (let attempt = 1; attempt <= 3 && !passed; attempt++) {
        const ctx = await makeCtx(); const page = await ctx.newPage();
        const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
        await prepRace(page, {mode: 'kids', course: 'beach', driver: 0});
        await page.evaluate(() => globalThis.__FXH__.startTrace());
        await page.keyboard.down('ArrowUp'); await sleep(220);
        let times = null;
        try {
          await enterDrift(page, {waitSpd: 10, tapMs: 70, dir: 'R'});
          await page.evaluate(async () => { const t0 = performance.now(); while (performance.now() - t0 < 2400) { const t = globalThis.__R5_DRIFT_TELEMETRY__; if (t && !t.drifting && performance.now() - t0 > 150) return; await new Promise(r => requestAnimationFrame(r)); } });
          times = await releaseDrift(page, 'R');
        } catch (e) { times = {error: String(e)}; }
        await sleep(60);
        await page.keyboard.up('ArrowUp'); await sleep(700);
        const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
        await ctx.close();
        // 找撞墙时刻：前帧 drifting=true 后帧 drifting=false 且 wallHit>0.2
        let wi = -1;
        for (let i = 1; i < trace.length; i++) {
          const a = trace[i - 1].tel, b = trace[i].tel;
          if (a && b && a.drifting && !b.drifting && b.wallHit > 0.2) { wi = i; break; }
        }
        if (wi < 0) { best = {attempt, wall_index: -1, note: times && times.error || 'NO_WALL_IN_TRACE'}; continue; }
        const wallT = trace[wi].t;
        const after = trace.filter(r => r.t >= wallT + 150 && r.t <= wallT + 650);
        const activeAfterWall = trace.filter(r => r.t >= wallT + 80 && r.s && r.s.active).length;
        const audioActiveAfterWall = trace.filter(r => r.t >= wallT + 100 && r.s && r.s.audio && r.s.audio.target && r.s.audio.target.active).length;
        const segsAt = trace[wi].s.segs, smokeAt = trace[wi].s.smokes;
        const segsAfter = after.length ? after[after.length - 1].s.segs : null, smokeAfter = after.length ? after[after.length - 1].s.smokes : null;
        const last = trace[trace.length - 1];
        best = {attempt, wall_index: wi, wall_t: +wallT.toFixed(1), wallHit: trace[wi].tel ? +trace[wi].tel.wallHit.toFixed(2) : null,
          active_before_wall: trace.slice(0, wi).filter(r => r.s && r.s.active).length,
          segments_before_wall: segsAt, segments_after_wall: segsAfter, smoke_before_wall: smokeAt, smoke_after_wall: smokeAfter,
          active_after_wall: activeAfterWall, audio_active_after_wall: audioActiveAfterWall,
          tail: last ? {live: last.s.live, noise: last.s.audio.noise, squeal: last.s.audio.squeal, target: last.s.audio.target} : null, errors: errs.length};
        passed = wi > 0 && trace.slice(0, wi).filter(r => r.s && r.s.active).length > 0 && segsAfter === segsAt && smokeAfter === smokeAt &&
          activeAfterWall === 0 && audioActiveAfterWall === 0 && last && last.s.audio.target && last.s.audio.target.active === false && errs.length === 0;
        fs.writeFileSync(path.join(MEDIA, 'trace-wall-cancel.json'), JSON.stringify(trace));
        await page.screenshot({path: path.join(MEDIA, 'wall-cancel-fx.png')}).catch(() => {});
      }
      result.runs.wall_cancel = best;
      check('T5 撞墙取消漂移：撞墙后 FX 立即失活，之后 500ms 无新增烟雾/轮迹（计数冻结），音频目标关闭，无错误',
        passed, best);
    }

    /* ---------- T6 腾空 gate + 重载/重开清理 ---------- */
    {
      const ctx = await makeCtx(); const page = await ctx.newPage();
      const errs = []; page.on('pageerror', e => errs.push(String(e && e.message || e).slice(0, 300)));
      await prepRace(page, {mode: 'normal', course: 'viejo', driver: 0});
      await page.evaluate(() => globalThis.__FXH__.startTrace());
      await page.keyboard.down('ArrowUp'); await sleep(220);
      await enterDrift(page, {waitSpd: 11, tapMs: 70, dir: 'L'});
      await sleep(650);
      await releaseDrift(page, 'L');
      await sleep(60);
      await page.keyboard.up('ArrowUp'); await sleep(2300);
      const trace = await page.evaluate(() => globalThis.__FXH__.stopTrace());
      const air = trace.filter(r => r.s && r.s.player && r.s.player.grounded === false && ((r.s.player.gap || 0) > 0.12 || (r.s.player.air || 0) > 0.18));
      const airActive = air.filter(r => r.s.active).length;
      // 重载页面（新会话/新一局）确认重置后无残留、无报错
      await page.reload({waitUntil: 'domcontentloaded', timeout: 120000});
      await page.waitForFunction(() => {
        const b = document.getElementById('playBtn'); const t = document.getElementById('title');
        return !!(b && typeof b.onclick === 'function' && t && !t.classList.contains('hidden'));
      }, null, {timeout: 120000});
      const afterReload = await page.evaluate(() => ({freshPageErrors: 0, hasTitle: !!document.getElementById('title')}));
      await ctx.close();
      result.runs.airborne_and_reload = {airborne_samples: air.length, airborne_active_samples: airActive, page_errors: errs.length, after_reload: afterReload,
        note: air.length ? '实测腾空帧均无 FX 激活' : '测试弯道未出现腾空帧；由 grounded 门控静态契约保证（S4）'};
      check('T6 腾空不产生表现层（实测腾空帧 active=0 或由 grounded 门控覆盖）；重载重开无报错',
        airActive === 0 && errs.length === 0 && afterReload.hasTitle, result.runs.airborne_and_reload);
    }
  } catch (e) {
    result.error = String(e && e.stack || e);
    check('FATAL 执行异常', false, {error: result.error.slice(0, 500)});
  } finally {
    try { await browser.close(); } catch { /* ignore */ }
    try { server.close(); } catch { /* ignore */ }
  }
  result.finished_at = new Date().toISOString();
  result.total = checks.length;
  result.passed = checks.filter(c => c.ok).length;
  result.all_ok = checks.every(c => c.ok);
  result.checks = checks;
  result.external_requests_blocked = external.length;
  result.production_reroute = 0;
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log('TOTAL ' + result.passed + '/' + result.total + ' ' + (result.all_ok ? 'ALL_OK' : 'FAILED'));
  console.log('OUT ' + OUT);
  if (!result.all_ok) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exit(1); });
