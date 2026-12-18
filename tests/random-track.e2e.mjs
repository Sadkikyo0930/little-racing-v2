#!/usr/bin/env node
/**
 * tests/random-track.e2e.mjs — 随机赛道入口真实浏览器 e2e（隔离本机，零外网/零生产）
 *
 * 覆盖：
 *   1. 常规入口（无 ?course= / ?chapter=）：点「开始游戏」不再展示「选择赛道」界面；
 *      · 抽中当前赛道（viejo）→ 同页直接进入原选车手界面；
 *      · 抽中其他赛道（expreso / beach）→ 走游戏原 ?course= 整页切换 + r5track=1 自动启动，
 *        自动启动待 bundle 就绪后完成，清理 URL，进入原选车手/发车流程；
 *      · 选择赛道界面在同一任务内完成隐藏：rAF 逐帧采样 0 帧可见；
 *      · 连续抽取排除上一局赛道；池直接读取游戏正式注册表渲染出的开放常规赛道（无固定名单）。
 *   2. 显式深链 ?course=expreso：保持原行为，仍显示原「选择赛道」界面，不抽取不写记录。
 *   3. 故事入口 ?chapter=chapter-02：原逻辑重定向到 ?course=viejo 后保持显式模式（不随机）。
 *   4. 自由探索页面/原入口资源零触碰（服务端静态响应内容核对）。
 *
 * 隔离方式：本机 HTTP 托管真实 docs/，仅在页面最前注入经典脚本声明隔离命名空间/设备/白名单网关，
 * 并将发往生产域名的 fetch 改写为本机 /__iso_gate__ 夹具（返回固定合法结构，不触真实云端）；
 * 所有非本机请求由 Playwright 路由拦截并计数（零外网字节）。
 *
 * 用法：node tests/random-track.e2e.mjs [--out <file.json>]
 * 依赖：本机既有 Playwright + Chromium（不安装软件）；缺失则明确 SKIP（退出码 2）。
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
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.wasm': 'application/wasm', '.txt': 'text/plain', '.webm': 'video/webm', '.mp4': 'video/mp4',
};

const SESSION_HEX = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const CLOUD_SAVE = Object.freeze({
  family_id: 'r5-selftest-family', coins_balance: 0, revision: 1, owned: {}, current_vehicle: 'red',
  coin_rewards: [], claims: [], story: {}, study: {}, achievements: {}, reward_ledger: {},
  chapter1_state: 'idle', chapter2_state: 'idle', items: {}, fragments: {},
});
function fixtureGate(pathname) {
  if (pathname.endsWith('/v1/birthday/claim')) return {api: 'r5_birthday', status: 'OK', claim: null};
  if (pathname.endsWith('/v1/child/entry') || pathname.endsWith('/v1/game/action'))
    return {api: 'r5_status', status: 'OK', allowed: true, active: true, remaining_seconds: 1800,
      heartbeat_seconds: 30, session_id: SESSION_HEX, family_id: 'r5-selftest-family'};
  if (pathname.endsWith('/v1/racing/save/get'))
    return {api: 'r5_racing_save', status: 'OK', save: CLOUD_SAVE};
  if (pathname.endsWith('/v1/racing/save/sync'))
    return {api: 'r5_racing_save', status: 'APPLIED', save: CLOUD_SAVE, revision: 1,
      applied_events: [], duplicate_events: [], rejected_events: [], warnings: []};
  return {error: 'PATH_NOT_ALLOWLISTED', api: 'r5_status', status: 'DENIED'};
}

function injectedConfig() {
  return `<script>
(function(){
  var DEV='iso-device-mom';
  var BASE=location.origin+'/__iso_gate__';
  window.__R5_PREVIEW_NAMESPACE__='mom-phone-01';
  window.__R5_ISOLATED_ORIGIN__=true;
  window.__R5_TEST_BASE_URL__=BASE;
  window.__R5_ALLOWED_TEST_BASES__=[BASE];
  window.__R5_TEST_DEVICE__=DEV;
  window.__R5P__={prodRerouted:0,externalBlocked:[],localRequests:0,actions:[]};
  try{localStorage.setItem('r5_device',DEV);}catch(e){}
  try{sessionStorage.setItem('r5.grant',JSON.stringify({device:DEV,at:Date.now(),exp:Date.now()+3600000,isolated:true}));}catch(e){}
  var origFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    var url=typeof input==='string'?input:(input&&input.url)||'';
    var u; try{u=new URL(url,location.href);}catch(e){return Promise.reject(new TypeError('BAD_URL'));}
    if(u.origin===location.origin){
      window.__R5P__.localRequests++;
      if(u.pathname.indexOf('/v1/game/action')>=0){ var body=String(init&&init.body||''); var act=''; try{act=JSON.parse(body).action||'';}catch(e){} window.__R5P__.actions.push(act); }
      return origFetch(u.href,init);
    }
    if(/(^|\\.)tcloudbase\\.com$/i.test(u.hostname)){
      window.__R5P__.prodRerouted++;
      if(u.pathname.indexOf('/v1/game/action')>=0){ var body2=String(init&&init.body||''); var act2=''; try{act2=JSON.parse(body2).action||'';}catch(e){} window.__R5P__.actions.push('REROUTE:'+act2); }
      return origFetch(location.origin+'/__iso_gate__'+u.pathname,init);
    }
    window.__R5P__.externalBlocked.push(u.hostname);
    return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED'));
  };
})();
</script>`;
}

let indexHtmlCache = null;
function servedIndexHtml() {
  if (indexHtmlCache) return indexHtmlCache;
  const src = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
  const marker = '<script type="module" data-r5-original=';
  const i = src.indexOf(marker);
  if (i < 0) throw new Error('docs/index.html 缺少 module 入口标记');
  indexHtmlCache = src.slice(0, i) + injectedConfig() + src.slice(i);
  return indexHtmlCache;
}

// 动态注册表模拟夹具：仅隔离 e2e 使用；复用真实 docs/r5/random-track.mjs 与真实浏览器 DOM 事件，
// 用一个最小「游戏」实现与正式构建相同的 showCourses(注册表, tp.id, cb) → #courseGrid 渲染/回调契约，
// 模拟新增第 4 条常规赛道的「注册且开放」/「已注册但未开放」两种情况（不改任何正式 bundle）。
function dynamicHarnessHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>dynamic-registry-harness</title>
<style>.hidden{display:none}</style></head><body>
<div id="title"><button id="playBtn" type="button">开始游戏</button></div>
<div id="select" class="hidden"><button class="char" data-i="0">车手</button></div>
<div id="courseSelect" class="hidden"><div id="courseGrid"></div></div>
<script>
(function(){
  var q=new URLSearchParams(location.search);
  var sim=q.get('sim')||'current3';
  var reg=[{id:'viejo',open:true},{id:'expreso',open:true},{id:'beach',open:true}];
  if(sim==='4open') reg.push({id:'desert',open:true});
  if(sim==='4closed') reg.push({id:'moon',open:false});
  window.__SIM_REG__=reg.map(function(r){return r.id+(r.open===false?':closed':'');});
  function ks(s){var p=new URLSearchParams(s).get('course');for(var i=0;i<reg.length;i++){if(reg[i].id===p)return p;}return reg[0].id;}
  var tpId=ks(location.search);
  window.__SIM_TP__=tpId;
  window.__SIM_STARTED__=0; window.__SIM_LOADED__=null; window.__SIM_SHOWSELECT__=0;
  var title=document.getElementById('title'),select=document.getElementById('select'),
      courseSelect=document.getElementById('courseSelect'),grid=document.getElementById('courseGrid'),
      playBtn=document.getElementById('playBtn');
  function showCourses(tp,cb){
    courseSelect.classList.remove('hidden');
    grid.innerHTML='';
    reg.forEach(function(r){
      var b=document.createElement('button');
      b.className='course'+(r.id===tp?' on':'');
      b.dataset.id=r.id;
      b.type='button';
      if(r.open===false){b.disabled=true;b.classList.add('locked');b.dataset.open='false';}
      b.textContent=r.id;
      b.onclick=function(){
        if(r.open===false)return;
        courseSelect.classList.add('hidden');
        cb(r.id);
      };
      grid.appendChild(b);
    });
  }
  playBtn.onclick=function(){
    title.classList.add('hidden');
    showCourses(tpId,function(e){
      if(e!==tpId){ location.search='?course='+encodeURIComponent(e)+(sim!=='current3'?'&sim='+encodeURIComponent(sim):''); return; }
      window.__SIM_STARTED__++;
      window.__SIM_LOADED__=e;
      select.classList.remove('hidden');
    });
  };
})();
</script>
<script type="module">
import {installRandomTrack} from './r5/random-track.mjs';
const st=installRandomTrack();
window.__HARNESS_READY__=true;
window.__HARNESS_STATE__=st;
</script>
</body></html>`;
}

function readBody(req) {
  return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); });
}

const gateLog = [];
function startServer() {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname.startsWith('/__iso_gate__/')) {
          const raw = await readBody(req);
          let action = null, sessionId = null;
          try { const j = JSON.parse(raw || '{}'); action = j.action || null; sessionId = j.session_id || null; } catch { /* keep null */ }
          gateLog.push({ path: u.pathname, action, sessionId, at: gateLog.length });
          const body = JSON.stringify(fixtureGate(u.pathname));
          res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
          res.end(body); return;
        }
        if (!u.pathname.startsWith(PREFIX)) { res.writeHead(404, {'content-type': 'text/plain'}); res.end('NOT_FOUND'); return; }
        let rel = u.pathname.slice(PREFIX.length) || 'index.html';
        if (rel.endsWith('/')) rel += 'index.html';
        if (rel === 'index.html') {
          const body = Buffer.from(servedIndexHtml(), 'utf8');
          res.writeHead(200, {'content-type': MIME['.html'], 'content-length': body.length, 'cache-control': 'no-store'});
          res.end(body); return;
        }
        if (rel === '__dynamic_harness.html') {
          const body = Buffer.from(dynamicHarnessHtml(), 'utf8');
          res.writeHead(200, {'content-type': MIME['.html'], 'content-length': body.length, 'cache-control': 'no-store'});
          res.end(body); return;
        }
        const full = path.resolve(path.join(DOCS, rel));
        if (!full.startsWith(path.resolve(DOCS) + path.sep) && full !== path.resolve(DOCS)) {
          res.writeHead(403).end('FORBIDDEN'); return;
        }
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404, {'content-type': 'text/plain'}); res.end('NOT_FOUND'); return; }
        const body = fs.readFileSync(full);
        res.writeHead(200, {'content-type': MIME[path.extname(rel).toLowerCase()] || 'application/octet-stream',
          'content-length': body.length, 'cache-control': 'no-store'});
        res.end(body);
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
    console.log(JSON.stringify({skipped: true, reason: !pw ? 'PLAYWRIGHT_NOT_FOUND' : 'CHROMIUM_NOT_FOUND',
      started_at: startedAt}));
    process.exitCode = 2; return;
  }

  const checks = [];
  const check = (id, ok, detail) => {
    checks.push({id, ok: !!ok, detail});
    console.log('[' + (ok ? 'PASS' : 'FAIL') + '] ' + id + (detail !== undefined ? ' — ' + JSON.stringify(detail) : ''));
  };

  const {server, port} = await startServer();
  const origin = `http://127.0.0.1:${port}`;
  const base = origin + PREFIX;
  const browser = await pw.chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});

  const externalAborted = [];
  const makeContext = async (opts = {}) => {
    const ctx = await browser.newContext({viewport: opts.viewport || {width: 1280, height: 800}});
    await ctx.addInitScript(() => {
      // 逐帧监测：选择赛道界面是否曾经在「绘制帧」可见（同步隐藏则应为 0 帧）
      window.__visCourseFrames = 0;
      window.__visTitleFrames = 0;
      window.__visSelectFrames = 0;
      requestAnimationFrame(function loop() {
        try {
          const cs = document.getElementById('courseSelect');
          if (cs && !cs.classList.contains('hidden')) window.__visCourseFrames++;
          const t = document.getElementById('title');
          if (t && !t.classList.contains('hidden')) window.__visTitleFrames++;
          const s = document.getElementById('select');
          if (s && !s.classList.contains('hidden')) window.__visSelectFrames++;
        } catch {}
        requestAnimationFrame(loop);
      });
    });
    await ctx.route('**/*', async route => {
      const url = route.request().url();
      let u; try { u = new URL(url); } catch { return route.abort(); }
      if (u.origin === origin) return route.continue();
      externalAborted.push(u.href);
      return route.abort('blockedbyclient');
    });
    return ctx;
  };

  const waitTitleReady = async (page, timeout = 120000) => {
    await page.waitForFunction(() => {
      const btn = document.getElementById('playBtn');
      const title = document.getElementById('title');
      const rt = window.__R5_RANDOM_TRACK__;
      return !!(btn && typeof btn.onclick === 'function' && title && !title.classList.contains('hidden') && rt);
    }, null, {timeout});
  };
  const clickCenter = async (page, sel) => {
    const box = await page.locator(sel).first().boundingBox();
    if (!box) throw new Error('NO_BOX:' + sel);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const setRng = (page, val) => page.evaluate(v => { Math.random = () => v; }, val);

  // ---- S5（指令 7792763775）辅助：真实菜单返回 / 实际加载赛道指纹 / 家长放行与计时 ----
  const startCount = () => gateLog.filter(x => x.action === 'start').length;
  const clickReal = async (page, sel) => {
    const loc = page.locator(sel).first();
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    await loc.click({timeout: 20000});
  };
  const waitRaceStarted = async (page, timeout = 60000) => {
    await page.waitForFunction(() => {
      return document.documentElement.classList.contains('in-race') &&
        !document.getElementById('hud').classList.contains('hidden') &&
        document.getElementById('results').classList.contains('hidden');
    }, null, {timeout});
  };
  const waitRaceResults = async (page, timeout = 150000) => {
    await page.waitForFunction(() => {
      const r = document.getElementById('results');
      return !!(r && !r.classList.contains('hidden'));
    }, null, {timeout});
  };
  const minimapBits = async (page) => page.evaluate(() => {
    const c = document.getElementById('minimap');
    const g = c.getContext('2d');
    if (!g) return {bits: '', w: c.width, h: c.height};
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const N = 22, cw = c.width / N, ch = c.height / N;
    let bits = '';
    for (let gy = 0; gy < N; gy++) {
      for (let gx = 0; gx < N; gx++) {
        let hit = 0;
        const y0 = Math.floor(gy * ch), y1 = Math.min(c.height, Math.floor((gy + 1) * ch));
        const x0 = Math.floor(gx * cw), x1 = Math.min(c.width, Math.floor((gx + 1) * cw));
        for (let y = y0; y < y1 && !hit; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * c.width + x) * 4, r = d[i], gg = d[i + 1], b = d[i + 2], a = d[i + 3];
            // 小地图赛道线 rgba(190,220,240,.9) / 起点白块：高亮低饱和；排除彩色车点
            if (a > 80 && r >= 140 && gg >= 150 && b >= 160 && b >= r - 20) { hit = 1; break; }
          }
        }
        bits += hit ? '1' : '0';
      }
    }
    return {bits, w: c.width, h: c.height};
  });
  const bitsSim = (a, b) => {
    if (!a || !b || a.length !== b.length) return 0;
    let same = 0;
    for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
    return same / a.length;
  };
  const trackState = (page) => page.evaluate(() => {
    const rt = window.__R5_RANDOM_TRACK__;
    const guard = window.__R5_GUARD__;
    let grant = null;
    try { grant = JSON.parse(sessionStorage.getItem('r5.grant') || 'null'); } catch (e) {}
    return {
      url: location.href.replace(location.origin, ''),
      search: location.search,
      docId: window.__S5_DOC_ID__ || null,
      rt: rt ? {version: rt.version, mode: rt.mode, status: rt.status, loadedTrack: rt.loadedTrack, draws: rt.draws, last: rt.last, chosen: rt.chosen} : null,
      dsChosen: document.documentElement.dataset.r5RandomTrack || null,
      titleHidden: document.getElementById('title').classList.contains('hidden'),
      selectVisible: !document.getElementById('select').classList.contains('hidden'),
      courseVisible: !document.getElementById('courseSelect').classList.contains('hidden'),
      inRace: document.documentElement.classList.contains('in-race'),
      resultsVisible: !document.getElementById('results').classList.contains('hidden'),
      lapTotal: document.querySelector('#lap .total') ? document.querySelector('#lap .total').textContent : null,
      guard: guard ? {
        phase: guard.state.phase, locked: guard.isLocked(), expired: guard.isExpired(),
        sessionStarted: guard.state.sessionStarted, failures: guard.state.failures,
        blocked: guard.state.blocked || null,
      } : null,
      grantOk: !!(grant && grant.device === 'iso-device-mom' && Number(grant.exp) > Date.now()),
      visCourseFrames: window.__visCourseFrames,
      actions: window.__R5P__ ? window.__R5P__.actions.slice() : null,
    };
  });
  const raceVisual = (page) => page.evaluate(() => ({
    lap: document.querySelector('#lap .value') ? document.querySelector('#lap .value').textContent : null,
    lapTotal: document.querySelector('#lap .total') ? document.querySelector('#lap .total').textContent : null,
    hudVisible: !document.getElementById('hud').classList.contains('hidden'),
    resultsVisible: !document.getElementById('results').classList.contains('hidden'),
    speed: document.getElementById('speedValue') ? document.getElementById('speedValue').textContent : null,
  }));

  const results = {checks, draws: [], deepLink: null, story: null, external_aborted: externalAborted};

  try {
    /* ---------------- S1：常规入口连续 4 局（同页直达 + 整页切换 + 自动启动） ---------------- */
    const ctx = await makeContext();
    const page = await ctx.newPage();
    const pageErrors = [];
    const navs = [];
    page.on('pageerror', e => pageErrors.push(String(e && e.message || e).slice(0, 200)));
    page.on('framenavigated', f => { if (f === page.mainFrame()) navs.push(f.url()); });

    await page.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
    await waitTitleReady(page);
    const init = await page.evaluate(() => ({
      mode: window.__R5_RANDOM_TRACK__.mode, pool: window.__R5_RANDOM_TRACK__.pool,
      search: location.search, courseVisible: !document.getElementById('courseSelect').classList.contains('hidden'),
      courseButtons: document.querySelectorAll('#courseGrid .course').length,
      titleVisible: !document.getElementById('title').classList.contains('hidden'),
      gameStarted: window.__R5_GAME_STARTED__ === true || !!document.getElementById('playBtn'),
      bundleSame: true,
    }));
    check('S1.0 真实入口加载：模块已安装(random) / 不预置固定池(点击时读游戏网格) / 标题可见 / 选择赛道初始隐藏',
      init.mode === 'random' && Array.isArray(init.pool) && init.pool.length === 0 && init.titleVisible &&
      init.courseVisible === false && init.search === '' && init.gameStarted,
      init);

    // 期望序列：初始 last=null → rand 0 → viejo（同页直达）
    // 第 2 局：last=viejo → 池[expreso,beach,aurora] → rand 0 → expreso（整页切换 + 自动启动）
    // 第 3 局：last=expreso → 池[viejo,beach,aurora] → rand 0 → viejo（整页切换 + 自动启动）
    // 第 4 局：last=viejo → 池[expreso,beach,aurora] → rand 0.5 → beach（整页切换 + 自动启动，原发车分支）
    const plan = [
      {rand: 0, expect: 'viejo', expectNav: false, label: '同页直达选车手'},
      {rand: 0, expect: 'expreso', expectNav: true, label: '切道 expreso + 自动启动'},
      {rand: 0, expect: 'viejo', expectNav: false, label: '第二局同页直达 viejo（排除上局 expreso）'},
      {rand: 0.5, expect: 'beach', expectNav: true, label: '切道 beach + 自动启动（直达发车分支）'},
    ];
    let lastChosen = null;
    for (let i = 0; i < plan.length; i++) {
      const step = plan[i];
      if (i > 0) {
        // 每局重新打开常规入口（同标签页：sessionStorage 保留「上局赛道」记忆）
        await page.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
        await waitTitleReady(page);
      }
      const beforeNavCount = navs.length;
      const pre = await page.evaluate(() => ({
        visCourse: window.__visCourseFrames, last: null,
        search: location.search,
      }));
      await setRng(page, step.rand);
      await clickCenter(page, '#playBtn');
      if (step.expectNav) {
        await page.waitForURL(u => u.search.includes('r5track=1'), {timeout: 30000, waitUntil: 'commit'});
        await page.waitForLoadState('domcontentloaded').catch(() => {});
      }
      // 等待最终状态：抽中赛道记录一致、URL 已清理、原选车手或发车界面出现
      try {
        await page.waitForFunction(({chosen, nav}) => {
          const ds = document.documentElement.dataset.r5RandomTrack;
          const sel = document.getElementById('select');
          const racing = document.documentElement.classList.contains('in-race');
          const cs = document.getElementById('courseSelect');
          const title = document.getElementById('title');
          const uiReady = (sel && !sel.classList.contains('hidden')) || racing;
          return ds === chosen && !location.search.includes('r5track') && !location.search.includes('course=') &&
            uiReady && cs && cs.classList.contains('hidden') && title && title.classList.contains('hidden');
        }, {chosen: step.expect, nav: step.expectNav}, {timeout: 120000});
      } catch (e) {
        const dump = await page.evaluate(() => ({
          url: location.href,
          ds: document.documentElement.dataset.r5RandomTrack || null,
          search: location.search,
          selClass: document.getElementById('select') && document.getElementById('select').className,
          csClass: document.getElementById('courseSelect') && document.getElementById('courseSelect').className,
          titleClass: document.getElementById('title') && document.getElementById('title').className,
          rt: window.__R5_RANDOM_TRACK__ ? JSON.parse(JSON.stringify({mode: window.__R5_RANDOM_TRACK__.mode, status: window.__R5_RANDOM_TRACK__.status, draws: window.__R5_RANDOM_TRACK__.draws, chosen: window.__R5_RANDOM_TRACK__.chosen, autoStarted: window.__R5_RANDOM_TRACK__.autoStarted})) : null,
          visCourse: window.__visCourseFrames, visSelect: window.__visSelectFrames,
          bodySnippet: document.body.innerText.slice(0, 300),
          pageErrors: window.__pageErrors || [],
        })).catch(err => ({evalError: String(err)}));
        console.log('DEBUG_DUMP step', i, JSON.stringify(dump));
        console.log('DEBUG navs', JSON.stringify(navs.slice(beforeNavCount)));
        console.log('DEBUG pageErrors', JSON.stringify(pageErrors));
        throw e;
      }
      await sleep(120);
      const after = await page.evaluate(() => ({
        chosen: document.documentElement.dataset.r5RandomTrack,
        search: location.search,
        last: sessionStorage.getItem('r5.randomTrack.last'),
        courseVisible: !document.getElementById('courseSelect').classList.contains('hidden'),
        visCourseFrames: window.__visCourseFrames,
        selectVisible: !!document.getElementById('select') && !document.getElementById('select').classList.contains('hidden'),
        racing: document.documentElement.classList.contains('in-race'),
        titleHidden: document.getElementById('title').classList.contains('hidden'),
        rt: window.__R5_RANDOM_TRACK__ ? {mode: window.__R5_RANDOM_TRACK__.mode, draws: window.__R5_RANDOM_TRACK__.draws,
          autoStarted: window.__R5_RANDOM_TRACK__.autoStarted, status: window.__R5_RANDOM_TRACK__.status,
          pool: window.__R5_RANDOM_TRACK__.pool.slice(), loadedTrack: window.__R5_RANDOM_TRACK__.loadedTrack} : null,
        p: window.__R5P__ ? {prodRerouted: window.__R5P__.prodRerouted, externalBlocked: window.__R5P__.externalBlocked.slice(),
          localRequests: window.__R5P__.localRequests} : null,
      }));
      const newNavs = navs.slice(beforeNavCount);
      const navWithTrack = newNavs.some(x => x.includes('r5track=1') && x.includes('course=' + step.expect));
      const poolFromGameGrid = after.rt && after.rt.pool.join(',') === 'viejo,expreso,beach,aurora';
      const okStep = after.chosen === step.expect && (!lastChosen || after.chosen !== lastChosen) &&
        after.courseVisible === false && after.titleHidden === true && after.search === '' &&
        after.last === step.expect && after.visCourseFrames === 0 && poolFromGameGrid &&
        (step.expectNav ? navWithTrack : newNavs.length === 0) &&
        (after.selectVisible || after.racing);
      check('S1.' + (i + 1) + ' ' + step.label + ' → 抽中 ' + step.expect + '（选择赛道 0 帧可见）', okStep,
        {chosen: after.chosen, search: after.search, last: after.last, navWithTrack, newNavsCount: newNavs.length,
          selectVisible: after.selectVisible, racing: after.racing, visCourseFrames: after.visCourseFrames,
          rt: after.rt, prodRerouted: after.p && after.p.prodRerouted, externalFetchBlocked: after.p && after.p.externalBlocked.length});
      results.draws.push({round: i + 1, expect: step.expect, expectNav: step.expectNav, ...after,
        navs: newNavs.map(u => u.replace(origin, ''))});
      lastChosen = after.chosen;
      await sleep(80);
    }
    const errs = pageErrors.slice();
    check('S1.5 真实游戏流程无未捕获页面错误 / 零外网 fetch（Google Fonts 等样式请求已被本机路由阻断）',
      errs.length === 0, {pageErrors: errs, externalAbortedCount: externalAborted.length,
        externalHosts: [...new Set(externalAborted.map(u => { try { return new URL(u).host; } catch { return u; } }))]});
    await ctx.close();

    /* ---------------- S2：显式深链 ?course=expreso 保持原行为（显示选择赛道） ---------------- */
    const ctx2 = await makeContext();
    const page2 = await ctx2.newPage();
    const navs2 = [], errs2 = [];
    page2.on('pageerror', e => errs2.push(String(e && e.message || e).slice(0, 200)));
    page2.on('framenavigated', f => { if (f === page2.mainFrame()) navs2.push(f.url()); });
    await page2.goto(base + 'index.html?course=expreso', {waitUntil: 'domcontentloaded', timeout: 120000});
    await waitTitleReady(page2);
    const beforeDeep = await page2.evaluate(() => ({
      mode: window.__R5_RANDOM_TRACK__.mode, status: window.__R5_RANDOM_TRACK__.status,
      last: sessionStorage.getItem('r5.randomTrack.last'),
    }));
    await setRng(page2, 0);
    await clickCenter(page2, '#playBtn');
    await sleep(600);
    const afterDeep = await page2.evaluate(() => ({
      courseVisible: !document.getElementById('courseSelect').classList.contains('hidden'),
      courseButtons: [...document.querySelectorAll('#courseGrid .course')].map(b => b.dataset.id),
      chosenAttr: document.documentElement.dataset.r5RandomTrack || null,
      last: sessionStorage.getItem('r5.randomTrack.last'),
      search: location.search,
      rt: {mode: window.__R5_RANDOM_TRACK__.mode, status: window.__R5_RANDOM_TRACK__.status, draws: window.__R5_RANDOM_TRACK__.draws},
      visCourseFrames: window.__visCourseFrames,
    }));
    const deepNavs = navs2.slice(1);
    const deepOk = beforeDeep.mode === 'explicit' && afterDeep.courseVisible === true &&
      afterDeep.courseButtons.join(',') === 'viejo,expreso,beach,aurora' && afterDeep.chosenAttr === null &&
      afterDeep.last === null && afterDeep.search === '?course=expreso' && afterDeep.rt.draws === 0 &&
      deepNavs.length === 0 && afterDeep.visCourseFrames > 0 && errs2.length === 0;
    check('S2.1 深链 ?course=expreso：不随机/不拦截，原选择赛道界面照常显示且无跳转', deepOk,
      {beforeDeep, afterDeep, deepNavs});
    results.deepLink = {beforeDeep, afterDeep, deepNavs, pageErrors: errs2};
    await ctx2.close();

    /* ---------------- S3：故事入口 ?chapter=chapter-02（未通关第一章 → 原逻辑回落 ?course=viejo，显式模式） ---------------- */
    const ctx3 = await makeContext();
    const page3 = await ctx3.newPage();
    const errs3 = [];
    page3.on('pageerror', e => errs3.push(String(e && e.message || e).slice(0, 200)));
    await page3.goto(base + 'index.html?chapter=chapter-02', {waitUntil: 'domcontentloaded', timeout: 120000});
    await page3.waitForURL(u => u.search === '?course=viejo', {timeout: 60000}).catch(() => {});
    await waitTitleReady(page3);
    const story = await page3.evaluate(() => ({
      search: location.search, mode: window.__R5_RANDOM_TRACK__.mode, status: window.__R5_RANDOM_TRACK__.status,
      last: sessionStorage.getItem('r5.randomTrack.last'),
    }));
    const storyOk = story.search === '?course=viejo' && story.mode === 'explicit' && story.last === null && errs3.length === 0;
    check('S3.1 故事入口 chapter-02 保持原重定向/显式模式，不触发随机抽取', storyOk, story);
    results.story = {...story, pageErrors: errs3};
    await ctx3.close();

    /* ---------------- S4：自由探索等入口原样响应（未被注入/未加载随机模块） ---------------- */
    const ctx4 = await makeContext();
    const page4 = await ctx4.newPage();
    const exploreNames = fs.readdirSync(DOCS).filter(n => /^explore-.*\.html$/.test(n));
    const exploreChecks = [];
    for (const n of exploreNames) {
      const resp = await ctx4.request.get(base + n);
      const body = await resp.text();
      exploreChecks.push({file: n, status: resp.status(), hasRandom: body.includes('random-track') || body.includes('installRandomTrack')});
    }
    check('S4.1 自由探索页面原样 200 提供且不含随机赛道注入',
      exploreChecks.length >= 5 && exploreChecks.every(x => x.status === 200 && x.hasRandom === false),
      {count: exploreChecks.length, anyBad: exploreChecks.filter(x => x.status !== 200 || x.hasRandom)});
    results.explore = exploreChecks;
    await ctx4.close();

    /* ---------------- S5：指令 7792763775 真实菜单返回 + 连续再开赛（实际加载赛道/家长放行/计时） ---------------- */
    // 先采集三条赛道在真实比赛 HUD 中的「实际赛道指纹」：显式深链加载对应赛道 → 原流程开赛 →
    // 读取 HUD 圈数 + 小地图 2D 实际绘制内容（不是随机模块自写的 dataset/状态）。
    const REF = {};
    const refCtx = await makeContext({viewport: {width: 900, height: 600}});
    const refErrors = [];
    for (const id of ['viejo', 'expreso', 'beach', 'aurora']) {
      const p = await refCtx.newPage();
      p.on('pageerror', e => refErrors.push(id + ':' + String(e && e.message || e).slice(0, 160)));
      await p.goto(base + 'index.html?course=' + id, {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(p);
      await clickCenter(p, '#playBtn');
      await p.waitForFunction(() => !document.getElementById('courseSelect').classList.contains('hidden'), null, {timeout: 20000});
      await clickReal(p, '#courseGrid .course[data-id="' + id + '"]');
      await p.waitForFunction(() => {
        const sel = document.getElementById('select');
        return !!(sel && !sel.classList.contains('hidden')) || document.documentElement.classList.contains('in-race');
      }, null, {timeout: 30000});
      const selVisible = await p.evaluate(() => !document.getElementById('select').classList.contains('hidden'));
      if (selVisible) await clickReal(p, '#charGrid .char');
      await waitRaceStarted(p);
      await sleep(400);
      const rv = await raceVisual(p);
      const bits = (await minimapBits(p)).bits;
      REF[id] = {lapTotal: rv.lapTotal, bits, ones: bits.split('').filter(c => c === '1').length};
      await p.close();
    }
    await refCtx.close();
    check('S5.0 实际赛道参考指纹采集（显式加载：viejo 3圈 / expreso 2圈 / beach 3圈 / aurora 2圈，小地图非空）',
      REF.viejo.lapTotal === '3' && REF.expreso.lapTotal === '2' && REF.beach.lapTotal === '3' && REF.aurora.lapTotal === '2' &&
      REF.viejo.ones > 10 && REF.expreso.ones > 10 && REF.beach.ones > 10 && REF.aurora.ones > 10 && refErrors.length === 0,
      {lapTotals: {viejo: REF.viejo.lapTotal, expreso: REF.expreso.lapTotal, beach: REF.beach.lapTotal, aurora: REF.aurora.lapTotal},
        ones: {viejo: REF.viejo.ones, expreso: REF.expreso.ones, beach: REF.beach.ones, aurora: REF.aurora.ones}, refErrors});
    const simToRefs = bits => ({
      viejo: +bitsSim(bits, REF.viejo.bits).toFixed(3),
      expreso: +bitsSim(bits, REF.expreso.bits).toFixed(3),
      beach: +bitsSim(bits, REF.beach.bits).toFixed(3),
      aurora: +bitsSim(bits, REF.aurora.bits).toFixed(3),
    });
    const bestRef = sims => Object.keys(sims).sort((a, b) => sims[b] - sims[a])[0];
    const actualIs = (lapTotal, bits, id) => {
      const sims = simToRefs(bits);
      const best = bestRef(sims);
      const others = Object.keys(sims).filter(k => k !== id).map(k => sims[k]);
      return {ok: lapTotal === REF[id].lapTotal && best === id && sims[id] >= 0.9 && sims[id] - Math.max(...others) >= 0.02,
        sims, best, lapTotal};
    };

    // 测试用虚拟时钟：仅 S5 隔离上下文；只用于把「真实比赛跑完（等待 DNF 结果）」加速，
    // 不改变游戏规则/逻辑，rAF 时间戳与 performance.now 同步缩放以保证 UI 动画一致。
    const ctx5 = await makeContext({viewport: {width: 900, height: 600}});
    await ctx5.addInitScript(() => {
      const realNow = performance.now.bind(performance);
      let vs = 1, vnow = realNow(), lastReal = realNow();
      const bump = () => { const r = realNow(); vnow += (r - lastReal) * vs; lastReal = r; return vnow; };
      Object.defineProperty(window, '__setTimeScale', {value: s => { bump(); vs = Number(s) || 1; }, configurable: true});
      try { Object.defineProperty(performance, 'now', {value: bump, configurable: true}); } catch (e) {}
      try {
        const origRAF = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = cb => origRAF(() => cb(performance.now()));
      } catch (e) {}
    });
    const page5 = await ctx5.newPage();
    const navs5 = [], errors5 = [];
    let loads5 = 0;
    page5.on('pageerror', e => errors5.push(String(e && e.message || e).slice(0, 200)));
    page5.on('framenavigated', f => { if (f === page5.mainFrame()) navs5.push(f.url().replace(origin, '')); });
    page5.on('load', () => loads5++);
    const marker = () => page5.evaluate(() => window.__S5_DOC_ID__ || null);
    const realFlow = {refs: {lapTotals: Object.fromEntries(Object.keys(REF).map(k => [k, REF[k].lapTotal]))}, steps: {}};

    try {
      /* A：从默认入口出发（预置上局轨道 viejo，模拟真实连续游玩）→ 抽中非默认 expreso → 整页切换自动启动 */
      await page5.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page5);
      await page5.evaluate(() => { window.__S5_DOC_ID__ = 'D1-viejo'; sessionStorage.setItem('r5.randomTrack.last', 'viejo'); });
      const A0 = await trackState(page5);
      const startsBeforeA = startCount();
      await setRng(page5, 0);
      await clickCenter(page5, '#playBtn');
      await page5.waitForURL(u => u.search.includes('course=expreso') && u.search.includes('r5track=1'), {timeout: 30000, waitUntil: 'commit'});
      await page5.waitForLoadState('domcontentloaded').catch(() => {});
      await page5.waitForFunction(() => {
        const rt = window.__R5_RANDOM_TRACK__, sel = document.getElementById('select');
        return !!(rt && location.search === '' && document.documentElement.dataset.r5RandomTrack === 'expreso' &&
          ((sel && !sel.classList.contains('hidden')) || document.documentElement.classList.contains('in-race')));
      }, null, {timeout: 120000});
      const A1pre = await trackState(page5);
      const navLenA1 = navs5.length;
      const loadsA1 = loads5;
      const startsA1 = startCount();
      await clickReal(page5, '#charGrid .char');
      await waitRaceStarted(page5);
      await sleep(450);
      const A1race = await trackState(page5);
      const A1rv = await raceVisual(page5);
      const A1act = actualIs(A1rv.lapTotal, (await minimapBits(page5)).bits, 'expreso');
      await page5.evaluate(() => { window.__S5_DOC_ID__ = 'D2-expreso'; window.__setTimeScale(25); });
      const A1actions = A1race.actions || [];
      check('S5.1 常规入口抽中非默认 expreso：整页切到 ?course=expreso&r5track=1 并自动启动；实际加载赛道=expreso（2圈+小地图指纹），家长放行有效/仅一次 start',
        A0.rt.mode === 'random' && A1pre.rt && A1pre.rt.loadedTrack === 'expreso' && A1pre.rt.mode === 'random' &&
        A1pre.courseVisible === false && A1pre.visCourseFrames === 0 &&
        A1act.ok && A1race.guard && A1race.guard.phase === 'playing' && !A1race.guard.locked && !A1race.guard.expired &&
        A1race.guard.sessionStarted === true && A1race.guard.failures === 0 && A1race.grantOk === true &&
        (startsA1 - startsBeforeA) === 1 && A1actions.filter(x => /start$/.test(x)).length === 1,
        {A0rt: A0.rt, A1pre: {rt: A1pre.rt, courseVisible: A1pre.courseVisible, visCourseFrames: A1pre.visCourseFrames, selectVisible: A1pre.selectVisible},
          A1race: {rt: A1race.rt, guard: A1race.guard, grantOk: A1race.grantOk, actions: A1actions},
          actual: A1act, startsDelta: startsA1 - startsBeforeA, navs: navs5.slice()});
      realFlow.steps.A_expreso = {loadedTrack: A1pre.rt && A1pre.rt.loadedTrack, actual: A1act, guard: A1race.guard, startsDelta: startsA1 - startsBeforeA};

      /* A2：等待真实完赛（AI 完赛后 45s DNF 结算）→ 结果页 → 真实点击「返回首页」验证不重新加载 */
      const tA = Date.now();
      await waitRaceResults(page5);
      const waitAms = Date.now() - tA;
      const resTextA = await page5.evaluate(() => document.getElementById('results').innerText.slice(0, 220));
      const A2 = await trackState(page5);
      const startsA2 = startCount();
      const loadsBeforeHomeA = loads5;
      const navLenBeforeHomeA = navs5.length;
      await clickReal(page5, '#homeBtn');
      await page5.waitForFunction(() => { const t = document.getElementById('title'); return !!(t && !t.classList.contains('hidden')); }, null, {timeout: 20000});
      await sleep(450);
      const A3 = await trackState(page5);
      const A3mark = await marker();
      const startsA3 = startCount();
      const homeNoReloadA = A3mark === 'D2-expreso' && navs5.length === navLenBeforeHomeA && loads5 === loadsBeforeHomeA;
      check('S5.2 expreso 真实完赛→结果页→点击 #homeBtn：游戏内返回菜单不重新加载；标题重现；家长放行仍有效；返回菜单不重复 start 计时',
        waitAms > 0 && /返回首页/.test(resTextA) && /再来一局/.test(resTextA) &&
        A2.docId === 'D2-expreso' && A2.resultsVisible === true && startsA2 === startsA1 &&
        homeNoReloadA && A3.titleHidden === false && A3.resultsVisible === false && A3.courseVisible === false &&
        A3.rt && A3.rt.loadedTrack === 'expreso' && A3.rt.mode === 'random' &&
        A3.guard && A3.guard.phase === 'playing' && !A3.guard.locked && !A3.guard.expired && A3.guard.sessionStarted === true && A3.grantOk === true &&
        startsA3 === startsA1,
        {waitAms, resText: resTextA.slice(0, 80), A2doc: A2.docId, A2results: A2.resultsVisible, homeNoReloadA,
          A3: {titleHidden: A3.titleHidden, rt: A3.rt, guard: A3.guard, grantOk: A3.grantOk, docId: A3mark},
          starts: {beforeA: startsBeforeA, A1: startsA1, A2: startsA2, A3: startsA3}});
      realFlow.steps.A_home = {waitMs: waitAms, noReload: homeNoReloadA, loadedTrack: A3.rt && A3.rt.loadedTrack, guard: A3.guard, starts: startsA3};

      /* B：返回菜单（未重载、loadedTrack 仍 expreso）后连续再开赛：抽中 beach ≠ loadedTrack → 必须整页切换到 beach */
      await setRng(page5, 0.5);
      await clickCenter(page5, '#playBtn');
      await page5.waitForURL(u => u.search.includes('course=beach') && u.search.includes('r5track=1'), {timeout: 30000, waitUntil: 'commit'});
      await page5.waitForLoadState('domcontentloaded').catch(() => {});
      await page5.waitForFunction(() => {
        const rt = window.__R5_RANDOM_TRACK__, sel = document.getElementById('select');
        return !!(rt && location.search === '' && document.documentElement.dataset.r5RandomTrack === 'beach' &&
          ((sel && !sel.classList.contains('hidden')) || document.documentElement.classList.contains('in-race')));
      }, null, {timeout: 120000});
      const Bpre = await trackState(page5);
      const startsB1 = startCount();
      await clickReal(page5, '#charGrid .char');
      await waitRaceStarted(page5);
      await sleep(450);
      const Brace = await trackState(page5);
      const Brv = await raceVisual(page5);
      const Bact = actualIs(Brv.lapTotal, (await minimapBits(page5)).bits, 'beach');
      await page5.evaluate(() => { window.__S5_DOC_ID__ = 'D3-beach'; window.__setTimeScale(25); });
      check('S5.3 非默认 expreso 返回菜单后连续再开赛：抽中 beach 整页切到 beach 并自动启动；实际加载赛道=beach（3圈+小地图指纹）；新文档仅一次 start、放行有效',
        Bpre.docId === null && Bpre.rt && Bpre.rt.loadedTrack === 'beach' && Bpre.rt.mode === 'random' &&
        Bpre.courseVisible === false && Bpre.visCourseFrames === 0 && Bact.ok &&
        Brace.guard && Brace.guard.phase === 'playing' && !Brace.guard.locked && !Brace.guard.expired &&
        Brace.guard.sessionStarted === true && Brace.guard.failures === 0 && Brace.grantOk === true &&
        (startsB1 - startsA3) === 1 && (Brace.actions || []).filter(x => /start$/.test(x)).length === 1,
        {Bpre: {docId: Bpre.docId, rt: Bpre.rt, courseVisible: Bpre.courseVisible, visCourseFrames: Bpre.visCourseFrames},
          Brace: {rt: Brace.rt, guard: Brace.guard, grantOk: Brace.grantOk, actions: Brace.actions},
          actual: Bact, startsDelta: startsB1 - startsA3, navs: navs5.slice()});
      realFlow.steps.B_beach = {loadedTrack: Bpre.rt && Bpre.rt.loadedTrack, actual: Bact, guard: Brace.guard, startsDelta: startsB1 - startsA3};

      /* B2：beach 完赛 → 返回首页（不重载） */
      const tB = Date.now();
      await waitRaceResults(page5);
      const waitBms = Date.now() - tB;
      const startsB2 = startCount();
      const loadsBeforeHomeB = loads5, navLenBeforeHomeB = navs5.length;
      await clickReal(page5, '#homeBtn');
      await page5.waitForFunction(() => { const t = document.getElementById('title'); return !!(t && !t.classList.contains('hidden')); }, null, {timeout: 20000});
      await sleep(450);
      const B3 = await trackState(page5);
      const B3mark = await marker();
      const homeNoReloadB = B3mark === 'D3-beach' && navs5.length === navLenBeforeHomeB && loads5 === loadsBeforeHomeB;
      check('S5.4 beach 真实完赛→结果页→点击 #homeBtn：不重新加载；标题重现；loadedTrack 仍 beach；家长放行有效；不重复 start',
        waitBms > 0 && homeNoReloadB && B3.titleHidden === false && B3.resultsVisible === false && B3.courseVisible === false &&
        B3.rt && B3.rt.loadedTrack === 'beach' && B3.rt.mode === 'random' &&
        B3.guard && B3.guard.phase === 'playing' && !B3.guard.locked && !B3.guard.expired && B3.guard.sessionStarted === true && B3.grantOk === true &&
        startCount() === startsB2 && startsB2 === startsB1,
        {waitBms, homeNoReloadB, B3: {titleHidden: B3.titleHidden, rt: B3.rt, guard: B3.guard, grantOk: B3.grantOk, docId: B3mark},
          starts: {B1: startsB1, B2: startsB2, B3: startCount()}});
      realFlow.steps.B_home = {waitMs: waitBms, noReload: homeNoReloadB, loadedTrack: B3.rt && B3.rt.loadedTrack, guard: B3.guard};

      /* C：bug 复核核心场景——页面实际加载的是非默认 beach、URL 已被 finishAuto 清空、游戏内返回菜单且未重载；
            令上局记录与 loadedTrack 不同（模拟另一标签页/历史记录），抽中 beach === loadedTrack：
            新逻辑应同页直达 beach（不整页跳转、不弹选择赛道），而不是按空 URL 误判为 viejo 走错分支。 */
      await page5.evaluate(() => sessionStorage.setItem('r5.randomTrack.last', 'viejo'));
      const startsBeforeC = startCount();
      const navLenBeforeC = navs5.length, loadsBeforeC = loads5;
      const drawsBeforeC = B3.rt ? B3.rt.draws : null;
      await setRng(page5, 0.5);
      await clickCenter(page5, '#playBtn');
      await page5.waitForFunction(() => {
        const rt = window.__R5_RANDOM_TRACK__, sel = document.getElementById('select');
        return !!(rt && rt.draws > 0 && document.documentElement.dataset.r5RandomTrack === 'beach' &&
          ((sel && !sel.classList.contains('hidden')) || document.documentElement.classList.contains('in-race')));
      }, null, {timeout: 30000});
      await sleep(350);
      const Cpre = await trackState(page5);
      const Cmark = await marker();
      await clickReal(page5, '#charGrid .char');
      await waitRaceStarted(page5);
      await sleep(450);
      const Crace = await trackState(page5);
      const Crv = await raceVisual(page5);
      const Cact = actualIs(Crv.lapTotal, (await minimapBits(page5)).bits, 'beach');
      const Cmark2 = await marker();
      check('S5.5 非默认 beach 返回菜单后（未重载/URL 无参数）同页直达分支：抽中 beach=loadedTrack → 不跳转不弹选择赛道，实际仍是 beach（非误判 viejo），无重复 start，放行有效',
        Cmark === 'D3-beach' && Cmark2 === 'D3-beach' && navs5.length === navLenBeforeC && loads5 === loadsBeforeC &&
        Cpre.titleHidden === true && Cpre.selectVisible === true && Cpre.courseVisible === false && Cpre.visCourseFrames === 0 &&
        Cpre.rt && Cpre.rt.loadedTrack === 'beach' && Cpre.rt.chosen === 'beach' && Cpre.rt.status === 'RANDOM_STARTED' &&
        Cpre.rt.draws === (drawsBeforeC + 1) && Crace.rt && Crace.rt.loadedTrack === 'beach' && Cact.ok &&
        startCount() === startsBeforeC && Crace.guard && Crace.guard.phase === 'playing' && !Crace.guard.locked && !Crace.guard.expired &&
        Crace.guard.sessionStarted === true && Crace.guard.failures === 0 && Crace.grantOk === true &&
        (Crace.actions || []).filter(x => /start$/.test(x)).length === 1,
        {Cmark, Cmark2, navsDelta: navs5.length - navLenBeforeC, loadsDelta: loads5 - loadsBeforeC,
          Cpre: {titleHidden: Cpre.titleHidden, selectVisible: Cpre.selectVisible, courseVisible: Cpre.courseVisible, visCourseFrames: Cpre.visCourseFrames, rt: Cpre.rt, guard: Cpre.guard},
          Crace: {rt: Crace.rt, guard: Crace.guard, grantOk: Crace.grantOk, actions: Crace.actions},
          actual: Cact, startsDelta: startCount() - startsBeforeC});
      realFlow.steps.C_samePage = {noNav: navs5.length === navLenBeforeC, actual: Cact, guard: Crace.guard, startsDelta: startCount() - startsBeforeC};

      check('S5.6 S5 全程无未捕获页面错误 / 无 gate.html 跳转 / 未出现选择赛道可见帧',
        errors5.length === 0 && !navs5.some(u => /gate\.html/.test(u)) && (await page5.evaluate(() => window.__visCourseFrames)) === 0,
        {errors5, navs5, visCourseFrames: await page5.evaluate(() => window.__visCourseFrames)});
      results.realMenuFlow = {...realFlow, errors: errors5, navs: navs5, loads: loads5, gateStarts: startCount(), gateLogCount: gateLog.length};
    } finally {
      await ctx5.close().catch(() => {});
    }

    /* ---------------- S6：动态注册表（老板 7798996399）真实 Chromium DOM 夹具 ----------------
       复用真实 docs/r5/random-track.mjs；最小假游戏遵守与正式构建相同的注册表 → #courseGrid 渲染契约。
       S6.1 模拟新增第 4 条「注册且开放」(desert)：自动入池、可抽中、真实跳转并加载 desert（与抽中一致）。
       S6.2 模拟新增第 4 条「已注册但未开放」(moon)：永不入池、永不抽中，池仍 3 条。               */
    const ctx6 = await makeContext({viewport: {width: 900, height: 600}});
    const page6 = await ctx6.newPage();
    const errors6 = [];
    page6.on('pageerror', e => errors6.push(String(e && e.message || e).slice(0, 200)));
    const harnessBase = base + '__dynamic_harness.html';
    const harnessState = p => p.evaluate(() => {
      const rt = window.__R5_RANDOM_TRACK__;
      return {
        search: location.search,
        ready: window.__HARNESS_READY__ === true,
        rt: rt ? {mode: rt.mode, status: rt.status, chosen: rt.chosen, last: rt.last, draws: rt.draws,
          loadedTrack: rt.loadedTrack, autoStarted: rt.autoStarted, pool: rt.pool.slice(), version: rt.version} : null,
        ds: document.documentElement.dataset.r5RandomTrack || null,
        started: window.__SIM_STARTED__, loaded: window.__SIM_LOADED__,
        reg: window.__SIM_REG__, tp: window.__SIM_TP__,
        courseVisible: !document.getElementById('courseSelect').classList.contains('hidden'),
        selectVisible: !document.getElementById('select').classList.contains('hidden'),
        titleHidden: document.getElementById('title').classList.contains('hidden'),
      };
    });
    try {
      // S6.1 第 4 条注册且开放
      await page6.goto(harnessBase + '?sim=4open', {waitUntil: 'domcontentloaded', timeout: 60000});
      await page6.waitForFunction(() => window.__HARNESS_READY__ === true, null, {timeout: 15000});
      await page6.evaluate(() => { sessionStorage.setItem('r5.randomTrack.last', 'viejo'); Math.random = () => 0.99; });
      await page6.click('#playBtn');
      await page6.waitForURL(u => u.search.includes('course=desert') && u.search.includes('r5track=1'), {timeout: 15000, waitUntil: 'commit'});
      await page6.waitForLoadState('domcontentloaded').catch(() => {});
      await page6.waitForFunction(() => {
        const rt = window.__R5_RANDOM_TRACK__;
        return !!(rt && rt.autoStarted && location.search.indexOf('course=') < 0 && document.documentElement.dataset.r5RandomTrack === 'desert');
      }, null, {timeout: 15000});
      await page6.evaluate(() => { window.__S6_DOC__ = 'D4-desert'; });
      const O1 = await harnessState(page6);
      // 返回标题（不重载，tp 仍 desert）再抽一次：last=viejo → 排除 viejo 后 0.99 → desert === loaded → 同页直达
      await page6.evaluate(() => {
        document.getElementById('title').classList.remove('hidden');
        document.getElementById('select').classList.add('hidden');
        sessionStorage.setItem('r5.randomTrack.last', 'viejo');
        Math.random = () => 0.99;
      });
      const marchBefore = await page6.evaluate(() => ({started: window.__SIM_STARTED__, doc: window.__S6_DOC__}));
      await page6.click('#playBtn');
      await page6.waitForFunction((n) => window.__SIM_STARTED__ === n + 1, marchBefore.started, {timeout: 10000});
      const O2 = await harnessState(page6);
      const O2mark = await page6.evaluate(() => window.__S6_DOC__ || null);
      check('S6.1 模拟新增第4条「注册且开放」：自动入池 4 条→抽中 desert→整页加载 desert（真实加载=抽中）；返回菜单再抽中同条同页直达',
        O1.rt && O1.rt.pool.join(',') === 'viejo,expreso,beach,desert' && O1.rt.chosen === 'desert' &&
        O1.rt.autoStarted === true && O1.rt.loadedTrack === 'desert' && O1.ds === 'desert' &&
        O1.loaded === 'desert' && O1.started === 1 && O1.tp === 'desert' && O1.search === '?sim=4open' &&
        O2.rt && O2.rt.pool.length === 4 && O2.rt.chosen === 'desert' && O2.rt.status === 'RANDOM_STARTED' &&
        O2.rt.loadedTrack === 'desert' && O2.loaded === 'desert' && O2.started === 2 && O2mark === 'D4-desert' &&
        O2.courseVisible === false && O2.selectVisible === true,
        {O1: {rt: O1.rt, ds: O1.ds, loaded: O1.loaded, started: O1.started, tp: O1.tp, search: O1.search},
          O2: {rt: O2.rt, loaded: O2.loaded, started: O2.started, mark: O2mark, courseVisible: O2.courseVisible, selectVisible: O2.selectVisible}});

      // S6.2 第 4 条已注册但未开放（disabled/locked/data-open=false）
      const p6b = await ctx6.newPage();
      p6b.on('pageerror', e => errors6.push(String(e && e.message || e).slice(0, 200)));
      await p6b.goto(harnessBase + '?sim=4closed', {waitUntil: 'domcontentloaded', timeout: 60000});
      await p6b.waitForFunction(() => window.__HARNESS_READY__ === true, null, {timeout: 15000});
      const closed0 = await p6b.evaluate(() => ({reg: window.__SIM_REG__}));
      await p6b.evaluate(() => { sessionStorage.setItem('r5.randomTrack.last', 'viejo'); Math.random = () => 0.99; });
      await p6b.click('#playBtn');
      await p6b.waitForURL(u => u.search.includes('course=beach') && u.search.includes('r5track=1'), {timeout: 15000, waitUntil: 'commit'});
      await p6b.waitForLoadState('domcontentloaded').catch(() => {});
      await p6b.waitForFunction(() => {
        const rt = window.__R5_RANDOM_TRACK__;
        return !!(rt && rt.autoStarted && location.search.indexOf('course=') < 0 && document.documentElement.dataset.r5RandomTrack === 'beach');
      }, null, {timeout: 15000});
      const C1 = await p6b.evaluate(() => {
        const rt = window.__R5_RANDOM_TRACK__;
        return {rt: rt ? {pool: rt.pool.slice(), chosen: rt.chosen, loadedTrack: rt.loadedTrack, autoStarted: rt.autoStarted, status: rt.status} : null,
          ds: document.documentElement.dataset.r5RandomTrack || null, loaded: window.__SIM_LOADED__, started: window.__SIM_STARTED__,
          search: location.search, reg: window.__SIM_REG__, courseVisible: !document.getElementById('courseSelect').classList.contains('hidden')};
      });
      check('S6.2 模拟新增第4条「已注册但未开放」：不入池（池仍3条）、永不抽中，抽中 beach 并真实加载=抽中',
        closed0.reg.join(',') === 'viejo,expreso,beach,moon:closed' &&
        C1.rt && C1.rt.pool.join(',') === 'viejo,expreso,beach' && C1.rt.chosen === 'beach' &&
        C1.rt.loadedTrack === 'beach' && C1.rt.autoStarted === true && C1.ds === 'beach' &&
        C1.loaded === 'beach' && C1.started === 1 && C1.search === '?sim=4closed',
        {closed0, C1});
      await p6b.close();
      check('S6.3 动态注册夹具全程无未捕获页面错误', errors6.length === 0, {errors6});
      results.dynamicRegistry = {open4: O1, samePage4: O2, closed4: C1, errors: errors6};
    } finally {
      await ctx6.close().catch(() => {});
    }

  } finally {
    await browser.close().catch(() => {});
    await new Promise(r => server.close(r));
  }

  const passed = checks.filter(c => c.ok).length;
  const failed = checks.length - passed;
  const summary = {
    suite: 'random-track-e2e',
    started_at: startedAt, finished_at: new Date().toISOString(),
    node: process.version, chromium: CHROME,
    docs_index_sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(DOCS, 'index.html'))).digest('hex'),
    bundle_sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(DOCS, 'assets/index-Cam3Integrated.js'))).digest('hex'),
    random_track_sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(DOCS, 'r5/random-track.mjs'))).digest('hex'),
    total: checks.length, passed, failed,
    external_aborted_total: externalAborted.length,
    checks, results,
  };
  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), {recursive: true});
    fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
    console.log('evidence written:', OUT);
  }
  console.log(`\n${failed === 0 ? 'ALL_OK' : 'FAILED'} random-track-e2e ${passed}/${checks.length}`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch(e => { console.error('E2E_FATAL', e && e.stack || e); process.exitCode = 1; });
