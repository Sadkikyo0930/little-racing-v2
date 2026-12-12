# REWORK-04 / P0-1 隔离候选审计（指令 7335700216）

- 仓库：`Sadkikyo0930/little-racing-v2`；基线候选 `f9252af`；本候选分支 `work/ago-wb-real-002-rework04-p0-1-isolation-20261202`。
- 性质：隔离研发候选，未合并 main、未部署、未写生产云/正式存档/ledger。

## 针对主管指出的四项实际修复
1. **previewStorage 直绑真实 localStorage**：新增 `resolvePreviewStorage()`，真实入口在宿主声明 `__R5_PREVIEW_NAMESPACE__` 时拿到命名空间隔离视图（`r5.isolation.<ns>.` 前缀），不再让 controller 裸用全局 localStorage。测试断言写入落在命名空间键、无裸键。
2. **base 缺省仍真实网关**：controller 与 family-preview 双层 fail-closed——测试家庭必须显式注入隔离 base；含 `normal-goose`（正式网关）或缺省时直接 `SYNC_DISABLED_PROD`，零网络调用。
3. **按钮传 'parent-approved' 非真实认证**：新增 `parent-approval.mjs`，复用正式 gate 的家长会话机制（`R5_CONFIG.base + /v1/parent/session`，妈妈/爸爸/外婆三账号），但只对隔离网关/测试家庭生效；失败 fail-closed，审批为 5 分钟有效期 token，`replayRejected` 在提供 verifier 时拒绝裸字符串、跨设备、过期 token。
4. **旧档备份验证 + 首次失败遮罩**：替换旧档前对全部 SYNC_KEYS 做命名空间备份并逐键回读校验，校验失败不替换；失败遮罩加 id `r5-join-failed`，重试恢复到 SYNCED/RESTORED 后由 render 移除，游戏可继续启动。

## 测试（真实运行）
- `isolation/test-rework04-entry-multidevice.mjs`：**12/12 PASS**（真实入口 + controller + 模拟网关三设备并发、购买/重复奖励/冲突+真实家长会话重放、离线首次失败恢复+遮罩移除、旧档授权+备份验证、生产边界、PWA 命名空间隔离、网关 fail-closed、审批 token 校验）。
- `tests/rework04-manifest.test.mjs`：**4/4 PASS**（改动模块 manifest 哈希已登记；PWA 受保护文件仍在清单且哈希未被本轮改动；manifest 契约不变；家长审批 fail-closed）。

## 限制（如实）
- 三设备为独立模块上下文 + 共享内存模拟网关，未做真机 Safari/PWA/CloudBase 验收。
- `verify-cam3` / `pwa-fullscreen` 的完整运行需完整仓库与 main 基线；本隔离工作区仅含必要模块。候选已增量登记改动文件哈希，生产保护文件的既有 manifest 条目保持不变。
- 不修改正式数据；不扩权、不付费、不合并、不部署。
