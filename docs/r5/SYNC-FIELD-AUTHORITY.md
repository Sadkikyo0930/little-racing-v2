# P0-1 跨设备同步 · 字段权威与合并策略（候选，未合并 main）

- 指令来源：Issue30 工单 P0-1（基线 `a8d1872223dda142a137b83956af0a80c1820cec`）；本轮候选分支 `work/ago-wb-real-002-crossdevice-field-authority-20261212`（父 `3b57b7ec` = 当前 main）。
- 范围：只改客户端写回逻辑（`docs/r5/r5-family-sync.mjs` 的 `writeLocalSave`）+ 补一个缺失依赖（`docs/r5/sync-retry.mjs`）+ 测试与夹具。**未改 main、未合并、未部署、未写生产、未动调度。**

## 1. 问题（不是推测，有 A/B 实跑）

`main@3b57b7ec` 的 `writeLocalSave()` 是**整块覆盖**语义：

```js
put('lrv2.garage.coins', { coins: Number(s.coins_balance || 0), ... });   // 缺字段 → 0 元
put('lrv2.garage.owned', owned);                                          // 整体替换 → 车会消失
put('lrv2.garage.rewards.story', asObj(s.story));                         // 缺字段 → {}
put('littleRacingV2.story.chapter1', { state: s.chapter1_state || 'idle' }); // 可把 done 打回 idle
```

只要服务端返回的 `save` 缺少某个字段（老版本服务端、灰度中的部分下发、字段改名、或隔离网关这种最小实现），
本地就会把对应进度**清空/回退**——正是工单禁止的「覆盖新存档」。

`tests/sync-field-authority.test.mjs` 里 `legacyWriteLocalSave()` 是 main 旧实现的**逐字符照抄**，A/B 结果：

| 场景 | 旧实现（main） | 新实现 |
|---|---|---|
| 服务端 `save` 无 `story` | 本地剧情 → `{}`（清空） | 保留 |
| 服务端 `save` 无 `coins_balance` | 本地金币 → `0` | 保留原值 |
| 服务端 `owned` 为空对象 | 已购车辆全丢 | 并集，不丢 |
| 服务端 `chapter1_state=idle` | 本地 `done` → `idle`（剧情回退） | 保持 `done` |
| 服务端 `coins_balance=0`（真花光） | 写 0 | 写 0（0 是合法值，不当缺字段） |

## 2. 新策略（每字段权威来源）

| 字段 | 权威 | 规则 |
|---|---|---|
| `lrv2.garage.coins.coins` | 服务端 ledger | 仅当服务端给出**非负整数**时覆盖；缺字段/`null`/`''`/负数/小数 → 保留本地。金币永不做「取最大」 |
| `.coins.appliedRewards` | 服务端 | 服务端给了非空数组才覆盖，否则保留 |
| `.owned` | 服务端 + 本地并集 | 权益单调：已购车辆不因服务端缺字段消失；生日车并集后仍剔除 |
| `.current` / `lrv2.vehicle` | 服务端优先 | 服务端车名合法则用；缺字段保留本地（不把刚换的车打回红色）；生日车强制 `red` |
| `rewards.story` / `rewards.study` | 服务端 ∪ 本地（**单调 map 键并集**） | 缺字段或空对象 → 保留本地；两边都有则按键并集（数值取大、布尔取或、对象递归、数组并集）。**2026-12-12 起**，见 `SYNC-CROSS-DEVICE-MERGE.md` |
| `.claims` | 服务端 ∪ 本地（按 id 并集） | `slice(-60)` 上限保留，不裁掉本地最新一条 |
| `.achievements` / `reward-ledger` | 服务端 ∪ 本地（键并集） | 同上 |
| `chapter1/2.state` | 单调闸门 | `idle < playing < done`，只前进不后退；另一台旧设备同步不得回退剧情 |
| `.items` / `.fragments` | 服务端（有则覆盖） | 服务端明确给出更小值即生效（**不做 max，避免把消耗掉的碎片复活**） |
| `.meta` / `.tx` / `.driverSkin` | 本地 | 永不写（`tx` 仅展示，`meta` 由本地 persist 维护） |
| 设备私有键 | 设备 | 音量/画质/`r5_device`/`r5.grant` 永不上传、永不被覆盖 |

`writeLocalSave()` 额外返回 `sources`（每字段 `server`/`local`/`union`/`merge`）与 `conflicts`（同键形态冲突数），
让测试与排障能直接看到「谁赢了」，而不是只看最终值猜来源。

> **2026-12-12 增补（`SYNC-CROSS-DEVICE-MERGE.md`）**：上面的表只解决「服务端缺字段别清空本地」（拉取侧）。
> 上传侧 `buildPatch(local, serverSave)` 本轮也改为「以本次 GET 到的服务端状态为基线取并集」，
> 否则落后设备一次同步就会把另一台设备新写的学习/剧情/认领记录整块覆盖。`items` / `fragments` 仍不做并集。

