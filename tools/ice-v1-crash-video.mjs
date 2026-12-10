#!/usr/bin/env node
/**
 * ICE-V1 v0.2.0 —— 撞墙 → 恢复 的画面证据（5 s / 30 fps / 正常材质）
 * 输入：真实 CDP 键位（↑ 全速 → ← 持续 0.85 s 撞左雪堤 → 松开 → 继续 ↑）。
 * 输出：evidence/frames-icev1v2-crash/*.jpg、evidence/ICEV1v2-crash-recovery.mp4、
 *       evidence/ICEV1v2-crash-shots/*.jpg、evidence/ICEV1v2-crash.json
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
const FRAMES = path.join(OUT, 'frames-icev1v2-crash');
const SHOTS = path.join(OUT, 'icev1v2-crash-shots');
const FFMPEG = 'E:/塔防/tools/ffmpeg/bin/ffmpeg.exe';
const FPS = 30, SECONDS = 5, PORT = 8822;
fs.mkdirSync(FRAMES, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e && e.stack || e).slice(0, 300)));
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-v1/index.html?tier=high`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ICE_V1__ && window.__ICE_V1__.ready === true, null, { timeout: 180000 });
await page.evaluate(() => {
  const v = window.__ICE_V1__;
  v.setManual(true); v.inputOff();
  v.key('up', false); v.key('down', false); v.key('left', false); v.key('right', false);
  v.respawn(30);
});
const ks = { ArrowUp: false, ArrowLeft: false, ArrowRight: false };
const setKey = async (k, want) => { if (ks[k] !== want) { ks[k] = want; if (want) await page.keyboard.down(k); else await page.keyboard.up(k); } };
const total = FPS * SECONDS;
const trace = [];
let impactFrame = null, releaseFrame = null;
for (let i = 0; i < total; i++) {
  const t = i / FPS;
  const steer = t >= 1.4 && t < 2.25;
  await setKey('ArrowUp', true); await setKey('ArrowLeft', steer);
  const st = await page.evaluate(() => window.__ICE_V1__.step(1 / 30));
  if (st.touching && impactFrame == null) impactFrame = i;
  if (impactFrame != null && releaseFrame == null && !st.touching) releaseFrame = i;
  trace.push({ f: i, t: +t.toFixed(2), s: st.s, lat: +st.lateral.toFixed(2), v: +st.v.toFixed(2),
    touch: st.touching, rec: st.recoverDeg, slip: st.slipDeg, hp: st.hits });
  await page.screenshot({ path: path.join(FRAMES, `f_${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 88 });
}
await setKey('ArrowUp', false); await setKey('ArrowLeft', false);
const collisions = await page.evaluate(() => window.__ICE_V1__.collisions());
const mp4 = path.join(OUT, 'ICEV1v2-crash-recovery.mp4');
const ff = spawnSync(FFMPEG, ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'f_%05d.jpg'),
  '-vf', 'scale=390:844:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
/* 冲击瞬间与恢复后的静帧 */
for (const [name, idx] of [['impact', impactFrame], ['recovered', releaseFrame != null ? Math.min(total - 1, releaseFrame + 20) : total - 1]]) {
  if (idx == null) continue;
  fs.copyFileSync(path.join(FRAMES, `f_${String(idx).padStart(5, '0')}.jpg`), path.join(SHOTS, `ICEV1v2-crash-${name}.jpg`));
}
const rec = trace.find(r => r.f === releaseFrame);
const recAfter = trace.find(r => r.f === (releaseFrame != null ? Math.min(total - 1, releaseFrame + 20) : total - 1));
const res = { fps: FPS, seconds: SECONDS, frames: total, impactFrame, releaseFrame,
  impactT: impactFrame != null ? +(impactFrame / FPS).toFixed(2) : null,
  releaseT: releaseFrame != null ? +(releaseFrame / FPS).toFixed(2) : null,
  contactS: impactFrame != null && releaseFrame != null ? +((releaseFrame - impactFrame) / FPS).toFixed(2) : null,
  minVAfterImpact: Math.min(...trace.filter(r => impactFrame != null && r.f >= impactFrame).map(r => r.v)),
  vAtRecover: recAfter ? recAfter.v : null, sEnd: trace[trace.length - 1].s,
  collisions, errors: errs,
  ffmpeg: { code: ff.status, stderr: (ff.stderr || '').slice(0, 200), size: fs.existsSync(mp4) ? fs.statSync(mp4).size : null },
  trace: trace.filter((r, i) => i % 5 === 0) };
fs.writeFileSync(path.join(OUT, 'ICEV1v2-crash.json'), JSON.stringify(res, null, 1));
console.log(JSON.stringify({ ok: errs.length === 0, mp4, size: res.ffmpeg.size, impactT: res.impactT, releaseT: res.releaseT,
  contactS: res.contactS, minV: res.minVAfterImpact, vAtRecover: res.vAtRecover, sEnd: res.sEnd, events: collisions.events, errors: errs }, null, 1));
await browser.close(); server.close();
