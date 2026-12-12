# P0-1 跨设备同步 · 学习记录 / 剧情 / 认领的跨设备合并（候选，未合并 main）

- 工单：Issue30 P0-1「赛车跨设备同步」（基线 `a8d1872223dda142a137b83956af0a80c1820cec`；本轮父提交 `0b0a380`＝上轮字段权威候选；racing `main` 仍 `3b57b7ec`）
- 分支：`work/ago-wb-real-002-crossdevice-field-authority-20261212`（继续该分支，最小增量）
- 本轮时间：`2026-12-12T05:33Z` 起 → `2026-12-12T06:16Z`（北京 `13:33` → `14:16`）
- 状态：**候选，未合并、未部署、未写生产、未改 main、未改调度**。隔离网关 + `127.0.0.1` + `TEST_FAMILY`，生产存档/金币/权威 ledger 零写入。

## 1. 上一轮留下的缺口（先证明缺口是真的，再修）

上一轮（`0b0a380`）只修了「服务端返回**缺字段**时不要清空本地」，属于**拉取侧**。
**上传侧**（`buildPatch`）仍然只按「本机本地那份存档」整包发送：

```js
// 上一版 buildPatch(local)：patch 里没有服务端刚返回的状态
story: asObj(l.story), study: asObj(l.study), claims: asArr(l.claims),
```

后果是标准的跨设备覆盖：外套设备两天没同步 → 它本地的学习/剧情 map 里没有另一台设备新写的键 → 它一同步就把服务端那份**整块替换**成自己这份。
拉取侧再并集也救不回来，因为服务端此时已经真的没有那条记录了。

这件事能不能定性成缺陷，取决于服务端对 `patch` 各字段的合并语义。**本轮没能验证**（生产只读通道不在会话内，见 §5），因此不能假设服务端「会并集」。可确定的是：

> 客户端的正确做法不依赖于服务端语义 —— 上传前先把「本次刚拿到的服务端状态」与本地并集。这样服务端无论 replace 还是 union，都不会丢记录。

## 2. 本轮改动（三处，全部在客户端）

| 位置 | 改动 |
|---|---|
| `buildPatch(local, serverSave)` | patch 以**本次 GET 到的 `save`** 为基线取并集：`owned` 并集、`story/study/achievements/reward_ledger` 单调 map 键并集、`claims/coin_rewards` 按 id 并集（`slice(-60)`）、`chapter1/2_state` 取两者较大档位 |
| `createFamilySync.sync()` | `const patch = buildPatch(local, view.save)`（把 GET 结果传进去，原来只用 `local`） |
| `writeLocalSave()` | 拉取侧同样改为并集：`story/study/achievements/reward_ledger` 键并集、`claims` 按 id 并集；`items/fragments` **保持服务端权威**（消耗掉的不复活） |

新增导出（供测试与排障）：`mergeLeaf()`、`mergeMonotonicMap()`、`unionList()`；`writeLocalSave()` 返回值新增 `conflicts` 计数。

### 合并规则（`mergeLeaf`）

| 同键两侧形态 | 结果 | 理由 |
|---|---|---|
| 数值 / 数值 | 取**较大**者 | 学习时长、计数类：另一台设备落后时不得回退，也不做「两台相加」（相加会把同一天重复计） |
| 布尔 / 布尔 | 或 | 「完成过」不可撤销 |
| 对象 / 对象 | 递归合并 | `{'2026-12-12': {minutes: 20}}` 这类日键结构 |
| 数组 / 数组 | 并集去重 | — |
| 一边数字一边对象 | **保留本地** + `conflicts++` | 不猜形态、不静默丢；冲突数进返回值，供人工复核 |
| 其余不同字符串 | 保留本地 + `conflicts++` | 同上 |

**为什么不是「整块取服务端」**：工单明确禁止「不得简单取最大金币或覆盖新存档」。金币仍走 ledger 权威（未改），
学习/剧情/认领是**单调累积**语义，用「缺则补、多则留、数值取大」才是最小破坏。
`fragments/items` 故意**不并集**：消耗是真实的负数变化，并集会复活已花掉的碎片。

## 3. A/B 与三设备实测（L3：真实 HTTP 往返）

`tests/sync-cross-device-merge.test.mjs` → **12/12**。全部经 `127.0.0.1` 真实网关（`node:http`）+ 真实 `createFamilySync` / `createSyncController`，不是内存桩。

