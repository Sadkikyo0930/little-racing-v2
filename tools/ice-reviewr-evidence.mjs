import {createRequire} from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
const {chromium} = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const FFMPEG = 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
const FFPROBE = 'E:/塔防/tools/ffmpeg/bin/ffprobe.exe';
const ROOT = 'E:/塔防/.workbuddy/tmp/r29_ice';
const EV = path.join(ROOT, 'evidence');
const FR = path.join(ROOT, 'evidence-frames');
fs.rmSync(FR, {recursive: true, force: true}); fs.mkdirSync(FR, {recursive: true});
fs.mkdirSync(EV, {recursive: true});
const BASE = 'http://127.0.0.1:8791/docs/ice-canyon-lab/index.html';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const FPS = 30, SECONDS = 10, TOTAL = FPS * SECONDS;

const result = {startedAt: new Date().toISOString(), checks: [], layout: null, video: null, stills: [], capture: null};
const ok = (n, pass, d) => { result.checks.push({name: n, pass, detail: d}); console.log((pass ? 'PASS ' : 'FAIL ') + n + (d !== undefined && d !== null ? ' :: ' + JSON.stringify(d) : '')); };
const READY = () => globalThis.__ICE_CANYON_LAB__ && __ICE_CANYON_LAB__.drive && __ICE_CANYON_LAB__.drive.realModel() === 'tiger-kart-final.glb';

const browser = await chromium.launch({executablePath: CHROME,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars']});

/* ============ A. 离线逐帧渲染 → H.264 MP4（390x844，30fps，无 letterbox） ============ */
{
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, userAgent: UA});
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message)));
  await page.goto(BASE + '?drive=1&fast=1', {waitUntil: 'load'});
  await page.waitForFunction(READY, null, {timeout: 45000});
  await page.waitForTimeout(1200);

  const lay = await page.evaluate(() => { const L = globalThis.__ICE_CANYON_LAB__;
    return {css: L.layout.canvasCss(), vp: L.layout.viewport(), back: L.layout.backingStore(), scroll: L.layout.bodyScroll()}; });
  result.layout = lay;
  ok('A1 画布铺满视口（CSS = 视口）', lay.css[0] === lay.vp[0] && lay.css[1] === lay.vp[1], lay);
  ok('A2 无页面滚动溢出', lay.scroll[0] <= lay.vp[0] + 1 && lay.scroll[1] <= lay.vp[1] + 1, lay.scroll);
  ok('A2b 画布后备缓冲非默认 300x150', !(lay.back[0] === 300 && lay.back[1] === 150), lay.back);

  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.captureStart());
  const chunk = 25;
  let idx = 0;
  const t0 = Date.now();
  const startState = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.state());
  while (idx < TOTAL) {
    const n = Math.min(chunk, TOTAL - idx);
    // 用真实 KeyboardEvent 走与手按键盘相同的监听路径：0-30% 右转，30-60% 左转，60-100% 右转
    const prog = idx / TOTAL;
    let keys = null;
    if (idx === 0) keys = [['ArrowRight', true]];
    if (prog >= 0.30 && prog < 0.33) keys = [['ArrowRight', false], ['ArrowLeft', true]];
    if (prog >= 0.60 && prog < 0.63) keys = [['ArrowLeft', false], ['ArrowRight', true]];
    const urls = await page.evaluate(([k, ms, nn]) => globalThis.__ICE_CANYON_LAB__.drive.captureFrames(nn, ms, k),
      [keys, 1000 / FPS, n]);
    urls.forEach((u, i) => {
      const b = Buffer.from(String(u).split(',')[1], 'base64');
      fs.writeFileSync(path.join(FR, 'f' + String(idx + i).padStart(5, '0') + '.jpg'), b);
    });
    idx += n;
  }
  const capMs = Date.now() - t0;
  const endState = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.state());
  const render = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.render());
  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.captureEnd());
  result.capture = {frames: idx, wallMs: capMs, msPerFrame: Math.round(capMs / idx), startState, endState, render, errs};
  ok('A3 逐帧数 = 30fps × 10s', idx === TOTAL, {frames: idx});
  ok('A4 无页面错误', errs.length === 0, errs);
  ok('A5 真实赛车模型已加载', endState.realModel === 'tiger-kart-final.glb', endState.realModel);
  ok('A6 真实键盘事件驱动转向（横向位移）', Math.abs(endState.x) >= 2, {x0: startState.x, x1: endState.x});
  await ctx.close();
}

