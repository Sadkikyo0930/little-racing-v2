/**
 * AGO-WB-REAL-002 / REWORK-08 / P0-1 — 正式入口「受控接线候选」（隔离研发，不触生产）
 *
 * 背景：REWORK-07 时 family-preview.mjs 仅允许 TEST_FAMILY 与注入的隔离测试网关，
 *       不能据此宣称「正式同步已修好」。本模块给出若将来切换到正式入口时所需的
 *       受控接线门禁；默认 fail-closed，未获全部显式授权时绝不创建控制器、绝不触生产。
 *
 * 安全边界：
 *   - 不写生产数据库/正式存档/金币/碎片/权威 ledger；不改 main；不部署。
 *   - PRODUCTION_FAMILY 永不作为测试夹具；隔离测试家庭白名单才允许接线。
 *   - 迁移确认 + 家长确认 + 受控 base + 设备令牌四项齐备，缺一即拒绝。
 *   - 完整迁移/回滚方案见 evidence/REWORK-08-P0-1-migration-rollback.md。
 */
import {createSyncController, TEST_FAMILY, PRODUCTION_FAMILY} from './family-sync-controller.mjs';
import {previewStorage} from './isolation-storage.mjs';
import {getDevice} from './grant.mjs';

const MIGRATION_KEY = 'r5.family-sync.migration-confirmed.v1';
const GUARDIAN_KEY = 'r5.family-sync.guardian-confirmed.v1';
// 受控网关：仅隔离测试网关白名单；生产 tcloudbase 域名显式拒绝。
const CONTROLLED_BASES = Object.freeze(['http://127.0.0.1', 'http://localhost', 'https://r5-isolated.example.invalid/r5']);
const PRODUCTION_HOST = /(^|\.)tcloudbase\.com$/i;

export function evaluateOfficialGate(opts = {}) {
  const storage = opts.storage || previewStorage;
  const base = opts.baseUrl || '';
  const family = opts.family || TEST_FAMILY;
  const deviceToken = opts.deviceToken !== undefined ? opts.deviceToken : getDevice();
  const checks = {
    migrationConfirmed: storage.getItem(MIGRATION_KEY) === 'true',
    guardianConfirmed: storage.getItem(GUARDIAN_KEY) === 'true',
    controlledBase: !!base && CONTROLLED_BASES.some(b => base.startsWith(b)),
    notProductionGateway: !PRODUCTION_HOST.test(new URLSafeHost(base)),
    testFamilyOnly: family === TEST_FAMILY,
    notProductionFamily: family !== PRODUCTION_FAMILY,
    deviceTokenPresent: !!deviceToken,
  };
  const ok = Object.values(checks).every(Boolean);
  return {ok, checks, family, base: base || null,
    reason: ok ? 'GATE_OPEN_ISOLATED_ONLY' : 'GATE_CLOSED_FAIL_CLOSED'};
}

function URLSafeHost(base) {
  try { return new URL(base).hostname; } catch { return ''; }
}

/**
 * 受控接线：门禁通过才创建隔离控制器；任何情况下都不使用 PRODUCTION_FAMILY，
 * 不触碰生产网关。返回 {connected, controller, gate}。
 */
export function connectControlledSync(opts = {}) {
  const gate = evaluateOfficialGate(opts);
  if (!gate.ok) return {connected: false, controller: null, gate};
  const controller = createSyncController({
    storage: opts.storage || previewStorage,
    deviceToken: opts.deviceToken !== undefined ? opts.deviceToken : getDevice(),
    expectedFamily: TEST_FAMILY,          // 硬编码测试家庭，绝不接收调用方传入的生产家庭
    baseUrl: opts.baseUrl,                // 必须为受控隔离网关白名单
    onStatus: opts.onStatus || (() => {}),
    onRestore: opts.onRestore || (() => {}),
  });
  return {connected: true, controller, gate};
}
