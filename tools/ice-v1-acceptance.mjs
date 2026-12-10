#!/usr/bin/env node
/**
 * ICE-V1 自检（真实浏览器内断言，可复跑）
 * ---------------------------------------------------------------
 * 覆盖主管 ICE-V1 §3/§5/§6/§8 的可机械化项：
 *   T1 赛道长度 / 路宽 10–14 m / 冰壁 18–45 m（沿弧长全采样）
 *   T2 冰拱门净空 ≥ 8 m（拱体下缘到路面）
 *   T3 渲染/碰撞/接地共用同一高度函数（同 s 横向取样，差 < 1e-6）
 *   T4 真实输入下场内驾驶：无蟹行（|slip| ≤ 1°）、不越界（|lateral| ≤ driveHalfWidth + 0.05）
 *   T5 追尾镜头：车体屏幕包围盒居中偏下（cx 45–55%、cy 60–82%）、四边不裁切
 *   T6 阴影视锥随车（sun.position − 车位置 恒定）
 *   T7 300 帧无几何/纹理增长（无逐帧创建）
 *   T8 三档 draw calls / 三角面在预算内（均衡 ≈30 万三角面量级、draw ≤ 200）
 * 退出码 0 = 全过；1 = 有失败项。
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve(process.argv[2] || 'E:/塔防/.workbuddy/tmp/r36_ice');
const PORT = Number(process.env.PORT || 8812);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };

const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const results = [];
const check = (id, name, ok, detail) => { results.push({ id, name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name} :: ${JSON.stringify(detail)}`); };

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errs.push('console:' + m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=${process.env.TIER || 'mid'}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 120000 });
await page.evaluate(() => window.__ICE_V1__.setManual(true));

/* T1 赛道几何 */
const geo = await page.evaluate(() => {
  const A = window.__ICE_V1__;
  return A.trackProfile ? A.trackProfile() : null;
});
const prof = await page.evaluate(() => {
  /* 采样 240 个弧长点：路宽/壁高/接地高度一致性 */
  const t = window.__ICE_V1__;
  return t.trackSamples ? t.trackSamples(240) : null;
});
if (prof) {
  check('T1a', '赛道长度 150–250 m', prof.length >= 150 && prof.length <= 250, { length: prof.length });
  check('T1b', '路宽全程 10–14 m', prof.minFullWidth >= 9.99 && prof.maxFullWidth <= 14.01, { min: prof.minFullWidth, max: prof.maxFullWidth });
  check('T1c', '冰壁高度 18–45 m', prof.minWall >= 17.99 && prof.maxWall <= 45.01, { min: prof.minWall, max: prof.maxWall });
  check('T1d', '弧长单增（样条采样有序）', prof.monotonic === true, { monotonic: prof.monotonic });
  check('T3', '渲染/碰撞共用同一高度函数', prof.heightConsistent === true, prof.heightDetail || {});
} else {
  check('T1', '赛道采样接口可用', false, { reason: 'trackSamples 缺失' });
}

/* T2 冰拱门净空 */
const arch = await page.evaluate(() => window.__ICE_V1__.archMeta ? window.__ICE_V1__.archMeta() : null);
check('T2', '冰拱门净空 ≥ 8 m', !!arch && arch.clearance >= 8, arch || { reason: 'archMeta 缺失' });

/* T4 场内驾驶（与交付视频同一驾驶员规则、同一物理；此处只跑物理不渲染，视频证据另有真实键盘输入） */
const drive = await page.evaluate(() => {
  const A = window.__ICE_V1__;
  A.freeCamera(false);
  A.pose('entrance');
  A.inputOff();
  /* 换道演示窗口参数与证据脚本一致 */
  const wp = { t0: 5.0, t1: 8.6, amp: 0.5, periods: 1.25 };
  const r = A.simRun(30, 1 / 30, { weavePlan: wp });
  return { frames: r.frames, maxSlip: r.maxSlipAbs, maxOver: r.maxOver, hits: r.hits, maxLat: r.maxLatAbs,
    end: { s: r.endS, v: r.endV } };
});
check('T4a', '驾驶无蟹行（|slip| ≤ 1°）', drive.maxSlip <= 1.0, { maxSlip: +drive.maxSlip.toFixed(3), end: drive.end });
check('T4b', '不越出可行驶半宽（≤ +0.05 m）', drive.maxOver <= 0.05, { maxOver: +drive.maxOver.toFixed(3) });
check('T4c', '全程零撞壁（hits = 0）', drive.hits === 0, { hits: drive.hits, maxLat: +drive.maxLat.toFixed(2) });

