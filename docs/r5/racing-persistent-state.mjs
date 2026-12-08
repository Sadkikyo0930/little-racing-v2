/**
 * AGO-WB-REAL-002 / REVIEW-J 赛车 P0-1 隔离持久状态（候选，未合并 main）
 * 响应 SUPERVISOR REVIEW-J 7503080900 第 1 项：
 *   - exportState/initialState 此前只是显式快照模拟，不是真实进程持久化。本模块提供
 *     atomicWriteState（临时文件 + fsync + rename）与 loadState，网关可注入 stateFile
 *     自动原子落盘，独立进程重启后从磁盘恢复，而非手工把 Map 塞回内存。
 *   - 旧 ledger（无 adjudications）迁移：旧版 exportState 只有 ledger(event_id->fp)，
 *     直接用 initialState 恢复会让这些 id 在新网关被当作新事件重新入账。migrateLegacyState
 *     从 ledger 重建权威裁定索引（APPLIED + fingerprint + originalAppliedFp）。
 *   - 契约统一：VERDICTS / REJECT_REASONS 是终端裁定与拒绝 reason 的唯一来源，
 *     消除文档称 ID_PERMANENT_REJECT / EVENT_CONFLICT_PERMANENT_REJECT 而实际返回
 *     EVENT_CONFLICT 的口径分裂（值保持既有测试契约不变）。
 * 全程隔离：stateFile 由测试注入临时目录，不写生产存档/金币/权威 ledger。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 终端裁定契约唯一来源。值保持既有测试断言不变，仅统一命名口径。 */
export const VERDICTS = Object.freeze({
  APPLIED: 'APPLIED',
  PERMANENT_REJECT: 'REJECTED_PERMANENT',
  MIGRATED_APPLIED: 'APPLIED',
});
/** 拒绝 reason 契约唯一来源。EVENT_CONFLICT 是对外统一 reason。 */
export const REJECT_REASONS = Object.freeze({
  EVENT_CONFLICT: 'EVENT_CONFLICT',
  ORIGINAL_REPLAY_SETTLED: 'ORIGINAL_REPLAY_SETTLED',
  INVALID_EVENT_ID: 'INVALID_EVENT_ID',
  DEVICE_NOT_BOUND: 'DEVICE_NOT_BOUND',
});

/**
 * 旧 ledger 迁移：仅当 adjudications 缺失/为空而 ledger 非空时，从 ledger 重建索引。
 * 每条 ledger [id, fp] → adjudications [id, {decision:APPLIED, fingerprint:fp,
 * originalAppliedFp:fp, at:0, migrated:true}]，防旧 id 重启后重复入账。
 */
export function migrateLegacyState(state) {
  if (!state || typeof state !== 'object') return state;
  const out = { ...state };
  const ledger = Array.isArray(out.ledger) ? out.ledger : [];
  const hasAdj = Array.isArray(out.adjudications) && out.adjudications.length > 0;
  if (!hasAdj && ledger.length) {
    out.adjudications = ledger.map(([id, fp]) => [id, {
      decision: VERDICTS.APPLIED,
      fingerprint: fp,
      originalAppliedFp: fp,
      at: 0,
      migrated: true,
    }]);
  }
  return out;
}

/** 原子落盘：写临时文件 → fsync → rename，避免进程中断留下半截 JSON。 */
export function atomicWriteState(filePath, state) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + '.tmp.' + process.pid + '.' + Math.random().toString(36).slice(2);
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, JSON.stringify(state));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
  return filePath;
}

/** 读盘并迁移旧状态。文件不存在返回 null（首次启动）。 */
export function loadState(filePath, { migrate = true } = {}) {
  let raw;
  try { raw = fs.readFileSync(filePath, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  const state = JSON.parse(raw);
  return migrate ? migrateLegacyState(state) : state;
}
