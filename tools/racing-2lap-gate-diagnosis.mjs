#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-O 7536866713 — 2 圈「海滨高速公路（有车流）」误入绑定闸门根因诊断
 *
 * 目的：用既有隔离验收入口（tools/racing-3device-acceptance.mjs --serve）在真实游戏 UI 上复现该现象，
 * 并区分两种可能：
 *   (A) 路由/隔离注入问题：点选赛道后页面发生真实导航，离开被注入隔离配置的页面 → 隔离 globals 丢失；
 *   (B) 隔离数据/闸门问题：仍在同一页面，但闸门调用返回绑定类拒绝。
 *
 * 证据口径：
 *  - 所有发往生产主机（*tcloudbase.com）的请求一律 route abort，**零外网字节**，只记录 URL；
 *  - 第二遍（--stub-denied）把该生产 URL 用本机桩应答固定返回 R5_MEMBER_DENIED，
 *    仅用于验证"若生产确如此应答则屏幕即为此文案"，标注为本机桩模拟，不冒充真实生产响应。
 *
 * 用法：
 *   node tools/racing-2lap-gate-diagnosis.mjs --url <妈妈手机URL> [--stub-denied] [--out evidence]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const flag = n => argv.includes(n);
const URL1 = arg('--url', '');
const OUT = path.resolve(arg('--out', path.join(HERE, '..', 'evidence')));
const STUB = flag('--stub-denied');
const LEGACY = flag('--legacy-injection');   // 复现修复前行为：清掉测试侧设备键，模拟旧注入早退
const PW = process.env.RACING_PW_MODULE || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';
const CHROME = process.env.RACING_CHROME || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
if (!URL1) { console.error('需要 --url <验收入口 URL>'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const { chromium } = require(PW);
const report = {
  tool: 'playwright + chromium-1148（本机既有）',
  mode: STUB ? '真实UI点击 2 圈赛道 + 本机桩模拟生产拒绝（非真实生产响应）' : '真实UI点击 2 圈赛道 + 生产主机请求全阻断（零外网字节）',
  url: URL1, startedAt: new Date().toISOString(), checks: [],
};
const rec = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + ' :: ' + JSON.stringify(detail));
};

const browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: CHROME });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();

const prodRequests = [], navigations = [], consoleErrors = [], allHosts = new Set();
page.on('pageerror', e => consoleErrors.push(String(e).slice(0, 200)));
page.on('console', m => { if (m.type() === 'error') consoleErrors.push('console:' + m.text().slice(0, 160)); });
page.on('framenavigated', f => { if (f === page.mainFrame()) navigations.push({ url: f.url(), at: Date.now() }); });
page.on('request', r => { try { allHosts.add(new URL(r.url()).host); } catch { /* ignore */ } });

/* 生产主机一律阻断或本机桩应答：绝不发真实外网字节 */
await ctx.route('**://*.tcloudbase.com/**', async route => {
  const url = route.request().url();
  prodRequests.push({ url, method: route.request().method(), at: Date.now() });
  if (STUB) {
    return route.fulfill({
      status: 403, contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ api: 'r5_status', status: 'DENIED', error: 'R5_MEMBER_DENIED' }),
    });
  }
  return route.abort('blockedbyclient');
});

try {
  await page.goto(URL1, { waitUntil: 'load' });
  await page.waitForTimeout(6500);
  if (LEGACY) await page.evaluate(() => { try { localStorage.removeItem('r5.iso.acceptance.device'); } catch { /* ignore */ } });
  const before = { url: page.url(), body: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 120)) };
  rec('D0-ENTRY-LOADED', /我的车库|开始游戏/.test(before.body), before);

  // 真实鼠标点击「开始游戏」
  const box = await page.locator('#playBtn').first().boundingBox();
  if (!box) throw new Error('未找到 #playBtn');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(1600);

  const courses = await page.evaluate(() => [...document.querySelectorAll('button.course')].map(b => b.innerText.replace(/\s+/g, ' ').slice(0, 40)));
  rec('D1-COURSE-LIST', courses.length >= 2, { courses });

  // 真实 DOM click 选 2 圈（第 2 张卡）
  const clicked = await page.evaluate(() => {
    const b = document.querySelectorAll('button.course')[1];
    if (!b) return null;
    b.click();
    return b.innerText.replace(/\s+/g, ' ').slice(0, 40);
  });
  await page.waitForTimeout(3500);

  const after = {
    url: page.url(),
    navigated: page.url() !== before.url,
    body: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)),
    hasPlayBtn: await page.locator('#playBtn').count(),
    hasCourseBtns: await page.locator('button.course').count(),
    hasCharBtns: await page.locator('button.char').count(),
    isolationGlobals: await page.evaluate(() => ({
      active: globalThis.__R5_ISOLATION_ACTIVE__ === true,
      testBase: globalThis.__R5_TEST_BASE_URL__ || null,
      accReady: globalThis.__R5_ACCEPTANCE_READY__ === true,
      acc: (globalThis.__R5_ACCEPTANCE__ && { reason: globalThis.__R5_ACCEPTANCE__.reason, prod: globalThis.__R5_ACCEPTANCE__.prodRerouted }) || null,
    })),
    bodyHasBind: /还没绑定|没能验证通过/.test(await page.evaluate(() => document.body.innerText)),
  };
  rec('D2-CLICKED-2LAP-COURSE', !!clicked, { clicked, after: after.url });
  rec('D3-RESULT-CAPTURED', true, {
    urlAfter: after.url, navigated: after.navigated, bodySnippet: after.body,
    hasCharBtns: after.hasCharBtns, bodyHasBind: after.bodyHasBind,
    isolationGlobals: after.isolationGlobals,
  });

  const isoAlive = after.isolationGlobals.active === true && after.isolationGlobals.accReady === true;
  rec('D4-ISOLATION-SURVIVES-NAVIGATION', LEGACY ? !isoAlive : isoAlive, {
    legacy: LEGACY, isolationGlobalsAfter: after.isolationGlobals,
    navigations: navigations.map(n => n.url),
  });
  const zeroProd = prodRequests.length === 0;
  rec('D5-PRODUCTION-REQUESTS', LEGACY ? !zeroProd : zeroProd, {
    legacy: LEGACY, count: prodRequests.length, requests: prodRequests.map(r => r.method + ' ' + r.url).slice(0, 8),
  });
  await page.screenshot({path: path.join(OUT, LEGACY ? 'REVIEWO-2LAP-legacy.png' : 'REVIEWO-2LAP-fixed.png')});
  rec('D6-BIND-SCREEN-ABSENT-AND-CHILD-SELECT-REACHED', !after.bodyHasBind && after.hasCharBtns > 0, {
    stub: STUB, hasCharBtns: after.hasCharBtns, bodyHasBind: after.bodyHasBind, snippet: after.body.slice(0, 160),
  });
} catch (e) {
  rec('D-EXCEPTION', false, String(e && e.message || e));
} finally {
  report.finishedAt = new Date().toISOString();
  report.hosts = [...allHosts];
  report.prodRequests = prodRequests;
  report.navigations = navigations;
  report.consoleErrors = consoleErrors.slice(0, 10);
  const file = path.join(OUT, LEGACY ? 'REVIEWO-2LAP-GATE-LEGACY-BEFORE.json'
    : STUB ? 'REVIEWO-2LAP-GATE-DENIED-STUB.json' : 'REVIEWO-2LAP-GATE-AFTER-FIX.json');
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log('证据写入', file);
  await browser.close();
  process.exit(0);
}
