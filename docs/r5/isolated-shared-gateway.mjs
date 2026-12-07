/**
 * AGO-WB-REAL-002 / REVIEW-F 赛车真实隔离网关（候选，未合并 main）
 *
 * 响应 SUPERVISOR REVIEW-F 7477287736 对 0262e515 的安全回退阻断：
 *   1. 严格 allowlist：真实 r5-family-sync 契约「family_id 由服务端从设备绑定表取得、客户端不发送」，
 *      因此权威 family 由 x-r5-device 绑定表映射为 TEST_FAMILY；只有「绑定设备 + 未显式声明冲突 family
 *      + 隔离路径 + 非生产 origin」才放行。显式声明 PRODUCTION_FAMILY 或任意其他 family、未绑定设备、
 *      未知路径、生产 origin 一律 403（旧版只拒 production，未绑定 family_id 会漏过）。
 *   2. event_id 冲突：同一 event_id 再次出现时比较规范化 payload 指纹；不同 → rejected_events(EVENT_CONFLICT)
 *      + existing_event_conflicts++，绝不再简单当 duplicate 静默通过。
 *   3. 负余额：balance + delta < 0 时拒绝事件，不截断到 0 后仍确认入账。
 *   4. 拒绝事件留存：rejected_events 附 reason，供 controller retainRejected 隔离留存。
 *
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；服务端进程内 Map，进程退出即消失；
 * 不写生产存档/金币/权威 ledger；生产 origin 目标端点可注入并断言零请求。
 */
import http from 'node:http';
import { VEHICLE_CATALOG, BIRTHDAY_IDS, extractVehicleId, expectedPurchaseDelta } from './racing-vehicle-catalog.mjs';

export const TEST_FAMILY = 'r5-selftest-family';
export const PRODUCTION_FAMILY = 'little-growth-family-001';
const DEVICE_BINDINGS = Object.freeze({
  'iso-device-mom': TEST_FAMILY,
  'iso-device-grandma': TEST_FAMILY,
  'iso-device-ipad': TEST_FAMILY,
});
const PRODUCTION_ORIGINS = ['normal-goose', 'tcloudbase.com'];

// REVIEW-G: 真实契约白名单。kind 来自 r5-family-sync.mjs 的 TX_KIND 映射值；
// 车辆来自本地 garage 的真实可建车种（生日车由客户端剔除，服务端同样拒）。
const VALID_KINDS = Object.freeze(['race_reward', 'purchase', 'grant', 'story_reward', 'fragment_change', 'item_grant']);
// REVIEW-H: 用车库真实目录替换臆造 KNOWN_VEHICLES；价格由目录权威校验。
const KNOWN_VEHICLES = Object.freeze(Object.keys(VEHICLE_CATALOG));
const MAX_DELTA = 1000000;

/** 稳定规范化 payload 指纹：检测同 id 不同 payload。
 * REVIEW-G: 顶层 vehicle 也纳入指纹（此前未纳入，导致同 id 改车辆不判冲突）。 */
function fingerprint(ev) {
  const norm = {
    coin_delta: Number(ev.coin_delta || 0),
    kind: String(ev.kind || ''),
    vehicle: (ev && ev.vehicle !== undefined) ? String(ev.vehicle) : null,
    payload: (ev.payload && typeof ev.payload === 'object') ? ev.payload : {},
  };
  const stable = v => (v && typeof v === 'object' && !Array.isArray(v))
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : JSON.stringify(v);
  return stable(norm);
}

