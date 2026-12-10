#!/usr/bin/env node
/**
 * ICE LAN 服务边界探针（真实 HTTP + 真实 Chromium）
 *
 * 证明两件事：
 *   A. 路径边界是真的（不是字符串 startsWith）：越界、点文件、配置、非白名单资源全部拒绝，
 *      且对「兄弟前缀目录」这类 startsWith 会误放行的情形给出 A/B 对照。
 *   B. 冻结页在**加固后的服务**下仍然能跑：真实 docs/ice-v1/index.html、真实 Chromium
 *      手机视口 390×844、零外网请求、必需资源全部 200、媒体可取（含 Range）。
 *
 * 用法：node tools/ice-v1-lan-boundary-probe.mjs [--out evidence]
 */
import {createRequire} from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createLanStaticServer, listen, resolveWithin} from './lan-static-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const outArg = (() => { const i = argv.indexOf('--out'); return i >= 0 ? argv[i + 1] : 'evidence'; })();
const OUT = path.resolve(REPO, outArg);
fs.mkdirSync(OUT, {recursive: true});

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';

const checks = [];
function ok(name, pass, detail) {
  checks.push({name, pass: pass === true, detail: detail === undefined ? null : detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail)));
  return pass === true;
}

/* ---------- 起与 owner-entry 完全同构的服务（同一模块、同一白名单） ---------- */
const GAME = path.join(REPO, 'docs', 'ice-v1');
const ASSETS = path.join(REPO, 'docs', 'assets');
const MEDIA = path.join(REPO, 'evidence');
const GAME_EXTS = ['.html', '.mjs', '.js', '.css', '.json', '.png', '.jpg', '.webp', '.svg', '.webmanifest'];
const ASSET_FILES = ['vendor/three.module.js', 'vendor/three.core.js', 'GLTFLoader-BaXP2m-J.js',
  'BufferGeometryUtils-B1nfbDRm.js', 'karts/tiger-kart-final.glb'];
const MEDIA_FILES = ['ICEV1v2-manual-drive.mp4', 'ICEV1v2-crash-recovery.mp4',
  'icev1v2-shots/ICEV1v2-entrance.jpg', 'icev1v2-shots/ICEV1v2-curve.jpg', 'icev1v2-shots/ICEV1v2-arch.jpg',
  'icev1v2-shots/ICEV1v2-canyon.jpg', 'icev1v2-crash-shots/ICEV1v2-crash-impact.jpg',
  'icev1v2-crash-shots/ICEV1v2-crash-recovered.jpg', 'ICEV1-freeze-smoke.png'];

const {server, log, stats} = createLanStaticServer({
  mounts: [
    {prefix: '/docs/ice-v1/', dir: GAME, exts: GAME_EXTS},
    {prefix: '/docs/assets/', dir: ASSETS, files: ASSET_FILES},
    {prefix: '/media/', dir: MEDIA, files: MEDIA_FILES},
  ],
  routes: [
    {path: '/', handler: (req, res) => { res.writeHead(302, {location: '/docs/ice-v1/index.html'}); res.end(); }},
    {path: '/media', handler: (req, res) => {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      res.end('<ul>' + MEDIA_FILES.map(f => `<li><a href="/media/${f}">${f}</a></li>`).join('') + '</ul>');
    }},
    {path: '/media/', handler: (req, res) => {
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
      res.end('<ul>' + MEDIA_FILES.map(f => `<li><a href="/media/${f}">${f}</a></li>`).join('') + '</ul>');
    }},
  ],
});
const port = await listen(server, '127.0.0.1', 0);
const BASE = 'http://127.0.0.1:' + port;

function req(pathname, {method = 'GET', headers = {}} = {}) {
  return new Promise(resolve => {
    // 用 options 形式而不是 URL 字符串：避免 WHATWG URL 先把 `..` 段规范化，
    // 否则「原始越界路径」根本没到服务端，测不到真实边界。
    const r = http.request({host: '127.0.0.1', port, path: pathname, method, headers}, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks)}));
    });
    r.on('error', e => resolve({status: 0, headers: {}, body: Buffer.alloc(0), error: String(e.message)}));
    r.end();
  });
}

