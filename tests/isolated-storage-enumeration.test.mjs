/**
 * AGO-WB-REAL-002 — 隔离存储视图的「枚举面」回归（2026-12-13）
 *
 * 缺陷（真实浏览器实测）：`createIsolatedStorage()` 原先只实现 get/set/remove/clear，
 * **没有 length 与 key(i)**，而备份/恢复页是照 Web Storage 接口写的：
 *   审计表 `for(i<localStorage.length) localStorage.key(i)`、导出、重置清前缀全走枚举。
 * → length 为 undefined，循环一次都不进，页面显示「本机暂无存档」、导出 0 条、重置清除 0 个键，
 *   而且全流程没有任何报错（B1 探针在修之前拿到的就是 keys:0，页面文案仍是「恢复成功」）。
 * 本测试把「视图必须像真 Storage 一样可枚举」钉住，避免再退化。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIsolatedStorage, denyStorage, NAMESPACE_PATTERN,
} from '../docs/r5/isolation-storage.mjs';

/** 一个真实 Storage 的最小替身（带 length/key，与浏览器 Web Storage 同接口） */
function backingStore(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m); },
  };
}

const NS = 'iso-enum-test';

test('S1 length 只数本命名空间的键，key(i) 返回去前缀的逻辑键', () => {
  const backing = backingStore({
    'lrv2.garage.coins': '{"coins":1}',                          // 裸产品键，不得计入
    ['r5.isolation.' + NS + '.lrv2.garage.coins']: '{"coins":500}',
    ['r5.isolation.' + NS + '.lrv2.garage.tx']: '[]',
    ['r5.isolation.other-ns.lrv2.garage.coins']: '{"coins":9}',  // 别的命名空间，不得计入
  });
  const view = createIsolatedStorage(NS, backing);
  assert.equal(view.length, 2);
  const keys = [];
  for (let i = 0; i < view.length; i++) keys.push(view.key(i));
  assert.deepEqual(keys.sort(), ['lrv2.garage.coins', 'lrv2.garage.tx']);
  assert.equal(view.key(2), null);
  assert.equal(view.key(-1), null);
  assert.equal(view.getItem('lrv2.garage.coins'), '{"coins":500}', '读到的必须是本命名空间的值');
});

test('S2 页面式枚举（readAll 的真实写法）能拿到条目 —— 修之前这里恒为 0', () => {
  const backing = backingStore({ ['r5.isolation.' + NS + '.a']: '1', ['r5.isolation.' + NS + '.b']: '2' });
  const view = createIsolatedStorage(NS, backing);
  const rows = [];
  for (let i = 0; i < view.length; i++) {
    const k = view.key(i);
    if (!k) continue;
    rows.push({ key: k, value: view.getItem(k) });
  }
  assert.equal(rows.length, 2, '枚举必须真正进循环（缺 length 时 rows 恒为 0）');
  assert.deepEqual(rows.map(r => r.key).sort(), ['a', 'b']);
});

test('S3 clear 只清本命名空间，裸键与别的命名空间原样保留', () => {
  const backing = backingStore({
    'lrv2.garage.coins': 'bare',
    ['r5.isolation.' + NS + '.x']: '1',
    ['r5.isolation.other-ns.x']: '2',
  });
  const view = createIsolatedStorage(NS, backing);
  view.clear();
  const dump = backing.dump();
  assert.equal(dump['r5.isolation.' + NS + '.x'], undefined);
  assert.equal(dump['lrv2.garage.coins'], 'bare');
  assert.equal(dump['r5.isolation.other-ns.x'], '2');
  assert.equal(view.length, 0);
});

test('S4 setItem/removeItem 后 length 与 key 立即同步', () => {
  const backing = backingStore();
  const view = createIsolatedStorage(NS, backing);
  assert.equal(view.length, 0);
  view.setItem('k1', 1);
  view.setItem('k2', '{"a":2}');
  assert.equal(view.length, 2);
  assert.deepEqual([view.key(0), view.key(1)].sort(), ['k1', 'k2']);
  view.removeItem('k1');
  assert.equal(view.length, 1);
  assert.equal(view.getItem('k2'), '{"a":2}', '字符串原样存取');
  view.setItem('k3', { a: 3 });
  assert.equal(view.getItem('k3'), '[object Object]', '按真 Storage 语义 String(v)，不偷偷 JSON 化');
});

test('S5 denyStorage 枚举面返回空（不抛错），读写仍然 fail-closed', () => {
  const denied = denyStorage('NO_NAMESPACE');
  assert.equal(denied.length, 0);
  assert.equal(denied.key(0), null);
  assert.throws(() => denied.getItem('x'), /ISOLATION_DENIED/);
  assert.throws(() => denied.setItem('x', 1), /ISOLATION_DENIED/);
});

test('S6 命名空间规则未被放宽', () => {
  assert.equal(NAMESPACE_PATTERN.test('iso-enum-test'), true);
  assert.equal(NAMESPACE_PATTERN.test('ab'), false);
  assert.throws(() => createIsolatedStorage('ab', backingStore()), /INVALID_NAMESPACE/);
});
