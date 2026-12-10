#!/usr/bin/env node
/**
 * 冰雪大冒险 A 区「老板可操作隔离试玩入口」
 * 响应 SUPERVISOR-CLOSEOUT-20261210（7578962602）第 3 项：
 *   「冻结 A 区 248 米为可试玩候选，交付可访问的隔离试玩入口或精简运行包、
 *     正常材质驾驶与碰撞视频及截图的直接可取位置，优先让老板验收视觉和操控；
 *     未经视觉批准不扩建 B/C/D，不再反复生成类似视频。」
 *
 * 只在本机/局域网起静态服务（docs/ice-v1 + evidence 媒体），不连任何后端、不写任何存档。
 * 用法：
 *   node tools/ice-v1-owner-entry.mjs --check
 *   node tools/ice-v1-owner-entry.mjs --serve [--lan] [--port N]
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const GAME = path.join(REPO, 'docs', 'ice-v1');
const MEDIA = path.join(REPO, 'evidence');
// 必须从仓库根提供服务：ice-v1/index.html 的 importmap 指向 ../assets/vendor/three.module.js
const SITE = REPO;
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

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webmanifest': 'application/manifest+json'};

function lanIPs() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of list || []) if (ni && ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
  }
  return out;
}

function manifest() {
  const p = path.join(GAME, 'FROZEN-A-ZONE.json');
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
}

function selfCheck() {
  const fails = [];
  for (const f of ['index.html', 'js/main.mjs', 'js/track.mjs', 'js/vehicle.mjs', 'js/config.mjs']) {
    if (!fs.existsSync(path.join(GAME, f))) fails.push('MISSING docs/ice-v1/' + f);
  }
  const man = manifest();
  if (!man) fails.push('MISSING docs/ice-v1/FROZEN-A-ZONE.json');
  else {
    if (man.frozenZone !== 'A') fails.push('FROZEN_ZONE_UNEXPECTED ' + man.frozenZone);
    if (!(man.trackLengthM > 240 && man.trackLengthM < 260)) fails.push('TRACK_LENGTH_UNEXPECTED ' + man.trackLengthM);
    if (man.expansionApproved !== false) fails.push('B_C_D_EXPANSION_MUST_BE_UNAPPROVED');
  }
  const missingMedia = MEDIA_FILES.filter(f => !fs.existsSync(path.join(MEDIA, f)));
  for (const f of missingMedia) fails.push('MISSING evidence/' + f);
  console.log('FROZEN', JSON.stringify(man));
  console.log('MEDIA', MEDIA_FILES.length - missingMedia.length + '/' + MEDIA_FILES.length + ' 可访问');
  console.log(fails.length ? 'SELFCHECK FAIL\n  ' + fails.join('\n  ') : 'SELFCHECK PASS');
  return {ok: fails.length === 0, fails, man};
}

function serve(host, port) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://' + host);
    let p = decodeURIComponent(u.pathname);
    if (p === '/') { res.writeHead(302, {location: '/docs/ice-v1/index.html'}); res.end(); return; }
    if (p === '/docs/ice-v1' || p === '/docs/ice-v1/') p = '/docs/ice-v1/index.html';
    if (p === '/media' || p === '/media/') {
      const man = manifest() || {};
      const rows = MEDIA_FILES.filter(f => fs.existsSync(path.join(MEDIA, f)))
        .map(f => `<li><a href="/media/${f}">${f}</a></li>`).join('');
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      res.end(`<!doctype html><meta charset="utf-8"><title>冰雪大冒险 · 证据媒体</title>
<body style="font:16px system-ui;padding:20px;background:#0b1f33;color:#e8f4ff">
<h2>冰雪大冒险 A 区 · 证据媒体</h2>
<p>冻结版本 ${man.version || '?'} · 赛道 ${man.trackLengthM || '?'} m · 候选 ${man.candidateSha ? man.candidateSha.slice(0, 10) : '?'}</p>
<ul>${rows}</ul>
<p><a href="/">← 回试玩页</a></p></body>`);
      return;
    }
    let file = path.join(SITE, p.replace(/^\/+/, ''));
    if (p.startsWith('/media/')) file = path.join(MEDIA, p.replace(/^\/media\//, ''));
    const base = p.startsWith('/media/') ? MEDIA : SITE;
    if (!path.resolve(file).startsWith(path.resolve(base))) { res.writeHead(403).end('forbidden'); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'}).end('not found'); return; }
      const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const head = {'content-type': type, 'cache-control': 'no-store'};
      if (type === 'video/mp4' && req.headers.range) {
        const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range);
        const start = m && m[1] ? Number(m[1]) : 0;
        const end = m && m[2] ? Number(m[2]) : buf.length - 1;
        res.writeHead(206, {...head, 'content-range': `bytes ${start}-${end}/${buf.length}`,
          'accept-ranges': 'bytes', 'content-length': end - start + 1});
        res.end(buf.subarray(start, end + 1));
        return;
      }
      res.writeHead(200, {...head, 'accept-ranges': 'bytes'});
      res.end(buf);
    });
  });
  return new Promise(r => server.listen(port, host, () => r(server)));
}

const mode = has('--serve') ? 'serve' : (has('--check') ? 'check' : null);
if (!mode) { console.log('用法: node tools/ice-v1-owner-entry.mjs --check | --serve [--lan] [--port N]'); process.exit(2); }
const sc = selfCheck();
if (mode === 'check') process.exit(sc.ok ? 0 : 1);
if (!sc.ok) { console.error('自检未通过，拒绝启动'); process.exit(1); }

const lan = has('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';
const server = await serve(host, portArg);
const port = server.address().port;
const urls = [`http://127.0.0.1:${port}/docs/ice-v1/index.html`];
if (lan) for (const ip of lanIPs()) urls.push(`http://${ip}:${port}/docs/ice-v1/index.html`);
console.log('\n=== 冰雪大冒险 A 区 · 隔离试玩入口 ===');
for (const u of urls) console.log('  ' + u);
console.log('  证据媒体列表：' + `http://127.0.0.1:${port}/media/`);
console.log('\n验收要点（A 区 248 m 冻结候选，v0.2.0）：');
console.log('  · 手感：方向键/WASD 或点按左右转向；冰面低抓地，撞击后短暂减速可继续，不弹回起点');
console.log('  · 视觉：雪山 / 冰湖 / 冰晶拱门 / 冰壁层理；雪球滚动与雪人奖励');
console.log('  · 未批准项：B/C/D 区扩建、冰湖平面反射、SSAO —— 等视觉验收通过再做');
console.log('\n边界：只监听本机/局域网，无后端、无存档写入；真机帧率未测（本机软渲染不代表手机）。');
if (lan) console.log('注意：手机需与电脑同一 Wi-Fi；打不开多为防火墙拦端口 ' + port + '（未擅自放开）。');
else console.log('注意：127.0.0.1 仅本机可达，手机请用 --lan。');