export function createSharedGateway({ port = 0, host = '127.0.0.1', initialCoins = 100, delayMs = 0,
  productionTargets = [] } = {}) {
  const ledger = new Map();          // event_id -> 规范化 payload 指纹（跨设备共享权威账本）
  const applied = [];                // 已应用事件明细
  const conflicts = [];              // 同 id 不同 payload 冲突记录
  const stableAdjudications = [];    // REVIEW-H: 稳定裁定记录（同 id 冲突 / 同车重复），判一次留一次痕
  const requestLog = [];
  const productionHits = [];         // 任何指向生产目标的请求都记录（应为零）
  let balance = initialCoins;
  let revision = 1;
  const owned = {};                  // 车辆购买权益（服务端权威）
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://' + (req.headers.host || host)); } catch { res.writeHead(400); return res.end(); }
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const device = String(req.headers['x-r5-device'] || '');
      const hostHeader = String(req.headers.host || '');
      requestLog.push({ path: u.pathname, host: hostHeader, device,
        event_ids: (Array.isArray(body.events) ? body.events : []).map(e => e && e.event_id) });
      for (const pt of productionTargets) {
        if (hostHeader.includes(pt)) productionHits.push({ path: u.pathname, host: hostHeader });
      }
      const send = (obj, code = 200) => {
        if (res.writableEnded) return;
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(obj));
      };
      // 严格 allowlist：权威 family 由绑定设备映射，客户端仅可省略或声明匹配的 family
      const declared = body.family_id;
      const boundFamily = DEVICE_BINDINGS[device];
      if (!boundFamily) return send({ status: 'DENIED', error: 'DEVICE_NOT_BOUND' }, 403);
      if (declared !== undefined && declared !== null && declared !== TEST_FAMILY)
        return send({ status: 'DENIED', error: declared === PRODUCTION_FAMILY ? 'PRODUCTION_FAMILY_DENIED' : 'FAMILY_NOT_ALLOWLISTED' }, 403);
      if (PRODUCTION_ORIGINS.some(p => hostHeader.includes(p)))
        return send({ status: 'DENIED', error: 'PRODUCTION_ORIGIN_DENIED' }, 403);
      const isGet = u.pathname.endsWith('/v1/racing/save/get');
      const isSync = u.pathname.endsWith('/v1/racing/save/sync');
      if (!isGet && !isSync) return send({ status: 'DENIED', error: 'PATH_NOT_ALLOWLISTED' }, 403);
      const act = () => {
        const save = () => ({ family_id: TEST_FAMILY, revision, coins_balance: balance,
          current_vehicle: 'red', owned: { ...owned }, tx: [] });
        if (isGet) return send({ api: 'r5_racing_save', status: 'OK', revision, save: save() });
        const applied_events = [], duplicate_events = [], rejected_events = [];
        let conflictCount = 0;
        for (const ev of (Array.isArray(body.events) ? body.events : [])) {
          const id = String((ev && ev.event_id) || '');
          if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(id)) { rejected_events.push({ event_id: id, reason: 'INVALID_EVENT_ID' }); continue; }
          const fp = fingerprint(ev || {});
          if (ledger.has(id)) {
            if (ledger.get(id) === fp) { duplicate_events.push({ event_id: id }); continue; }
            conflictCount += 1;
            conflicts.push({ event_id: id, stored: ledger.get(id), incoming: fp, device, at: Date.now() });
            // REVIEW-H: 同 id 变 payload 的稳定裁定——一旦冲突永久拒绝该 id，不再入账。
            stableAdjudications.push({ event_id: id, decision: 'EVENT_CONFLICT_PERMANENT_REJECT', at: Date.now() });
            rejected_events.push({ event_id: id, reason: 'EVENT_CONFLICT' });
            continue;
          }
          // REVIEW-G: 按真实契约校验 kind / delta / 未知车辆，不再接受任意 kind/delta。
          const kind = String((ev && ev.kind) || '');
          if (!VALID_KINDS.includes(kind)) { rejected_events.push({ event_id: id, reason: 'INVALID_KIND' }); continue; }
          const delta = Number((ev && ev.coin_delta) || 0);
          if (!Number.isInteger(delta) || Math.abs(delta) > MAX_DELTA) { rejected_events.push({ event_id: id, reason: 'INVALID_DELTA' }); continue; }
          // 余额检查必须先于车辆校验，保持 REVIEW-F F5 语义（负余额拒绝而非车辆错误）。
          if (balance + delta < 0) { rejected_events.push({ event_id: id, reason: 'BALANCE_WOULD_GO_NEGATIVE' }); continue; }
          // REVIEW-H: 车辆身份来自真实事件的承载字段（syncEventId / reason / vehicle_id），
          // 且按真实车型目录校验；生日车客户端即剔除，服务端同样拒。
          const vehicleId = extractVehicleId(ev);
          if (vehicleId && BIRTHDAY_IDS.includes(String(vehicleId))) {
            rejected_events.push({ event_id: id, reason: 'BIRTHDAY_VEHICLE_DENIED' }); continue;
          }
          if (kind === 'purchase') {
            if (!vehicleId || !KNOWN_VEHICLES.includes(String(vehicleId))) {
              rejected_events.push({ event_id: id, reason: 'UNKNOWN_VEHICLE' }); continue;
            }
            // REVIEW-H: 购买 delta 必须严格等于真实目录标价的负数；零/正 delta 一律拒。
            const expected = expectedPurchaseDelta(vehicleId);
            if (expected === null) {
              rejected_events.push({ event_id: id, reason: 'VEHICLE_NOT_PURCHASABLE' }); continue;
            }
            if (delta !== expected) {
              rejected_events.push({ event_id: id, reason: 'PURCHASE_PRICE_MISMATCH', expected, received: delta }); continue;
            }
            // REVIEW-G: 同车重复购买（不同 event_id）不得重复扣款——按服务端 owned 权益判重。
            // REVIEW-H: 稳定裁定记录——每次判重都留痕，且判重发生在入账前，防同 id 变 payload 再入账。
            if (owned[String(vehicleId)] === true) {
              stableAdjudications.push({ event_id: id, vehicle: String(vehicleId), decision: 'VEHICLE_ALREADY_OWNED', at: Date.now() });
              duplicate_events.push({ event_id: id, reason: 'VEHICLE_ALREADY_OWNED' }); continue;
            }
          }
          ledger.set(id, fp);
          balance = balance + delta;
          if (delta < 0 && kind === 'purchase' && vehicleId) owned[String(vehicleId)] = true;
          applied_events.push({ event_id: id });
          applied.push({ event_id: id, delta, device, kind: ev && ev.kind, vehicle: ev && ev.vehicle, at: Date.now() });
        }
        revision += 1;
        send({ api: 'r5_racing_save', status: 'APPLIED', revision, save: save(),
          applied_events, duplicate_events, rejected_events, existing_event_conflicts: conflictCount });
      };
      return delayMs ? setTimeout(act, delayMs) : act();
    });
  });
  return {
    server, requestLog, ledger, applied, conflicts, stableAdjudications, productionHits, owned,
    listen() { return new Promise(r => server.listen(port, host, () => r(server.address().port))); },
    close() { return new Promise(r => { if (server.closeAllConnections) server.closeAllConnections(); server.close(r); }); },
    base() { return 'http://' + host + ':' + (server.address() ? server.address().port : 0) + '/r5'; },
    balance: () => balance,
    revision: () => revision,
  };
}
