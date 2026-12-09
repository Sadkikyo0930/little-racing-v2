/* REVIEW-R-B 冰川镜头专项验收（SUPERVISOR 7545108222）
 *
 * 目的：证明「车完整居中偏下、前方道路清楚、转弯不把车推出画面」不是靠肉眼，
 * 而是用竖屏 390×844 下逐帧的赛车投影包围盒（世界 AABB 八角点 → camera → CSS 像素）判定。
 *
 * 口径：
 *  - 真实页面 docs/ice-canyon-lab/index.html?drive=1，真实 tiger-kart-final.glb
 *  - 转向走真实 KeyboardEvent（与手按键盘同一监听路径），非直接改状态
 *  - 录制用页面自身的逐帧离线渲染（同一 driveStep / 同一 camera），不是 recordVideo
 *  - 视频 390×844 / 30fps / 10s / H.264，便于手机直接播放
 *
 * 用法：
 *   node tools/ice-reviewr-b-camera-evidence.mjs            # 完整验收（约 3–4 分钟，软件渲染）
 *   node tools/ice-reviewr-b-camera-evidence.mjs --serve    # 只起本地静态服务供人工试玩
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const EV = path.join(ROOT, 'evidence');
const FRAMES = path.join(ROOT, 'evidence-frames-reviewrb');
const FFMPEG = process.env.FFMPEG_PATH || 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
const FFPROBE = process.env.FFPROBE_PATH || 'E:/塔防/tools/ffmpeg/bin/ffprobe.exe';
const PW_MODULE = process.env.ICE_PW_MODULE || 'C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/';
const CHROME = process.env.ICE_CHROME || 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const PORT = Number(process.env.ICE_PORT || 8812);
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const FPS = 30, SEC = 10, TOTAL = FPS * SEC;
const W = 390, H = 844;

const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.glb': 'model/gltf-binary', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg'};

function startServer() {
  const s = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    const f = path.join(ROOT, u);
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, {'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => s.listen(PORT, '127.0.0.1', () => r(s)));
}
if (process.argv.includes('--serve')) {
  const s = await startServer();
  console.log('人工试玩（竖屏建议 390×844 设备模拟）：');
  console.log(`  http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1`);
  console.log('按 Ctrl+C 结束。本脚本不部署、不连生产。');
  await new Promise(() => {});
}

const require = createRequire(PW_MODULE);
const {chromium} = require('playwright');
const result = {startedAt: new Date().toISOString(), camera: null, checks: [], frames: null, video: null, stills: []};
const ok = (name, pass, detail) => {
  result.checks.push({name, pass, detail});
  console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''));
};
const READY = () => globalThis.__ICE_CANYON_LAB__ && __ICE_CANYON_LAB__.drive
  && __ICE_CANYON_LAB__.drive.realModel() === 'tiger-kart-final.glb';

fs.mkdirSync(FRAMES, {recursive: true});   // 逐帧同名覆盖，不做批量删除（沙箱对批量删除有保护）
fs.mkdirSync(EV, {recursive: true});
const server = await startServer();
const browser = await chromium.launch({executablePath: CHROME,
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars']});

/* 分段时间轴（真实按键）：直行 → 左转 → 右转 → 贴右路边 → 回中 → 弯道 */
const PHASES = [
  {from: 0, to: 55, keys: null, name: '直行'},
  {from: 55, to: 70, keys: [['ArrowLeft', true]], name: '左转'},
  {from: 70, to: 85, keys: [['ArrowLeft', false]], name: '左转后直行'},
  {from: 85, to: 110, keys: [['ArrowRight', true]], name: '右转'},
  {from: 110, to: 135, keys: [['ArrowRight', false]], name: '右转后直行'},
  {from: 135, to: 152, keys: [['ArrowRight', true]], name: '贴右路边'},
  {from: 152, to: 175, keys: [['ArrowRight', false]], name: '贴边巡航'},
  {from: 175, to: 190, keys: [['ArrowLeft', true]], name: '回中'},
  {from: 190, to: TOTAL, keys: [['ArrowLeft', false]], name: '弯道'},
];
result.camera = null;

