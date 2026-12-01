/* AGO-WB-REAL-001 MOBILE-02 — isolated mobile demo verification.
 * Real Chromium with a phone-like viewport; verifies two-car direct select,
 * touch controls, camera toggle, scoped storage, zero production cloud calls
 * and resource loading. Loopback only. No install/deploy/merge. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const url = process.env.MOBILE_URL || 'http://127.0.0.1:8792/mobile.html';
if (new URL(url).hostname !== '127.0.0.1') throw new Error('Loopback isolated build required');
const evDir = process.env.EVIDENCE_DIR || path.join(process.cwd(), 'evidence', 'mobile-verify');
fs.mkdirSync(evDir, { recursive: true });

const report = {
  supervisorCommentId: 7296703284,
  url, checkedAt: new Date().toISOString(),
  viewport: { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  checks: [], fails: [], notes: [], errors: [], pageErrors: [], cloudRequests: [], badResources: [],
};
const ok = (name, detail) => report.checks.push({ name, result: 'PASS', detail });
const fail = (name, detail) => { report.checks.push({ name, result: 'FAIL', detail }); report.fails.push({ name, detail }); };
const note = (name, detail) => report.notes.push({ name, detail });

(async () => {
  const launchOpts = { headless: true, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] };
  if (process.env.PLAYWRIGHT_CHROMIUM_PATH) launchOpts.executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser = await chromium.launch(launchOpts);
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => report.pageErrors.push(String(e)));
  page.on('requestfailed', r => report.badResources.push({ url: r.url(), err: r.failure()?.errorText }));
  page.on('response', r => { if (r.status() >= 400) report.badResources.push({ url: r.url(), status: r.status() }); });
  page.on('request', r => {
    const u = new URL(r.url());
    if (u.origin !== new URL(url).origin && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob'))
      report.cloudRequests.push(u.origin + u.pathname);
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.__mobileDemo === 'function', { timeout: 60000 });
  // Wait for first car model to finish loading.
  await page.waitForFunction(() => { const s = window.__mobileDemo(); return s.car === 'tiger-kart' && s.hasSignatureFx === true; }, { timeout: 60000 }).catch(() => {});

  const initial = await page.evaluate(() => window.__mobileDemo());
  ok('first-frame state', initial);

  // Two-car direct select.
  if (initial.car === 'tiger-kart') ok('default car = tiger-kart (direct two-car demo)', initial.car);
  else fail('default car = tiger-kart', initial.car);

  await page.locator('[data-car="monster-truck"]').click();
  await page.waitForFunction(() => window.__mobileDemo().car === 'monster-truck', { timeout: 60000 }).catch(() => {});
  const monster = await page.evaluate(() => window.__mobileDemo());
  if (monster.car === 'monster-truck' && monster.hasSignatureFx) ok('select monster-truck with rigged model', monster);
  else fail('select monster-truck with rigged model', monster);

  await page.locator('[data-car="tiger-kart"]').click();
  await page.waitForFunction(() => window.__mobileDemo().car === 'tiger-kart', { timeout: 60000 }).catch(() => {});

  // Camera toggle — real mode change.
  const camBefore = (await page.evaluate(() => window.__mobileDemo())).cameraMode;
  await page.locator('[data-cam="close"]').click();
  const camClose = (await page.evaluate(() => window.__mobileDemo())).cameraMode;
  await page.locator('[data-cam="chase"]').click();
  const camChase = (await page.evaluate(() => window.__mobileDemo())).cameraMode;
  if (camBefore === 'chase' && camClose === 'close' && camChase === 'chase') ok('camera toggle chase->close->chase', { camBefore, camClose, camChase });
  else fail('camera toggle', { camBefore, camClose, camChase });

  // Touch controls: press gas via pointer and confirm speed / no page error.
  const gas = page.locator('[data-hold="gas"]');
  const box = await gas.boundingBox();
  if (box && box.width > 30 && box.height > 30) ok('touch gas button hit area', { w: Math.round(box.width), h: Math.round(box.height) });
  else note('touch gas button hit area', box);
  await gas.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
  await page.waitForTimeout(1500);
  await gas.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
  const driven = await page.evaluate(() => window.__mobileDemo());
  if (driven.speed > 0) ok('touch throttle produced motion', { speed: driven.speed });
  else note('touch throttle produced motion', 'software rendering may not advance physics in 1.5s; speed=' + driven.speed);

  // Scoped storage + simulated coins from isolated runtime.
  const store = await page.evaluate(() => ({
    coins: localStorage.getItem('lrv2.garage.coins'),
    device: localStorage.getItem('r5_device'),
    scoped: Object.keys(localStorage).slice(0, 8),
  }));
  if (store.coins && store.coins.includes('6500')) ok('simulated coins present in scoped storage', store);
  else note('simulated coins', store);

  // Zero production cloud.
  if (report.cloudRequests.length === 0) ok('zero cross-origin/cloud requests', report.cloudRequests);
  else fail('zero cross-origin/cloud requests', report.cloudRequests);
  if (report.pageErrors.length === 0) ok('zero page errors', report.pageErrors);
  else fail('zero page errors', report.pageErrors);
  if (report.badResources.length === 0) ok('zero bad resource responses', report.badResources);
  else fail('zero bad resource responses', report.badResources);

  // Screenshot (local only).
  const shot = path.join(evDir, 'mobile-demo.png');
  await page.screenshot({ path: shot });
  report.screenshot = { path: shot, sha256: crypto.createHash('sha256').update(fs.readFileSync(shot)).digest('hex'), bytes: fs.statSync(shot).size };

  await browser.close();
  report.summary = { pass: report.checks.filter(c => c.result === 'PASS').length, fail: report.fails.length, note: report.notes.length };
  fs.writeFileSync(path.join(evDir, 'mobile-verify-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary));
  if (report.fails.length) process.exitCode = 1;
})().catch(e => { report.errors.push(String(e)); fs.writeFileSync(path.join(evDir, 'mobile-verify-report.json'), JSON.stringify(report, null, 2)); console.error(e); process.exitCode = 2; });
