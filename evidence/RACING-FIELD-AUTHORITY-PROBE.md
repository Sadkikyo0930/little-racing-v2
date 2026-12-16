# 赛车跨设备同步 — 字段权威与并发冲突探针（AGO-WB-REAL-002 / Issue30）

- **轮次**：2026-12-09 12:00Z 前后（北京 20:00–20:3x），无人值守隔离研发巡检**主动推进轮**
- **性质**：阶段交付，**非结项、非发布批准**。生产代码零改动；两仓 `main` 未改；未合并、未部署、未写生产存档/金币/权威 ledger
- **工具精确名**：`node v22.23.4`（`docs/r5/r5-family-sync.mjs` 真实客户端模块，注入 Map 版 storage + Node 原生 `fetch`）、`git credential fill` + GitHub 官方 REST API（python `urllib`）
- **隔离边界**：全部服务只绑 `127.0.0.1`；无外网请求；进程退出即消失

## 1. 为什么要做这一轮（缺口是自查出来的）

P0 明文要求同步覆盖「金币、车辆、碎片、剧情、学习记录、每日时长」，并写死「不得简单取最大金币或覆盖新存档」。历次证据（REVIEW-O/P/Q/R/RC、三设备 17/17、局域网 13/13）证明的都是**金币与车辆**，因为既有隔离网关 `docs/r5/isolated-shared-gateway.mjs`：

| 事实 | 证据 |
|---|---|
| **完全不读 `patch`** | 源码 `patch` 字面出现 **0** 次 |
| 没有 `story`/`study`/`achievements`/`claims`/`reward_ledger` 处理 | 各自出现 **0** 次 |
| 没有 `items`/`fragments` 处理 | 各自出现 **0** 次 |
| `/save/get` 返回的 save 只有 6 个键 | `family_id, revision, coins_balance, current_vehicle, owned, tx` |

也就是说：**客户端的 10 个 patch 字段里有 8 个从未进入过任何隔离验收**；碎片即使以 `item_grant` 事件上送，网关也只校验 kind 就丢弃数量。

### 字段权威矩阵（本轮实测，非推测）

| P0 字段 | 客户端上送方式 | 既有隔离网关是否处理 | 端到端是否被验过 |
|---|---|---|---|
| 金币 | 事件 `coin_delta` + 服务端 ledger | 是（唯一真正入账的字段） | 是（历次证据） |
| 车辆（owned） | 事件 `purchase` + `patch.owned` | 仅事件；`patch.owned` **被忽略** | 部分（只有事件路径） |
| 剧情（chapter/story） | `patch.chapter1_state` / `chapter2_state` / `story` | **否** | **否** |
| 学习记录 | `patch.study` | **否** | **否** |
| 碎片 / 道具 | `item_grant` / `fragment_change` 事件（quantity_delta） | 只校验 kind，**不记数量**；save 无 `fragments` 键 | **否** |
| 每日时长 | 不在此模块：`docs/r5/guard-core.mjs` 服务端权威（剩余/累计时长前端不自增） | 不在 sync 范围 | 不在本探针范围（未复核） |

## 2. 探针做了什么

`tools/racing-field-sync-probe.mjs`（测试侧新增，仅测试工具）：用**真实客户端模块** `createFamilySync()` 跑在 Node（该模块本就支持注入 storage/fetchImpl），配一个**会真正应用 patch** 的测试侧网关，支持 `expected_revision` CAS，并内置两种**测试侧策略假设**：

- `union-mono`：`owned` 并集（true 优先）、数值叶子取 max、数组按 id 并集、章节只前进不回退
- `wholesale`：整块覆盖（模拟「服务端直接拿 patch 顶掉存档」）

> ⚠️ 诚实标注：`union-mono` 只是**测试侧假设**，不是业务裁定。仓库内**没有生产同步服务实现**（`services/r5-gateway/index.js` 只做参数 allowlist，无 `/save/sync` 分支），真实服务端合并口径**本轮无法核验**，需主管裁决 / 授权只读证据。

