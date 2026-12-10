#!/usr/bin/env node
/**
 * 冰雪大冒险 A 区「老板可操作隔离试玩入口」（LAN 边界加固版）
 *
 * 响应：
 *   · SUPERVISOR-CLOSEOUT-20261210（`7578962602`）第 3 项：冻结 A 区 248 米为可试玩候选，
 *     交付可访问的隔离试玩入口、正常材质驾驶与碰撞媒体的直接可取位置；
 *     未经视觉批准不扩建 B/C/D，不再反复生成类似视频。
 *   · SUPERVISOR-CLOSEOUT-REVIEW-7580021639（`7581049666`）第 1/3 项：
 *     LAN 静态服务改**显式白名单 + 真实路径边界（非字符串 startsWith）+ 拒绝 .git/配置/非媒体**；
 *     冻结不扩建，仅修试玩服务边界，确认媒体实际存在且手机可取，不重做视频。
 *
 * 与上一版的差别（安全口径，非玩法/美术改动）：
 *   旧版以仓库根为站点根（`SITE = REPO`）+ `path.resolve(f).startsWith(REPO)`：
 *   `.git/config`、`package.json`、`tools/*.mjs`、`tests/` 都在可读范围，且 `startsWith` 属字符串
 *   前缀判断，兄弟目录（如 `docs_secret/`）同样被判为「在根内」。
 *   本版只挂 3 处显式白名单（游戏页 / 页面真正依赖的 5 个资源 / 证据媒体清单），
 *   越界、非白名单扩展、点文件、配置文件名一律拒绝，且每次请求都留痕。
 *
 * 用法：
 *   node tools/ice-v1-owner-entry.mjs --check
 *   node tools/ice-v1-owner-entry.mjs --serve [--lan] [--port N]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLanStaticServer, listen, lanIPv4, WEB_EXTS} from './lan-static-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const GAME = path.join(REPO, 'docs', 'ice-v1');
const ASSETS = path.join(REPO, 'docs', 'assets');
const MEDIA = path.join(REPO, 'evidence');
const argv = process.argv.slice(2);
const has = f => argv.includes(f);
const portArg = (() => { const i = argv.indexOf('--port'); return i >= 0 && argv[i + 1] ? Number(argv[i + 1]) : 0; })();

const MEDIA_FILES = [
  'ICEV1v2-manual-drive.mp4',                       // 正常材质 + 真实键位连续驾驶（30 s）
  'ICEV1v2-crash-recovery.mp4',                     // 三处撞击 → 脱离 → 续行
  'icev1v2-shots/ICEV1v2-entrance.jpg',             // 起点/入口
  'icev1v2-shots/ICEV1v2-curve.jpg',                // 弯道与冰壁
  'icev1v2-shots/ICEV1v2-arch.jpg',                 // 冰晶拱门
  'icev1v2-shots/ICEV1v2-canyon.jpg',               // 峡谷段
  'icev1v2-crash-shots/ICEV1v2-crash-impact.jpg',   // 撞击瞬间
  'icev1v2-crash-shots/ICEV1v2-crash-recovered.jpg',// 撞击后脱离
  'ICEV1-freeze-smoke.png',                         // 本轮冻结版实机渲染截图
];

/* 页面真正会请求的资源：index.html 的 importmap 指 ../assets/vendor/three.module.js，
   运行时再动态 import GLTFLoader 与 ./BufferGeometryUtils，并加载 kart glb。
   白名单外的 assets 文件（含 9.1 MB 目录下其他 kart）不再可读。 */
const ASSET_FILES = [
  'vendor/three.module.js',
  'vendor/three.core.js',
  'GLTFLoader-BaXP2m-J.js',
  'BufferGeometryUtils-B1nfbDRm.js',
  'karts/tiger-kart-final.glb',
];

const GAME_EXTS = WEB_EXTS.filter(e => ['.html', '.mjs', '.js', '.css', '.json', '.png', '.jpg', '.webp', '.svg', '.webmanifest'].includes(e));

function manifest() {
  try { return JSON.parse(fs.readFileSync(path.join(GAME, 'FROZEN-A-ZONE.json'), 'utf8')); } catch { return null; }
}

