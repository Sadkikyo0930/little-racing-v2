// REWORK-04: explicit isolation boundary, now wired into the REAL browser entry.
// REWORK-03 left previewStorage bound directly to globalThis.localStorage and
// createIsolatedStorage used only by harnesses. The isolated browser host sets
// globalThis.__R5_PREVIEW_NAMESPACE__; when present the sync controller receives
// a namespaced view, so Safari/PWA/private-mode contexts cannot silently share
// keys with the real game save. Production context (no marker) stays fail-closed
// in family-preview.mjs and never reaches this storage.
export const ISOLATION_FLAG = 'r5.isolation.enabled';
export const previewStorage = globalThis.localStorage;
export const previewSession = globalThis.sessionStorage;
export function createIsolatedStorage(namespace, backing = globalThis.sessionStorage) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(namespace || '')) throw new Error('INVALID_NAMESPACE');
  const prefix = 'r5.isolation.' + namespace + '.';
  return {
    getItem: k => backing.getItem(prefix + k),
    setItem: (k, v) => backing.setItem(prefix + k, String(v)),
    removeItem: k => backing.removeItem(prefix + k),
    clear: () => { for (const k of Object.keys(backing)) if (k.startsWith(prefix)) backing.removeItem(k); },
    _prefix: prefix,
  };
}
/**
 * REWORK-04: the real entry calls this instead of using previewStorage blindly.
 * If an isolated host namespace is declared, all controller keys are namespaced;
 * otherwise the legacy previewStorage is returned (keeps the game's own save
 * keys visible for the standalone SELFTEST harness, which sets no namespace).
 */
export function resolvePreviewStorage() {
  const ns = globalThis.__R5_PREVIEW_NAMESPACE__;
  if (typeof ns === 'string' && ns) return createIsolatedStorage(ns, globalThis.localStorage);
  return previewStorage;
}
