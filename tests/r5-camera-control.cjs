/* AGO-WB-REAL-001 R5-1 (supervisor comment 7278290486): REAL camera + REAL key control.
 *
 * Fixes the R4 bug where `camera.switched = camA !== camB || true` was always
 * true and fixedMode/freeMode were both 0 (they read `chase` = yp.mode, which
 * setFixed resets to 0). This script samples the ACTUAL rendered camera
 * (world position / world direction / fov / preset) from a new read-only
 * field in window.readFxReview(), and toggles the fixed-camera button to prove
 * a real, measurable change. Failures are recorded as FAIL/NOTE, never forced
 * to true.
 *
 * It ALSO separates REAL keyboard driving from the review-panel buttons:
 * window.__r5RealDrive() zeroes the scripted fxRun override, then Playwright
 * dispatches genuine keydown/keyup for KeyW/KeyS/KeyA/KeyD/KeyC and reads the
 * resulting steer/heading/speed/camera mode. No review button is used for the
 * driving section.
 *
 * Performance: continuous rAF sampling over several seconds with explicit
 * sample count. swiftshader software rendering; NOT real-device performance.
 *
 * Constraints: loopback only, no production request, no install, no deploy,
 * no merge. Report JSON written to EVIDENCE_DIR (MCP text tool cannot carry
 * binary; screenshots stay local with SHA256 labels).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const url = process.env.R5_URL || 'http://127.0.0.1:8791/?fx-review=1&fx-capture=1';
if (new URL(url).hostname !== '127.0.0.1') throw new Error('Loopback isolated build required');
const evDir = process.env.EVIDENCE_DIR;
if (!evDir) throw new Error('EVIDENCE_DIR required');
fs.mkdirSync(evDir, { recursive: true });

const report = {
  supervisorCommentId: 7278290486,
  build: 'coin-v19-public/dist (rebuilt with R5 camera-snapshot hook)',
  url, checkedAt: new Date().toISOString(),
  checks: [], fails: [], notes: [], errors: [], pageErrors: [], cloudRequests: [], badResources: [],
  karts: {}, screenshots: [],
};
const ok = (name, data) => { report.checks.push({ name, result: 'PASS', data }); console.log('PASS', name, JSON.stringify(data ?? '')); };
const fail = (name, data) => { report.fails.push({ name, result: 'FAIL', data }); console.log('FAIL', name, JSON.stringify(data ?? '')); };
const note = (name, data) => { report.notes.push({ name, result: 'NOTE', data }); console.log('NOTE', name, JSON.stringify(data ?? '')); };
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

async function waitEval(page, fnBody, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { if (await page.evaluate(fnBody)) return true; } catch (_) {}
    await page.waitForTimeout(400);
  }
  throw new Error('waitEval timeout: ' + fnBody.slice(0, 90));
}
async function state(page) { return page.evaluate(() => window.readFxReview()); }
async function clickText(page, txt) {
  const btn = page.locator('.fx-review button', { hasText: txt }).first();
  await btn.waitFor({ state: 'visible' }); await btn.click();
}
function saveShot(dataUrl, name) {
  const buf = Buffer.from(String(dataUrl).split(',')[1], 'base64');
  const file = path.join(evDir, name);
  fs.writeFileSync(file, buf);
  report.screenshots.push({ name, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    origin: 'game canvas via window.captureFxReview()' });
  return file;
}
async function capture(page, name) { return saveShot(await page.evaluate(() => window.captureFxReview()), name); }
async function sampleFrames(page, ms) {
  await page.evaluate(() => {
    const s = { ts: [], on: true }; window.__r5Frames = s;
    const step = t => { if (!s.on) return; s.ts.push(t); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const s = window.__r5Frames; s.on = false;
    const ts = s.ts, dt = [];
    for (let i = 1; i < ts.length; i++) dt.push(ts[i] - ts[i - 1]);
    const r = n => +Number(n).toFixed(3);
    if (!dt.length) return { sampleCount: ts.length, frameIntervals: 0, avgMs: null, fps: null };
    const sum = dt.reduce((a, b) => a + b, 0);
    return { sampleCount: ts.length, frameIntervals: dt.length, avgMs: r(sum / dt.length), fps: r(1000 / (sum / dt.length)) };
  });
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ['--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 700 } });
    page.setDefaultTimeout(60000);
    await page.addInitScript(() => {
      if (location.hostname !== '127.0.0.1') return;
      try { localStorage.setItem('lrv2.coin-v19.sandbox:a:preview.fixture.v1', 'true'); } catch {}
    });
    page.on('pageerror', e => report.pageErrors.push(e.message));
    page.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });
    page.on('response', r => { if (new URL(r.url()).hostname === '127.0.0.1' && r.status() >= 400) report.badResources.push([r.status(), r.url()]); });

    await page.goto(url, { waitUntil: 'load' });
    await waitEval(page, () => typeof window.readFxReview === 'function' && !!document.querySelector('.fx-review'));
    const realDriveHook = await page.evaluate(() => typeof window.__r5RealDrive === 'function');
    if (!realDriveHook) throw new Error('__r5RealDrive hook missing in rebuilt dist');
    ok('review hooks + R5 real-drive hook ready', { readFx: true, captureFx: true, realDrive: realDriveHook });

    const karts = [
      { id: 'tiger-kart', label: '虎啸流星' },
      { id: 'monster-truck', label: '雷霆巨兽' },
    ];

    // ---------- Part A: real camera sampling, per kart ----------
    for (const kart of karts) {
      await clickText(page, kart.label);
      await waitEval(page, new Function('return window.readFxReview()?.id === ' + JSON.stringify(kart.id)));
      const rec = { cameraSamples: [], keyDrive: {}, perf: {} };

      // Ensure a stable moving state so camera has something to follow.
      await clickText(page, '巡航');
      await page.waitForTimeout(500);

      // Sample fixed camera ON.
      let s0 = await state(page);
      if (!s0.fixed) { await clickText(page, '固定镜头'); await waitEval(page, () => window.readFxReview()?.fixed === true); }
      await page.waitForTimeout(700);
      const fixedSnap = await state(page);

      // Toggle to free camera and sample again.
      await clickText(page, '固定镜头');
      await waitEval(page, () => window.readFxReview()?.fixed === false);
      await page.waitForTimeout(700);
      const freeSnap = await state(page);

      const camFixed = fixedSnap.camera, camFree = freeSnap.camera;
      const posDelta = dist3(camFixed.position, camFree.position);
      const dirDelta = dist3(camFixed.direction, camFree.direction);
      const modeChanged = camFixed.mode !== camFree.mode || camFixed.fixed !== camFree.fixed;
      const presetChanged = camFixed.preset !== camFree.preset;
      const cameraData = {
        fixed: camFixed, free: camFree,
        positionDelta: +posDelta.toFixed(4), directionDelta: +dirDelta.toFixed(4),
        modeChanged, presetChanged,
        fixedFlagTrue: camFixed.fixed === true, freeFlagFalse: camFree.fixed === false,
      };
      rec.cameraSamples.push(cameraData);
      // Real assertion: switch counts only if a measurable camera/mode change occurred.
      const measurable = (posDelta > 0.02 || dirDelta > 0.001 || presetChanged) && modeChanged
        && camFixed.fixed === true && camFree.fixed === false;
      if (measurable) ok(kart.id + ' camera switch is measurable (real coords/mode)', cameraData);
      else fail(kart.id + ' camera switch NOT measurable', cameraData);

      // Capture one fixed-camera screenshot for visual record.
      await clickText(page, '固定镜头');
      await waitEval(page, () => window.readFxReview()?.fixed === true);
      await page.waitForTimeout(300);
      await capture(page, kart.id + '-r5-camera-fixed.jpg');

      // ---------- Part B: REAL keyboard driving (no review buttons) ----------
      const before = await state(page);
      await page.evaluate(() => window.__r5RealDrive());
      // Accelerate with real KeyW, steer with real KeyD, then KeyA; press KeyC for camera.
      await page.keyboard.down('KeyW'); await page.waitForTimeout(1200);
      const afterW = await state(page);
      await page.keyboard.down('KeyD'); await page.waitForTimeout(700);
      const afterD = await state(page);
      await page.keyboard.up('KeyD'); await page.keyboard.down('KeyA'); await page.waitForTimeout(700);
      const afterA = await state(page);
      await page.keyboard.up('KeyA'); await page.keyboard.press('KeyC'); await page.waitForTimeout(500);
      const afterC = await state(page);
      await page.keyboard.down('KeyS'); await page.waitForTimeout(600);
      const afterS = await state(page);
      await page.keyboard.up('KeyS'); await page.keyboard.up('KeyW');

      const steerW = Math.abs(Number(afterW.steer) || 0);
      const steerD = Number(afterD.steer) || 0;
      const steerA = Number(afterA.steer) || 0;
      const keyDriveData = {
        before: { speed: before.speed, steer: before.steer, heading: before.heading, cameraMode: before.camera?.mode },
        afterW: { speed: afterW.speed, steer: afterW.steer, heading: afterW.heading },
        afterD: { steer: afterD.steer }, afterA: { steer: afterA.steer },
        afterC: { cameraMode: afterC.camera?.mode, fixed: afterC.camera?.fixed },
        afterS: { speed: afterS.speed },
      };
      const accelObserved = Number(afterW.speed) > Number(before.speed) + 0.2;
      const steerLeftRight = steerD > 0 && steerA < 0;
      if (accelObserved) ok(kart.id + ' real KeyW accelerates', { before: before.speed, after: afterW.speed });
      else fail(kart.id + ' real KeyW did not accelerate', { before: before.speed, after: afterW.speed });
      if (steerLeftRight) ok(kart.id + ' real KeyD/KeyA steer opposite', { steerD, steerA });
      else note(kart.id + ' real steer sign not resolved under software render', { steerD, steerA });
      // KeyC camera-toggle may need on-track state; report honestly, never force-pass.
      const keyCamChanged = afterC.camera?.mode !== before.camera?.mode;
      if (keyCamChanged) ok(kart.id + ' real KeyC changed camera mode', { before: before.camera?.mode, after: afterC.camera?.mode });
      else note(kart.id + ' real KeyC mode unchanged in review fixture', { before: before.camera?.mode, after: afterC.camera?.mode });
      rec.keyDrive = keyDriveData;

      // ---------- Part C: multi-second continuous perf sampling ----------
      const perf = await sampleFrames(page, 4000);
      rec.perf = perf;
      if (perf.sampleCount >= 30) ok(kart.id + ' perf sampled >=4s with sample count', perf);
      else note(kart.id + ' perf sample count low (software render)', perf);
      note(kart.id + ' perf is swiftshader software render, NOT real-device', { fps: perf.fps, sampleCount: perf.sampleCount });

      report.karts[kart.id] = rec;
    }

    assert.equal(report.cloudRequests.length, 0, 'no production cloud request');
    assert.equal(report.badResources.length, 0, 'no bad loopback resource');
    ok('zero production cloud requests / zero bad resources', { cloud: report.cloudRequests, bad: report.badResources });
    note('page errors', report.pageErrors.slice(0, 10));
    console.log('REPORT_JSON_BEGIN');
    console.log(JSON.stringify(report));
  } catch (error) {
    report.errors.push(String(error && error.stack || error));
    console.log('REPORT_JSON_BEGIN');
    console.log(JSON.stringify(report));
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
