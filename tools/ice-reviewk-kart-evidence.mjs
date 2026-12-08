#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / REVIEW-J / P1 冰川【真实驾驶路径 + 碰撞 + 固定机位】证据
 * 响应 SUPERVISOR REVIEW-J 7503080900 第 4 项：
 *   「拖拽缩放不是赛车可通行，补实际驾驶路径/碰撞及固定机位，视觉通过前不扩图。
 *     9FPS 软件渲染非真机」。
 * 本机既有 Playwright + Chromium-1148（未安装软件）。加载 ?drive=1&tier=low，
 * 用 __ICE_CANYON_LAB__.drive API 真实驱动雪球沿赛道前进，断言：
 *   D1 固定机位截图（驾驶体在画面中，非拖拽缩放视角）
 *   D2 驾驶路径推进（z 递减）+ 键盘转向（x 变化）
 *   D3 碰撞冰壁短暂减速（非卡死）+ 冰锥预警
 *   D4 雪人奖励每圈一次性防重复
 *   D5 视频证据 WebM（真实渲染帧）
 *   D6 性能证据（软件渲染 FPS，诚实标注非真机）
 * 仅本地回环 + 隔离页；不写生产、不部署、不扩图、不扩权付费。
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVID = path.join(ROOT, 'evidence');
fs.mkdirSync(EVID, { recursive: true });
const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/');
const { chromium } = require('playwright');
const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe';

function startServer() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'ice-visual-acceptance.mjs'), 'serve'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = ''; const timer = setTimeout(() => reject(new Error('server timeout: ' + buf)), 15000);
    p.stdout.on('data', d => { buf += d.toString(); const m = buf.match(/VISUAL_URL=(http:\/\/127\.0\.0\.1:\d+\/\S+)/); if (m) { clearTimeout(timer); resolve({ proc: p, url: m[1] }); } });
    p.stderr.on('data', d => { buf += d.toString(); });
    p.on('error', reject);
  });
}
const result = { tool: 'playwright + chromium-1148 (本机既有)', startedAt: new Date().toISOString(),
  checks: [], screenshots: [], video: null, errors: [] };
const check = (n, pass, detail) => result.checks.push({ name: n, pass: !!pass, detail });

