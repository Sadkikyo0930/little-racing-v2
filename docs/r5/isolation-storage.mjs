// REWORK-05 / P0-1: isolate by REAL namespace/origin, not a bare flag.
// REWORK-04 left resolvePreviewStorage() returning globalThis.localStorage when
// no namespace was declared, so a host that only set the flag still shared the
// production key space. This version FAILS CLOSED: without a declared,
// well-formed namespace the returned view denies every read/write.
export const ISOLATION_FLAG = 'r5.isolation.enabled';
export const NAMESPACE_PATTERN = /^[A-Za-z0-9_-]{6,40}$/;
export const previewSession = globalThis.sessionStorage;

/** Deny-all storage: never touches the real localStorage key space. */
export function denyStorage(reason = 'NO_NAMESPACE') {
  const fail = () => { throw new Error('ISOLATION_DENIED:' + reason); };
  return {getItem: fail, setItem: fail, removeItem: fail, clear: fail, denied: true, reason, _prefix: null};
}

export function declaredNamespace() {
  const ns = globalThis.__R5_PREVIEW_NAMESPACE__;
  return typeof ns === 'string' && NAMESPACE_PATTERN.test(ns) ? ns : null;
}

export function createIsolatedStorage(namespace, backing = globalThis.sessionStorage) {
  if (!NAMESPACE_PATTERN.test(namespace || '')) throw new Error('INVALID_NAMESPACE');
  const prefix = 'r5.isolation.' + namespace + '.';
  return {
    getItem: k => backing.getItem(prefix + k),
    setItem: (k, v) => backing.setItem(prefix + k, String(v)),
    removeItem: k => backing.removeItem(prefix + k),
    clear: () => {
      const keys = Object.keys(backing);
      for (const k of keys) if (k.startsWith(prefix)) backing.removeItem(k);
    },
    _prefix: prefix, _namespace: namespace,
  };
}

/**
 * REWORK-05: the real entry always receives a namespaced view. If no valid
 * namespace is declared it receives a deny-storage, so the controller cannot
 * silently read or write bare production keys (Safari/PWA/private contexts).
 */
export function resolvePreviewStorage() {
  const ns = declaredNamespace();
  if (!ns) return denyStorage('NO_NAMESPACE');
  return createIsolatedStorage(ns, globalThis.localStorage);
}

/**
 * REVIEW-F 兼容导出：official-sync-gate.mjs 从 REWORK-09-A 起 import {previewStorage}，
 * 但本安全基线 isolation-storage 只导出 resolvePreviewStorage/denyStorage。
 * 在无声明命名空间的环境里，返回 fail-closed 的 denyStorage，绝不给裸露的 localStorage。
 */
export const previewStorage = resolvePreviewStorage();

/** Only the explicitly injected isolated origin may supply a namespace. */
export function isolationOrigin() {
  return globalThis.__R5_ISOLATED_ORIGIN__ === true;
}
