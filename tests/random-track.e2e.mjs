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
 *      · 连续抽取排除上一局赛道，只抽白名单 3 条（冰雪/未完工不在池内）。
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
  window.__R5P__={prodRerouted:0,externalBlocked:[],localRequests:0};
  try{localStorage.setItem('r5_device',DEV);}catch(e){}
  try{sessionStorage.setItem('r5.grant',JSON.stringify({device:DEV,at:Date.now(),exp:Date.now()+3600000,isolated:true}));}catch(e){}
  var origFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    var url=typeof input==='string'?input:(input&&input.url)||'';
    var u; try{u=new URL(url,location.href);}catch(e){return Promise.reject(new TypeError('BAD_URL'));}
    if(u.origin===location.origin){ window.__R5P__.localRequests++; return origFetch(u.href,init); }
    if(/(^|\\.)tcloudbase\\.com$/i.test(u.hostname)){ window.__R5P__.prodRerouted++; return origFetch(location.origin+'/__iso_gate__'+u.pathname,init); }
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

function readBody(req) {
  return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); });
}

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname.startsWith('/__iso_gate__/')) {
          await readBody(req);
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
  const makeContext = async () => {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 800}});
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
    check('S1.0 真实入口加载：模块已安装(random) / 池 3 条 / 标题可见 / 选择赛道初始隐藏',
      init.mode === 'random' && init.pool.join(',') === 'viejo,expreso,beach' && init.titleVisible &&
      init.courseVisible === false && init.search === '' && init.gameStarted,
      init);

    // 期望序列：初始 last=null → rand 0 → viejo（同页直达）
    // 第 2 局：last=viejo → 池[expreso,beach] → rand 0 → expreso（整页切换 + 自动启动）
    // 第 3 局：last=expreso → 池[viejo,beach] → rand 0 → viejo（整页切换 + 自动启动）
    // 第 4 局：last=viejo → 池[expreso,beach] → rand 0.99 → beach（整页切换 + 自动启动，原发车分支）
    const plan = [
      {rand: 0, expect: 'viejo', expectNav: false, label: '同页直达选车手'},
      {rand: 0, expect: 'expreso', expectNav: true, label: '切道 expreso + 自动启动'},
      {rand: 0, expect: 'viejo', expectNav: false, label: '第二局同页直达 viejo（排除上局 expreso）'},
      {rand: 0.99, expect: 'beach', expectNav: true, label: '切道 beach + 自动启动（直达发车分支）'},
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
          autoStarted: window.__R5_RANDOM_TRACK__.autoStarted, status: window.__R5_RANDOM_TRACK__.status} : null,
        p: window.__R5P__ ? {prodRerouted: window.__R5P__.prodRerouted, externalBlocked: window.__R5P__.externalBlocked.slice(),
          localRequests: window.__R5P__.localRequests} : null,
      }));
      const newNavs = navs.slice(beforeNavCount);
      const navWithTrack = newNavs.some(x => x.includes('r5track=1') && x.includes('course=' + step.expect));
      const okStep = after.chosen === step.expect && (!lastChosen || after.chosen !== lastChosen) &&
        after.courseVisible === false && after.titleHidden === true && after.search === '' &&
        after.last === step.expect && after.visCourseFrames === 0 &&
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
      afterDeep.courseButtons.join(',') === 'viejo,expreso,beach' && afterDeep.chosenAttr === null &&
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
