// REWORK-02 P0-1 isolation multi-device regression (two devices, one shared cloud).
// No production cloud, no real ledger, no GitHub writes. Node-only, dependency-free.
import assert from 'node:assert/strict';
import {createSyncController, TEST_FAMILY} from '../docs/r5/family-sync-controller.mjs';
import {hasOldProgress} from '../docs/r5/family-sync-controller.mjs';
import {needsMigrationConfirm, confirmIsolatedBaseline, confirmWithReview, MIGRATION_KEY, REVIEW_KEY} from '../docs/r5/sync-gate.mjs';
import {retryDecision, backoffMs, retainRejected, bridgeCloudCoins, HARD_BLOCK} from '../docs/r5/sync-retry.mjs';

const memory = () => { const m = new Map(); return {
  getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,String(v)), removeItem: k => m.delete(k), _m: m,
};};

// ---- Shared in-memory cloud with revision CAS + event_id idempotency ----
function sharedCloud(seed) {
  const state = {save: {...seed, family_id: TEST_FAMILY}, seen: new Set()};
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body || '{}');
    if (url.endsWith('/save/get')) return Response.json({api:'r5_racing_save', status:'OK', save: state.save, revision: state.save.revision});
    if (url.endsWith('/save/sync')) {
      const applied = [], duplicate = [], rejected = [];
      for (const e of (body.events || [])) {
        if (state.seen.has(e.event_id)) { duplicate.push(e.event_id); continue; }
        if (body.expected_revision !== state.save.revision) { rejected.push({event_id:e.event_id, reason:'REVISION_CONFLICT'}); continue; }
        state.seen.add(e.event_id); applied.push(e.event_id);
        state.save.coins_balance = Math.max(0, Number(state.save.coins_balance) + Number(e.coin_delta || 0));
      }
      state.save.revision++;
      return Response.json({api:'r5_racing_save', status:'APPLIED', save: state.save, revision: state.save.revision,
        applied_events: applied, duplicate_events: duplicate, rejected_events: rejected});
    }
    throw Error('unexpected route ' + url);
  };
  return {state, fetchImpl};
}
const opts = (storage, fetchImpl, deviceToken) => ({storage, expectedFamily:TEST_FAMILY,
  baseUrl:'https://selftest.invalid', deviceToken, fetchImpl});
const cloudSave = {revision:1, coins_balance:100, current_vehicle:'red', owned:{red:{}}, chapter1_state:'idle', chapter2_state:'idle'};

let pass = 0;
const ok = (name) => { pass++; console.log('  PASS', name); };

// === Defect #1: gate had no writer -> controller never created ===
{
  const cloud = sharedCloud(cloudSave);
  const deviceA = memory();
  assert.equal(needsMigrationConfirm(deviceA), true);
  const gated = await createSyncController(opts(deviceA, cloud.fetchImpl, 'dev-a')).join();
  // Controller itself is independent of the gate; the gate lived in prepareFamilyPreview.
  // We prove the fix supplies the missing writer, and that an old save is never auto-confirmed.
  assert.equal(gated.status, 'RESTORED');
  const fresh = memory();
  assert.deepEqual(confirmIsolatedBaseline(fresh, hasOldProgress), {ok:true, reason:'BASELINE_CONFIRMED'});
  assert.equal(needsMigrationConfirm(fresh), false);
  ok('gate writer exists: empty device auto-confirms baseline');
  const old = memory(); old.setItem('lrv2.garage.coins', '{"coins":456}');
  assert.equal(confirmIsolatedBaseline(old, hasOldProgress).reason, 'LOCAL_SAVE_REVIEW_REQUIRED');
  assert.equal(needsMigrationConfirm(old), true);
  assert.equal(JSON.parse(REVIEW_CACHE(old)).result, 'LOCAL_SAVE_REVIEW_REQUIRED');
  assert.equal(confirmWithReview(old, 'keep-local').ok, true);
  assert.equal(needsMigrationConfirm(old), true);
  assert.equal(confirmWithReview(old, 'replace-with-cloud').ok, true);
  assert.equal(needsMigrationConfirm(old), false);
  ok('old save never silently uploaded; explicit review decision required');
}
function REVIEW_CACHE(s){ return s.getItem(REVIEW_KEY); }

// === Defect #2: recoverable failures never retried ===
{
  assert.equal(retryDecision('OFFLINE', 0).retry, true);
  assert.equal(retryDecision('OFFLINE', 0).delayMs, 1000);
  assert.equal(retryDecision('ERROR', 3).delayMs, 8000);
  assert.equal(backoffMs(99), 60000);
  for (const s of HARD_BLOCK) assert.equal(retryDecision(s, 0).retry, false, s);
  assert.equal(retryDecision('SYNCED', 0).retry, false);
  ok('retry policy: backoff on recoverable, no retry on review/conflict/success');
}

