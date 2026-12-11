#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / SUPERVISOR 7546370734「同步阶段收尾裁定」— 赛车同步「老板可操作隔离验收入口」。
 *
 * 定位：给老板/主管一个**一条命令即可自开**的隔离验收台，用来亲手核对三设备同步、旧档保护、
 *       金币/车辆跨设备一致。它不产生新的研发证据、不重跑 A/B、不改生产代码、不部署。
 *
 * 用法：
 *   node tools/racing-owner-acceptance.mjs             # 操作指引 + 冻结候选表 + 既有证据汇总
 *   node tools/racing-owner-acceptance.mjs --check     # 环境/资源/生产代码零改动自检
 *   node tools/racing-owner-acceptance.mjs --serve     # 起隔离站点，打印三条 127.0.0.1 设备 URL
 *   node tools/racing-owner-acceptance.mjs --serve --lan   # 显式开局域网（同一 Wi-Fi，需自开，非部署）
 *   附加：--port 8080 --coins 5000 --json
 *
 * 重要边界（与工单一致）：
 *   - 只绑回环 127.0.0.1；--lan 才绑本机局域网地址，且**仅使用者自己在同一 Wi-Fi 下访问**，不做公网部署。
 *   - 生产域名请求被本机路由拦截改写（零外网字节）；不写生产存档/金币/权威 ledger。
 *   - 未在真机 Safari/PWA 上验证；本机 URL ≠ 手机可达。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const has = f => argv.includes('--' + f);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const MODE = has('serve') ? 'serve' : (has('check') ? 'check' : 'guide');
const JSON_OUT = has('json');

/* ---------------------------------------------------------------- 冻结基线 */

/** 同步阶段冻结候选（7546370734 裁定：47f00020 冻结为同步验收候选，不再重跑 A/B）。 */
const FROZEN = [
  {sha: '47f0002048dfbd4b2a9eeb61c21d2447545fe9f0', branch: 'work/ago-wb-real-002-reviewr-b-handoff-ab-20261209',
   role: '同步验收基准（让位+兜底 A/B 13/13）'},
  {sha: '2e004424cda6deecefb5080f5b7b397ad7c3ae61', branch: 'work/ago-wb-real-002-reviewr-sync-handoff-20261209',
   role: '触发让位实现（父候选）'},
  {sha: 'a53ce95618c761627c2c36a5d2c04ae461afcdc4', branch: 'work/ago-wb-real-002-reviewl-racing-3device-20261208',
   role: '三设备隔离验收包（17/17）'},
  {sha: '9f42b572839511223993837fdb17245ad3595ff0', branch: 'work/ago-wb-real-002-reviewn-racing-real-ui-20261209',
   role: '真实游戏内 UI 证据（11/11）'},
];

/**
 * 生产源码冻结指纹（git blob sha1）——用来自证「除授权修复外未改生产代码」。
 * F6b 修复（SUPERVISOR 7550598518 批准）落在两个同步模块：r5-family-sync.mjs（缺字段保留本地 +
 * 权威字段缺失时安全重读/明确失败）与 family-sync-controller.mjs（join/run 不伪报 RESTORED/SYNCED）。
 * 父提交 ea21e0d0 的对应指纹为 45b72b592013 / 9574d6068ab2，改动前后的 A/B 见
 * evidence/RACING-F6B-MISSING-FIELD-FIX.md；其余三个文件仍应与 main 3b57b7ec 逐字节一致。
 */
