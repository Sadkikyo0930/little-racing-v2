/**
 * AGO-WB-REAL-002 REVIEW-K 独立进程子进程：真实网关启动 → HTTP 事件 → 自动落盘 → 退出。
 * 由 test-reviewk-racing-process.mjs 以 node 子进程启动；仅隔离 TEST_FAMILY + 临时 stateFile。
 */
import { createSharedGateway } from '../docs/r5/isolated-shared-gateway.mjs';

const phase = process.env.REVIEWK_PHASE;
const stateFile = process.env.REVIEWK_STATE_FILE;
const gw = createSharedGateway(phase === 'phase1' ? { initialCoins: 1000, stateFile } : { stateFile });
await gw.listen();
const post = (device, body) => fetch(gw.base() + '/v1/racing/save/sync', {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-r5-device': device },
  body: JSON.stringify(body),
}).then(r => r.json());
const get = device => fetch(gw.base() + '/v1/racing/save/get',
  { headers: { 'x-r5-device': device } }).then(r => r.json());

let out = { phase, stateFile };
if (phase === 'phase1') {
  const r = await post('iso-device-mom', { events: [
    { event_id: 'rk-proc-1', kind: 'race_reward', coin_delta: 100,
      payload: { txId: 'rk-proc-1', reason: '比赛奖励' } },
  ] });
  out = { ...out, applied: r.applied_events.length, balance: gw.balance() };
} else if (phase === 'phase2') {
  const conflict = await post('iso-device-grandma', { events: [
    { event_id: 'rk-proc-1', kind: 'grant', coin_delta: 9999 },
  ] });
  const replay = await post('iso-device-ipad', { events: [
    { event_id: 'rk-proc-1', kind: 'race_reward', coin_delta: 100,
      payload: { txId: 'rk-proc-1', reason: '比赛奖励' } },
  ] });
  const devices = {};
  for (const d of ['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad'])
    devices[d] = ((await get(d)).save || {}).coins_balance;
  out = { ...out, conflictApplied: conflict.applied_events.length,
    replayApplied: replay.applied_events.length, balance: gw.balance(), devices };
} else if (phase === 'legacy') {
  const replay = await post('iso-device-grandma', { events: [
    { event_id: 'legacy-proc-1', kind: 'race_reward', coin_delta: 200,
      payload: { txId: 'legacy-proc-1', reason: '比赛奖励' } },
  ] });
  out = { ...out, replayApplied: replay.applied_events.length, balance: gw.balance() };
} else throw new Error('UNKNOWN_PHASE');
await gw.close();
process.stdout.write('REVIEWK_CHILD=' + JSON.stringify(out) + '\n');