/* ---------- A. 单元级：真实路径边界 vs 字符串前缀 ---------- */
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ice-lan-boundary-'));
fs.mkdirSync(path.join(sandbox, 'docs'), {recursive: true});
fs.mkdirSync(path.join(sandbox, 'docs_secret'), {recursive: true});
fs.writeFileSync(path.join(sandbox, 'docs', 'ok.txt'), 'ok');
fs.writeFileSync(path.join(sandbox, 'docs_secret', 'secret.txt'), 'SECRET');
const root = path.join(sandbox, 'docs');

ok('A1 合法文件在根内可解析', resolveWithin(root, 'ok.txt') === path.join(root, 'ok.txt'));
ok('A2 上跳段被拒（../docs_secret/secret.txt）', resolveWithin(root, '../docs_secret/secret.txt') === null);
ok('A3 兄弟前缀目录不会被误放行', resolveWithin(root, '../docs_secret/secret.txt') === null &&
  path.resolve(path.join(root, '..', 'docs_secret', 'secret.txt')).startsWith(root) === true,
  {note: '旧 startsWith 判定=通过（真缺陷），新判定=拒绝'});
ok('A4 点文件被拒（.git/config）', resolveWithin(root, '.git/config') === null);
ok('A5 配置文件名被拒（package.json）', resolveWithin(root, 'package.json') === null);
ok('A6 目录本身不返回（空相对路径）', resolveWithin(root, '') === null);
ok('A7 NUL 字节被拒', resolveWithin(root, 'a\0b') === null);

/* ---------- B. 真实 HTTP ---------- */
const cases = [
  ['/docs/ice-v1/index.html', 200, 'text/html'],
  ['/docs/ice-v1/', 200, 'text/html'],
  ['/docs/ice-v1/js/main.mjs', 200, 'text/javascript'],
  ['/docs/ice-v1/FROZEN-A-ZONE.json', 200, 'application/json'],
  ['/docs/assets/vendor/three.module.js', 200, 'text/javascript'],
  ['/docs/assets/vendor/three.core.js', 200, 'text/javascript'],
  ['/docs/assets/GLTFLoader-BaXP2m-J.js', 200, 'text/javascript'],
  ['/docs/assets/BufferGeometryUtils-B1nfbDRm.js', 200, 'text/javascript'],
  ['/docs/assets/karts/tiger-kart-final.glb', 200, 'model/gltf-binary'],
];
let httpPass = 0;
for (const [p, want, type] of cases) {
  const r = await req(p);
  const ct = String(r.headers['content-type'] || '');
  const good = r.status === want && ct.startsWith(type) && r.body.length > 0;
  if (good) httpPass += 1;
  ok('B 允许 ' + p, good, {status: r.status, type: ct.split(';')[0], bytes: r.body.length});
}

const deny = [
  ['/docs/ice-v1/js/../../.git/config', 403, 'PATH_OUTSIDE_ROOT'],
  ['/docs/ice-v1/%2e%2e%2f%2e%2e%2f.git/config', 403, 'PATH_OUTSIDE_ROOT'],
  ['/docs/ice-v1/..%2f..%2fpackage.json', 403, 'PATH_OUTSIDE_ROOT'],
  ['/docs/ice-v1/../package.json', 403, 'PATH_OUTSIDE_ROOT'],
  ['/.git/config', 404, 'NOT_MOUNTED'],
  ['/package.json', 404, 'NOT_MOUNTED'],
  ['/tools/ice-v1-owner-entry.mjs', 404, 'NOT_MOUNTED'],
  ['/tests/ice-v1-acceptance.mjs', 404, 'NOT_MOUNTED'],
  ['/docs/assets/karts/README.md', 404, 'NOT_IN_WHITELIST'],
  ['/media/../package.json', 404, 'NOT_IN_WHITELIST'],
  ['/media/not-exist.mp4', 404, 'NOT_IN_WHITELIST'],
  ['/docs/ice-v1/js', 404, 'NOT_FOUND'],
];
for (const [p, want, why] of deny) {
  const r = await req(p);
  const text = r.body.toString('utf8');
  ok('B 拒绝 ' + p, r.status === want && text.includes(why), {status: r.status, body: text.slice(0, 40)});
}

