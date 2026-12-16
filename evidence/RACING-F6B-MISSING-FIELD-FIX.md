# RACING · F6b「缺字段=清空本地」最小修复（REVIEW-RE 轮）

**性质**：无人值守隔离研发巡检阶段交付，非发布批准。两仓 `main` 未改（racing `3b57b7ec0217`、V6 `f6981b0fa083`）；未合并、未部署、未写生产存档/金币/碎片/权威 ledger。

- **授权依据**：SUPERVISOR `7550598518`（2026-12-09T12:12:43Z）「P0新增阻塞：F6b 缺字段清空本地、F4a/b 整块覆盖风险……**批准在隔离候选最小修复缺失字段保留本地**（区分缺失与显式空/删除，权威金币/车辆/生日车及旧档保护不变；**缺关键权威字段应拒绝或安全重读，不伪报 SYNCED**），补针对性回归」；并由 SUPERVISOR `7574844924`（2026-12-10T04:17:41Z）再次明确「同步 F6b/F4a-b 仍按 7550598518 推进」。两条指令均已在此前轮次唯一领取（回执 `7541357307` / `7574973508`），本轮不重复领取。
- **父提交**：`ea21e0d00d5edc98bbdfda8210c96b5c647957d6`（同步链最新候选；`docs/r5/r5-family-sync.mjs` blob `45b72b592013f5902b40de92f1aeabeb950ff14e`、`docs/r5/family-sync-controller.mjs` blob `9574d6068ab2`）。
- **本轮实证时间**：2026-12-10T07:00:55Z 起（北京 15:00），至本文件所在提交。

---

## 一、缺陷事实（父提交原文 + 实测，不是推断）

`writeLocalSave(storage, save)` 原先**无条件写 11 个键**：服务端 `save` 少给的键一律写成默认值。

- 金币：`Number(s.coins_balance || 0)` → 缺字段即 **0**；
- 权益：`asObj(s.owned)` → 缺字段即 `{}`；
- 当前车：缺字段即 `'red'`；
- 剧情/学习记录/成就/账本：缺字段即 `{}`；
- 领取记录：缺字段即 `[]`；
- 章节：缺字段即 `idle`。

既有隔离网关 `docs/r5/isolated-shared-gateway.mjs` 的真实返回只有 6 键
（`family_id, revision, coins_balance, current_vehicle, owned, tx`），因此**缺 10 个字段**——这也解释了为什么
该缺陷在既有 84/84 回归中一直存在却从未被断言（探针 F6b 早已实测 `study {math:20} → {}`）。

现场复现（`evidence/RACING-F6B-AB.json`，同一桩、同一场景、零网络）：

| 场景 | 实现 | status | 本地金币 | 剧情 | 学习记录 | 领取 | 章节 |
|---|---|---|---|---|---|---|---|
| A：网关 6 键存档 | 父 `ea21e0d0` | SYNCED | 5120 | `{}` ❌ | `{}` ❌ | `[]` ❌ | `idle` ❌ |
| A：网关 6 键存档 | 本轮候选 | SYNCED | 5120 | `{ch1:3}` ✅ | `{math:20}` ✅ | 1 条 ✅ | `playing` ✅ |
| B：缺 `coins_balance` | 父 `ea21e0d0` | **SYNCED** | **0** ❌ | `{}` ❌ | `{}` ❌ | `[]` ❌ | `idle` ❌ |
| B：缺 `coins_balance` | 本轮候选 | `SAVE_INCOMPLETE_AUTHORITATIVE` | **5000**（保留） | `{}`（服务端显式给出） | `{math:20}` ✅ | 1 条 ✅ | `playing` ✅ |

场景 B 的父实现尤其严重：服务端**根本没给金币**，客户端仍报 `SYNCED` 并把本地金币写成 0 —— 正是主管要求的「不伪报 SYNCED」反例。

## 二、修复内容（最小增量，2 处生产模块 + 测试侧工具）

### `docs/r5/r5-family-sync.mjs`

1. 新增 `AUTHORITATIVE_SAVE_FIELDS = ['coins_balance','owned','current_vehicle']`、`hasSaveField()`、`missingAuthoritativeFields()`。
   口径：**缺键 / `undefined` / `null` = 缺失；`{}`、`[]` = 显式空（照写）**。
2. `writeLocalSave()` 改为**只写服务端实际返回的字段**，缺失字段保留本地现值；`coin_rewards` 单独判断（缺它不能顺带清空 `appliedRewards`，否则同请求内刚授予的奖励会被抹掉）。
   返回值扩展为 `{written, skipped, preserved[], missing[], authoritative_missing[], birthday_excluded}`，供调用方与测试索引。