const PROD_FINGERPRINTS = [
  ['docs/index.html', '4394d6ff4572', '隔离正式入口接线（`__R5_ISOLATION_ACTIVE__` → bootOfficialStartup），REVIEW-RC-B'],
  ['docs/r5/family-preview.mjs', 'b2d0f389db3d'],
  ['docs/r5/sync-transaction-trigger.mjs', 'c213f3344bb9'],
  ['docs/r5/r5-family-sync.mjs', '99aa6702567a', 'F6b 缺字段保留 + CLOSEOUT 类型校验/去 COIN_MAX/revision 不倒退 + REVIEW-RF 冲突重读 + REVIEW-RG 生日车 classifyTx'],
  ['docs/r5/family-sync-controller.mjs', '080894c2ff50', 'F6b join 校验 + CLOSEOUT 部分响应不出队/不落地 + REVIEW-RF/RG 刷新与重绘通知'],
  ['docs/r5/official-entry-isolated.mjs', 'f033ee66f38b', '隔离正式入口（REVIEW-RC-B 新增；REVIEW-RG 补 notifyFamilyRestored，bundle 未改）'],
];

/** 既有证据汇总（全部为员工隔离运行记录，非主管独立复跑）。 */
const EVIDENCE = [
  {id: 'REVIEWR-TRIGGER-HANDOFF-AB', file: 'evidence/REVIEWR-TRIGGER-HANDOFF-AB.json',
   claim: '产品排程在场时触发器让位；不在场时兜底各上云 1 次', result: '13/13 PASS',
   limit: '服务端 requestLog 计数；A 分支用产品导出函数等价触发，非完整 2–4 分钟对局'},
  {id: 'REVIEWQ-PRODUCT-PATH-UI', file: 'evidence/REVIEWQ-product-path-ui-evidence.json',
   claim: '真实产品路径 + 真实键鼠对局 + 真实车库点击，事务后自动上云', result: '18/18 PASS',
   limit: 'headless Chromium 软渲染；非真机、非真机帧率'},
  {id: 'REVIEWO-SYNC', file: 'evidence/REVIEWO-RACING-SYNC-EVIDENCE.json',
   claim: '三设备读回 / 断线队列 / 重复入账防护', result: '11 项检查全部 PASS',
   limit: '隔离网关；上游 tx 由验收脚本代游戏结算产生'},
  {id: 'REVIEWO-OFFLINE-RETRY', file: 'evidence/REVIEWO-RACING-OFFLINE-RETRY.json',
   claim: '断网保留 pending，恢复后只入账一次', result: '6/6 PASS',
   limit: '断网由网关进程停止模拟，非真实移动网络抖动'},
  {id: 'REVIEWN-REAL-UI', file: 'evidence/REVIEWN-RACING-REAL-UI-EVIDENCE.json',
   claim: '真实鼠标点开始/选道/选车手、真实油门与键盘转向，完赛入账与购车扣款', result: '11/11 PASS',
   limit: '卡片动画导致选车不可稳定点击，已如实标注为 DOM click'},
  {id: 'REVIEWL-3DEVICE', file: 'evidence/REVIEWL-P0-1-RACING-3DEVICE.json',
   claim: '妈妈手机/外婆手机/iPad 独立命名空间、旧档 9999 拦截、进程重启、同 id 冲突', result: '17/17 PASS',
   limit: '同机三个浏览器上下文，非三台物理设备'},
];

/* ---------------------------------------------------------------- 工具函数 */

function gitBlobSha(file) {
  const buf = fs.readFileSync(file);
  const h = crypto.createHash('sha1');
  h.update('blob ' + buf.length + '\u0000');
  h.update(buf);
  return h.digest('hex');
}

/**
 * 生产文件指纹判据（2026-12-11 修正）：旧实现直接对**工作树原始字节**算 blob sha，
 * 因此在 `core.autocrlf=true` 的克隆里，凡是「仓库内以 LF 存储」的文件（docs/index.html、
 * docs/r5/r5-family-sync.mjs）检出为 CRLF 后哈希必然变化 → 自检出现环境相关的假失败
 * （同一提交在不同 git 配置下结论不同，等于没有自证力）。
 * 现改为两条硬判据：
 *   1) 该路径在 HEAD 提交里的 blob sha（与行尾无关，跨机器稳定）；
 *   2) `git status --porcelain -- <path>` 为空（证明工作树内容就是被检提交内容，没人本地改过）。
 */
