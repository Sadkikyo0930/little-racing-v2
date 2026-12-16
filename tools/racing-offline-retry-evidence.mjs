#!/usr/bin/env node
/**
 * REVIEW-O 断线重试专项（S6/S7 复验，无需跑完整比赛）
 * 前置：node tools/racing-3device-acceptance.mjs --serve --root . --coins 5000
 * 用法：node tools/racing-offline-retry-evidence.mjs --url <妈妈URL> --state <gateway-state-serve.json>
 *
 * R1 真实 UI 购买 moto（在线）→ 云端自动扣款（事务触发，非刷新）
 * R2 拦截一次 /save/sync（模拟断线）→ 真实 UI 购买 tiger-kart：本地扣款、云端不变、事件保留待发
 * R3 恢复在线补偿 → 云端只扣一次（余额 1500、权益两车）
 * R4 再次补偿 → 不重复扣款
 * R5 零生产字节、无页面错误
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, '..', 'evidence')));
const URL1 = arg('--url', '');
const STATE = path.resolve(arg('--state', path.join(OUT, 'gateway-state-serve.json')));
const PW = process.env.RACING_PW_MODULE || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';
const CHROME = process.env.RACING_CHROME || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
if (!URL1) { console.error('需要 --url'); process.exit(2); }
const checks = [];
const rec = (n, p, d) => { checks.push({ name: n, pass: !!p, detail: d }); console.log((p ? 'PASS ' : 'FAIL ') + n + ' :: ' + JSON.stringify(d)); };
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
const snap = page => page.evaluate(() => {
  const get = re => { const k = Object.keys(localStorage).find(x => re.test(x)); return k ? (() => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } })() : null; };
  const jraw = Object.keys(localStorage).find(k => /sync\.journal\.v1$/.test(k));
  let pending = null; try { pending = JSON.parse(localStorage.getItem(jraw)).pending.length; } catch { /* ignore */ }
  return { coins: get(/garage\.coins$/), owned: get(/garage\.owned$/), pending,
    trigger: globalThis.__R5_SYNC_TRIGGER__ && globalThis.__R5_SYNC_TRIGGER__.stats ? globalThis.__R5_SYNC_TRIGGER__.stats() : null };
});
async function waitCloud(pred, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const s = readState(); if (s && pred(s)) return { ok: true, state: s, waitedMs: Date.now() - t0 }; await new Promise(r => setTimeout(r, 350)); }
  return { ok: false, state: readState(), waitedMs: Date.now() - t0 };
}
const { chromium } = require(PW);
const startedAt = new Date().toISOString();
const errors = [], prodAttempts = [];
let browser;
try {
  browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: CHROME });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.route('**://*.tcloudbase.com/**', r => { prodAttempts.push(r.request().url()); return r.abort('blockedbyclient'); });
  await page.goto(URL1, { waitUntil: 'load' });
  await page.waitForTimeout(7000);
  const s0 = await snap(page);
  rec('R0-ENTRY', s0.coins && s0.coins.coins === 5000, { coins: s0.coins && s0.coins.coins, cloud: (readState() || {}).balance });

  const buy = async t => {
    await page.evaluate(() => { const h = document.getElementById('homeBtn'); if (h) h.click(); });
    await page.waitForTimeout(800);
    const gb = await page.locator('#garageBtn').boundingBox();
    if (gb) await page.mouse.click(gb.x + gb.width / 2, gb.y + gb.height / 2);
    await page.waitForTimeout(2200);
    const idx = await page.evaluate(x => {
      const cards = [...document.querySelectorAll('.gCard')];
      const i = cards.findIndex(c => (c.innerText || '').replace(/\s+/g, '').includes(x));
      if (i >= 0) cards[i].click(); return i;
    }, t);
    await page.waitForTimeout(1200);
    const actionText = await page.evaluate(() => (document.getElementById('gpAction') || {}).innerText || '');
    const ab = await page.locator('#gpAction').boundingBox();
    if (!ab) throw new Error('gpAction 不可见');
    await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.waitForTimeout(1300);
    const confirm = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /确认购买|确认|确定|就买它/.test(x.innerText || '') && !x.disabled); if (b) { b.click(); return b.innerText.replace(/\s+/g, ' ').slice(0, 16); } return null; });
    await page.waitForTimeout(2000);
    return { idx, actionText, confirm };
  };

  const b1 = await buy('1,500');
  const cloud1 = await waitCloud(s => s.balance === 3500 && s.owned && s.owned.moto);
  rec('R1-ONLINE-PURCHASE-AUTO-SYNC-NO-REFRESH', cloud1.ok, { buy: b1, cloud: cloud1.state && cloud1.state.balance, waitedMs: cloud1.waitedMs, local: (await snap(page)).coins.coins });

  let aborted = 0;
  const handler = r => { if (!aborted) { aborted++; return r.abort('failed'); } return r.continue(); };
  await page.route('**/__iso_gate__/v1/racing/save/sync', handler);
  const b2 = await buy('2,000');
  await page.waitForTimeout(2500);
  const s2 = await snap(page), c2 = readState();
  rec('R2-OFFLINE-PURCHASE-PENDING-CLOUD-UNCHANGED', aborted === 1 && s2.coins.coins === 1500 && c2.balance === 3500 && s2.pending >= 1,
    { buy: b2, aborted, local: s2.coins.coins, cloud: c2.balance, pending: s2.pending });

  await page.unroute('**/__iso_gate__/v1/racing/save/sync', handler);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const c3 = await waitCloud(s => s.balance === 1500 && s.owned && s.owned['tiger-kart']);
  const applied = (c3.state && c3.state.applied) || [];
  const tk = applied.filter(a => JSON.stringify(a).includes('tiger-kart'));
  rec('R3-RECOVERY-CHARGE-ONCE', c3.ok && tk.length === 1,
    { cloud: c3.state && c3.state.balance, waitedMs: c3.waitedMs, tigerKartAppliedEvents: tk.length,
      owned: Object.keys((c3.state || {}).owned || {}), pending: (await snap(page)).pending });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(2500);
  rec('R4-REPEAT-COMPENSATION-NO-DOUBLE-CHARGE', (readState() || {}).balance === 1500, { cloud: (readState() || {}).balance });
  await page.screenshot({ path: path.join(OUT, 'REVIEWO-RACING-offline-retry.png') });
  rec('R5-ZERO-PRODUCTION-AND-NO-ERRORS', prodAttempts.length === 0 && errors.length === 0,
    { prodAttempts, pageErrors: errors.slice(0, 4), trigger: (await snap(page)).trigger });
} catch (e) {
  rec('R-EXCEPTION', false, String(e && e.message || e).slice(0, 240));
} finally {
  fs.writeFileSync(path.join(OUT, 'REVIEWO-RACING-OFFLINE-RETRY.json'),
    JSON.stringify({ tool: 'playwright + chromium-1148', startedAt, finishedAt: new Date().toISOString(), stateFile: STATE, checks }, null, 2));
  console.log(`\n合计 ${checks.filter(c => c.pass).length}/${checks.length} PASS`);
  await browser.close(); process.exit(0);
}