## 3. 第二个真缺陷（A/B 实跑才发现，比字段覆盖更严重）

`docs/r5/family-sync-controller.mjs`（main@3b57b7ec）里有这一行：

```js
const confirmed = new Set([...(response.applied_events || []), ...(response.duplicate_events || [])]);
capture();
journal.pending = journal.pending.filter(e => !confirmed.has(e.event_id));   // 字符串 has 对象 → 永假
```

服务端确认项可能是 `{event_id}` **对象**，而这里 `has()` 传的是**字符串**，永远不命中。后果（本轮浏览器实跑复现）：

- `pending` 永不清空 → `if (changed || journal.pending.length) continue` 每轮 continue，`batch<20` 跑满 → 返回 **`PENDING`**；
- 因此 `writeLocalSave(response.save)` 永远不执行 → **孩子跑完一局，金币永远停在本地旧值**（服务端其实已经入账，服务端余额 150，本地仍 100）；
- 一次 `sync()` 打出 **40 个请求**（20×(get+sync)），云端每次都要处理这批重复事件（靠 event_id 幂等才没重复加币）；
- 队列永远排不空 → 下次同步继续重放同一批事件。

修法：把确认项归一成 id 字符串再比对（8 行工具函数），其余闸门一行未动。修复后同一场景：`SYNCED`、本地金币 150、请求数 2。

> 说明：本轮曾误以为 main 上「controller 静态依赖 `./sync-retry.mjs` 但文件缺失」。**该说法不成立**——`git show 3b57b7ec:docs/r5/family-sync-controller.mjs` 第 1-2 行只 import `r5-family-sync.mjs`，`git grep sync-retry 3b57b7ec -- docs` 为空。`sync-retry.mjs` 是后续候选分支（REWORK 系列）才引入的 helper，未合并，因此本轮**不从别的分支搬它**，候选里也不含该文件。

## 3.1 只报不改（需主管裁决，本轮没动）

`main` 的 controller **没有任何生产闸门**：没有 `productionBlocked`/`gatewayBlocked`/`allowedBase` 三重校验，`guardedFetch` 只做 15s 超时。
`docs/r5/family-preview.mjs:55` 调用时**不传 `baseUrl`**，于是 `base = REAL_GATEWAY`（生产 `normal-goose…/r5`）、`expectedFamily` 默认 `PRODUCTION_FAMILY`。
即：任何传给 `baseUrl` 的错误值都会把 `x-r5-device` 令牌原样发到那个地址，客户端不会拦。

浏览器 E2E 的 `CD-20` 就是这条的实证：故意传生产域名 + `expectedFamily=TEST_FAMILY`，**客户端照样发出了 1 次请求**（被夹具 fetch 拦成 `SHOULD_NOT_CALL`）。
加白名单/生产闸门属于安全策略变更，按工单「不擅自改安全配置」，本轮**只给证据与推荐改法**，不改。

## 4. 证据（本轮实跑）

| 项 | 结果 |
|---|---|
| `node tests/sync-field-authority.test.mjs` | **20/20**（含 5 条 A/B 对照：旧实现清空/回退 vs 新实现保留） |
| `node tests/racing-crossdevice-browser.e2e.mjs` | **23/23**（真实 Chromium 1148 × 3 个独立 context；真实 controller/SDK；隔离网关 127.0.0.1 + TEST_FAMILY） |
| `node tools/test-family-sync.mjs`（既有回归） | PASS（未回归） |
| `node tests/pwa-fullscreen.test.mjs`（既有） | 10 过 / 13 失败，**与父版 `3b57b7ec` 逐条相同**（该组是对 PWA 全屏旧分支的字面量快照断言，与本改动无关） |

浏览器 E2E 覆盖：三设备恢复一致、A 离线跑一局后同步、B 追平余额且不丢自己的车、重复 `event_id` 不二次加币、
并发同步不重复入账、断网时明确失败且队列不丢、网关重启后从磁盘状态恢复并只补入账一次、旧档闸门零请求。

## 5. 明确未验 / 仍为空

1. **真机**：妈妈手机 / 外婆手机 / iPad 的 Safari、PWA 安装态、真机 localStorage 配额与 iTunes/系统清理 —— **null**。本轮三个「设备」是 Chromium 三份独立 profile，**不等价于真机**。
2. **生产服务端**：`/v1/racing/save/get|sync` 真实实现的合并规则、`expected_revision` 是否强校验、`story/study/claims` 是否真的下发 —— 无生产只读入口，**null**。
3. 隔离网关不校验 `expected_revision`，因此 `REVISION_CONFLICT` 重试分支本轮**未被触发**（只证明了并发下不重复入账）。
4. 学习记录/每日时长的服务端字段名与结构（本轮只验证「本地不被清空」，未验证「跨设备合并后的时长数值」）。
5. 旧档备份恢复的媒体/截图证据、以及备份文件与生产备份工具 v2.0 的逐字节兼容 —— 未做。
