// REWORK-05 / P0-1: isolate by REAL namespace/origin, not a bare flag.
// REWORK-04 left resolvePreviewStorage() returning globalThis.localStorage when
// no namespace was declared, so a host that only set the flag still shared the
// production key space. This version FAILS CLOSED: without a declared,
// well-formed namespace the returned view denies every read/write.
export const ISOLATION_FLAG = 'r5.isolation.enabled';
export const NAMESPACE_PATTERN = /^[A-Za-z0-9_-]{6,40}$/;
export const previewSession = globalThis.sessionStorage;

/** Deny-all storage: never touches the real localStorage key space.
 *  枚举面（length/key）返回 0/null 而不是抛错：备份/恢复页打开时只是「扫一遍」，
 *  抛错会让整页崩掉；返回空枚举等价于「本机没有可枚举存档」，仍是 fail-closed（读不到任何键）。 */
export function denyStorage(reason = 'NO_NAMESPACE') {
  const fail = () => { throw new Error('ISOLATION_DENIED:' + reason); };
  return {getItem: fail, setItem: fail, removeItem: fail, clear: fail,
    get length() { return 0; }, key: () => null,
    denied: true, reason, _prefix: null};
}

export function declaredNamespace() {
  const ns = globalThis.__R5_PREVIEW_NAMESPACE__;
  return typeof ns === 'string' && NAMESPACE_PATTERN.test(ns) ? ns : null;
}

export function createIsolatedStorage(namespace, backing = globalThis.sessionStorage) {
  if (!NAMESPACE_PATTERN.test(namespace || '')) throw new Error('INVALID_NAMESPACE');
  const prefix = 'r5.isolation.' + namespace + '.';
  /** 真实 Storage 的键列表：优先用 Web Storage 官方 length/key()，没有就退回 Object.keys */
  const backingKeys = () => {
    if (backing && typeof backing.length === 'number' && typeof backing.key === 'function') {
      const out = [];
      for (let i = 0; i < backing.length; i++) { const k = backing.key(i); if (typeof k === 'string') out.push(k); }
      return out;
    }
    return Object.keys(backing || {});
  };
  const namespacedKeys = () => backingKeys().filter(k => typeof k === 'string' && k.startsWith(prefix))
    .map(k => k.slice(prefix.length));
  return {
    getItem: k => backing.getItem(prefix + k),
    setItem: (k, v) => backing.setItem(prefix + k, String(v)),
    removeItem: k => backing.removeItem(prefix + k),
    clear: () => {
      for (const k of namespacedKeys()) backing.removeItem(prefix + k);
    },
    /* 2026-12-13：本视图此前只实现了 get/set/remove/clear，**没有 length 与 key(i)**。
     * 备份/恢复页（docs/backup-restore.html）是照 Web Storage 接口写的：审计表用
     * `localStorage.length` + `localStorage.key(i)` 枚举，重置清前缀也靠 length 遍历。
     * 视图缺这两项 → length 为 undefined → 循环一次都不进 → 「本机暂无存档 / 导出 0 条 /
     * 重置清除 0 个键」：页面上一切看着正常，实际什么都没做（真实浏览器实测 keys=0）。
     * 补成忠实视图：length 只数本命名空间的键，key(i) 返回**去掉前缀的逻辑键**。 */
    get length() { return namespacedKeys().length; },
    key(i) {
      const names = namespacedKeys();
      return (i >= 0 && i < names.length) ? names[i] : null;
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
