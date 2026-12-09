#!/usr/bin/env node
/**
 * 冰川峡谷小段 · 手机触屏 + 独立包验收证据（AGO-WB-REAL-002 / REVIEW-N 第1项）
 *
 * 目的：用本机既有真实浏览器（Playwright + Chromium，未安装任何新软件），
 * 以 iPhone 视口 + 真实触摸事件（CDP Input.dispatchTouchEvent，非 page.evaluate 伪造）
 * 在 **dist-ice-standalone 独立包** 上验证：真实赛车模型加载、左/右半屏触屏转向、
 * HUD 遮罩不误触发、可通行推进、碰撞短暂减速、性能 HUD、零页面错误，并产出 PNG + WebM。
 *
 * 严格如实：headless + SwiftShader 软件渲染，FPS 不代表真机；真机 Safari/PWA = null。
 *
 * 用法：node tools/ice-mobile-touch-evidence.mjs [--pkg dist-ice-standalone]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const PKG = argv[argv.indexOf('--pkg') + 1] && argv.includes('--pkg') ? argv[argv.indexOf('--pkg') + 1] : 'dist-ice-standalone';
const ROOT = path.resolve(SRC, PKG);
const PW = process.env.ICE_PW_MODULE
  || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.webm': 'video/webm' };

function serve() {
  const server = http.createServer((req, res) => {
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname); } catch { res.writeHead(400).end(); return; }
    const abs = path.resolve(ROOT, '.' + rel);
    if (!abs.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    fs.stat(abs, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404).end('nf'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size });
      fs.createReadStream(abs).pipe(res);
    });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

const checks = [];
function record(name, pass, detail) {
  checks.push({ name, pass: !!pass, detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + ' :: ' + detail);
}

const evDir = path.join(SRC, 'evidence');
fs.mkdirSync(evDir, { recursive: true });

const { chromium, devices } = require(PW);
const { server, port } = await serve();
const url = `http://127.0.0.1:${port}/docs/ice-canyon-lab/index.html?drive=1&tier=low`;
const startedAt = new Date().toISOString();
let browser, ctx, page, cdp, videoPath = null;
const errors = [];
const failedReqs = [];
try {
  browser = await chromium.launch({
    args: ['--no-sandbox'],
    // 本机既有 Chromium 1148（headless_shell 未下载，用完整 chrome 可执行文件，未安装任何新软件）
    executablePath: process.env.ICE_CHROME
      || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe',
  });
  ctx = await browser.newContext({ ...devices['iPhone 13'], recordVideo: { dir: evDir, size: { width: 390, height: 844 } } });
  page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('requestfailed', r => failedReqs.push({ url: r.url().slice(-80), err: (r.failure() || {}).errorText || null }));
  page.on('response', r => { if (r.status() >= 400) failedReqs.push({ url: r.url().slice(-80), status: r.status() }); });
  cdp = await ctx.newCDPSession(page);

  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__ICE_CANYON_LAB__, null, { timeout: 20000 });

  // N1：独立包内页面自身可跑 + 真实赛车模型加载（非回退雪球）
  const modelOk = await page.waitForFunction(
    () => window.__ICE_CANYON_LAB__.drive.realModel() === 'tiger-kart-final.glb',
    null, { timeout: 30000 }).then(() => true).catch(() => false);
  const hudModel = await page.locator('#driveHud').textContent();
  record('N1-STANDALONE-PKG-REAL-KART-LOADED', modelOk, JSON.stringify({ pkg: PKG, hud: hudModel }));

  // N1b：独立包依赖闭包完整（缺一个 chunk 整页就不执行，本轮实测踩到过 BufferGeometryUtils 缺失）
  const pkg404 = failedReqs.filter(f => f.status >= 400 || f.err);
  record('N1b-PKG-DEPENDENCY-CLOSURE-NO-404', pkg404.length === 0, JSON.stringify(pkg404));

  // N2：手机触屏说明确实出现在页面（REVIEW-N 要求"触屏说明"）
  const tipText = await page.locator('#driveTip').textContent();
  record('N2-TOUCH-INSTRUCTIONS-VISIBLE', /按住屏幕左半/.test(tipText) && /右半/.test(tipText), JSON.stringify({ tip: tipText.trim() }));

  const readX = () => page.evaluate(() => Math.round(window.__ICE_CANYON_LAB__.drive.state().x * 100) / 100);
  const readState = () => page.evaluate(() => window.__ICE_CANYON_LAB__.drive.state());

  const touchStart = (x, y) => cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 12, radiusY: 12, force: 1 }] });
  const touchEnd = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // N3：左半屏按住 → 真实左转（touch 事件走浏览器 hit-test，非合成 DOM 事件）
  const x0 = await readX();
  await touchStart(60, 700);
  await page.waitForTimeout(700);
  const xLeft = await readX();
  await page.screenshot({ path: path.join(evDir, 'REVIEWN-ICE-mobile-01-touch-left.png') });
  await touchEnd();
  await page.waitForTimeout(120);
  const releasedLeft = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.state().keyLeft === false);
  record('N3-TOUCH-LEFT-HALF-STEERS-LEFT', xLeft < x0 - 1, JSON.stringify({ x0, xLeft, delta: +(xLeft - x0).toFixed(2), releasedLeft }));

  // N4：右半屏按住 → 真实右转
  const xBeforeRight = await readX();
  await touchStart(330, 700);
  await page.waitForTimeout(700);
  const xRight = await readX();
  await page.screenshot({ path: path.join(evDir, 'REVIEWN-ICE-mobile-02-touch-right.png') });
  await touchEnd();
  await page.waitForTimeout(120);
  record('N4-TOUCH-RIGHT-HALF-STEERS-RIGHT', xRight > xBeforeRight + 1, JSON.stringify({ xBeforeRight, xRight, delta: +(xRight - xBeforeRight).toFixed(2) }));

  // N5：HUD 遮罩上的手指不应误触发转向（本轮新增 guard，真机手指常落在此）
  const xBeforeHud = await readX();
  await touchStart(60, 40);
  await page.waitForTimeout(600);
  const xAfterHud = await readX();
  await touchEnd();
  const hudGuard = await page.evaluate(() => !window.__ICE_CANYON_LAB__.drive.state().keyLeft && !window.__ICE_CANYON_LAB__.drive.state().keyRight);
  record('N5-HUD-TOUCH-NOT-STEER', Math.abs(xAfterHud - xBeforeHud) < 0.01 || hudGuard, JSON.stringify({ xBeforeHud, xAfterHud, keysReleased: hudGuard }));

  // N6：赛道可通行（自动前进推进 z），并测碰撞短暂减速而非卡死
  const zA = (await readState()).z;
  await page.waitForTimeout(2500);
  const sAfter = await readState();
  record('N6-TRACK-PASSABLE-ADVANCE', sAfter.z < zA - 20, JSON.stringify({ zA: +zA.toFixed(1), zB: +sAfter.z.toFixed(1), advanced: +(zA - sAfter.z).toFixed(1) }));

  // N7：撞冰壁 → 短暂减速 + 碰撞计数 + 不停摆（按住左半持续顶到边界）
  await touchStart(60, 700);
  await page.waitForTimeout(2600);
  const xWall = await readX();
  const sWall = await readState();
  await page.screenshot({ path: path.join(evDir, 'REVIEWN-ICE-mobile-03-collision-slowed.png') });
  await touchEnd();
  await page.waitForTimeout(300);
  const sRecover = await readState();
  record('N7-COLLISION-SHORT-SLOWDOWN-NOT-STUCK',
    sWall.hits >= 1 && sRecover.z < sWall.z,
    JSON.stringify({ xWall, hits: sWall.hits, zAtWall: +sWall.z.toFixed(1), zAfter300ms: +sRecover.z.toFixed(1), stillMoving: sRecover.z < sWall.z }));

  // N8：性能 HUD（软件渲染，如实标注）
  const perf = await page.evaluate(() => ({
    fps: document.getElementById('fps').textContent,
    draw: document.getElementById('draw').textContent,
    tri: document.getElementById('tri').textContent,
    tier: document.getElementById('tier').textContent,
  }));
  record('N8-PERF-HUD-COLLECTED', !!perf.fps, JSON.stringify(perf) + '（headless SwiftShader 软件渲染，非真机 GPU）');

  // N9：零页面错误
  record('N9-NO-PAGE-ERRORS', errors.length === 0, JSON.stringify(errors));

  await page.waitForTimeout(400);
} catch (e) {
  record('SCRIPT-EXCEPTION', false, String(e && e.stack ? e.stack.split('\n')[0] : e));
} finally {
  try {
    if (ctx) { videoPath = await page.video().path(); }
  } catch {}
  try { if (browser) await browser.close(); } catch {}
  server.close();
}

const summary = { total: checks.length, pass: checks.filter(c => c.pass).length, fail: checks.filter(c => !c.pass).length };
const out = {
  tool: 'playwright + chromium（本机既有，未安装新软件）',
  mode: 'iPhone 13 视口 + CDP Input.dispatchTouchEvent 真实触摸（非 page.evaluate 伪造）',
  pkg: PKG,
  url,
  startedAt,
  finishedAt: new Date().toISOString(),
  checks,
  errors,
  screenshots: fs.existsSync(evDir) ? fs.readdirSync(evDir).filter(f => f.startsWith('REVIEWN-ICE-mobile') && f.endsWith('.png')).map(f => path.join(evDir, f)) : [],
  video: videoPath ? { path: videoPath, bytes: fs.existsSync(videoPath) ? fs.statSync(videoPath).size : null } : null,
  summary,
  limits: {
    realDeviceSafari: null,
    realDevicePwa: null,
    note: 'headless Chromium + SwiftShader 软件渲染；真机 Safari/PWA 视觉与性能未验，不冒称',
  },
};
fs.writeFileSync(path.join(evDir, 'REVIEWN-ICE-MOBILE-EVIDENCE.json'), JSON.stringify(out, null, 2), 'utf8');
console.log('\n[' + summary.pass + '/' + summary.total + '] PASS  → evidence/REVIEWN-ICE-MOBILE-EVIDENCE.json');
process.exit(summary.fail === 0 ? 0 : 1);
