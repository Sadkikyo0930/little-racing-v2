#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 — 赛车「老板手机可达性」探针（隔离，非部署）
 *
 * 目的：老板/主管要按 7546370734 用「妈妈手机 / 外婆手机 / iPad」亲手验收，而手机只能走
 *       本机局域网地址（--serve --lan）。本探针用真实 Chromium 访问**局域网 origin**，
 *       检查注入的隔离配置是否生效、是否真的零生产外网请求。
 *
 * 安全：所有非本机 LAN origin 的请求在 Playwright 路由层 **abort 并计数**，
 *       不发任何字节到生产域名（只证明"页面会尝试打哪里"，不实际打）。
 *
 * 用法：node tools/racing-lan-reachability-probe.mjs [--out 目录]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const OUT_DIR = arg('out', path.join(os.tmpdir(), 'r5-lan-probe'));
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PW = 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright';
const PROD_HOST = 'normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com';

const results = [];
const push = (name, ok, detail, extra) => {
  results.push({name, ok, detail: detail === undefined ? null : detail, ...(extra || {})});
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  :: ' + detail : ''));
};

/** 起 owner 入口（--serve --lan --json），返回 {child, info} */
function startEntry() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(HERE, 'racing-owner-acceptance.mjs'),
      '--serve', '--lan', '--json', '--out', OUT_DIR],
    {cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']});
    let buf = '';
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error('ENTRY_START_TIMEOUT:\n' + buf.slice(-2000))); }, 60000);
    child.stdout.on('data', d => {
      buf += d.toString();
      // 入口输出的是 pretty-print JSON，按大括号配平取整段再解析
      const marker = buf.indexOf('"mode": "serve"');
      if (marker < 0) return;
      const start = buf.lastIndexOf('{', marker);
      if (start < 0) return;
      let depth = 0, end = -1;
      for (let i = start; i < buf.length; i++) {
        const ch = buf[i];
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
      }
      if (end < 0) return;
      try {
        const info = JSON.parse(buf.slice(start, end + 1));
        clearTimeout(timer);
        resolve({child, info, log: buf});
      } catch { /* 继续等 */ }
    });
    child.stderr.on('data', d => process.stderr.write('[entry] ' + d.toString()));
    child.on('exit', code => { if (code !== 0 && code !== null) { clearTimeout(timer); reject(new Error('ENTRY_EXIT ' + code + '\n' + buf.slice(-2000))); } });
  });
}

function stopEntry(child) {
  return new Promise(r => {
    if (!child || child.killed) return r();
    child.once('exit', () => r());
    try { child.kill('SIGTERM'); } catch {}
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} r(); }, 4000);
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, {recursive: true});
  const require = createRequire(import.meta.url);
  const {chromium} = require(PW);

  const {child, info, log} = await startEntry();
  const origin = 'http://' + info.host + ':' + info.port;
  console.log('入口 origin = ' + origin + '   设备数 = ' + info.devices.length);
  fs.writeFileSync(path.join(OUT_DIR, 'entry-stdout.txt'), log, 'utf8');

  push('入口监听在局域网地址（非 127.0.0.1）', !/^(127\.0\.0\.1|localhost)$/.test(info.host), info.host);

  const browser = await chromium.launch({executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader']});

  try {
    for (const dev of info.devices) {
      const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2});
      const prodAttempts = [];
      const thirdParty = [];
      await ctx.route('**/*', route => {
        const u = route.request().url();
        if (u.startsWith(origin)) return route.continue();
        if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
        let host = '';
        try { host = new URL(u).hostname; } catch { /* ignore */ }
        if (host === PROD_HOST || /(^|\.)tcloudbase\.com$/i.test(host)) prodAttempts.push(u.slice(0, 160));
        else thirdParty.push(u.slice(0, 160));
        return route.abort();
      });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e && e.message).slice(0, 200)));

      let loaded = true;
      try {
        await page.goto(dev.url, {waitUntil: 'domcontentloaded', timeout: 45000});
      } catch (e) { loaded = false; errors.push('GOTO:' + String(e.message).slice(0, 120)); }

      let iso = null, ready = false, startup = null;
      try {
        await page.waitForFunction(() => {
          const s = window.__R5_OFFICIAL_STARTUP__;
          return window.__R5_ACCEPTANCE__ && window.__R5_ACCEPTANCE__.ok === true && s &&
            (s.reason === 'OFFICIAL_STARTUP' || s.reason === 'NOT_ISOLATED' || s.reason === 'ISOLATED_DEPS_REQUIRED');
        }, null, {timeout: 45000});
        ready = true;
      } catch { /* 记录现状 */ }
      startup = await page.evaluate(() => {
        const s = window.__R5_OFFICIAL_STARTUP__ || null;
        return s ? {reason: s.reason, ok: !!(s.entry && s.entry.ok)} : null;
      }).catch(() => null);
      iso = await page.evaluate(() => {
        const l = window.__R5_ACCEPTANCE__ || null;
        return l ? {ok: l.ok, reason: l.reason, device: l.device, namespace: l.namespace,
          prodRerouted: l.prodRerouted, localRequests: l.localRequests, externalBlocked: (l.externalBlocked || []).slice(0, 5)} : null;
      }).catch(() => null);

      // 隔离生效时再做一次真实 join，验证局域网下网关可用
      let join = null;
      if (ready) {
        join = await page.evaluate(async () => {
          try { return await window.__R5_ACCEPTANCE__.join({}); } catch (e) { return {error: String(e && e.message).slice(0, 160)}; }
        }).catch(e => ({error: String(e.message).slice(0, 160)}));
      }

      push('设备[' + dev.label + '] 页面可打开', loaded, dev.url.replace(origin, '<LAN>'));
      push('设备[' + dev.label + '] 隔离配置在局域网 origin 生效', !!ready,
        iso ? ('reason=' + iso.reason + ' ns=' + iso.namespace) : 'no __R5_ACCEPTANCE__');
      push('设备[' + dev.label + '] 零生产后端请求尝试', prodAttempts.length === 0,
        'prodAttempts=' + prodAttempts.length + (prodAttempts.length ? ' e.g. ' + prodAttempts[0] : ''),
        {prodAttempts, thirdParty});
      if (ready) push('设备[' + dev.label + '] 局域网下真实 join 成功（synced）', !!(join && join.synced === true),
        JSON.stringify(join));

      // 截图：局域网 origin 下真实页面（不是 file://、不是回环）
      const shot = path.join(OUT_DIR, 'lan-' + dev.token + '.png');
      try { await page.screenshot({path: shot, fullPage: false}); } catch { /* 忽略 */ }

      await ctx.close();
    }
  } finally {
    await browser.close().catch(() => {});
    await stopEntry(child);
  }

  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (results.length - failed) + ' PASS / ' + failed + ' FAIL');
  fs.writeFileSync(path.join(OUT_DIR, 'lan-probe.json'),
    JSON.stringify({at: new Date().toISOString(), origin, results, failed}, null, 2), 'utf8');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(e => { console.error('PROBE_ERROR', e && e.message); process.exit(3); });