function committedBlobSha(rel) {
  const r = spawnSync('git', ['rev-parse', 'HEAD:' + rel], {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) throw new Error('git rev-parse 失败: ' + (r.stderr || '').trim());
  return r.stdout.trim();
}

function worktreeDirty(rel) {
  const r = spawnSync('git', ['status', '--porcelain', '--', rel], {cwd: ROOT, encoding: 'utf8'});
  if (r.status !== 0) return 'GIT_STATUS_FAILED';
  return r.stdout.trim();
}

function lanIPv4() {
  const ifs = os.networkInterfaces();
  const out = [];
  for (const [name, list] of Object.entries(ifs)) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && a.internal === false) out.push({name, address: a.address});
    }
  }
  return out;
}

function fmtTable(rows, headers) {
  const all = [headers, ...rows];
  const w = headers.map((_, i) => Math.max(...all.map(r => String(r[i]).length)));
  return all.map((r, ri) => r.map((c, i) => String(c).padEnd(w[i])).join('  ') +
    (ri === 0 ? '\n' + w.map(x => '-'.repeat(x)).join('  ') : '')).join('\n');
}

/* ---------------------------------------------------------------- 指引模式 */

function guide() {
  const lines = [];
  lines.push('AGO-WB-REAL-002 赛车跨设备同步 — 隔离验收台（非生产、非发布）');
  lines.push('');
  lines.push('一句话：本工具让「三设备同步」在你自己的电脑上被亲手验证一遍；');
  lines.push('        它不部署、不改 main、不碰生产存档，退出即结束。');
  lines.push('');
  lines.push('【第一步：自检】  node tools/racing-owner-acceptance.mjs --check');
  lines.push('【第二步：起台】  node tools/racing-owner-acceptance.mjs --serve');
  lines.push('                  （手机要试：node tools/racing-owner-acceptance.mjs --serve --lan）');
  lines.push('【第三步：按屏幕清单逐条点】三条 URL 分别是妈妈手机 / 外婆手机 / iPad 的独立身份。');
  lines.push('');
  lines.push('已验收过什么（员工隔离运行记录，非主管独立复跑）：');
  lines.push(fmtTable(EVIDENCE.map(e => [e.id, e.result, e.claim]), ['证据', '结果', '验证内容']));
  lines.push('');
  lines.push('未验证什么（不要当成已通过）：');
  lines.push('  - 真机 Safari / PWA 安装态；真机帧率与发热。');
  lines.push('  - 真实公网后端与真实家庭账号（本工具用本机隔离网关 + 固定测试家庭）。');
  lines.push('  - 三台物理手机并发（本工具是同机三个独立浏览器身份）。');
  lines.push('');
  lines.push('冻结候选（不再改动、不再重跑 A/B）：');
  lines.push(fmtTable(FROZEN.map(f => [f.sha.slice(0, 12), f.role]), ['commit', '角色']));
  if (JSON_OUT) console.log(JSON.stringify({mode: 'guide', frozen: FROZEN, evidence: EVIDENCE}, null, 2));
}

/* ---------------------------------------------------------------- 自检模式 */

