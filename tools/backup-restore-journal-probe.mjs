#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 — 备份恢复页（真实产品页）存档替换后同步日志失效的真实浏览器证据（2026-12-13）
 *
 * 为什么要这一份：模块级测试只证明 `restoreRawBackup()` 会失效日志；
 * 但老板/家长实际用的是 `docs/backup-restore.html`，它自带一套 restoreFromData / doReset。
 * 旧版那一页恢复或重置之后，同样把同步日志留在「已接入」状态 —— 在页面上恢复旧档后一联网，
 * 云端存档会把本机写回去，用户看到的是「恢复没生效」，页面还完全没有提示。
 *
 * 隔离口径（重要）：该页 import {previewStorage as localStorage}，即页面里的 localStorage
 * **不是**浏览器全局 localStorage，而是 `r5.isolation.<namespace>.` 前缀的隔离视图（无命名空间则
 * fail-closed 拒绝）。所以本探针先声明命名空间、按前缀落种子数据，并额外断言**裸键零写入**。
 *
 *   B1 页面自身导出的 v2.0 备份可用（逐键 SHA-256 + manifest）
 *   B2 页面上恢复旧档：金币回到备份值，且同步日志置 joined:false / seen:[] / pending:[]
 *   B3 页面明确提示「下次联网同步需家长确认」，并留下复核标记（不静默恢复）
 *   B4 失效时保留审计记录（quarantined / excluded）
 *   B5 篡改备份 → 恢复被拒、同步日志逐字节不变
 *   B6 页面上重置存档 → 同步日志同样失效 + 复核标记
 *   B7 全部写入都落在隔离前缀内，裸产品键零写入；零外网请求
 *
 * 安全边界：只绑 127.0.0.1 静态服务器，只服务候选仓库 docs/；零外网、零生产请求；
 * 不安装任何软件（复用本机既有 Chromium 与 playwright）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT_DIR = path.resolve(process.env.RACING_EVIDENCE_DIR || path.join(ROOT, 'evidence'));
const NS = 'iso-journal-probe';
const PREFIX = 'r5.isolation.' + NS + '.';
const KEY_JOURNAL = PREFIX + 'lrv2.sync.journal.v1';
const KEY_REVIEW = PREFIX + 'lrv2.sync.restore-review.v1';
const KEY_GATE = PREFIX + 'lrv2.sync.restore-gate.v1';
const KEY_GEN = PREFIX + 'lrv2.sync.generation.v1';

const CHROME = process.env.RACING_CHROME ||
  'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW_CANDIDATES = [
  process.env.RACING_PW_MODULE, 'playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright',
  'C:/Users/Administrator/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright',
].filter(Boolean);

