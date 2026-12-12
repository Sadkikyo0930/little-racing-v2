// REWORK-02 / P0-1 fix #1: the migration-confirmation gate had NO writer, so
// prepareFamilyPreview() returned true without ever creating the sync controller.
// Reproduces the stale gate safely on the isolated candidate branch (never main).

export const MIGRATION_KEY = 'r5.family-sync.migration-confirmed.v1';
export const REVIEW_KEY = 'r5.family-sync.migration-review.v1';

/** Gate is satisfied only by an explicit, auditable confirmation write. */
export function needsMigrationConfirm(storage) {
  return storage.getItem(MIGRATION_KEY) !== 'true';
}

/**
 * Auto-confirm ONLY when the device has no prior local progress (empty baseline),
 * and record who/what/when. Existing old saves are NEVER auto-confirmed — they
 * stay behind LOCAL_SAVE_REVIEW_REQUIRED so no legacy save is silently uploaded.
 * hasOldProgress is injected to keep this module DOM-free and unit-testable.
 */
export function confirmIsolatedBaseline(storage, hasOldProgress) {
  if (!needsMigrationConfirm(storage)) return {ok: true, already: true};
  if (hasOldProgress(storage)) {
    storage.setItem(REVIEW_KEY, JSON.stringify({at: Date.now(), result: 'LOCAL_SAVE_REVIEW_REQUIRED'}));
    return {ok: false, reason: 'LOCAL_SAVE_REVIEW_REQUIRED'};
  }
  storage.setItem(MIGRATION_KEY, 'true');
  storage.setItem(REVIEW_KEY, JSON.stringify({at: Date.now(), result: 'BASELINE_CONFIRMED', scope: 'isolated-empty-device'}));
  return {ok: true, reason: 'BASELINE_CONFIRMED'};
}

/** Explicit parent/supervisor confirmation for a device that already has a save. */
export function confirmWithReview(storage, decision) {
  if (decision !== 'replace-with-cloud' && decision !== 'keep-local') {
    return {ok: false, reason: 'INVALID_DECISION'};
  }
  const prev = JSON.parse(storage.getItem(REVIEW_KEY) || '{}');
  storage.setItem(REVIEW_KEY, JSON.stringify({...prev, at: Date.now(), decision}));
  if (decision === 'replace-with-cloud') storage.setItem(MIGRATION_KEY, 'true');
  else storage.removeItem(MIGRATION_KEY);
  return {ok: true, reason: decision};
}
