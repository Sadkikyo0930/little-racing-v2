// REWORK-03 / P0-1: retry policy + full-event quarantine + coin bridge.
// REWORK-02 introduced these helpers but they were only called by tests.
// They are now imported and used by family-sync-controller.mjs itself.

/** Statuses safe to retry automatically. DENIED needs re-authorisation; SYNCING is in flight. */
export const RETRYABLE = new Set(['OFFLINE', 'ERROR', 'PENDING']);
export const HARD_BLOCK = new Set([
  'REVIEW_REQUIRED', 'LOCAL_SAVE_REVIEW_REQUIRED', 'EVENT_CONFLICT', 'SYNC_DISABLED_PROD',
  'MIGRATION_NOT_CONFIRMED', 'COINS_INSUFFICIENT',
]);

/** Exponential backoff with cap; deterministic and dependency-free. */
export function backoffMs(attempt, base = 1000, cap = 60000) {
  const n = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(cap, base * (2 ** n));
}

export function retryDecision(status, attempt) {
  if (HARD_BLOCK.has(status)) return {retry: false, reason: 'HARD_BLOCK'};
  if (status === 'DENIED') return {retry: false, reason: 'REAUTH_REQUIRED'};
  if (status === 'SYNCING') return {retry: false, reason: 'IN_FLIGHT'};
  if (!RETRYABLE.has(status)) return {retry: false, reason: 'TERMINAL_OR_SUCCESS'};
  return {retry: true, delayMs: backoffMs(attempt)};
}

/**
 * Keep rejected events in a durable review queue instead of silently dropping
 * them. The FULL event object (payload, coin_delta, txId) is retained, so a
 * parent-approved replay can actually re-submit it. Nothing replays automatically.
 */
export function retainRejected(journal, rejected) {
  const out = {quarantined: [...(journal.quarantined || [])], pending: [...(journal.pending || [])]};
  const ids = new Set(rejected.map(r => r.event_id));
  for (const r of rejected) {
    if (!r?.event_id || out.quarantined.some(q => q.event_id === r.event_id)) continue;
    const full = out.pending.find(e => e.event_id === r.event_id) ||
      (r.event ? JSON.parse(JSON.stringify(r.event)) : null);
    out.quarantined.push({
      event_id: r.event_id, reason: r.reason, at: Date.now(), replayable: !!full,
      event: full ? JSON.parse(JSON.stringify(full)) : null,
      rejection: JSON.parse(JSON.stringify(r)),
    });
  }
  out.pending = out.pending.filter(e => !ids.has(e.event_id));
  return out;
}

/**
 * Parent-approved replay: move complete events back into pending. Requires an
 * explicit approval token; never called automatically by retry/timers.
 */
export function replayRejected(journal, eventIds, approval, verify) {
  // REWORK-04: a real parent-session token is required. When a verifier is
  // supplied (the real controller always supplies one) a bare button string is
  // rejected — only a token validated against the isolated parent session works.
  if (typeof verify === 'function') {
    const v = verify(approval);
    if (!v || !v.ok) return {ok: false, reason: v?.reason || 'PARENT_APPROVAL_REQUIRED', journal};
  } else if (approval !== 'parent-approved') {
    return {ok: false, reason: 'PARENT_APPROVAL_REQUIRED', journal};
  }
  const ids = new Set(eventIds);
  if (!ids.size) return {ok: false, reason: 'NO_EVENT_SELECTED', journal};
  // Preserve join state, seen ids, current vehicle and every other journal field.
  const out = {...journal, quarantined: [...(journal.quarantined || [])], pending: [...(journal.pending || [])]};
  let moved = 0;
  for (const q of out.quarantined) {
    if (!ids.has(q.event_id) || !q.replayable || !q.event) continue;
    if (!out.pending.some(e => e.event_id === q.event_id)) {
      out.pending.push(JSON.parse(JSON.stringify(q.event)));
      moved++;
    }
    q.replayedAt = Date.now();
    q.replayable = false;
  }
  if (!moved) return {ok: false, reason: 'NO_REPLAYABLE_EVENT', journal};
  delete out.blocked;
  return {ok: true, moved, journal: out};
}

/**
 * Two-track coin bridge: cloud authoritative balance -> local game coin key,
 * with an event so the shop snapshot refreshes. Never touches device-private
 * keys and never writes a birthday kart. Called after every successful sync.
 */
export function bridgeCloudCoins(storage, save, emit = () => {}) {
  if (!save || !Number.isSafeInteger(Number(save.coins_balance)) || Number(save.coins_balance) < 0) return {ok: false};
  const coins = Number(save.coins_balance);
  const prev = JSON.parse(storage.getItem('lrv2.garage.coins') || '{}');
  const next = {coins, updatedAt: Date.now(), appliedRewards: Array.isArray(save.coin_rewards) ? save.coin_rewards : (prev.appliedRewards || [])};
  storage.setItem('lrv2.garage.coins', JSON.stringify(next));
  emit('r5-cloud-coins', {coins, source: 'r5-family-sync'});
  return {ok: true, coins, changed: Number(prev.coins || 0) !== coins};
}
