/**
 * AGO-WB-REAL-002 / REVIEW-RG（RF-F2）— 同步队列「合法排除 vs 真无效」隔离测试。
 *
 * 修复目标（主管 7605091655「同步最小收尾」项内）：一条按设计永不上送的生日车事件，
 * 不得把整机同步永久锁在 REVIEW_REQUIRED。
 *
 * 口径：全部在 Node 内跑真实 docs/r5 模块（createSyncController / eventsFromTxDetailed /
 * classifyTx），只注入内存 storage + 不会被调用的 fetchImpl；不联网、不写生产、不改 main。
 *
 * 用法：node --test tests/reviewrg-sync-capture.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyncController, TEST_FAMILY, JOURNAL} from '../docs/r5/family-sync-controller.mjs';
import {eventsFromTx, eventsFromTxDetailed, classifyTx, TX_SKIP_REASONS} from '../docs/r5/r5-family-sync.mjs';

const memory = (initial = {}) => {
  const m = new Map(Object.entries(initial));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
};
const put = (storage, key, value) => storage.setItem(key, JSON.stringify(value));
const get = (storage, key) => JSON.parse(storage.getItem(key) || 'null');
const BIRTHDAY_TX = {id: 'tx_birthday_1', kind: 'grant', amount: 0, reason: '生日礼物 birthday-star-6', at: Date.now()};
const INVALID_TX = {id: 'tx 带空格与表情🎂', kind: 'grant', amount: 0, reason: '脏数据'};
const RACE_TX = {id: 'tx_race_1', kind: 'race', amount: 30, reason: '离线完赛', at: Date.now()};

function joinedController(storage, txs, journalExtra = {}) {
  put(storage, 'lrv2.garage.coins', {coins: 5030, updatedAt: Date.now(), appliedRewards: []});
  put(storage, 'lrv2.garage.tx', txs);
  put(storage, JOURNAL, {joined: true, seen: [], pending: [], current: 'red', currentDirty: false,
    quarantined: [], ...journalExtra});
  // fetchImpl 故意抛错：本测试只验 capture 分类，任何网络调用都算回归。
  return createSyncController({
    storage, expectedFamily: TEST_FAMILY, baseUrl: 'http://127.0.0.1:1/r5', deviceToken: 'iso-device-mom',
    fetchImpl: async () => { throw new Error('NETWORK_MUST_NOT_BE_USED_IN_CAPTURE_TEST'); },
  });
}

test('RG-1 生日车事件按设计不上送，但绝不阻塞队列（RF-F2 主症）', () => {
  const storage = memory();
  const ctl = joinedController(storage, [BIRTHDAY_TX]);
  ctl.capture();
  assert.equal(ctl.blocked(), null, '合法排除不得置 blocked');
  assert.equal(ctl.quarantined().length, 0, '不得进 quarantined');
  assert.equal(ctl.excluded().length, 1, '应记录到 excluded 供审计');
  assert.equal(ctl.excluded()[0].reason, TX_SKIP_REASONS.BIRTHDAY_EXCLUDED);
  assert.equal(ctl.pending().length, 0, '生日车不产生上送事件');
  assert.deepEqual(get(storage, JOURNAL).seen, ['tx_birthday_1'], '已见集合推进，不再重复评估');
});

test('RG-2 生日车 + 真实比赛事件混排：比赛事件照常入队并可同步', () => {
  const storage = memory();
  const ctl = joinedController(storage, [BIRTHDAY_TX, RACE_TX]);
  ctl.capture();
  assert.equal(ctl.blocked(), null);
  assert.equal(ctl.pending().length, 1, '比赛事件必须照常入队');
  assert.equal(ctl.pending()[0].event_id, 'tx_race_1');
  assert.equal(ctl.pending()[0].coin_delta, 30);
  assert.equal(ctl.excluded().length, 1);
});

test('RG-3 真正的无效 tx 仍然进 quarantined 并置 REVIEW_REQUIRED（安全语义不回退）', () => {
  const storage = memory();
  const ctl = joinedController(storage, [INVALID_TX]);
  ctl.capture();
  assert.equal(ctl.blocked(), 'REVIEW_REQUIRED');
  assert.equal(ctl.quarantined().length, 1);
  assert.equal(ctl.quarantined()[0].reason, TX_SKIP_REASONS.INVALID_TX_ID);
  assert.equal(ctl.excluded().length, 0);
});

test('RG-4 历史 journal 自愈：旧的「生日车被误判 LOCAL_EVENT_INVALID + blocked」升级后自动解除', () => {
  const storage = memory();
  // 模拟修复前写入磁盘的 journal（现场就是这种状态卡住的）
  put(storage, JOURNAL, {joined: true, seen: ['tx_birthday_1'], pending: [], current: 'red',
    currentDirty: false, blocked: 'REVIEW_REQUIRED',
    quarantined: [{event: BIRTHDAY_TX, reason: 'LOCAL_EVENT_INVALID', at: 1}]});
  put(storage, 'lrv2.garage.tx', [BIRTHDAY_TX]);
  const ctl = createSyncController({storage, expectedFamily: TEST_FAMILY,
    baseUrl: 'http://127.0.0.1:1/r5', deviceToken: 'iso-device-mom',
    fetchImpl: async () => { throw new Error('NO_NETWORK'); }});
  assert.equal(ctl.blocked(), null, '合法排除导致的 blocked 必须自愈');
  assert.equal(ctl.quarantined().length, 0);
  assert.equal(ctl.excluded().length, 1);
  assert.equal(get(storage, JOURNAL).blocked, undefined, 'journal 落盘也已清除 blocked');
});

test('RG-5 历史 journal 里真正被服务端拒的记录不得被自愈逻辑误放行', () => {
  const storage = memory();
  put(storage, JOURNAL, {joined: true, seen: [], pending: [], current: 'red', currentDirty: false,
    blocked: 'REVIEW_REQUIRED',
    quarantined: [{event: {event_id: 'tx_p1', kind: 'purchase', coin_delta: -1, payload: {txId: 'tx_p1'}},
      reason: 'PURCHASE_PRICE_MISMATCH', at: 1}]});
  const ctl = createSyncController({storage, expectedFamily: TEST_FAMILY,
    baseUrl: 'http://127.0.0.1:1/r5', deviceToken: 'iso-device-mom',
    fetchImpl: async () => { throw new Error('NO_NETWORK'); }});
  assert.equal(ctl.blocked(), 'REVIEW_REQUIRED', '服务端拒绝记录保持原处置');
  assert.equal(ctl.quarantined().length, 1);
  assert.equal(ctl.excluded().length, 0);
});

test('RG-6 eventsFromTx 与 eventsFromTxDetailed 事件逐字段一致（对外契约不变）', () => {
  const txs = [RACE_TX, {id: 'tx_buy_1', kind: 'purchase', amount: -1500, reason: '购买车辆 frag_common', vehicle_id: 'frag_common'},
    BIRTHDAY_TX, INVALID_TX, {id: 'tx_frac_1', kind: 'nonsense', amount: 0, reason: '未知 kind'}];
  assert.deepEqual(eventsFromTx(txs), eventsFromTxDetailed(txs).events);
  const kinds = txs.map(t => classifyTx(t).outcome);
  assert.deepEqual(kinds, ['event', 'event', 'birthday_excluded', 'invalid', 'event']);
});
