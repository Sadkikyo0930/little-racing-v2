/**
 * AGO-WB-REAL-002 主动推进 —「事务触发」与产品自带 scheduleFamilySync 的重叠关系（测试侧最小增量）
 *
 * 事实来源（生产 main 3b57b7ec，本轮 REST 回读）：
 *  - docs/r5/family-preview.mjs（main blob d76baceb）已导出 scheduleFamilySync()：
 *        export function scheduleFamilySync() {
 *          if (!controller?.joined()) return;
 *          if (!captureQueued) { captureQueued = true;
 *            queueMicrotask(() => { captureQueued = false; controller.capture(); }); }
 *          clearTimeout(timer); timer = setTimeout(() => controller.sync(), 300);
 *        }
 *  - docs/assets/index-Cam3Integrated.js（main blob 81ef8ae9）在每次存档写入 lo() 里调用它：
 *        function lo(e,t){ try { localStorage.setItem(e,t), scheduleFamilySync(); return true } catch { return false } }
 *
 * 因此真实游戏路径本身已经「事务提交即同步」，而 sync-transaction-trigger 是同一件事的第二份实现。
 * 本测试用最小桩把两条路径的时序放在一起，确定性地证明：产品路径先 capture 时，触发器必然被压制。
 * 只做时序归因，不评估线上正确性、不改任何生产代码。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {installSyncTransactionTrigger} from '../docs/r5/sync-transaction-trigger.mjs';

/* 极简可控时钟：把 setTimeout 变成显式推进，避免测试依赖真实等待 */
function clock() {
  let now = 0, seq = 0;
  const timers = new Map(), micro = [];
  return {
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, {at: now + (ms || 0), fn}); return id; },
    clearTimeout: id => timers.delete(id),
    queueMicrotask: fn => micro.push(fn),
    flushMicro: () => { while (micro.length) micro.shift()(); },
    advance: ms => {
      const target = now + ms;
      for (;;) {
        let nextId = null, nextAt = Infinity;
        for (const [id, t] of timers) if (t.at <= target && t.at < nextAt) { nextAt = t.at; nextId = id; }
        if (nextId === null) break;
        const t = timers.get(nextId); timers.delete(nextId); now = t.at; t.fn();
      }
      now = target;
    },
    get t() { return now; },
  };
}

/* 内存存储：键集合最小化，只需被观察的键 */
function memStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    _map: m,
  };
}

/* 控制器桩：pending 只由 capture() 从「新 tx」派生，形状与真实 controller 一致 */
function stubController(storage, {micro} = {}) {
  const seen = new Set();
  const pending = [];
  const calls = {capture: 0, sync: 0};
  return {
    pending: () => pending.slice(),
    capture() {
      calls.capture += 1;
      const raw = storage.getItem('lrv2.garage.tx');
      const txs = raw ? JSON.parse(raw) : [];
      for (const tx of txs) {
        if (seen.has(tx.id)) continue;
        seen.add(tx.id);
        pending.push({event_id: tx.id, coin_delta: tx.amount, kind: tx.kind === 'race' ? 'race_reward' : 'grant'});
      }
    },
    sync() { calls.sync += 1; pending.length = 0; return Promise.resolve({status: 'SYNCED'}); },
    calls,
  };
}

test('O1 只有触发器时：写入 → 120ms 后 capture 产生新事件并 sync（触发器独立可用）', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const trig = installSyncTransactionTrigger({
    controller: ctrl, storage, globalStorage: storage, prefix: '',
    debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
  });
  assert.equal(trig.ok, true);

  storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:a1', amount: 40, kind: 'race'}]));
  assert.equal(ctrl.calls.capture, 0, '写入当下不应 capture');
  c.advance(119);
  assert.equal(ctrl.calls.capture, 0, '去抖窗口内不应 capture');
  c.advance(2);
  assert.equal(ctrl.calls.capture, 1, '120ms 后应 capture 一次');
  assert.equal(ctrl.calls.sync, 1, '有新事件应触发 sync');
  const s = trig.stats();
  assert.equal(s.flushes, 1);
  assert.equal(s.syncs, 1);
  assert.equal(s.suppressed, 0);
});

test('O2 产品路径先 capture（scheduleFamilySync 的 queueMicrotask）时：触发器 flush 必然被压制且不 sync', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const trig = installSyncTransactionTrigger({
    controller: ctrl, storage, globalStorage: storage, prefix: '',
    debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
  });

  // 等价游戏 lo()：先写键，再由产品 scheduleFamilySync 排一个「微任务 capture + 300ms sync」
  storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:b1', amount: 40, kind: 'race'}]));
  c.queueMicrotask(() => ctrl.capture());          // family-preview: queueMicrotask(capture)
  c.setTimeout(() => ctrl.sync(), 300);            // family-preview: setTimeout(sync, 300)

  c.flushMicro();                                  // 产品微任务先跑：事件已进 pending
  assert.equal(ctrl.calls.capture, 1);
  assert.equal(ctrl.pending().length, 1, '事件已被产品路径收进 pending');

  c.advance(120);                                  // 触发器 120ms 去抖到期
  assert.equal(ctrl.calls.capture, 2, '触发器仍会 capture，但找不到新事件');
  const s = trig.stats();
  assert.equal(s.suppressed, 1, '无新事件 → 记为 suppressed');
  assert.equal(s.syncs, 0, '触发器不发起 sync（REVIEW-Q Q7 的 triggerSyncs=0 即此机制）');

  c.advance(181);                                  // 产品 300ms sync 到期
  assert.equal(ctrl.calls.sync, 1, '上云由产品路径完成，不是触发器');
});

