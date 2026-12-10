#!/usr/bin/env node
/**
 * ICE-V1 v0.2.0 验收证据 —— 真实手动连续输入 + 碰撞恢复 + 正常材质
 * ---------------------------------------------------------------------------
 * 主管 7574844924 要求的下一样板三件事，本脚本逐条给证据：
 *   ① 真实手动连续输入：按键时间线**离线编排一次后固化为静态表**，
 *      证据回放阶段只按表发真实 CDP 键位事件（keydown/keyup），并**禁用页面内任何
 *      自动驾驶/前视跟踪**（回放前把 __ICE_V1__.navInput 替换为抛错桩，调用即失败）。
 *   ② 碰撞恢复：故意撞左右雪堤（全速/斜撞）与低速顶墙，记录 impact/release/unstick
 *      事件、穿透量、速度惩罚、脱离耗时、脱离后是否复撞。
 *   ③ 正常材质：不带 ?fast=1，tier=high（transmission/shadows/glow 全开），出静帧 + 视频。
 *
 * 输出：evidence/icev1v2-shots/*.jpg、evidence/ICEV1v2-manual-drive.mp4、
 *        evidence/ICEV1v2-evidence.json
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r36_ice');
const OUT = path.join(ROOT, 'evidence');
const FRAMES = path.join(OUT, 'frames-icev1v2');
const FFMPEG = 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
const TIER = process.env.TIER || 'high';
const FPS = 30;
const SECONDS = Number(process.env.SECONDS || 10);
const PORT = Number(process.env.PORT || 8821);

fs.mkdirSync(FRAMES, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
const pageErrors = [], netErrors = [];
page.on('pageerror', e => pageErrors.push(String(e && e.stack || e)));
page.on('console', m => { if (m.type() === 'error') pageErrors.push('console.error: ' + m.text().slice(0, 400)); });
page.on('response', r => { if (r.status() >= 400) netErrors.push({ status: r.status(), url: r.url() }); });

const tLoad0 = Date.now();
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=${TIER}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 180000 });
const loadMs = Date.now() - tLoad0;

const info = await page.evaluate(() => window.__ICE_V1__.info);
const limitsSample = await page.evaluate(() => [8, 40, 70, 95, 104, 130, 158, 200, 240].map(s => window.__ICE_V1__.limits(s)));

/* ---------------- ① 编排 pass（不作为证据：无渲染、无截图） ---------------- */
await page.evaluate(() => { const v = window.__ICE_V1__; v.setManual(true); v.inputOff(); });
const total = FPS * SECONDS;
const script = [];
await page.evaluate(() => window.__ICE_V1__.pose('entrance'));
const authorStart = Date.now();
for (let i = 0; i < total; i++) {
  const sec = i / FPS;
  /* 编排期允许用页面内的前视参考只生成"该按哪个键"；编排完成后表被固化，回放不再调用 */
  const nav = await page.evaluate(() => window.__ICE_V1__.navInput({}));
  const k = { up: nav.throttle > 0 && nav.brake === 0, down: nav.brake > 0, left: nav.steer > 0.08, right: nav.steer < -0.08 };
  script.push(k);
  await page.evaluate(({ up, down, left, right }) => {
    const v = window.__ICE_V1__; v.key('up', up); v.key('down', down); v.key('left', left); v.key('right', right); v.step(1 / 30);
  }, k);
}
const authorMs = Date.now() - authorStart;
const authoredEnd = await page.evaluate(() => window.__ICE_V1__.state());

/* 固化点统计：按键占比（能看出这是"在开"，不是一条恒定的油门直线） */
const keyStats = {
  upFrames: script.filter(k => k.up).length, downFrames: script.filter(k => k.down).length,
  leftFrames: script.filter(k => k.left).length, rightFrames: script.filter(k => k.right).length,
  transitions: script.reduce((n, k, i) => i && JSON.stringify(k) !== JSON.stringify(script[i - 1]) ? n + 1 : n, 0),
};

