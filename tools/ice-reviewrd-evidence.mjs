#!/usr/bin/env node
/**
 * REVIEW-RD 冰川「真实控制驱动」验收证据（v2：单次仿真，逐段批量取帧）
 * ------------------------------------------------------------------
 * 目的（主管 7550696472）：证明是**控制驱动**，不是位移脚本。
 *  · A 直行（无输入） / B 左转（真实 keydown ArrowLeft） / C 右转（真实 keydown ArrowRight）
 *    / D 连续弯道（车道保持控制器输出转向指令，走同一条 steer 通道，不改坐标）
 *  · 逐帧指标全部来自渲染/运动结果：
 *      位移方向（世界坐标差分） vs 车体世界前向（四元数 +Z）→ 蟹行角
 *      航向角 / 转向角 / 前轮世界朝向 vs 车头夹角 / 相机航向滞后 / 车体屏幕包围盒边距
 *  · 输出 evidence/REVIEWRD-*（json + 关键帧 jpg + mp4）
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r33_ice');
const OUT = path.join(ROOT, 'evidence');
const FRAMES = path.join(OUT, 'frames-rd');
const FFMPEG = 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });

const PORT = 8796;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.glb':'model/gltf-binary','.png':'image/png','.jpg':'image/jpeg'};
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url,'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream','cache-control':'no-store'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: CHROME,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text()); });
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&fast=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__?.drive?.realModel() === 'tiger-kart-final.glb', null, { timeout: 30000 });
await page.waitForTimeout(500);

const plan = [
  { id: 'A-straight', label: '直行（无转向输入 1.17s）', frames: 70, keys: null, auto: false, shot: 50 },
  { id: 'B-left', label: '左转（真实 keydown ArrowLeft 0.30s）', frames: 18, keys: [['ArrowLeft', true]], auto: false, shot: 16 },
  { id: 'B-left-release', label: '左转回正（keyup）', frames: 20, keys: [['ArrowLeft', false]], auto: false },
  { id: 'B2-rejoin', label: '车道保持回中线', frames: 150, keys: null, auto: true },
  { id: 'C-right', label: '右转（真实 keydown ArrowRight 0.30s）', frames: 18, keys: [['ArrowRight', true]], auto: false, shot: 16 },
  { id: 'C-right-release', label: '右转回正（keyup）', frames: 20, keys: [['ArrowRight', false]], auto: false },
  { id: 'C2-rejoin', label: '车道保持回中线', frames: 150, keys: null, auto: true },
  { id: 'D-curves', label: '连续弯道（车道保持控制器持续转向 3.2s）', frames: 190, keys: null, auto: true, shot: 120 },
];

await page.evaluate(() => { window.__ICE_CANYON_LAB__.drive.respawn(120); window.__ICE_CANYON_LAB__.drive.captureStart(); });

let fi = 0, prev = null;
const shotUrls = {};
const frames = [];
for (const seg of plan) {
  const out = await page.evaluate(({ seg }) => {
    const api = window.__ICE_CANYON_LAB__;
    api.drive.setAuto(seg.auto);
    const rows = [], urls = [];
    let shotUrl = null;
    for (let i = 0; i < seg.frames; i++) {
      const [url] = api.drive.captureFrames(1, 16.67, i === 0 ? seg.keys : null, false);
      const k = api.drive.kinematics(), b = api.drive.screenBox();
      rows.push({ x: k.pos[0], z: k.pos[1], headingDeg: k.headingDeg, bodyFwdDeg: k.bodyFwdDeg,
        steerDeg: k.steerDeg, wheelLocal: k.wheels.map(w => w.localYaw), wheelWorldDeg: k.wheels.map(w => w.angleDeg),
        v: k.v, laneOff: k.laneOff, camHeadingDeg: k.camHeadingDeg,
        leftPx: b.leftPx, rightPx: b.rightPx, topPx: b.topPx, bottomPx: b.bottomPx, cxPct: b.cxPct, cyPct: b.cyPct });
      urls.push(url);
      if (seg.shot === i) shotUrl = url;
    }
    return { rows, urls, shotUrl };
  }, { seg });

  for (let i = 0; i < out.rows.length; i++) {
    const r = out.rows[i];
    const f = { i: fi, seg: seg.id, segLabel: seg.label, t: +(fi * 16.67 / 1000).toFixed(3), ...r };
    if (prev) {
      const dx = f.x - prev.x, dz = f.z - prev.z, len = Math.hypot(dx, dz);
      f.stepLen = +len.toFixed(4);
      if (len > 1e-6) {
        const vdir = Math.atan2(dx, dz);
        f.velDirDeg = +(vdir * 180 / Math.PI).toFixed(2);
        f.slipDeg = +Math.abs(((f.velDirDeg - f.bodyFwdDeg + 540) % 360) - 180).toFixed(3);
      }
    }
    f.wall = Math.abs(f.laneOff) >= 8.75;
    let rel = f.wheelWorldDeg[0] - f.bodyFwdDeg;
    while (rel > 180) rel -= 360; while (rel < -180) rel += 360;
    f.wheelRelDeg = +rel.toFixed(2);
    frames.push(f);
    prev = f;
    fs.writeFileSync(path.join(FRAMES, `f_${String(f.i).padStart(5, '0')}.jpg`),
      Buffer.from(out.urls[i].split(',')[1], 'base64'));
    fi++;
  }
  if (out.shotUrl) shotUrls[seg.id] = out.shotUrl;
}
await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.captureEnd());

for (const [k, v] of Object.entries(shotUrls)) {
  fs.writeFileSync(path.join(OUT, `REVIEWRD-${k}.jpg`), Buffer.from(v.split(',')[1], 'base64'));
}

const segs = {};
for (const f of frames) {
  const s = segs[f.seg] ??= { n: 0, label: f.segLabel, slipMax: 0, slipSum: 0, slipN: 0, wallFrames: 0,
    leftMin: 1e9, rightMin: 1e9, topMin: 1e9, bottomMin: 1e9, cxMin: 1e9, cxMax: -1e9, cyMin: 1e9, cyMax: -1e9,
    headingStart: f.headingDeg, headingEnd: f.headingDeg, steerMax: 0, wheelRelMax: 0, wheelAbsMax: 0,
    laneMin: 1e9, laneMax: -1e9, camLagMax: 0, vMin: 1e9, vMax: -1e9, stepMax: 0 };
  s.n++;
  s.headingEnd = f.headingDeg;
  if (f.wall) s.wallFrames++;
  else if (f.slipDeg != null) { s.slipMax = Math.max(s.slipMax, f.slipDeg); s.slipSum += f.slipDeg; s.slipN++; }
  if (f.stepLen) s.stepMax = Math.max(s.stepMax, f.stepLen);
  let lag = Math.abs(f.headingDeg - f.camHeadingDeg) % 360; if (lag > 180) lag = 360 - lag;
  s.camLagMax = Math.max(s.camLagMax, lag);
  s.leftMin = Math.min(s.leftMin, f.leftPx); s.rightMin = Math.min(s.rightMin, f.rightPx);
  s.topMin = Math.min(s.topMin, f.topPx); s.bottomMin = Math.min(s.bottomMin, f.bottomPx);
  s.cxMin = Math.min(s.cxMin, f.cxPct); s.cxMax = Math.max(s.cxMax, f.cxPct);
  s.cyMin = Math.min(s.cyMin, f.cyPct); s.cyMax = Math.max(s.cyMax, f.cyPct);
  s.steerMax = Math.max(s.steerMax, Math.abs(f.steerDeg));
  s.wheelRelMax = Math.max(s.wheelRelMax, Math.abs(f.wheelRelDeg));
  s.wheelAbsMax = Math.max(s.wheelAbsMax, ...f.wheelLocal.map(Math.abs));
  s.laneMin = Math.min(s.laneMin, f.laneOff); s.laneMax = Math.max(s.laneMax, f.laneOff);
  s.vMin = Math.min(s.vMin, f.v); s.vMax = Math.max(s.vMax, f.v);
}
for (const s of Object.values(segs)) s.slipMean = +(s.slipSum / Math.max(1, s.slipN)).toFixed(4);
segs['ALL'] = (() => {
  const ns = Object.entries(segs).filter(([k]) => k !== 'ALL').map(([, v]) => v);
  const pick = k => ns.map(v => v[k]);
  return { n: ns.reduce((a, v) => a + v.n, 0), slipMax: Math.max(...pick('slipMax')),
    slipMean: +(ns.reduce((a, v) => a + v.slipSum, 0) / Math.max(1, ns.reduce((a, v) => a + v.slipN, 0))).toFixed(4),
    wallFrames: ns.reduce((a, v) => a + v.wallFrames, 0), leftMin: Math.min(...pick('leftMin')),
    rightMin: Math.min(...pick('rightMin')), topMin: Math.min(...pick('topMin')), bottomMin: Math.min(...pick('bottomMin')),
    cxMin: Math.min(...pick('cxMin')), cxMax: Math.max(...pick('cxMax')), steerMax: Math.max(...pick('steerMax')),
    wheelRelMax: Math.max(...pick('wheelRelMax')), camLagMax: Math.max(...pick('camLagMax')),
    laneMin: Math.min(...pick('laneMin')), laneMax: Math.max(...pick('laneMax')) };
})();

const meta = {
  generatedAt: new Date().toISOString(), frames: frames.length, outFps: 60, simDtMs: 16.67,
  canvasCss: await page.evaluate(() => window.__ICE_CANYON_LAB__.layout.canvasCss()),
  backingStore: await page.evaluate(() => window.__ICE_CANYON_LAB__.layout.backingStore()),
  vehParams: await page.evaluate(() => window.__ICE_CANYON_LAB__.vehParams),
  camParams: await page.evaluate(() => window.__ICE_CANYON_LAB__.camParams),
  wheelNodes: await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.kinematics().wheels.map(w => w.name)),
  errs, segments: segs,
};
fs.writeFileSync(path.join(OUT, 'REVIEWRD-KINEMATICS.json'), JSON.stringify({ ...meta, framesDetail: frames }, null, 1));

const mp4 = path.join(OUT, 'REVIEWRD-ice-drive-real-control.mp4');
const ff = spawnSync(FFMPEG, ['-y', '-framerate', '60', '-i', path.join(FRAMES, 'f_%05d.jpg'),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
  '-vf', 'scale=390:844:flags=lanczos', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
console.log('ffmpeg', ff.status, (ff.stderr || '').trim().split('\n').slice(-2).join(' | '));
console.log(JSON.stringify({ segments: segs, errs, frames: frames.length,
  mp4: fs.existsSync(mp4) ? fs.statSync(mp4).size : null,
  canvas: meta.canvasCss, veh: meta.vehParams, cam: meta.camParams }, null, 1));
await browser.close(); server.close();
