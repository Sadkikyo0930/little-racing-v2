#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 — 门禁死锁在「真实产品页」上的诊断与受限解除（2026-12-13，零外网、零生产）
 *
 * 为什么要有这一份：模块单测只证明 assessRestoreGate / resolveRestoreGate 的行为；
 * 家长实际面对的是 docs/backup-restore.html 这一页（自带一套 gate/journal 实现）。
 * 旧版在「存档已写对、日志失效失败」时把门禁留在 applying，并建议「手动清空站点数据」——
 * 等于用整档丢失去解一个写对了的锁。本轮要证明的是：这一页现在
 *   ① 会认出死锁并给出分类；② 只在「已实质完成」时给家长可确认的解除按钮；
 *   ③ 解除只收尾门禁、不动存档、留快照、仍要求游戏内家长确认；
 *   ④ 证据不足时不提供解除，只给「重新恢复同一份备份」的可执行指引；
 *   ⑤ 全程不出现「清空站点数据」这类会丢档的建议。
 *
 * 隔离口径：该页 import {previewStorage as localStorage}，页面里的 localStorage 是
 * `r5.isolation.<ns>.` 前缀视图，所以种子按前缀落、并断言裸键零写入。
 * 安全边界：只绑 127.0.0.1；外网请求一律 abort 并计数；不装任何软件。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DOCS = path.join(ROOT, 'docs');
const OUT_DIR = path.resolve(process.env.RACING_EVIDENCE_DIR || path.join(ROOT, 'evidence'));
const NS = 'iso-gate-recovery-probe';
const PREFIX = 'r5.isolation.' + NS + '.';
const K_GATE = 'lrv2.sync.restore-gate.v1';
const K_JOURNAL = 'lrv2.sync.journal.v1';
const K_REVIEW = 'lrv2.sync.restore-review.v1';
const K_GEN = 'lrv2.sync.generation.v1';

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
  const { createRequire } = await import('node:module');
  const req = createRequire(import.meta.url);
  for (const spec of PW_CANDIDATES) {
    try { return req(spec); } catch (_) { /* next */ }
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
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

const SAVE_SEED = {
  'lrv2.garage.coins': JSON.stringify({ coins: 420, updatedAt: 2, appliedRewards: [] }),
  'lrv2.garage.owned': JSON.stringify({ red: true }),
  'lrv2.garage.current': JSON.stringify({ vehicle: 'red', updatedAt: 2 }),
  'lrv2.vehicle': 'red',
  'lrv2.garage.rewards.story': JSON.stringify({ ch1: 1 }),
  'lrv2.garage.rewards.study': JSON.stringify({ d20261213: { minutes: 25 } }),
  'lrv2.garage.claims': JSON.stringify([]),
  'lrv2.garage.achievements': JSON.stringify({}),
  'lrv2.garage.reward-ledger': JSON.stringify({}),
  'littleRacingV2.story.chapter1': JSON.stringify({ state: 'playing', updatedAt: 2 }),
  'littleRacingV2.story.chapter2': JSON.stringify({ state: 'idle', updatedAt: 2 }),
  'lrv2.garage.items': JSON.stringify({}),
  'lrv2.garage.fragments': JSON.stringify({}),
  'lrv2.garage.tx': JSON.stringify([{ id: 'tx-restored-1', kind: 'race', amount: 120, reason: 'restored' }]),
  'r5_device': 'iso-device-ipad',
};

const GATE_APPLYING = { id: 'restore-probe-1', at: '2026-12-13T10:00:00.000Z', phase: 'applying', source: 'restoreFromData' };
const GATE_APPLYING_LATER = { ...GATE_APPLYING, at: '2026-12-13T10:20:00.000Z' };

function seedsApplied() {
  // 替换已实质完成：日志失效（晚于门禁）+ review 标记（代际一致）
  return {
    ...SAVE_SEED,
    [K_GATE]: JSON.stringify(GATE_APPLYING),
    [K_JOURNAL]: JSON.stringify({
      joined: false, seen: [], pending: [], current: 'red', currentDirty: false,
      quarantined: [], excluded: [],
      invalidated: { reason: 'LOCAL_BACKUP_RESTORED', at: '2026-12-13T10:00:05.000Z' },
    }),
    [K_REVIEW]: JSON.stringify({ reason: 'LOCAL_BACKUP_RESTORED', at: '2026-12-13T10:00:05.000Z', generation: 1 }),
    [K_GEN]: '1',
  };
}

function seedsInterrupted() {
  // 门禁晚于旧痕迹：只能证明「可能半写」，不能凭它放行
  return {
    ...SAVE_SEED,
    [K_GATE]: JSON.stringify(GATE_APPLYING_LATER),
    [K_JOURNAL]: JSON.stringify({
      joined: false, seen: [], pending: [], quarantined: [], excluded: [],
      invalidated: { reason: 'LOCAL_BACKUP_RESTORED', at: '2026-12-13T09:00:00.000Z' },
    }),
    [K_REVIEW]: JSON.stringify({ reason: 'LOCAL_BACKUP_RESTORED', at: '2026-12-13T09:00:00.000Z', generation: 1 }),
    [K_GEN]: '1',
  };
}

async function openPage(pw, base, external, dialogs, seed) {
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.addInitScript(ns => { globalThis.__R5_PREVIEW_NAMESPACE__ = ns; }, NS);
  const page = await ctx.newPage();
  await page.route('**/*', route => {
    const u = route.request().url();
    if (!u.startsWith(base)) { external.push(u); return route.abort(); }
    return route.continue();
  });
  page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.goto(base + '/backup-restore.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.evaluate(([prefix, seed]) => {
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(prefix + k, v);
  }, [PREFIX, seed]);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  return { browser, page };
}

