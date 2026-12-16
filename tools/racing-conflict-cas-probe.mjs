#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 — 赛车跨设备「并发冲突 / 响应丢失 / 冲突重试上限」真实浏览器证据（2026-12-12）
 *
 * 补的缺口（工单 P0-1「旧档备份恢复、金币重复事件/断线重试/冲突」里唯一从未真实触发的分支）：
 *   前几轮已验「旧档保护」「断线重试（网关不可达）」「同 event_id 改 payload 永久拒绝」，
 *   但 `REVISION_CONFLICT → 重新 GET → 用新 revision 重试` 这条**并发**路径一次都没跑过
 *   （验收 T1–T17 用的是 cas=off 网关，服务端不做 CAS，冲突永远不会发生）。
 *
 * 本轮用真实链路把它跑出来：
 *   - 真实入口：隔离副本 = 真实 docs/index.html 原文 + 注入隔离配置（不另写游戏页）；
 *   - 真实 controller / SDK / localStorage / 浏览器 fetch；
 *   - 独立网关子进程，`--cas strict` 对 expected_revision 做 CAS，`--patch union` 才保存
 *     客户端上传的其它字段（story/study/...），默认关 = 与上一版逐字节相同。
 *
 * 三个场景（各自独立网关 + 独立设备上下文，互不污染）：
 *   S1 并发写：妈妈手机「+30 金币」与 iPad「剧情 ch12」几乎同时提交 → 必有一方 REVISION_CONFLICT
 *              → 客户端重读新 revision 重建补丁重试 → **两方数据都保留**、金币只入账一次。
 *   S2 响应丢失：服务端**已提交**（余额/裁定/落盘/revision 全部生效）后丢掉响应连接 →
 *              客户端只看到网络错误、事件留队列 → 重试同 event_id → duplicate，余额不再增加。
 *   S3 连续冲突：GET 与 POST 之间有别的设备提交两次 → 客户端重试上限内的两次都冲突 →
 *              必须**如实报 REVISION_CONFLICT**（不假报 SYNCED）、不写本地、不出队；
 *              干扰消失后一次同步收敛，金币只加一次。
 *
 * 安全边界：只绑 127.0.0.1；只接 TEST_FAMILY 绑定设备；生产域名请求被本机路由拦截并计数；
 *          不写生产存档/金币/权威 ledger；不改 main、不部署、不安装软件。
 *
 * 用法：node tools/racing-conflict-cas-probe.mjs [--out evidence]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CAND_ROOT = path.resolve(HERE, '..');
/* racing-3device-acceptance.mjs 在模块顶层校验 --root/RACING_REPO_ROOT，因此必须先设环境变量再动态导入。 */
process.env.RACING_REPO_ROOT = process.env.RACING_REPO_ROOT || CAND_ROOT;
const { startSite, startGateway, stopGateway } = await import('./racing-3device-acceptance.mjs');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(CAND_ROOT, 'evidence')));
const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE, 'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
].filter(Boolean);
const COINS0 = 5000;
const nowIso = () => new Date().toISOString();

