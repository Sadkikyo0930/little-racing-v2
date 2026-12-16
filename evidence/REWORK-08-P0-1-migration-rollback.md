# REWORK-08 / P0-1 — 正式入口受控接线候选与迁移/回滚方案（隔离研发，未执行）

## 现状（如实标注）
- REWORK-07 及之前的 `family-preview.mjs` 仅在 `TEST_FAMILY`（r5-selftest-family）+ 注入隔离测试网关下工作；
  正式家庭 `little-growth-family-001` 与生产网关 `*.tcloudbase.com` 从未接线验证。
- 因此：**不宣称「正式同步已修好」**。本轮只提交受控接线候选 + 迁移/回滚方案，未触及生产。

## 受控接线候选（docs/r5/official-sync-gate.mjs）
- `evaluateOfficialGate()` 默认 fail-closed，六项检查全通过才开门：迁移确认、家长确认、
  受控 base 白名单、非生产网关、测试家庭、非生产家庭、设备令牌存在。
- `connectControlledSync()` 即使开门也 **硬编码 expectedFamily=TEST_FAMILY**，
  不接收调用方家庭；生产网关域名 `tcloudbase.com` 显式拒绝。
- 门禁测试 5/5 PASS（默认拒绝 / 缺项拒绝 / 生产网关拒绝 / 生产家庭拒绝 / 硬编码测试家庭）。

## 迁移方案（仅候选，未执行；需主管审核 + 老板批准后方可另行授权执行）
1. 隔离环境用 `TEST_FAMILY` + 受控网关跑通双设备同步、金币双轨、event_id 幂等、revision/CAS 冲突回归（本轮已具备候选门禁）。
2. 家长在正式入口显式确认（`guardian-confirmed`），主管签发迁移确认（`migration-confirmed`）。
3. 在执行窗口内由**独立获批的迁移工单**写入确认键，再由本候选接线；全程不写生产库/权威 ledger，不改 main。
4. 灰度仅观察、不回写旧档；导出待检查记录备份后方可切换。

## 回滚方案
- 任一断言失败/冲突：删除 `migration-confirmed` 与 `guardian-confirmed` 键 -> 门禁立即 fail-closed，
  自动退回「离线，本机进度保留」，不上传旧档。
- `controller.exportPending()` 导出待检查记录；`journal.quarantined` 保留冲突事件供家长检查。
- 本候选为新文件、未改既有入口、未合并 main，回滚=不采用该候选，零生产影响。

## 边界
- 未新增授权/Token/软件/额度；不写生产数据库/存档/金币/碎片/权威 ledger；不合并、不部署；不碰 Issue26。
