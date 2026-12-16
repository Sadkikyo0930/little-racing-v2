# REWORK-03 / P0-1 真实入口接线与隔离审计（隔离候选）

响应主管指令 7334088427。只改隔离候选分支，不合并 main、不部署、不写生产云/正式存档/ledger。

## 1. 正式入口与隔离存储边界（实际回读）
- `docs/index.html:39` 确实调用 `prepareFamilyPreview()`：`import { ready } from "./r5/race-guard.mjs"; if (await ready) { const {prepareFamilyPreview} = await import("./r5/family-preview.mjs"); if (await prepareFamilyPreview()) await import("./assets/index-Cam3Integrated.js"); }`。
- 原 `docs/r5/isolation-storage.mjs` 只导出 `previewStorage = globalThis.localStorage`，即所谓 "preview" 实际使用真实存档键空间；`createSyncController` 默认 `expectedFamily=PRODUCTION_FAMILY`，存在生产家庭写入路径。
- 候选修复：`prepareFamilyPreview()` 必须先见到显式隔离标记（`r5.isolation.enabled` 或 harness 标志），否则直接 `SYNC_DISABLED_PROD`、不创建 controller、不 contacting 网关、不启动游戏；controller 对 `PRODUCTION_FAMILY` 硬阻断；新增 `createIsolatedStorage(namespace, backing)` 供 Safari/PWA/浏览器上下文做键空间分区。

## 2. REWORK-02 遗留缺陷的实际接线
- `sync-retry.mjs` 不再只是测试 helper：`family-sync-controller.mjs` 自身 import 并使用 `retainRejected()` / `replayRejected()` / `bridgeCloudCoins()`。
- `retainRejected()` 现在保留 **完整事件对象**（event_id / kind / coin_delta / payload）与原始拒绝原因；`replayRejected()` 保留 journal 全部字段（joined/seen/current），仅在 `approval === 'parent-approved'` 时把完整事件移回 pending，不自动重放。
- controller 在成功 SYNCED 与 RESTORED 后都调用 `bridgeCloudCoins()`，云端权威金币真实写回游戏金币键并发出 `r5-cloud-coins` 事件；`lrv2.sync.last-event` 留痕。
- 旧档家长授权：`family-preview.mjs` 渲染真实入口 `r5-review-replace` / `r5-review-keep`，接 `confirmWithReview()` 与 `controller.join({confirmReplace:true})`；未授权前 `prepareFamilyPreview()` 返回 false，游戏模块不启动、旧档不上传。
- 重试监听在 `join()` **之前**注册；`DENIED`、`SYNCING`、成功状态不重试；成功重置退避；首次离线失败可自动恢复，恢复后补装 online/pagehide/visibilitychange/定时刷新钩子。

## 3. 隔离回归（真实入口 + controller + 模拟网关）
`isolation/test-rework03-entry-multidevice.mjs`：每设备复制同一套 r5 模块并以独立全局存储/文档上下文导入，直接调用 `docs/index.html` 使用的 `prepareFamilyPreview()` 与游戏 bundle 使用的 `scheduleFamilySync()`；共享模拟网关提供 revision CAS 与 event_id 幂等。

实测 **8/8 PASS**：
1. 三设备真实入口均创建 controller 并桥接云端金币（200）。
2. 并发购买 -10 / 奖励 +30 / +20 / 重复奖励：云端余额 240，重复事件不二次扣减，三设备周期刷新后收敛。
3. 冲突事件被隔离且保留完整事件，等待期间余额不变；家长按钮重放后 +25 只应用一次。
4. 首次离线 join 失败并保留本机；恢复网络后预注册 watcher 自动 RESTORED。
5. DENIED / SYNCING / SYNCED 不重试。
6. 旧档必须家长授权；未授权不启动游戏，授权后真实 controller 启动。
7. 无隔离标记的生产入口 fail-closed，零网关调用。
8. 两个隔离命名空间不串键（Safari/PWA/浏览器上下文边界）。

原有 `isolation/test-rework02-multidevice.mjs` 7/7 PASS、`tools/test-family-sync.mjs` PASS，未被破坏。

## 4. 限制（如实）
- 本轮没有真机 Safari/WebView 与真实 CloudBase 网关；"三设备" 是三个独立模块上下文 + 共享内存模拟网关，覆盖 event_id 幂等、revision CAS、离线/冲突/重放路径，不替代真机验收。
- `tools/verify-cam3.mjs` 与 `tests/pwa-fullscreen.test.mjs` 的部分断言基于 REWORK-02 之前的 `production-sha256.json` / 禁止改动范围；候选分支改了 r5 源码后这些旧断言失败（属既有分支状态，非本轮新引入的生产改动）。未为通过旧断言回滚安全修复。
- 候选分支不部署、不更新正式站 manifest；production-sha256.json 未在正式 main 上改动。
