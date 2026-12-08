#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / REVIEW-I / P1 — 冰川小段【真实浏览器 WebGL 证据】
 * 使用本机既有 Playwright + 本机既有 Chromium（不安装任何软件），对隔离本地服务页面：
 *   1) 真实 WebGL2 上下文与 Three.js 渲染（非静态契约断言）；
 *   2) 实际渲染截图（PNG）与短视频（WebM）；
 *   3) 可通行/视角平移/缩放交互链路（拖拽/滚轮后画面确实改变、无异常）；
 *   4) 性能证据（FPS / draw calls / triangles，移动端 low 分档）。
 * 仅 127.0.0.1 本地隔离，不部署、不写生产数据、不改 main。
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
    const p = spawn(process.execPath, [path.join(ROOT, 'tools', 'ice-visual-acceptance.mjs'), 'serve'], { cwd: ROOT, stdio: ['ignore','pipe','pipe'] });
    let buf = '';
    const timer = setTimeout(() => reject(new Error('server start timeout: ' + buf)), 15000);
    p.stdout.on('data', d => {
      buf += d.toString();
      const m = buf.match(/VISUAL_URL=(http:\/\/127\.0\.0\.1:\d+\/\S+)/);
      if (m) { clearTimeout(timer); resolve({ proc: p, url: m[1] }); }
    });
    p.stderr.on('data', d => { buf += d.toString(); });
    p.on('error', reject);
  });
}

async function run() {
  const { proc, url } = await startServer();
  const recordVideo = path.join(EVID, 'ice-canyon-low.webm');
  let browser;
  const evidence = {
    tool: 'playwright (本机既有) + chromium-1148 (本机既有)',
    executable: CHROME, pageUrl: url + '?tier=low', tierRequested: 'low',
    startedAt: new Date().toISOString(),
    webgl: null, render: null, interaction: null, performance: null,
    screenshots: [], video: null, errors: [],
  };
  try {
    browser = await chromium.launch({
      executablePath: CHROME, headless: true,
      args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
    });
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
      isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      recordVideo: { dir: EVID, size: { width: 390, height: 844 } },
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => evidence.errors.push(String(e && e.message || e)));
    page.on('console', m => { if (m.type() === 'error') evidence.errors.push('console: ' + m.text()); });
    await page.goto(url + '?tier=low', { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => !!globalThis.__ICE_CANYON_LAB__, { timeout: 20000 });
    await page.waitForTimeout(2200);

    evidence.webgl = await page.evaluate(() => {
      const c = document.getElementById('scene');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      const lab = globalThis.__ICE_CANYON_LAB__;
      return {
        context: gl ? (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl1') : null,
        canvasPixels: [c.width, c.height],
        errorOverlay: getComputedStyle(document.getElementById('err')).display,
        labTier: lab.tier, budget: lab.budget, features: lab.features,
        isolated: lab.isolated, deployed: lab.deployed, productionDataTouched: lab.productionDataTouched,
        vendor: gl ? gl.getParameter(gl.VERSION) : null,
        renderer: gl ? gl.getParameter(gl.RENDERER) : null,
      };
    });

    const readHud = () => page.evaluate(() => ({
      fps: document.getElementById('fps').textContent,
      draw: document.getElementById('draw').textContent,
      tri: document.getElementById('tri').textContent,
      tier: document.getElementById('tier').textContent,
    }));
    evidence.performance = await readHud();

    const shot1 = path.join(EVID, 'ice-canyon-low-01.png');
    await page.screenshot({ path: shot1 });
    evidence.screenshots.push(shot1);

    // 真实交互：拖拽视角 → 画面应变化；滚轮缩放 → 画面应变化；均不得出现 pageerror。
    await page.mouse.move(195, 420); await page.mouse.down();
    await page.mouse.move(280, 380, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(400);
    const shot2 = path.join(EVID, 'ice-canyon-low-02-drag.png');
    await page.screenshot({ path: shot2 });
    evidence.screenshots.push(shot2);

    await page.mouse.move(195, 420); await page.mouse.wheel(0, 420);
    await page.waitForTimeout(400);
    const shot3 = path.join(EVID, 'ice-canyon-low-03-zoom.png');
    await page.screenshot({ path: shot3 });
    evidence.screenshots.push(shot3);

    const b1 = fs.readFileSync(shot1), b2 = fs.readFileSync(shot2), b3 = fs.readFileSync(shot3);
    evidence.interaction = {
      dragChangedFrame: !b1.equals(b2),
      zoomChangedFrame: !b2.equals(b3),
      screenshotBytes: [b1.length, b2.length, b3.length],
      pageErrors: evidence.errors.length,
    };
    evidence.performanceAfter = await readHud();

    await ctx.close();
    const vids = fs.readdirSync(EVID).filter(f => f.endsWith('.webm'));
    if (vids.length) {
      const src = path.join(EVID, vids[vids.length - 1]);
      if (src !== recordVideo) fs.renameSync(src, recordVideo);
      evidence.video = recordVideo;
    } else evidence.video = null;
  } catch (e) {
    evidence.errors.push('FATAL: ' + String(e && e.stack || e));
  } finally {
    if (browser) await browser.close().catch(() => {});
    proc.kill();
    evidence.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(EVID, 'ice-browser-evidence.json'), JSON.stringify(evidence, null, 2));
    console.log(JSON.stringify({
      webglContext: evidence.webgl && evidence.webgl.context,
      renderer: evidence.webgl && evidence.webgl.renderer,
      tier: evidence.webgl && evidence.webgl.labTier,
      performance: evidence.performance,
      interaction: evidence.interaction,
      screenshots: evidence.screenshots,
      video: evidence.video,
      errors: evidence.errors,
    }, null, 2));
    if (evidence.errors.length) process.exitCode = 1;
  }
}
run();