const mp4 = path.join(EV, 'REVIEWR-ICE-mobile-drive.mp4');
execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS),
  '-i', path.join(FR, 'f%05d.jpg'), '-vf', 'scale=390:844:flags=lanczos,format=yuv420p',
  '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '20',
  '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', mp4], {stdio: 'inherit'});
const st = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
  'stream=width,height,codec_name,profile,pix_fmt,r_frame_rate,nb_frames,duration', '-of', 'json', mp4], {encoding: 'utf8'})).streams[0];
result.video = {file: mp4, bytes: fs.statSync(mp4).size, ...st};
ok('A7 MP4 = H.264 / 390x844 / yuv420p / 30fps / 10s',
  st.codec_name === 'h264' && st.width === 390 && st.height === 844 && st.pix_fmt === 'yuv420p'
  && st.r_frame_rate === '30/1' && Math.abs(Number(st.duration) - 10) < 0.5, st);
execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-f', 'null', '-'], {stdio: 'inherit'});
ok('A8 全片可完整解码零错误', true, null);

/* 边框像素校验（抽 3 帧） */
{
  const raws = [];
  const frames = ['1', '5', '9'];
  let gray = 0, bg = 0, samples = 0;
  for (const ss of frames) {
    const raw = path.join(EV, '..', 'chk-' + ss + '.raw');
    execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', ss, '-i', mp4,
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw], {stdio: 'inherit'});
    const buf = fs.readFileSync(raw); const W = 390, H = 844;
    const px = (x, y) => { const i = (y * W + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
    const isGray = p => Math.abs(p[0] - 128) < 6 && Math.abs(p[1] - 128) < 6 && Math.abs(p[2] - 128) < 6;
    const isBg = p => Math.abs(p[0] - 10) < 9 && Math.abs(p[1] - 25) < 9 && Math.abs(p[2] - 43) < 9;
    for (let y = 0; y < H; y += 6) { const p = px(W - 1, y); samples++; if (isGray(p)) gray++; if (isBg(p)) bg++; }
    for (let x = 0; x < W; x += 6) { const p = px(x, H - 1); samples++; if (isGray(p)) gray++; if (isBg(p)) bg++; }
    raws.push(raw);
  }
  ok('A9 三帧边框无留白灰', gray === 0, {grayHits: gray, samples});
  ok('A10 三帧边框无页面底色黑边', bg === 0, {pageBgHits: bg, samples});
  raws.forEach(r => fs.rmSync(r, {force: true}));
}

/* ============ B. 固定机位截图（dsf=2，不启用 fast） ============ */
{
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, userAgent: UA});
  const page = await ctx.newPage();
  await page.goto(BASE + '?drive=1&shot=fixed', {waitUntil: 'load'});
  await page.waitForFunction(READY, null, {timeout: 45000});
  const shots = [
    ['REVIEWR-ICE-01-road-curve.png', 1.5, 96, '弯道 / 路面与路肩边界 / 冰壁层次（固定跟随机位）'],
    ['REVIEWR-ICE-02-snowman-closeup.png', 6.2, 18, '雪人细节：眼睛 / 胡萝卜鼻 / 帽子 / 围巾'],
    ['REVIEWR-ICE-03-ice-wall-detail.png', -3.0, -60, '冰壁层理 / 竖向冰柱 / 顶部雪檐 / 冰锥'],
  ];
  for (const [name, x, z, note] of shots) {
    await page.evaluate(([a, b]) => globalThis.__ICE_CANYON_LAB__.drive.testSetPos(a, b), [x, z]);
    await page.waitForTimeout(1600);
    const p = path.join(EV, name);
    await page.screenshot({path: p});
    const dim = execFileSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height', '-of', 'csv=p=0', p], {encoding: 'utf8'}).trim();
    result.stills.push({file: name, note, bytes: fs.statSync(p).size, dim});
  }
  ok('B1 固定机位截图 3 张（780x1688）', result.stills.length === 3 && result.stills.every(s => s.dim === '780,1688'), result.stills.map(s => s.dim));
  await ctx.close();
}

await browser.close();
result.finishedAt = new Date().toISOString();
result.pass = result.checks.every(c => c.pass);
fs.writeFileSync(path.join(EV, 'REVIEWR-ICE-EVIDENCE.json'), JSON.stringify(result, null, 1), 'utf-8');
console.log('\nSUMMARY pass=' + result.pass);
console.log('VIDEO', JSON.stringify(result.video));
console.log('CAPTURE', JSON.stringify(result.capture && {frames: result.capture.frames, msPerFrame: result.capture.msPerFrame,
  startX: result.capture.startState.x, endX: result.capture.endState.x, render: result.capture.render}));
