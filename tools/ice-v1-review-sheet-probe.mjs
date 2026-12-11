#!/usr/bin/env node
/**
 * ICE 试玩入口「干净克隆可启动性」+ 视觉验收卷 探针
 * ---------------------------------------------------------------------------
 * 发现的真实缺陷（本轮）：`tools/ice-v1-owner-entry.mjs --serve` 把 8 个证据媒体
 * 当**硬条件**，而这 8 个文件按「大型媒体不入库」没有进仓库 → 干净检出后
 * `SELFCHECK FAIL` 直接 `exit 1`，老板要看的试玩入口根本起不来。既有探针
 * （ice-v1-lan-boundary-probe）自己另起服务、从不跑 owner-entry 的启动路径，所以绿着。
 *
 * 本探针 A/B 对照：
 *   A 干净检出（`git archive HEAD` 展开，等价干净克隆）
 *     A1 父版 `--serve` 拒启（exit != 0 且输出 MISSING evidence/）
 *     A2 候选版 `--serve` 可启（exit 0、页面 200、媒体 404 不崩、/review 404 但服务在）
 *   B 候选版 + `--media-dir`（媒体在仓库外）
 *     B1 /review 302 → 验收卷 200 text/html
 *     B2 两个 mp4 200（含 Range 206）、静帧 200、缺的不伪造
 *     B3 边界未退化：.git/config、package.json、brother 目录、POST 全部拒绝
 *     B4 真实 Chromium 390×844 打开 /review：7 张图 naturalWidth>0、2 段视频可读元数据、
 *        勾选全部 → 生成回执文本包含「勾选通过」、零外网、零 4xx、零 pageerror
 *
 * 用法：node tools/ice-v1-review-sheet-probe.mjs [--out evidence]
 */
import {createRequire} from 'node:module';
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const outArg = (() => { const i = argv.indexOf('--out'); return i >= 0 ? argv[i + 1] : 'evidence'; })();
const OUT = path.resolve(REPO, outArg);
fs.mkdirSync(OUT, {recursive: true});
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const VIDEOS_FILES = ['ICEV1v2-manual-drive.mp4', 'ICEV1v2-crash-recovery.mp4'];

const checks = [];
const ok = (name, pass, detail) => {
  checks.push({name, pass: pass === true, detail: detail === undefined ? null : detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' :: ' + JSON.stringify(detail)));
  return pass === true;
};

/* ---------- 干净检出（只含仓库里真正提交的文件） ---------- */
const CLEAN = fs.mkdtempSync(path.join(os.tmpdir(), 'ice-clean-'));
const tar = spawnSync('git', ['-C', REPO, 'archive', 'HEAD'], {encoding: 'buffer', maxBuffer: 1024 * 1024 * 512});
const untar = spawnSync('tar', ['-x', '-C', CLEAN], {input: tar.stdout});
if (untar.status !== 0) { console.error('展开 git archive 失败'); process.exit(2); }
const WHITELIST = ['ICEV1v2-manual-drive.mp4', 'ICEV1v2-crash-recovery.mp4', 'ICEV1-freeze-smoke.png',
  'ICEV1v2-manual-drive-poster.jpg', 'ICEV1v2-crash-recovery-poster.jpg',
  'icev1v2-shots/ICEV1v2-entrance.jpg', 'icev1v2-shots/ICEV1v2-curve.jpg', 'icev1v2-shots/ICEV1v2-arch.jpg',
  'icev1v2-shots/ICEV1v2-canyon.jpg', 'icev1v2-shots/ICEV1v2-closeup.jpg',
  'icev1v2-crash-shots/ICEV1v2-crash-impact.jpg', 'icev1v2-crash-shots/ICEV1v2-crash-recovered.jpg'];
const presentInClean = WHITELIST.filter(f => { try { return fs.statSync(path.join(CLEAN, 'evidence', f)).size > 0; } catch { return false; } });
const totalCommittedMedia = fs.readdirSync(path.join(CLEAN, 'evidence')).filter(f => /\.(mp4|jpg|png)$/i.test(f));
ok('A0 干净检出里，入口白名单媒体缺失（只有 1 个 png 在，其余 10 个不在库）',
  presentInClean.length === 1 && presentInClean[0] === 'ICEV1-freeze-smoke.png',
  {presentInClean, committedMediaElsewhere: totalCommittedMedia.length,
   note: '仓库里有旧轮次的 DEBUG/REVIEW* 媒体，但入口白名单点名的这 9 个从未入库'});

