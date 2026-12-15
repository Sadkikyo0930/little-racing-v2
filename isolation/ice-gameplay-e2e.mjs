#!/usr/bin/env node
/* 冰雪玩法原型 ICE-GP · 真实 Chromium（本机既有 playwright + chromium-1148，不安装软件）
 * 隔离本地静态服务（仅 127.0.0.1）加载 docs/ice-gameplay-lab/index.html（tier=low，手机视口 390×844）。
 * 验证：真实键盘驾驶/雪球增长、雪人奖励与同圈防刷、冰锥预警 1.6s→命中保留≥62%→0.8s 恢复、
 *       横向避开落空、整圈→分圈阶段循环（晴朗/暴风雪/冰川改道）、性能采样、截图、零外发请求。
 * 用法：node isolation/ice-gameplay-e2e.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVID = path.join(ROOT, 'evidence', 'ice-gameplay');
fs.mkdirSync(EVID, { recursive: true });
const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.glb': 'model/gltf-binary', '.css': 'text/css' };

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        let p = decodeURIComponent(u.pathname);
        if (p === '/') p = '/docs/ice-gameplay-lab/index.html';
        const abs = path.resolve(ROOT, '.' + p);
        if (!abs.startsWith(ROOT)) { res.writeHead(403); res.end('no'); return; }
        if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) { res.writeHead(404); res.end('404'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(abs).pipe(res);
      } catch (e) { res.writeHead(500); res.end(String(e)); }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

const results = [];
function check(name, cond, detail) {
  results.push({ name, pass: !!cond, detail: detail ?? null });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail != null ? ' :: ' + JSON.stringify(detail) : ''));
}

const { srv, port } = await startServer();
const base = `http://127.0.0.1:${port}/docs/ice-gameplay-lab/index.html`;
let browser;
const out = { tool: 'playwright (本机既有) + chromium-1148 (本机既有)', url: base + '?tier=low', startedAt: new Date().toISOString(), checks: results, shots: [], requests: [], errors: [] };
try {
  browser = await chromium.launch({ executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  page.on('pageerror', e => out.errors.push('pageerror: ' + String(e.message || e).slice(0, 400)));
  page.on('console', m => { if (m.type() === 'error') out.errors.push('console.error: ' + m.text().slice(0, 400)); });
  page.on('request', r => out.requests.push(r.url()));
  const loaded = page.goto(base + '?tier=low', { waitUntil: 'load', timeout: 30000 });
  await loaded;
  await page.waitForFunction(() => window.__ICE_GP__ && window.__ICE_GP__.ready === true, null, { timeout: 30000 });

  /* E1 页面/引擎就绪 */
  const info = await page.evaluate(() => {
    const g = window.__ICE_GP__, c = document.getElementById('scene');
    return { info: g.info, canvas: { w: c.width, h: c.height, cw: c.clientWidth, ch: c.clientHeight }, err: g.errors() };
  });
  out.info = info.info;
  check('E1 页面就绪 + 复用冻结 A 区（248.46m，expansionApproved=false）',
    info.info.zone === 'A' && info.info.expansionApproved === false && Math.abs(info.info.trackLength - 248.5) < 1
    && info.info.reusedEngine.includes('ice-v1') && info.info.network === false, { trackLength: info.info.trackLength, tier: info.info.tier });
  check('E2 画布铺满手机视口（非 300×150 默认）与无页面错误',
    info.canvas.cw === 390 && info.canvas.ch === 844 && info.canvas.w > 300 && info.canvas.h > 300 && info.err.length === 0,
    { ...info.canvas, errors: info.err.length });

  /* E3 真实键盘 W 驾驶（页面自身 rAF 循环） */
  await page.evaluate(() => window.__ICE_GP__.reseed());
  const before = await page.evaluate(() => window.__ICE_GP__.state());
  await page.keyboard.down('w');
  await page.waitForTimeout(3200);
  await page.keyboard.up('w');
  await page.waitForTimeout(250);
  const afterW = await page.evaluate(() => window.__ICE_GP__.state());
  check('E3 真实键盘 W 前进：s 增加、v>0、雪球在雪面增长',
    afterW.s > before.s + 2 && afterW.v > 1 && afterW.radius > before.radius, { s0: before.s, s1: afterW.s, v: afterW.v, r0: before.radius, r1: afterW.radius });

  /* E4 雪人奖励 + 同圈重复进入不再奖励（e2e 级防刷） */
  const sm = await page.evaluate(() => {
    const g = window.__ICE_GP__;
    g.setManual(true); g.reseed();
    const a = g.autoRun(4.2, 1 / 30, { lateral: 2.2, cruise: 9 });
    const ev1 = g.events().filter(e => e.type === 'snowman');
    const sc1 = g.state().score;
    // 保持玩法状态不回卷，仅把车复位回雪人前 6 m 再走一遍同一雪人（同圈）
    g.respawn(20);
    g.autoRun(2.2, 1 / 30, { lateral: 2.2, cruise: 6 });
    const ev2 = g.events().filter(e => e.type === 'snowman');
    const st2 = g.state();
    return { ev1, ev2, sc1, score: st2.score, collected: st2.collected, eventsAuto: a.samples.length, state: st2 };
  });
  check('E4 撞雪人发奖一次；同圈再次经过同雪人不重复发（score 不增）',
    sm.ev1.length === 1 && sm.ev1[0].id === 'snowman-a' && sm.sc1 === 1 && sm.ev2.length === 1 && sm.score === 1
    && sm.collected.includes('1:snowman-a'), { ev1: sm.ev1.length, ev2: sm.ev2.length, score: sm.score });

  /* E5 冰锥：预警 1.6s → 命中保留 ≥62% → 0.8s 后恢复；可通行 */
  const icHit = await page.evaluate(() => {
    const g = window.__ICE_GP__;
    g.setManual(true); g.reseed(); g.respawn(78);
    let hitSeen = false, slowEnd = null, maxSlow = 0, slowTicks = 0;
    for (let i = 0; i < 90; i++) {
      g.autoRun(0.1, 1 / 30, { lateral: -1.6, cruise: 10 });
      const st = g.state();
      if (st.slowT > 0) { hitSeen = true; maxSlow = Math.max(maxSlow, st.slowT); slowTicks++; }
      if (hitSeen && st.slowT === 0) { slowEnd = { t: st.t, s: st.s, v: st.v }; break; }
      if (st.s >= 110) break;
    }
    const events = g.events();
    const warn = events.find(e => e.type === 'warn' && e.id === 'slit-1');
    const hit = events.find(e => e.type === 'icicle-hit' && e.id === 'slit-1');
    return { warn, hit, slowEnd, maxSlow, slowTicks, final: g.state() };
  });
  const leadOk = !!(icHit.warn && icHit.hit) && Math.abs(icHit.hit.t - icHit.warn.impactAt) < 0.12;
  check('E5 冰锥：1.6s 预警 → 命中保留 62% 速度（slowT=0.8）且之后恢复、未卡死',
    !!icHit.warn && icHit.warn.lead === 1.6 && !!icHit.hit && icHit.hit.keep >= 0.62 && leadOk
    && icHit.hit.vAfter >= icHit.hit.vBefore * 0.615 && Math.abs(icHit.hit.vAfter / icHit.hit.vBefore - 0.62) < 0.02
    && icHit.maxSlow <= 0.8 + 1e-6 && icHit.maxSlow >= 0.7
    && !!icHit.slowEnd && icHit.slowEnd.s > 97 && icHit.final.v > 2,
    { warnAt: icHit.warn && icHit.warn.impactAt, distAtWarn: icHit.warn && icHit.warn.distAtWarn,
      hitT: icHit.hit && icHit.hit.t, vBefore: icHit.hit && icHit.hit.vBefore, vAfter: icHit.hit && icHit.hit.vAfter,
      maxSlow: icHit.maxSlow, slowEnd: icHit.slowEnd });
  const warnLead = icHit.hit && icHit.warn ? +(icHit.hit.t - (icHit.warn.impactAt - 1.6)).toFixed(2) : null;
  out.warnLead = warnLead;

  /* E6 冰锥：横向避开 → 落空（不命中） */
  const icMiss = await page.evaluate(() => {
    const g = window.__ICE_GP__;
    g.setManual(true); g.reseed(); g.respawn(78);
    g.autoRun(6.5, 1 / 30, { lateral: 2.9, cruise: 10 });
    const events = g.events();
    return { miss: events.find(e => e.type === 'icicle-miss' && e.id === 'slit-1') || null,
      hit: events.find(e => e.type === 'icicle-hit' && e.id === 'slit-1') || null, state: g.state() };
  });
  check('E6 冰锥：横向避开落点 → icicle-miss 且无 hit',
    !!icMiss.miss && !icMiss.hit, { miss: !!icMiss.miss, hit: !!icMiss.hit, s: icMiss.state.s });

  /* E7 整圈 → 分圈阶段循环（晴朗→暴风雪→冰川改道）；冰川道路变化 + 暴风雪横风/雾 */
  const laps = await page.evaluate(() => {
    const g = window.__ICE_GP__;
    g.setManual(true); g.reseed();
    const phasesSeen = [];
    const log = [];
    let phase = g.state().phase;
    for (let i = 0; i < 900 && g.state().lap < 4; i++) {
      g.autoRun(0.25, 1 / 30, { lateral: 0, cruise: 11 });
      const st = g.state();
      if (st.phase !== phase) { phasesSeen.push(st.phase); phase = st.phase; log.push({ lap: st.lap, phase: st.phase, s: st.s }); }
    }
    const st2 = g.state();
    const probes = {
      glacierAt84_lap1: g.probe(84, 1, false).surface.kind,
      glacierAt84_lap3: g.probe(84, 3, false).surface.kind,
      glacierPatch_lap3: g.probe(84, 3, false).surface.glacierPatch,
      glacierGrip_lap3: g.probe(84, 3, false).grip,
      blizzardWind_lap2: g.probe(50, 2, false).windAccel,
      blizzardFogMul_lap2: g.probe(50, 2, false).fogMul,
      normalIceGrip: g.probe(190, 1, false).grip,
    };
    return { phasesSeen, log, state: st2, probes, lapEvents: g.events().filter(e => e.type === 'lap-complete') };
  });
  check('E7 完成整圈并进入下一圈；阶段循环 暴风雪 → 冰川改道',
    laps.state.lap >= 4 && laps.phasesSeen.includes('blizzard') && laps.phasesSeen.includes('glacier')
    && laps.lapEvents.length >= 3 && laps.state.maxLap >= 4,
    { lap: laps.state.lap, phasesSeen: laps.phasesSeen, lapEvents: laps.lapEvents.map(e => ({ lap: e.lap, next: e.nextPhase })) });
  check('E8 冰川改道与暴风雪参数生效（同几何仅表面/环境变化）',
    laps.probes.glacierAt84_lap1 === 'packed' && laps.probes.glacierAt84_lap3 === 'ice' && laps.probes.glacierPatch_lap3 === true
    && laps.probes.glacierGrip_lap3 === 0.34 && laps.probes.blizzardWind_lap2 > 0 && laps.probes.blizzardFogMul_lap2 > 1
    && laps.probes.normalIceGrip === 0.34, laps.probes);

  /* 截图：入口 / 冰锥预警 / 暴风雪 / 冰川改道 */
  await page.evaluate(() => { const g = window.__ICE_GP__; g.setManual(true); g.reseed(); g.pose('entrance'); });
  let shot = path.join(EVID, 'ice-gp-01-entrance-normal.png');
  await page.screenshot({ path: shot });
  out.shots.push({ file: path.relative(ROOT, shot).replace(/\\/g, '/'), bytes: fs.statSync(shot).size });

  // 冰锥预警帧：从 78 起步向 slit-1，检测到 warnings 立刻渲染截图
  await page.evaluate(() => { window.__ICE_GP__.reseed(); window.__ICE_GP__.respawn(78); });
  let warnCaptured = false;
  for (let i = 0; i < 60 && !warnCaptured; i++) {
    const w = await page.evaluate(() => {
      const g = window.__ICE_GP__;
      g.autoRun(0.08, 1 / 30, { lateral: -1.4, cruise: 10 });
      const st = g.state();
      g.step(0.001);
      return { warn: st.warnings, s: st.s };
    });
    if (w.warn.some(x => x.id === 'slit-1')) {
      shot = path.join(EVID, 'ice-gp-02-icicle-warning.png');
      await page.screenshot({ path: shot });
      out.shots.push({ file: path.relative(ROOT, shot).replace(/\\/g, '/'), bytes: fs.statSync(shot).size, warn: w.warn });
      warnCaptured = true;
    }
  }
  check('E9 冰锥预警帧截图捕获（HUD 预警 + 地面预警圈可见帧）', warnCaptured, { warnCaptured });

  // 暴风雪帧（第 2 圈，停在冰拱门前 s=112）
  const stStorm = await page.evaluate(() => {
    const g = window.__ICE_GP__; g.setManual(true); g.reseed();
    for (let i = 0; i < 500 && g.state().lap < 2; i++) g.autoRun(0.25, 1 / 30, { lateral: 0, cruise: 11 });
    g.pose(112); g.step(0.001); return g.state();
  });
  shot = path.join(EVID, 'ice-gp-03-blizzard-lap2.png');
  await page.screenshot({ path: shot });
  out.shots.push({ file: path.relative(ROOT, shot).replace(/\\/g, '/'), bytes: fs.statSync(shot).size, phase: stStorm.phase, lap: stStorm.lap, fogDensity: stStorm.fogDensity });
  check('E12 暴风雪帧：第 2 圈 phase=blizzard、雾密度 ×2.4、横风>0',
    stStorm.phase === 'blizzard' && stStorm.lap >= 2 && stStorm.fogDensity > 0.0015 && stStorm.windAccel > 0,
    { phase: stStorm.phase, lap: stStorm.lap, fogDensity: stStorm.fogDensity, wind: stStorm.windAccel });

  // 冰川改道帧（第 3 圈，停在原 S 弯压实雪→冰川封冻路段 s=84）
  const stGlacier = await page.evaluate(() => {
    const g = window.__ICE_GP__;
    for (let i = 0; i < 500 && g.state().lap < 3; i++) g.autoRun(0.25, 1 / 30, { lateral: 0, cruise: 11 });
    g.pose(84); g.step(0.001); return g.state();
  });
  shot = path.join(EVID, 'ice-gp-04-glacier-lap3.png');
  await page.screenshot({ path: shot });
  out.shots.push({ file: path.relative(ROOT, shot).replace(/\\/g, '/'), bytes: fs.statSync(shot).size, phase: stGlacier.phase, s: stGlacier.s, surface: stGlacier.surface && stGlacier.surface.label });
  check('E13 冰川改道帧：第 3 圈 phase=glacier、s=84 显示冰川封冻',
    stGlacier.phase === 'glacier' && stGlacier.lap >= 3 && stGlacier.surface && stGlacier.surface.glacierPatch === true,
    { phase: stGlacier.phase, lap: stGlacier.lap, s: stGlacier.s, surface: stGlacier.surface && stGlacier.surface.label });

  /* E10 性能采样（低档，SwiftShader 软渲染，不代表手机 GPU） */
  const perf = await page.evaluate(() => {
    const g = window.__ICE_GP__; g.setManual(true); g.reseed(); g.pose('entrance');
    const m = g.measure(30);
    return { ...m, tier: g.info.tier, dpr: g.info.dpr };
  });
  out.perf = perf;
  check('E10 性能采样可读（低档 draw/tri 有限）', perf.frames === 30 && perf.drawCalls > 0 && perf.triangles > 0, perf);

  /* E11 零外发 + 零页面错误 + 页面不写存储 */
  const ext = out.requests.filter(u => !u.startsWith(`http://127.0.0.1:${port}/`) && !u.startsWith('data:') && !u.startsWith('blob:'));
  const errs = await page.evaluate(() => window.__ICE_GP__.errors());
  check('E11 无外发请求、无页面错误', ext.length === 0 && out.errors.length === 0 && errs.length === 0,
    { requests: out.requests.length, external: ext, pageErrors: out.errors.slice(0, 3), inPage: errs.slice(0, 3) });

  out.endedAt = new Date().toISOString();
  out.summary = { pass: results.filter(r => r.pass).length, total: results.length };
  fs.writeFileSync(path.join(EVID, 'ice-gameplay-e2e.json'), JSON.stringify(out, null, 2));
  console.log('SUMMARY', out.summary.pass + '/' + out.summary.total, 'errors', out.errors.length, 'extReq', ext.length);
  if (out.summary.pass !== out.summary.total) process.exitCode = 2;
} catch (e) {
  console.error('E2E_FATAL', e && e.stack || e);
  out.fatal = String(e && e.stack || e).slice(0, 1500);
  fs.writeFileSync(path.join(EVID, 'ice-gameplay-e2e.json'), JSON.stringify(out, null, 2));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  srv.close();
}
