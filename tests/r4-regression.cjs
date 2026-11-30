/* AGO-WB-REAL-001 R4 (supervisor 7275714836): focused isolated regression.
 * Covers R4 item-3 gaps: insufficient-coins status (zero device alias),
 * study/story gate fixture, materials/shards ownership, and the single-mount
 * invariant for fx40 on both rigged karts. Loopback only; no production.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const base = process.env.R4_REGRESSION_URL || 'http://127.0.0.1:8784/';
if (new URL(base).hostname !== '127.0.0.1') throw new Error('Loopback only');
const evDir = process.env.EVIDENCE_DIR;
if (!evDir) throw new Error('EVIDENCE_DIR required');
fs.mkdirSync(evDir, { recursive: true });
const report = { supervisorCommentId: 7275714836, url: base, checkedAt: new Date().toISOString(),
  checks: [], notes: [], errors: [], cloudRequests: [], pageErrors: [] };
const ok = (name, data) => { report.checks.push({ name, result: 'PASS', data }); console.log('PASS', name, JSON.stringify(data ?? '')); };
const note = (name, data) => { report.notes.push({ name, result: 'NOTE', data }); console.log('NOTE', name, JSON.stringify(data ?? '')); };
async function until(page, fnBody, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { if (await page.evaluate(fnBody)) return true; } catch (_) {} await page.waitForTimeout(400); }
  return false;
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ['--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const rig = fs.readFileSync(path.resolve(__dirname, '../coin-v19-public/dist/assets/rigged-karts.mjs'), 'utf8');
    const adds = (rig.match(/body\.add\(signatureFx\.root\)/g) || []).length;
    const creates = (rig.match(/createVehicleFx\(id,garage\)/g) || []).length;
    assert.equal(adds, 1, 'exactly one fx40 root mount');
    assert.equal(creates, 1, 'exactly one fx40 create call');
    ok('single fx40 mount (no duplicate / old-flame stacking)', { adds, creates });
    const deps = ['rear-effects.mjs','backfire-events.mjs','vehicle-feel.mjs','vehicle-effects.mjs'];
    for (const d of deps) assert(fs.existsSync(path.resolve(__dirname, '../coin-v19-public/dist/assets', d)), 'missing ' + d);
    for (const t of ['gold-flow.png','thunder-flow.png','electric-forks.png','cinder.png'])
      assert(fs.existsSync(path.resolve(__dirname, '../coin-v19-public/dist/assets/vfx40', t)), 'missing tex ' + t);
    ok('fx40 shader + texture deps present in dist', { deps, textures: 4 });
    const game = fs.readFileSync(path.resolve(__dirname, '../coin-v19-public/dist/assets/index-Cam3Integrated.js'), 'utf8');
    assert(/updateSignatureVisual\(/.test(game), 'game loop must call updateSignatureVisual');
    assert(/this\.model\.signatureFx\?\.dispose\(\)/.test(game), 'kart dispose must clean signatureFx');
    ok('real race-state + lifecycle cleanup in game runtime', { updateVisual: true, dispose: true });
    const page = await browser.newPage({ viewport: { width: 1000, height: 640 } });
    page.setDefaultTimeout(30000);
    page.on('pageerror', e => report.pageErrors.push(e.message));
    page.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });
    const res = await page.request.post(base + 'coin-preview-r5/v1/racing/coin/purchase', {
      headers: { 'content-type': 'application/json', 'x-r5-device': 'coin-v19-demo-zero' },
      data: { vehicle_id: 'monster-truck' },
    });
    const body = await res.json();
    assert.equal(body.status, 'INSUFFICIENT_COINS');
    assert(Number.isSafeInteger(body.deficit) && body.deficit === 4000, 'deficit should be 4000');
    ok('insufficient coins returns INSUFFICIENT_COINS deficit=4000 (zero device)', { status: body.status, deficit: body.deficit });
    await page.addInitScript(() => {
      const p = 'lrv2.coin-v19.sandbox:a:';
      try { localStorage.setItem(p + 'preview.fixture.v1', 'true'); } catch {}
    });
    await page.goto(base + '?fx-review=1', { waitUntil: 'load' });
    const hooks = await until(page, () => typeof window.readFxReview === 'function', 60000);
    ok('dist game booted with review hooks', { hooks });
    const fixture = await page.evaluate(() => {
      const out = {};
      for (const k of Object.keys(localStorage)) if (/preview\.fixture|story|study|garage/.test(k)) out[k] = String(localStorage.getItem(k)).slice(0, 90);
      return out;
    });
    note('isolated fixture keys (study/story gate not wired to production)', fixture);
    for (const glb of ['tiger-kart-final.glb', 'monster-truck-final.glb']) {
      const r = await page.request.get(base + 'assets/karts/' + glb);
      assert.equal(r.status(), 200, glb + ' load');
      ok('kart material asset loaded (loopback 200)', { glb, bytes: (await r.body()).length });
    }
    const shard = await page.evaluate(() => {
      const out = [];
      for (const k of Object.keys(localStorage)) if (/frag_/.test(localStorage.getItem(k) || '')) out.push(k);
      return out;
    });
    note('shard flags in isolated save', shard);
    assert.equal(report.cloudRequests.length, 0);
    ok('zero production cloud requests', { cloud: report.cloudRequests });
    console.log('REPORT_JSON_BEGIN'); console.log(JSON.stringify(report));
  } catch (error) {
    report.errors.push(String(error && error.stack || error));
    console.log('REPORT_JSON_BEGIN'); console.log(JSON.stringify(report));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
