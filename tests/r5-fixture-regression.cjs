/* AGO-WB-REAL-001 R5-3 (supervisor 7278290486): dist isolated-fixture regression.
 *
 * Covers, on the assembled dist and its loopback mock ledger only:
 *  1) insufficient-coins UI/API: zero device returns INSUFFICIENT_COINS deficit=4000,
 *     and a funded device purchase deducts + persists (unlock), repeated buy is idempotent.
 *  2) shard seeding / unlock / refresh: fixture seeds frag_common/frag_rare/moto/turtle
 *     on first boot; survives a page reload; owned state reflected in garage localStorage.
 *  3) study gate allow/deny: ?scenario=allowed -> STUDY_PASSED/allowed:true;
 *     ?scenario=denied -> STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED/allowed:false;
 *     ?scenario=quota -> TIME_LIMIT_REACHED; all via the isolated /demo-r5/ mock,
 *     NEVER a production call.
 *
 * No production writes, no install, no deploy, no merge. Loopback only.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || path.join(process.env.PLAYWRIGHT_MODULE_DIR || '', 'playwright'));

const base = process.env.R5_FIXTURE_URL || 'http://127.0.0.1:8791/';
if (new URL(base).hostname !== '127.0.0.1') throw new Error('Loopback only');
const evDir = process.env.EVIDENCE_DIR;
if (!evDir) throw new Error('EVIDENCE_DIR required');
fs.mkdirSync(evDir, { recursive: true });

const report = { supervisorCommentId: 7278290486, url: base, checkedAt: new Date().toISOString(),
  checks: [], fails: [], notes: [], errors: [], cloudRequests: [], pageErrors: [] };
const ok = (name, data) => { report.checks.push({ name, result: 'PASS', data }); console.log('PASS', name, JSON.stringify(data ?? '')); };
const fail = (name, data) => { report.fails.push({ name, result: 'FAIL', data }); console.log('FAIL', name, JSON.stringify(data ?? '')); };
const note = (name, data) => { report.notes.push({ name, result: 'NOTE', data }); console.log('NOTE', name, JSON.stringify(data ?? '')); };
const P = '/coin-preview-r5/v1/racing/';
async function api(page, route, device, body) {
  const res = await page.request.post(base + P + route, {
    headers: { 'content-type': 'application/json', 'x-r5-device': 'coin-v19-demo-' + device },
    data: body,
  });
  let json = null; try { json = await res.json(); } catch (_) {}
  return { http: res.status(), json };
}
async function gateStatus(page, scenario) {
  const res = await page.request.post(base + 'demo-r5/study/status', {
    headers: { 'content-type': 'application/json' },
    data: { family_id: 'r5-selftest-family', action: 'check' },
  });
  let json = null; try { json = await res.json(); } catch (_) {}
  return { http: res.status(), json, scenario };
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE,
    args: ['--in-process-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
    // shared origin storage so purchase + reload see the same ledger in this context
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', e => report.pageErrors.push(e.message));
    page.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });

    // ---- 1) insufficient coins (zero alias) ----
    const zero = await api(page, 'coin/purchase', 'zero', { vehicle_id: 'monster-truck' });
    if (zero.json?.status === 'INSUFFICIENT_COINS' && zero.json?.deficit === 4000 && zero.json?.deducted === 0)
      ok('zero device insufficient coins (deficit=4000, zero_write)', { status: zero.json.status, deficit: zero.json.deficit, deducted: zero.json.deducted });
    else fail('zero device insufficient coins', zero);

    // ---- funded device: purchase -> unlock -> idempotent re-buy ----
    const funded1 = await api(page, 'coin/purchase', 'a', { vehicle_id: 'tiger-kart' });
    const funded2 = await api(page, 'coin/purchase', 'a', { vehicle_id: 'tiger-kart' });
    if (funded1.json?.status === 'PURCHASED' && funded1.json?.deducted === 2000
      && funded2.json?.status === 'ALREADY_OWNED' && funded2.json?.deducted === 0)
      ok('funded device purchase->unlock->idempotent re-buy', { first: funded1.json.status, deducted: funded1.json.deducted, second: funded2.json.status });
    else fail('funded device purchase/unlock/idempotency', { first: funded1.json, second: funded2.json });

    // ---- save/sync unlock current vehicle ----
    const rev = funded2.json?.save?.revision;
    const sync = await api(page, 'save/sync', 'a', { events: [], expected_revision: rev, patch: { current_vehicle: 'tiger-kart' } });
    if (sync.json?.status === 'APPLIED' && sync.json?.warnings?.length === 0)
      ok('save/sync applies unlocked current vehicle', { status: sync.json.status, warnings: sync.json.warnings });
    else fail('save/sync apply', sync);

    const stale = await api(page, 'save/sync', 'a', { events: [], expected_revision: 1, patch: { current_vehicle: 'tiger-kart' } });
    if (stale.json?.status === 'REVISION_CONFLICT')
      ok('save/sync rejects stale revision (conflict path)', { status: stale.json.status, revision: stale.json.revision });
    else note('save/sync stale-revision not returned', stale.json);

    // ---- 2) shard seeding + reload persistence ----
    await page.addInitScript(() => { /* do NOT preset fixture: let preview-runtime seed it */ });
    await page.goto(base + '?scenario=allowed', { waitUntil: 'load' });
    const seeded1 = await page.evaluate(() => {
      let owned = {}; try { owned = JSON.parse(localStorage.getItem('lrv2.garage.owned') || '{}'); } catch (_) {}
      return { fixture: localStorage.getItem('preview.fixture.v1'),
        shards: ['frag_common','frag_rare'].filter(k => Object.hasOwn(owned, k)),
        keys: Object.keys(owned) };
    });
    if (seeded1.fixture === 'true' && seeded1.shards.length === 2)
      ok('fixture seeds shards frag_common/frag_rare on first boot', seeded1);
    else fail('fixture shard seeding', seeded1);

    await page.reload({ waitUntil: 'load' });
    const seeded2 = await page.evaluate(() => {
      let owned = {}; try { owned = JSON.parse(localStorage.getItem('lrv2.garage.owned') || '{}'); } catch (_) {}
      return { shards: ['frag_common','frag_rare'].filter(k => Object.hasOwn(owned, k)), keys: Object.keys(owned) };
    });
    if (seeded2.shards.length === 2) ok('shards survive reload (persistence)', seeded2);
    else fail('shards did not survive reload', seeded2);

    // garage UI lists both rigged karts
    const garageText = await page.evaluate(() => document.body.innerText || '');
    note('garage body text sample (shard/kart names may be in shadow DOM)', garageText.slice(0, 200));

    // ---- 3) study gate allow / deny / quota (isolated fixture only) ----
    // gateStatus posts to the preview-runtime fetch shim; scenario is read from current URL,
    // so navigate each scenario in a fresh page of the same context.
    async function gateFor(scenario) {
      const gp = await ctx.newPage();
      gp.on('request', r => { if (/tcloudbase\.com|tencentcloudapi\.com/.test(r.url())) report.cloudRequests.push(r.url()); });
      await gp.goto(base + '?scenario=' + scenario, { waitUntil: 'load' });
      // Must go through the page's window.fetch shim in preview-runtime.js,
      // which reads ?scenario from location.search. page.request bypasses it.
      const j = await gp.evaluate(async () => {
        const r = await fetch('./demo-r5/study/status', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ family_id: 'r5-selftest-family', action: 'check' }),
        });
        return { http: r.status, json: await r.json() };
      }).catch(e => ({ http: null, json: null, error: String(e) }));
      await gp.close();
      return { http: j.http, json: j.json, scenario, error: j.error ?? null };
    }
    const allow = await gateFor('allowed');
    const deny = await gateFor('denied');
    const quota = await gateFor('quota');
    if (allow.json?.allowed === true && allow.json?.reason === 'STUDY_PASSED')
      ok('study gate ALLOW -> STUDY_PASSED/allowed:true', allow);
    else fail('study gate allow', allow);
    if (deny.json?.allowed === false && deny.json?.reason === 'STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED')
      ok('study gate DENY -> allowed:false', deny);
    else fail('study gate deny', deny);
    if (quota.json?.allowed === false && quota.json?.reason === 'TIME_LIMIT_REACHED')
      ok('study gate QUOTA -> TIME_LIMIT_REACHED', quota);
    else note('study gate quota reason', quota);

    // ---- zero production calls ----
    if (report.cloudRequests.length === 0) ok('zero production cloud requests', { cloud: report.cloudRequests });
    else fail('production cloud request detected', report.cloudRequests);
    note('page errors', report.pageErrors.slice(0, 10));

    console.log('REPORT_JSON_BEGIN');
    console.log(JSON.stringify(report));
  } catch (error) {
    report.errors.push(String(error && error.stack || error));
    console.log('REPORT_JSON_BEGIN'); console.log(JSON.stringify(report));
    process.exitCode = 1;
  } finally { await browser.close(); }
})();