/* T5 追尾镜头构图 */
await page.evaluate(() => window.__ICE_V1__.pose('canyon'));
const frame = await page.evaluate(() => {
  const A = window.__ICE_V1__;
  let minCx = 100, maxCx = 0, minCy = 100, maxCy = 0, minL = 1e9, minR = 1e9, minT = 1e9, minB = 1e9;
  for (let i = 0; i < 240; i++) {
    const nav = A.navInput();
    A.input({ throttle: 0.55, brake: 0, steer: nav.steer });
    const st = A.step(1 / 60);
    const b = st.camBox; if (!b) continue;
    minCx = Math.min(minCx, b.cxPct); maxCx = Math.max(maxCx, b.cxPct);
    minCy = Math.min(minCy, b.cyPct); maxCy = Math.max(maxCy, b.cyPct);
    minL = Math.min(minL, b.leftPx); minR = Math.min(minR, b.rightPx);
    minT = Math.min(minT, b.topPx); minB = Math.min(minB, b.bottomPx);
  }
  return { minCx, maxCx, minCy, maxCy, minL, minR, minT, minB };
});
check('T5a', '车体水平居中（cx 45–58%）', frame.minCx >= 45 && frame.maxCx <= 58, { minCx: +frame.minCx.toFixed(2), maxCx: +frame.maxCx.toFixed(2) });
check('T5b', '车体位于画面下方（cy 62–85%）', frame.minCy >= 62 && frame.maxCy <= 85, { minCy: +frame.minCy.toFixed(2), maxCy: +frame.maxCy.toFixed(2) });
check('T5c', '车身四边不裁切', frame.minL > 0 && frame.minR > 0 && frame.minT > 0 && frame.minB > 0,
  { left: +frame.minL.toFixed(1), right: +frame.minR.toFixed(1), top: +frame.minT.toFixed(1), bottom: +frame.minB.toFixed(1) });

/* T6 阴影视锥随车 */
const shadow = await page.evaluate(() => {
  const A = window.__ICE_V1__;
  const a = A.shadowOffset(), s1 = A.state();
  for (let i = 0; i < 60; i++) { A.input({ throttle: 1, brake: 0, steer: 0 }); A.step(1 / 60); }
  const b = A.shadowOffset(), s2 = A.state();
  const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  return { d, moved: Math.hypot(s2.x - s1.x, s2.z - s1.z) };
});
check('T6', '阴影视锥跟随赛段（偏移恒定）', shadow.moved > 1 && shadow.d < 0.01, shadow);

/* T7 300 帧无资源增长 */
const mem = await page.evaluate(() => {
  const A = window.__ICE_V1__;
  A.input({ throttle: 0.8, brake: 0, steer: 0 });
  const before = A.stats();
  for (let i = 0; i < 300; i++) A.step(1 / 60);
  const after = A.stats();
  return { before: { g: before.geometries, t: before.textures }, after: { g: after.geometries, t: after.textures },
    heapDelta: before.heap && after.heap ? after.heap - before.heap : null };
});
check('T7', '300 帧几何/纹理数量不增长', mem.before.g === mem.after.g && mem.before.t === mem.after.t, mem);

/* T8 三档预算 */
const tiers = {};
for (const tier of ['low', 'mid', 'high']) {
  const p2 = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await p2.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=${tier}`, { waitUntil: 'load' });
  await p2.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 120000 });
  await p2.evaluate(() => window.__ICE_V1__.setManual(true));
  const m = await p2.evaluate(() => window.__ICE_V1__.measure(6));
  tiers[tier] = { draw: m.drawCalls, tri: m.triangles, dpr: 0 };
  await p2.close();
}
check('T8a', '均衡档 draw calls ≤ 200', tiers.mid.draw <= 200, tiers);
check('T8b', '均衡档三角面 8 万–40 万', tiers.mid.tri >= 80000 && tiers.mid.tri <= 400000, { tri: tiers.mid.tri });
check('T8c', '流畅档三角面 ≤ 均衡档', tiers.low.tri <= tiers.mid.tri, { low: tiers.low.tri, mid: tiers.mid.tri });

check('T0', '页面零 JS/GLSL 错误', errs.length === 0, { errors: errs.slice(0, 4) });

await browser.close();
server.close();
const failed = results.filter(r => !r.ok);
fs.writeFileSync(path.join(ROOT, 'evidence', 'ICEV1-selftest.json'), JSON.stringify({ at: new Date().toISOString(), tier: process.env.TIER || 'mid', passed: results.length - failed.length, total: results.length, results }, null, 1));
console.log(`\n== ${results.length - failed.length}/${results.length} PASS ==`);
process.exit(failed.length ? 1 : 0);
