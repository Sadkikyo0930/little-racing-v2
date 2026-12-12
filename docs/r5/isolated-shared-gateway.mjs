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
  productionTargets = [], initialState = null, stateFile = null,
  /* REVIEW-RF（仅测试侧，默认 off = 现有行为逐字节不变）：
     真实生产服务端是否对 expected_revision 做 CAS 未知（F4a/b 合同待主管裁决），
     因此这里**不自定业务语义**，只提供一个可显式开启的 strict 模式，用来验证客户端
     既有「REVISION_CONFLICT → 重新 GET → 用新 revision 重试」这条真实代码路径。 */
  expectedRevisionMode = 'off',
  /* CONFLICT-CAS（2026-12-12，仅测试侧）：默认 'off' = 与上一版逐字节相同——patch 照旧被
     忽略、save() 不多任何字段。只有显式 'union' 时才把客户端上传的 patch 落到服务端
     「其它字段」里，用于验证「并发冲突重试后不丢对方新增的剧情/学习记录」。
     该文件只在隔离夹具/验收工具里被引用，不参与发布清单。 */
  patchMode = 'off',
  /* 初始服务端字段（仅测试侧）：用于验证「服务端已有剧情/学习记录、两台设备各自新增不同键」
     的并集语义是否真的成立。默认 null = 不预置，行为与上一版一致。 */
  initialFields = null } = {}) {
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
  const conflictRejections = [];     // REVIEW-RF：strict CAS 下被拒的期望 revision（应为可控少量）
  let balance = Number.isInteger(S.balance) ? S.balance : initialCoins;
  let revision = Number.isInteger(S.revision) ? S.revision : 1;
  const owned = (S.owned && typeof S.owned === 'object') ? { ...S.owned } : {};  // 车辆权益（服务端权威）
  /* CONFLICT-CAS：服务端侧「其余字段」（story/study/claims/... 来自客户端 patch）。
     patchMode='off' 时恒为空对象 → save() 不附加任何键，与上一版响应逐字节相同。 */
  const fields = (S.fields && typeof S.fields === 'object' && !Array.isArray(S.fields)) ? { ...S.fields }
    : (initialFields && typeof initialFields === 'object' && !Array.isArray(initialFields)
      ? JSON.parse(JSON.stringify(initialFields)) : {});
  /* 仅测试侧的确定性故障注入（不改变正常路径）：
       dropNextSync      —— 先真实提交（余额/裁定/落盘/revision 全部生效），再丢掉响应连接，
                            复现「服务端已入账但客户端只看到网络错误」；
       advanceBeforeCas  —— 在 CAS 判定前把 revision 前进一格，复现「另一台设备在 GET 与 POST
                            之间提交」，用于验证客户端冲突重试次数上限与「不假报成功」。 */
  const testCtl = { dropNextSync: 0, advanceBeforeCas: 0 };
  const committedDrops = [];
  const unionArr = (cur, inc) => {
    const out = [...cur];
    for (const v of inc) if (!out.some(x => JSON.stringify(x) === JSON.stringify(v))) out.push(v);
    return out;
  };
  const mergePatch = (patch) => {
    if (patchMode === 'off' || !patch || typeof patch !== 'object' || Array.isArray(patch)) return;
    for (const k of Object.keys(patch)) {
      if (k === 'owned' || k === 'current_vehicle' || k === 'revision' || k === 'family_id') continue;
      const v = patch[k];
      if (v === undefined) continue;
      const cur = fields[k];
      if (Array.isArray(v)) fields[k] = Array.isArray(cur) ? unionArr(cur, v) : v.slice();
      else if (v && typeof v === 'object') fields[k] = { ...(cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {}), ...v };
      else fields[k] = v;
    }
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
      const send = (obj, code = 200) => {
        if (res.writableEnded) return;
        res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(obj));
      };
      // 严格 allowlist：权威 family 由绑定设备映射，客户端仅可省略或声明匹配的 family
      const declared = body.family_id;
      /* 仅本机故障注入控制面：必须显式带 x-r5-test-ctl: 1，且只绑回环地址；不绑定任何设备令牌。
         该端点永不参与任何游戏链路，只被无人值守探针从 Node 侧调用（放在设备绑定校验之前）。 */
      if (u.pathname.endsWith('/v1/racing/test/ctl')) {
        if (req.headers['x-r5-test-ctl'] !== '1') return send({ status: 'DENIED', error: 'TEST_CTL_HEADER_REQUIRED' }, 403);
        if (Number.isInteger(body.drop_next_sync)) testCtl.dropNextSync = Math.max(0, body.drop_next_sync);
        if (Number.isInteger(body.advance_before_cas)) testCtl.advanceBeforeCas = Math.max(0, body.advance_before_cas);
        return send({ status: 'OK', ctl: { ...testCtl } });
      }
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
        /* REVIEW-RF：strict CAS 在**任何入账/落盘之前**判定，冲突时零写入、零 revision 递增。
           只在客户端显式给了整数 expected_revision 时生效；缺失则按原行为放行。 */
        if (!isGet && expectedRevisionMode === 'strict') {
          if (testCtl.advanceBeforeCas > 0) {
            testCtl.advanceBeforeCas -= 1;
            revision += 1;                       // 模拟「另一台设备刚刚提交」
          }
          if (Number.isInteger(body.expected_revision) && body.expected_revision !== revision) {
            conflictRejections.push({ device, expected: body.expected_revision, actual: revision, at: Date.now() });
            return send({ api: 'r5_racing_save', status: 'REVISION_CONFLICT', revision,
              error: 'REVISION_CONFLICT', save: null });
          }
        }
        const save = () => {
          const out = { family_id: TEST_FAMILY, revision, coins_balance: balance,
            current_vehicle: 'red', owned: { ...owned }, tx: [] };
          /* patchMode='off' 时 fields 恒空 → 不多任何键，与上一版逐字节相同 */
          if (patchMode !== 'off') for (const k of Object.keys(fields)) out[k] = fields[k];
          return out;
        };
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
        mergePatch(body.patch);
        if (process.env.R5_GW_DEBUG) {
          const p = body.patch || {};
          process.stderr.write('[gw] ' + device + ' patch=' + JSON.stringify(Object.keys(p)) +
            ' story=' + JSON.stringify(p.story) + ' events=' + (Array.isArray(body.events) ? body.events.length : 0) +
            ' expected=' + body.expected_revision + ' rev=' + revision + '\n');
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
          conflictRejections: conflictRejections.map(x => ({ ...x })),
          balance, revision, owned: { ...owned }, fields: { ...fields },
        });
        /* 仅测试侧：真实提交已全部完成（余额/裁定/落盘/revision），此刻丢掉响应连接，
           使客户端只看到网络错误——用于验证「响应丢失后重试同 event_id 不重复入账」。 */
        if (testCtl.dropNextSync > 0) {
          testCtl.dropNextSync -= 1;
          committedDrops.push({ device, revision, balance, at: Date.now() });
          try { res.socket.destroy(); } catch { /* ignore */ }
          return;
        }
        send({ api: 'r5_racing_save', status: 'APPLIED', revision, save: save(),
          applied_events, duplicate_events, rejected_events, existing_event_conflicts: conflictCount });
      };
      return delayMs ? setTimeout(act, delayMs) : act();
    });
  });
  return {
    server, requestLog, ledger, adjudications, applied, conflicts, stableAdjudications, productionHits, owned,
    conflictRejections, expectedRevisionMode,
    listen() { return new Promise(r => server.listen(port, host, () => r(server.address().port))); },
    close() { return new Promise(r => { if (server.closeAllConnections) server.closeAllConnections(); server.close(r); }); },
    base() { return 'http://' + host + ':' + (server.address() ? server.address().port : 0) + '/r5'; },
    balance: () => balance,
    revision: () => revision,
    fields: () => ({ ...fields }),
    conflictRejectionsList: () => [...conflictRejections],
    committedDrops: () => [...committedDrops],
    testCtl: () => ({ ...testCtl }),
    // REVIEW-I 重启恢复：导出权威裁定索引 + 账本 + 余额 + 权益，供新网关 initialState 重建。
    // 全部来自本隔离进程内存，不含生产 ledger；序列化后回读，证明同 id 变更零入账。
    exportState() {
      return {
        ledger: [...ledger.entries()],
        adjudications: [...adjudications.entries()],
        applied: applied.map(x => ({ ...x })),
        conflicts: conflicts.map(x => ({ ...x })),
        stableAdjudications: stableAdjudications.map(x => ({ ...x })),
        conflictRejections: conflictRejections.map(x => ({ ...x })),
        balance, revision, owned: { ...owned }, fields: { ...fields },
      };
    },
  };
}
