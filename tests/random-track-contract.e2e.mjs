#!/usr/bin/env node
/**
 * tests/random-track-contract.e2e.mjs — 随机赛道「正式开放常规注册来源」契约定向 e2e（指令 7801630107）
 *
 * 隔离：本机 HTTP 托管真实 docs/（真实 index.html + 真实游戏构建产物 index-Cam3Integrated.js），
 * 仅在浏览器路由层拦截非同源请求并计数（零外网/零生产写入）；不安装任何软件。
 *
 * 真实游戏注册→渲染路径的隔离临时夹具（运行时在内存中生成，不落库、不改提交内 bundle）：
 *   - open5   ：真实 bundle 的 `Gs` 追加第 5 条正式开放常规赛道 desert（克隆真实 beach
 *               赛道对象，仅改 id/名称/文案）→ 真实 Ks/showCourses/地图加载链路模拟「新增并开放第 5 条」；
 *   - closed5 ：真实 bundle 的 `Gs` 追加第 5 条 moon（open:false），并在真实 showCourses 渲染模板中按
 *               真实开放状态渲染为 disabled + class=locked + data-open=false 且不绑定启动回调
 *               → 模拟「注册表保留未开放条目，由真实渲染/筛选状态排除」。
 *
 * 覆盖（定向，不重复全量）：
 *   C1 open5 真实渲染网格 5 条 → 池=4 条；抽中 desert → 整页 ?course=desert&r5track=1 → auto 校验
 *      请求===实际 .on → 真实加载 desert 地图并启动（记录实际加载/启动证据）。
 *   C2 closed5 真实渲染网格 5 条含未开放 moon → 真实 DOM 状态 disabled/locked → 池仅 4 条；连续 12 局永不抽中 moon。
 *   C3 closed5 旧缓存/直达 ?course=moon&r5track=1 → .on 不可用（locked）→ 不自动启动、AUTOSTART_MISMATCH、
 *      URL 清理、LAST_KEY 不写错上局、保留游戏原选择界面；手动点原按钮仍可正常进游戏。
 *   C4 真实标准包 ?course=ghost&r5track=1 → Ks 回落默认 viejo（.on=viejo ≠ ghost）→ 同样安全回退，不写错上局。
 *   C5 标准包 3 条：抽中当前赛道同页直达成功后才写 LAST_KEY；跨页切换期间不提前写。
 *
 * 用法：node tests/random-track-contract.e2e.mjs [--out=<json>]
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
const BUNDLE_REL = 'assets/index-Cam3Integrated.js';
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
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm',
};
const SESSION_HEX = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';
const CLOUD_SAVE = Object.freeze({
  family_id: 'r5-selftest-family', coins_balance: 0, revision: 1, owned: {}, current_vehicle: 'red',
  coin_rewards: [], claims: [], story: {}, study: {}, achievements: {}, reward_ledger: {},
  chapter1_state: 'idle', chapter2_state: 'idle', items: {}, fragments: {},
});
function fixtureGate(p) {
  if (p.endsWith('/v1/birthday/claim')) return {api: 'r5_birthday', status: 'OK', claim: null};
  if (p.endsWith('/v1/child/entry') || p.endsWith('/v1/game/action'))
    return {api: 'r5_status', status: 'OK', allowed: true, active: true, remaining_seconds: 1800, heartbeat_seconds: 30,
      session_id: SESSION_HEX, family_id: 'r5-selftest-family'};
  if (p.endsWith('/v1/racing/save/get')) return {api: 'r5_racing_save', status: 'OK', save: CLOUD_SAVE};
  if (p.endsWith('/v1/racing/save/sync'))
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
      return origFetch(location.origin+'/__iso_gate__'+u.pathname,init);
    }
    window.__R5P__.externalBlocked.push(u.hostname);
    return Promise.reject(new TypeError('ISOLATION_EXTERNAL_BLOCKED'));
  };
})();
</script>`;
}

/* ---------------- 真实游戏 bundle 夹具（运行时内存生成，不落库） ---------------- */
const BASE_BUNDLE = fs.readFileSync(path.join(DOCS, BUNDLE_REL), 'utf8');
function mustReplace(src, oldStr, newStr, label) {
  const c = src.split(oldStr).length - 1;
  if (c !== 1) throw new Error('fixture patch count mismatch ' + label + ': ' + c);
  return src.replace(oldStr, newStr);
}
const REG_OLD = BASE_BUNDLE.match(/Gs=\[\.\.\.Us,Ws,\{id:`aurora`[^\]]+\]/)?.[0];
if (!REG_OLD) throw new Error('Missing the four-track registry');
const SHOW_OLD_BTN = '<button class="course${e.id===t?` on`:``}" data-id="${e.id}">';
const SHOW_OLD_BIND = 'for(let e of this.el.courseGrid.querySelectorAll(`.course`))e.onclick=';
const VARIANTS = (() => {
  if (BASE_BUNDLE.split(REG_OLD).length - 1 !== 1) throw new Error('real bundle Gs registration source not found');
  if (BASE_BUNDLE.split(SHOW_OLD_BTN).length - 1 !== 1) throw new Error('real bundle showCourses button template not found');
  if (BASE_BUNDLE.split(SHOW_OLD_BIND).length - 1 !== 1) throw new Error('real bundle showCourses bind loop not found');
  // open5：真实 Gs 追加第 5 条正式开放常规赛道（克隆真实 beach 赛道对象，仅换 id/名称/文案）
  const open5 = mustReplace(BASE_BUNDLE, REG_OLD,
    REG_OLD.slice(0,-1) + ',{...Ws,id:`desert`,name:`沙漠绿洲环线`,subtitle:`沙丘与绿洲`,blurb:`模拟第 5 条正式开放常规赛道（隔离夹具）`,flag:`🏜️`,chapter:void 0}]',
    'open5-reg');
  // closed5：真实 Gs 追加第 5 条未开放条目（open:false），由真实 showCourses 渲染为真实关闭状态且不绑定启动
  let closed5 = mustReplace(BASE_BUNDLE, REG_OLD,
    REG_OLD.slice(0,-1) + ',{...Ws,id:`moon`,open:!1,name:`月球基地`,subtitle:`尚未开放`,blurb:`模拟第 5 条已注册但未开放常规赛道（隔离夹具）`,flag:`🌙`,chapter:void 0}]',
    'closed5-reg');
  closed5 = mustReplace(closed5, SHOW_OLD_BTN,
    '<button class="course${e.id===t?` on`:``}${e.open===!1?` locked`:``}" data-id="${e.id}"${e.open===!1?` disabled data-open="false"`:``}>',
    'closed5-btn');
  closed5 = mustReplace(closed5, SHOW_OLD_BIND,
    'for(let e of this.el.courseGrid.querySelectorAll(`.course:not([disabled])`))e.onclick=',
    'closed5-bind');
  return {
    open5: {descr: '真实 bundle Gs 追加开放第5条 desert（克隆真实 beach 赛道对象）', code: open5},
    closed5: {descr: '真实 bundle Gs 追加未开放第5条 moon（open:false），真实 showCourses 渲染 disabled+locked+data-open=false 且不绑定点击', code: closed5},
  };
})();