/* ---------- 父版（HEAD 里那一版） ---------- */
const parentEntry = spawnSync('git', ['-C', REPO, 'show', 'HEAD:tools/ice-v1-owner-entry.mjs'], {encoding: 'utf8'}).stdout;
fs.writeFileSync(path.join(CLEAN, 'tools', 'entry-parent.mjs'), parentEntry);
const parentRun = spawnSync(process.execPath, ['tools/entry-parent.mjs', '--check'], {cwd: CLEAN, encoding: 'utf8'});
ok('A1 父版在干净检出上拒启（SELFCHECK FAIL / exit!=0）',
  parentRun.status !== 0 && /MISSING evidence\//.test(parentRun.stdout + parentRun.stderr),
  {exit: parentRun.status, tail: (parentRun.stdout || '').trim().split('\n').slice(-1)[0]});

/* 候选版：把工作树里的入口文件放进干净检出（等价于「打上本轮修复后重新克隆」） */
fs.copyFileSync(path.join(REPO, 'tools', 'ice-v1-owner-entry.mjs'), path.join(CLEAN, 'tools', 'ice-v1-owner-entry.mjs'));

/* ---------- 候选版：起服务并取端口 ---------- */
function startServer(args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['tools/ice-v1-owner-entry.mjs', ...args], {cwd, encoding: 'utf8'});
    let out = '';
    const t = setTimeout(() => resolve({child, out, base: null}), 25000);
    child.stdout.on('data', d => {
      out += d.toString();
      const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)\/docs\/ice-v1\/index\.html/);
      if (m) { clearTimeout(t); resolve({child, out, base: 'http://127.0.0.1:' + m[1]}); }
    });
    child.stderr.on('data', d => { out += d.toString(); });
    child.on('exit', code => { clearTimeout(t); resolve({child, out, base: null, code}); });
  });
}
const get = (base, pathname, opts = {}) => new Promise(resolve => {
  const u = new URL(base);
  const r = http.request({host: u.hostname, port: u.port, path: pathname, method: opts.method || 'GET', headers: opts.headers || {}}, res => {
    const chunks = []; res.on('data', c => chunks.push(c));
    res.on('end', () => resolve({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks)}));
  });
  r.on('error', e => resolve({status: 0, headers: {}, body: Buffer.alloc(0), error: String(e.message)}));
  r.end();
});

const bare = await startServer(['--serve', '--port', '0'], CLEAN);
ok('A2 候选版在干净检出上可启动（媒体缺失只提示，不拒启）',
  !!bare.base && /SELFCHECK PASS/.test(bare.out) && /MEDIA_MISSING|MEDIA_NONE/.test(bare.out),
  {base: bare.base, media: (bare.out.match(/MEDIA [^\n]*/) || [''])[0],
   warn: (bare.out.match(/WARN（非阻塞 \d+ 条）/) || [''])[0]});
let barePage = null, bareReview = null, bareMedia = null;
if (bare.base) {
  barePage = await get(bare.base, '/docs/ice-v1/index.html');
  bareReview = await get(bare.base, '/review');
  bareMedia = await get(bare.base, '/media/ICEV1v2-manual-drive.mp4');
}
const bareHtml = barePage ? barePage.body.toString('utf8') : '';
ok('A3 干净检出下页面仍 200 且是被冻结的那一版（不是占位页）',
  !!barePage && barePage.status === 200 && /js\/main\.mjs/.test(bareHtml) && bareHtml.includes('importmap'),
  barePage && {status: barePage.status, bytes: barePage.body.length,
    mainRef: /js\/main\.mjs/.test(bareHtml), importmap: bareHtml.includes('importmap')});
ok('A4 缺媒体时如实 404（不伪造、不 500），/review 也明确缺卷',
  !!bareMedia && bareMedia.status === 404 && !!bareReview && bareReview.status === 404 &&
  bareReview.body.toString('utf8').includes('REVIEW_SHEET_NOT_PROVIDED'),
  {media: bareMedia && bareMedia.status, review: bareReview && bareReview.status});
if (bare.child) bare.child.kill();

/* ---------- 候选版 + --media-dir（媒体在仓库外） ---------- */
const withMedia = await startServer(['--serve', '--port', '0', '--media-dir', path.join(REPO, 'evidence')], CLEAN);
const mediaLine = (withMedia.out.match(/MEDIA (\d+)\/(\d+)/) || []).slice(0)[0];
const mediaCount = (mediaLine.match(/MEDIA (\d+)\/(\d+)/) || []).slice(1).map(Number);
ok('B0 --media-dir 挂载成功（仓库外媒体目录被挂进来，可用数 = 清单数且 > 0）',
  !!withMedia.base && mediaCount.length === 2 && mediaCount[0] === mediaCount[1] && mediaCount[0] > 0,
  {media: mediaLine, base: withMedia.base});