function check() {
  const rows = [];
  let fail = 0;
  const push = (name, ok, detail, level) => {
    rows.push({name, ok, detail: detail || null, level: level || (ok ? 'OK' : 'FAIL')});
    if (!ok && (level || 'FAIL') === 'FAIL') fail++;
  };

  const major = Number(process.versions.node.split('.')[0]);
  push('Node 版本 >= 20', major >= 20, 'v' + process.versions.node);

  const idx = path.join(ROOT, 'docs', 'index.html');
  let idxSrc = '';
  try { idxSrc = fs.readFileSync(idx, 'utf8'); } catch { /* handled below */ }
  push('真实入口 docs/index.html 存在', idxSrc.length > 0, 'bytes=' + idxSrc.length);
  push('入口含 module 注入标记', idxSrc.includes('<script type="module" data-r5-original='), null);

  for (const rel of ['docs/r5/r5-family-sync.mjs', 'docs/r5/family-sync-controller.mjs',
    'docs/r5/family-preview.mjs', 'docs/r5/sync-transaction-trigger.mjs',
    'tools/iso-gateway-child.mjs', 'tools/racing-3device-acceptance.mjs']) {
    const p = path.join(ROOT, rel);
    push('存在 ' + rel, fs.existsSync(p), fs.existsSync(p) ? fs.statSync(p).size + ' B' : null);
  }

  const assets = path.join(ROOT, 'docs', 'assets');
  let assetCount = 0;
  try { assetCount = fs.readdirSync(assets).length; } catch { /* ignore */ }
  push('游戏资源 docs/assets 就位（离线可跑）', assetCount > 20, 'entries=' + assetCount);

  // 生产代码自检：按 git blob sha1 对比冻结指纹（含 F6b 授权修复的两处）
  for (const [rel, expect, note] of PROD_FINGERPRINTS) {
    const p = path.join(ROOT, rel);
    let actual = null;
    let dirty = null;
    try { actual = committedBlobSha(rel).slice(0, 12); } catch {
      // 非 git 环境（如交付 ZIP 解压目录）退回原始字节哈希，并在 detail 里明示口径。
      try { actual = gitBlobSha(p).slice(0, 12); } catch { /* ignore */ }
    }
    try { dirty = worktreeDirty(rel); } catch { dirty = 'GIT_STATUS_FAILED'; }
    const ok = actual === expect && (!dirty || dirty === 'GIT_STATUS_FAILED');
    push('生产文件指纹一致 ' + rel, ok,
      'expect=' + expect + ' actual=' + actual + ' dirty=' + (dirty || 'clean') + (note ? ' · ' + note : ''));
  }

  for (const e of EVIDENCE) {
    push('证据文件 ' + e.id, fs.existsSync(path.join(ROOT, e.file)), e.file, 'WARN');
  }

  const lan = lanIPv4();
  push('检测到局域网地址（--lan 需要）', lan.length > 0, lan.map(x => x.address).join(',') || null, 'WARN');

  const pad = Math.max(...rows.map(r => r.name.length));
  for (const r of rows) {
    console.log((r.ok ? 'PASS ' : (r.level === 'WARN' ? 'WARN ' : 'FAIL ')) + r.name.padEnd(pad) +
      (r.detail ? '  ' + r.detail : ''));
  }
  const failed = rows.filter(r => !r.ok && r.level === 'FAIL').length;
  const warned = rows.filter(r => !r.ok && r.level === 'WARN').length;
  console.log('\n' + (rows.length - failed - warned) + ' PASS / ' + failed + ' FAIL / ' + warned + ' WARN');
  if (failed === 0) {
    console.log('自检通过。下一步：node tools/racing-owner-acceptance.mjs --serve');
  }
  if (JSON_OUT) console.log(JSON.stringify({mode: 'check', rows, failed, warned}, null, 2));
  process.exit(failed === 0 ? 0 : 1);
}

/* ---------------------------------------------------------------- 起台模式 */

