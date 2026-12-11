#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / SUPERVISOR 7546370734 — 老板验收入口自检证据生成器。
 *
 * 作用：用子进程真实跑 `tools/racing-owner-acceptance.mjs --check` 与 `--serve`，
 *       对老板实际会用的三条 URL、隔离网关、闸门桩、真实资源做 HTTP 实测，产出 JSON 证据。
 *       不开启局域网监听（--lan 需使用者显式自开，本脚本默认只测回环），不部署、不写生产。
 *
 * 用法：node tools/racing-owner-entry-evidence.mjs [--out evidence] [--port 0]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; };
const OUT = path.resolve(arg('out', path.join(ROOT, 'evidence')));
const TOOL = path.join(HERE, 'racing-owner-acceptance.mjs');

const CHECKS = [];
const check = (id, name, pass, detail) => {
  CHECKS.push({ id, name, pass: pass === true, detail: detail === undefined ? null : detail });
  console.log((pass ? 'PASS ' : 'FAIL ') + id + ' ' + name + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail)));
  return pass === true;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function runCheck() {
  return new Promise(resolve => {
    const p = spawn(process.execPath, [TOOL, '--check'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d.toString(); });
    p.stderr.on('data', d => { err += d.toString(); });
    p.on('exit', code => resolve({ code, out, err }));
  });
}

async function startServe(port) {
  const p = spawn(process.execPath, [TOOL, '--serve', '--port', String(port), '--coins', '5000', '--json'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.on('data', d => { out += d.toString(); });
  p.stderr.on('data', d => { err += d.toString(); });

  const deadline = Date.now() + 40000;
  let info = null;
  while (Date.now() < deadline) {
    const i = out.indexOf('{\n  "mode": "serve"');
    if (i >= 0) {
      try { info = JSON.parse(out.slice(i)); } catch { /* keep waiting */ }
    }
    if (info && info.devices) break;
    if (p.exitCode !== null) break;
    await sleep(250);
  }
  return { child: p, info, get out() { return out; }, get err() { return err; } };
}

const t0 = Date.now();
const evidence = {
  tool: 'tools/racing-owner-acceptance.mjs (CLI) + tools/racing-owner-entry-evidence.mjs',
  purpose: 'SUPERVISOR 7546370734 — 老板可操作隔离验收入口自检',
  startedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform + ' ' + os.release(),
  checks: CHECKS,
  limitations: [
    '只测回环 127.0.0.1；未开 --lan，手机可达性未验证',
    '未在真机 Safari / PWA 安装态验证',
    '隔离网关与固定测试家庭，非真实公网后端',
    '浏览器内渲染未在本脚本内断言（由既有 Playwright 证据覆盖）',
  ],
};

const ck = await runCheck();
const passLine = (ck.out.match(/(\d+) PASS \/ (\d+) FAIL \/ (\d+) WARN/) || [])[0] || null;
check('E1', '--check 退出码 0（环境/资源/生产代码零改动全部通过）', ck.code === 0, { exit: ck.code, summary: passLine });
check('E2', '--check 报告 0 FAIL', / 0 FAIL/.test(ck.out), passLine);
/* 旧断言匹配的是已改名的旧标签（生产文件未改），永远命中 0 → 等于没断言。
   2026-12-11 改匹配当前标签，并按自检表当前条目数（6）断言全部通过。 */
const fpPass = (ck.out.match(/^PASS 生产文件指纹一致 /gm) || []).length;
const fpFail = (ck.out.match(/^FAIL 生产文件指纹一致 /gm) || []).length;
check('E3', '生产代码 6 个文件指纹一致（自检内置 git 提交 blob 比对 + 工作树干净）',
  fpPass === 6 && fpFail === 0, {matched: fpPass, failed: fpFail});

const port = Number(arg('port', 0)) || 18100 + Math.floor(Math.random() * 400);
const srv = await startServe(port);
let origin = null;
try {
  check('E4', '--serve 打印三条设备 URL 且网关端口就绪', !!(srv.info && srv.info.devices && srv.info.devices.length === 3),
    srv.info ? { port: srv.info.port, gatewayPort: srv.info.gatewayPort } : srv.err.slice(-300));
  if (!srv.info) throw new Error('SERVE_NOT_READY');
  origin = 'http://' + srv.info.host + ':' + srv.info.port;

  for (const d of srv.info.devices) {
    const r = await fetch(d.url).catch(e => ({ ok: false, status: 0, err: String(e) }));
    const text = r.ok ? await r.text() : '';
    check('E5.' + d.token, d.label + ' URL 200 且隔离配置已注入（设备令牌在页内）',
      r.status === 200 && text.includes('__R5_ACCEPTANCE__') && text.includes(d.token),
      { status: r.status, bytes: text.length });
  }

  const saveRes = await fetch(origin + '/__iso_gate__/v1/racing/save/get', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-r5-device': 'iso-device-mom' },
    body: JSON.stringify({ family_id: 'r5-selftest-family', device_id: 'iso-device-mom' }),
  }).then(r => r.json()).catch(e => ({ error: String(e) }));
  check('E6', '隔离网关真实应答存档（初始金币 5000、revision 1）',
    saveRes && saveRes.status === 'OK' && saveRes.save && saveRes.save.coins_balance === 5000,
    { status: saveRes && saveRes.status, coins: saveRes && saveRes.save && saveRes.save.coins_balance });

  const gate = await fetch(origin + '/__iso_gate__/v1/child/entry').then(r => r.json()).catch(e => ({ error: String(e) }));
  check('E7', '闸门桩只应答白名单端点（allowed=true, active=true），生产数据不被返回',
    gate && gate.status === 'OK' && gate.allowed === true && gate.active === true && !('save' in gate), gate);

  const asset = await fetch(origin + '/assets/index-Cam3Integrated.js').catch(() => ({ status: 0 }));
  check('E8', '真实游戏主包可取（离线可跑，不依赖公网）', asset.status === 200, { status: asset.status });
} catch (e) {
  check('E9', '起台与探针整体成功', false, { error: String(e && e.message || e) });
} finally {
  try { srv.child.kill('SIGTERM'); } catch { /* ignore */ }
  await sleep(1200);
  try { if (srv.child.exitCode === null) srv.child.kill('SIGKILL'); } catch { /* ignore */ }
}

evidence.origin = origin;
evidence.durationMs = Date.now() - t0;
evidence.passed = CHECKS.filter(c => c.pass).length;
evidence.total = CHECKS.length;
evidence.finishedAt = new Date().toISOString();

fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, 'REVIEWRC-OWNER-ENTRY-SELFTEST.json');
fs.writeFileSync(file, JSON.stringify(evidence, null, 2));
console.log('\n' + evidence.passed + '/' + evidence.total + ' checks passed -> ' + file);
process.exit(evidence.passed === evidence.total ? 0 : 1);