// === Defect #3: rejected events were permanently dropped ===
{
  const journal = {pending:[{event_id:'e1',coin_delta:5},{event_id:'e2',coin_delta:-2}], quarantined:[]};
  const out = retainRejected(journal, [{event_id:'e2', reason:'EVENT_CONFLICT'}]);
  assert.equal(out.pending.length, 1);
  assert.equal(out.pending[0].event_id, 'e1');
  assert.equal(out.quarantined.length, 1);
  assert.equal(out.quarantined[0].event_id, 'e2');
  assert.equal(out.quarantined[0].replayable, true);
  ok('rejected event preserved as replayable quarantine, not lost');
}

// === Defect #4: coin two-track never writes back to game key ===
{
  const dev = memory();
  dev.setItem('lrv2.garage.coins', JSON.stringify({coins:100}));
  const events = [];
  const r = bridgeCloudCoins(dev, {...cloudSave, coins_balance:137, coin_rewards:['r1']}, (n,d)=>events.push([n,d]));
  assert.equal(r.ok, true); assert.equal(r.changed, true);
  assert.equal(JSON.parse(dev.getItem('lrv2.garage.coins')).coins, 137);
  assert.deepEqual(JSON.parse(dev.getItem('lrv2.garage.coins')).appliedRewards, ['r1']);
  assert.equal(events[0][0], 'r5-cloud-coins');
  assert.equal(bridgeCloudCoins(dev, {coins_balance:-1}).ok, false);
  ok('cloud authoritative coins bridged to local game key + refresh event');
}

// === End-to-end: two devices, one shared cloud, no double charge ===
{
  const cloud = sharedCloud({...cloudSave, coins_balance:200});
  const devA = memory(), devB = memory();
  const ca = createSyncController(opts(devA, cloud.fetchImpl, 'dev-a'));
  const cb = createSyncController(opts(devB, cloud.fetchImpl, 'dev-b'));
  assert.equal((await ca.join()).status, 'RESTORED');
  assert.equal((await cb.join()).status, 'RESTORED');
  assert.equal(JSON.parse(devA.getItem('lrv2.garage.coins')).coins, 200);
  assert.equal(JSON.parse(devB.getItem('lrv2.garage.coins')).coins, 200);
  // Device A earns +30; device B earns +20 concurrently via stable event ids.
  devA.setItem('lrv2.garage.tx', JSON.stringify([{id:'earn_a_1',kind:'race_reward',amount:30}]));
  devB.setItem('lrv2.garage.tx', JSON.stringify([{id:'earn_b_1',kind:'race_reward',amount:20}]));
  const ra = await ca.sync(), rb = await cb.sync();
  assert.equal(ra.status, 'SYNCED'); assert.equal(rb.status, 'SYNCED');
  const bal = cloud.state.save.coins_balance;
  assert.equal(bal, 250, 'both devices contributions applied once');
  // Re-sync must not double-apply (event_id idempotency).
  await ca.sync(); await cb.sync();
  assert.equal(cloud.state.save.coins_balance, 250);
  // Bridge authoritative balance down to both devices.
  bridgeCloudCoins(devA, cloud.state.save); bridgeCloudCoins(devB, cloud.state.save);
  assert.equal(JSON.parse(devA.getItem('lrv2.garage.coins')).coins, 250);
  assert.equal(JSON.parse(devB.getItem('lrv2.garage.coins')).coins, 250);
  ok('two devices share one cloud: both deltas once, idempotent re-sync, balances converge');
}

// === Transient offline then recovery (retry wrapper behavior) ===
{
  const cloud = sharedCloud({...cloudSave, coins_balance:50});
  let down = true;
  const flaky = async (u,i) => { if (down) throw Error('offline'); return cloud.fetchImpl(u,i); };
  const dev = memory();
  const c = createSyncController(opts(dev, flaky, 'dev-c'));
  assert.equal((await c.join()).status, 'ERROR');
  assert.equal(dev.getItem('lrv2.garage.coins'), null, 'offline must not write local save');
  const d = retryDecision(c.getState()?.status || 'ERROR', 0);
  assert.equal(d.retry, true);
  down = false;
  const c2 = createSyncController(opts(dev, flaky, 'dev-c'));
  assert.equal((await c2.join()).status, 'RESTORED');
  assert.equal(JSON.parse(dev.getItem('lrv2.garage.coins')).coins, 50);
  ok('offline failure preserved local; recoverable retry restores from cloud');
}

console.log(`\nPASS: REWORK-02 P0-1 multidevice regression ${pass}/${pass} checks`);
