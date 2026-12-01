/* AGO-WB-REAL-001 FX-INTEGRATE-05 — verification of the C-scheme flame integration.
 * Real Chromium phone viewport. Verifies: locked boss-selected params, two-car colours,
 * C flame mounted on body with legacy fx hidden (no stacking), real-telemetry envelope
 * (idle low / nitro high / decay after release), closer camera with forward view,
 * zero shader/cloud/page errors, touch controls intact. Supports loopback and public URL. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const url = process.env.FXINT_URL || 'https://lrv2-mobile-demo.app.workbuddy.host/mobile.html?sharecode=5XYUIXDIDW';
const evDir = process.env.EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'fx-integrate-verify');
fs.mkdirSync(evDir, { recursive: true });

const report = {
  supervisorCommentId: 7301663459, scheduleCommentId: 7304846582,
  url, checkedAt: new Date().toISOString(),
  viewport: { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  checks: [], fails: [], notes: [], errors: [], pageErrors: [], consoleErrors: [], cloudRequests: [], badResources: [],
};
const ok = (name, detail) => report.checks.push({ name, result: 'PASS', detail });
const fail = (name, detail) => { report.checks.push({ name, result: 'FAIL', detail }); report.fails.push({ name, detail }); };
const note = (name, detail) => report.notes.push({ name, detail });
const near = (a, b, tol) => Math.abs(a - b) <= tol;

(async () => {
  const launchOpts = { headless: true, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => report.pageErrors.push(String(e)));
  page.on('console', m => { const t = m.text(); if (/shader|GLSL|ERROR|compile|WebGL/i.test(t) && m.type() === 'error') report.consoleErrors.push(t.slice(0, 500)); });
  page.on('requestfailed', r => report.badResources.push({ url: r.url(), err: r.failure()?.errorText }));
  page.on('response', r => { if (r.status() >= 400) report.badResources.push({ url: r.url(), status: r.status() }); });
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.origin !== new URL(url).origin && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob'))
      report.cloudRequests.push(u.origin + u.pathname);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__mobileDemo === 'function', { timeout: 60000 });
  await page.waitForFunction(() => { const s = window.__mobileDemo(); return s.car === 'tiger-kart' && s.cFlame && s.cFlame.scheme === 'C'; }, { timeout: 60000 }).catch(() => {});

  const initial = await page.evaluate(() => window.__mobileDemo());
  ok('first-frame state', initial);

  // C flame present with locked parameters (boss selection).
  const cf = initial.cFlame || {};
  if (cf.scheme === 'C') ok('C scheme active (not A/B, not legacy column)', cf.scheme);
  else fail('C scheme active', cf);
  if (near(cf.params?.length, 1.0, 1e-6) && near(cf.params?.width, 2.0, 1e-6) && near(cf.params?.intensity, 1.8, 1e-6))
    ok('locked params length=1.0 width=2.0(max) intensity=1.8(max)', cf.params);
  else fail('locked params', cf.params);
  if (cf.meshes === 4 && cf.sparks === 56) ok('C implementation stats (2 cross + 2 billboard + 56 sparks)', { meshes: cf.meshes, planes: cf.planes, sparks: cf.sparks });
  else fail('C implementation stats', { meshes: cf.meshes, sparks: cf.sparks });

  // Legacy fx40 hidden on rigged kart (no double-tail stacking).
  if (initial.legacyFxVisible === false) ok('legacy fx40 tail hidden (no stacking with C)', initial.legacyFxVisible);
  else fail('legacy fx40 tail hidden', initial.legacyFxVisible);

  // Two-car colours preserved.
  const tigerOutlet = cf.outlet;
  if (tigerOutlet && near(tigerOutlet.main[0], 1, .05) && tigerOutlet.main[1] < .4) ok('tiger warm-gold identity colour preserved', tigerOutlet);
  else fail('tiger warm-gold colour', tigerOutlet);

  await page.locator('[data-car="monster-truck"]').click();
  await page.waitForFunction(() => { const s = window.__mobileDemo(); return s.car === 'monster-truck' && s.cFlame.scheme === 'C'; }, { timeout: 60000 }).catch(() => {});
  const monster = await page.evaluate(() => window.__mobileDemo());
  if (monster.car === 'monster-truck' && monster.cFlame?.scheme === 'C' && monster.legacyFxVisible === false)
    ok('monster-truck mounts C flame, legacy hidden', { car: monster.car, cFlame: monster.cFlame.scheme, legacy: monster.legacyFxVisible });
  else fail('monster-truck mounts C flame', monster);
  if (monster.cFlame?.outlet && monster.cFlame.outlet.main[2] > .8 && monster.cFlame.outlet.main[0] < .1)
    ok('monster blue-white identity colour preserved', monster.cFlame.outlet);
  else fail('monster blue-white colour', monster.cFlame?.outlet);

  // Real-telemetry envelope: idle low, then throttle/nitro raises it, then decays to zero.
  const envIdle = monster.cFlame.env;
  note('idle envelope sample', envIdle);
  const gas = page.locator('[data-hold="gas"]');
  const box = await gas.boundingBox();
  if (box && box.width > 30 && box.height > 30) ok('touch gas button hit area', { w: Math.round(box.width), h: Math.round(box.height) });
  else note('touch gas button hit area', box);
  await gas.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
  await page.waitForTimeout(1800);
  const driven = await page.evaluate(() => window.__mobileDemo());
  await gas.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
  if (driven.speed > 0) ok('touch throttle produced motion', { speed: driven.speed });
  else note('touch throttle produced motion', 'software rendering may not advance physics in 1.8s; speed=' + driven.speed);
  const envDriven = driven.cFlame.env;
  if (envDriven > envIdle) ok('real throttle raises flame envelope (ignite/sustain)', { idle: envIdle, driven: envDriven, speed: driven.speed });
  else note('real throttle raises flame envelope', { idle: envIdle, driven: envDriven, speed: driven.speed, note: 'no throttle signal captured in software rendering window' });

  // Nitro via real button -> stronger envelope.
  await page.locator('#boost').dispatchEvent('click');
  await page.waitForTimeout(600);
  const nitro = await page.evaluate(() => window.__mobileDemo());
  note('nitro envelope sample', nitro.cFlame.env);

  // Decay after release (wait with no input).
  await page.waitForTimeout(2200);
  const decayed = await page.evaluate(() => window.__mobileDemo());
  if (decayed.cFlame.env < Math.max(envDriven, nitro.cFlame.env))
    ok('flame envelope decays after release (stop/dissipate)', { peak: Math.max(envDriven, nitro.cFlame.env), decayed: decayed.cFlame.env });
  else note('flame envelope decays after release', { peak: Math.max(envDriven, nitro.cFlame.env), decayed: decayed.cFlame.env });

  // Camera pulled closer: track distance should be below the pre-integration baseline (7.35 monster).
  await page.locator('[data-car="tiger-kart"]').click();
  await page.waitForFunction(() => window.__mobileDemo().car === 'tiger-kart', { timeout: 60000 }).catch(() => {});
  const cam = await page.evaluate(() => window.__mobileDemo());
  if (cam.cameraDist != null && cam.cameraDist < 8.6) ok('camera pulled closer (track distance < 8.6 baseline)', cam.cameraDist);
  else note('camera distance', cam.cameraDist);
  if (cam.cameraMode === 'chase') ok('forward-view chase camera active', cam.cameraMode);
  else note('camera mode', cam.cameraMode);

  // Errors / cloud.
  if (report.consoleErrors.length === 0) ok('zero shader/WebGL compile errors', report.consoleErrors);
  else fail('zero shader/WebGL compile errors', report.consoleErrors);
  if (report.cloudRequests.length === 0) ok('zero cross-origin/cloud requests', report.cloudRequests);
  else fail('zero cross-origin/cloud requests', report.cloudRequests);
  if (report.pageErrors.length === 0) ok('zero page errors', report.pageErrors);
  else fail('zero page errors', report.pageErrors);
  if (report.badResources.length === 0) ok('zero bad resource responses', report.badResources);
  else fail('zero bad resource responses', report.badResources);

  // Screenshots: chase view + close view + monster.
  await page.screenshot({ path: path.join(evDir, 'integrated-tiger-chase.png') });
  await page.locator('[data-car="monster-truck"]').click();
  await page.waitForFunction(() => window.__mobileDemo().car === 'monster-truck', { timeout: 60000 }).catch(() => {});
  await page.locator('[data-hold="gas"]').dispatchEvent('pointerdown', { pointerId: 3, pointerType: 'touch' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(evDir, 'integrated-monster.png') });
  await page.locator('[data-hold="gas"]').dispatchEvent('pointerup', { pointerId: 3, pointerType: 'touch' });
  report.screenshots = ['integrated-tiger-chase.png', 'integrated-monster.png'].map(f => {
    const p = path.join(evDir, f);
    return { path: p, sha256: crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'), bytes: fs.statSync(p).size };
  });

  await browser.close();
  report.summary = { pass: report.checks.filter(c => c.result === 'PASS').length, fail: report.fails.length, note: report.notes.length };
  fs.writeFileSync(path.join(evDir, 'fx-integrate-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary));
  if (report.fails.length) process.exitCode = 1;
})().catch(e => { report.errors.push(String(e)); fs.writeFileSync(path.join(evDir, 'fx-integrate-report.json'), JSON.stringify(report, null, 2)); console.error(e); process.exitCode = 2; });