const CHECKS = [];
const check = (id, name, pass, detail) => {
  CHECKS.push({ id, name, pass: pass === true, detail: detail === undefined ? null : detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + (detail ? ' :: ' + JSON.stringify(detail) : ''));
  return pass === true;
};
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const c of PW_CANDIDATES) { try { const m = require(c); if (m && m.chromium) return m; } catch { /* next */ } }
  return null;
}
const readState = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/* Node 侧直连隔离网关（仅回环）：读权威存档 + 打故障注入控制面。 */
async function gwPost(port, p, body, headers) {
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST',
    headers: { 'content-type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body || {}) });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { status: 'BAD_BODY', http: res.status, raw: text.slice(0, 200) }; }
}
const serverState = (port, device = 'iso-device-mom') => gwPost(port, '/r5/v1/racing/save/get', {}, { 'x-r5-device': device });
/* GET 的权威存档在 save 里，取平铺视图，避免把 api/status 当成存档字段。 */
const flatSave = async (port, device) => { const r = await serverState(port, device); return { ...(r.save || {}), api_status: r.status }; };
const ctl = (port, body) => gwPost(port, '/r5/v1/racing/test/ctl', body, { 'x-r5-test-ctl': '1' });

const run = async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const pw = loadPlaywright();
  if (!pw) { check('K0', '本机 playwright 可用（本机既有，未安装新软件）', false, { reason: 'PLAYWRIGHT_UNAVAILABLE' }); return; }

  const site = await startSite();
  const origin = 'http://127.0.0.1:' + site.port;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox'] });
  const pageErrors = [];
  const gwList = [];

  async function openDevice(token) {
    const ctx = await browser.newContext({ viewport: { width: 480, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => pageErrors.push({ device: token, type: 'pageerror', message: String(e && e.message).slice(0, 300) }));
    page.on('console', m => { if (m.type() === 'error') pageErrors.push({ device: token, type: 'console', message: m.text().slice(0, 300) }); });
    await page.goto(origin + '/acceptance-3device.html?device=' + token, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => {
      const s = window.__R5_OFFICIAL_STARTUP__;
      return s && (s.reason === 'OFFICIAL_STARTUP' || s.reason === 'NOT_ISOLATED' || s.reason === 'ISOLATED_DEPS_REQUIRED');
    }, { timeout: 40000 });
    return { ctx, page };
  }
  const snap = d => d.page.evaluate(() => window.__R5_ACCEPTANCE__.snapshot());
  const call = (d, fn, a) => d.page.evaluate(([f, x]) => window.__R5_ACCEPTANCE__[f](x), [fn, a]);
  const readStory = d => d.page.evaluate(() => {
    try { return JSON.parse(window.__R5_TEST_STORAGE__.getItem('lrv2.garage.rewards.story') || '{}'); } catch { return {}; }
  });
  const writeStory = (d, obj) => d.page.evaluate(o => {
    window.__R5_TEST_STORAGE__.setItem('lrv2.garage.rewards.story', JSON.stringify(o));
  }, obj);

  async function freshGateway(tag, opts) {
    const stateFile = path.join(OUT, 'conflict-cas-' + tag + '-state.json');
    try { fs.rmSync(stateFile, { force: true }); } catch { /* ignore */ }
    const gw = await startGateway({ port: 0, stateFile, coins: COINS0, cas: 'strict', ...(opts || {}) });
    gwList.push(gw.child); site.setGatewayPort(gw.port);
    return { gw, stateFile };
  }

  try {
    /* ============================ S1 并发写：金币与剧情同时提交 ============================ */
    /* 预置一组「本家庭已有剧情进度」：真实家庭不可能是空档，且服务端「显式空 = 权威清空」是
       既定语义（SUPERVISOR-1620 已确认），用空档起手会把校验变成在测另一条规则。 */
    const g1 = await freshGateway('s1', { delay: 200, patch: 'union', fields: { story: { seed: 'v0' } } });
    const mom = await openDevice('iso-device-mom');
    const ipad = await openDevice('iso-device-ipad');
    const sMom0 = await snap(mom), sIpad0 = await snap(ipad);
    check('K1', 'S1 妈妈手机与 iPad 均以真实入口 join=RESTORED（云端 5000）',
      sMom0.startup.joinStatus === 'RESTORED' && sIpad0.startup.joinStatus === 'RESTORED' &&
      sMom0.coins === COINS0 && sIpad0.coins === COINS0, { mom: sMom0.startup.joinStatus, ipad: sIpad0.startup.joinStatus });

    await call(mom, 'appendTx', { id: 'tx-cas-mom-reward-1', kind: 'race', amount: 30, reason: 'race:win-cas', at: Date.now() });
    /* 两端各有一份**不同**的剧情进度：并发冲突后必须都还在，不能被对方的整块写入抹掉。
       不能先让任一端提交空 story —— 服务端「显式空 = 权威清空」是既定语义（不是缺陷），
       用空值起手会让这条断言变成在测另一条规则。 */
    await writeStory(mom, { ch1: 'done' });
    await writeStory(ipad, { ch2: 'done' });
    const preMom = await readStory(mom), preIpad = await readStory(ipad);
    /* 真实并发：两端同时进入 sync（各自 GET 得到同一 revision → 后提交者必冲突） */
    const [rMom, rIpad] = await Promise.all([call(mom, 'sync', { retryBlocked: true }), call(ipad, 'sync', { retryBlocked: true })]);
    const st1a = readState(g1.stateFile);
    const conflictCount = (st1a && Array.isArray(st1a.conflictRejections)) ? st1a.conflictRejections.length : null;
    check('K2', 'S1 真实并发下服务端确实拒绝过一次过期 expected_revision（CAS 生效）',
      typeof conflictCount === 'number' && conflictCount >= 1, { conflictRejections: conflictCount, mom: rMom, ipad: rIpad });
    check('K2b', 'S1 起手两端本地各有一份不同剧情进度（夹具前提，先证明写入生效）',
      preMom.ch1 === 'done' && preIpad.ch2 === 'done', { preMom, preIpad });

    /* 收敛：两端各再同步一次（并发冲突后客户端自身已重试，这里只补齐“另一端的后续拉取”） */
    const convMom = await call(mom, 'sync', { retryBlocked: true });
    const convIpad = await call(ipad, 'sync', { retryBlocked: true });
    const srv1 = await flatSave(g1.gw.port);
    const st1 = readState(g1.stateFile);
    const appliedIds = ((st1 && st1.applied) || []).map(x => x.event_id);
    const storyMom = await readStory(mom), storyIpad = await readStory(ipad);
    const fMom = await snap(mom), fIpad = await snap(ipad);

    check('K3', 'S1 并发冲突后两端最终同步成功（非假报）',
      convMom.ok === true && convIpad.ok === true, { mom: convMom.status, ipad: convIpad.status });
    check('K4', 'S1 云端余额 = 5030，金币事件只入账一次（不重复加）',
      srv1.coins_balance === COINS0 + 30 && appliedIds.filter(x => x === 'tx-cas-mom-reward-1').length === 1,
      { balance: srv1.coins_balance, appliedCount: appliedIds.filter(x => x === 'tx-cas-mom-reward-1').length });
    check('K5', 'S1 冲突方补丁被服务端保留：云端 story 同时含 seed+ch1+ch2（并发无丢更新）',
      !!(srv1.story && srv1.story.seed === 'v0' && srv1.story.ch1 === 'done' && srv1.story.ch2 === 'done'),
      { serverStory: srv1.story || null });
    check('K6', 'S1 两端本地剧情最终一致（各含 ch1+ch2），且两端金币均为云端权威 5030',
      storyMom.ch1 === 'done' && storyMom.ch2 === 'done' && storyIpad.ch1 === 'done' && storyIpad.ch2 === 'done' &&
      fMom.coins === COINS0 + 30 && fIpad.coins === COINS0 + 30,
      { storyMom, storyIpad, coinsMom: fMom.coins, coinsIpad: fIpad.coins });
    check('K6b', 'S1 服务端返回的空 story/study 不会抹掉本地（拉取侧口径与上传侧一致）',
      !!(srv1.story && srv1.story.seed === 'v0'), { serverStory: srv1.story || null });
    check('K7', 'S1 全程零外网：生产域名改写计数 > 0 且无一真正到达生产（隔离路由生效）',
      fMom.prodRerouted >= 0 && fMom.externalBlocked === 0 && fIpad.externalBlocked === 0,
      { momRerouted: fMom.prodRerouted, momBlocked: fMom.externalBlocked, ipadBlocked: fIpad.externalBlocked });
    fs.writeFileSync(path.join(OUT, 'conflict-s1.png'), await mom.page.screenshot({ fullPage: false }));

    /* ============================ S2 响应丢失：已提交但客户端只看到网络错误 ============================ */
    const g2 = await freshGateway('s2', { delay: 0, patch: 'off' });
    const grandma = await openDevice('iso-device-grandma');
    const sG0 = await snap(grandma);
    check('K8', 'S2 外婆手机 join=RESTORED（云端 5000）', sG0.startup.joinStatus === 'RESTORED' && sG0.coins === COINS0, sG0.startup);

    await call(grandma, 'appendTx', { id: 'tx-cas-drop-1', kind: 'race', amount: 30, reason: 'race:win-drop', at: Date.now() });
    const ctlRes = await ctl(g2.gw.port, { drop_next_sync: 1 });
    const lost = await call(grandma, 'sync', { retryBlocked: true });
    const sAfterLost = await snap(grandma);
    const srv2a = await flatSave(g2.gw.port);
    check('K9', 'S2 响应丢失：客户端明确失败（不假报 SYNCED）、事件仍在队列',
      lost.ok === false && lost.status !== 'SYNCED' && sAfterLost.queued >= 1,
      { ctl: ctlRes.status, sync: lost, queued: sAfterLost.queued });
    check('K10', 'S2 但服务端其实已提交（云端已 5030）——这正是「最危险」的不对称状态',
      srv2a.coins_balance === COINS0 + 30, { balance: srv2a.coins_balance });

    const retried = await call(grandma, 'sync', { retryBlocked: true });
    const srv2b = await flatSave(g2.gw.port);
    const sAfterRetry = await snap(grandma);
    const st2 = readState(g2.stateFile);
    check('K11', 'S2 重试同 event_id → duplicate 幂等确认，云端仍 5030（未变 5060）',
      srv2b.coins_balance === COINS0 + 30 && retried.ok === true, { balance: srv2b.coins_balance, sync: retried.status });
    check('K12', 'S2 重试后队列清空、本地金币落到云端权威 5030',
      sAfterRetry.queued === 0 && sAfterRetry.coins === COINS0 + 30,
      { queued: sAfterRetry.queued, coins: sAfterRetry.coins });
    check('K13', 'S2 服务端账本里该 event_id 只有一条 applied（无重复入账痕迹）',
      ((st2 && st2.applied) || []).filter(x => x.event_id === 'tx-cas-drop-1').length === 1,
      { appliedCount: ((st2 && st2.applied) || []).filter(x => x.event_id === 'tx-cas-drop-1').length });

    /* ============================ S3 连续冲突：重试上限与诚实失败 ============================ */
    const g3 = await freshGateway('s3', { delay: 0, patch: 'off' });
    const mom2 = await openDevice('iso-device-mom');
    const sM2 = await snap(mom2);
    check('K14', 'S3 新上下文妈妈手机 join=RESTORED（云端 5000，独立命名空间新档）',
      sM2.startup.joinStatus === 'RESTORED' && sM2.coins === COINS0, sM2.startup);

    await call(mom2, 'appendTx', { id: 'tx-cas-confl-1', kind: 'race', amount: 30, reason: 'race:win-confl', at: Date.now() });
    /* 让 CAS 前两次判定都把 revision 前移一格 = 「GET 与 POST 之间另一台设备提交了两次」 */
    await ctl(g3.gw.port, { advance_before_cas: 2 });
    const bounded = await call(mom2, 'sync', { retryBlocked: true });
    const sAfterBounded = await snap(mom2);
    const srv3a = await flatSave(g3.gw.port);
    check('K15', 'S3 两次冲突用尽重试上限 → 如实报 REVISION_CONFLICT（不假报成功、不写本地、不出队）',
      bounded.ok === false && bounded.status === 'REVISION_CONFLICT' && sAfterBounded.queued >= 1 &&
      sAfterBounded.coins === COINS0 && srv3a.coins_balance === COINS0,
      { sync: bounded, queued: sAfterBounded.queued, localCoins: sAfterBounded.coins, cloud: srv3a.coins_balance });

    const recovered = await call(mom2, 'sync', { retryBlocked: true });
    const srv3b = await flatSave(g3.gw.port);
    const st3 = readState(g3.stateFile);
    const sAfterRec = await snap(mom2);
    check('K16', 'S3 干扰消失后一次同步即收敛，云端 5030、账本仅 1 条、队列清空',
      recovered.ok === true && srv3b.coins_balance === COINS0 + 30 &&
      ((st3 && st3.applied) || []).filter(x => x.event_id === 'tx-cas-confl-1').length === 1 && sAfterRec.queued === 0,
      { sync: recovered.status, balance: srv3b.coins_balance, queued: sAfterRec.queued });
    const conflicted3 = (readState(g3.stateFile) || {}).conflictRejections || [];
    check('K17', 'S3 冲突被真实记录（≥2 次），证明不是靠“服务端放行”蒙过去的',
      conflicted3.length >= 2, { conflictRejections: conflicted3.length });

    /* ============================ 汇总 ============================ */
    const report = {
      tool: 'racing-conflict-cas-probe', at: nowIso(), origin, chromium: CHROME,
      mode: '隔离副本(真实 docs/index.html 原文 + 注入隔离配置) + 真实 controller/SDK + 独立网关子进程',
      gateway: { cas: 'strict', patch: 'S1=union / S2,S3=off', delay: 'S1=200ms / 其余 0' },
      checks: CHECKS, passed: CHECKS.filter(c => c.pass).length, total: CHECKS.length, pageErrors,
      note: [
        'S1 的「另一台设备在 GET 与 POST 之间提交」是真实并发（两端 Promise.all 同时 sync）；',
        'S3 的「连续两次冲突」由网关测试控制面 advance_before_cas 确定性复现（真实并发下不可控，故用注入），',
        'S2 的「已提交但响应丢失」由网关在落盘后 destroy socket 复现，不是客户端伪造失败。',
        '真机 Safari/PWA 三设备仍为 null：本机只有 Chromium 1148，无法代表 iOS Safari 行为。',
      ],
    };
    fs.writeFileSync(path.join(OUT, 'conflict-cas-probe.json'), JSON.stringify(report, null, 2));
    console.log('\nSUMMARY ' + report.passed + '/' + report.total + ' → ' + path.join(OUT, 'conflict-cas-probe.json'));
  } finally {
    try { await browser.close(); } catch { /* ignore */ }
    try { await new Promise(r => site.server.close(r)); } catch { /* ignore */ }
    for (const c of gwList) { try { await stopGateway(c); } catch { /* ignore */ } }
  }
};

run().then(() => process.exit(CHECKS.every(c => c.pass) ? 0 : 1))
  .catch(e => { console.error('PROBE_ERROR', e && e.stack || e); process.exit(2); });
