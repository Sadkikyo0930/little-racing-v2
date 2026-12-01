// REWORK-02 / P0-1 fix #2 + #3: recoverable failures never retried, and
// rejected events were permanently dropped from pending. Pure helpers here are
// used by a wrapper around createSyncController and are directly unit-testable.

/** Statuses that are safe to retry automatically (never REVIEW_REQUIRED/conflict). */
export const RETRYABLE = new Set(['OFFLINE', 'ERROR', 'DENIED', 'PENDING', 'SYNCING']);
export const HARD_BLOCK = new Set([
  'REVIEW_REQUIRED', 'LOCAL_SAVE_REVIEW_REQUIRED', 'EVENT_CONFLICT',
  'SYNC_DISABLED_PROD', 'MIGRATION_NOT_CONFIRMED',
]);

/** Exponential backoff with cap; deterministic and dependency-free. */
export function backoffMs(attempt, base = 1000, cap = 60000) {
  const n = Math.max(0, Math.floor(attempt) || 0);
  return Math.min(cap, base * (2 ** n));
}

export function retryDecision(status, attempt) {
  if (HARD_BLOCK.has(status)) return {retry: false, reason: 'HARD_BLOCK'};
  if (!RETRYABLE.has(status)) return {retry: false, reason: 'TERMINAL_OR_SUCCESS'};
  return {retry: true, delayMs: backoffMs(attempt)};
}

/**
 * Keep rejected events in a durable review queue instead of silently deleting.
 * Dedup by event_id; nothing is replayed automatically (conflicts need a human).
 */
export function retainRejected(journal, rejected) {
  const out = {quarantined: [...(journal.quarantined || [])], pending: [...(journal.pending || [])]};
  const ids = new Set(rejected.map(r => r.event_id));
  for (const r of rejected) {
    if (!out.quarantined.some(q => q.event_id === r.event_id)) {
      out.quarantined.push({event_id: r.event_id, reason: r.reason, at: Date.now(), replayable: true});
    }
  }
  // Remove from pending but preserve a replayable copy in quarantined.
  out.pending = out.pending.filter(e => !ids.has(e.event_id));
  return out;
}

/**
 * Two-track coin bridge: cloud authoritative balance -> local game coin key,
 * with an event so the shop snapshot refreshes. Never touches device-private
 * keys and never writes a birthday kart. Safe to call after every SYNCED.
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
