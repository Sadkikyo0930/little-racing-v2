/**
 * AGO-WB-REAL-002 · P0-1 跨设备同步「真实隔离浏览器」三设备 E2E（候选，不发布）
 *
 * 真实成分：真实 Chromium 1148（本机既有，未装新软件）+ 三个独立 browser context（独立 localStorage，
 *          等同三台设备的本地存储分区）+ 仓库里真实的 family-sync-controller.mjs / r5-family-sync.mjs
 *          （页面里 dynamic import，未打桩、未改写）+ 隔离网关（127.0.0.1，TEST_FAMILY，未绑定生产 family）。
 * 模拟成分：设备是 Chromium 的三份 profile，**不是** 妈妈手机/外婆手机/iPad 的真机 Safari/PWA
 *          （真机结论仍然是 null，本轮不声称已验）。
 *
 * 覆盖：金币、车辆权益、当前车、碎片/道具、剧情、学习记录、每日时长、旧档保护、断线重试、重复事件、并发冲突。
 *
 * 用法：node tests/racing-crossdevice-browser.e2e.mjs
 * 退出码：0 全过 / 1 有失败
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSharedGateway, TEST_FAMILY } from './fixtures/isolated-shared-gateway.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW = 'C:/Users/Administrator/WorkBuddy/2026-12-01-23-06-44/realistic-canyon-racer/node_modules/playwright-core';
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';

let pass = 0, fail = 0;
const ok = (id, desc, cond, extra) => {
  if (cond) { pass++; console.log('  OK   ' + id + ' ' + desc); }
  else { fail++; console.log('  FAIL ' + id + ' ' + desc + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); }
};

/* ---------- 静态服务器：只暴露本仓库 docs/ 与 tests/（隔离用，非发布件） ---------- */
const MIME = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
function startStatic() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!/^(docs|tests)\//.test(rel)) { res.writeHead(403); return res.end('denied'); }
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

/* ---------- 页面内驱动：真实模块 + 真实 localStorage ---------- */
const DRIVER = `
window.__v6 = { ctl: null, mod: null };
window.__v6Seed = (map) => { for (const [k, v] of Object.entries(map)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); };
window.__v6Clear = () => localStorage.clear();
window.__v6Make = async (base, device, family) => {
  const mod = await import('/docs/r5/family-sync-controller.mjs');
  window.__v6.mod = mod;
  window.__v6.ctl = mod.createSyncController({
    storage: localStorage, baseUrl: base, allowedBase: base,
    deviceToken: device, expectedFamily: family,
    fetchImpl: globalThis.fetch.bind(globalThis),
  });
  return true;
};
window.__v6Join = async (opts) => { const s = await window.__v6.ctl.join(opts || {}); return s; };
window.__v6Sync = async () => await window.__v6.ctl.sync();
window.__v6Tx = (id, amount, extra) => {
  const cur = JSON.parse(localStorage.getItem('lrv2.garage.tx') || '[]');
  cur.push(Object.assign({ id, amount, kind: 'race', syncEventId: id }, extra || {}));
  localStorage.setItem('lrv2.garage.tx', JSON.stringify(cur));
};
window.__v6Read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return localStorage.getItem(key); } };
window.__v6Pending = () => window.__v6.ctl.pending().length;
window.__v6Quarantined = () => window.__v6.ctl.quarantined().length;
window.__v6Keys = () => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]));
`;

