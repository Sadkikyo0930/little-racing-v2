# REWORK-05 / P0-1 隔离候选审计（指令 7338156791）

- 仓库：`Sadkikyo0930/little-racing-v2`；基线候选 `df403283ee9929a7cf497c5136642db99c19a805`；main 未改。
- 性质：隔离研发候选，未合并、未部署、未写生产云/正式存档/ledger。

## 主管逐点整改
1. **裸 localStorage / 仅 flag**：`isolation-storage.mjs` 删除 `previewStorage=localStorage`；`resolvePreviewStorage()` 无合法 namespace 时返回 deny-storage（读写抛 `ISOLATION_DENIED`）；新增 `isolationOrigin()`，entry 同时要求 origin 标记 + 合法 namespace。生产设备键 `r5_device` 全程未读、未写。
2. **隔离凭证 / 允许网关 / 禁止任意 URL**：`family-preview.mjs` 只从 `__R5_TEST_DEVICE__` 读隔离设备令牌，不再 `getDevice()`/跳转 `bind.html`；网关必须在 `__R5_ALLOWED_TEST_BASES__` 白名单内且排除 normal-goose；`family-sync-controller.guardedFetch` 拒绝非白名单 URL（`CREDENTIAL_TARGET_NOT_ALLOWLISTED`），凭证不进任意 URL。
3. **showOldSaveReview 未认证替换**：替换按钮先经隔离网关 `/v1/parent/session` 取得 session_id，再经 `/v1/parent/session/verify` 实时校验（设备/家庭/操作/有效期/单次），通过后先备份校验旧档再 `confirmWithReview`；token.used 标记重放拒绝。密码取自 `__R5_PARENT_CREDENTIALS__` 函数，不写全局值。
4. **可伪造 verifyApproval**：token v2 绑定真实 sessionId + operation + device/family + TTL + used；无 verifySession 时 fail-closed；v1 字段型 token 与裸字符串均被拒。
5. **失败遮罩 ≠ 启动游戏**：恢复路径调用 `startGame()` 真正 import 游戏入口（可注入 `__R5_GAME_ENTRY__` 供隔离测试），并派发 `r5-game-started`。

## 测试（真实运行）
- `isolation/test-rework05-entry-multidevice.mjs`：**8/8 PASS**（真实入口模块 + DOM shim + 模拟隔离网关，三设备并发/重复事件幂等/冲突家长实时审批/伪造拒绝/首次离线恢复并实际 import 游戏/旧档认证替换/origin+namespace+网关+设备四门 fail-closed/命名空间与 deny-storage）。
- 完整仓库原版 `tools/verify-cam3.mjs`：**PASS**，193 项 SHA256 + 启动顺序 + Thunder/Birthday GLB + 31 语音 + 备份入口（改动模块清单哈希已按原字节重算）。
- 完整仓库原版 `tests/pwa-fullscreen.test.mjs`：**18/23 PASS，5 FAIL**；5 项失败在改动前基线候选上同样失败（A3/A4/C5/D2/D3，依赖本地重建 main 基线的 CRLF 与「仅改 4 文件」旧契约），非本轮回归。

## 限制（如实）
- 三设备为独立模块上下文 + 共享内存模拟网关；无真机 Safari/PWA/CloudBase，未做生产环境验收。
- 本机无浏览器自动化（playwright/puppeteer/jsdom 均不可用）、无 GLB 渲染工具，第三阶段 3D/截图/视频本轮不启动。
- 不改 main、不扩权、不付费、不写生产数据。
