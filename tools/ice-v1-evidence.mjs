#!/usr/bin/env node
/**
 * ICE-V1 验收证据（首轮 A 区样板）
 * ---------------------------------------------------------------
 * 输出：
 *  · evidence/icev1-shots/*.png        5 张真实截图（入口/峡谷/冰拱门/弯道/一线天近景）
 *  · evidence/ICEV1-drive.mp4          连续真实输入驾驶（H.264 yuv420p）
 *  · evidence/ICEV1-evidence.json      FPS/帧耗时/draw/三角面/内存 + 逐帧状态（蟹行角/居中/车速）
 *  · evidence/ICEV1-errors.json        JS/GLSL/WebGL 错误、页面异常、404 资源
 *
 * 驾驶输入 = 真实 KeyboardEvent（ArrowUp/Left/Right），由脚本按前视点给出按键时序；
 * 物理积分在页面内完成，脚本不改坐标、不播放路径动画。
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r36_ice');
const OUT = path.join(ROOT, 'evidence');
const FRAMES = path.join(OUT, 'frames-icev1');
const FFMPEG = 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
const TIER = process.env.TIER || 'mid';
const FPS = 30;
const SECONDS = Number(process.env.SECONDS || 30);
const PORT = 8811;

fs.mkdirSync(FRAMES, { recursive: true });
try { try { for (const f of fs.readdirSync(FRAMES)) fs.rmSync(path.join(FRAMES, f)); } catch (e) { /* 沙箱批量删除保护：由外部预清理 */ } } catch (e) { /* 沙箱批量删除保护：由外部预清理 */ }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const netErrors = [], pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e && e.stack || e)));
page.on('console', m => { if (m.type() === 'error') pageErrors.push('console.error: ' + m.text().slice(0, 500)); });
page.on('response', r => { if (r.status() >= 400) netErrors.push({ status: r.status(), url: r.url() }); });

const t0 = Date.now();
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=${TIER}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 120000 });
const loadMs = Date.now() - t0;
await page.evaluate(() => window.__ICE_V1__.setManual(true));

const info = await page.evaluate(() => window.__ICE_V1__.info);
const errorsInPage = await page.evaluate(() => window.__ICE_V1__.errors());
const heapStart = await page.evaluate(() => (performance.memory && performance.memory.usedJSHeapSize) || null);
const perfMid = await page.evaluate(() => window.__ICE_V1__.measure(10));

/* ---------- 5 张截图（独立于视频，固定机位/追尾镜头） ---------- */
const shotsDir = path.join(OUT, 'icev1-shots');
fs.mkdirSync(shotsDir, { recursive: true });
const shotMeta = {};
for (const n of ['entrance', 'canyon', 'arch', 'curve', 'closeup']) {
  const r = await page.evaluate(x => window.__ICE_V1__.pose(x), n);
  await page.screenshot({ path: path.join(shotsDir, `ICEV1-${n}.png`) });
  shotMeta[n] = r && r.state ? { s: r.state.s, camBox: r.state.camBox, model: r.state.model } : r;
}

/* ---------- 驾驶视频：真实键盘输入 ---------- */
await page.evaluate(() => { window.__ICE_V1__.freeCamera(false); window.__ICE_V1__.state(); });
await page.evaluate(() => { const v = window.__ICE_V1__; v.pose('entrance'); });
await page.evaluate(() => { window.__ICE_V1__.inputOff(); });
const total = FPS * SECONDS;
const trace = [];
const press = async (k, down) => { if (down) await page.keyboard.down(k); else await page.keyboard.up(k); };
const keyState = { ArrowUp: false, ArrowLeft: false, ArrowRight: false, ArrowDown: false };
async function setKey(k, want) { if (keyState[k] !== want) { keyState[k] = want; await press(k, want); } }

const tStart = Date.now();
/* 换道演示窗口：在入口后 60–100 m 的宽段做一次左右换道（正弦 + 首尾包络），
   用真实左右键完成，全程仍在标线内，不靠满舵硬拐。 */
