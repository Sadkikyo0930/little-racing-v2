# REVIEW-RG — 同步收尾：运行中金币 HUD 与权威余额一致（RF-F3）+ 合法排除不阻塞队列（RF-F2）

**性质**：无人值守隔离研发候选，未合并、未部署、未写生产、未改 main。
**响应**：`7605091655`（下一步只做同步最小收尾：运行中金币 HUD 与权威余额一致、隔离验证后提交）。
**基线**：`2a3e1e05f012`（REVIEW-RF 候选父）。

---

## 1. RF-F3 根因（不是「游戏不重绘」，而是「正式入口没触发既有重绘链路」）

真实游戏 bundle（`docs/assets/index-Cam3Integrated.js`）**本来就实现了**权威存档落地后的刷新：

```
addEventListener('r5-family-restored', () => { mo = null; So('cloud-sync');
  if ($.state === 'menu') nm(); if ($.state !== 'race') zm(Hp()); });
```

`mo` 是模块级记忆化存档对象（`_o()` 只在 `mo` 为空时重读 localStorage），
`So()` 通知全部订阅者（订阅者里就包含 `Z.setCoins(e.coins)` 与 `Q.visible && Q.update(...)`）。
预览入口 `family-preview.mjs` 一直有 `onRestore: () => dispatchEvent(new Event('r5-family-restored'))`。

但 09-D 起真实使用的**正式隔离入口** `official-entry-isolated.mjs#bootOfficialStartup` 创建控制器时
**没有传 onRestore**，`connectControlledSync` 里落成空函数 `() => {}`。于是：

- 权威余额确实写进了 localStorage（数据正确）；
- 运行中游戏的内存 memo 从未失效 → 金币 HUD 保持旧值；
- 刷新页面才正确 —— 与现场症状（HUD 5030 / 权威 3620）完全一致。

**修复**：只补「既有通知」这一步，不改 bundle、不改存档语义、不新增游戏内 hook。
`notifyFamilyRestored()` 记录 `__R5_LAST_RESTORE__` 并派发 `r5-family-restored`；
`bootOfficialStartup` 在调用方未显式提供 `onRestore` 时接入它。

## 2. RF-F2 根因（合法排除被当成脏数据 → 整机同步永久冻结）

`eventsFromTx` 对两类 tx 都返回空事件数组：

| 类别 | 例 | 应然处置 |
|---|---|---|
| 生日车相关 | reason 含 `birthday-star-6` / `six-star-supercar-2026` | **按设计永不上送**，跳过即可 |
| 真无效 | id 含空格/表情、amount 非整数 | 进 quarantined，等家长检查 |

`capture()` 把「空事件数组」一律当 `LOCAL_EVENT_INVALID` 入 quarantined 并置
`blocked='REVIEW_REQUIRED'`，而 `sync({retryBlocked:true})` 也不放行 REVIEW_REQUIRED
→ 一台设备只要出现过一条合法排除记录，之后所有金币/剧情/学习记录都不再同步。

**修复**：`classifyTx()` / `eventsFromTxDetailed()` 区分 `event / birthday_excluded / invalid`；
`capture()` 只对 `invalid` 阻塞；`normalizeExcluded()` 把历史 journal 里「被误判为
LOCAL_EVENT_INVALID 的生日车记录」一次性归位到 `journal.excluded`，并解除随之而来的 blocked。
服务端拒绝类记录（如 `PURCHASE_PRICE_MISMATCH`）不受影响，仍留在 quarantined。

## 3. 实测（本机真实 Chromium 390×844 + 真实隔离网关 + 真实游戏页）

探针 `tools/racing-authoritative-hud-probe.mjs`，序列：妈妈手机首屏 RESTORED 5000 →
另一设备真实购买 moto −1500（云端 3500）→ 妈妈同 document 内 sync → 妈妈本地 +30 真实奖励 → 再 sync。

| 序号 | 检查 | 修复后 | 修复前（同一探针，A/B 对照） |
|---|---|---|---|
| R2 | 首屏 HUD 5000 | PASS 5,000 | PASS 5,000 |
| R4 | 同步后本地存档 = 3500 | PASS 3500 | PASS 3500（数据一直是对的） |
| R5 | 运行中 HUD = 3500（未重载） | **PASS 3,500（5 ms）** | **FAIL HUD 仍 5,000（20 s 超时）** |
| R6 | 派发 r5-family-restored | PASS source=official-startup | FAIL `__R5_LAST_RESTORE__` 不存在 |
| R7 | +30 奖励上送后本地/云端 3530 | PASS 3530 | PASS 3530 |
| R8 | 运行中 HUD = 3530 | **PASS 3,530** | **FAIL HUD 仍 5,000** |

合计：**修复后 10/10 PASS**；修复前 **7/10**（R5/R6/R8 三项失败，均为同一根因）。
机器可读：`evidence/reviewrg-hud-probe-AFTER-FIX.json`、`evidence/reviewrg-hud-probe-BEFORE-FIX.json`。

隔离与安全：`externalBlocked=0`、生产域名调用全部被改写到本机 `/__iso_gate__`（零外网字节）、
页面脚本错误 0；两侧都只跑 127.0.0.1 + TEST_FAMILY + 隔离设备令牌。

## 4. 回归

| 套件 | 结果 |
|---|---|
| `tests/reviewrg-sync-capture.test.mjs`（本轮新增，RG-1..RG-6） | **6/6 PASS** |
| `isolation/` 既有 17 套件（rework02–09d、reviewF–O） | **119/119 PASS** |
| `tests/f6b-*`、`racing-sync-trigger-overlap`、`ice-canyon-lab` | 4/4、8/8、6/6、1/1 PASS |
| `tools/racing-field-sync-probe.mjs`（字段权威/并发） | **24/24 PASS** |
| `tests/pwa-fullscreen.test.mjs`（19 pass / 4 fail）、`tests/rework04-manifest.test.mjs`（0/1） | **基线同款失败**（stash 后对照一致，非本轮引入） |

## 5. 明确未做 / 限制

- **未改游戏 bundle**：修复走「补上既有事件」路线，`assets/index-Cam3Integrated.js` 逐字节未动。
- **外婆侧不是第二台真机**：为省预算用同一隔离网关的真实 REST 契约（同 kind/delta/车辆校验）
  推进权威余额；报告不把它算作真机证据。
- **真机 Safari / iPad PWA = null**：本机无真机，未安装任何软件。
- 生产 CAS/合并合同仍未知（服务端是否读 expected_revision 未证实），本轮不改生产口径。
- 月测阈值、碎片生产配置、12 月课表仍待老板/主管裁决与授权，未擅定。
