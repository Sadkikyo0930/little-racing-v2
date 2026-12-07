/**
 * AGO-WB-REAL-002 / REVIEW-E 赛车真实隔离网关（候选，未合并 main）
 *
 * 面向 SUPERVISOR REVIEW-E 7474774865 的赛车阻断：
 *   - E2/E4 旧测试用假服务直接返回 duplicate_events / 直接改余额，不证明真实事件链路；
 *   - 本模块提供一个真实共享隔离 HTTP 网关：/v1/racing/save/get 与 /v1/racing/save/sync，
 *     服务端持有权威余额 + event_id 账本，按 event_id 幂等应用 coin_delta，
 *     返回 applied_events / duplicate_events，供真实 createSyncController 走完整链路。
 *   - 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；生产 family / 生产 origin 一律拒绝；
 *     只在进程内 Map 保存，进程退出即消失，不写生产存档/金币/权威 ledger。
 */
import http from 'node:http';
import url from 'node:url';

const TEST_FAMILY = 'r5-selftest-family';
const PRODUCTION_FAMILY = 'little-growth-family-001';
const BOUND_DEVICES = new Set(['iso-device-mom', 'iso-device-grandma', 'iso-device-ipad']);

export function createSharedGateway({ port = 0, host = '127.0.0.1', initialCoins = 100, delayMs = 0 } = {}) {
  const ledger = new Set();          // 全局 event_id 权威账本（跨设备共享）
  const applied = [];                // 已应用事件明细
  const requestLog = [];
  let balance = initialCoins;
  let revision = 1;
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://' + host); } catch { res.writeHead(400); return res.end(); }
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const device = String(req.headers['x-r5-device'] || '');
      requestLog.push({ path: u.pathname, device, event_ids: (body.events || []).map(e => e.event_id) });
      const send = (obj, code = 200) => {
        if (res.writableEnded) return;
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(obj));
      };
      // 生产 family / 未绑定设备 / 非隔离路径：默认拒绝
      if (body.family_id === PRODUCTION_FAMILY || !BOUND_DEVICES.has(device)) {
        return send({ status: 'DENIED', error: 'ISOLATED_GATEWAY_DENIED' }, 403);
      }
      if (!u.pathname.endsWith('/v1/racing/save/get') && !u.pathname.endsWith('/v1/racing/save/sync')) {
        return send({ status: 'DENIED', error: 'ISOLATED_GATEWAY_DENIED' }, 403);
      }
      const act = () => {
        if (u.pathname.endsWith('/v1/racing/save/get')) {
          return send({ api: 'r5_racing_save', status: 'OK', revision,
            save: { family_id: TEST_FAMILY, revision, coins_balance: balance,
              current_vehicle: 'red', owned: {}, tx: [] } });
        }
        // sync：按 event_id 幂等应用；重复只记 duplicate，不再改余额
        const applied_events = [], duplicate_events = [], rejected_events = [];
        for (const ev of (body.events || [])) {
          const id = String(ev.event_id || '');
          if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(id)) { rejected_events.push({ event_id: id, reason: 'INVALID_EVENT_ID' }); continue; }
          if (ledger.has(id)) { duplicate_events.push({ event_id: id }); continue; }
          const delta = Number(ev.coin_delta || 0);
          if (!Number.isInteger(delta)) { rejected_events.push({ event_id: id, reason: 'INVALID_DELTA' }); continue; }
          ledger.add(id);
          balance = Math.max(0, balance + delta);
          applied_events.push({ event_id: id });
          applied.push({ event_id: id, delta, device, kind: ev.kind, at: Date.now() });
        }
        revision += 1;
        send({ api: 'r5_racing_save', status: 'APPLIED', revision,
          save: { family_id: TEST_FAMILY, revision, coins_balance: balance,
            current_vehicle: 'red', owned: {}, tx: [] },
          applied_events, duplicate_events, rejected_events });
      };
      return delayMs ? setTimeout(act, delayMs) : act();
    });
  });
  return {
    server, requestLog,
    listen() { return new Promise(r => server.listen(port, host, () => r(server.address().port))); },
    close() { return new Promise(r => { if (server.closeAllConnections) server.closeAllConnections(); server.close(r); }); },
    base() { return 'http://' + host + ':' + (server.address() ? server.address().port : 0) + '/r5'; },
    ledger, applied,
    balance: () => balance,
    revision: () => revision,
  };
}
