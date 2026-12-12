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
 * REVIEW-I（本轮，7483217015）：
 *   - stableAdjudications 此前只 push 数组、入口从不查；重复购买/被拒事件未登记 ledger，
 *     同一 event_id 换 payload / 改 kind / 还原后可能重新入账。本轮新增**权威裁定索引**
 *     adjudications（id -> 终端裁定），入口先查该索引：一旦 id 被裁定 APPLIED 或
 *     PERMANENT_REJECT，任何后续同 id 变化都零新增入账；所有终端分支（应用/重复/冲突/
 *     拒绝/重复购买）都落索引，索引成为唯一权威来源。
 *   - 重启恢复：exportState() 导出可序列化权威状态，createSharedGateway({initialState})
 *     重建索引/账本/余额/权益，证明重启后同 id 改 payload 仍零入账（非手工注入 Map 冒充）。
 *
 * CROSS-DEVICE-MERGE（本轮）：此前 save() 完全不返回 patch 字段（story/study/claims/...），
 * sync 也忽略 body.patch —— 等于「跨设备记录合并」在隔离契约里根本没有落地，任何一方都测不到。
 * 本轮补齐 patch 应用，并显式支持两种服务端语义（patchMode）供 A/B：
 *   'replace' —— 最小实现：patch 里有该字段就整块替换（生产语义未验证，属于待排除的风险模型）
 *   'union'   —— 契约文档语义：单调 map/数组按并集合并
 * 两种模式下 chapter 状态都只前进（幂等单调闸门），owned 都取并集（权益单调）。
 * 全程 TEST_FAMILY + 127.0.0.1 + 隔离设备令牌；服务端进程内 Map，进程退出即消失（重启用
 * exportState/initialState 显式恢复，模拟服务端持久化）；不写生产存档/金币/权威 ledger；
 * 生产 origin 目标端点可注入并断言零请求。
 */
