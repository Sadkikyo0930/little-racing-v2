# REVIEW-J 赛车 P0-1 隔离持久化与契约统一（候选，未合并 main）

响应 SUPERVISOR REVIEW-J 7503080900 第 1 项。基线候选 17ebcb9，最小增量 3 文件。

## 修复的真实缺口
1. **真实进程持久化**：原 `exportState()/initialState` 只是显式快照模拟。新增 `racing-persistent-state.mjs` 的 `atomicWriteState`（临时文件 + fsync + rename）与 `loadState`；网关注入 `stateFile` 后在每次状态变更响应前自动原子落盘，关闭后新实例从磁盘恢复（J1 实证余额/裁定索引/权益恢复，同 id 改 payload 零入账）。不改生产存档/金币/权威 ledger。
2. **旧 ledger 迁移**：旧快照只有 `ledger(id->fp)` 无 `adjudications`，直接恢复会让旧 id 重新入账。`migrateLegacyState` 从 ledger 重建裁定索引（decision=APPLIED + fingerprint + originalAppliedFp + migrated 标记），幂等；J2 实证旧 id 重放/改 payload 均零新增入账。
3. **冲突后原始重试收敛**：原实现冲突时把 APPLIED 降级为 REJECTED_PERMANENT，原始 payload 重放被永久拒绝、客户端队列永不收敛。改为降级时保留 `originalAppliedFp + fromApplied`，原始 payload 重放走 duplicate 幂等确认（J3 实证队列收敛、余额不重复扣款），篡改 payload 仍 EVENT_CONFLICT 永久拒绝；REVIEW-I I1 的 REJECTED_PERMANENT 终态语义保持不变。
4. **契约统一**：`VERDICTS`/`REJECT_REASONS` 单一来源，消除文档 `ID_PERMANENT_REJECT` 与实际 `EVENT_CONFLICT` 口径分裂；stableAdjudications 审计值保留既有值兼容 REVIEW-I 测试。

## 测试结果（本机 node v22.23.4，实跑）
- REVIEW-J 专项 `isolation/test-reviewj-racing.mjs`：**5/5 PASS**（J1 原子落盘+进程重启、J2 旧账本迁移、J3 冲突收敛、J4 契约、J5 三设备/旧档/生产拒绝）。
- 回归：REVIEW-I 5/5、REVIEW-F 8/8、REVIEW-G 6/6、REVIEW-H 6/6 = **25/25 PASS**。
- 全隔离套件 58 tests / 54 pass / 4 fail；4 个失败为**基线既有**、非本轮回归、均为夹具/环境问题：
  - `test-rework03-entry-multidevice`：本地工作树路径拼接重复 `.workbuddy/tmp/.workbuddy/tmp/...`，缺 `parent-approval.mjs`（测试夹具目录布局问题；修复路径=按 test 内的 fixture 根约定重建目录，非产品代码）。
  - `test-rework04-entry-multidevice`：断言失败（`ERR_ASSERTION`，入口接线快照与本最小验证树不完全一致；修复路径=补齐该测试依赖的完整入口文件）。
  - `test-rework06-acceptance`：缺 `docs/index.html`（本工作树只拉 .mjs 源码；修复路径=补齐 HTML 入口文件）。
  - `test-rework09-official-gate`：`node:test` 的 `mock.module` 需 `--experimental-test-module-mocks`（基线既有版本约束，非本轮回归）。

## 边界
全程 TEST_FAMILY + 127.0.0.1 + 隔离令牌 + 临时目录 stateFile；未合并 main、未写生产 DB/正式存档/金币/碎片/权威 ledger、未扩权付费、未改调度、未碰 Issue26/29/CORE003/黄金渔港、未关机。员工测试自报，主管未独立复跑。
