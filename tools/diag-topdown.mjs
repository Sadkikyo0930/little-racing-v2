#!/usr/bin/env node
/** 只读诊断：俯视图确认赛车是否真的在冰面道路中线（排查 D 段画面「像在雪地上」） */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r33_ice');
const PORT = 8798;
const PAGE = '/docs/ice-canyon-lab/index.html';
const inject = `
  _debug: {
    topDown: (h) => {
      const cam = camera, keepP = cam.position.clone(), keepQ = cam.quaternion.clone();
      const a = carAnchor(new T.Vector3());
      cam.position.set(a.x, h || 60, a.z);
      cam.up.set(0, 0, -1); cam.lookAt(a.x, 0, a.z); cam.updateMatrixWorld(true);
      renderer.render(scene, cam);
      const url = canvas.toDataURL('image/jpeg', 0.92);
      cam.up.set(0, 1, 0);
      cam.position.copy(keepP); cam.quaternion.copy(keepQ); cam.updateMatrixWorld(true);
      renderer.render(scene, cam);
      return url;
    },
    roadInfo: (z) => ({ center: roadCenter(z), lane: driveState.wx - roadCenter(driveState.wz),
      x: driveState.wx, z: driveState.wz, half: ROAD_HALF }),
  },
`;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.glb':'model/gltf-binary'};
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url,'http://x').pathname);
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
  if (p === PAGE) {
    let html = fs.readFileSync(fp, 'utf8');
    if (!html.includes('_debug:')) html = html.replace('  evidence: {screenshot: null', inject + '  evidence: {screenshot: null');
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    return res.end(html);
  }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${PORT}${PAGE}?drive=1&fast=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__?.drive?.realModel() === 'tiger-kart-final.glb', null, { timeout: 30000 });
await page.waitForTimeout(400);

for (const z of [120, -64, -115, -136]) {
  const info = await page.evaluate(async (z) => {
    const api = window.__ICE_CANYON_LAB__;
    api.drive.respawn(z);
    api.drive.captureStart();
    for (let i = 0; i < 3; i++) api.drive.captureFrames(1, 16.67, null, false);
    api.drive.captureEnd();
    const url = api._debug.topDown(55);
    return { info: api._debug.roadInfo(z), url };
  }, z);
  fs.writeFileSync(path.join(ROOT, 'evidence', `DEBUG-top-z${String(z).replace('-','m')}.jpg`),
    Buffer.from(info.url.split(',')[1], 'base64'));
  console.log(z, JSON.stringify(info.info));
}
await browser.close(); server.close();
