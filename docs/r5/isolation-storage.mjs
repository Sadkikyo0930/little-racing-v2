// REWORK-03: explicit isolation boundary. The game entry uses localStorage,
// but the sync controller may only be created when an isolated-test marker is
// present. createIsolatedStorage() gives harnesses a namespaced, independent
// storage so Safari/PWA/private-mode containers cannot silently share keys.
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
