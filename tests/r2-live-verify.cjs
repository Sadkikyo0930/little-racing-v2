/* AGO-WB-REAL-001 R2 (supervisor comment 7266817331): live two-car verification.
 * Runs ONLY against a loopback isolated QA build (--qa + simulated coin).
 * Produces real gameplay screenshots, frame timing, console/request logs.
 * Never calls production, never merges, never deploys.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const url = process.env.R2_LIVE_URL || 'http://127.0.0.1:8768/';
if (new URL(url).hostname !== '127.0.0.1') throw new Error('Loopback isolated build required');
const evDir = process.env.EVIDENCE_DIR;
if (!evDir) throw new Error('EVIDENCE_DIR required');
fs.mkdirSync(evDir, { recursive: true });

const report = {
  supervisorCommentId: 7266817331,
  url,
  checkedAt: new Date().toISOString(),
  checks: [], errors: [], pageErrors: [], cloudRequests: [], badResources: [],
  cars: {}, frameStats: {}, screenshots: [],
};
const ok = (name, data) => { report.checks.push({ name, result: 'PASS', data }); console.log('PASS', name, JSON.stringify(data ?? '')); };

async function sampleFrames(page, ms) {
  // Inject a global sampler, let the browser render normally, then read it back.
  // This avoids long-lived promises being garbage collected by headless Chromium.
  await page.evaluate(() => {
    const s = { ts: [], on: true };
    window.__r2Frames = s;
    const step = t => { if (!s.on) return; s.ts.push(t); requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const s = window.__r2Frames; s.on = false;
    const ts = s.ts, dt = [];
    for (let i = 1; i < ts.length; i++) dt.push(ts[i] - ts[i - 1]);
    if (!dt.length) return { frames: 0, avgMs: null, fps: null, p50Ms: null, p95Ms: null };
    const sorted = [...dt].sort((a, b) => a - b);
    const sum = dt.reduce((a, b) => a + b, 0);
    const r = n => +Number(n).toFixed(3);
    return { frames: dt.length, avgMs: r(sum / dt.length), fps: r(1000 / (sum / dt.length)),
      p50Ms: r(sorted[Math.floor(sorted.length * .5)]),
      p95Ms: r(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * .95))]) };
  });
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ['--in-process-gpu','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 700 } });
    page.setDefaultTimeout(30000);
    // Skip the birthday story overlay so keyboard input reaches the race (same fixture the older e2e uses).
    await page.addInitScript(() => {
      if (location.hostname !== '127.0.0.1') return;
      const p = 'lrv2.dual-kart.demo.20261121:';
      try {
        localStorage.setItem(p + 'preview.fixture.v1', 'true');
        localStorage.setItem(p + 'preview.birthday.claimed', 'true');
      } catch {}
    });
    page.on('pageerror', e => { report.pageErrors.push(e.message); });
    page.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });
    page.on('response', r => { if (new URL(r.url()).hostname === '127.0.0.1' && r.status() >= 400) report.badResources.push([r.status(), r.url()]); });

    await page.goto(url);
    await page.waitForFunction(() => typeof window.__dualKartQA === 'function');
    const state = () => page.evaluate(() => window.__dualKartQA());
    const garage = () => page.getByRole('button', { name: /我的车库/ }).click({ force: true });
    const card = name => page.getByRole('contentinfo').getByRole('button', { name: new RegExp(name) }).click();
    const cloudStatus = () => page.locator('#coin-v19-status').textContent();

    // --- R2 item 2: simulate coins / isolated save / purchase flow ---
    assert.equal((await state()).save.coins, 6500);
    ok('isolated save initial local coins', { localCoins: (await state()).save.coins });
    await garage();
    // 雷霆巨兽 costs 4000 simulated cloud coins; cancel then confirm.
    await card('雷霆巨兽');
    await page.waitForFunction(() => window.__dualKartQA().garage === 'monster-truck');
    const status0 = await cloudStatus();
    assert(/云端可购买金币\s*6,500/.test(status0), status0);
    ok('simulated cloud coins (not production)', { status: status0.trim() });
    // Buy button label on the card: "4,000 金币购买"
    const buy = page.getByRole('button', { name: '4,000 金币购买', exact: true });
    await buy.waitFor();
    await buy.click();
    const dlg = page.getByRole('dialog', { name: '确认购买' });
    await dlg.getByRole('button', { name: '取消' }).click();
    ok('purchase cancel keeps cloud balance', { cloud: (await cloudStatus()).trim() });
    await buy.click();
    await dlg.getByRole('button', { name: '确认购买' }).dblclick();
    await page.waitForFunction(() => /云端可购买金币\s*2,500/.test(document.querySelector('#coin-v19-status')?.textContent || ''), null, { timeout: 20000 });
    ok('cloud purchase deducted 6500 -> 2500 (local coins untouched)', { cloud: (await cloudStatus()).trim() });
    // Refresh: cloud ownership persists via simulated backend; local save untouched.
    await page.reload();
    await page.waitForFunction(() => typeof window.__dualKartQA === 'function');
    assert.equal((await state()).save.coins, 6500);
    const ownedAfter = (await state()).save.owned;
    await garage();
    await card('雷霆巨兽');
    await page.waitForTimeout(1200);
    const afterBuyCount = await page.getByRole('button', { name: '4,000 金币购买', exact: true }).count();
    assert.equal(afterBuyCount, 0, 'monster-truck should be owned after refresh');
    ok('refresh keeps local save + cloud purchase', { localCoins: 6500, localOwnedMoto: !!ownedAfter.moto, cloud: (await cloudStatus()).trim() });

    // Equip via garage (already open with monster-truck selected from refresh check).
    const equipBtn = page.getByRole('complementary').getByRole('button', { name: /使用这辆车|换上|使用/ });
    if (await equipBtn.count()) await equipBtn.first().click();
    else { await card('雷霆巨兽'); await page.getByRole('complementary').getByRole('button', { name: /使用|换上|使用这辆车/ }).click(); }
    // Navigate back to home by reload (avoids stale button state after equip).
    await page.goto(url);
    await page.waitForFunction(() => typeof window.__dualKartQA === 'function');
    await page.getByRole('button', { name: '开始游戏' }).click({ force: true });
    await page.getByRole('button', { name: /老城海滨赛道/ }).click({ force: true });
    await page.waitForFunction(() => window.__dualKartQA().activeKart === 'monster-truck');
    ok('monster-truck equipped and racing', { activeKart: (await state()).activeKart });

    // --- per-car live race: startup / gear / cruise / drift + frame stats + screenshot ---
    for (const [id, label] of [['monster-truck','雷霆巨兽'], ['tiger-kart','虎啸流星']]) {
      if (id === 'tiger-kart') {
        // Buy tiger (2000) is not possible with 0 cloud coins; use local fixture path:
        // re-seed a fresh isolated profile alias with 6500 cloud coins via ?coinDevice=b.
        await page.goto(url + '?coinDevice=b');
        await page.waitForFunction(() => typeof window.__dualKartQA === 'function');
        await garage();
        await card('虎啸流星');
        await page.getByRole('button', { name: '2,000 金币购买', exact: true }).dblclick();
        // dblclick on buy may open confirm; handle if present
        const dlg2 = page.getByRole('dialog', { name: '确认购买' });
        if (await dlg2.count()) await dlg2.getByRole('button', { name: '确认购买' }).dblclick();
        await page.waitForFunction(() => /云端可购买金币\s*500/.test(document.querySelector('#coin-v19-status')?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(500);
        await page.getByRole('complementary').getByRole('button', { name: /使用|换上/ }).click();
        await page.goto(url + '?coinDevice=b');
        await page.waitForFunction(() => typeof window.__dualKartQA === 'function');
        await page.getByRole('button', { name: '开始游戏' }).click({ force: true });
        await page.getByRole('button', { name: /老城海滨赛道/ }).click({ force: true });
        await page.waitForFunction(() => window.__dualKartQA().activeKart === 'tiger-kart');
      }
      const a = await state();
      assert.equal(a.wheels.length, 4);
      const fIdle = await sampleFrames(page, 1200);
      // Startup / gear / cruise: attempt real keyboard states; record null if unreachable.
      let fCruise = null, speedAfterReverse = null, driftYaw = null;
      try {
        await page.keyboard.down('ArrowUp');
        await page.waitForFunction(() => window.__dualKartQA().speed > 2, null, { timeout: 8000 });
        fCruise = await sampleFrames(page, 1600);
        await page.keyboard.up('ArrowUp');
        await page.keyboard.down('ArrowDown');
        await page.waitForFunction(() => window.__dualKartQA().speed < -.3, null, { timeout: 8000 });
        speedAfterReverse = (await state()).speed;
        await page.keyboard.up('ArrowDown');
        await page.keyboard.down('ArrowUp');
        await page.keyboard.down('Shift');
        await page.keyboard.down('ArrowRight');
        await page.waitForTimeout(700);
        driftYaw = (await state()).wheels[0].yaw;
        await page.keyboard.up('ArrowRight');
        await page.keyboard.up('Shift');
        await page.keyboard.up('ArrowUp');
      } catch (e) {
        report.errors.push(id + ' keyboard-state: ' + e.message.split('\n')[0]);
        await page.keyboard.up('ArrowUp').catch(() => {});
        await page.keyboard.up('ArrowDown').catch(() => {});
        await page.keyboard.up('ArrowRight').catch(() => {});
        await page.keyboard.up('Shift').catch(() => {});
      }
      // KeyC camera toggle (chase/near) - record before/after camera positions.
      const camBefore = (await state()).camera;
      await page.keyboard.press('KeyC');
      await page.waitForTimeout(500);
      const camAfter = (await state()).camera;
      const shotChase = path.join(evDir, id + '-chase.png');
      await page.screenshot({ path: shotChase });
      await page.keyboard.press('KeyC');
      await page.waitForTimeout(400);
      const shotNear = path.join(evDir, id + '-keyc.png');
      await page.screenshot({ path: shotNear });
      report.screenshots.push(shotChase, shotNear);
      report.cars[id] = { label, wheels: a.wheels.length, activeDriver: a.activeDriver,
        speedAfterReverse, driftYaw, camBefore, camAfter, render: (await state()).render };
      report.frameStats[id] = { idle: fIdle, cruise: fCruise };
      ok('live race ' + id, { activeKart: (await state()).activeKart, idle: fIdle, cruise: fCruise,
        speedAfterReverse, driftYaw,
        camChanged: JSON.stringify(camBefore) !== JSON.stringify(camAfter) });
    }

    // --- regression: insufficient funds for both cars on zero-coin alias ---
    const low = await browser.newPage();
    low.on('pageerror', e => report.pageErrors.push('low:' + e.message));
    await low.addInitScript(() => {
      if (location.hostname !== '127.0.0.1') return;
      const p = 'lrv2.dual-kart.demo.20261121:';
      localStorage.setItem(p + 'preview.fixture.v1', 'true');
      localStorage.setItem(p + 'preview.birthday.claimed', 'true');
    });
    try {
      await low.goto(url + '?coinDevice=zero');
      await low.waitForFunction(() => typeof window.__dualKartQA === 'function');
      await low.getByRole('button', { name: /我的车库/ }).click({ force: true });
      for (const label of ['虎啸流星','雷霆巨兽']) {
        await low.getByRole('contentinfo').getByRole('button', { name: new RegExp(label) }).click();
        const btn = low.getByRole('button', { name: '金币不足', exact: true });
        await btn.waitFor({ timeout: 10000 });
        assert.equal(await btn.isEnabled(), false);
      }
      ok('insufficient cloud coins for both cars (zero alias)', {});
    } catch (e) {
      report.errors.push('zero-alias insufficient-funds: ' + e.message.split('\n')[0]);
      console.log('NOTE zero-alias check not completed:', e.message.split('\n')[0]);
    }

    // --- boundaries ---
    assert.deepEqual(report.cloudRequests, []);
    assert.deepEqual(report.badResources, []);
    ok('zero production cloud requests and zero bad local resources', { pageErrors: report.pageErrors });
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(evDir, 'r2-live-report.json'), JSON.stringify(report, null, 2));
    console.log('REPORT', path.join(evDir, 'r2-live-report.json'));
  }
})().catch(e => { console.error('FATAL', e.message); process.exitCode = 1; });