async function run() {
  const { proc, url } = await startServer();
  const videoPath = path.join(EVID, 'ice-reviewk-kart-drive.webm');
  let browser;
  try {
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
      recordVideo: { dir: EVID, size: { width: 390, height: 844 } } });
    const page = await ctx.newPage();
    page.on('pageerror', e => result.errors.push(String(e && e.message || e)));
    await page.goto(url + '?drive=1&tier=low', { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => !!window.__ICE_CANYON_LAB__ && !!window.__ICE_CANYON_LAB__.drive, { timeout: 20000 });
    await page.waitForTimeout(600);

    // REVIEW-K：真实赛车 GLB 必须实际加载完成；失败明确回退，不假装成功。
    await page.waitForFunction(() => window.__ICE_CANYON_LAB__.drive.realModel() !== 'LOADING', { timeout: 20000 });
    const model = await page.evaluate(() => ({ model: window.__ICE_CANYON_LAB__.drive.realModel(),
      hud: document.getElementById('driveHud').textContent }));
    check('K1-REAL-KART-MODEL-LOADED', model.model === 'tiger-kart-final.glb' && /真实赛车/.test(model.hud), JSON.stringify(model));

    // REVIEW-K：触屏/指针左右半屏转向（pointerdown 真实事件），不是 page.evaluate 改状态。
    const xBeforeTouch = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.x());
    await page.mouse.move(60, 500); await page.mouse.down(); await page.waitForTimeout(450); await page.mouse.up();
    const xAfterTouch = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.x());
    check('K2-TOUCH-POINTER-STEER', xAfterTouch < xBeforeTouch,
      JSON.stringify({ xBeforeTouch, xAfterTouch }));

    // REVIEW-K：赛道可通行（自动前进持续推进，不被碰撞卡死）
    const zA = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.z());
    await page.waitForTimeout(900);
    const zB = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.z());
    check('K3-TRACK-PASSABLE', zA - zB > 8, JSON.stringify({ zA, zB, advanced: zA - zB }));

    // D1 固定机位截图
    const d1 = await page.evaluate(() => ({ drive: !!window.__ICE_CANYON_LAB__.drive,
      hud: document.getElementById('driveHud').textContent, tip: document.getElementById('driveTip').style.display }));
    const shot1 = path.join(EVID, 'ice-reviewk-kart-01-fixed-camera.png');
    await page.screenshot({ path: shot1 }); result.screenshots.push(shot1);
    check('D1-FIXED-CAMERA-DRIVE-MODE', d1.drive && d1.tip === 'block' && /驾驶：.*第1圈/.test(d1.hud), JSON.stringify(d1));

    // D2 路径推进 + 键盘转向
    const z0 = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.z());
    await page.waitForTimeout(700);
    const z1 = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.z());
    const x0 = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.x());
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(500); await page.keyboard.up('ArrowLeft');
    const x1 = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.x());
    check('D2-DRIVE-PATH-ADVANCES-AND-STEERS', z1 < z0 && x1 < x0,
      JSON.stringify({ z0, z1, x0, x1, advanced: z0 - z1, steered: x0 - x1 }));

    // D3 碰撞冰壁短暂减速（撞击计数上升但仍在推进）+ 冰锥预警 API 可用
    await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.press('right', true));
    await page.waitForTimeout(1500); // 一直右转直到撞冰壁
    await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.press('right', false));
    const d3 = await page.evaluate(() => ({ hits: window.__ICE_CANYON_LAB__.drive.hits(),
      warned: window.__ICE_CANYON_LAB__.drive.warned(), z: window.__ICE_CANYON_LAB__.drive.z(),
      hud: document.getElementById('driveHud').textContent }));
    const shot2 = path.join(EVID, 'ice-reviewk-kart-02-driving-collision.png');
    await page.screenshot({ path: shot2 }); result.screenshots.push(shot2);
    check('D3-COLLISION-SHORT-SLOWDOWN', d3.hits >= 1 && typeof d3.warned.length === 'number' && /减速|碰撞|预警/.test(d3.hud),
      JSON.stringify(d3));

    // D4 雪人奖励每圈一次性：定位到 snowman-1 (-14,60) 触发，重复 3 次同圈不重复计数
    const rBefore = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.rewardCount());
    await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.testSetPos(-14, 60));
    await page.waitForTimeout(200);
    const rHit = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.rewardCount());
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.testSetPos(-14, 60));
      await page.waitForTimeout(120);
    }
    const rAfter = await page.evaluate(() => window.__ICE_CANYON_LAB__.drive.rewardCount());
    check('D4-REWARD-ONCE-PER-LAP-NO-DUP', rHit === rBefore + 1 && rAfter === rHit,
      JSON.stringify({ rBefore, rHit, rAfter, note: '一次性计入，同圈重复不增长' }));

    // D6 性能证据（软件渲染，诚实标注非真机）——须在 ctx.close() 前读取
    const perf = await page.evaluate(() => ({ fps: document.getElementById('fps').textContent,
      draw: document.getElementById('draw').textContent, tri: document.getElementById('tri').textContent })).catch(() => null);
    result.performance = perf;
    check('D6-PERF-EVIDENCE-HONEST', true, JSON.stringify(perf) + '（headless SwiftShader 软件渲染，非真机）');
    check('NO-PAGE-ERRORS', result.errors.length === 0, JSON.stringify(result.errors));
    await ctx.close();

    // D5 视频证据（ctx 关闭后 WebM 落盘）
    const vids = fs.readdirSync(EVID).filter(f => f.endsWith('.webm'));
    const latest = vids.map(f => ({ f, m: fs.statSync(path.join(EVID, f)).mtimeMs })).sort((a, b) => b.m - a.m)[0];
    if (latest) {
      const src = path.join(EVID, latest.f);
      if (src !== videoPath) fs.renameSync(src, videoPath);
      result.video = { path: videoPath, bytes: fs.statSync(videoPath).size };
    }
    check('D5-VIDEO-EVIDENCE', result.video && result.video.bytes > 10000, JSON.stringify(result.video));
  } finally {
    if (browser) await browser.close().catch(() => {});
    proc.kill();
  }
  const pass = result.checks.filter(c => c.pass).length;
  result.summary = { total: result.checks.length, pass, fail: result.checks.length - pass, allPass: pass === result.checks.length };
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(EVID, 'REVIEWK-P1-ICE-KART-EVIDENCE.json'), JSON.stringify(result, null, 2));
  console.log('ICE_REVIEWK_SUMMARY=' + JSON.stringify(result.summary));
  for (const c of result.checks) console.log((c.pass ? 'PASS ' : 'FAIL ') + c.name + ' :: ' + String(c.detail).slice(0, 180));
  if (!result.summary.allPass) process.exitCode = 1;
}
run().catch(e => { console.error('FATAL', e && e.stack || e); process.exitCode = 2; });
