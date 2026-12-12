# REWORK-02 · P0-1 跨设备同步真实缺陷定位与修复（AGO-WB-REAL-002）

- 指令：`7315316296`（WB-REAL-002-REWORK-02，2026-12-01T15:05:01Z）
- 基线：`main 3b57b7ec021798e37074305031560c3b0635bb7b`，独立候选工作树，**未合并、未部署、未写生产数据**
- 候选分支：`work/ago-wb-real-002-rework02-p0-1-sync-fix-20261201`

## 一、为什么上一轮 P0-1 被判定"仅报告"
上一轮只做静态审计 + mock 单测，未定位到可复现的真实缺陷，也未提交任何修复代码。本轮按主管五项逐项定位到具体行号。

## 二、真实缺陷（已复核，含行号）
1. **同步门控无写入点 → 同步从未启动（P0 根因）**
   - `docs/r5/family-preview.mjs:52`（原）：`if (previewStorage.getItem('r5.family-sync.migration-confirmed.v1') !== 'true') return true;`
   - 全仓库 `grep migration-confirmed`：6 处判断/移除，**0 处 `setItem('true')`**；SDK `confirmMigration()`（`r5-family-sync.mjs:311`）无任何调用方。
   - 后果：`controller` 永不创建，`scheduleFamilySync()`（`family-preview.mjs:42` 原 `if (!controller?.joined()) return;`）把所有存档写入静默丢弃，定时器/online/visibilitychange 全部失效 → 玩家本地存档从未上传、云端从未覆盖。
2. **失败后永不自动重试**：`family-sync-controller.mjs:100` 的 `blocked` 门控 + `run()` 默认 `retryBlocked=false`；`family-preview.mjs` 各触发点未传 retry，OFFLINE/ERROR 后只能等用户手点。
3. **被拒事件永久丢失**：`family-sync-controller.mjs:124-131` 把 rejected 事件从 `journal.pending` 直接过滤删除，只进 quarantined 展示，无 replayable 标记、无重放路径 → 跨设备更新丢失。
4. **金币双轨无写回桥**：`coin-shop.mjs:applyState()` 只更新内存 snapshot，不写 `lrv2.garage.coins`；`r5-family-sync.mjs:writeLocalSave()`（:93-121）写本地 coins 但不通知商店刷新 → 两轨余额不一致。
5. **本地 purchase 事件上送风险**：`r5-family-sync.mjs:eventsFromTx()`（:126-144）把 `kind:purchase`（负 amount）转成 `coin_delta` 上送；若商店已扣同一笔，存在二次扣减路径（服务端幂等实现在外部云函数，仓库内不可见，无法证明不存在）。
6. **凭证/PWA 隔离**：设备令牌仅存 `localStorage`（`grant.mjs:13,17-28,35-42`），iOS 上 standalone PWA 与普通 Safari 为不同存储容器；`gate.html:225-228` 的 standalone 检测仅用于按钮提示文字，不参与存档读写。真实跨容器不互通路径存在，但修复需产品决策（统一入口或显式提示），本轮未擅自改入口逻辑。
7. **未找到**：服务端 CAS / event_id 幂等 SQL（外部云函数 `r5-racing-save` 不在仓库）；家庭令牌（只有设备令牌 + 服务端反查 family_id，设计正确）。

## 三、本轮提交的修复代码（候选分支）
- 新增 `docs/r5/sync-gate.mjs`：
  - `confirmIsolatedBaseline()` 为门控补上缺失的写入点；仅**空设备**自动建立隔离基线，旧存档一律 `LOCAL_SAVE_REVIEW_REQUIRED`，`confirmWithReview()` 需显式决策（`replace-with-cloud` / `keep-local`）；全程写审计记录 `r5.family-sync.migration-review.v1`。
- 新增 `docs/r5/sync-retry.mjs`：
  - `retryDecision()` / `backoffMs()`：可恢复状态（OFFLINE/ERROR/DENIED）指数退避重试，`REVIEW_REQUIRED`/`LOCAL_SAVE_REVIEW_REQUIRED`/`EVENT_CONFLICT` 等硬阻断状态**绝不自动重试**。
  - `retainRejected()`：被拒事件保留为 `replayable:true` 的隔离记录，不再静默丢弃。
  - `bridgeCloudCoins()`：云端权威余额写回本地游戏金币键并派发 `r5-cloud-coins` 刷新事件；拒绝非法余额；不碰设备私有键/生日车。
- 修改 `docs/r5/family-preview.mjs`（候选分支，非 main）：
  - 接线新门控（原 return true 死路改为显式确认）；`render()` 派发 `r5-sync-status`；新增有界退避重试定时器，成功后清零重试计数。

## 四、实际测试（真实运行，零生产云调用）
- `node isolation/test-rework02-multidevice.mjs`：**7/7 PASS**
  - 门控写入点存在且旧档不被静默上传；退避策略正确且硬阻断不重试；被拒事件保留为可重放；金币双轨写回 + 刷新事件；**两台设备共享一个内存云：各自 +30/+20 各应用一次、重复同步幂等不二次扣减、余额收敛到 250**；离线失败不写本地、恢复后重试成功。
- `node tools/test-family-sync.mjs`：PASS（原有恢复/同步/旧档保护/错家庭拒绝/离线保护未被破坏）。
- `node --check` 全部 5 个变更文件：PASS。

## 五、如实标注的限制与待决策
- 本轮修复在**候选分支**，未合并 main、未部署。门控自动确认仅针对空设备；旧存档升级路径需家长显式确认，符合"不覆盖新存档"。
- 缺陷 #5（双扣）依赖外部云函数幂等实现，本仓库无法验证服务端；已保留客户端稳定 `event_id`，建议主管向 V6/后端索取 `r5-racing-save` 契约测试。
- 缺陷 #6（PWA/Safari 跨容器）本轮只定位、未改入口（涉及产品决策），建议统一入口或显式提示，待主管确认方案。
- 真实三台设备（妈妈手机/外婆手机/iPad）Safari/PWA 真机同步本环境无法实测；回归为双设备内存云 + 控制器协议级验证。
- 未写生产数据库/存档/金币/ledger；未申请权限/付费；未碰 Issue26；未改正式 main。