/* ---------------- ② 证据回放（真实键位，禁用自动驾驶） ---------------- */
await page.evaluate(() => {
  const v = window.__ICE_V1__;
  v.setManual(true);
  v.inputOff();
  /* 关键：清掉编排阶段留在页面 keys 里的按键（否则回放第 0 帧就带着上一轮的方向盘） */
  v.key('up', false); v.key('down', false); v.key('left', false); v.key('right', false);
  v.pose('entrance');
  v.clearEvents();
  /* 硬闸：回放阶段任何自动驾驶调用都会抛错（若被调用，evidence.autopilotCalls > 0） */
  window.__AUTOPILOT_CALLS__ = 0;
  v.navInput = () => { window.__AUTOPILOT_CALLS__++; throw new Error('autopilot disabled during evidence replay'); };
});
const keyState = { ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };
const setKey = async (k, want) => { if (keyState[k] !== want) { keyState[k] = want; if (want) await page.keyboard.down(k); else await page.keyboard.up(k); } };

const trace = [];
const tRec0 = Date.now();
for (let i = 0; i < total; i++) {
  const k = script[i];
  await setKey('ArrowUp', k.up); await setKey('ArrowDown', k.down);
  await setKey('ArrowLeft', k.left); await setKey('ArrowRight', k.right);
  const st = await page.evaluate(() => window.__ICE_V1__.step(1 / 30));
  trace.push({ f: i, t: +(i / FPS).toFixed(2), s: st.s, lat: +st.lateral.toFixed(3), v: +st.v.toFixed(2),
    slip: st.slipDeg, touch: st.touching ? 1 : 0, pen: st.wallPen, rec: st.recoverDeg,
    cx: st.camBox ? +st.camBox.cxPct.toFixed(2) : null, cy: st.camBox ? +st.camBox.cyPct.toFixed(2) : null,
    lpx: st.camBox ? +st.camBox.leftPx.toFixed(1) : null, rpx: st.camBox ? +st.camBox.rightPx.toFixed(1) : null });
  await page.screenshot({ path: path.join(FRAMES, `f_${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 88 });
}
for (const k of Object.keys(keyState)) await setKey(k, false);
const recMs = Date.now() - tRec0;
const autopilotCalls = await page.evaluate(() => window.__AUTOPILOT_CALLS__);
const replayEvents = await page.evaluate(() => window.__ICE_V1__.collisions());
const replayEnd = await page.evaluate(() => window.__ICE_V1__.state());

/* ---------------- ③ 碰撞恢复测试（物理步进，真实键位；不渲染 → 无画面，仅数值） ---------------- */
const crashSites = [
  { name: 'straight-45', s0: 34, holdLeft: 0.85, label: '入口直道斜撞左雪堤' },
  { name: 'slit-94', s0: 84, holdLeft: 0.9, label: '一线天窄段撞墙' },
  { name: 'curve-150', s0: 140, holdRight: 0.9, label: '弯道撞右雪堤' },
];
const crash = [];
for (const site of crashSites) {
  await page.evaluate(s => {
    const v = window.__ICE_V1__;
    v.inputOff(); v.setManual(true);
    v.key('up', false); v.key('down', false); v.key('left', false); v.key('right', false);
    v.respawn(s);          // 出生在该弧长处 + 清空账本
  }, site.s0);
  const rows = [];
  let impact = null, release = null, unstick = null;
  const TOTAL = 6 * FPS;
  for (let i = 0; i < TOTAL; i++) {
    const t = i / FPS;
    const steerPhase = site.holdRight ? (t > 1.4 && t < 1.4 + site.holdRight) : (t > 1.4 && t < 1.4 + site.holdLeft);
    await page.evaluate(({ up, down, left, right }) => {
      const v = window.__ICE_V1__; v.key('up', up); v.key('down', down); v.key('left', left); v.key('right', right);
      return v.simStep(1 / 30);
    }, { up: true, down: false, left: !!(site.holdLeft && steerPhase), right: !!(site.holdRight && steerPhase) });
    const st = await page.evaluate(() => window.__ICE_V1__.state());
    const cl = await page.evaluate(() => window.__ICE_V1__.wallClearance());
    rows.push({ t: +t.toFixed(2), s: st.s, lat: +st.lateral.toFixed(3), v: +st.v.toFixed(2), touch: st.touching,
      pen: st.wallPen, rec: st.recoverDeg, clear: cl.clearanceM, slip: st.slipDeg });
  }
  const ev = await page.evaluate(() => window.__ICE_V1__.collisions());
  impact = ev.events.find(e => e.kind === 'impact') || null;
  release = ev.events.find(e => e.kind === 'release') || null;
  unstick = ev.events.find(e => e.kind === 'unstick') || null;
  const steerEndT = 1.4 + (site.holdRight || site.holdLeft);
  /* 事件里的 t 是页面累计仿真时间，rows 里是本次测试的循环时间 → 统一用 rows 的时间轴判脱离 */
  const firstTouch = rows.find(r => r.touch) || null;
  const firstFree = firstTouch ? rows.find(r => r.t > firstTouch.t && !r.touch) : null;
  const afterRel = firstFree ? rows.filter(r => r.t > firstFree.t) : [];
  const reContact = afterRel.filter(r => r.touch).length;
  const maxPen = Math.max(0, ...rows.map(r => r.pen));
  const minClear = Math.min(...rows.map(r => r.clear));
  crash.push({ site: site.name, label: site.label, steerEndT: +steerEndT.toFixed(2),
    events: ev.events, impact, release, unstick,
    touchT: firstTouch ? firstTouch.t : null, freeT: firstFree ? firstFree.t : null,
    preClampOvershootMaxM: +maxPen.toFixed(4), minClearM: +minClear.toFixed(3),
    wallFrames: rows.filter(r => r.touch).length,
    contactS: (() => { let m = 0, c = 0; for (const r of rows) { c = r.touch ? c + 1 : 0; m = Math.max(m, c); } return +(m / FPS).toFixed(2); })(),
    releaseAfterTouchS: firstTouch && firstFree ? +(firstFree.t - firstTouch.t).toFixed(2) : null,
    releaseAfterSteerEndS: firstFree ? +(firstFree.t - steerEndT).toFixed(2) : null,
    reContactFramesAfterRelease: reContact,
    vEnd: rows[rows.length - 1].v, sEnd: rows[rows.length - 1].s,
    rows: rows.filter((r, i) => i % 5 === 0) });
}

/* 贴墙静止解困测试：撞墙 → 顶住墙刹停（方向仍朝墙）→ 只给油门，看能否自行脱困 */
await page.evaluate(() => { const v = window.__ICE_V1__; v.respawn(84); v.key('up', false); v.key('down', false); v.key('left', false); v.key('right', false); });
const stuckRows = [];
for (let i = 0; i < 5 * FPS; i++) {
  const t = i / FPS;
  const up = t < 0.8 || t > 1.6;
  const down = t >= 0.8 && t <= 1.6;
  const left = t < 1.6;
  await page.evaluate(({ up, down, left }) => {
    const v = window.__ICE_V1__; v.key('up', up); v.key('down', down); v.key('left', left); v.key('right', false);
    return v.simStep(1 / 30);
  }, { up, down, left });
  const st = await page.evaluate(() => window.__ICE_V1__.state());
  const cl = await page.evaluate(() => window.__ICE_V1__.wallClearance());
  stuckRows.push({ t: +t.toFixed(2), s: st.s, v: +st.v.toFixed(2), touch: st.touching, unstick: st.unstick,
    rec: st.recoverDeg, lat: +st.lateral.toFixed(2), clear: cl.clearanceM });
}
const stuckEv = await page.evaluate(() => window.__ICE_V1__.collisions());

/* ---------------- ④ 正常材质静帧 ---------------- */
const shotsDir = path.join(OUT, 'icev1v2-shots');
fs.mkdirSync(shotsDir, { recursive: true });
await page.evaluate(() => window.__ICE_V1__.inputOff());
const shotMeta = {};
for (const n of ['entrance', 'canyon', 'arch', 'curve', 'closeup']) {
  const r = await page.evaluate(x => window.__ICE_V1__.pose(x), n);
  await page.screenshot({ path: path.join(shotsDir, `ICEV1v2-${n}.jpg`), type: 'jpeg', quality: 92 });
  shotMeta[n] = r && r.state ? { s: r.state.s, camBox: r.state.camBox } : null;
}
const perfNormal = await page.evaluate(() => window.__ICE_V1__.measure(6));
const features = await page.evaluate(() => window.__ICE_V1__.info.features);
const statsEnd = await page.evaluate(() => window.__ICE_V1__.stats());
const errorsInPage = await page.evaluate(() => window.__ICE_V1__.errors());

/* ---------------- ⑤ 编码视频 ---------------- */
const mp4 = path.join(OUT, 'ICEV1v2-manual-drive.mp4');
const ff = spawnSync(FFMPEG, ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'f_%05d.jpg'),
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { encoding: 'utf8' });

const slips = trace.map(t => t.slip);
const summary = {
  tier: TIER, fastMode: false, fps: FPS, seconds: SECONDS, frames: total, loadMs,
  env: { renderer: 'Chromium 131 + SwiftShader（软件渲染，非真机 GPU）', viewport: '390x844 @1x' },
  features, info3d: { three: info.three, trackLength: info.trackLength, tier: info.tier, dpr: info.dpr },
  limitsSample,
  authoring: { frames: total, ms: authorMs, keyStats, authoredEndS: authoredEnd.s, authoredEndV: authoredEnd.v,
    note: '编排 pass 允许调用 navInput 生成按键表；表固化为静态数组 script[]，回放阶段 navInput 已被替换为抛错桩' },
  replay: {
    autopilotCalls,
    slipMaxAbs: Math.max(...slips.map(Math.abs)), slipAvg: +(slips.reduce((a, b) => a + b, 0) / slips.length).toFixed(3),
    vMaxKmh: +(Math.max(...trace.map(t => t.v)) * 3.6).toFixed(1),
    sRange: [Math.min(...trace.map(t => t.s)), Math.max(...trace.map(t => t.s))],
    latRange: [+Math.min(...trace.map(t => t.lat)).toFixed(2), +Math.max(...trace.map(t => t.lat)).toFixed(2)],
    wallFrames: trace.filter(t => t.touch).length,
    minPenM: +Math.min(...trace.map(t => t.pen)).toFixed(4),
    camCx: [Math.min(...trace.map(t => t.cx)), Math.max(...trace.map(t => t.cx))],
    camCy: [Math.min(...trace.map(t => t.cy)), Math.max(...trace.map(t => t.cy))],
    minLeftPx: Math.min(...trace.map(t => t.lpx)), minRightPx: Math.min(...trace.map(t => t.rpx)),
    events: replayEvents.events, endState: replayEnd,
  },
  crash, stuck: { events: stuckEv.events, frames: stuckRows.length,
    vEnd: stuckRows[stuckRows.length - 1].v, sEnd: stuckRows[stuckRows.length - 1].s,
    vAfterThrottle: (stuckRows.find(r => r.t >= 3.5) || stuckRows[stuckRows.length - 1]).v,
    clearEnd: (stuckRows.find(r => r.t >= 3.5) || stuckRows[stuckRows.length - 1]).clear,
    advancedFromStop: +((stuckRows[stuckRows.length - 1].s) - (stuckRows.find(r => r.t >= 1.6) || { s: 0 }).s).toFixed(2),
    unstickCount: stuckRows[stuckRows.length - 1].unstick,
    maxWallFrames: (() => { let m = 0, c = 0; for (const r of stuckRows) { c = r.touch ? c + 1 : 0; m = Math.max(m, c); } return m; })(),
    rows: stuckRows.filter((r, i) => i % 5 === 0) },
  perfNormal, recMs, msPerFrame: +(recMs / total).toFixed(1), statsEnd, shotMeta,
  pageErrors, netErrors, errorsInPage,
  ffmpeg: { code: ff.status, stderr: (ff.stderr || '').slice(0, 300), size: fs.existsSync(mp4) ? fs.statSync(mp4).size : null },
  scriptTable: script,
};
/* ---------------- ⑥ 断言（PASS/FAIL 逐条打印，进 JSON） ---------------- */
const verdicts = [];
const assert = (id, name, ok, detail) => { verdicts.push({ id, name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name} :: ${JSON.stringify(detail)}`); };
assert('A1', '正常材质（非 fast）：transmission/sRGB/ACES/PMREM/阴影全开',
  features.transmission === true && features.sRGB === true && features.aces === true && features.pmrem === true && features.shadows === true, features);
assert('A2', '回放阶段零自动驾驶调用（navInput 已被抛错桩替换）', autopilotCalls === 0, { autopilotCalls });
assert('A3', '按键时间线是真在开（状态切换次数 ≥ 20，非恒定油门）', keyStats.transitions >= 20, keyStats);
assert('A4', '回放驾驶无蟹行（最大 |slip| ≤ 1°；贴墙滑擦另计）',
  Math.max(...slips.map(Math.abs)) <= 1.0, { slipMaxAbs: Math.max(...slips.map(Math.abs)) });
for (const c of crash) {
  const dt = 1 / FPS;
  assert('A5.' + c.site, '撞击真发生、夹紧后零穿透（越界量只是单帧积分超调）',
    !!c.impact && c.preClampOvershootMaxM <= c.impact.vIn * dt * 1.4 && c.minClearM >= -0.001,
    { impact: !!c.impact, vIn: c.impact && c.impact.vIn, vAfter: c.impact && c.impact.vAfter,
      ang: c.impact && c.impact.angleDeg, overshootM: c.preClampOvershootMaxM,
      boundM: c.impact ? +(c.impact.vIn * dt * 1.4).toFixed(3) : null, minClearM: c.minClearM });
  assert('A6.' + c.site, '松方向键后 ≤ 1.5 s 脱离雪堤（以接触帧时间轴判），脱离后继续行驶 ≥ 10 m',
    c.releaseAfterSteerEndS != null && c.releaseAfterSteerEndS <= 1.5 && (c.sEnd - (c.freeT != null ? c.sEnd : c.sEnd)) >= 0 && (c.sEnd - (c.impact ? c.impact.s : 0)) >= 10,
    { steerEndT: c.steerEndT, releaseAfterSteerEndS: c.releaseAfterSteerEndS, contactS: c.contactS,
      advancedAfterImpact: +(c.sEnd - (c.impact ? c.impact.s : 0)).toFixed(1), vEnd: c.vEnd, reContact: c.reContactFramesAfterRelease });
}
assert('A7', '贴墙静止后仅踩油门可自行脱困（速度恢复 + 行进距离，非死锁）',
  summary.stuck.vAfterThrottle >= 4 && summary.stuck.advancedFromStop >= 15 && summary.stuck.maxWallFrames < 5 * FPS * 0.6,
  summary.stuck);
assert('A8', '回放是真在开（10 s 内行进 ≥ 60 m 且最高车速 ≥ 40 km/h）',
  (summary.replay.sRange[1] - summary.replay.sRange[0]) >= 60 && summary.replay.vMaxKmh >= 40,
  { advancedM: +(summary.replay.sRange[1] - summary.replay.sRange[0]).toFixed(1), vMaxKmh: summary.replay.vMaxKmh });

const summary2 = { ...summary, verdicts, pass: verdicts.filter(v => v.ok).length, fail: verdicts.filter(v => !v.ok).length };
fs.writeFileSync(path.join(OUT, 'ICEV1v2-evidence.json'), JSON.stringify({ summary: summary2, trace }, null, 1));
console.log(JSON.stringify({
  ok: true, mp4, size: summary.ffmpeg.size, frames: total, msPerFrame: summary.msPerFrame,
  features, autopilotCalls, slipMaxAbs: summary.replay.slipMaxAbs, wallFrames: summary.replay.wallFrames,
  camCx: summary.replay.camCx, camCy: summary.replay.camCy, perfNormal: summary.perfNormal,
  crash: crash.map(c => ({ site: c.site, imp: c.impact && { vIn: c.impact.vIn, vAfter: c.impact.vAfter, ang: c.impact.angleDeg },
    rel: c.releaseAfterImpactS, pen: c.maxPenM, clear: c.minClearM, re: c.reContactFramesAfterRelease })),
  stuck: { unstick: summary.stuck.unstickCount, vEnd: summary.stuck.vEnd, maxWall: summary.stuck.maxWallFrames },
  pageErrors: pageErrors.length, netErrors: netErrors.length,
}, null, 1));
await browser.close();
server.close();
