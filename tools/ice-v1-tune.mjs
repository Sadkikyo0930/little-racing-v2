#!/usr/bin/env node
/**
 * ICE-V1 驾驶员调参（快速仿真，不渲染、不截图，不产出交付证据）
 * 用法：node tools/ice-v1-tune.mjs
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r36_ice');
const PORT = Number(process.env.PORT || 8821);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp4': 'video/mp4' };
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', e => errs.push(String(e && e.stack || e)));
page.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=mid`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 120000 });

const WP = { t0: 5.0, t1: 8.6, amp: 0.5, periods: 1.25 };
const out = await page.evaluate((wp) => {
  const v = window.__ICE_V1__;
  const rows = [];
  for (const cruise of [17, 19, 21]) {
    for (const gain of [1.0, 1.12, 1.25]) {
      const r = v.simRun(30, 1 / 30, { weavePlan: wp, tune: { cruise, gain } });
      const s = r.samples;
      const worst = s.slice().sort((a, b) => Math.abs(b.lat) - Math.abs(a.lat))[0];
      rows.push({ cruise, gain, endS: r.endS, endV: r.endV, hits: r.hits, maxLatAbs: r.maxLatAbs,
        worstLat: worst.lat, worstT: worst.t, maxSlipAbs: r.maxSlipAbs, maxV: +r.maxV.toFixed(1),
        sAt20: r.sAt20, sAt25: r.sAt25, sAt28: r.sAt28 });
    }
  }
  v.navTune({ cruise: 19, gain: 1.12 });
  const base = v.simRun(30, 1 / 30, { weavePlan: wp });
  const per = base.samples.filter((_, i) => i % 10 === 0).map(x => `${x.t}s s=${x.s} lat=${x.lat} v=${x.v} hit=${x.hits}`);
  return { rows, base: { endS: base.endS, endV: base.endV, hits: base.hits, maxLatAbs: base.maxLatAbs, maxSlipAbs: base.maxSlipAbs }, per };
}, WP);
console.log(JSON.stringify(out.rows, null, 0).replace(/},/g, '},\n'));
console.log('base:', JSON.stringify(out.base));
console.log(out.per.join('\n'));
console.log('pageErrors:', errs.length, errs.slice(0, 2));
await browser.close();
server.close();