import http from 'node:http';
import { VEHICLE_CATALOG, BIRTHDAY_IDS, extractVehicleId, expectedPurchaseDelta } from './racing-vehicle-catalog.mjs';
import { VERDICTS, REJECT_REASONS, loadState, atomicWriteState } from './racing-persistent-state.mjs';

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
  productionTargets = [], initialState = null, stateFile = null, patchMode = 'union' } = {}) {
  // REVIEW-I 重启恢复：从 initialState 重建权威状态；未提供则从空开始。initialState 只来自
  // 本隔离网关自己的 exportState()，不接受外部伪造的生产 ledger。
  // REVIEW-J: stateFile 注入时优先从磁盘自动恢复（真实进程重启），并迁移旧 ledger；
  // 显式 initialState 仅在未提供 stateFile 时使用。两者都只接受本隔离网关自己的状态。
  const diskState = stateFile ? loadState(stateFile) : null;
  const S = diskState || (initialState && typeof initialState === 'object' ? initialState : {});
  const ledger = new Map(Array.isArray(S.ledger) ? S.ledger : []);  // event_id -> 规范化 payload 指纹
  // REVIEW-I 权威裁定索引：id -> { decision, fingerprint, at }。入口先查，一次裁定终身有效。
  // decision ∈ APPLIED / REJECTED_PERMANENT。重复购买/被拒事件也落此索引，杜绝同 id 变 payload 再入账。
  const adjudications = new Map(Array.isArray(S.adjudications) ? S.adjudications : []);
  const applied = Array.isArray(S.applied) ? [...S.applied] : [];                // 已应用事件明细
  const conflicts = Array.isArray(S.conflicts) ? [...S.conflicts] : [];          // 同 id 不同 payload 冲突记录
  const stableAdjudications = Array.isArray(S.stableAdjudications) ? [...S.stableAdjudications] : [];
  const requestLog = [];
  const productionHits = [];         // 任何指向生产目标的请求都记录（应为零）
  let balance = Number.isInteger(S.balance) ? S.balance : initialCoins;
  let revision = Number.isInteger(S.revision) ? S.revision : 1;
  const owned = (S.owned && typeof S.owned === 'object') ? { ...S.owned } : {};  // 车辆权益（服务端权威）
  // patch 字段（跨设备合并对象）。缺省全空，等价于「服务端从未收到过任何 patch」。
  const CH_RANK = { idle: 0, playing: 1, done: 2 };
  const isObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  const patchFields = {
    story: isObj(S.patchFields && S.patchFields.story) ? { ...S.patchFields.story } : {},
    study: isObj(S.patchFields && S.patchFields.study) ? { ...S.patchFields.study } : {},
    achievements: isObj(S.patchFields && S.patchFields.achievements) ? { ...S.patchFields.achievements } : {},
    reward_ledger: isObj(S.patchFields && S.patchFields.reward_ledger) ? { ...S.patchFields.reward_ledger } : {},
    claims: Array.isArray(S.patchFields && S.patchFields.claims) ? [...S.patchFields.claims] : [],
    coin_rewards: Array.isArray(S.patchFields && S.patchFields.coin_rewards) ? [...S.patchFields.coin_rewards] : [],
    chapter1_state: (S.patchFields && CH_RANK[S.patchFields.chapter1_state]) !== undefined ? S.patchFields.chapter1_state : 'idle',
    chapter2_state: (S.patchFields && CH_RANK[S.patchFields.chapter2_state]) !== undefined ? S.patchFields.chapter2_state : 'idle',
    current_vehicle: (S.patchFields && typeof S.patchFields.current_vehicle === 'string') ? S.patchFields.current_vehicle : 'red',
  };
  const claimKey = x => (isObj(x) && x.id !== undefined) ? 'id:' + String(x.id) : 'v:' + JSON.stringify(x);
  const unionArr = (a, b) => {
    const seen = new Set(), out = [];
    for (const x of [...a, ...b]) { const k = claimKey(x); if (!seen.has(k)) { seen.add(k); out.push(x); } }
    return out;
  };
  const unionMap = (a, b) => {
    // union 模式：键并集；同键数值取大、布尔取或、其余以 a（已有）为基、b 仅在缺失时补
    const out = { ...a };
    for (const k of Object.keys(b)) {
      if (!(k in out)) { out[k] = b[k]; continue; }
      const x = out[k], y = b[k];
      if (typeof x === 'number' && typeof y === 'number') out[k] = Math.max(x, y);
      else if (typeof x === 'boolean' || typeof y === 'boolean') out[k] = Boolean(x) || Boolean(y);
      else if (isObj(x) && isObj(y)) out[k] = unionMap(x, y);
      else if (Array.isArray(x) && Array.isArray(y)) out[k] = unionArr(x, y);
    }
    return out;
  };
  const applyPatch = patch => {
    const P = isObj(patch) ? patch : {};
    const applied = {};
    for (const field of ['story', 'study', 'achievements', 'reward_ledger']) {
      if (!isObj(P[field])) continue;
      patchFields[field] = patchMode === 'replace' ? { ...P[field] } : unionMap(patchFields[field], P[field]);
      applied[field] = patchMode;
    }
    for (const field of ['claims', 'coin_rewards']) {
      if (!Array.isArray(P[field])) continue;
      patchFields[field] = patchMode === 'replace' ? [...P[field]].slice(-60) : unionArr(patchFields[field], P[field]).slice(-60);
      applied[field] = patchMode;
    }
    // chapter 只前进不后退（两种模式一致，契约里是单调闸门）
    for (const field of ['chapter1_state', 'chapter2_state']) {
      const next = P[field];
      if (CH_RANK[next] === undefined) continue;
      if (CH_RANK[next] >= CH_RANK[patchFields[field]]) patchFields[field] = next;
      applied[field] = 'monotonic';
    }
    // 车辆权益单调：patch.owned 只增不减；生日车一律拒
    if (isObj(P.owned)) {
      for (const [id, v] of Object.entries(P.owned)) {
        if (!v || BIRTHDAY_IDS.includes(String(id))) continue;
        owned[String(id)] = true;
      }
      applied.owned = 'union';
    }
    if (typeof P.current_vehicle === 'string' && P.current_vehicle && !BIRTHDAY_IDS.includes(P.current_vehicle)) {
      patchFields.current_vehicle = P.current_vehicle;
      applied.current_vehicle = 'replace';
    }
    return applied;
  };
  // 入口唯一裁定：只要该 id 已有终局裁定，任何后续请求零新增入账（即使 payload/kind 改写/还原）。
  const terminalVerdict = (id, r) => adjudications.get(id) || null;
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
      // E2E 夹具：本文件仅用于 tests/，页面与网关不同端口时需要 CORS 头；
      // 只加传输层头，不改任何合并/校验语义。
      const send = (obj, code = 200) => {
        if (res.writableEnded) return;
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8',
          'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-r5-device',
          'access-control-allow-methods': 'POST,OPTIONS' });
        res.end(JSON.stringify(obj));
      };
      if (req.method === 'OPTIONS') return send({ status: 'PREFLIGHT_OK' });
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
          current_vehicle: patchFields.current_vehicle, owned: { ...owned }, tx: [],
          story: { ...patchFields.story }, study: { ...patchFields.study },
          achievements: { ...patchFields.achievements }, reward_ledger: { ...patchFields.reward_ledger },
          claims: [...patchFields.claims], coin_rewards: [...patchFields.coin_rewards],
          chapter1_state: patchFields.chapter1_state, chapter2_state: patchFields.chapter2_state });
        if (isGet) return send({ api: 'r5_racing_save', status: 'OK', revision, save: save() });
        const applied_events = [], duplicate_events = [], rejected_events = [];
        let conflictCount = 0;
        // REVIEW-I: 每个 terminal 分支都落权威裁定索引——id 一旦裁定，终身不变；入口先查。
        const settle = (id, decision, fp) => {
          adjudications.set(id, { decision, fingerprint: fp, originalAppliedFp: fp, at: Date.now() });
          if (decision === VERDICTS.APPLIED) ledger.set(id, fp); // 向后兼容 ledger 导出
        };
        const reject = (id, fp, reason, extra) => {
          settle(id, VERDICTS.PERMANENT_REJECT, fp);
          rejected_events.push({ event_id: id, reason, ...(extra || {}) });
        };
        const patchApplied = applyPatch(body.patch);
        for (const ev of (Array.isArray(body.events) ? body.events : [])) {
          const id = String((ev && ev.event_id) || '');
          if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(id)) { rejected_events.push({ event_id: id, reason: 'INVALID_EVENT_ID' }); continue; }
          const fp = fingerprint(ev || {});
          // ---- REVIEW-I 入口权威裁定：任何已裁定 id 后续零新增入账 ----
          const prior = adjudications.get(id);
          if (prior) {
            if (prior.decision === VERDICTS.APPLIED && prior.fingerprint === fp) {
              duplicate_events.push({ event_id: id }); continue;             // 真重复：幂等收敛
            }
            if (prior.decision === VERDICTS.APPLIED) {
              // REVIEW-J: 冲突降级为 REJECTED_PERMANENT（保持 REVIEW-I 终态语义），但保留
              // originalAppliedFp + fromApplied 标记。篡改 payload 被拒并零入账；原始 payload
              // 重放时命中下方 REJECTED_PERMANENT 分支的「源自已入账且指纹一致」→ duplicate
              // 幂等确认，客户端队列可收敛。全程零新增入账、不重复扣款。
              conflictCount += 1;                                              // 已入账 id 变 payload → 冲突
              conflicts.push({ event_id: id, stored: prior.fingerprint, incoming: fp, device, at: Date.now() });
              stableAdjudications.push({ event_id: id, decision: 'EVENT_CONFLICT_PERMANENT_REJECT', at: Date.now() });
              adjudications.set(id, { decision: VERDICTS.PERMANENT_REJECT, fingerprint: prior.fingerprint,
                originalAppliedFp: prior.originalAppliedFp || prior.fingerprint, fromApplied: true, at: Date.now() });
              rejected_events.push({ event_id: id, reason: REJECT_REASONS.EVENT_CONFLICT }); continue;
            }
            // REJECTED_PERMANENT：校验拒绝/重复购买过的 id，改 kind/payload/还原也零新增入账。
            // REVIEW-J: 唯一例外——源自已入账(fromApplied)且重放指纹===originalAppliedFp 的
            // 原始 payload，作为 duplicate 幂等确认（队列收敛），仍然零新增入账/不重复扣款。
            // 其余（含从未入账的被拒 id）一律 EVENT_CONFLICT 永久拒绝。
            if (prior.fromApplied && prior.originalAppliedFp && prior.originalAppliedFp === fp) {
              duplicate_events.push({ event_id: id }); continue;              // 原始重放收敛
            }
            stableAdjudications.push({ event_id: id, decision: 'REJECTED_ID_REPLAY_REJECT', at: Date.now() });
            rejected_events.push({ event_id: id, reason: REJECT_REASONS.EVENT_CONFLICT }); continue;
          }
          // REVIEW-G: 按真实契约校验 kind / delta / 未知车辆，不再接受任意 kind/delta。
          const kind = String((ev && ev.kind) || '');
          if (!VALID_KINDS.includes(kind)) { reject(id, fp, 'INVALID_KIND'); continue; }
          const delta = Number((ev && ev.coin_delta) || 0);
          if (!Number.isInteger(delta) || Math.abs(delta) > MAX_DELTA) { reject(id, fp, 'INVALID_DELTA'); continue; }
          // 余额检查必须先于车辆校验，保持 REVIEW-F F5 语义（负余额拒绝而非车辆错误）。
          if (balance + delta < 0) { reject(id, fp, 'BALANCE_WOULD_GO_NEGATIVE'); continue; }
          // REVIEW-H: 车辆身份来自真实事件的承载字段（syncEventId / reason / vehicle_id），
          // 且按真实车型目录校验；生日车客户端即剔除，服务端同样拒。
          const vehicleId = extractVehicleId(ev);
          if (vehicleId && BIRTHDAY_IDS.includes(String(vehicleId))) { reject(id, fp, 'BIRTHDAY_VEHICLE_DENIED'); continue; }
          if (kind === 'purchase') {
            if (!vehicleId || !KNOWN_VEHICLES.includes(String(vehicleId))) { reject(id, fp, 'UNKNOWN_VEHICLE'); continue; }
            // REVIEW-H: 购买 delta 必须严格等于真实目录标价的负数；零/正 delta 一律拒。
            const expected = expectedPurchaseDelta(vehicleId);
            if (expected === null) { reject(id, fp, 'VEHICLE_NOT_PURCHASABLE'); continue; }
            if (delta !== expected) { reject(id, fp, 'PURCHASE_PRICE_MISMATCH', { expected, received: delta }); continue; }
            // REVIEW-G: 同车重复购买（不同 event_id）不得重复扣款——按服务端 owned 权益判重。
            // REVIEW-I: 重复购买 id 必须落 REJECTED_PERMANENT 索引，杜绝后续同 id 改 kind 入账。
            if (owned[String(vehicleId)] === true) {
              settle(id, VERDICTS.PERMANENT_REJECT, fp);
              stableAdjudications.push({ event_id: id, vehicle: String(vehicleId), decision: 'VEHICLE_ALREADY_OWNED', at: Date.now() });
              duplicate_events.push({ event_id: id, reason: 'VEHICLE_ALREADY_OWNED' }); continue;
            }
          }
          // 通过全部校验 → 唯一入账点，并登记 APPLIED 权威裁定。
          settle(id, VERDICTS.APPLIED, fp);
          balance = balance + delta;
          if (delta < 0 && kind === 'purchase' && vehicleId) owned[String(vehicleId)] = true;
          applied_events.push({ event_id: id });
          applied.push({ event_id: id, delta, device, kind: ev && ev.kind, vehicle: ev && ev.vehicle, at: Date.now() });
        }
        revision += 1;
        // REVIEW-J: 状态变更后自动原子落盘（注入 stateFile 时）。真实进程重启可从磁盘恢复，
        // 不再依赖手工 exportState/initialState 快照。落盘在响应前完成，保证确认即持久。
        if (stateFile) atomicWriteState(stateFile, {
          ledger: [...ledger.entries()],
          adjudications: [...adjudications.entries()],
          applied: applied.map(x => ({ ...x })),
          conflicts: conflicts.map(x => ({ ...x })),
          stableAdjudications: stableAdjudications.map(x => ({ ...x })),
          balance, revision, owned: { ...owned }, patchFields: JSON.parse(JSON.stringify(patchFields)),
        });
        send({ api: 'r5_racing_save', status: 'APPLIED', revision, save: save(), patch_applied: patchApplied,
          patch_mode: patchMode, applied_events, duplicate_events, rejected_events,
          existing_event_conflicts: conflictCount });
      };
      return delayMs ? setTimeout(act, delayMs) : act();
    });
  });
  return {
    server, requestLog, ledger, adjudications, applied, conflicts, stableAdjudications, productionHits, owned,
    listen() { return new Promise(r => server.listen(port, host, () => r(server.address().port))); },
    close() { return new Promise(r => { if (server.closeAllConnections) server.closeAllConnections(); server.close(r); }); },
    base() { return 'http://' + host + ':' + (server.address() ? server.address().port : 0) + '/r5'; },
    balance: () => balance,
    revision: () => revision,
    // REVIEW-I 重启恢复：导出权威裁定索引 + 账本 + 余额 + 权益，供新网关 initialState 重建。
    // 全部来自本隔离进程内存，不含生产 ledger；序列化后回读，证明同 id 变更零入账。
    exportState() {
      return {
        ledger: [...ledger.entries()],
        adjudications: [...adjudications.entries()],
        applied: applied.map(x => ({ ...x })),
        conflicts: conflicts.map(x => ({ ...x })),
        stableAdjudications: stableAdjudications.map(x => ({ ...x })),
        balance, revision, owned: { ...owned }, patchFields: JSON.parse(JSON.stringify(patchFields)),
      };
    },
    patchFields: () => JSON.parse(JSON.stringify(patchFields)),
    patchMode: () => patchMode,
  };
}