const read = (page, key) => page.evaluate(([p, k]) => localStorage.getItem(p + k), [PREFIX, key]);

async function main() {
  const started = new Date().toISOString();
  const pw = await loadPlaywright();
  if (!pw) {
    check('G0', '本机既有 playwright 可用（未安装新软件）', false, { reason: 'PLAYWRIGHT_UNAVAILABLE' });
    return finish(started, null);
  }
  const { server, port } = await startStatic();
  const base = 'http://127.0.0.1:' + port;
  const external = [];
  const BARE_WRITES = [];

  /* ---------- 场景 A：替换已实质完成、门禁没走完 ---------- */
  {
    const dialogs = [];
    const { browser, page } = await openPage(pw, base, external, dialogs, seedsApplied());
    const bannerText = await page.evaluate(() => {
      const el = document.getElementById('gateLock'); return el ? el.innerText : null;
    });
    check('G1', '真实页面上出现同步锁定横幅，并分类为 APPLIED_UNCOMMITTED',
      Boolean(bannerText) && bannerText.includes('APPLIED_UNCOMMITTED'),
      { banner: bannerText ? bannerText.slice(0, 180) : null });
    check('G2', '横幅提供家长确认的解除按钮', await page.locator('#btnGateResolve').count() === 1);

    const bareNow = await page.evaluate(prefix => {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (!k.startsWith(prefix) && k !== 'r5.isolation.enabled') out.push(k);
      }
      return out;
    }, PREFIX);
    BARE_WRITES.push(...bareNow);
    const saveBefore = await page.evaluate(([p, keys]) => Object.fromEntries(keys.map(k => [k, localStorage.getItem(p + k)])),
      [PREFIX, Object.keys(SAVE_SEED)]);
    const gateBefore = JSON.parse(await read(page, K_GATE));

    await page.locator('#btnGateResolve').click();
    await page.waitForTimeout(300);

    const gateAfter = JSON.parse(await read(page, K_GATE) || 'null');
    const saveAfter = await page.evaluate(([p, keys]) => Object.fromEntries(keys.map(k => [k, localStorage.getItem(p + k)])),
      [PREFIX, Object.keys(SAVE_SEED)]);
    const snapKeys = await page.evaluate(prefix => {
      const out = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.startsWith(prefix + 'lrv2.garage.backup.gate-resolve.')) out.push(k);
      }
      return out;
    }, PREFIX);
    const reviewStill = await read(page, K_REVIEW);

    check('G3', '解除后门禁为 completed-after-crash（同一 id）',
      Boolean(gateAfter) && gateAfter.phase === 'completed-after-crash' && gateAfter.id === gateBefore.id,
      { before: gateBefore, after: gateAfter });
    check('G4', '解除不写任何存档键（逐键一致）',
      JSON.stringify(saveBefore) === JSON.stringify(saveAfter),
      { changed: Object.keys(saveBefore).filter(k => saveBefore[k] !== saveAfter[k]) });
    check('G5', '解除前先落本机快照（gate-resolve 前缀）', snapKeys.length === 1, { snapKeys });
    check('G6', '解除后 review 标记保留（游戏内仍需家长确认才恢复同步）', reviewStill != null);
    check('G7', '解除后横幅消失', await page.locator('#gateLock').count() === 0);
    check('G8', '点击解除经过一次家长确认对话框', dialogs.length === 1, { dialogs });
    check('G9', '提示明确劝阻「清空站点数据」，不再把它当成恢复办法',
      Boolean(bannerText) && bannerText.includes('不要清空站点数据') &&
        !bannerText.includes('请手动清空') && !bannerText.includes('清空站点数据后重试'),
      { banner: bannerText ? bannerText.slice(-160) : null });
    await browser.close();
  }

  /* ---------- 场景 B：证据不足（可能半写） ---------- */
  {
    const dialogs = [];
    const { browser, page } = await openPage(pw, base, external, dialogs, seedsInterrupted());
    const bannerText = await page.evaluate(() => {
      const el = document.getElementById('gateLock'); return el ? el.innerText : null;
    });
    check('G10', '证据不足时分类为 INTERRUPTED', Boolean(bannerText) && bannerText.includes('INTERRUPTED'),
      { banner: bannerText ? bannerText.slice(0, 180) : null });
    check('G11', '不提供解除按钮（无法证明哪份存档才对）', await page.locator('#btnGateResolve').count() === 0);
    check('G12', '给出可执行指引：重新恢复同一份备份文件',
      Boolean(bannerText) && bannerText.includes('重新选择同一份备份文件'), { banner: bannerText ? bannerText.slice(0, 200) : null });
    const gateStill = JSON.parse(await read(page, K_GATE) || 'null');
    check('G13', 'INTERRUPTED 场景门禁保持 applying（不因展示而改动）', Boolean(gateStill) && gateStill.phase === 'applying');
    await browser.close();
  }

  check('G14', '全程零外网请求（本机静态服务器之外一律 abort）', external.length === 0, { external: external.slice(0, 5) });
  check('G15', '裸产品键零写入（页面写入只落在隔离前缀内）', BARE_WRITES.length === 0,
    { bareWrites: BARE_WRITES.slice(0, 5) });

  server.close();
  return finish(started, null);
}

async function finish(started, extra) {
  const ended = new Date().toISOString();
  const passed = CHECKS.filter(c => c.pass).length;
  const evidence = { probe: 'gate-recovery-page-probe', started, ended, namespace: NS,
    total: CHECKS.length, passed, failed: CHECKS.length - passed, checks: CHECKS, ...(extra || {}) };
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, 'gate-recovery-page-20261213.json'), JSON.stringify(evidence, null, 2) + '\n');
  } catch (_) { /* 证据落盘失败不影响结论 */ }
  console.log('\n' + passed + '/' + CHECKS.length + ' PASS');
  if (passed !== CHECKS.length) process.exitCode = 1;
}

main().catch(err => { console.error('PROBE_ERROR', err && err.stack || err); process.exitCode = 1; });