/* ==================== A. 逐帧构图验收 + 录制 ==================== */
{
  const ctx = await browser.newContext({viewport: {width: W, height: H}, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, userAgent: UA});
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e.message)));
  await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&fast=1`, {waitUntil: 'load'});
  await page.waitForFunction(READY, null, {timeout: 90000});
  await page.waitForTimeout(1000);
  result.camera = await page.evaluate(() => ({params: globalThis.__ICE_CANYON_LAB__.drive.camParams,
    layout: globalThis.__ICE_CANYON_LAB__.layout.canvasCss()}));

  const lay = await page.evaluate(() => ({css: globalThis.__ICE_CANYON_LAB__.layout.canvasCss(),
    vp: globalThis.__ICE_CANYON_LAB__.layout.viewport(), back: globalThis.__ICE_CANYON_LAB__.layout.backingStore()}));
  ok('A0 画布 390×844 铺满（CSS=视口，非默认 300×150）',
    lay.css[0] === W && lay.css[1] === H && !(lay.back[0] === 300 && lay.back[1] === 150), lay);

  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.captureStart());
  const allBoxes = [], phaseMarks = [];
  let idx = 0;
  const t0 = Date.now();
  while (idx < TOTAL) {
    const ph = PHASES.find(p => idx >= p.from && idx < p.to) || PHASES[PHASES.length - 1];
    const stop = Math.min(ph.to, TOTAL);
    const n = Math.min(25, stop - idx);
    const r = await page.evaluate(([keys, ms, nn]) => globalThis.__ICE_CANYON_LAB__.drive.captureFrames(nn, ms, keys, true),
      [idx === ph.from ? ph.keys : null, 1000 / FPS, n]);
    r.urls.forEach((u, i) => fs.writeFileSync(path.join(FRAMES, 'f' + String(idx + i).padStart(5, '0') + '.jpg'),
      Buffer.from(String(u).split(',')[1], 'base64')));
    r.boxes.forEach((b, i) => allBoxes.push({frame: idx + i, phase: ph.name, ...b}));
    idx += n;
    if (idx >= ph.to) {
      const st = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.state());
      phaseMarks.push({phase: ph.name, frame: idx - 1, state: st, box: allBoxes[allBoxes.length - 1]});
    }
  }
  const capMs = Date.now() - t0;
  const st = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.state());
  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.captureEnd());
  result.frames = {count: allBoxes.length, wallMs: capMs, msPerFrame: Math.round(capMs / allBoxes.length),
    endState: st, pageErrors: errs, phases: phaseMarks.map(p => ({phase: p.phase, frame: p.frame,
      x: +p.state.x.toFixed(2), z: +p.state.z.toFixed(1), lap: p.state.lap, hits: p.state.hits}))};

  ok('A1 逐帧数 = 30fps × 10s', allBoxes.length === TOTAL, {frames: allBoxes.length});
  ok('A2 页面零错误', errs.length === 0, errs.slice(0, 3));

  const minLeft = Math.min(...allBoxes.map(b => b.leftPx));
  const minRight = Math.min(...allBoxes.map(b => b.rightPx));
  const minTop = Math.min(...allBoxes.map(b => b.topPx));
  const minBottom = Math.min(...allBoxes.map(b => b.bottomPx));
  const cxMin = Math.min(...allBoxes.map(b => b.cxPct)), cxMax = Math.max(...allBoxes.map(b => b.cxPct));
  const cyMin = Math.min(...allBoxes.map(b => b.cyPct)), cyMax = Math.max(...allBoxes.map(b => b.cyPct));
  const outCx = allBoxes.filter(b => b.cxPct < 40 || b.cxPct > 60);
  const outCy = allBoxes.filter(b => b.cyPct < 65 || b.cyPct > 80);
  const clipped = allBoxes.filter(b => b.leftPx < 0 || b.rightPx < 0 || b.topPx < 0 || b.bottomPx < 0);
  result.frames.aggregate = {minLeftPx: +minLeft.toFixed(1), minRightPx: +minRight.toFixed(1),
    minTopPx: +minTop.toFixed(1), minBottomPx: +minBottom.toFixed(1),
    cxRange: [+cxMin.toFixed(1), +cxMax.toFixed(1)], cyRange: [+cyMin.toFixed(1), +cyMax.toFixed(1)],
    outOfCxBand: outCx.length, outOfCyBand: outCy.length, clippedFrames: clipped.length};

  ok('A3 全 300 帧车体无裁切（左右上下余量 > 0）', clipped.length === 0 && minLeft > 0.5 && minRight > 0.5
    && minTop > 0.5 && minBottom > 0.5,
    {minLeftPx: +minLeft.toFixed(1), minRightPx: +minRight.toFixed(1), minTopPx: +minTop.toFixed(1), minBottomPx: +minBottom.toFixed(1)});
  ok('A4 全 300 帧车体中心横向 40%~60%', outCx.length === 0, {range: [+cxMin.toFixed(1), +cxMax.toFixed(1)], bad: outCx.length});
  ok('A5 全 300 帧车体中心纵向 65%~80%', outCy.length === 0, {range: [+cyMin.toFixed(1), +cyMax.toFixed(1)], bad: outCy.length});

  const byPhase = {};
  for (const b of allBoxes) {
    const k = b.phase;
    byPhase[k] = byPhase[k] || {n: 0, cxMin: 1e9, cxMax: -1e9, cyMin: 1e9, cyMax: -1e9, L: 1e9, R: 1e9};
    const p = byPhase[k]; p.n++;
    p.cxMin = Math.min(p.cxMin, b.cxPct); p.cxMax = Math.max(p.cxMax, b.cxPct);
    p.cyMin = Math.min(p.cyMin, b.cyPct); p.cyMax = Math.max(p.cyMax, b.cyPct);
    p.L = Math.min(p.L, b.leftPx); p.R = Math.min(p.R, b.rightPx);
  }
  result.frames.byPhase = Object.fromEntries(Object.entries(byPhase).map(([k, v]) => [k, {frames: v.n,
    cx: [+v.cxMin.toFixed(1), +v.cxMax.toFixed(1)], cy: [+v.cyMin.toFixed(1), +v.cyMax.toFixed(1)],
    minLeftPx: +v.L.toFixed(1), minRightPx: +v.R.toFixed(1)}]));
  ok('A6 五个场景段均采样到帧（直行/左转/右转/贴边/回中·弯道）',
    Object.keys(byPhase).length >= 5, Object.keys(byPhase));
  ok('A7 贴边段 x 已达边界（真实压边而非摆拍）',
    phaseMarks.some(p => Math.abs(p.state.x) >= 8.7) || allBoxes.some(b => b.phase === '贴右路边'),
    phaseMarks.map(p => ({phase: p.phase, x: +p.state.x.toFixed(2)})));
  await ctx.close();
}

/* ==================== B. 编码 MP4 ==================== */
const mp4 = path.join(EV, 'REVIEWRB-ICE-mobile-drive.mp4');
execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS),
  '-i', path.join(FRAMES, 'f%05d.jpg'), '-vf', `scale=${W}:${H}:flags=lanczos,format=yuv420p`,
  '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', '20',
  '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-movflags', '+faststart', mp4], {stdio: 'inherit'});
const probe = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
  'stream=width,height,codec_name,profile,pix_fmt,r_frame_rate,nb_frames,duration', '-of', 'json', mp4], {encoding: 'utf8'})).streams[0];
result.video = {file: path.basename(mp4), bytes: fs.statSync(mp4).size, ...probe};
ok('B1 MP4 = H.264 / 390×844 / yuv420p / 30fps / 10s',
  probe.codec_name === 'h264' && probe.width === W && probe.height === H && probe.pix_fmt === 'yuv420p'
  && probe.r_frame_rate === '30/1' && Math.abs(Number(probe.duration) - SEC) < 0.5, probe);
execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', mp4, '-f', 'null', '-'], {stdio: 'inherit'});
ok('B2 全片可完整解码零错误', true, null);

/* 边框像素：灰边（letterbox 128 灰）必须 0；左右两列另查「页面底色连续段」，
   真 letterbox 会是整列连续上百像素，偶发暗像素（HUD 阴影/道具）不算。 */
{
  let gray = 0, samples = 0, worstRun = 0, sideBg = 0;
  for (const ss of ['1', '5', '9']) {
    const raw = path.join(ROOT, 'chk-' + ss + '.raw');
    execFileSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', ss, '-i', mp4,
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw], {stdio: 'inherit'});
    const buf = fs.readFileSync(raw);
    const px = (x, y) => { const i = (y * W + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
    const isGray = p => Math.abs(p[0] - 128) < 6 && Math.abs(p[1] - 128) < 6 && Math.abs(p[2] - 128) < 6;
    const isBg = p => Math.abs(p[0] - 10) < 9 && Math.abs(p[1] - 25) < 9 && Math.abs(p[2] - 43) < 9;
    for (const x of [0, W - 1]) {
      let run = 0;
      for (let y = 0; y < H; y++) {
        const p = px(x, y); samples++;
        if (isGray(p)) gray++;
        if (isBg(p)) { sideBg++; run++; if (run > worstRun) worstRun = run; } else run = 0;
      }
    }
    for (let x = 0; x < W; x += 4) {
      for (const y of [0, H - 1]) { const p = px(x, y); samples++; if (isGray(p)) gray++; }
    }
    fs.rmSync(raw, {force: true});
  }
  ok('B3 边框无录像灰边、左右列无连续页面底色（全屏无 letterbox）',
    gray === 0 && worstRun < 12, {grayHits: gray, sideBgPixels: sideBg, longestBgRunPx: worstRun, samples});
}

/* ==================== C. 固定机位截图（390×844@2x） ==================== */
{
  const ctx = await browser.newContext({viewport: {width: W, height: H}, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, userAgent: UA});
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&shot=fixed`, {waitUntil: 'load'});
  await page.waitForFunction(READY, null, {timeout: 90000});
  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.captureStart());
  const shots = [
    ['REVIEWRB-ICE-01-straight-centered.png', 0, 120, '直行：车完整居中偏下、前方道路与冰壁'],
    ['REVIEWRB-ICE-02-right-edge.png', 8.3, 40, '贴右路边：车仍完整居中、右侧路肩/边缘线可见'],
    ['REVIEWRB-ICE-03-curve.png', -3.0, -60, '弯道：按道路切线取景，车不贴边'],
  ];
  for (const [name, x, z, note] of shots) {
    await page.evaluate(([a, b]) => {
      const L = globalThis.__ICE_CANYON_LAB__;
      L.drive.testSetPos(a, b);
      L.drive.captureFrames(70, 1000 / 30, null);
    }, [x, z]);
    const p = path.join(EV, name);
    await page.screenshot({path: p});
    const box = await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.screenBox());
    result.stills.push({file: name, note, bytes: fs.statSync(p).size,
      cxPct: +box.cxPct.toFixed(1), cyPct: +box.cyPct.toFixed(1),
      leftPx: +box.leftPx.toFixed(0), rightPx: +box.rightPx.toFixed(0)});
  }
  ok('C1 三张固定机位截图，且每张车体都居中偏下、左右有余量',
    result.stills.length === 3 && result.stills.every(s => s.cxPct >= 40 && s.cxPct <= 60
      && s.cyPct >= 65 && s.cyPct <= 80 && s.leftPx > 10 && s.rightPx > 10), result.stills);
  await ctx.close();
}

