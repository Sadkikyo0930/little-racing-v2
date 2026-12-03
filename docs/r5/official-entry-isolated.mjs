/**
 * AGO-WB-REAL-002 / RESUME-09-C / P0-1 — 正式入口「隔离受控接线」候选。
 *
 * 主管阻断（7375828792）：候选 diff 仍未见正式入口调用接线，补隔离入口实际调用。
 * 本模块是「真实入口代码路径」的隔离版本：它实际调用 connectControlledSync 创建控制器，
 * 并在每次请求链上经 createControlledFetch 做传输层拒绝重定向——不是仅新增预览模块、也不是
 * 仅静态比较 URL。用它替换/并列于 docs/r5/family-preview.mjs 的预览入口，接线点即 createSyncController。
 *
 * 安全边界（全程保持）：
 *  - 只接 TEST_FAMILY（r5-selftest-family），PRODUCTION_FAMILY 永不作测试夹具；
 *  - base 必须是受控白名单（127.0.0.1/localhost 任意端口、r5-isolated.example.invalid:/r5），生产 tcloudbase 拒绝；
 *  - fetchImpl 必须由调用方注入隔离实现（假 fetch / 本地测试网关），不默认走外网，绝不写生产；
 *  - 迁移确认 + 家长确认 + 设备令牌齐备才开门，缺一 fail-closed；
 *  - 不改 main、不部署、不写生产存档/金币/碎片/权威 ledger。
 */
import {evaluateOfficialGate, connectControlledSync, createControlledFetch} from './official-sync-gate.mjs';
import {TEST_FAMILY, PRODUCTION_FAMILY} from './family-sync-controller.mjs';

/**
 * 正式入口隔离启动：返回 {ok, reason, gate, controller, controlledFetch}。
 * 调用方必须显式传入隔离 fetchImpl 与受控 baseUrl；否则 fail-closed，不创建控制器。
 */
export function bootOfficialEntryIsolated(opts = {}) {
  const base = opts.baseUrl || '';
  const fetchImpl = opts.fetchImpl;
  const gate = evaluateOfficialGate({...opts, baseUrl: base, family: TEST_FAMILY});
  if (!gate.ok) return {ok: false, reason: 'GATE_CLOSED', gate, controller: null};
  if (opts.family && opts.family !== TEST_FAMILY)
    return {ok: false, reason: 'NON_TEST_FAMILY_DENIED', gate, controller: null};
  if (opts.family === PRODUCTION_FAMILY)
    return {ok: false, reason: 'PRODUCTION_FAMILY_DENIED', gate, controller: null};
  const cf = createControlledFetch({baseUrl: base, fetchImpl});
  if (!cf.ok) return {ok: false, reason: 'CONTROLLED_FETCH_' + cf.reason, gate, controller: null};
  const wired = connectControlledSync({...opts, baseUrl: base, family: TEST_FAMILY, fetchImpl});
  if (!wired.connected) return {ok: false, reason: 'WIRE_FAILED', gate, controller: null};
  return {ok: true, reason: 'OFFICIAL_ENTRY_ISOLATED_READY', gate,
    controller: wired.controller, controlledFetch: wired.controlledFetch,
    family: TEST_FAMILY, base: base};
}

/** 供正式入口在存档恢复/同步时调用（真实 controller 方法，非预览桩）。 */
export async function syncOfficialEntryIsolated(entry, retryBlocked = false) {
  if (!entry || !entry.ok || !entry.controller) return {ok: false, reason: 'ENTRY_NOT_READY'};
  const state = await entry.controller.sync({retryBlocked});
  return {ok: state.synced === true, state, controller: entry.controller};
}

export const OFFICIAL_ENTRY_API = 'r5-official-entry-isolated-v1';
