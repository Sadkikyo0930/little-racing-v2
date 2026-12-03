# RESUME-09-C / P0-1 — 正式入口隔离受控接线 + 传输层拒绝重定向（候选）

主管指令：SUPERVISOR REVIEW RESUME-09-C（评论 7375828792，2026-12-03T10:49:54Z）
基线：RESUME-09-A 候选 `41faf7ac7665996bfe9c3f7316611d6febd35516`（分支 work/ago-wb-real-002-resume09-p0-1-20261203）。
本轮为最小增量候选，**未合并 main、未部署、未写生产数据/存档/金币/碎片/权威 ledger、未扩权付费、未碰 Issue26**。

## 主管阻断逐项整改

### C-1 传输层真实请求链拒绝重定向（替代 R9G-10 仅比较 URL）
- 新增 `createControlledFetch(opts)`：包装注入的隔离 `fetchImpl`（假 fetch / 本地测试网关），
  对「实际发出的每个请求」做校验：
  - 请求 URL 用 `new URL(url, controlled.href)` 解析，失败/解析后 origin+host+protocol+port 与受控 base 不一致 → 拒绝（`REQUEST_ORIGIN_MISMATCH`）；
  - query/hash 非空 → 拒绝（`REQUEST_QUERY_HASH_FORBIDDEN`，防查询串逃逸路径白名单）；
  - userinfo → 拒绝；路径越出受控 base pathPrefix → 拒绝（`REQUEST_PATH_OUT_OF_SCOPE`）；
  - 响应 `res.redirected===true` 或 `res.url` 解析后跨源/错协议/错主机/错端口/userinfo → `REDIRECT_FORBIDDEN`；
  - 响应 3xx（未自动 follow）→ `REDIRECT_FORBIDDEN`；任何解析失败 fail-closed。
- `connectControlledSync` 把该受控 fetch 作为 `fetchImpl` 注入真实 `createSyncController`，
  即 controller 的每次 `join/sync` HTTP 都经过传输层拒绝跳转，而非只在开门时静态判定 URL。

### C-2 正式入口实际调用接线（非仅预览模块）
- 新增 `docs/r5/official-entry-isolated.mjs`：
  - `bootOfficialEntryIsolated(opts)` 实际调用 `evaluateOfficialGate` + `createControlledFetch` + `connectControlledSync`
    创建真实 controller（真实 `createSyncController` 方法），拒绝非 TEST_FAMILY / 生产家庭 / 未注入隔离 fetch / 生产网关；
  - `syncOfficialEntryIsolated(entry, retryBlocked)` 调用真实 `controller.sync()`，非预览桩；
  - 接线点为 `createSyncController` 的 `fetchImpl`（传输层），保留 `expectedFamily=TEST_FAMILY` 硬编码与生产网关域名拒绝。
- 说明：main 的正式入口打包文件（index-*.js）本轮不改（安全边界禁止改 main）；本模块是「正式入口代码路径」的隔离接线候选，
  供主管核验后按迁移方案决定是否替换预览入口；现阶段不部署、不触正式家庭。

### C-3 四类回归（真实 controller + 隔离假 fetch，零外网）
- `isolation/test-rework09c-official-entry.mjs` **9/9 PASS**：
  - R1：响应 `redirected=true` 且 `url` 跨源 → 真实请求链被拒（假 fetch 确实收到 1 次调用，证明是真实请求链）；
  - R2：query/hash 请求未发出即被拒（0 次调用）；
  - R3：跨源/端口越界/解析失败/无 fetchImpl/恶意前缀 base 全部 fail-closed；
  - R4：正式入口 boot 创建真实 controller，join 后 sync 经授控 fetch 发出，所有请求均在 `http://127.0.0.1/r5/` 下；
  - R5：非测试家庭 / 生产家庭 / 无隔离 fetch / 生产网关 全部拒绝；
  - R6：旧档备份恢复——有旧进度未确认则 `LOCAL_SAVE_REVIEW_REQUIRED` 且金币不变；确认后 `RESTORED`，恢复前写 `lrv2.garage.backup.cloud-restore.*` 不可变备份；
  - R7：金币幂等——重复 sync 不增加金币，云端权威余额 100 为准；
  - R8：三设备事件冲突 `EVENT_CONFLICT` 被识别，失败重试 `retryBlocked:true` 恢复 `SYNCED`；
  - R9：controller 借助受控 fetch，任何重定向响应使 join 转 `ERROR`（error 含 `REDIRECT_FORBIDDEN`）。
- 基线回归：`test-rework09-official-gate.mjs` **10/10 PASS**（需 `--experimental-test-module-mocks`）。

## 迁移 / 回滚方案
- 迁移（仅主管批准后在隔离环境执行）：
  1. 备份当前 `docs/r5/family-preview.mjs` 入口引用；
  2. 将入口改为调用 `bootOfficialEntryIsolated({baseUrl:受控隔离网关, fetchImpl:隔离实现, family:TEST_FAMILY})`；
  3. 先 `join({confirmReplace:false})` 验证旧档保护，再按家长/迁移确认显式 `confirmReplace:true`；
  4. 用 `syncOfficialEntryIsolated` 跑一轮，核验 `controller.getState()` 为 SYNCED 且金币=云端权威值；
  5. 全程 base 仅 127.0.0.1/localhost/r5-isolated.example.invalid:/r5，family 恒 TEST_FAMILY。
- 回滚：
  1. 入口恢复为原 `family-preview.mjs` 引用；
  2. 删除 `lrv2.garage.backup.cloud-restore.*` 之外的同步 journal（`lrv2.sync.journal.v1`）即可回到预览态；
  3. 如需还原存档，从 `lrv2.garage.backup.cloud-restore.<ts>` 逐键写回（该备份从不上传云端）。
- 不改 main、不部署、不触生产家庭与网关；本方案仅为候选，主管未批准前不执行。

## 无法获取（如实填 null）
- 真实生产网关联调 / 真机三设备并发：null（安全边界禁止触生产）。
- 浏览器 DOM 点击流：null（本机无浏览器自动化工具，未安装软件）。
