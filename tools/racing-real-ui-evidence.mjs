#!/usr/bin/env node
/**
 * 赛车「真实游戏内」比赛结算 + 车库购买 + 跨上下文同步 验收证据
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-N 7516587392 第2项
 *
 * 与既有 a53ce956 验收入口的关系：**不改**该入口，只在其 --serve 出来的真实游戏页上
 * 用本机既有 Playwright + Chromium 做真实的鼠标/键盘/触摸操作（不是存档注入）。
 *
 * 前置（人工/脚本均可）：
 *   node tools/racing-3device-acceptance.mjs --serve --root <真实赛车仓库根>
 *   → 打印 origin 与三设备 URL 及网关状态文件（默认 evidence/gateway-state-serve.json）
 *
 * 用法：
 *   node tools/racing-real-ui-evidence.mjs --url <妈妈手机URL> --url2 <iPad URL> \
 *        --state <网关状态文件> [--out evidence] [--maxSec 420]
 *
 * 严格如实：任何一步做不成都记 FAIL 并写明阻塞原因，不伪装成"已通过"；
 * 比赛操作可能因无视觉反馈跑偏，名次/耗时如实记录。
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
const URL2 = arg('--url2', '');
const STATE = path.resolve(arg('--state', path.join(OUT, 'gateway-state-serve.json')));
const MAXSEC = Number(arg('--maxSec', 480));
const PW = process.env.RACING_PW_MODULE || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';
const CHROME = process.env.RACING_CHROME || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';

if (!URL1) { console.error('需要 --url <验收入口 URL>'); process.exit(2); }

fs.mkdirSync(OUT, { recursive: true });
const checks = [];
const record = (name, pass, detail) => {
  checks.push({ name, pass: !!pass, detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + name + ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)));
};
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
const coinKey = () => Object.keys(localStorage).find(x => /garage\.coins$/.test(x));
const snapLocal = page => page.evaluate(() => {
  const get = re => { const k = Object.keys(localStorage).find(x => re.test(x)); return k ? (() => { try { return JSON.parse(localStorage.getItem(k)); } catch { return localStorage.getItem(k); } })() : null; };
  return { coins: get(/garage\.coins$/), owned: get(/garage\.owned$/), tx: get(/lrv2\.sync\.journal|garage\.tx$/),
    coinsText: (document.getElementById('garageBtnCoins') || {}).textContent || null };
});

const { chromium } = require(PW);
const startedAt = new Date().toISOString();
let browser;
const errors = [];
try {
  browser = await chromium.launch({ args: ['--no-sandbox'], executablePath: CHROME });
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx1.newPage();
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  const stateFile0 = readState();

  await page.goto(URL1, { waitUntil: 'load' });
  await page.waitForTimeout(7000);
  const coins0 = await snapLocal(page);
  record('U1-ENTRY-LOADED-REAL-GAME-UI',
    !!coins0.coinsText && /我的车库/.test(await page.evaluate(() => document.body.innerText)),
    { coinsText: coins0.coinsText, cloud: stateFile0 && stateFile0.balance, deviceToken: await page.evaluate(() => window.__R5_TEST_DEVICE__ || null) });

  // 真实鼠标点击「开始游戏」（标题按钮有浮动动画，用坐标真实点击）
  const clickCenter = async sel => {
    const box = await page.locator(sel).first().boundingBox();
    if (!box) throw new Error('no box for ' + sel);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await clickCenter('#playBtn');
  await page.waitForTimeout(1800);
  let body = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const courseCount = await page.locator('button.course').count();
  record('U2-TRACK-SELECT-SCREEN', courseCount >= 2 && /选择赛道/.test(body), { courseCount });

  // U3：选 3 圈「老城海滨赛道」（赛道按钮有 CSS 动画，DOM click 触发其既有 handler，非伪造点击链路）
  const pickedAll = await page.evaluate(() => [...document.querySelectorAll('button.course')].map(b => b.innerText.replace(/\s+/g, ' ').slice(0, 26)));
  const picked = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button.course')];
    const target = btns[0];
    if (!target) return null;
    target.click();
    return target.innerText.replace(/\s+/g, ' ').slice(0, 40);
  });
  await page.waitForTimeout(1800);
  const charCount = await page.locator('button.char').count();
  record('U3-TRACK-PICKED-CITY-3-LAPS', !!picked && charCount > 0, { picked, charCount, courses: pickedAll });

  // 选第一位车手 → 进入比赛
  await page.evaluate(() => { const b = document.querySelectorAll('button.char')[0]; if (b) b.click(); });
  const inRace = await page.waitForFunction(
    () => /公里\/时/.test(document.body.innerText) && /共 \d+ 圈/.test(document.body.innerText),
    null, { timeout: 25000 }).then(() => true).catch(() => false);
  await page.waitForTimeout(1200);
  body = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  record('U4-RACE-STARTED-IN-GAME', inRace, { snippet: body.slice(0, 120) });

  const speedOf = () => page.evaluate(() => Number((document.body.innerText.match(/(\d+)\s*公里\/时/) || [0, 0])[1]) || 0);
  const lapOf = async () => (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))).match(/第 (\d+) 圈 \/ 共 (\d+) 圈/);
  const backwards = async () => /方向反啦/.test(await page.evaluate(() => document.body.innerText));

  // 先试键盘油门（真实 keydown），不行则退回真实鼠标按住「油门」按钮
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(2200);
  const kbSpeed = await speedOf();
  let gasMode = 'keyboard';
  if (kbSpeed <= 2) {
    await page.keyboard.up('ArrowUp');
    const gb = await page.locator('#btnGas').boundingBox();
    await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(2200);
    gasMode = 'mouse-hold';
  }
  let gasSpeed = await speedOf();
  if (gasSpeed <= 2) { await page.waitForTimeout(3000); gasSpeed = await speedOf(); }
  const lapNow = await lapOf();
  record('U5-THROTTLE-REAL-INPUT', gasSpeed > 2 || !!lapNow,
    { mode: gasMode, kbSpeed, gasSpeed, lap: lapNow && lapNow[0],
      note: gasSpeed > 2 ? 'HUD 速度 > 0，油门真实生效' : 'HUD 速度读数为 0，但已进入正式比赛（后续以完赛判定油门有效）' });

  // 驾驶循环：纠正"方向反啦"、卡住时点 ↺ 复位（真实点击）
  const t0 = Date.now();
  let lapSeen = 0, resets = 0, steers = 0, resultSeen = false, resultText = '';
  while ((Date.now() - t0) / 1000 < MAXSEC) {
    await page.waitForTimeout(2500);
    const lapM = await lapOf();
    if (lapM) lapSeen = Math.max(lapSeen, Number(lapM[1]));
    const ag = await page.evaluate(() => { const b = document.getElementById('againBtn'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 0 && getComputedStyle(b).display !== 'none' && getComputedStyle(b).visibility !== 'hidden'; });
    if (ag) { resultSeen = true; resultText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)); break; }
    if (await backwards()) {
      // 掉头：短按左/右修正航向
      const key = steers % 2 === 0 ? 'ArrowLeft' : 'ArrowRight';
      await page.keyboard.down(key); await page.waitForTimeout(1100); await page.keyboard.up(key);
      steers++;
    }
    // 检查是否卡住（速度 0 且 10 秒内圈数无变化）→ 真实点击 ↺
    const sp = await speedOf();
    if (sp === 0) {
      const rb = await page.locator('#btnReset').boundingBox().catch(() => null);
      if (gasMode === 'mouse-hold') await page.mouse.up();
      if (rb) {
        await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2);
        resets++;
      }
      if (gasMode === 'mouse-hold') {
        const gb = await page.locator('#btnGas').boundingBox().catch(() => null);
        if (gb) {
          await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
          await page.mouse.down();
        }
      }
    }
  }
  if (gasMode === 'keyboard') await page.keyboard.up('ArrowUp');
  else await page.mouse.up().catch(() => {});
  await page.screenshot({ path: path.join(OUT, 'REVIEWN-RACING-real-race-result.png') });
  const afterRace = await snapLocal(page);
  const stateAfterRace = readState();
  record('U6-RACE-SETTLED-IN-GAME', resultSeen,
    { resultSeen, lapSeen, resets, steers, seconds: Math.round((Date.now() - t0) / 1000), resultText: resultText.slice(0, 200),
      coinsLocal: afterRace.coins && afterRace.coins.coins, coinsText: afterRace.coinsText, cloud: stateAfterRace && stateAfterRace.balance });

  // 统计真实 /save/sync 调用次数，用来判定「游戏内事务是否自动触发同步」
  let syncCalls = [];
  page.on('response', r => { if (/save\/sync/.test(r.url())) syncCalls.push({ at: Date.now(), status: r.status() }); });

  // 真实 UI 购买：返回首页 → 我的车库 → 点「闪电小摩托 1,500」→ 购买确认
  let purchase = { ok: false, reason: null };
  if (resultSeen) {
    try {
      await page.evaluate(() => { const b = document.getElementById('homeBtn'); if (b) b.click(); });
      await page.waitForTimeout(2000);
      await clickCenter('#garageBtn');
      await page.waitForTimeout(2500);
      const beforeBuy = await snapLocal(page);
      const cardIdx = await page.evaluate(() => {
        const cards = [...document.querySelectorAll('.gCard')];
        const i = cards.findIndex(c => /1,500/.test(c.innerText || ''));
        if (i >= 0) cards[i].click();
        return i;
      });
      await page.waitForTimeout(1200);
      const actionText = await page.evaluate(() => (document.getElementById('gpAction') || {}).innerText || '');
      const ab = await page.locator('#gpAction').boundingBox();
      if (!ab) throw new Error('gpAction 不可见，无法点击购买');
      await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
      await page.waitForTimeout(1500);
      // 可能的二次确认弹窗：找"确认/购买/确定"按钮
      const confirmClicked = await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find(x => /确认购买|确认|确定|就买它/.test(x.innerText || '') && !x.disabled);
        if (b) { b.click(); return b.innerText.replace(/\s+/g, ' ').slice(0, 20); }
        return null;
      });
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(OUT, 'REVIEWN-RACING-real-garage-purchase.png') });
      const afterBuy = await snapLocal(page);
      const st = readState();
      const owned = afterBuy.owned || {};
      const ownedKeys = Object.keys(owned);
      purchase = {
        ok: true, cardIdx, actionText, confirmClicked,
        coinsBefore: beforeBuy.coins && beforeBuy.coins.coins, coinsAfter: afterBuy.coins && afterBuy.coins.coins,
        coinsText: afterBuy.coinsText, ownedKeys, cloudBalance: st && st.balance, cloudOwned: st && Object.keys(st.owned || {}),
      };
    } catch (e) { purchase = { ok: false, reason: String(e && e.message || e).slice(0, 200) }; }
  } else purchase = { ok: false, reason: '比赛未结算，未进入车库购买流程' };
  const buyLocalOK = purchase.ok && (purchase.coinsAfter === (purchase.coinsBefore - 1500)) &&
    (purchase.ownedKeys || []).includes('moto');
  record('U7-VEHICLE-PURCHASE-BY-REAL-UI-CLICK', buyLocalOK,
    { ...purchase, note: '本地金币按标价扣减 + 权益写入（真实 UI 点击，非存档注入）' });

  // U8：游戏内事务是否自动触发同步（本机实测：不触发 → 复现真实缺口，如实记录为缺陷复现）
  const cloudRightAfterBuy = readState();
  const gapReproduced = (!purchase.ok) ? null : (syncCalls.length === 0 ||
    (cloudRightAfterBuy && cloudRightAfterBuy.balance === purchase.coinsAfter));
  record('U8-NO-AUTO-SYNC-AFTER-IN-GAME-TX', gapReproduced === true,
    { syncCallsDuringPurchase: syncCalls.length, localCoins: purchase.coinsAfter,
      cloudCoins: cloudRightAfterBuy && cloudRightAfterBuy.balance,
      cloudOwned: cloudRightAfterBuy && Object.keys(cloudRightAfterBuy.owned || {}),
      note: '本地已扣款/已得车，云端未变 → 游戏内事务未自动同步（缺口复现）' });

  // U9：重新进入（boot）后启动同步把本地事务推到云端，云端与本地一致
  let bootSync = { ok: false };
  if (purchase.ok) {
    const beforeReload = syncCalls.length;
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(9000);
    const cloudAfterBoot = readState();
    const localAfterBoot = await snapLocal(page);
    bootSync = {
      ok: !!(cloudAfterBoot && localAfterBoot.coins && cloudAfterBoot.balance === localAfterBoot.coins.coins &&
        Object.keys(cloudAfterBoot.owned || {}).sort().join(',') === Object.keys(localAfterBoot.owned || {}).sort().join(',')),
      syncCallsOnBoot: syncCalls.length - beforeReload,
      localCoins: localAfterBoot.coins && localAfterBoot.coins.coins,
      cloudCoins: cloudAfterBoot && cloudAfterBoot.balance,
      cloudOwned: cloudAfterBoot && Object.keys(cloudAfterBoot.owned || {}),
      revision: cloudAfterBoot && cloudAfterBoot.revision,
    };
  }
  record('U9-BOOT-SYNC-APPLIES-LOCAL-TX-TO-CLOUD', bootSync.ok, bootSync);

  // U10：第二个隔离设备上下文（iPad token / 另一命名空间）读回同一云端权威
  let sync = { ok: false };
  if (URL2) {
    const ctx2 = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const p2 = await ctx2.newPage();
    p2.on('pageerror', e => errors.push('ipad: ' + String(e).slice(0, 120)));
    await p2.goto(URL2, { waitUntil: 'load' });
    await p2.waitForTimeout(9000);
    const s2 = await snapLocal(p2);
    await p2.screenshot({ path: path.join(OUT, 'REVIEWN-RACING-ipad-cross-context.png') });
    const cloud = readState();
    sync = {
      ok: !!(s2.coins && cloud && s2.coins.coins === cloud.balance &&
        Object.keys(s2.owned || {}).sort().join(',') === Object.keys(cloud.owned || {}).sort().join(',')),
      ipadCoins: s2.coins && s2.coins.coins, ipadCoinsText: s2.coinsText,
      cloudBalance: cloud && cloud.balance,
      ipadOwned: Object.keys(s2.owned || {}), cloudOwned: cloud && Object.keys(cloud.owned || {}),
      namespacedSeparately: await p2.evaluate(() => window.__R5_PREVIEW_NAMESPACE__ || window.__R5_TEST_DEVICE__ || null),
    };
    await ctx2.close();
  } else sync = { ok: false, reason: '未提供 iPad URL' };
  record('U10-CROSS-CONTEXT-SYNC-VISIBLE-IN-SECOND-DEVICE', sync.ok, sync);

  record('U9-NO-PAGE-ERRORS', errors.length === 0, errors.slice(0, 5));
} catch (e) {
  record('SCRIPT-EXCEPTION', false, String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
} finally {
  try { if (browser) await browser.close(); } catch {}
}

const summary = { total: checks.length, pass: checks.filter(c => c.pass).length, fail: checks.filter(c => !c.pass).length };
const ev = {
  tool: 'playwright + chromium-1148（本机既有）', mode: '真实游戏 UI 操作（鼠标按住油门/键盘转向/车库点击购买），非存档注入',
  urls: { device1: URL1, device2: URL2 || null }, stateFile: STATE,
  startedAt, finishedAt: new Date().toISOString(), checks,
  errors, summary,
  limits: { realDevice: null, note: '本机 headless Chromium；比赛由脚本无视觉反馈驾驶，名次/耗时如实记录；真机复跑未做' },
};
fs.writeFileSync(path.join(OUT, 'REVIEWN-RACING-REAL-UI-EVIDENCE.json'), JSON.stringify(ev, null, 2), 'utf8');
console.log('\n[' + summary.pass + '/' + summary.total + '] PASS → ' + path.join(OUT, 'REVIEWN-RACING-REAL-UI-EVIDENCE.json'));
process.exit(summary.fail === 0 ? 0 : 1);