test('O3 去抖窗口内页面隐藏（pagehide）时触发器立即结算，不会把事件丢到下一轮', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const listeners = {};
  const fakeGlobal = {
    addEventListener: (n, f) => { (listeners[n] ||= []).push(f); },
    removeEventListener: (n, f) => { listeners[n] = (listeners[n] || []).filter(x => x !== f); },
    localStorage: storage,
  };
  const origGlobal = globalThis.addEventListener;
  const origDoc = globalThis.document;
  globalThis.addEventListener = fakeGlobal.addEventListener;
  globalThis.removeEventListener = fakeGlobal.removeEventListener;
  globalThis.document = {visibilityState: 'visible'};
  try {
    const trig = installSyncTransactionTrigger({
      controller: ctrl, storage, globalStorage: storage, prefix: '',
      debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
    });
    storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:c1', amount: 40, kind: 'race'}]));
    c.advance(50);                                  // 仍在去抖窗口内
    for (const f of listeners.pagehide || []) f();
    assert.equal(ctrl.calls.capture >= 1, true, 'pagehide 应立即 capture');
    assert.equal(trig.stats().syncs, 1, 'pagehide 结算后应有 sync');
    trig.disarm();
  } finally {
    globalThis.addEventListener = origGlobal;
    globalThis.document = origDoc;
  }
});

/* ------------------------------------------------------------------
 * REVIEW-R（收尾）：让位判定 —— 产品 scheduleFamilySync 已排程时，
 * 触发器不得再做任何 capture/sync；未排程时必须仍能兜底。
 * ------------------------------------------------------------------ */
test('O4 产品已排程（handoff）时：触发器 flush 直接让位，不 capture 也不 sync', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const state = {busy: true};                  // 模拟 captureQueued / 300ms 定时器在位
  const trig = installSyncTransactionTrigger({
    controller: ctrl, storage, globalStorage: storage, prefix: '',
    debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
    productSyncScheduled: () => state.busy,
  });
  assert.equal(trig.ok, true);

  storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:d1', amount: 40, kind: 'race'}]));
  c.advance(130);
  const s = trig.stats();
  assert.equal(s.flushes, 1, '去抖到期仍记一次 flush');
  assert.equal(s.handedOff, 1, '记为让位');
  assert.equal(s.suppressed, 0);
  assert.equal(s.syncs, 0, '让位时不得自己 sync');
  assert.equal(ctrl.calls.capture, 0, '让位时连 capture 都不做（零额外开销）');
  assert.equal(ctrl.calls.sync, 0);
});

test('O5 产品未排程时：同一触发器仍能兜底 capture + sync（未削弱原有能力）', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const state = {busy: false};
  const trig = installSyncTransactionTrigger({
    controller: ctrl, storage, globalStorage: storage, prefix: '',
    debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
    productSyncScheduled: () => state.busy,
  });
  storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:e1', amount: 40, kind: 'race'}]));
  c.advance(130);
  assert.equal(ctrl.calls.capture, 1);
  assert.equal(trig.stats().syncs, 1, '产品没接管时触发器兜底同步');
  assert.equal(trig.stats().handedOff, 0);
});

test('O6 同一进程内两种情形交替：让位只发生在产品排程窗口内', () => {
  const c = clock();
  const storage = memStore();
  const ctrl = stubController(storage);
  const state = {busy: true};
  const trig = installSyncTransactionTrigger({
    controller: ctrl, storage, globalStorage: storage, prefix: '',
    debounceMs: 120, setTimer: c.setTimeout, clearTimer: c.clearTimeout,
    productSyncScheduled: () => state.busy,
  });
  storage.setItem('lrv2.garage.tx', JSON.stringify([{id: 'race:f1', amount: 40, kind: 'race'}]));
  c.advance(130);
  assert.equal(trig.stats().handedOff, 1);
  state.busy = false;                           // 产品本次未排程（例如 controller 未就绪）
  storage.setItem('lrv2.garage.tx', JSON.stringify([
    {id: 'race:f1', amount: 40, kind: 'race'}, {id: 'race:f2', amount: 20, kind: 'race'}]));
  c.advance(130);
  const s = trig.stats();
  assert.equal(s.handedOff, 1);
  assert.equal(s.syncs, 1, '第二笔在产品未排程时由触发器兜底');
});
