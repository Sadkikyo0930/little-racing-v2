# 赛车跨设备同步 · CLOSEOUT-20261210 字段类型/非法值 + 部分响应语义

父提交 `eaabd94c`（F6b 缺字段保留已交付）。本轮只做 SUPERVISOR `7578962602` 第 2 项点名的两件事：
**关键字段类型/非法值校验**（不是只判键存在）与**部分响应下写入/出队/重读 revision 的关系**。

## 1. 缺陷（实证后修）

`writeLocalSave()` 修好「缺字段」后仍然 `Number(s.coins_balance || 0)` 直接写：

| 服务端返回 | 修复前行为 | 修复后行为 |
|---|---|---|
| `coins_balance: "5000"` | 写 5000（字符串被 Number 化）并 **报 SYNCED** | 判非法 → `SAVE_INVALID_AUTHORITATIVE`，本地保留原 4000 |
| `coins_balance: -100` / `NaN` | 写负数 / NaN，报 SYNCED | 同上，本地不动 |
| `owned: []`（数组） | `Object.assign({}, [])` → 写成 `{}`，权益被抹 | 判非法 → 保留本地 owned |
| `claims: {}`（对象） | `asArr({})` → `[]`，领取记录被清 | 判非法 → 保留本地 claims |
| `current_vehicle: ""` | 写空车辆 id | 判非法 → 保留本地车辆 |
| `current_vehicle: "birthday-star-6"` | 回落 `red`（既有规则） | 不变：生日车 id 合法，只回落不报错 |

新增 `invalidAuthoritativeFields(save)` / `inspectSave(save)`；`writeLocalSave` 只写通过校验的字段，
并在返回值里如实给出 `authoritative_invalid`。

## 2. 部分响应：写入 / 出队 / revision

规则（`docs/r5/r5-family-sync.mjs`，已写进代码注释）：

1. 响应存档**缺关键权威字段或类型非法** → 先做一次 `GET /v1/racing/save/get` 安全重读；
2. 重读仍不可用 → **本轮既不写本地、也不按 applied 出队**，返回
   `SAVE_INCOMPLETE_AUTHORITATIVE` / `SAVE_INVALID_AUTHORITATIVE`（附 `local_write: SKIPPED_UNUSABLE_SAVE`）；
3. 可用存档才写本地，并只清除服务端明确 `applied`/`duplicate` 的事件；
4. revision 以重读成功时服务端 revision 为准，否则回落本次同步返回的 revision。

事件不会因此丢失：事件由本地 `tx` 派生且 `event_id` 幂等，重发不会重复入账（F10b/F3 实测 applied=1）。
`family-sync-controller.mjs`（游戏页 join/run 路径）在同一位置加了 `inspectSave` 前置判定，join 阶段非法值同样拒绝恢复。

## 3. 实测（`tools/racing-field-sync-probe.mjs --json`，24/24 PASS）

- F6a–F6c 字段级旧档保留、缺字段不清空、权威齐全仍 SYNCED
- F2a–F2d 三设备并发（同一 base revision）：一成一冲突自动重试，金币 3500 不丢不重、车辆与学习记录保留
- F3 / F7 金币幂等：同一 event 只入账一次；两设备并发买同一车只扣一次、第二笔判重
- F8a–F8e 类型/非法值：识别 + 不写坏本地 + 合法值不误拦
- F9 生日车：不进 patch、不进事件、不被云端写回 owned
- F10a–F10d 部分/脏响应：不落地、不报 SYNCED；恢复后重发即落地且只入账一次
- F4a/F4b 风险对照：wholesale 整块覆盖会「扣钱不得车」「陈旧 patch 覆盖他设备存档」

回归：`node --test tests/*.test.mjs` = 43 tests / 28 pass / **15 fail（与父提交同集合，零新增）**；
`isolation/*.mjs` 全通过；`tools/racing-owner-acceptance.mjs --check` 22/22（2 个生产文件为本轮授权变更，
指纹表已同步更新）。

## 4. 未验 / 阻塞（如实）

- **真实生产后端合同未知**：隔离网关是测试侧契约（union 策略为测试侧假设），未据此刻意改后端、未定 max/并集。
- **每日时长 / 碎片云端真实数值**：缺真实只读凭据（需只读 DB/API 账号），本轮为 **null**，未把模拟当生产。
- **三设备断线重放（真实游戏页连续 3 个上下文）**：本轮只做了 probe 级并发/重放，未在 `docs/index.html` 上跑真机时长重放。
- 真机 Safari/PWA = null（无权安装 WebKit）。