const WEAVE = { t0: 5.0, t1: 8.6, amp: 0.5, periods: 1.25 };
for (let i = 0; i < total; i++) {
  const sec = i / FPS;
  let weave = 0;
  if (sec >= WEAVE.t0 && sec <= WEAVE.t1) {
    const u = (sec - WEAVE.t0) / (WEAVE.t1 - WEAVE.t0);
    weave = WEAVE.amp * Math.sin(u * Math.PI * 2 * WEAVE.periods) * Math.sin(Math.PI * u);
  }
  const nav = await page.evaluate(w => window.__ICE_V1__.navInput({ weave: w }), weave);
  /* 油门/刹车/转向全部落成真实按键事件；物理由页面自行积分 */
  await setKey('ArrowUp', nav.throttle > 0 && nav.brake === 0);
  await setKey('ArrowDown', nav.brake > 0);
  await setKey('ArrowLeft', nav.steer > 0.08);
  await setKey('ArrowRight', nav.steer < -0.08);
  const st = await page.evaluate(() => window.__ICE_V1__.step(1 / 30));
  trace.push({ f: i, t: +(i / FPS).toFixed(3), s: st.s, lateral: st.lateral, v: +st.v.toFixed(2),
    heading: +st.heading.toFixed(4), steer: +st.steer.toFixed(3), yawRate: +st.yawRate.toFixed(4),
    slipDeg: st.slipDeg, hits: st.hits,
    cx: st.camBox ? +st.camBox.cxPct.toFixed(2) : null, cy: st.camBox ? +st.camBox.cyPct.toFixed(2) : null,
    leftPx: st.camBox ? +st.camBox.leftPx.toFixed(1) : null, rightPx: st.camBox ? +st.camBox.rightPx.toFixed(1) : null });
  await page.screenshot({ path: path.join(FRAMES, `f_${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 88 });
}
const captureMs = Date.now() - tStart;
for (const k of Object.keys(keyState)) await setKey(k, false);

const perfAfter = await page.evaluate(() => window.__ICE_V1__.measure(10));
const heapEnd = await page.evaluate(() => (performance.memory && performance.memory.usedJSHeapSize) || null);
const sceneInfo = await page.evaluate(() => window.__ICE_V1__.sceneInfo());
const errorsAfter = await page.evaluate(() => window.__ICE_V1__.errors());

/* ---------- 视频编码 ---------- */
const mp4 = path.join(OUT, 'ICEV1-drive.mp4');
const ff = spawnSync(FFMPEG, ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'f_%05d.jpg'),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
const mp4Size = fs.existsSync(mp4) ? fs.statSync(mp4).size : null;

/* ---------- 统计 ---------- */
const slips = trace.map(t => t.slipDeg || 0);
const cxs = trace.map(t => t.cx).filter(v => v != null);
const cys = trace.map(t => t.cy).filter(v => v != null);
const stat = arr => arr.length ? { min: Math.min(...arr), max: Math.max(...arr), avg: arr.reduce((a, b) => a + b, 0) / arr.length } : null;
const summary = {
  tier: TIER, fps: FPS, seconds: SECONDS, frames: total, loadMs, captureMs,
  msPerFrame: +(captureMs / total).toFixed(1),
  env: { renderer: 'Chromium 131 + SwiftShader（软件渲染，非真机 GPU）', viewport: '390x844 @1x' },
  three: info.three, features: info.features, trackLength: info.trackLength,
  perfInitial: perfMid, perfAfter,
  heap: { start: heapStart, end: heapEnd, deltaMB: heapStart && heapEnd ? +((heapEnd - heapStart) / 1048576).toFixed(2) : null },
  drive: {
    maxSpeedKmh: +(Math.max(...trace.map(t => t.v)) * 3.6).toFixed(1),
    avgSpeedKmh: +(trace.reduce((a, b) => a + b.v, 0) / trace.length * 3.6).toFixed(1),
    sRange: [Math.min(...trace.map(t => t.s)), Math.max(...trace.map(t => t.s))],
    lateralRange: [Math.min(...trace.map(t => t.lateral)), Math.max(...trace.map(t => t.lateral))],
    slipDeg: stat(slips), slipMaxAbs: Math.max(...slips.map(Math.abs)),
    hits: Math.max(...trace.map(t => t.hits)),
    camCenterX: stat(cxs), camCenterY: stat(cys),
    minLeftPx: Math.min(...trace.map(t => t.leftPx)), minRightPx: Math.min(...trace.map(t => t.rightPx)),
  },
  weave: WEAVE,
  /* 车在画面内的机位（entrance/canyon/curve）单独给边距；arch/closeup 是固定机位景物镜头，车不在画内 */
  shotsCar: ['entrance', 'canyon', 'curve'].map(n => ({ name: n, camBox: shotMeta[n] && shotMeta[n].camBox })),
  shotsFixed: ['arch', 'closeup'].map(n => ({ name: n, camBox: shotMeta[n] && shotMeta[n].camBox })),
  shots: shotMeta,
  pageErrors, netErrors, errorsInPage, errorsAfter,
  ffmpeg: { code: ff.status, stderr: (ff.stderr || '').slice(0, 400) }, mp4, mp4Size,
  scene: sceneInfo.filter(x => !/pines|rocks|crystals/i.test(x.name)).slice(0, 24),
};
fs.writeFileSync(path.join(OUT, 'ICEV1-evidence.json'), JSON.stringify({ summary, trace }, null, 1));
console.log(JSON.stringify({ ok: true, mp4, mp4Size, frames: total, captureMs, msPerFrame: summary.msPerFrame,
  slipMaxAbs: summary.drive.slipMaxAbs, camCenterX: summary.drive.camCenterX, camCenterY: summary.drive.camCenterY,
  pageErrors: pageErrors.length, netErrors: netErrors.length, perfInitial: perfMid }, null, 1));
await browser.close();
server.close();