## 3. 实测结果：13/13 PASS（单次；脚本编写过程中因口径写错跑过 3 次，见第 5 节）

| # | 断言 | 结果 |
|---|---|---|
| F1a | 既有网关不读 patch；客户端 10 个字段中 8 个网关从未引用 | PASS |
| F1b | 碎片/道具字段无任何云端处理 | PASS |
| F6a | 既有网关 GET save 无 剧情/学习/碎片 字段 | PASS（6 键） |
| F6b | 同步后**本地**剧情/学习记录被空值覆盖（真实 `writeLocalSave` 行为） | PASS（study `{math:20}`→`{}`，story `{ch1:true}`→`{}`） |
| F2a | 两设备并发同基版本：1 次 APPLIED、1 次 REVISION_CONFLICT 后客户端**自动重试成功** | PASS（mom/ipad 均 SYNCED；sync 3 次、get 3 次） |
| F2b | 并发后金币不丢不重（5000−1500=3500） | PASS |
| F2c | 并发后车辆权益保留 | PASS |
| F2d | 并发后学习记录保留 | PASS |
| F3 | 重试不重复入账：同一 `event_id` 只入账一次 | PASS（applied=1 笔，3 次 sync 事件数 1/0/0） |
| F5 | union-mono 下当代设备不丢他设备新存档 | PASS |
| F7 | 两设备并发买同一辆车（不同 event_id）：只扣一次、第二笔判重、余额不为负 | PASS（余额 3500、applied=1） |
| F4a | **风险对照**：wholesale 下「同请求内购买」被该请求自带 patch 立刻覆盖 → **扣了 1500 却不得车** | PASS（余额 3500、owned `{}`、status 仍 SYNCED） |
| F4b | **风险对照**：wholesale 下他设备陈旧 `patch.owned={}` 覆盖已存在权益 → **新存档被覆盖** | PASS（覆盖前 moto=true，覆盖后 `{}`） |

回归：`node tools/racing-owner-acceptance.mjs --check` → **22 PASS / 0 FAIL**（含 5 个生产文件 git blob 指纹 5/5 一致，证明本轮零生产改动）；`node --test isolation/*.mjs` → **84/84 PASS**。

## 4. 结论（要主管裁决的两条）

1. **验收口径缺口（必须补）**：现有隔离验收只覆盖金币与车辆事件，**剧情/学习记录/碎片从未端到端验过**。本探针给出可复现入口，但「云端权威口径」仍需服务端策略定案。
2. **服务端合并策略是硬约束**：F4a/F4b 证明只要服务端按整块覆盖处理 `patch`，就会出现「买票不给车」「旧设备覆盖新存档」——正是工单禁止的两种失效。真实后端是否已按并集/单调合并，仓库内无证据；若不适用，客户端需要改成**只上送本设备新增项**（如 owned 只送 true 项、study 送增量）而非整块快照。
3. **客户端韧性缺口（P1 风险，未擅自改）**：`writeLocalSave()` 会按服务端返回写回全部字段，服务端少给一个键（部分返回、灰度、异常路径）就会**把本地该字段写成空**。F6b 在既有网关上已经真实触发。建议最小防护：**只覆盖服务端实际返回的字段**，缺失键保留本地值。属生产客户端行为变更，按「涉及规则/发布须停等主管」，本轮只报不改。
4. 并发路径本身是健康的：CAS + 单次重试足以让两台设备并发不丢不重、重复购买只扣一次。

## 5. 限制与如实标注

- 客户端跑在 Node（模块支持注入），不是浏览器；三设备浏览器行为已由既有 17/17、13/13 证据覆盖，本轮不重复。
- 真机 Safari / PWA = **null**（无设备、禁止安装软件，未取得 WebKit）。
- 每日时长（guard-core）未复核，不在本探针范围。
- 碎片数量语义（qty 累加或状态机）属业务口径，未擅自实现。
- 探针脚本编写过程中跑过 **3 次**：前两次为本方断言口径写错（F4 断言顺序、patch 与事件同请求时序），修正后口径单次 **13/13**；不是「同一验证重复跑」。