function selfCheck() {
  const fails = [];
  for (const f of ['index.html', 'js/main.mjs', 'js/track.mjs', 'js/vehicle.mjs', 'js/config.mjs', 'FROZEN-A-ZONE.json']) {
    if (!fs.existsSync(path.join(GAME, f))) fails.push('MISSING docs/ice-v1/' + f);
  }
  for (const f of ASSET_FILES) {
    if (!fs.existsSync(path.join(ASSETS, f))) fails.push('MISSING docs/assets/' + f);
  }
  const man = manifest();
  if (!man) fails.push('MISSING docs/ice-v1/FROZEN-A-ZONE.json');
  else {
    if (man.frozenZone !== 'A') fails.push('FROZEN_ZONE_UNEXPECTED ' + man.frozenZone);
    if (!(man.trackLengthM > 240 && man.trackLengthM < 260)) fails.push('TRACK_LENGTH_UNEXPECTED ' + man.trackLengthM);
    if (man.expansionApproved !== false) fails.push('B_C_D_EXPANSION_MUST_BE_UNAPPROVED');
  }
  const media = MEDIA_FILES.map(f => {
    const p = path.join(MEDIA, f);
    let size = 0;
    try { size = fs.statSync(p).size; } catch { /* missing */ }
    return {file: f, exists: size > 0, size};
  });
  for (const m of media) if (!m.exists) fails.push('MISSING evidence/' + m.file);
  console.log('FROZEN', JSON.stringify(man));
  console.log('MEDIA', media.filter(m => m.exists).length + '/' + media.length + ' 可访问（>0 字节）');
  console.log('BOUNDARY 挂载 3 处：/docs/ice-v1/（页面）、/docs/assets/（5 个白名单资源）、/media/（9 个白名单媒体）');
  console.log(fails.length ? 'SELFCHECK FAIL\n  ' + fails.join('\n  ') : 'SELFCHECK PASS');
  return {ok: fails.length === 0, fails, man, media};
}

function mediaIndexHtml() {
  const man = manifest() || {};
  const rows = MEDIA_FILES.filter(f => fs.existsSync(path.join(MEDIA, f)))
    .map(f => `<li><a href="/media/${f}">${f}</a></li>`).join('');
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>冰雪大冒险 · 证据媒体</title>
<body style="font:16px system-ui;padding:20px;background:#0b1f33;color:#e8f4ff">
<h2>冰雪大冒险 A 区 · 证据媒体</h2>
<p>冻结版本 ${man.version || '?'} · 赛道 ${man.trackLengthM || '?'} m · 候选 ${man.candidateSha ? String(man.candidateSha).slice(0, 10) : '?'}</p>
<p>手机上可直接点开视频/截图（同一 Wi-Fi，--lan 启动时用局域网地址替换 127.0.0.1）。</p>
<ul>${rows}</ul>
<p><a href="/">← 回试玩页</a></p></body>`;
}

function build() {
  const {server, log} = createLanStaticServer({
    mounts: [
      {prefix: '/docs/ice-v1/', dir: GAME, exts: GAME_EXTS},
      {prefix: '/docs/assets/', dir: ASSETS, files: ASSET_FILES},
      {prefix: '/media/', dir: MEDIA, files: MEDIA_FILES},
    ],
    routes: [
      {path: '/', handler: (req, res) => { res.writeHead(302, {location: '/docs/ice-v1/index.html'}); res.end(); }},
      {path: '/media', handler: (req, res) => {
        res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
        res.end(mediaIndexHtml());
      }},
      {path: '/media/', handler: (req, res) => {
        res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
        res.end(mediaIndexHtml());
      }},
    ],
  });
  return {server, log};
}

const mode = has('--serve') ? 'serve' : (has('--check') ? 'check' : null);
if (!mode) { console.log('用法: node tools/ice-v1-owner-entry.mjs --check | --serve [--lan] [--port N]'); process.exit(2); }
const sc = selfCheck();
if (mode === 'check') process.exit(sc.ok ? 0 : 1);
if (!sc.ok) { console.error('自检未通过，拒绝启动'); process.exit(1); }

const lan = has('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';
const {server, log} = build();
const port = await listen(server, host, portArg);
const urls = [`http://127.0.0.1:${port}/docs/ice-v1/index.html`];
if (lan) for (const ip of lanIPv4(os)) urls.push(`http://${ip}:${port}/docs/ice-v1/index.html`);
console.log('\n=== 冰雪大冒险 A 区 · 隔离试玩入口 ===');
for (const u of urls) console.log('  ' + u);
console.log('  证据媒体列表：' + `http://127.0.0.1:${port}/media/`);
console.log('\n验收要点（A 区 248 m 冻结候选，v0.2.0）：');
console.log('  · 手感：方向键/WASD 或点按左右转向；冰面低抓地，撞击后短暂减速可继续，不弹回起点');
console.log('  · 视觉：雪山 / 冰湖 / 冰晶拱门 / 冰壁层理；雪球滚动与雪人奖励');
console.log('  · 未批准项：B/C/D 区扩建、冰湖平面反射、SSAO —— 等视觉验收通过再做');
console.log('\n边界：只监听本机/局域网，无后端、无存档写入；真机帧率未测（本机软渲染不代表手机）。');
console.log('服务边界：仅 3 处白名单挂载，.git/配置/非媒体/越界路径一律拒绝（每次请求留痕）。');
if (lan) console.log('注意：手机需与电脑同一 Wi-Fi；打不开多为防火墙拦端口 ' + port + '（未擅自放开）。');
else console.log('注意：127.0.0.1 仅本机可达，手机请用 --lan。');
console.log('（LAN HTTP 可达 ≠ PWA 安装验收；真机 Safari/PWA 未验。）');

if (process.env.ICE_LAN_LOG === '1') {
  process.on('SIGINT', () => {
    console.log(JSON.stringify({requests: log.length, log}, null, 2));
    process.exit(0);
  });
}
