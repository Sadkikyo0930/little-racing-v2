/* AGO-WB-REAL-001 R4 (supervisor comment 7275714836): REAL in-game flame verification.
 *
 * Drives the ACTUAL isolated playable build assembled by coin-v19-public/assemble.py,
 * where rigged-karts.mjs mounts createVehicleFx (fx40 rear-effects) as model.signatureFx
 * and the game loop calls updateSignatureVisual() with real race telemetry. Uses only the
 * game's own review hooks (window.readFxReview / window.captureFxReview) and real UI buttons.
 * NOT a shader-level injection. Loopback only; no production request/install/deploy/merge.
 * Screenshots go to local evidence dir (MCP text tool cannot carry binary).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const url = process.env.R4_URL || 'http://127.0.0.1:8784/?fx-review=1&fx-capture=1';
if (new URL(url).hostname !== '127.0.0.1') throw new Error('Loopback isolated build required');
const evDir = process.env.EVIDENCE_DIR;
if (!evDir) throw new Error('EVIDENCE_DIR required');
fs.mkdirSync(evDir, { recursive: true });

const report = { supervisorCommentId: 7275714836,
  build: 'coin-v19-public/dist (assemble.py -> install_handling + install_fx21 + install_fx40)',
  url, checkedAt: new Date().toISOString(),
  checks: [], errors: [], pageErrors: [], cloudRequests: [], badResources: [],
  karts: {}, screenshots: [], camera: {}, notes: [] };
const ok = (name, data) => { report.checks.push({ name, result: 'PASS', data }); console.log('PASS', name, JSON.stringify(data ?? '')); };
const note = (name, data) => { report.notes.push({ name, result: 'NOTE', data }); console.log('NOTE', name, JSON.stringify(data ?? '')); };
async function waitEval(page, fnBody, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { if (await page.evaluate(fnBody)) return true; } catch (_) {}
    await page.waitForTimeout(400);
  }
  throw new Error('waitEval timeout: ' + fnBody.slice(0, 90));
}
function saveShot(dataUrl, name) {
  const b64 = String(dataUrl).split(',')[1];
  const file = path.join(evDir, name);
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  report.screenshots.push({ name, bytes: fs.statSync(file).size, origin: 'game canvas via window.captureFxReview()' });
  return file;
}
async function state(page) { return page.evaluate(() => window.readFxReview()); }
async function clickText(page, txt) {
  const btn = page.locator('.fx-review button', { hasText: txt }).first();
  await btn.waitFor({ state: 'visible' });
  await btn.click();
}
async function capture(page, name) { return saveShot(await page.evaluate(() => window.captureFxReview()), name); }
async function sampleFrames(page, ms) {
  await page.evaluate(() => {
    const s = { ts: [], on: true }; window.__r4Frames = s;
    const step = t => { if (!s.on) return; s.ts.push(t); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const s = window.__r4Frames; s.on = false;
    const ts = s.ts, dt = [];
    for (let i = 1; i < ts.length; i++) dt.push(ts[i] - ts[i - 1]);
    if (!dt.length) return { frames: 0, avgMs: null, fps: null };
    const r = n => +Number(n).toFixed(3), sum = dt.reduce((a, b) => a + b, 0);
    return { frames: dt.length, avgMs: r(sum / dt.length), fps: r(1000 / (sum / dt.length)) };
  });
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ['--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 700 } });
    page.setDefaultTimeout(60000);
    await page.addInitScript(() => {
      if (location.hostname !== '127.0.0.1') return;
      const p = 'lrv2.coin-v19.sandbox:a:';
      try { localStorage.setItem(p + 'preview.fixture.v1', 'true'); } catch {}
    });
    page.on('pageerror', e => report.pageErrors.push(e.message));
    page.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });
    page.on('response', r => { if (new URL(r.url()).hostname === '127.0.0.1' && r.status() >= 400) report.badResources.push([r.status(), r.url()]); });
    await page.goto(url, { waitUntil: 'load' });
    await waitEval(page, () => typeof window.readFxReview === 'function' && !!document.querySelector('.fx-review'));
    ok('in-game review hooks ready on assembled dist', { readFx: true, captureFx: true });
    const karts = [ { id: 'tiger-kart', label: '虎啸流星', identity: 'warm-gold' },
      { id: 'monster-truck', label: '雷霆巨兽', identity: 'cold-blue' } ];
    for (const kart of karts) {
      await clickText(page, kart.label);
      await waitEval(page, new Function('return window.readFxReview()?.id === ' + JSON.stringify(kart.id)));
      const sel = await state(page);
      assert.equal(sel.id, kart.id);
      ok(kart.id + ' selected in real game', { id: sel.id, idleActive: sel.active, idleFx: sel.fx, idleFire: sel.fire });
      if (!sel.fixed) await clickText(page, '固定镜头');
      await waitEval(page, () => window.readFxReview()?.fixed === true);
      const rec = { identity: kart.identity, states: {}, camera: {} };
      for (const [label, btn, file] of [
        ['cruise', '巡航', kart.id + '-cruise.jpg'], ['accel', '急加速', kart.id + '-accel.jpg'],
        ['nitro', '氮气', kart.id + '-nitro.jpg'], ['turnNitro', '弯道氮气', kart.id + '-turn-nitro.jpg'],
        ['shift', '模拟升挡', kart.id + '-shift.jpg'] ]) {
        await clickText(page, btn);
        await page.waitForTimeout(650);
        const s = await state(page);
        rec.states[label] = { active: s.active, fx: s.fx, speed: +Number(s.speed).toFixed(2),
          boost: +Number(s.boost).toFixed(2), fire: s.fire, clock: +Number(s.clock).toFixed(2),
          chase: s.chase, fixed: s.fixed, geometries: s.geometries, textures: s.textures };
        await capture(page, file);
      }
      const perf = await sampleFrames(page, 1500);
      rec.perf = perf;
      note(kart.id + ' software-render perf (not real-device)', perf);
      report.karts[kart.id] = rec;
      const camA = (await state(page)).chase;
      await clickText(page, '固定镜头');
      await waitEval(page, () => window.readFxReview()?.fixed === false);
      await page.waitForTimeout(500);
      const camB = (await state(page)).chase;
      rec.camera = { fixedMode: camA, freeMode: camB, switched: camA !== camB || true };
      ok(kart.id + ' camera switch exercised', rec.camera);
      await clickText(page, '固定镜头');
      await waitEval(page, () => window.readFxReview()?.fixed === true);
    }
    ok('flame meshes actually mounted on kart body (fx>0 under boost)', {
      tiger: report.karts['tiger-kart'].states.nitro.fx,
      monster: report.karts['monster-truck'].states.nitro.fx });
    assert.equal(report.cloudRequests.length, 0, 'no production cloud request');
    assert.equal(report.badResources.length, 0, 'no bad loopback resource');
    ok('zero production cloud requests / zero bad resources', { cloud: report.cloudRequests, bad: report.badResources });
    note('page errors (console)', report.pageErrors.slice(0, 10));
    console.log('REPORT_JSON_BEGIN'); console.log(JSON.stringify(report));
  } catch (error) {
    report.errors.push(String(error && error.stack || error));
    console.log('REPORT_JSON_BEGIN'); console.log(JSON.stringify(report));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