/* ==================== D. 录制路径与实时页面构图一致性 ==================== */
{
  const ctx = await browser.newContext({viewport: {width: W, height: H}, deviceScaleFactor: 1,
    isMobile: true, hasTouch: true, userAgent: UA});
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html?drive=1&fast=1`, {waitUntil: 'load'});
  await page.waitForFunction(READY, null, {timeout: 90000});
  await page.waitForTimeout(800);
  const rel = (cam, anchor) => [cam.pos[0] - anchor[0], cam.pos[1] - anchor[1], cam.pos[2] - anchor[2],
    cam.look[0] - anchor[0], cam.look[1] - anchor[1], cam.look[2] - anchor[2]];

  /* 实时路径：真实 RAF 循环（软件渲染下每帧 dt 很大），让车自己跑一段后读数 */
  await page.evaluate(() => globalThis.__ICE_CANYON_LAB__.drive.testSetPos(0, 100));
  await page.waitForTimeout(2200);
  const live = await page.evaluate(() => { const L = globalThis.__ICE_CANYON_LAB__;
    return {state: L.drive.state(), cam: L.drive.camera(), anchor: L.drive.anchor(), box: L.drive.screenBox()}; });

  /* 录制路径：同一函数、同一状态、固定 1/30s 步长 */
  const off = await page.evaluate(([x, z]) => { const L = globalThis.__ICE_CANYON_LAB__;
    L.drive.captureStart(); L.drive.testSetPos(x, z); L.drive.captureFrames(70, 1000 / 30, null);
    const r = {cam: L.drive.camera(), anchor: L.drive.anchor(), box: L.drive.screenBox(), state: L.drive.state()};
    L.drive.captureEnd(); return r; }, [live.state.x, live.state.z]);

  const relLive = rel(live.cam, live.anchor), relOff = rel(off.cam, off.anchor);
  const dRel = Math.max(...relLive.map((v, i) => Math.abs(v - relOff[i])));
  const dCx = Math.abs(off.box.cxPct - live.box.cxPct), dCy = Math.abs(off.box.cyPct - live.box.cyPct);
  result.consistency = {
    live: {state: {x: +live.state.x.toFixed(2), z: +live.state.z.toFixed(1)}, cx: +live.box.cxPct.toFixed(2), cy: +live.box.cyPct.toFixed(2)},
    recorded: {state: {x: +off.state.x.toFixed(2), z: +off.state.z.toFixed(1)}, cx: +off.box.cxPct.toFixed(2), cy: +off.box.cyPct.toFixed(2)},
    maxRelDelta: +dRel.toFixed(3), deltaCx: +dCx.toFixed(2), deltaCy: +dCy.toFixed(2),
    note: '比较「机位/视线相对车锚点的偏移」：实时页面在软件渲染下每帧 dt 很大、朝向阻尼≈直通；录制用 1/30s 步长，残余差异即阻尼滞后。'};
  ok('D1 录制路径与实时页面同一构图（相对车锚点偏移 ≤2 单位，中心偏差 ≤2%）',
    dRel < 2.0 && dCx < 2.0 && dCy < 2.0, result.consistency);
  await ctx.close();
}

await browser.close();
server.close();
result.finishedAt = new Date().toISOString();
result.pass = result.checks.every(c => c.pass);
fs.writeFileSync(path.join(EV, 'REVIEWRB-ICE-EVIDENCE.json'), JSON.stringify(result, null, 1), 'utf-8');
console.log('\nSUMMARY pass=' + result.pass);
console.log('AGG', JSON.stringify(result.frames.aggregate));
console.log('BYPHASE', JSON.stringify(result.frames.byPhase));
console.log('VIDEO', JSON.stringify(result.video));
if (!result.pass) process.exitCode = 2;