| 用例 | 服务端语义 | 结果 |
|---|---|---|
| CM-1 | `patchMode='replace'` | **旧客户端**（`legacyBuildPatch`，逐字符照抄上一版）同步后，mom 的 `2026-12-10` 学习记录**真的消失**（缺陷复现，不是推测） |
| CM-2 | `replace` | 新客户端：两台设备的学习记录、剧情、认领全部留在服务端 |
| CM-3 | `union` | 新旧客户端都不丢；新客户端不放大记录（幂等） |
| CM-4 | `replace` | 三设备真实链路：mom 写 12-10、grandma 写 12-11 → **iPad 首次 join** 后同时看到两条 + `chapter1=playing` |
| CM-5 | `replace` | 第二台设备同步后，它本地原有的记录不被服务端这份抹掉（拉取侧并集） |
| CM-6 | `union` | 同日 `2026-12-12`：20 分钟 vs 35 分钟 → 合并为 **35**（不回退、不累加成 55） |
| CM-7 | — | `buildPatch` 不把 `done` 传成 `idle`（服务端更靠前时跟服务端） |
| CM-8 | — | `claims` 按 id 去重、`slice(-60)` 且不裁掉本地最新一条 |
| CM-9 | — | `fragments` 仍以服务端为准（3 → 0 生效，不复活） |
| CM-10 | — | 同键形态冲突保留本地且 `conflicts=1` |
| CM-11 | — | 服务端空对象不清空本地，`sources.study='local'` |
| CM-12 | — | `buildPatch(local)` 单参调用仍可用（向后兼容） |

网关侧同步补齐：`tests/fixtures/isolated-shared-gateway.mjs` 此前 `save()` **完全不返回** patch 字段、`sync()` 也**完全忽略** `body.patch`
—— 等于「跨设备记录合并」在隔离契约里从未落地，任何一方都测不到。本轮新增 `patchFields` 状态 + `patchMode`
（`replace` / `union`）双语义，并在响应里回 `patch_applied` 便于断言。

### 回归

| 套件 | 本轮 | 父提交 `0b0a380` |
|---|---|---|
| `tests/sync-field-authority.test.mjs` | **20/20** | 20/20（FA-20 断言按并集语义更新：`story` 由 `{n:1}` → 并集三键，`claims` 1 → 2 条；这是行为变更的显式证据，非「改测试凑绿」） |
| `tests/sync-cross-device-merge.test.mjs` | **12/12**（新增） | 不存在 |
| `tests/racing-crossdevice-browser.e2e.mjs` | 见 §4 | 23/23 |
| `tests/pwa-fullscreen.test.mjs` | 10 过 / 13 失败 | 10 过 / 13 失败（逐条相同，均为陈旧字面量断言，非本轮引入） |

## 4. 真实浏览器（Chromium × 3 独立 context）

`tests/racing-crossdevice-browser.e2e.mjs` 用真实 Chromium 三独立 context + 真实 controller/SDK 跑完整链路；
本轮只改客户端合并逻辑，未改页面；CD-2 断言「网关存档不含 story/study → 本地不被清空」仍成立（网关现在返回空 map，`mergeMonotonicMap` 判为 `local`）。
实测结果见本轮 Issue30 回帖（写入时以实际输出为准，不预填）。

## 5. 未验证 / 仍为 null 的项（不假装已验）

| 项 | 状态 | 说明 |
|---|---|---|
| 生产服务端对 `patch` 各字段的合并语义（replace vs union） | **null** | 生产只读通道不在本轮会话内；两仓 main 均未改。正因如此才做「客户端先并集」，使两种语义都安全 |
| 生产 `expected_revision` / `REVISION_CONFLICT` 在并发下的实际行为 | **null** | 只在隔离网关验证了 `revision++`；生产并发窗口未测 |
| 学习 map 的**真实**键与值形态 | **部分** | 仓库内可证的是「单调 map」语义（`docs/assets/index-rUAxBkOP.js` 备份导入：`if (!i.study[e] && t) i.study[e] = t`，剧情同形）；日键里的 `minutes` 结构来自本单夹具，**未从生产数据确认** |
| 每日时长精确跨设备累加 | **null** | 同一日两台设备各自记时长，正确业务值应相加；但「相加」会在两台都同步同一段时长时重复计。取较大者是**不丢、不重复**的下界，精确值需服务端计数器（DDL 级变更，未做、需裁决） |
| 真机 Safari / PWA 三设备（妈妈手机、外婆手机、iPad） | **null** | 本机只有 Chromium，无真机 |
| 生产闸门缺口（controller 无 `productionBlocked`，`family-preview.mjs:55` 不传 `baseUrl` → 落生产） | **只报不改** | 上一轮已报；属安全策略变更，未获批不动 |

## 6. 对发布的影响

- 运行时改动文件仅 2 个：`docs/r5/r5-family-sync.mjs`（+92/−19）、`tests/fixtures/isolated-shared-gateway.mjs`（仅测试夹具，**不进运行时清单**）。
- `docs/r5/family-sync-controller.mjs` 本轮**未改**（上一轮已修确认项归一）。
- 若发布，必须同时更新已装设备的 SW 预缓存（`r5-family-sync.mjs` 属 CORE 运行时），否则旧缓存会继续用旧合并逻辑。
- 未合并、未部署、未申请发布授权。
