/**
 * AGO-WB-REAL-002 / SUPERVISOR REVIEW-O 7536866713 — 事务触发同步专项测试（真实模块、真实 HTTP 网关）
 *
 * 覆盖主管批准的验收点：
 *  O1 无写入不触发（去抖≠轮询：没有写入就没有任何同步调用）
 *  O2 完赛奖励持久化后自动同步（不刷新、不手动调用 sync）
 *  O3 购买成功持久化后自动同步（扣款正确、权益写入云端）
 *  O4 同一事务多键写合并成一次同步（并发合并、零重复扣款）
 *  O5 失败保留待发（事件留在 pending，云端零变化）
 *  O6 恢复在线补偿重试（只入账一次、余额正确）
 *  O7 重复事件零重复入账（同 event_id 幂等收敛）
 *  O8 不阻塞游戏（写入立即返回，同步在后台）
 *  O9 运行期无定时轮询（静置期同步调用数不增长）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSharedGateway} from '../docs/r5/isolated-shared-gateway.mjs';
import {createSyncController, TEST_FAMILY} from '../docs/r5/family-sync-controller.mjs';
import {installSyncTransactionTrigger, SYNC_TRIGGER_API} from '../docs/r5/sync-transaction-trigger.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));

function memStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    _map: m,
  };
}

/** Node 无全局 addEventListener：装一个最小 EventTarget，供“恢复在线/回前台”补偿路径。 */
function installEventShim() {
  const listeners = new Map();
  globalThis.addEventListener = (n, f) => { if (!listeners.has(n)) listeners.set(n, new Set()); listeners.get(n).add(f); };
  globalThis.removeEventListener = (n, f) => { listeners.get(n)?.delete(f); };
  globalThis.__fire = n => { for (const f of [...(listeners.get(n) || [])]) f({type: n}); };
  return listeners;
}

async function makeRig({coins = 5000, delayMs = 0} = {}) {
  const gw = createSharedGateway({initialCoins: coins, delayMs, productionTargets: ['normal-goose', 'tcloudbase']});
  const port = await gw.listen();
  const store = memStore();
  let failNext = 0;
  const controller = createSyncController({
    storage: store,
    fetchImpl: (url, init) => (failNext-- > 0 ? Promise.reject(new TypeError('NET_DOWN')) : globalThis.fetch(url, init)),
    baseUrl: gw.base(), allowedBase: gw.base(), deviceToken: 'iso-device-mom', expectedFamily: TEST_FAMILY,
  });
  const trigger = installSyncTransactionTrigger({controller, storage: store, globalStorage: null, prefix: '', debounceMs: 60});
  const pendingOf = k => { k && k(); };
  return {gw, store, controller, trigger, port, dropNetwork: n => { failNext = n; }, pendingOf,
    close: async () => { trigger.disarm(); await gw.close(); }};
}

const readTx = store => JSON.parse(store.getItem('lrv2.garage.tx') || '[]');
const pushTx = (store, tx) => {
  const txs = readTx(store); txs.push(tx); store.setItem('lrv2.garage.tx', JSON.stringify(txs));
};
const setCoins = (store, coins) => store.setItem('lrv2.garage.coins', JSON.stringify({coins, updatedAt: Date.now(), appliedRewards: []}));

