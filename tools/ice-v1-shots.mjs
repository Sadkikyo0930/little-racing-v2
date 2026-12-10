#!/usr/bin/env node
/** 截取 5 张验收截图（入口/峡谷/冰拱门/弯道/冰体近景） */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r36_ice');
const OUT = path.join(ROOT, 'evidence', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const PORT = 8810;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 780, height: 1688 }, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=${process.argv[2] || 'mid'}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready, null, { timeout: 90000 });
await page.evaluate(() => window.__ICE_V1__.setManual(true));
const out = {};
for (const n of ['entrance', 'canyon', 'arch', 'curve', 'closeup']) {
  const r = await page.evaluate(x => window.__ICE_V1__.pose(x), n);
  await page.screenshot({ path: path.join(OUT, `ICEV1-${n}.png`) });
  out[n] = r.state ? { s: r.state.s, camBox: r.state.camBox, model: r.state.model } : r;
}
console.log(JSON.stringify(out, null, 1));
await browser.close(); server.close();