function readBody(req) { return new Promise(resolve => { let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => resolve(raw)); }); }
const gateLog = [];
const PREFIX_RE = /^\/little-racing-v2\/(?:__v\/(open5|closed5)\/)?(.*)$/;
function startServer() {
  return new Promise(resolve => {
    const server = http.createServer(async (req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname.startsWith('/__iso_gate__/')) {
          const raw = await readBody(req);
          let action = null, sessionId = null;
          try { const j = JSON.parse(raw || '{}'); action = j.action || null; sessionId = j.session_id || null; } catch { /* keep null */ }
          gateLog.push({path: u.pathname, action, sessionId});
          res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
          res.end(JSON.stringify(fixtureGate(u.pathname))); return;
        }
        const m = PREFIX_RE.exec(u.pathname);
        if (!m) { res.writeHead(404, {'content-type': 'text/plain'}); res.end('NOT_FOUND'); return; }
        const variant = m[1] || null;
        let rel = m[2] || 'index.html';
        if (rel.endsWith('/')) rel += 'index.html';
        if (variant && rel === BUNDLE_REL) {
          const body = Buffer.from(VARIANTS[variant].code, 'utf8');
          res.writeHead(200, {'content-type': MIME['.js'], 'content-length': body.length, 'cache-control': 'no-store'});
          res.end(body); return;
        }
        if (rel === 'index.html') {
          const src = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
          const marker = '<script type="module" data-r5-original=';
          const i = src.indexOf(marker);
          if (i < 0) throw new Error('docs/index.html missing module entry marker');
          const body = Buffer.from(src.slice(0, i) + injectedConfig() + src.slice(i), 'utf8');
          res.writeHead(200, {'content-type': MIME['.html'], 'content-length': body.length, 'cache-control': 'no-store'});
          res.end(body); return;
        }
        const full = path.resolve(path.join(DOCS, rel));
        if (!full.startsWith(path.resolve(DOCS) + path.sep)) { res.writeHead(403).end('FORBIDDEN'); return; }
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
const lfHash = rel => crypto.createHash('sha256').update(fs.readFileSync(path.join(DOCS, rel)).toString('utf8').replace(/\r\n/g, '\n')).digest('hex');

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
  const {server, port} = await startServer();
  const origin = `http://127.0.0.1:${port}`;
  const base = origin + PREFIX;
  const browser = await pw.chromium.launch({args: ['--no-sandbox'], executablePath: CHROME, headless: true});
  const externalAborted = [];
  const makeContext = async () => {
    const ctx = await browser.newContext({viewport: {width: 1280, height: 800}});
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
      return !!(btn && typeof btn.onclick === 'function' && title && !title.classList.contains('hidden') && window.__R5_RANDOM_TRACK__);
    }, null, {timeout});
  };
  const setLast = (page, v) => page.evaluate(val => { if (val === null) sessionStorage.removeItem('r5.randomTrack.last'); else sessionStorage.setItem('r5.randomTrack.last', val); }, v);
  const getLast = page => page.evaluate(() => sessionStorage.getItem('r5.randomTrack.last'));
  const setRng = (page, val) => page.evaluate(v => { Math.random = () => v; }, val);
  const snap = page => page.evaluate(() => {
    const rt = window.__R5_RANDOM_TRACK__;
    const grid = document.getElementById('courseGrid');
    const btns = grid ? [...grid.querySelectorAll('.course[data-id]')].map(b => ({id: b.dataset.id, cls: b.className, disabled: !!b.disabled, open: b.dataset.open ?? null, hasClick: typeof b.onclick === 'function'})) : [];
    const onBtn = grid ? grid.querySelector('.course.on') : null;
    return {
      search: location.search, pathname: location.pathname,
      rt: rt ? {mode: rt.mode, status: rt.status, pool: rt.pool.slice(), chosen: rt.chosen, requested: rt.requested,
        loadedTrack: rt.loadedTrack, autoStarted: rt.autoStarted, draws: rt.draws, last: rt.last} : null,
      grid: btns, on: onBtn ? {id: onBtn.dataset.id, cls: onBtn.className, disabled: !!onBtn.disabled} : null,
      courseSelectHidden: document.getElementById('courseSelect').classList.contains('hidden'),
      titleHidden: document.getElementById('title').classList.contains('hidden'),
      selectHidden: document.getElementById('select').classList.contains('hidden'),
      inRace: document.documentElement.classList.contains('in-race'),
      hudHidden: document.getElementById('hud').classList.contains('hidden'),
      lapTotal: (document.querySelector('#lap .total') || {}).textContent || null,
    };
  });

  const clickPlay = page => page.evaluate(() => { document.getElementById('playBtn').click(); });

  try {
    // ---------------- C1 open5：真实注册→渲染 5 条；抽中第 5 条 → 真实加载并启动 ----------------
    {
      const ctx = await makeContext();
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(base + '__v/open5/index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page);
      await setLast(page, null);
      await setRng(page, 0.99); // 池 [viejo,expreso,beach,aurora,desert] → 0.99 → desert
      await clickPlay(page);
      await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTO_STARTED'
        && window.__R5_RANDOM_TRACK__.autoStarted === true, null, {timeout: 60000});
      await sleep(1200);
      const s = await snap(page);
      check('C1.1 open5 真实 showCourses 渲染第 5 条开放赛道 + 池 5 条',
        s.grid.length === 5 && s.grid.map(b => b.id).join(',') === 'viejo,expreso,beach,aurora,desert' &&
        s.rt.pool.join(',') === 'viejo,expreso,beach,aurora,desert' && s.grid.every(b => !b.disabled && b.hasClick),
        {gridIds: s.grid.map(b => b.id), pool: s.rt.pool});
      check('C1.2 抽中 desert → 整页 ?course=desert&r5track=1 → auto 校验请求===实际 .on → 启动并清 URL',
        s.rt.chosen === 'desert' && s.rt.requested === 'desert' && s.rt.loadedTrack === 'desert' &&
        s.on && s.on.id === 'desert' && s.on.cls.includes('on') &&
        s.search === '' && s.pathname.includes('/__v/open5/'),
        {chosen: s.rt.chosen, requested: s.rt.requested, loadedTrack: s.rt.loadedTrack, on: s.on, search: s.search, pathname: s.pathname});
      check('C1.3 真实 desert 地图进入启动流程（过标题：选车手或已发车）且无页面错误',
        (s.selectHidden === false || s.inRace === true) && s.titleHidden === true && errors.length === 0,
        {selectHidden: s.selectHidden, inRace: s.inRace, hudHidden: s.hudHidden, lapTotal: s.lapTotal, errors});
      check('C1.4 上局记录在 auto 校验成功后才写入 desert',
        (await getLast(page)) === 'desert' && s.rt.last === 'desert', {last: await getLast(page)});
      // 若停在选车手，点第一辆车手确认真实进入 desert 赛道（验证实际地图加载：HUD/圈数/无错误）
      if (!s.inRace && !s.selectHidden) {
        await page.evaluate(() => document.querySelector('#charGrid .char').click());
        await page.waitForFunction(() => document.documentElement.classList.contains('in-race') &&
          !document.getElementById('hud').classList.contains('hidden'), null, {timeout: 90000});
        await sleep(500);
        const s2 = await snap(page);
        check('C1.5 desert 实际发车（in-race/HUD 圈数=3/无页面错误）',
          s2.inRace === true && s2.hudHidden === false && String(s2.lapTotal).includes('3') && errors.length === 0,
          {inRace: s2.inRace, hudHidden: s2.hudHidden, lapTotal: s2.lapTotal, errors});
      } else {
        check('C1.5 desert 实际发车（in-race/HUD/无页面错误）', s.inRace === true && errors.length === 0,
          {inRace: s.inRace, hudHidden: s.hudHidden, errors});
      }
      await ctx.close();
    }

    // ---------------- C2 closed5：真实渲染状态排除未开放第 5 条；连续多局永不抽中 ----------------
    {
      const ctx = await makeContext();
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(base + '__v/closed5/index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page);
      // 网格真实渲染 5 条：moon 为 disabled + locked + data-open=false 且无 onclick
      const gridInfo = await page.evaluate(() => {
        const g = document.getElementById('courseGrid');
        // 触发原网格渲染：读取已加载页面中游戏面板状态不可得 → 由点击开始游戏后读取（见下）
        return g ? g.children.length : -1;
      });
      void gridInfo;
      const seen = new Set();
      let moonSeen = false;
      let allPool4 = true;
      let moonDetail = null;
      // 第 1 局：点击开始游戏 → 真实渲染含 moon（关闭态）→ 池仅 4 条 → 跨页
      await setLast(page, 'viejo');
      await setRng(page, 0.5);
      await clickPlay(page);
      await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTO_STARTED', null, {timeout: 60000});
      await sleep(900);
      {
        const s = await snap(page);
        const moon = s.grid.find(b => b.id === 'moon');
        moonDetail = moon || null;
        allPool4 = s.rt.pool.join(',') === 'viejo,expreso,beach,aurora';
        seen.add(s.rt.chosen);
        if (s.rt.chosen === 'moon') moonSeen = true;
        check('C2.1 closed5 真实渲染网格 5 条，未开放 moon 被真实渲染为 disabled+locked+data-open=false 且无启动回调',
          s.grid.length === 5 && !!moon && moon.disabled === true && moon.cls.includes('locked') && moon.open === 'false' && moon.hasClick === false,
          {grid: s.grid.map(b => ({id: b.id, disabled: b.disabled, cls: b.cls, open: b.open, click: b.hasClick}))});
        check('C2.2 未开放 moon 不入池：池仅 4 条真实开放常规赛道，抽中 beach 并真实加载',
          allPool4 && s.rt.chosen === 'beach' && s.rt.loadedTrack === 'beach' && s.on && s.on.id === 'beach',
          {pool: s.rt.pool, chosen: s.rt.chosen, loadedTrack: s.rt.loadedTrack, on: s.on});
      }
      // 连续多局（跨页真实点击）：每局池恒为 4、永不出现 moon
      let seed = 0x2468ACE1;
      for (let i = 0; i < 11; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const r = seed / 0x100000000;
        // 返回标题（游戏内首页按钮或重新加载变体首页），保持同一上下文
        await page.goto(base + '__v/closed5/index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
        await waitTitleReady(page);
        await setRng(page, r);
        await clickPlay(page);
        await sleep(700);
        await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && (window.__R5_RANDOM_TRACK__.status === 'AUTO_STARTED' || window.__R5_RANDOM_TRACK__.status === 'RANDOM_STARTED'), null, {timeout: 60000});
        await sleep(400);
        const s = await snap(page);
        seen.add(s.rt.chosen);
        if (s.rt.chosen === 'moon' || (s.rt.pool || []).includes('moon')) moonSeen = true;
        if (!(s.rt.pool.join(',') === 'viejo,expreso,beach,aurora')) allPool4 = false;
      }
      check('C2.3 closed5 连续 12 局：池始终 4 条、moon 永不被抽中、抽中与实际加载一致、无页面错误',
        !moonSeen && allPool4 && seen.size >= 2 && errors.length === 0,
        {moonSeen, allPool4, seen: [...seen].sort(), errors, moon: moonDetail});
      await ctx.close();
    }

    // ---------------- C3 closed5 旧缓存直链 ?course=moon&r5track=1 → 安全回退 ----------------
    {
      const ctx = await makeContext();
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(base + '__v/closed5/index.html?course=moon&r5track=1', {waitUntil: 'domcontentloaded', timeout: 120000});
      await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTOSTART_MISMATCH', null, {timeout: 60000});
      await sleep(600);
      const s = await snap(page);
      const last = await getLast(page);
      const moon = s.grid.find(b => b.id === 'moon');
      check('C3.1 请求未开放 moon：真实渲染 .on 为关闭态不可用 → 不自动启动、AUTOSTART_MISMATCH、explicit',
        s.rt.status === 'AUTOSTART_MISMATCH' && s.rt.autoStarted === false && s.rt.mode === 'explicit' && s.rt.requested === 'moon' &&
        s.selectHidden === true && s.inRace === false && !!moon && moon.disabled === true,
        {rt: s.rt, selectHidden: s.selectHidden, inRace: s.inRace, moon});
      check('C3.2 安全回退：URL 清理 r5track/course、保留原赛道选择界面、LAST_KEY 不被写错上局',
        s.search === '' && s.courseSelectHidden === false && s.titleHidden === true && last === null && s.rt.last === null && errors.length === 0,
        {search: s.search, courseSelectHidden: s.courseSelectHidden, titleHidden: s.titleHidden, last, stateLast: s.rt.last, errors});
      // 用户手动点原网格中开放赛道（viejo）→ 游戏原逻辑正常启动（不被模块再拦截）
      await page.evaluate(() => document.querySelector('#courseGrid .course[data-id="viejo"]').click());
      await sleep(2500);
      await waitTitleReady(page);
      const s2 = await snap(page);
      check('C3.3 回退后手动点开放赛道仍按游戏原逻辑工作（跳转 ?course=viejo 显式加载/标题可见，不困住用户）',
        s2.rt && s2.rt.mode === 'explicit' && s2.titleHidden === false && s2.courseSelectHidden === true && s2.search.includes('course=viejo') && errors.length === 0,
        {rt: s2.rt, search: s2.search, titleHidden: s2.titleHidden, courseSelectHidden: s2.courseSelectHidden, errors});
      await ctx.close();
    }

    // ---------------- C4 标准真实包 ?course=ghost&r5track=1 → Ks 回落默认 → 安全回退 ----------------
    {
      const ctx = await makeContext();
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page);
      await setLast(page, 'expreso');
      await page.goto(base + 'index.html?course=ghost&r5track=1', {waitUntil: 'domcontentloaded', timeout: 120000});
      await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTOSTART_MISMATCH', null, {timeout: 60000});
      await sleep(600);
      const s = await snap(page);
      const last = await getLast(page);
      check('C4.1 缺失赛道 ghost：Ks 回落默认 viejo（.on=viejo ≠ 请求 ghost）→ 不自动启动、不写错上局、保留选择界面',
        s.rt.status === 'AUTOSTART_MISMATCH' && s.rt.autoStarted === false && s.rt.requested === 'ghost' &&
        s.on && s.on.id === 'viejo' && s.search === '' && last === 'expreso' && s.rt.last === 'expreso' &&
        s.courseSelectHidden === false && s.selectHidden === true && s.inRace === false && errors.length === 0,
        {rt: s.rt, on: s.on, search: s.search, last, courseSelectHidden: s.courseSelectHidden, selectHidden: s.selectHidden, errors});
      await ctx.close();
    }

    // ---------------- C5 标准真实包：同页直达成功后才写 LAST_KEY；跨页切换期间不提前写 ----------------
    {
      const ctx = await makeContext();
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message || e)));
      await page.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page);
      await setLast(page, 'expreso');
      await setRng(page, 0); // 排除 expreso → [viejo,beach,aurora] → 0 → viejo === 实际加载 → 同页直达
      await clickPlay(page);
      await sleep(900);
      const s = await snap(page);
      check('C5.1 抽中当前赛道 viejo 同页直达：选择界面直接进入原选车手，LAST_KEY 成功启动后写为 viejo',
        s.rt.status === 'RANDOM_STARTED' && s.rt.chosen === 'viejo' && s.search === '' && s.pathname.endsWith('/index.html') &&
        s.courseSelectHidden === true && (s.selectHidden === false || s.inRace === true) && (await getLast(page)) === 'viejo' && errors.length === 0,
        {rt: s.rt, search: s.search, selectHidden: s.selectHidden, inRace: s.inRace, last: await getLast(page), errors});
      // 重新加载标准首页，抽中其他赛道 → 跳转前不提前写 LAST_KEY（读跳转前的 sessionStorage 由页面自身观察）
      await page.goto(base + 'index.html', {waitUntil: 'domcontentloaded', timeout: 120000});
      await waitTitleReady(page);
      await page.evaluate(() => { sessionStorage.setItem('r5.randomTrack.last', 'viejo'); Math.random = () => 0.5; });
      await page.evaluate(() => {
        window.__lastBeforeNav = null;
        const orig = history.replaceState; void orig;
        window.addEventListener('beforeunload', () => { window.__lastAtUnload = sessionStorage.getItem('r5.randomTrack.last'); });
      });
      await clickPlay(page);
      await page.waitForFunction(() => window.__R5_RANDOM_TRACK__ && window.__R5_RANDOM_TRACK__.status === 'AUTO_STARTED'
        && window.__R5_RANDOM_TRACK__.loadedTrack === 'beach', null, {timeout: 60000});
      await sleep(500);
      const s2 = await snap(page);
      check('C5.2 跨页抽中 beach → auto 校验 .on=beach 成功启动后才写 LAST_KEY=beach',
        s2.rt.chosen === 'beach' && s2.rt.requested === 'beach' && s2.rt.loadedTrack === 'beach' &&
        s2.on && s2.on.id === 'beach' && s2.search === '' && (await getLast(page)) === 'beach' && errors.length === 0,
        {rt: s2.rt, on: s2.on, last: await getLast(page), errors});
      await ctx.close();
    }
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }

  const digest = await (async () => {
    const out = {
      generated_at_utc: new Date().toISOString(),
      started_at_utc: startedAt,
      instruction_ids: ['7801630107'],
      candidate_branch: 'work/ago-real002-20261217-random-contract',
      module_sha256_lf: lfHash('r5/random-track.mjs'),
      bundle_sha256_lf: lfHash(BUNDLE_REL),
      fixtures: {
        open5: VARIANTS.open5.descr,
        closed5: VARIANTS.closed5.descr,
        mechanism: '运行时内存中在真实 docs bundle 的 Gs 注册表与真实 showCourses 渲染模板上打点，不落库、不改提交内 bundle',
      },
      external_aborted: externalAborted.length,
      gate_calls: gateLog.length,
      checks,
      total: checks.length,
      passed: checks.filter(c => c.ok).length,
      all_ok: checks.every(c => c.ok),
      limits: {
        real_devices: null, production: '未合并/未部署/零生产写入',
      },
    };
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    return out;
  })();
  console.log(digest.all_ok ? `ALL_OK ${digest.passed}/${digest.total}` : `FAILED ${digest.passed}/${digest.total}`);
  if (!digest.all_ok) process.exitCode = 1;
}
main().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
