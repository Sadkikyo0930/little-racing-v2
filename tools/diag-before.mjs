#!/usr/bin/env node
/**
 * 只读诊断（不改候选文件）：对**冻结的 c65780f2 页面原文**注入运行时探针，
 * 用真实 KeyboardEvent 驱动，逐帧记录：
 *   - 车体世界朝向（rotation.y 及由世界矩阵推出的 +Z 前向）
 *   - 实际位移方向（世界坐标差分）
 *   - 两者夹角 = 螃蟹角（slip）
 *   - 相机前向与车体前向夹角
 * 目的：主管 7550696472 要求「先定位根因，不要假定」，本脚本给现状客观数字。
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';

const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r29_ice');   // 冻结 c65780f2 内容
const PORT = 8793;
const PAGE_PATH = '/docs/ice-canyon-lab/index.html';

const probe = `
  _probe: {
    pos: () => driveMesh ? [driveMesh.position.x, driveMesh.position.z] : null,
    yaw: () => driveMesh ? driveMesh.rotation.y : null,
    fwd: () => { if (!driveMesh) return null;
      const v = new T.Vector3(0,0,1).applyQuaternion(driveMesh.quaternion); return [v.x, v.z]; },
    camFwd: () => camFwd ? [camFwd.x, camFwd.z] : null,
    camPos: () => camera.position.toArray(),
    look: () => camLook.toArray(),
    steer: () => (keyState.left ? 1 : 0) - (keyState.right ? 1 : 0),
  },
`;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8',
  '.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg','.md':'text/markdown'};
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end('nf'); }
  if (p === PAGE_PATH) {
    let html = fs.readFileSync(fp, 'utf8');
    if (!html.includes('_probe:')) html = html.replace('  evidence: {screenshot: null', probe + '  evidence: {screenshot: null');
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8','cache-control':'no-store'});
    return res.end(html);
  }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: CHROME,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errs = []; page.on('pageerror', e => errs.push(String(e)));
await page.goto(`http://127.0.0.1:${PORT}${PAGE_PATH}?drive=1&fast=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__ && window.__ICE_CANYON_LAB__._probe, null, { timeout: 30000 });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__.drive.realModel() === 'tiger-kart-final.glb', null, { timeout: 30000 });

// 让仿真按固定步长推进（captureStart 暂停 rAF 驱动），再用 captureFrames 逐帧推进，
// 按键走真实 KeyboardEvent，与手按键盘完全同一路径。
const run = await page.evaluate(async () => {
  const api = window.__ICE_CANYON_LAB__;
  const P = api._probe;
  api.drive.captureStart();
  const frames = [];
  const push = () => {
    const pos = P.pos(), fwd = P.fwd();
    frames.push({ t: frames.length * 16.67, pos, yaw: P.yaw(), fwd, cam: P.camFwd(), steer: P.steer() });
  };
  const step = (n, keys) => {
    api.drive.captureFrames(n, 16.67, keys, false);
    for (let i = 0; i < n; i++) { /* captureFrames 已推进 n 帧，逐帧位置探针需在内部取 */ }
  };
  // captureFrames 一次推 n 帧只回传画面，无法逐帧取值 → 改为逐帧调用（n=1），每帧读探针
  const advance = (n, keys) => {
    for (let i = 0; i < n; i++) { api.drive.captureFrames(1, 16.67, i === 0 ? keys : null, false); push(); }
  };
  advance(30, null);                                  // 直行观察
  advance(60, [['ArrowRight', true]]);                // 持续右打（真实 keydown）
  advance(60, [['ArrowRight', false]]);               // 回正
  advance(60, [['ArrowLeft', true]]);                 // 持续左打
  advance(30, [['ArrowLeft', false]]);
  api.drive.captureEnd();
  return frames;
});

function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
const deg = r => +(r * 180 / Math.PI).toFixed(2);
let worst = { slip: 0, idx: -1 }, sum = 0, n = 0;
for (let i = 1; i < run.length; i++) {
  const dx = run[i].pos[0] - run[i - 1].pos[0], dz = run[i].pos[1] - run[i - 1].pos[1];
  const vlen = Math.hypot(dx, dz);
  if (vlen < 1e-4) continue;
  const vdir = Math.atan2(dx, dz);
  const fdir = Math.atan2(run[i].fwd[0], run[i].fwd[1]);
  const slip = Math.abs(angDiff(vdir, fdir));
  run[i].speed = +(vlen / (16.67 / 1000)).toFixed(2);
  run[i].slipDeg = deg(slip);
  run[i].camVsCar = deg(Math.abs(angDiff(Math.atan2(run[i].cam[0], run[i].cam[1]), fdir)));
  sum += slip; n++;
  if (slip > worst.slip) worst = { slip, idx: i };
}
const pick = [0, 10, 20, 35, 60, 70, 90, 120, 150, 180, 200].filter(i => run[i]).map(i => ({
  i, t: +run[i].t.toFixed(0), yawDeg: deg(run[i].yaw), slipDeg: run[i].slipDeg, camVsCar: run[i].camVsCar,
  speed: run[i].speed, x: +run[i].pos[0].toFixed(2), z: +run[i].pos[1].toFixed(2) }));
console.log(JSON.stringify({
  frames: run.length, meanSlipDeg: deg(sum / n), maxSlipDeg: deg(worst.slip), maxSlipFrame: worst.idx,
  sample: pick, errs,
  // 现状横向控制位移速率：右键按下时 x 位移/秒
  note: 'slip = 实际位移方向 与 车体世界前向 的夹角；>10° 即视觉上「车头与运动方向不一致」'
}, null, 1));
await browser.close(); server.close();