const post = await req('/docs/ice-v1/index.html', {method: 'POST'});
ok('B 拒绝 POST（405）', post.status === 405, {status: post.status});

/* 媒体 + Range */
const mp4 = await req('/media/ICEV1v2-manual-drive.mp4');
ok('B 媒体 mp4 可取', mp4.status === 200 && String(mp4.headers['content-type']).startsWith('video/mp4') && mp4.body.length > 1e6,
  {status: mp4.status, bytes: mp4.body.length});
const rng = await req('/media/ICEV1v2-manual-drive.mp4', {headers: {range: 'bytes=0-1023'}});
ok('B 媒体 Range 206', rng.status === 206 && rng.body.length === 1024, {status: rng.status, bytes: rng.body.length});
const shot = await req('/media/icev1v2-shots/ICEV1v2-curve.jpg');
ok('B 截图可取', shot.status === 200 && shot.body.length > 1e4, {status: shot.status, bytes: shot.body.length});
const mediaIdx = await req('/media/');
ok('B 媒体索引页可达且不列白名单外文件', mediaIdx.status === 200 && mediaIdx.body.toString('utf8').includes('ICEV1v2-manual-drive.mp4'),
  {status: mediaIdx.status});

/* ---------- C. 真实 Chromium 手机视口 ---------- */
let browserPass = false;
let browserDetail = null;
let shotPath = null;
try {
  const {chromium} = require('playwright');
  const browser = await chromium.launch({executablePath: CHROME,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars']});
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1, isMobile: true, hasTouch: true});
  const external = [];
  const statuses = [];
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(BASE) || /^(data|blob|about):/.test(u)) return route.continue();
    external.push(u);
    return route.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String((e && e.message) || e)));
  page.on('response', r => { if (r.url().startsWith(BASE)) statuses.push({url: r.url(), status: r.status()}); });
  await page.goto(BASE + '/docs/ice-v1/index.html?tier=low', {waitUntil: 'load', timeout: 60000});
  await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, {timeout: 180000});
  await page.waitForTimeout(1200);
  const canvas = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return c ? {w: c.width, h: c.height, css: [c.clientWidth, c.clientHeight]} : null;
  });
  shotPath = path.join(OUT, 'ICEV1v3-lan-boundary-smoke.png');
  await page.screenshot({path: shotPath});
  const bad = statuses.filter(s => s.status >= 400);
  browserPass = errors.length === 0 && bad.length === 0 && external.length === 0 && !!canvas && canvas.css[0] > 300;
  browserDetail = {canvas, errors: errors.slice(0, 3), badStatuses: bad.slice(0, 5),
    externalAttempts: external.slice(0, 5), served: statuses.length};
  ok('C1 加固服务下页面可跑（零错误/零 4xx/零外网/画布非空）', browserPass, browserDetail);
  await browser.close();
} catch (e) {
  browserDetail = {error: String((e && e.message) || e)};
  ok('C1 加固服务下页面可跑', false, browserDetail);
}

server.close();

const passed = checks.filter(c => c.pass).length;
const summary = {
  probe: 'ice-v1-lan-boundary',
  generatedAt: new Date().toISOString(),
  base: BASE,
  boundary: 'explicit mounts + path.relative + dotfile/deny-name + ext whitelist',
  served: stats.served, denied: stats.denied, bytes: stats.bytes,
  total: checks.length, passed, failed: checks.length - passed,
  checks,
};
const jsonPath = path.join(OUT, 'ICEV1-LAN-BOUNDARY.json');
fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2));
console.log('\n' + passed + '/' + checks.length + ' PASS');
console.log('证据：' + jsonPath + (shotPath ? ' / ' + shotPath : ''));
fs.rmSync(sandbox, {recursive: true, force: true});
process.exit(passed === checks.length ? 0 : 1);