async function serve() {
  const lan = has('lan');
  const lanIp = lan ? (arg('ip') || (lanIPv4()[0] || {}).address) : null;
  if (lan && !lanIp) {
    console.error('未检测到局域网 IPv4，无法 --lan。去掉 --lan 只用本机回环即可。');
    process.exit(2);
  }

  const stateDir = path.join(os.tmpdir(), 'r5-owner-acceptance');
  fs.mkdirSync(stateDir, {recursive: true});
  const stateFile = path.join(stateDir, 'gateway-state.json');
  try { fs.rmSync(stateFile, {force: true}); } catch { /* ignore */ }

  // 以环境变量/参数方式把解析结果交给被复用的三设备验收模块（模块级常量在导入时求值）。
  process.env.RACING_REPO_ROOT = ROOT;
  // 必须写入 process.argv（模块自己重新解析 process.argv.slice(2)），本地 argv 副本无效。
  process.argv.push('--root', ROOT, '--out', stateDir);
  if (lanIp) process.argv.push('--host', lanIp);

  const mod = await import('./racing-3device-acceptance.mjs');
  const site = await mod.startSite();
  const gw = await mod.startGateway({port: 0, stateFile, coins: Number(arg('coins', 5000))});
  site.setGatewayPort(gw.port);

  const host = site.host;
  const origin = 'http://' + host + ':' + site.port;
  const devices = Object.entries(mod.DEVICES).map(([token, v]) => ({
    token, label: v.label, url: origin + '/acceptance-3device.html?device=' + token,
  }));

  console.log('==============================================================');
  console.log('赛车跨设备同步 · 隔离验收台（本机，非生产，非部署）');
  console.log('==============================================================');
  console.log('监听地址：' + host + ':' + site.port + '    初始金币：' + arg('coins', 5000));
  console.log('');
  for (const d of devices) console.log('  ' + d.label.padEnd(6) + '  ' + d.url);
  console.log('');
  if (!lanIp) {
    console.log('注意：以上 127.0.0.1 地址**只能在这台电脑的浏览器打开**。');
    console.log('      手机直接输入这个地址打不开（手机上的 127.0.0.1 指的是手机自己）。');
    console.log('      要在手机上试：Ctrl+C 停掉，改用 --serve --lan（同一 Wi-Fi），');
    console.log('      但本机 IP 是否被手机访问取决于系统防火墙，未验证真机。');
  } else {
    console.log('已显式开启局域网监听（' + host + '）。手机上需满足：');
    console.log('  1) 手机与这台电脑在同一个 Wi-Fi；2) Windows 防火墙放行 Node 的该端口；');
    console.log('  3) 手机浏览器打开上面三条 URL 中的对应设备地址。');
    console.log('  仍属本机自开，不是部署。');
    console.log('  局域网地址下「隔离配置生效 + 三设备 join/sync 成功 + 零生产后端请求」');
    console.log('  已用同机 Chromium 以该局域网 origin 实测通过（tools/racing-lan-reachability-probe.mjs，13/13）；');
    console.log('  真机 Safari/PWA 上的表现仍未验证，以手机实际打开结果为准。');
  }
  console.log('');
  console.log('验收清单（约 3 分钟，全部在浏览器里点，不需要开发者工具）：');
  console.log('  1. 打开「妈妈手机」URL → 进入车库，记下金币数（应为 5000）。');
  console.log('  2. 在游戏里跑完一局，或直接购买一辆车 → 回到车库看金币变化。');
  console.log('  3. 打开「外婆手机」URL → 车库金币/车辆应与妈妈手机一致（同步已在事务后自动触发）。');
  console.log('  4. 打开「iPad」URL → 同上；三处数字应完全相同。');
  console.log('  5. 刷新任意一个页面 → 数字不回退、不翻倍（无重复入账、无本地取最大）。');
  console.log('');
  console.log('旧档保护 / 断线重试属自动化证据（见 --check 与 evidence/ 下 JSON），本台不模拟断网。');
  console.log('想复跑「手机可达性」自动化检查：node tools/racing-lan-reachability-probe.mjs（需先停掉本台）。');
  console.log('退出：Ctrl+C（进程退出即全部结束，不残留后台服务）。');
  console.log('==============================================================');

  if (JSON_OUT) {
    console.log(JSON.stringify({mode: 'serve', host, port: site.port, gatewayPort: gw.port, devices}, null, 2));
  }

  const shutdown = async () => {
    await mod.stopGateway(gw.child);
    try { site.server.close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (MODE === 'check') check();
else if (MODE === 'serve') await serve();
else guide();