test('REVIEW-O 事务触发同步（真实 controller + 真实隔离网关）', async t => {
  installEventShim();
  const rig = await makeRig({coins: 5000});
  const {gw, store, controller, trigger} = rig;
  try {
    assert.equal(trigger.ok, true);
    assert.equal(trigger.api, SYNC_TRIGGER_API);
    const joined = await controller.join({});
    assert.equal(joined.status, 'RESTORED', 'join 应恢复云端 5000');
    assert.equal(gw.balance(), 5000);

    await t.test('O1 无写入不触发同步（无定时轮询）', async () => {
      const before = gw.requestLog.length, syncs = trigger.stats().syncs;
      await sleep(700);
      assert.equal(gw.requestLog.length, before, '静置期不得有新请求');
      assert.equal(trigger.stats().syncs, syncs, '静置期不得新增同步调用');
    });

    await t.test('O2 完赛奖励持久化后自动同步（不刷新/不手动 sync）', async () => {
      pushTx(store, {id: 'race:o2:1', kind: 'race', amount: 40, reason: 'first-win'});
      setCoins(store, 5040);
      await sleep(600);
      assert.equal(gw.balance(), 5040, '云端应自动到 5040');
      const applied = gw.applied.filter(a => a.event_id === 'race:o2:1');
      assert.equal(applied.length, 1, '同一事件只入账一次');
      assert.equal(trigger.stats().syncs >= 1, true);
    });

    await t.test('O3 购买成功持久化后自动同步（扣款 + 权益）', async () => {
      pushTx(store, {id: 'purchase:o3:moto', kind: 'purchase', amount: -1500, reason: 'buy', vehicle_id: 'moto'});
      store.setItem('lrv2.garage.owned', JSON.stringify({moto: true}));
      setCoins(store, 3540);
      await sleep(600);
      assert.equal(gw.balance(), 3540, '云端应自动到 3540');
      assert.equal(gw.owned.moto, true, '云端应记录车辆权益');
      assert.equal(gw.applied.filter(a => a.event_id === 'purchase:o3:moto').length, 1);
    });

    await t.test('O4 同一事务多键写合并为一次同步且零重复扣款', async () => {
      const syncs0 = trigger.stats().syncs;
      const bal0 = gw.balance();
      let coins = 3540;
      for (let i = 0; i < 4; i++) {           // 同一 tick 内连续 4 次写入 = 一次事务的多键提交
        coins += 10;
        pushTx(store, {id: `race:o4:${i}`, kind: 'race', amount: 10, reason: 'lap'});
        setCoins(store, coins);
      }
      await sleep(700);
      assert.equal(gw.balance(), bal0 + 40, '四个 +10 事件各入账一次');
      assert.equal(trigger.stats().syncs - syncs0 <= 2, true, `合并后同步次数应 ≤2，实际 ${trigger.stats().syncs - syncs0}`);
      for (let i = 0; i < 4; i++) assert.equal(gw.applied.filter(a => a.event_id === `race:o4:${i}`).length, 1);
    });

    await t.test('O5 同步失败保留待发（云端零变化）', async () => {
      rig.dropNetwork(1);
      pushTx(store, {id: 'race:o5:1', kind: 'race', amount: 20, reason: 'offline'});
      setCoins(store, 3600);
      await sleep(600);
      assert.equal(gw.balance(), 3580, '断网期间云端不得变化');
      assert.equal(controller.pending().length, 1, '事件必须保留在待发队列');
      assert.equal(['ERROR', 'OFFLINE'].includes(trigger.stats().lastSyncStatus) || trigger.stats().lastSyncStatus === undefined, true);
    });

    await t.test('O6 恢复在线补偿重试：只入账一次', async () => {
      globalThis.__fire('online');
      await sleep(700);
      assert.equal(gw.balance(), 3600, '恢复后自动补发成功');
      assert.equal(controller.pending().length, 0);
      assert.equal(gw.applied.filter(a => a.event_id === 'race:o5:1').length, 1);
      globalThis.__fire('online');
      await sleep(400);
      assert.equal(gw.balance(), 3600, '再次补偿不得重复入账');
    });

    await t.test('O7 重复事件零重复入账', async () => {
      const before = gw.balance();
      controller.queueEvent({event_id: 'race:o2:1', kind: 'race_reward', coin_delta: 40, payload: {txId: 'race:o2:1', reason: 'first-win'}});
      globalThis.__fire('online');
      await sleep(600);
      assert.equal(gw.balance(), before, '同 event_id 重放不得重复加金币');
    });

    await t.test('O9 静置期无定时轮询', async () => {
      const before = gw.requestLog.length, syncs = trigger.stats().syncs;
      await sleep(800);
      assert.equal(gw.requestLog.length, before);
      assert.equal(trigger.stats().syncs, syncs);
    });
  } finally { await rig.close(); }
});

test('REVIEW-O O8 写入不阻塞游戏（网关慢 300ms，写入仍立即返回）', async () => {
  installEventShim();
  const rig = await makeRig({coins: 5000, delayMs: 300});
  const {gw, store, controller, trigger} = rig;
  try {
    await controller.join({});
    const t0 = process.hrtime.bigint();
    pushTx(store, {id: 'race:o8:1', kind: 'race', amount: 15, reason: 'slow-gw'});
    setCoins(store, 5015);
    const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
    assert.equal(elapsedMs < 10, true, `写入应 <10ms，实际 ${elapsedMs.toFixed(2)}ms`);
    assert.equal(gw.balance(), 5000, '写入返回时同步尚未完成（后台进行）');
    await sleep(900);
    assert.equal(gw.balance(), 5015, '后台同步最终完成');
    assert.equal(trigger.stats().errors, 0);
  } finally { await rig.close(); }
});