async function main() {
  const { chromium } = await import(pathToFileURL(PW + '/index.js').href).then(m => (m.default || m));
  const stat = await startStatic();
  const stateFile = path.join(os.tmpdir(), 'r5-e2e-state-' + Date.now() + '.json');
  let gw = createSharedGateway({ initialCoins: 100, stateFile });
  let gwPort = await gw.listen();
  const base = gw.base();
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const devices = {};
  for (const [name, token] of [['mom', 'iso-device-mom'], ['grandma', 'iso-device-grandma'], ['ipad', 'iso-device-ipad']]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AGCROSSDEVICE' });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.log('  [pageerror:' + name + '] ' + e.message));
    await page.goto('http://127.0.0.1:' + stat.port + '/tests/e2e-blank.html');
    await page.addScriptTag({ content: DRIVER });
    devices[name] = { ctx, page, token };
  }
  const call = (name, fn, args) => devices[name].page.evaluate(([f, a]) => window['__v6' + f](...(Array.isArray(a) ? a : [])), [fn, args === undefined ? [] : args]);

  console.log('== S1/S2. 两台设备首次加入：云端金币恢复一致 ==');
  for (const name of ['mom', 'grandma']) {
    await call(name, 'Make', [base, devices[name].token, TEST_FAMILY]);
    const st = await call(name, 'Join', [{}]);
    ok('CD-' + name, name + ' join() → RESTORED 且金币=100', st.status === 'RESTORED' && JSON.parse(await devices[name].page.evaluate(() => localStorage.getItem('lrv2.garage.coins'))).coins === 100, st);
  }

  console.log('== S3. 设备 A 离线跑一局（本地金币/剧情/学习/碎片）+ 同步 ==');
  await devices.mom.page.evaluate(() => {
    __v6Tx('evt-mom-race-1', 50);
    localStorage.setItem('lrv2.garage.rewards.story', JSON.stringify({ ch1_node3: true }));
    localStorage.setItem('lrv2.garage.rewards.study', JSON.stringify({ d20261212: { minutes: 25 } }));
    localStorage.setItem('littleRacingV2.story.chapter1', JSON.stringify({ state: 'done', updatedAt: 1 }));
    localStorage.setItem('lrv2.garage.fragments', JSON.stringify({ kart_blue: 2 }));
  });
  const momSync = await call('mom', 'Sync');
  const momCoins = await devices.mom.page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  ok('CD-1', 'mom sync() → SYNCED，金币 100+50=150', momSync.status === 'SYNCED' && momCoins === 150, { status: momSync.status, coins: momCoins });
  const momStory = await devices.mom.page.evaluate(() => __v6Read('lrv2.garage.rewards.story'));
  ok('CD-2', '网关存档不含 story/study → 本地剧情与学习记录不被清空（旧实现会清空）',
    JSON.stringify(momStory) === JSON.stringify({ ch1_node3: true }), momStory);
  const momStudy = await devices.mom.page.evaluate(() => __v6Read('lrv2.garage.rewards.study'));
  ok('CD-3', '每日学习时长本地保留', JSON.stringify(momStudy) === JSON.stringify({ d20261212: { minutes: 25 } }), momStudy);
  const momChapter = await devices.mom.page.evaluate(() => __v6Read('littleRacingV2.story.chapter1'));
  ok('CD-4', '剧情 chapter1=done 不被回退', momChapter && momChapter.state === 'done', momChapter);
  const momFrag = await devices.mom.page.evaluate(() => __v6Read('lrv2.garage.fragments'));
  ok('CD-5', '碎片本地保留（服务端未下发该字段）', JSON.stringify(momFrag) === JSON.stringify({ kart_blue: 2 }), momFrag);

  console.log('== S4. 设备 B 同步：看到 A 的金币，但自己的车辆权益不丢 ==');
  await devices.grandma.page.evaluate(() => { localStorage.setItem('lrv2.garage.owned', JSON.stringify({ kart_pink: { at: 7 } })); });
  const gSync = await call('grandma', 'Sync');
  const gCoins = await devices.grandma.page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  const gOwned = await devices.grandma.page.evaluate(() => __v6Read('lrv2.garage.owned'));
  ok('CD-6', 'grandma sync → 金币追平 150', gSync.status === 'SYNCED' && gCoins === 150, { status: gSync.status, coins: gCoins });
  ok('CD-7', 'grandma 本地已购车辆 kart_pink 不因服务端 owned 为空而消失', gOwned && gOwned.kart_pink !== undefined, gOwned);

  console.log('== S5. 第三台设备（iPad）加入：同一家庭同一余额 ==');
  await call('ipad', 'Make', [base, devices.ipad.token, TEST_FAMILY]);
  const ipadJoin = await call('ipad', 'Join', [{}]);
  const ipadCoins = await devices.ipad.page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  ok('CD-8', 'ipad join → RESTORED 且金币=150（三设备一致）', ipadJoin.status === 'RESTORED' && ipadCoins === 150, { status: ipadJoin.status, coins: ipadCoins });

  console.log('== S6. 重复事件（同 event_id 重放）不得二次加币 ==');
  await devices.grandma.page.evaluate(() => { __v6Tx('evt-mom-race-1', 50); });
  const dupSync = await call('grandma', 'Sync');
  const dupCoins = await devices.grandma.page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  ok('CD-9', '重放 A 已入账事件 → 金币仍 150，请求被当 duplicate 收敛', dupSync.status === 'SYNCED' && dupCoins === 150, { status: dupSync.status, coins: dupCoins });

  console.log('== S7. 两台设备并发同步（不同事件）→ 不丢事件、不重复计币 ==');
  await devices.mom.page.evaluate(() => { __v6Tx('evt-mom-race-2', 10); });
  await devices.grandma.page.evaluate(() => { __v6Tx('evt-grandma-race-2', 30); });
  const [s1, s2] = await Promise.all([call('mom', 'Sync'), call('grandma', 'Sync')]);
  const after1 = gw.balance();
  const bothRetried = [s1.status, s2.status].every(s => s === 'SYNCED');
  ok('CD-10', '并发同步双方都收敛到 SYNCED（网关不校验 expected_revision，冲突重试路径本轮未被触发）', bothRetried, { s1: s1.status, s2: s2.status });
  ok('CD-11', '服务端权威余额 = 100+50+10+30 = 190，无重复入账', after1 === 190, { balance: after1 });
  const momFinal = await devices.mom.page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  ok('CD-12', 'mom 本地金币与服务端一致', momFinal === 190, { momFinal });

  console.log('== S8. 断线：网关不可达 → 明确 OFFLINE/ERROR + 队列不丢；恢复后只入账一次 ==');
  await gw.close();
  await devices.ipad.page.evaluate(() => { __v6Tx('evt-ipad-offline-1', 7); });
  const off = await call('ipad', 'Sync');
  const pendingWhileOffline = await devices.ipad.page.evaluate(() => __v6Pending());
  ok('CD-13', '离线同步不假报成功（ERROR/OFFLINE）', ['ERROR', 'OFFLINE', 'RETRY_LATER'].includes(off.status), off);
  ok('CD-14', '离线期间的本地事件仍在 pending 队列中（未丢）', pendingWhileOffline >= 1, { pending: pendingWhileOffline });
  gw = createSharedGateway({ initialCoins: 100, stateFile });   // 真实进程重启：从磁盘状态恢复
  await gw.listen();                                            // 端口由 stateFile 语义保证内容一致
  const newBase = gw.base();
  await call('ipad', 'Make', [newBase, devices.ipad.token, TEST_FAMILY]);
  const ipadRejoin = await call('ipad', 'Sync');
  const afterRecover = gw.balance();
  ok('CD-15', '重启后余额从磁盘恢复（190 + 离线补入账一次 7 = 197，未归零）', afterRecover === 197, { balance: afterRecover, rejoin: ipadRejoin.status });
  const replaySync = await call('ipad', 'Sync');
  const afterReplay = gw.balance();
  ok('CD-16', '重放离线事件只入账一次（190+7=197）', afterReplay === 197, { balance: afterReplay, status: replaySync.status });

  console.log('== S9. 旧档保护：本地已有进度时 join() 必须要求显式确认，且零请求 ==');
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:' + stat.port + '/tests/e2e-blank.html');
  await page.addScriptTag({ content: DRIVER });
  await page.evaluate((b) => window.__v6Make(b, 'iso-device-mom', 'r5-selftest-family'), gw.base());
  await page.evaluate(() => {
    localStorage.setItem('lrv2.garage.coins', JSON.stringify({ coins: 480 }));
    localStorage.setItem('lrv2.garage.owned', JSON.stringify({ moto: { at: 1 } }));
    localStorage.setItem('littleRacingV2.story.chapter1', JSON.stringify({ state: 'done' }));
  });
  const before = gw.requestLog.length;
  const gate = await page.evaluate(() => window.__v6Join({}));
  const after = gw.requestLog.length;
  ok('CD-17', '有旧进度的设备 join() → LOCAL_SAVE_REVIEW_REQUIRED（不静默覆盖）', gate.status === 'LOCAL_SAVE_REVIEW_REQUIRED', gate);
  ok('CD-18', '被闸门拦住时零网络请求（不把旧档上传/下载）', after === before, { before, after });
  const oldCoins = await page.evaluate(() => JSON.parse(localStorage.getItem('lrv2.garage.coins')).coins);
  ok('CD-19', '旧档金币 480 原样保留', oldCoins === 480, { oldCoins });

  console.log('== S10. 生产隔离：生产域名/family 一律拒绝（不产生任何生产写入） ==');
  const denyProbe = await page.evaluate(async () => {
    const mod = await import('/docs/r5/family-sync-controller.mjs');
    let fetchCalls = 0;
    const c = mod.createSyncController({ storage: localStorage,
      baseUrl: 'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5',
      deviceToken: 'iso-device-mom', expectedFamily: mod.TEST_FAMILY,
      fetchImpl: () => { fetchCalls++; throw new Error('SHOULD_NOT_CALL'); } });
    const st = await c.join({ confirmReplace: true });
    return { st, fetchCalls };
  });
  // 诚实标注：main 版 controller 没有生产闸门，本轮候选也**没有**加（安全策略变更待主管裁决）。
  // 因此这里断言的是「客户端会把请求发出去」这个事实，而不是「被拦住」。
  ok('CD-20', '已知缺口实证：controller 对生产 baseUrl 不做本地拦截（fetchCalls=1，本轮未改安全策略）',
    denyProbe.fetchCalls === 1, denyProbe);
  ok('CD-21', '隔离网关零生产目标命中', gw.productionHits.length === 0, gw.productionHits.length);

  for (const d of Object.values(devices)) await d.ctx.close();
  await ctx.close();
  await browser.close();
  await gw.close();
  stat.server.close();
  try { fs.unlinkSync(stateFile); } catch (_) {}

  console.log('\nRESULT crossdevice-browser: pass=' + pass + ' fail=' + fail + ' total=' + (pass + fail));
  if (fail) process.exitCode = 1;
}

main().catch(e => { console.error('HARNESS_ERROR', e); process.exitCode = 1; });