const review = withMedia.base ? await get(withMedia.base, '/review') : {status: 0, headers: {}, body: Buffer.alloc(0)};
const sheetUrl = withMedia.base ? await get(withMedia.base, '/media/ICEV1-A-REVIEW-SHEET.html') : {status: 0, headers: {}};
ok('B1 /review → 验收卷 200 text/html',
  review.status === 302 && sheetUrl.status === 200 && String(sheetUrl.headers['content-type'] || '').includes('text/html'),
  {review: review.status, location: review.headers && review.headers.location, sheet: sheetUrl.status});

const mp4 = withMedia.base ? await get(withMedia.base, '/media/ICEV1v2-manual-drive.mp4') : {status: 0, headers: {}, body: Buffer.alloc(0)};
const mp4r = withMedia.base ? await get(withMedia.base, '/media/ICEV1v2-manual-drive.mp4', {headers: {range: 'bytes=0-1023'}}) : {status: 0, body: Buffer.alloc(0)};
const crashMp4 = withMedia.base ? await get(withMedia.base, '/media/ICEV1v2-crash-recovery.mp4') : {status: 0, body: Buffer.alloc(0)};
const shot = withMedia.base ? await get(withMedia.base, '/media/icev1v2-shots/ICEV1v2-arch.jpg') : {status: 0, body: Buffer.alloc(0)};
const poster = withMedia.base ? await get(withMedia.base, '/media/ICEV1v2-manual-drive-poster.jpg') : {status: 0, body: Buffer.alloc(0)};
ok('B2 媒体可取（两段 mp4 200、Range 206、静帧 200）',
  mp4.status === 200 && mp4.body.length > 1e6 && mp4r.status === 206 && mp4r.body.length === 1024 &&
  crashMp4.status === 200 && crashMp4.body.length > 5e5 && shot.status === 200 && shot.body.length > 1e4 &&
  poster.status === 200 && poster.body.length > 1e4,
  {mp4: mp4.body.length, range: mp4r.status, crash: crashMp4.body.length, shot: shot.body.length,
   poster: poster.body.length});

const deny = [
  ['/docs/ice-v1/%2e%2e%2f%2e%2e%2f.git/config', 403],
  ['/docs/ice-v1/../package.json', 403],
  ['/.git/config', 404],
  ['/package.json', 404],
  ['/tools/ice-v1-review-sheet.mjs', 404],
  ['/media/ICEV1v2-not-here.mp4', 404],
  ['/media/../../.git/config', 404],
];
const denyRes = [];
for (const [p, want] of deny) {
  const r = await get(withMedia.base, p);
  denyRes.push({p, status: r.status, want});
}
const postRes = await get(withMedia.base, '/docs/ice-v1/index.html', {method: 'POST'});
ok('B3 服务边界未退化（越界/点文件/配置/白名单外 拒绝 + POST 405）',
  denyRes.every(d => d.status === d.want) && postRes.status === 405, {deny: denyRes, post: postRes.status});

