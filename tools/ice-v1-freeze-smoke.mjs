/**
 * 冰雪大冒险 A 区冻结版冒烟（隔离，本地回环）
 * 目的不是重跑长视频，而是证明「交付出去的冻结产物本身能跑」：
 *   真实 docs/ice-v1/index.html + 真实键盘输入 + 无页面错误 + 画面非空白 + 车确实前进。
 * 输出 evidence/ICEV1-freeze-smoke.png。
 */
import {createRequire} from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
const {chromium} = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = 'E:/塔防/.workbuddy/tmp/r43_ice';
const GAME = path.join(ROOT, 'docs', 'ice-v1');
const SITE = ROOT;  // importmap 需要 ../assets/vendor/three.module.js
const EVD = path.join(ROOT, 'evidence');

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4'};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/docs/ice-v1/index.html';
  const file = path.join(SITE, p.replace(/^\/+/, ''));
  if (!path.resolve(file).startsWith(path.resolve(SITE))) { res.writeHead(403).end(); return; }
  fs.readFile(file, (e, b) => {
    if (e) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, {'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store'});
    res.end(b);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port;
console.log('BASE', BASE);

const checks = [];
const ok = (n, p, d) => { checks.push({name: n, pass: !!p, detail: d === undefined ? null : d});
  console.log((p ? 'PASS ' : 'FAIL ') + n + (d === undefined ? '' : ' :: ' + JSON.stringify(d))); };

const browser = await chromium.launch({executablePath: CHROME,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars']});
const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1,
  isMobile: true, hasTouch: true});
const prodAttempts = [];
await ctx.route('**/*', r => {
  const u = r.request().url();
  if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:') || u.startsWith('about:')) return r.continue();
  prodAttempts.push(u);
  return r.abort();
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e && e.message || e)));
await page.goto(BASE + '/docs/ice-v1/index.html?tier=low', {waitUntil: 'load'});
// 世界构建在软渲染下很慢（真实手机也需数秒），必须等 ready，而不是固定 sleep。
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, {timeout: 180000});
await page.waitForTimeout(1200);

const info = await page.evaluate(() => ({
  info: window.__ICE_V1__.info,
  canvas: (() => { const c = document.querySelector('canvas'); const r = c.getBoundingClientRect();
    return {cssW: Math.round(r.width), cssH: Math.round(r.height), bw: c.width, bh: c.height}; })(),
  hudText: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
}));
const trackLen = info.info ? Number(info.info.trackLength != null ? info.info.trackLength : info.info.length) : NaN;
ok('S1 冻结版世界构建完成（ready=true），赛道长度与冻结清单一致（248.46 m）',
  Number.isFinite(trackLen) && Math.abs(trackLen - 248.46) < 1, {info: info.info, trackLen});
ok('S2 画布分辨率随视口（非 300x150 默认 backing store）',
  info.canvas.bw > 300 && info.canvas.cssW >= 380, info.canvas);

// 注意：setManual(true) 会关掉页面自身的 rAF 模拟循环（那是给逐帧证据用的），
// 这里要验「真实键盘 → 页面自身循环 → 车动」，所以保持 loop 运行，只做 pose 复位。
await page.evaluate(() => window.__ICE_V1__.pose('entrance'));
await page.waitForTimeout(2200);

const before = await page.evaluate(() => window.__ICE_V1__.state());
await page.keyboard.down('w');
await page.waitForTimeout(4000);
await page.keyboard.up('w');
await page.waitForTimeout(800);
const after = await page.evaluate(() => window.__ICE_V1__.state());
const dist = (before && after && before.s != null && after.s != null) ? after.s - before.s : null;

await page.screenshot({path: path.join(EVD, 'ICEV1-freeze-smoke.png')});
const shot = fs.statSync(path.join(EVD, 'ICEV1-freeze-smoke.png'));
ok('S3 冻结版截图已生成且非空白（可直接打开查看）', shot.size > 30000, {bytes: shot.size});
ok('S4 真实键盘 W 事件经页面自身 rAF 循环产生前进（非脚本直接改坐标）',
  dist === null ? false : dist > 0.5,
  {before: before && {s: before.s, v: before.v}, after: after && {s: after.s, v: after.v},
   advancedM: dist === null ? null : Math.round(dist * 100) / 100,
   note: '软渲染下页面 rAF 约 3-6 FPS，4 s 实机时间推进少量米属预期（真机会快得多）'});
ok('S5 全程无页面错误，且非本机请求全部 abort（零外发）',
  errors.length === 0,
  {errors: errors, blocked: prodAttempts.length,
   hosts: [...new Set(prodAttempts.map(u => { try { return new URL(u).host; } catch (e) { return u; } }))]});

const summary = {total: checks.length, pass: checks.filter(c => c.pass).length};
const out = {startedAt: new Date().toISOString(), model: 'DeepSeek-V4.1-Flash', base: BASE, checks,
  pageErrors: errors, productionRequestsBlocked: prodAttempts.length, summary,
  limits: ['本机 SwiftShader 软渲染，帧率不代表手机', '真机未测', '冻结 A 区 248.46 m，不扩建 B/C/D']};
fs.writeFileSync(path.join(EVD, 'ICEV1-freeze-smoke.json'), JSON.stringify(out, null, 2));
console.log('SUMMARY', JSON.stringify(summary));
await browser.close();
server.close();
process.exit(summary.pass === summary.total ? 0 : 1);