3. `sync()`：`APPLIED` 后若 `save` 缺关键权威字段 → **一次**安全重读 `GET /save/get`；重读补齐则以重读结果为准（`revision` 也取新值，避免下次 CAS 用陈旧 revision）；仍缺 → `status='SAVE_INCOMPLETE_AUTHORITATIVE'`、`synced=false`、`coins=null`、附 `missing_authoritative`，**不报 SYNCED**。事件仍按服务端确认的 `event_id` 出队（幂等，不重复入账）。
4. 生日车剔除、设备私有键不覆盖、`meta/tx/driverSkin` 保留本地等既有规则**一字未改**。

### `docs/r5/family-sync-controller.mjs`

5. `join()`：`getCloud()` 之后新增关键权威字段校验，缺则 `SAVE_INCOMPLETE_AUTHORITATIVE` 并在写本地/写旧档备份**之前**返回（实测本地数据键零改动）。
   `coins_balance` 缺失仍由既有 `getCloud()` 校验拦下（`INVALID_CLOUD_BALANCE`）——该规则本轮未改，仅如实记录两条防线并存。
6. `run()`：收尾不再硬编码 `SYNCED`，改用客户端判定；`result.status !== 'SYNCED'` 时报 `SAVE_INCOMPLETE_AUTHORITATIVE`。

### 测试侧工具

7. `tools/racing-field-sync-probe.mjs`：F6b 断言由「缺陷复现」改为「修复后保留」（保留原始测量值），新增 F6c「权威字段齐全时仍 SYNCED 且如实列出保留字段」→ **14/14 PASS**。
8. `tools/racing-owner-acceptance.mjs`：生产指纹表更新为两个授权修复文件的新 blob，标签由「未改」改为「指纹一致」，并注明父 blob 与授权来源（其余 3 文件仍与 main 逐字节一致）→ `--check` **22 PASS / 0 FAIL / 0 WARN**。

## 三、测试与回归（全部本轮实测）

| 项 | 命令 | 结果 |
|---|---|---|
| F6b 客户端针对性回归 | `node --test tests/f6b-missing-field-preserve.test.mjs` | **8/8 PASS**（T1–T8） |
| F6b 控制器针对性回归 | `node --test tests/f6b-controller-preserve.test.mjs` | **4/4 PASS**（C1–C3） |
| 字段权威/并发探针 | `node tools/racing-field-sync-probe.mjs` | **14/14 PASS**（F4a/F4b 风险对照仍在，服务端口径未裁定） |
| 隔离回归整包 | `node --test isolation/*.mjs` | **84/84 PASS** |
| 入口自检 | `node tools/racing-owner-acceptance.mjs --check` | **22 PASS / 0 FAIL / 0 WARN**（5 个生产文件里 3 个仍与 main 逐字节一致，2 个为本单授权修复并已注明父 blob） |
| 真实浏览器三设备 | `node tools/racing-3device-acceptance.mjs --out .workbuddy/tmp/r40_reg3` | **17/17 PASS**（真实 Chromium，含 join=RESTORED、跨设备读回、旧档拦截、重复/断线/幂等、零生产字节） |
| `tests/*.test.mjs` 整包 | 候选 vs 父提交原文各跑一次 | 候选 43 tests/28 pass/**15 fail**；父 31/16/**15 fail**，**失败集合逐条完全相同**（历史缺口，非本轮引入） |

`evidence/RACING-F6B-3DEVICE-REGRESSION.json` 为三设备复跑原始 JSON（终态 3580 + moto，与本轮前一致）。

## 四、诚实标注与限制

1. **F4a/F4b 未修**：服务端「整块覆盖 vs 并集/单调」属业务口径，主管明确「不擅定 max/并集/增量规则」，本轮只保留风险对照（探针 F4a/F4b 仍 PASS 表示风险仍可复现），待主管裁决后再动。
2. **真实后端合同仍缺只读凭据**：本轮所有同步语义验证均在本机隔离网关/桩上完成，未接触生产 `/save/get`、`/save/sync`；生产实际返回哪些字段=**null**（无凭据，不猜）。
3. **游戏包未重建**：`docs/assets/index-Cam3Integrated.js` 为既有构建产物，本轮只改源码模块，修复将在下次构建时进入游戏包；本轮**未**用源码模块直接替换 bundle（避免未验证的构建产物入候选）。
4. **浏览器侧未单独测「字段保留」**：F6b 的字段级断言在 Node + 真实客户端模块（注入 storage/fetchImpl）上完成；真实浏览器只覆盖了「同步流程不回归」（17/17），字段级在浏览器内的独立观测=**null**。
5. **真机 Safari/PWA 仍未验**（本机无 WebKit，禁装），真机性能=null。
6. `tests/*.test.mjs` 的 15 项失败为父提交既有缺口（pwa-fullscreen / rework04-manifest 等契约类），本轮零新增、未修。
