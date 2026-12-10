#!/usr/bin/env node
/** 仅数值调参（不落图）：检查各段车道偏移 / 蟹行角 / 撞墙帧数 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r33_ice');
const PORT = 8797;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.glb':'model/gltf-binary'};
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url,'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errs = []; page.on('pageerror', e => errs.push(String(e)));
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&fast=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__?.drive?.realModel() === 'tiger-kart-final.glb', null, { timeout: 30000 });

const tune = { laneGain: 3.0, yawDamp: 0.35, lookahead: 26 };
const plan = [
  // spawn z=120（该处路面近直线，直行段漂移最小）
  { id: 'A', frames: 70, keys: null, auto: false },
  { id: 'B', frames: 18, keys: [['ArrowLeft', true]], auto: false },
  { id: 'B-re', frames: 20, keys: [['ArrowLeft', false]], auto: false },
  { id: 'B2', frames: 150, keys: null, auto: true },
  { id: 'C', frames: 18, keys: [['ArrowRight', true]], auto: false },
  { id: 'C-re', frames: 20, keys: [['ArrowRight', false]], auto: false },
  { id: 'C2', frames: 150, keys: null, auto: true },
  { id: 'D', frames: 190, keys: null, auto: true },
];
const out = await page.evaluate(({ plan, tune }) => {
  const api = window.__ICE_CANYON_LAB__;
  Object.assign(api.vehParams, tune);
  api.drive.respawn(120); api.drive.captureStart();
  const res = {}; let prev = null;
  for (const seg of plan) {
    api.drive.setAuto(seg.auto);
    const s = { laneMin: 1e9, laneMax: -1e9, wall: 0, slipMax: 0, steerMax: 0, n: 0, hMin: 1e9, hMax: -1e9 };
    for (let i = 0; i < seg.frames; i++) {
      api.drive.captureFrames(1, 16.67, i === 0 ? seg.keys : null, false);
      const k = api.drive.kinematics();
      if (prev) {
        const dx = k.pos[0] - prev[0], dz = k.pos[1] - prev[1], len = Math.hypot(dx, dz);
        if (len > 1e-6 && Math.abs(k.laneOff) < 8.75) {
          const vd = Math.atan2(dx, dz) * 180 / Math.PI;
          let d = Math.abs(((vd - k.bodyFwdDeg + 540) % 360) - 180); s.slipMax = Math.max(s.slipMax, d);
        }
      }
      if (Math.abs(k.laneOff) >= 8.75) s.wall++;
      s.laneMin = Math.min(s.laneMin, k.laneOff); s.laneMax = Math.max(s.laneMax, k.laneOff);
      s.steerMax = Math.max(s.steerMax, Math.abs(k.steerDeg)); s.n++;
      s.hMin = Math.min(s.hMin, k.headingDeg); s.hMax = Math.max(s.hMax, k.headingDeg);
      prev = k.pos;
    }
    res[seg.id] = s;
  }
  api.drive.captureEnd();
  return res;
}, { plan, tune });
console.log(JSON.stringify(out, null, 1));
console.log('errs', errs);
await browser.close(); server.close();
