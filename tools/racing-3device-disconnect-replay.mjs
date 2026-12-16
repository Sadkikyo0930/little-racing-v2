#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / REVIEW-RF — 赛车「三设备断线重放 + 生产网络硬阻断」证据包。
 *
 * 响应 SUPERVISOR-CLOSEOUT-20261210（7578962602）第 2 项点名但上轮未在真实游戏页跑到的部分：
 *   「验证实际游戏页面的字段级旧档保留、金币幂等、车辆及生日车、**三设备断线重放**和**生产网络硬阻断**」。
 *
 * 与既有证据的分工（不重复）：
 *   - tools/racing-3device-acceptance.mjs  顺序三设备（T1–T17），单设备断线重试在 racing-offline-retry-evidence.mjs（R1–R5）。
 *   - 本包只做**并发**：一台设备离线期间另两台真实推进服务端 revision，离线设备回到在线后
 *     用**陈旧 revision** 提交 → 服务端 CAS 拒绝 → 客户端既有「重读 → 重试」路径真实跑通，
 *     且不丢事件、不重复入账、不覆盖他设备新存档。
 *
 * 关键口径（如实标注，不冒充生产）：
 *   1) 生产服务端是否对 expected_revision 做 CAS **未知**（F4a/b 合同待主管裁决）。本包用
 *      `--cas strict` 显式开启的**测试侧**网关模式验证客户端既有代码路径；不据此断言生产行为，
 *      也不改后端合并口径（不自定 max/并集）。
 *   2) 隔离网关**不读 patch**（既有事实，非本轮引入）：因此本包证明的是「事件账本收敛 +
 *      客户端字段级写入」，不能证明生产端 patch 合并语义。字段级旧档保留验的是**客户端**
 *      writeLocalSave 是否会把服务端未返回的字段抹空（F6b 方向）。
 *   3) 冲突窗口用 Playwright route 真实挂起 mom 的 POST 制造，不是改代码伪造。
 *   4) 全部 127.0.0.1 + TEST_FAMILY + 隔离设备令牌；不写生产、不部署、不改 main。
 *
 * 用法：
 *   node tools/racing-3device-disconnect-replay.mjs --root <赛车仓库根> --out evidence
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startSite, startGateway, stopGateway, DEVICES } from './racing-3device-acceptance.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, '..', 'evidence')));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE, 'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
].filter(Boolean);
const VIEWPORTS = {
  'iso-device-mom': {width: 390, height: 844, label: '妈妈手机'},
  'iso-device-grandma': {width: 390, height: 844, label: '外婆手机'},
  'iso-device-ipad': {width: 820, height: 1180, label: 'iPad'},
};
const INITIAL = 5000;
const nowIso = () => new Date().toISOString();
const CHECKS = [];
const check = (id, name, pass, detail) => {
  CHECKS.push({id, name, pass: !!pass, detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + ' :: ' + JSON.stringify(detail));
};

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const c of PW_CANDIDATES) {
    try { const m = require(c); if (m && m.chromium) return m; } catch { /* next */ }
  }
  return null;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, {recursive: true});
  const pw = loadPlaywright();
  if (!pw) throw new Error('PLAYWRIGHT_UNAVAILABLE');
  const stateFile = path.join(OUT, 'RF-gateway-state.json');
  try { fs.rmSync(stateFile, {force: true}); } catch { /* ignore */ }

  const site = await startSite();
  const gw = await startGateway({port: 0, stateFile, coins: INITIAL, cas: 'strict'});
  site.setGatewayPort(gw.port);
  const origin = 'http://' + site.host + ':' + site.port;

  const browser = await pw.chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
  });
  const errors = [];
  const requests = [];   // 所有真实网络请求 URL（用于生产硬阻断断言）
  const externalBlocked = [];   // 浏览器层硬阻断的外网请求（含 Google Fonts 等资源型请求）
  const externalFinished = [];  // 真的完成了的外网请求（必须为空）
  const pages = {};
  const ctxs = {};

  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return null; } };
  const gwStats = () => readState();
  /* 断网窗口标记：窗口内出现的 ERR_INTERNET_DISCONNECTED 是「故意断网」的直接后果，
     必须与真实缺陷分开统计（既不隐瞒也不误判）。 */
  let offlineWindowActive = false;
  async function openDevice(token) {
    const vp = VIEWPORTS[token];
    const ctx = await browser.newContext({viewport: {width: vp.width, height: vp.height}, deviceScaleFactor: 1});
    ctxs[token] = ctx;
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push({device: token, type: 'pageerror', message: String(e && e.message).slice(0, 300), offlineWindow: offlineWindowActive}));
    page.on('console', m => { if (m.type() === 'error') errors.push({device: token, type: 'console', message: m.text().slice(0, 300), offlineWindow: offlineWindowActive}); });
    page.on('request', r => {
      try { const u = new URL(r.url()); requests.push({device: token, origin: u.origin, path: u.pathname}); } catch { /* ignore */ }
    });
    page.on('requestfinished', r => {
      try { const u = new URL(r.url()); if (u.origin !== origin) externalFinished.push({device: token, origin: u.origin, path: u.pathname}); } catch { /* ignore */ }
    });
    /* 浏览器层硬阻断（比页面内 fetch 路由更强）：真实 docs/index.html 里的 <link rel=stylesheet>
       指向 Google Fonts，资源型请求不经过 window.fetch，页面内路由拦不住。这里在 context 层
       把任何非本机 origin 一律 abort，使「零外网字节」成为可测事实，而不是假设。 */
    await ctx.route('**/*', route => {
      let u;
      try { u = new URL(route.request().url()); } catch { return route.abort('blockedbyclient'); }
      if (u.origin === origin) return route.continue();
      externalBlocked.push({device: token, origin: u.origin, path: u.pathname, type: route.request().resourceType()});
      return route.abort('blockedbyclient');
    });
    await page.goto(origin + '/acceptance-3device.html?device=' + token, {waitUntil: 'domcontentloaded', timeout: 45000});
    await page.waitForFunction(() => {
      const s = window.__R5_OFFICIAL_STARTUP__;
      return s && (s.reason === 'OFFICIAL_STARTUP' || s.reason === 'NOT_ISOLATED' || s.reason === 'ISOLATED_DEPS_REQUIRED');
    }, {timeout: 45000});
    pages[token] = page;
    return page;
  }

  const snap = t => pages[t].evaluate(() => window.__R5_ACCEPTANCE__.snapshot());
  const call = (t, fn, a) => pages[t].evaluate(([f, x]) => window.__R5_ACCEPTANCE__[f](x), [fn, a]);
  const localKeys = (t, keys) => pages[t].evaluate(ks => {
    const s = window.__R5_TEST_STORAGE__;
    const out = {};
    for (const k of ks) { const raw = s.getItem(k); try { out[k] = raw == null ? null : JSON.parse(raw); } catch { out[k] = raw; } }
    return out;
  }, keys);
  const putKey = (t, k, v) => pages[t].evaluate(([kk, vv]) => window.__R5_TEST_STORAGE__.setItem(kk, vv), [k, JSON.stringify(v)]);
  const waitCloud = async (pred, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const s = gwStats(); if (s && pred(s)) return {ok: true, state: s, waitedMs: Date.now() - t0}; await sleep(300); }
    return {ok: false, state: gwStats(), waitedMs: Date.now() - t0};
  };

  const ev = {tool: 'playwright(本机既有) + chromium-1148(本机既有) + 真实 docs/index.html 注入隔离配置 + 隔离网关子进程 --cas strict',
    startedAt: nowIso(), origin, initialCoins: INITIAL, casMode: 'strict(测试侧显式开启)', steps: [], checks: CHECKS, errors, requests: []};

  try {
    // ---------- S1 三设备加入 ----------
    for (const token of Object.keys(DEVICES)) {
      await openDevice(token);
    }
    const s1 = {mom: await snap('iso-device-mom'), grandma: await snap('iso-device-grandma'), ipad: await snap('iso-device-ipad')};
    ev.steps.push({step: 'S1 join x3', snap: s1});
    check('D1', '三设备独立命名空间均 join=RESTORED 且余额取云端权威 5000',
      ['mom', 'grandma', 'ipad'].every(k => s1[k].startup.joinStatus === 'RESTORED' && s1[k].coins === INITIAL) &&
      new Set([s1.mom.namespace, s1.grandma.namespace, s1.ipad.namespace]).size === 3, s1);
    const rev0 = gwStats()?.revision;
    check('D2', '服务端基线 revision 记录（CAS 起点）', Number.isInteger(rev0), {revision: rev0});

    // ---------- S2 妈妈手机断网：本地产生事件，云端零变化 ----------
    // 字段级旧档：断网前本地已有剧情/学习/碎片/领取，验证同步后不被服务端未返回字段抹空（F6b 方向）。
    await putKey('iso-device-mom', 'lrv2.garage.rewards.story', {chapter1: 3, chapter2: 1});
    await putKey('iso-device-mom', 'lrv2.garage.rewards.study', {math: 20, chinese: 18});
    await putKey('iso-device-mom', 'lrv2.garage.fragments', {ice_crystal: 4});
    await putKey('iso-device-mom', 'lrv2.garage.claims', [{id: 'claim-old-1', at: 1}]);
    const beforeFields = await localKeys('iso-device-mom', ['lrv2.garage.rewards.story', 'lrv2.garage.rewards.study', 'lrv2.garage.fragments', 'lrv2.garage.claims']);

    await ctxs['iso-device-mom'].setOffline(true);
    offlineWindowActive = true;
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-offline-race', kind: 'race', amount: 30, reason: 'race:win:offline', at: Date.now()});
    await putKey('iso-device-mom', 'lrv2.garage.coins', {coins: INITIAL + 30, appliedRewards: []});
    const momOfflineSync = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const stOffline = gwStats();
    const momOff = await snap('iso-device-mom');
    ev.steps.push({step: 'S2 mom offline earn +30', sync: momOfflineSync, cloud: stOffline, snap: momOff});
    check('D3', '妈妈手机断网：sync 明确 OFFLINE/失败，不伪报 SYNCED',
      momOfflineSync.ok === false && /OFFLINE|ERROR/.test(String(momOfflineSync.reason || momOfflineSync.status)), momOfflineSync);
    check('D4', '断网期间云端零变化（仍 5000 / revision 不变），本地事件留在队列',
      stOffline && stOffline.balance === INITIAL && stOffline.revision === rev0 && momOff.queued >= 1,
      {balance: stOffline && stOffline.balance, revision: stOffline && stOffline.revision, queued: momOff.queued});

    // ---------- S3 外婆手机在线推进 revision ----------
    await call('iso-device-grandma', 'appendTx', {id: 'tx-grandma-race', kind: 'race', amount: 40, reason: 'race:win', at: Date.now()});
    const gSync = await call('iso-device-grandma', 'sync', {retryBlocked: true});
    const stG = gwStats();
    ev.steps.push({step: 'S3 grandma +40', sync: gSync, cloud: stG});
    check('D5', '外婆手机在线 +40 入账（云端 5040），服务端 revision 推进',
      gSync.ok === true && stG.balance === INITIAL + 40 && stG.revision > rev0, {sync: gSync, cloud: stG});

    // ---------- S4 妈妈手机恢复在线，POST 被真实挂起；iPad 期间再推进 ----------
    await ctxs['iso-device-mom'].setOffline(false);
    offlineWindowActive = false;
    let releaseGate;
    const gate = new Promise(r => { releaseGate = r; });
    let gateOpen = false;
    let heldCount = 0;
    await pages['iso-device-mom'].route(u => u.pathname.endsWith('/v1/racing/save/sync'), async route => {
      if (!gateOpen) { heldCount += 1; await gate; }
      await route.continue();
    });
    const momSyncPromise = call('iso-device-mom', 'sync', {retryBlocked: true});
    const t0 = Date.now();
    while (heldCount === 0 && Date.now() - t0 < 15000) await sleep(100);
    check('D6', '妈妈手机首个 /save/sync POST 被真实挂起（冲突窗口已打开，非改代码伪造）', heldCount >= 1, {heldCount});

    // 挂起期间：iPad 在线 +50 → 服务端 revision 继续推进，妈妈手机的 expected_revision 变陈旧
    await call('iso-device-ipad', 'appendTx', {id: 'tx-ipad-race', kind: 'race', amount: 50, reason: 'race:win', at: Date.now()});
    const iSync = await call('iso-device-ipad', 'sync', {retryBlocked: true});
    const stI = gwStats();
    ev.steps.push({step: 'S4 ipad +50 while mom POST held', sync: iSync, cloud: stI});
    check('D7', '挂起期间 iPad +50 入账（云端 5090），服务端 revision 继续推进（妈妈手机的期望值因此变陈旧）',
      iSync.ok === true && stI.balance === INITIAL + 90 && stI.revision > stG.revision, {sync: iSync, cloud: stI});

    // 放行 → 服务端 CAS 拒绝陈旧 revision → 客户端重读 + 重试
    gateOpen = true;
    releaseGate();
    const momResume = await momSyncPromise;
    const stAfter = gwStats();
    const momAfter = await snap('iso-device-mom');
    ev.steps.push({step: 'S5 mom resume (CAS conflict -> reread -> retry)', sync: momResume, cloud: stAfter, snap: momAfter});
    check('D8', '妈妈手机重连同步最终成功（SYNCED/ok），未停在冲突态',
      momResume.ok === true, momResume);
    check('D9', '云端 = 5000+30+40+50 = 5120（事件账本收敛，非取最大、非覆盖他设备新存档）',
      stAfter.balance === INITIAL + 120, {balance: stAfter.balance, expected: INITIAL + 120});
    check('D10', '妈妈手机断网期间的 +30 事件只入账一次（无丢失、无重复）',
      (stAfter.applied || []).filter(a => a.event_id === 'tx-mom-offline-race').length === 1,
      {applied: (stAfter.applied || []).filter(a => a.event_id === 'tx-mom-offline-race')});
    check('D11', '妈妈手机本地余额 = 服务端权威 5120（不是本地 5030，也不是三机最大/相加）',
      momAfter.coins === INITIAL + 120, {localCoins: momAfter.coins});
    check('D12', '妈妈手机队列已清空（服务端确认后才出队）', momAfter.queued === 0, {queued: momAfter.queued});

    // ---------- S6 字段级旧档保留（服务端 save 不含这些字段） ----------
    const afterFields = await localKeys('iso-device-mom', ['lrv2.garage.rewards.story', 'lrv2.garage.rewards.study', 'lrv2.garage.fragments', 'lrv2.garage.claims']);
    const same = JSON.stringify(beforeFields) === JSON.stringify(afterFields);
    ev.steps.push({step: 'S6 field retention', before: beforeFields, after: afterFields});
    check('D13', '同步后剧情/学习/碎片/领取字段逐字段保留（服务端未返回 ≠ 清空）', same, {before: beforeFields, after: afterFields});

    // ---------- S7 购买车辆：扣款一次 + 权益入账 ----------
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-buy-moto', kind: 'purchase', amount: -1500, reason: '购买车辆 moto', vehicle_id: 'moto', at: Date.now()});
    await putKey('iso-device-mom', 'lrv2.garage.coins', {coins: INITIAL + 120 - 1500, appliedRewards: []});
    const buy = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const stBuy = gwStats();
    check('D14', '购买 moto 扣 1500 且权益入账（云端 3620 + owned.moto=true）',
      buy.ok === true && stBuy.balance === INITIAL + 120 - 1500 && stBuy.owned && stBuy.owned.moto === true,
      {sync: buy, cloud: {balance: stBuy.balance, owned: stBuy.owned}});

    // ---------- S8 跨设备重放同一购买事件 → 幂等，不重复扣款 ----------
    await call('iso-device-grandma', 'appendTx', {id: 'tx-mom-buy-moto', kind: 'purchase', amount: -1500, reason: '购买车辆 moto', vehicle_id: 'moto', at: Date.now()});
    const replay = await call('iso-device-grandma', 'sync', {retryBlocked: true});
    const stReplay = gwStats();
    check('D15', '外婆手机重放同一 event_id 购买 → 幂等确认，云端仍 3620（不重复扣款）',
      stReplay.balance === INITIAL + 120 - 1500 &&
      (stReplay.applied || []).filter(a => a.event_id === 'tx-mom-buy-moto').length === 1,
      {sync: replay, balance: stReplay.balance});

    // ---------- S9 三设备收敛 ----------
    const conv = {};
    for (const [token, key] of [['iso-device-mom', 'mom'], ['iso-device-grandma', 'grandma'], ['iso-device-ipad', 'ipad']]) {
      await call(token, 'sync', {retryBlocked: true});
      conv[key] = await snap(token);
    }
    const finalCoins = INITIAL + 120 - 1500;
    check('D16', '三设备最终收敛：金币 3620、owned 含 moto、队列 0',
      ['mom', 'grandma', 'ipad'].every(k => conv[k].coins === finalCoins && conv[k].owned.includes('moto') && conv[k].queued === 0), conv);

    // ---------- S10 生产网络硬阻断 ----------
    const badOrigin = requests.filter(r => r.origin !== origin);
    const prodHostReqs = requests.filter(r => /normal-goose|tcloudbase\.com/.test(r.origin));
    const externalHosts = [...new Set(externalBlocked.map(x => x.origin))];
    const rerouted = {};
    for (const [token, key] of [['iso-device-mom', 'mom'], ['iso-device-grandma', 'grandma'], ['iso-device-ipad', 'ipad']]) {
      rerouted[key] = await pages[token].evaluate(() => ({
        prodRerouted: window.__R5_ACCEPTANCE__.prodRerouted,
        externalBlocked: window.__R5_ACCEPTANCE__.externalBlocked,
        localRequests: window.__R5_ACCEPTANCE__.localRequests,
      }));
    }
    ev.requests = requests;
    ev.externalBlocked = externalBlocked;
    ev.externalFinished = externalFinished;
    ev.steps.push({step: 'S11 network hard-block', badOrigin, prodHostReqs, rerouted,
      externalHosts, blockedCount: externalBlocked.length, finishedExternal: externalFinished.length, total: requests.length});
    check('D19', '生产 API 域名（normal-goose / tcloudbase）零请求发出；全部外网请求被浏览器层阻断且零完成',
      prodHostReqs.length === 0 && externalFinished.length === 0 && externalBlocked.length === badOrigin.length,
      {prodHostReqs: prodHostReqs.slice(0, 3), finishedExternal: externalFinished.slice(0, 3),
        blockedCount: externalBlocked.length, badOriginCount: badOrigin.length, externalHosts});
    check('D20', '各设备被拦截/改写计数已记录（页面内 fetch 路由 prodRerouted 与浏览器层阻断分别可见）',
      ['mom', 'grandma', 'ipad'].every(k => Array.isArray(rerouted[k].externalBlocked)), {rerouted, externalHosts});

    // ---------- S12 页面零错误 ----------
    const offlineInduced = errors.filter(e => e.offlineWindow && /ERR_INTERNET_DISCONNECTED|Failed to fetch|NetworkError/i.test(e.message));
    /* 本包自己 abort 掉 Google Fonts 等外网资源，Chromium 会照实报一条 console error
       （ERR_BLOCKED_BY_CLIENT.Inspector）。这是「阻断成功」的副作用，不是产品缺陷，
       单独计数并明示，绝不混进「零错误」里蒙过去。 */
    const blockInduced = errors.filter(e => !offlineInduced.includes(e) && /ERR_BLOCKED_BY_CLIENT/i.test(e.message));
    const realErrors = errors.filter(e => !offlineInduced.includes(e) && !blockInduced.includes(e));
    ev.findings = [];
    if (externalHosts.some(h => /googleapis|gstatic/.test(h))) {
      ev.findings.push({
        id: 'RF-F1', severity: 'P2（产品真实外部依赖，只报不改）',
        what: '真实 docs/index.html 第 27–33 行用 <link rel=stylesheet> 引 Google Fonts（Bungee/Rubik）',
        why: '资源型请求不走 window.fetch，页面内隔离路由拦不住；大陆网络通常不可达 → 字体回退/首屏变慢。隔离验收必须靠浏览器层阻断才能做到零外网字节。',
        evidence: externalHosts,
      });
    }
    check('D21', '除「故意断网」与「本包主动阻断外网」两类副作用外，三设备零页面错误 / 零 console error',
      realErrors.length === 0, {realErrors: realErrors.slice(0, 5),
        offlineInducedCount: offlineInduced.length, blockInducedCount: blockInduced.length,
        blockInducedSample: blockInduced.slice(0, 2), offlineInducedSample: offlineInduced.slice(0, 2)});

    // ---------- S13 运行中 HUD 是否跟随同步刷新（只观测，不改产品） ----------
    /* 真实页面金币 HUD 由游戏内存状态渲染；同步只写 localStorage。先截一张「同步后、未重载」的
       画面并读 HUD 数字，再重载看是否变成权威值 —— 用来区分「显示陈旧」和「数据写错」。 */
    const hudBefore = {};
    for (const token of Object.keys(DEVICES)) {
      const vp = VIEWPORTS[token];
      try {
        await pages[token].setViewportSize({width: vp.height, height: vp.width});
        await sleep(900);
        await pages[token].screenshot({path: path.join(OUT, 'RF-' + token.replace('iso-device-', '') + '-stale-hud.png'), fullPage: false});
        hudBefore[token] = await pages[token].evaluate(() => {
          const t = (document.body && document.body.innerText) || '';
          const m = t.match(/车库[^\d]{0,6}([\d,]+)/);
          return m ? Number(m[1].replace(/,/g, '')) : null;
        });
      } catch { hudBefore[token] = null; }
    }
    ev.steps.push({step: 'S13 HUD before reload', hudBefore, authoritative: finalCoins});

    const afterReload = {};
    for (const token of Object.keys(DEVICES)) {
      try {
        await pages[token].reload({waitUntil: 'domcontentloaded', timeout: 45000});
        await pages[token].waitForFunction(() => {
          const s = window.__R5_OFFICIAL_STARTUP__;
          return s && (s.reason === 'OFFICIAL_STARTUP' || s.reason === 'NOT_ISOLATED');
        }, {timeout: 45000});
        /* 重载后先过启动页（「正在进入赛道……」），等主菜单出现再读 HUD，否则读到的是过场画面。 */
        try {
          await pages[token].waitForFunction(() => /车库/.test((document.body && document.body.innerText) || ''),
            {timeout: 25000});
        } catch { /* 超时则 hud 记 null，如实标注 */ }
        await sleep(800);
        const s = await snap(token);
        const hud = await pages[token].evaluate(() => {
          const t = (document.body && document.body.innerText) || '';
          const m = t.match(/车库[^\d]{0,6}([\d,]+)/);
          return m ? Number(m[1].replace(/,/g, '')) : null;
        });
        afterReload[token] = {coins: s.coins, hud, owned: s.owned};
      } catch (e) { afterReload[token] = {error: String(e && e.message)}; }
    }
    ev.steps.push({step: 'S13 after reload', afterReload});
    check('D17', '重载后三设备 HUD 与存档均为云端权威 3620（证明是「运行中不刷新」，不是数据写错）',
      ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad']
        .every(t => afterReload[t].coins === finalCoins && afterReload[t].hud === finalCoins),
      afterReload);
    if (Object.values(hudBefore).some(v => v !== null && v !== finalCoins)) {
      ev.findings.push({
        id: 'RF-F3', severity: 'P1（产品观感，只报不改）',
        what: '同步写入 localStorage 后，运行中的游戏金币 HUD 不重绘：云端已是 3620 时屏幕仍显示重载前的值（本轮实测妈妈 5030 / 外婆与 iPad 5000），重载后才变 3620',
        why: '老板/家长跨设备操作时会看到「云端变了但屏幕没变」；是否在进入车库或重开一局后自愈，本包未验证（未做该交互）。证据：RF-*-stale-hud.png 对比 RF-*.png。',
        evidence: {hudBeforeReload: hudBefore, afterReload: Object.fromEntries(Object.entries(afterReload).map(([k, v]) => [k, v.hud]))},
      });
    }

    // ---------- S14 生日车（放在最后：它会触发隔离审核态，避免污染前面设备状态） ----------
    const beforeBirthday = gwStats();
    await call('iso-device-mom', 'appendTx', {id: 'tx-mom-birthday', kind: 'purchase', amount: -999, reason: '购买车辆 birthday-star-6', at: Date.now()});
    const bSync = await call('iso-device-mom', 'sync', {retryBlocked: true});
    const stB = gwStats();
    const momBlocked = await snap('iso-device-mom');
    check('D18', '生日车事件被客户端剔除：云端余额/权益零变化，服务端无该 event_id 入账',
      stB.balance === beforeBirthday.balance &&
      !(stB.applied || []).some(a => a.event_id === 'tx-mom-birthday') &&
      !(stB.owned || {})['birthday-star-6'],
      {sync: bSync, before: beforeBirthday.balance, after: stB.balance});
    if (momBlocked.journalBlocked === 'REVIEW_REQUIRED') {
      ev.findings.push({
        id: 'RF-F2', severity: 'P1（既有客户端行为，只报不改）',
        what: '本地 tx 若生成不出合法事件（本例为生日车购买 tx），capture() 会把它放进 quarantined 并把 journal.blocked 置 REVIEW_REQUIRED',
        why: '该设备此后所有 sync 都会先返回 REVIEW_REQUIRED，直到有人工审核放行；生日车在真实流程由服务端 claim 授予、不应本地购买，但同类「无效本地 tx」会静默阻断整机同步。',
        evidence: {momJournalBlocked: momBlocked.journalBlocked},
      });
    }

    // ---------- 截图 ----------
    /* 真实产品在竖屏会显示「请把手机横过来玩」遮罩（不是缺陷）。为了让人一眼看到真实游戏画面，
       截图前把视口切成横屏（仅截图用，断言已全部完成）。 */
    const shots = [];
    for (const token of Object.keys(DEVICES)) {
      const vp = VIEWPORTS[token];
      const f = path.join(OUT, 'RF-' + token.replace('iso-device-', '') + '.png');
      try {
        await pages[token].setViewportSize({width: vp.height, height: vp.width});
        await sleep(1200);
        await pages[token].screenshot({path: f, fullPage: false});
        shots.push({token, file: path.basename(f), viewport: vp.height + 'x' + vp.width});
      } catch (e) { shots.push({token, error: String(e && e.message)}); }
    }
    ev.screenshots = shots;
  } catch (error) {
    ev.fatal = String(error && error.stack || error).slice(0, 2000);
    console.error(ev.fatal);
  } finally {
    try { await browser.close(); } catch { /* ignore */ }
    await stopGateway(gw.child);
    try { site.server.close(); } catch { /* ignore */ }
  }

  ev.finishedAt = nowIso();
  ev.passed = CHECKS.filter(c => c.pass).length;
  ev.total = CHECKS.length;
  const outFile = path.join(OUT, 'REVIEWRF-3DEVICE-DISCONNECT-REPLAY.json');
  fs.writeFileSync(outFile, JSON.stringify(ev, null, 2));
  console.log('\n' + ev.passed + '/' + ev.total + ' checks passed -> ' + outFile);
  process.exit(ev.passed === ev.total ? 0 : 1);
}

await main();
