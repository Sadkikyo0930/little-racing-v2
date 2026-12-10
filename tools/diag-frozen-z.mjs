#!/usr/bin/env node
/** 对照：冻结版 c65780f2 页面在 z=-115 的画面（判断「路面发白」是否由本轮改动引入） */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r29_ice');
const PORT = 8799;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.glb':'model/gltf-binary'};
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url,'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&fast=1`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_CANYON_LAB__?.drive?.realModel() === 'tiger-kart-final.glb', null, { timeout: 30000 });
await page.waitForTimeout(400);
const url = await page.evaluate(() => {
  const api = window.__ICE_CANYON_LAB__;
  api.drive.captureStart();
  api.drive.testSetPos(0, -115);
  for (let i = 0; i < 4; i++) api.drive.captureFrames(1, 16.67, null, false);
  const [u] = api.drive.captureFrames(1, 16.67, null, false);
  api.drive.captureEnd();
  return u;
});
fs.writeFileSync('E:/塔防/.workbuddy/tmp/r33_ice/evidence/DEBUG-frozen-zm115.jpg', Buffer.from(url.split(',')[1], 'base64'));
console.log('ok');
await browser.close(); server.close();
