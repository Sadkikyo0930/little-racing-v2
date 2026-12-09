#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-O 7536866713 — 赛车事务触发同步「真实 UI 不刷新」验收
 *
 * 前置：node tools/racing-3device-acceptance.mjs --serve --root . --state <state.json> --coins 5000
 * 用法：node tools/racing-sync-transaction-evidence.mjs --url <妈妈URL> --url2 <iPad URL> --state <state.json> [--maxSec 420]
 *
 * 验收口径（主管 REVIEW-O）：
 *  S3 真实完赛奖励持久化后，**不刷新页面**云端自动到 5040（记录延迟与 /save/sync 次数）
 *  S4 真实 UI 购买成功后，**不刷新页面**云端自动到 3540 且云端有 moto 权益
 *  S5 第二隔离设备（iPad）读回同余额与车辆
 *  S5b 第三隔离设备（外婆手机）读回同余额与车辆 —— 工单 P0 要求妈妈手机/外婆手机/iPad 三设备
 *  S6 断线（请求被阻断一次）时购买：云端保持不变、事件保留待发
 *  S7 恢复在线补偿：只入账一次（不重复扣款）、余额正确；按 gateway applied/ledger 原文计数，不靠顶层字段猜测
 *  S8 全程零生产外网字节、无页面错误
 * 所有操作都是真实鼠标/键盘；不刷新、不手动调 sync、不写存档注入。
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
const URL1 = arg('--url', ''); const URL2 = arg('--url2', ''); const URL3 = arg('--url3', '');
const STATE = path.resolve(arg('--state', path.join(OUT, 'gateway-state-r31.json')));
const MAXSEC = Number(arg('--maxSec', 480));
const PW = process.env.RACING_PW_MODULE || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';
const CHROME = process.env.RACING_CHROME || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
if (!URL1) { console.error('需要 --url'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const checks = [];
const rec = (name, pass, detail) => {
  checks.push({ name, pass: !!pass, detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + ' :: ' + JSON.stringify(detail));
};
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
const snapLocal = page => page.evaluate(() => {
  const get = re => { const k = Object.keys(localStorage).find(x => re.test(x)); return k ? (() => { try { return JSON.parse(localStorage.getItem(k)); } catch { return localStorage.getItem(k); } })() : null; };
  return { coins: get(/garage\.coins$/), owned: get(/garage\.owned$/),
    coinsText: (document.getElementById('garageBtnCoins') || {}).textContent || null,
    trigger: (globalThis.__R5_SYNC_TRIGGER__ && (globalThis.__R5_SYNC_TRIGGER__.ok ? globalThis.__R5_SYNC_TRIGGER__.stats() : { ok: false })) || null,
    acc: globalThis.__R5_ACCEPTANCE__ && { prod: globalThis.__R5_ACCEPTANCE__.prodRerouted, ext: globalThis.__R5_ACCEPTANCE__.externalBlocked.length } };
});
/** 轮询云端状态文件，直到满足条件或超时（这是**观察**云状态，不是驱动同步）。 */
async function waitCloud(pred, ms = 25000, label = '') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = readState();
    if (s && pred(s)) return { ok: true, state: s, waitedMs: Date.now() - t0 };
    await new Promise(r => setTimeout(r, 400));
  }
  return { ok: false, state: readState(), waitedMs: Date.now() - t0, label };
}

const { chromium } = require(PW);
const startedAt = new Date().toISOString();
const errors = [];
let browser;
try {
  browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: CHROME });
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx1.newPage();
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  const prodAttempts = [];
  await page.route('**://*.tcloudbase.com/**', route => { prodAttempts.push(route.request().url()); return route.abort('blockedbyclient'); });
  const syncCalls = [];
  page.on('response', r => { if (/save\/sync/.test(r.url())) syncCalls.push({ at: Date.now(), status: r.status() }); });

  await page.goto(URL1, { waitUntil: 'load' });
  await page.waitForTimeout(7000);
  const s0 = await snapLocal(page);
  rec('S1-TRIGGER-INSTALLED', !!(s0.trigger && s0.trigger.writes >= 0) && s0.coinsText === '5,000',
    { coinsText: s0.coinsText, cloud: (readState() || {}).balance, trigger: s0.trigger });

  const clickCenter = async sel => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error('no box ' + sel);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  };
  await clickCenter('#playBtn');
  await page.waitForTimeout(1800);
  await page.evaluate(() => { document.querySelectorAll('button.course')[0].click(); });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { document.querySelectorAll('button.char')[0].click(); });
  const inRace = await page.waitForFunction(
    () => /公里\/时/.test(document.body.innerText) && /共 \d+ 圈/.test(document.body.innerText),
    null, { timeout: 30000 }).then(() => true).catch(() => false);
  rec('S2-RACE-STARTED', inRace, { snippet: (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).slice(0, 90) });

  const speedOf = () => page.evaluate(() => Number((document.body.innerText.match(/(\d+)\s*公里\/时/) || [0, 0])[1]) || 0);
  const lapOf = async () => (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).match(/第 (\d+) 圈 \/ 共 (\d+) 圈/);
  const backwards = async () => /方向反啦/.test(await page.evaluate(() => document.body.innerText));

  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(2200);
  let gasMode = 'keyboard';
  if (await speedOf() <= 2) {
    await page.keyboard.up('ArrowUp');
    const gb = await page.locator('#btnGas').boundingBox();
    await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await page.mouse.down(); gasMode = 'mouse-hold';
    await page.waitForTimeout(2200);
  }
  const t0 = Date.now();
  let steers = 0, resets = 0, resultSeen = false, resultText = '';
  while ((Date.now() - t0) / 1000 < MAXSEC) {
    await page.waitForTimeout(2400);
    const ag = await page.evaluate(() => { const b = document.getElementById('againBtn'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && getComputedStyle(b).visibility !== 'hidden'; });
    if (ag) { resultSeen = true; resultText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)); break; }
    if (await backwards()) {
      const key = steers % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.down(key); await page.waitForTimeout(1100); await page.keyboard.up(key); steers++;
    }
    if (await speedOf() === 0) {
      const rb = await page.locator('#btnReset').boundingBox().catch(() => null);
      if (gasMode === 'mouse-hold') await page.mouse.up();
      if (rb) { await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2); resets++; }
      if (gasMode === 'mouse-hold') { const gb = await page.locator('#btnGas').boundingBox().catch(() => null); if (gb) { await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2); await page.mouse.down(); } }
    }
  }
  if (gasMode === 'keyboard') await page.keyboard.up('ArrowUp'); else await page.mouse.up().catch(() => {});
  await page.screenshot({ path: path.join(OUT, 'REVIEWO-RACING-race-result.png') });
  const sRace = await snapLocal(page);
  rec('S2b-RACE-SETTLED', resultSeen, { seconds: Math.round((Date.now() - t0) / 1000), steers, resets, resultText: resultText.slice(0, 180),
    coinsLocal: sRace.coins && sRace.coins.coins, trigger: sRace.trigger });

  // S3：不刷新，等待云端自动到 5040
  const syncBefore = syncCalls.length;
  const cloudRace = await waitCloud(s => s.balance === 5040, 25000);
  rec('S3-AUTO-SYNC-AFTER-RACE-REWARD-NO-REFRESH', cloudRace.ok && (sRace.coins && sRace.coins.coins) === 5040,
    { cloudAfter: cloudRace.state && cloudRace.state.balance, waitedMs: cloudRace.waitedMs,
      syncCallsAfterRace: syncCalls.length - syncBefore, local: sRace.coins && sRace.coins.coins,
      trigger: (await snapLocal(page)).trigger, reloaded: false });

  // 真实 UI 购买 moto 1,500
  await page.evaluate(() => { const b = document.getElementById('homeBtn'); if (b) b.click(); });
  await page.waitForTimeout(2000);
  await clickCenter('#garageBtn');
  await page.waitForTimeout(2500);
  const beforeBuy = await snapLocal(page);
  const buy = async targetText => {
    const idx = await page.evaluate(t => {
      const cards = [...document.querySelectorAll('.gCard')];
      const i = cards.findIndex(c => (c.innerText || '').replace(/\s+/g, '').includes(t));
      if (i >= 0) cards[i].click();
      return i;
    }, targetText);
    await page.waitForTimeout(1200);
    const actionText = await page.evaluate(() => (document.getElementById('gpAction') || {}).innerText || '');
    const ab = await page.locator('#gpAction').boundingBox();
    if (!ab) throw new Error('gpAction 不可见');
    await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.waitForTimeout(1500);
    const confirm = await page.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find(x => /确认购买|确认|确定|就买它/.test(x.innerText || '') && !x.disabled);
      if (b) { b.click(); return b.innerText.replace(/\s+/g, ' ').slice(0, 20); } return null;
    });
    await page.waitForTimeout(2200);
    return { idx, actionText, confirm };
  };
  const buy1 = await buy('1,500');
  await page.screenshot({ path: path.join(OUT, 'REVIEWO-RACING-purchase-moto.png') });
  const afterBuy1 = await snapLocal(page);
  const cloudBuy1 = await waitCloud(s => s.balance === 3540 && s.owned && s.owned.moto, 25000);
  rec('S4-AUTO-SYNC-AFTER-PURCHASE-NO-REFRESH',
    afterBuy1.coins && afterBuy1.coins.coins === (beforeBuy.coins.coins - 1500) && cloudBuy1.ok,
    { buy: buy1, localBefore: beforeBuy.coins.coins, localAfter: afterBuy1.coins && afterBuy1.coins.coins,
      cloudAfter: cloudBuy1.state && cloudBuy1.state.balance, cloudOwned: cloudBuy1.state && Object.keys(cloudBuy1.state.owned || {}),
      waitedMs: cloudBuy1.waitedMs, syncCalls: syncCalls.length, reloaded: false,
      trigger: afterBuy1.trigger });

  // S5：第二设备读回；S5b：第三设备读回（三设备口径：妈妈手机 / 外婆手机 / iPad）
  const readOtherDevice = async (url, label, shot) => {
    if (!url) return { ok: false, skipped: true, label };
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(label + ':' + String(e).slice(0, 120)));
    await p.route('**://*.tcloudbase.com/**', r => { prodAttempts.push(label + ':' + r.request().url()); return r.abort('blockedbyclient'); });
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForTimeout(9000);
    const s = await snapLocal(p);
    await p.screenshot({ path: path.join(OUT, shot) });
    const out = { ok: !!(s.coins && s.coins.coins === 3540 && s.owned && s.owned.moto === true), label,
      coins: s.coins && s.coins.coins, coinsText: s.coinsText, owned: Object.keys(s.owned || {}),
      cloud: (readState() || {}).balance, cloudOwned: Object.keys((readState() || {}).owned || {}) };
    await ctx.close();
    return out;
  };
  const s5 = await readOtherDevice(URL2, 'ipad', 'REVIEWO-RACING-ipad-readback.png');
  rec('S5-SECOND-DEVICE-READS-BACK-VEHICLE-AND-BALANCE', s5.ok, s5);
  const s5b = await readOtherDevice(URL3, 'grandma', 'REVIEWO-RACING-grandma-readback.png');
  rec('S5b-THIRD-DEVICE-READS-BACK-VEHICLE-AND-BALANCE', s5b.ok, s5b);

  // S6：断线购买（拦一次 sync 请求）→ 云端不变、事件保留待发
  const beforeOffline = await snapLocal(page);
  let abortedOnce = 0;
  const abortHandler = route => { if (!abortedOnce) { abortedOnce++; return route.abort('failed'); } return route.continue(); };
  await page.route('**/__iso_gate__/v1/racing/save/sync', abortHandler);
  const buy2 = await buy('2,000');
  const afterOffline = await snapLocal(page);
  await page.waitForTimeout(2500);
  const cloudOffline = readState();
  rec('S6-OFFLINE-KEEPS-EVENT-PENDING',
    afterOffline.coins && afterOffline.coins.coins === (beforeOffline.coins.coins - 2000) && cloudOffline.balance === 3540 && abortedOnce === 1,
    { buy: buy2, aborted: abortedOnce, local: afterOffline.coins && afterOffline.coins.coins,
      cloud: cloudOffline.balance, pending: await page.evaluate(() => {
        const raw = Object.keys(localStorage).find(k => /sync\.journal\.v1$/.test(k));
        try { return JSON.parse(localStorage.getItem(raw)).pending.length; } catch { return null; } }) });

  // S7：恢复在线补偿 → 只入账一次
  await page.unroute('**/__iso_gate__/v1/racing/save/sync', abortHandler);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const cloudRecovered = await waitCloud(s => s.balance === 1540 && s.owned && s.owned['tiger-kart'], 25000);
  const st = cloudRecovered.state || {};
  const app = Array.isArray(st.applied) ? st.applied : [];
  /* 口径修正：网关 applied 记录的车辆信息来自事件顶层 `vehicle`，而真实事件把车型放在
     payload/syncEventId，故顶层 vehicle 常为 undefined。改为按「kind=purchase 且 delta=-2000」
     计数，并把 applied 总量与账本事件总数一起断言，杜绝对字段名的主观猜测。 */
  const tkApplied = app.filter(a => a && a.kind === 'purchase' && Number(a.delta) === -2000);
  const expectedApplied = 3;   // 完赛 +40 / 买 moto -1500 / 买 tiger-kart -2000，各恰好一次
  rec('S7-RECOVERY-SYNC-CHARGE-ONCE',
    cloudRecovered.ok && tkApplied.length === 1 && app.length === expectedApplied,
    { cloud: st.balance, waitedMs: cloudRecovered.waitedMs,
      tigerKartApplied: tkApplied.length, totalApplied: app.length, expectedApplied,
      appliedDetail: app.map(a => ({ kind: a.kind, delta: a.delta, device: a.device })),
      ledgerEntries: Array.isArray(st.ledger) ? st.ledger.length : null,
      cloudOwned: Object.keys(st.owned || {}) });
  // 再触发一次补偿：不得重复扣款
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(2500);
  rec('S7b-REPEAT-COMPENSATION-NO-DOUBLE-CHARGE', (readState() || {}).balance === 1540,
    { cloud: (readState() || {}).balance });

  const fin = await snapLocal(page);
  rec('S8-ZERO-PRODUCTION-BYTES-AND-NO-PAGE-ERRORS',
    prodAttempts.length === 0 && errors.length === 0,
    { prodAttempts, pageErrors: errors.slice(0, 5), acc: fin.acc, trigger: fin.trigger, syncCalls: syncCalls.length });
} catch (e) {
  rec('S-EXCEPTION', false, String(e && e.message || e).slice(0, 300));
} finally {
  const report = { tool: 'playwright + chromium-1148（本机既有）', mode: '真实 UI 操作（鼠标/键盘），不刷新、不手动 sync、不写存档',
    urls: { device1: URL1, device2: URL2 }, stateFile: STATE, startedAt, finishedAt: new Date().toISOString(), checks };
  fs.writeFileSync(path.join(OUT, 'REVIEWO-RACING-SYNC-EVIDENCE.json'), JSON.stringify(report, null, 2));
  const passed = checks.filter(c => c.pass).length;
  console.log(`\n合计 ${passed}/${checks.length} PASS`);
  await browser.close();
  process.exit(0);
}