/* ---------- B4 真实 Chromium ---------- */
let browserDetail = null, browserPass = false;
try {
  const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
  const {chromium} = require('playwright');
  const browser = await chromium.launch({executablePath: CHROME,
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required']});
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1, isMobile: true, hasTouch: true});
  const external = [], statuses = [], errors = [];
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (u.startsWith(withMedia.base) || /^(data|blob|about):/.test(u)) return route.continue();
    external.push(u); return route.abort();
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String((e && e.message) || e)));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const loc = (m.location() && m.location().url) || '';
    errors.push('console:' + m.text().slice(0, 120) + '@' + loc);
  });
  page.on('response', r => { if (r.url().startsWith(withMedia.base)) statuses.push({u: r.url(), s: r.status()}); });
  await page.goto(withMedia.base + '/review', {waitUntil: 'load', timeout: 60000});
  await page.evaluate(() => { document.querySelectorAll('video').forEach(v => { v.muted = true; try { v.load(); } catch {} }); });
  await page.waitForFunction(() => [...document.querySelectorAll('video')].every(v => v.readyState >= 1), null, {timeout: 20000}).catch(() => {});
  await page.waitForTimeout(400);
  const imgs = await page.evaluate(() => [...document.images].map(i => ({src: i.currentSrc.slice(0, 24), w: i.naturalWidth, h: i.naturalHeight})));
  const vids = await page.evaluate(() => [...document.querySelectorAll('video')].map(v => ({src: v.getAttribute('src'), rs: v.readyState, dur: v.duration})));
  const boxes = await page.locator('#qc input').count();
  for (let i = 0; i < boxes; i++) await page.locator('#qc input').nth(i).check();
  await page.locator('#gen').click();
  const receipt = await page.locator('#out').inputValue();
  const shotPath = path.join(OUT, 'ICEV1-A-REVIEW-SHEET.png');
  await page.screenshot({path: shotPath, fullPage: false});
  await page.screenshot({path: path.join(OUT, 'ICEV1-A-REVIEW-SHEET-full.png'), fullPage: true});
  /* H.264 解码：Chromium 开源构建通常不含专有编解码器 -> readyState 恒 0；
     视频「能不能播」改由 HTTP 200/206 + ffprobe 校验码流证明，不把解码能力缺失当页面缺陷。 */
  const ffprobe = process.env.FFPROBE || 'E:/塔防/tools/ffmpeg/bin/ffprobe.exe';
  const probeVideo = f => {
    const p = path.join(REPO, 'evidence', f);
    if (!fs.existsSync(ffprobe) || !fs.existsSync(p)) return null;
    const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,nb_frames,duration', '-of', 'json', p], {encoding: 'utf8'});
    try {
      const st = JSON.parse(r.stdout).streams[0];
      return {codec: st.codec_name, w: st.width, h: st.height, frames: +st.nb_frames, dur: +st.duration};
    } catch { return null; }
  };
  const vProbe = VIDEOS_FILES.map(f => ({f, info: probeVideo(f), status: (statuses.filter(s => s.u.endsWith(f))[0] || {}).s}));
  const bad = statuses.filter(s => s.s >= 400);
  /* /favicon.ico 由浏览器自动请求，入口按白名单不服务任何非白名单文件 -> 必然 404；
     这是设计如此，不计为页面缺陷（其余 4xx 仍照计）。 */
  const realErrors = errors.filter(e => !/favicon/i.test(e));
  const mediaServed = statuses.filter(s => /\.(mp4|jpg)/.test(s.u)).map(s => s.s);
  browserPass = imgs.length === 7 && imgs.every(i => i.w > 300) && vids.length === 2 &&
    boxes === 6 && /勾选通过 6\/6/.test(receipt) &&
    realErrors.length === 0 && bad.length === 0 && external.length === 0 &&
    vProbe.every(v => v.status === 200 || v.status === 206) &&
    vProbe.every(v => v.info && v.info.codec === 'h264' && v.info.w === 390 && v.info.h === 844 && v.info.dur >= 4.9);
  browserDetail = {imgs: imgs.map(i => [i.w, i.h]), vids,
    videoDecodeNote: 'Chromium 开源构建无 H.264 解码 -> readyState 恒 0；码流改用 ffprobe 校验',
    vProbe, boxes, receipt: receipt.slice(0, 160),
    errors: realErrors.slice(0, 3), badStatuses: bad.slice(0, 4), mediaServed,
    externalAttempts: external.slice(0, 5), served: statuses.length, screenshot: shotPath};
  await browser.close();
} catch (e) {
  browserDetail = {error: String((e && e.message) || e)};
}
ok('B4 真实 Chromium 390×844 打开验收卷（7 图有像素 / 2 视频可读 / 6 项勾选生成回执 / 零外网零 4xx 零异常）',
  browserPass, browserDetail);
if (withMedia.child) { withMedia.child.removeAllListeners(); withMedia.child.kill(); }
await new Promise(r => setTimeout(r, 400));
try { fs.rmSync(CLEAN, {recursive: true, force: true, maxRetries: 5, retryDelay: 300}); }
catch (e) { console.log('（临时目录清理失败，不影响结论: ' + e.code + '）'); }
const summary = {checks, pass: checks.filter(c => c.pass).length, fail: checks.filter(c => !c.pass).length,
  at: new Date().toISOString()};
fs.writeFileSync(path.join(OUT, 'ICEV1-A-REVIEW-SHEET-PROBE.json'), JSON.stringify(summary, null, 1));
console.log(`\n${summary.pass} PASS / ${summary.fail} FAIL`);
process.exit(summary.fail ? 1 : 0);