const CHECKS = [];
const check = (id, name, pass, detail) => {
  CHECKS.push({ id, name, pass: pass === true, detail: detail === undefined ? null : detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + (detail ? ' :: ' + JSON.stringify(detail) : ''));
  return pass === true;
};

async function loadPlaywright() {
  // playwright 是 CJS 包；Windows 绝对目录用 ESM import 会因「目录不解析」失败，
  // 既有落盘位置必须用 createRequire 加载（本机既有，不安装新依赖）。
  const { createRequire } = await import('node:module');
  const require_ = createRequire(import.meta.url);
  for (const spec of PW_CANDIDATES) {
    try { return require_(spec); } catch (_) { /* next */ }
  }
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function startStatic() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let rel = decodeURIComponent(u.pathname);
    if (rel === '/') rel = '/backup-restore.html';
    const file = path.join(DOCS, rel);
    if (!file.startsWith(DOCS)) { res.writeHead(403); res.end('no'); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

const SEED = {
  'lrv2.garage.coins': JSON.stringify({ coins: 500, updatedAt: 1, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({ red: true }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 1 }),
  'lrv2.vehicle': 'red',
  'lrv2.garage.rewards.story': JSON.stringify({ ch1: 1 }),
  'lrv2.garage.rewards.study': JSON.stringify({}),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 1 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 1 }),
  'lrv2.garage.items': JSON.stringify({}),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.tx': JSON.stringify([{ id: 'tx-old-1', kind: 'race', amount: 100, reason: 'old race' }]),
  'r5_device': 'iso-device-mom',
};

const JOURNAL_SEED = {
  joined: true, seen: ['tx-old-1', 'tx-new-2'], pending: [{ event_id: 'tx-new-2' }],
  current: 'red', currentDirty: false,
  quarantined: [{ event: { id: 'bad-1' }, reason: 'LOCAL_EVENT_INVALID', at: 1 }],
  excluded: [{ event: { id: 'bday-1' }, reason: 'BIRTHDAY_EXCLUDED', at: 2 }],
};

async function main() {
  const started = new Date().toISOString();
  const pw = await loadPlaywright();
  if (!pw) {
    check('B0', '本机 playwright 可用（既有，未安装新软件）', false, { reason: 'PLAYWRIGHT_UNAVAILABLE' });
    return finish(started);
  }
  const { server, port } = await startStatic();
  const base = 'http://127.0.0.1:' + port;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({
    viewport: { width: 420, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  // 页面 import {previewStorage} 在模块求值时就固定命名空间：必须赶在文档脚本前声明
  await ctx.addInitScript(ns => { globalThis.__R5_PREVIEW_NAMESPACE__ = ns; }, NS);
  const page = await ctx.newPage();
  const external = [];
  await page.route('**/*', route => {
    const u = route.request().url();
    if (!u.startsWith(base)) { external.push(u); return route.abort(); }
    return route.continue();
  });
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => {}); });

  await page.goto(base + '/backup-restore.html', { waitUntil: 'load' });
  await page.evaluate(({ seed, journal, prefix }) => {
    for (const k of Object.keys(localStorage)) if (k.startsWith(prefix)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(prefix + k, v);
    localStorage.setItem(prefix + 'lrv2.sync.journal.v1', JSON.stringify(journal));
  }, { seed: SEED, journal: JOURNAL_SEED, prefix: PREFIX });
  await page.reload({ waitUntil: 'load' });

  const readIsolated = key => page.evaluate(k => {
    const v = localStorage.getItem(k);
    if (v === null) return null;
    try { return JSON.parse(v); } catch (_) { return v; }
  }, key);

  // B1：用页面自己的导出函数造一份真实 v2.0 备份
  const backup = await page.evaluate(() => window.__LRV2__.buildExport());
  // 种子含 14 个 RESET_KEYS（lrv2.garage.meta 未种；r5_device 属保留键不导出）
  check('B1', '页面自身导出的 v2.0 备份可用（含逐键 SHA-256 / manifest）',
    !!backup && backup.tool === 'lrv2-backup-restore' && backup.version === '2.0' &&
    backup.keys.length === 14 && /^[0-9a-f]{64}$/.test(backup.manifestSha256),
    { keys: backup && backup.keys.length });

  // 备份之后继续玩：隔离视图里的金币变 5000，同步日志仍在「已接入」
  await page.evaluate(prefix => {
    localStorage.setItem(prefix + 'lrv2.garage.coins', JSON.stringify({ coins: 5000, updatedAt: 9, appliedRewards: [] }));
    localStorage.setItem(prefix + 'lrv2.garage.tx', JSON.stringify([
      { id: 'tx-old-1', kind: 'race', amount: 100, reason: 'old race' },
      { id: 'tx-new-2', kind: 'race', amount: 4400, reason: 'new race' },
    ]));
  }, PREFIX);
  const coinsBefore = (await readIsolated(PREFIX + 'lrv2.garage.coins')).coins;

  // 恢复/重置面板默认收在 <details> 里，真实家长要点开才看得到；探针同样点开
  const openPanel = () => page.evaluate(() => { const d = document.querySelector('details'); if (d) d.open = true; });
  await openPanel();
  await page.fill('#importBox', JSON.stringify(backup));
  await page.click('#btnImport');
  await page.waitForFunction(
    () => /恢复成功|恢复失败/.test(document.getElementById('status').textContent || ''),
    null, { timeout: 15000 });
  const statusRestore = (await page.textContent('#status')) || '';
  const coinsAfter = (await readIsolated(PREFIX + 'lrv2.garage.coins')).coins;
  const j1 = await readIsolated(KEY_JOURNAL);
  const review1 = await readIsolated(KEY_REVIEW);

  check('B2a', '页面上恢复旧档：金币回到备份值（5000 → 500）', coinsBefore === 5000 && coinsAfter === 500,
    { coinsBefore, coinsAfter });
  check('B2b', '恢复成功后同步日志被置「未接入」（joined:false / seen 空 / pending 空）',
    !!j1 && j1.joined === false && Array.isArray(j1.seen) && j1.seen.length === 0 &&
    Array.isArray(j1.pending) && j1.pending.length === 0,
    j1 && { joined: j1.joined, seen: j1.seen.length, pending: j1.pending.length });
  check('B3', '页面明确提示「下次联网同步需家长确认」，并留下复核标记（不静默恢复）',
    /恢复成功/.test(statusRestore) && /下次联网同步/.test(statusRestore) && !!review1,
    { hasReview: !!review1, statusHead: statusRestore.replace(/\s+/g, ' ').slice(0, 110) });
  check('B4', '失效时保留审计记录（quarantined / excluded 都在）',
    !!j1 && Array.isArray(j1.quarantined) && j1.quarantined.length === 1 &&
    Array.isArray(j1.excluded) && j1.excluded.length === 1,
    j1 && { quarantined: (j1.quarantined || []).length, excluded: (j1.excluded || []).length });

  /* B8（SUPERVISOR-1316 第 1/2/3 项，页面路径）：恢复后门禁 completed、代际 +1、
     pending 事件进 pending_audit（不重放、不丢弃）。 */
  const gate1 = await readIsolated(KEY_GATE);
  const gen1 = await readIsolated(KEY_GEN);
  check('B8', '页面恢复后：门禁 completed + 代际递增 + pending 事件进审计（不重放/不丢弃）',
    !!gate1 && gate1.phase === 'completed' && String(gen1) === '1' &&
    !!j1 && Array.isArray(j1.pending_audit) && j1.pending_audit.length === 1 &&
    j1.pending_audit[0].event && j1.pending_audit[0].event.event_id === 'tx-new-2' &&
    j1.pending_audit[0].reason === 'BASELINE_REPLACED_NOT_REPLAYED' &&
    Array.isArray(j1.pending) && j1.pending.length === 0,
    { gate: gate1 && gate1.phase, gen: gen1, audit: j1 && (j1.pending_audit || []).length });

  // B5：篡改备份 → 失败且日志/标记不动
  const jBeforeTamper = JSON.stringify(await readIsolated(KEY_JOURNAL));
  const tampered = JSON.parse(JSON.stringify(backup));
  tampered.keys[0].value = String(tampered.keys[0].value) + ' ';
  await page.fill('#importBox', JSON.stringify(tampered));
  await page.evaluate(() => { document.getElementById('status').textContent = ''; });
  await page.click('#btnImport');
  await page.waitForFunction(
    () => /恢复失败|校验/.test(document.getElementById('status').textContent || ''),
    null, { timeout: 15000 });
  const statusTamper = (await page.textContent('#status')) || '';
  const jAfterTamper = JSON.stringify(await readIsolated(KEY_JOURNAL));
  check('B5', '篡改备份 → 恢复被拒、状态说明未写入，同步日志逐字节不变',
    /恢复失败|校验/.test(statusTamper) && jBeforeTamper === jAfterTamper,
    { statusHead: statusTamper.replace(/\s+/g, ' ').slice(0, 90) });

  // B6：点真实「重置」按钮（需输入 RESET + 确认对话框）
  await openPanel();
  await page.fill('#resetConfirm', 'RESET');
  await page.click('#btnReset');
  await page.waitForFunction(
    () => /已清除/.test(document.getElementById('status').textContent || ''),
    null, { timeout: 15000 });
  const statusReset = (await page.textContent('#status')) || '';
  const j2 = await readIsolated(KEY_JOURNAL);
  const review2 = await readIsolated(KEY_REVIEW);
  check('B6', '页面上重置存档：同步日志同样置「未接入」+ 复核标记，且确实弹了确认框',
    !!j2 && j2.joined === false && j2.seen.length === 0 && !!review2 &&
    /已清除/.test(statusReset) && /下次联网同步/.test(statusReset) && dialogs.length >= 1,
    { joined: j2 && j2.joined, review: !!review2, dialogs: dialogs.length,
      statusHead: statusReset.replace(/\s+/g, ' ').slice(0, 90) });

  /* B9：重置路径同样走门禁，代际继续单调递增（不倒退、不复用旧值） */
  const gate2 = await readIsolated(KEY_GATE);
  const gen2 = await readIsolated(KEY_GEN);
  check('B9', '页面重置后：门禁再次 completed，代际单调 +1（不复用旧代际）',
    !!gate2 && gate2.phase === 'completed' && String(gen2) === '2' && gate2.source === 'doReset',
    { gate: gate2 && gate2.phase, gen: gen2, source: gate2 && gate2.source });

  // B7：写入全部落在隔离前缀内；零外网
  const bare = await page.evaluate(() => Object.keys(localStorage).filter(k => !k.startsWith('r5.isolation.')));
  check('B7', '裸产品键零写入（页面只写隔离命名空间）+ 零外网请求',
    bare.length === 0 && external.length === 0, { bareKeys: bare.slice(0, 5), external: external.slice(0, 3) });

  await browser.close();
  server.close();
  return finish(started, { port, dialogs: dialogs.length });
}

async function finish(started, extra = {}) {
  const finished = new Date().toISOString();
  const pass = CHECKS.filter(c => c.pass).length;
  const fail = CHECKS.length - pass;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const out = {
    tool: 'backup-restore-journal-probe', version: '1.0',
    startedAt: started, finishedAt: finished,
    candidate: process.env.RACING_CANDIDATE_SHA || null,
    isolation: { namespace: NS, prefix: PREFIX },
    pass, fail, checks: CHECKS, ...extra,
  };
  const file = path.join(OUT_DIR, 'RACING-BACKUP-JOURNAL-20261213.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log('SUMMARY pass=' + pass + ' fail=' + fail + ' -> ' + file);
  if (fail) process.exitCode = 1;
}

main().catch(err => {
  console.error('PROBE_ERROR', (err && err.stack) || err);
  CHECKS.push({ id: 'B9', name: '探针自身无异常', pass: false, detail: String((err && err.message) || err) });
  finish(new Date().toISOString()).finally(() => process.exit(1));
});
