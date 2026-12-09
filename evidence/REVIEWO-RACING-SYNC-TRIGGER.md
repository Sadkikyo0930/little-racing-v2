# REVIEW-O 交付说明 · 赛车事务触发同步 + 2 圈赛道闸门根因（AGO-WB-REAL-002）

响应指令：SUPERVISOR REVIEW-O｜7536866713（2026-12-09T01:17:59Z）。领取回执 7537845576。
基线候选：`9f42b572839511223993837fdb17245ad3595ff0`（REVIEW-N 赛车真实 UI）。两仓 main 未改（racing `3b57b7ec`）。

## 一、主管裁定要点逐条对应

| 裁定 | 本轮落地 | 证据 |
| --- | --- | --- |
| U8 PASS 只是缺陷复现（完赛 +40、购买 -1500 后云端仍 5000，刷新才 3540） | 修复后：完赛/购买**持久化事务提交即触发**既有同步控制器，云端在**不刷新**情况下自动到 5040 → 3540 | S3 / S4 |
| 在真实完赛奖励与购买成功的持久化事务后触发既有同步控制器 | 新增 `docs/r5/sync-transaction-trigger.mjs`，在 `bootOfficialStartup`（隔离入口）安装；观察存档写入这一真实提交点 | 模块 + 安装点 |
| 保持原事件 ID / 幂等 / 旧档保护 / 离线队列 / 权威余额与冲突策略 | 未改 controller 任何逻辑：仍 `eventsFromTx` 的原 tx.id 作 event_id、仍 `journal.pending` 队列、仍 `bridgeCloudCoins` 权威余额、仍 `productionBlocked/gatewayBlocked` | 生产源码零改动（见第四节） |
| 合并并发同步请求 | 去抖 120ms 合并同一事务多键写；controller 自身 `flight + rerun` 再合并 | O4（同步次数 ≤2、四个事件各入账一次） |
| 失败保留待发、不阻塞游戏、不重复扣款 | 失败时事件留 `journal.pending`；`setItem` 立即返回（实测 <10ms，网关慢 300ms 也不阻塞）；重复补偿不重复扣款 | O5 / O6 / O8、R2 / R3 / R4 |
| 可用恢复在线/前台作为补偿，不以刷新或定时轮询代替 | 只挂 `online` + `visibilitychange(visible)`，且仅在 `pending>0` 时补发；无任何周期定时器 | O1 / O9（静置 700/800ms 请求数零增长） |
| 真实 UI 不刷新即云端 3540 | 达成（waitedMs 0–1，`reloaded: false`） | S3 / S4 |
| 第二设备读回车辆与余额 | iPad 上下文独立命名空间读回 3,540 + moto | S5 |
| 断线重试及重复事件零重复入账 | 断线期间云端保持 3540、pending=1；恢复后余额 1500（=3540−2000）只扣一次、权益两车；再次补偿不变 | R2 / R3 / R4 |
| 2 圈赛道误入绑定闸门是否为路由/隔离注入问题 | **是**。已定位并修复（仅验收侧） | 第二节 |
| 月测 `b248284f` / 碎片 `6f7f267d` 冻结 | 未触碰、未改、未跑无关测试 | — |

## 二、2 圈赛道闸门：根因（路由/隔离注入，非生产缺陷）

**现象**：点选 2 圈「🛣️ 海滨高速公路（有车流）」后直接落到「🔑 这次没能验证通过 · 这台设备还没绑定」。

**根因链（A/B 实测）**：

1. 该赛道 `laps:2, traffic:30`；点选时真实游戏执行一次**真实页面导航**到 `?course=expreso`（query 里原 `device=` 参数被丢弃）。
2. 验收页的隔离注入脚本要求 `?device=` 参数：参数丢失 → `DEVICE_NOT_ALLOWLISTED` **早退** → `__R5_ISOLATION_ACTIVE__` / `__R5_TEST_BASE_URL__` / `__R5_TEST_FETCH__` 全部消失。
3. `docs/index.html` 的 module loader 因为隔离标志不存在，走正式路径：`race-guard.mjs` 用 `R5_CONFIG.base`（生产 tcloudbase）做 `/v1/child/entry`。
4. 生产网关对测试设备令牌返回 `R5_MEMBER_DENIED` → `guard-core.deny()` 渲染「这次没能验证通过 / 这台设备还没绑定」。

| 断言 | 修复前（`--legacy-injection`） | 修复后 |
| --- | --- | --- |
| 导航发生 | 是（→ `?course=expreso`） | 是（同） |
| 注入后隔离 globals | `active:false`、`reason:DEVICE_NOT_ALLOWLISTED` | `active:true`、`accReady:true` |
| 生产主机请求 | **1 次** `POST .../r5/v1/child/entry`（本机阻断，零外网字节） | **0 次** |
| 页面结果 | 绑定/拒绝页（`bodyHasBind:true`，见 `REVIEWO-2LAP-legacy.png`） | 车手选择 8 名（`REVIEWO-2LAP-fixed.png`） |

> 「绑定文案」这一格是用**本机桩**把该生产 URL 固定应答 `R5_MEMBER_DENIED` 复现的（`--stub-denied`），
> 属本机模拟，不冒充真实生产响应；真实生产响应本轮一律被阻断，累计零外网字节。

**最小修复（仅验收工具，不碰生产）**：`tools/racing-3device-acceptance.mjs` 注入脚本把设备令牌落一个测试侧键
`r5.iso.acceptance.device`，导航后无 `device` 参数时回读；仍然只允许回环 origin、只允许白名单设备。
生产 `docs/index.html` / `race-guard.mjs` 一行未改：正式环境用 localStorage 设备 + grant，`?course=` 导航不影响资格。

## 三、事务触发同步的实现（`docs/r5/sync-transaction-trigger.mjs`）

- 观察对象：控制器自己的命名空间 store **与** 游戏真实写入目标 `localStorage`（按命名空间前缀过滤），
  因为实机核查发现游戏写的是 `r5.isolation.<ns>.lrv2.garage.*` 前缀键（注入 store 同源，但写入口不同）。
- 一次短去抖（默认 120ms）把同一事务的多键写合并 → `controller.capture()`（纯本地、同步、幂等）计算是否出现新事件；
- 仅当「pending 变多」或「当前车辆变化」才调用既有 `controller.sync()`；不 await、不抛错进游戏代码；
- 失败：事件留在 `journal.pending`；补偿只有 `online` / `visibilitychange`，且 `pending>0` 才发；**无周期定时器**。
- 安装点：`bootOfficialStartup`（隔离入口）成功后安装，暴露 `globalThis.__R5_SYNC_TRIGGER__` 供验收读取统计。

## 四、测试与实测

**A. 专项（真实 controller + 真实隔离网关，`node --test`）**：`isolation/test-reviewo-sync-trigger.mjs` **10/10 PASS**
O1 无写入不触发｜O2 完赛奖励自动同步｜O3 购买自动同步（扣款+权益）｜O4 多键写合并、零重复扣款｜O5 失败保留待发｜
O6 恢复在线只入账一次｜O7 重复事件零重复｜O8 写入不阻塞（<10ms）｜O9 静置无轮询。

**B. 全套隔离回归**：`node --test isolation/*.mjs` → **84/84 PASS**（含既有 09-A/09-C/09-D/coin/rework 全部）。

**C. 真实浏览器（本机既有 Playwright + Chromium 1148，真实鼠标/键盘，不刷新、不手动 sync、不写存档）**
`tools/racing-sync-transaction-evidence.mjs` → **9/10 PASS**（`REVIEWO-RACING-SYNC-EVIDENCE.json`）

| 断言 | 实测 |
| --- | --- |
| S1 触发器安装 | 已装（writes=6） |
| S2 真实比赛 | 3 圈完赛，第 8 名 +40，317s，真实油门/转向/复位（resets=5, steers=89） |
| S3 完赛奖励**不刷新**即上云 | 云端 5040，`reloaded:false`，等待 1ms，观察期额外 sync 调用 0（事务触发已在完赛瞬间完成，`syncs:1/SYNCED`） |
| S4 真实 UI 购买**不刷新**即上云 | 本地 5040→3540，云端 3540 + `owned:[moto]`，等待 0ms，`reloaded:false` |
| S5 第二设备读回 | iPad 3,540 + moto |
| S6 断线购买保留待发 | 拦截 1 次 sync：本地 1540、云端仍 3540、`pending:1` |
| S7 恢复只扣一次 | **该断言在本次运行判 FAIL，属断言口径缺陷**：网关 `applied` 记录把车辆放在 `payload` 而非顶层 `vehicle`，我用 `a.vehicle==='tiger-kart'` 计数恒为 0；行为本身正确（云端 1540、owned 含 tiger-kart）。已修正口径并在下一行专项复验 |
| S7b 再次补偿不重复扣款 | 云端仍 1540 |
| S8 零生产字节/无页面错误 | `prodAttempts:[]`、`pageErrors:[]`（页面内 39 次生产域名请求全部被隔离路由改写到本机） |

**D. 断线重试专项复验**（`tools/racing-offline-retry-evidence.mjs`，修正口径后重跑，全程未刷新）→ **6/6 PASS**
R1 在线购买自动上云（5000→3500，waited 0ms）｜R2 断线购买：本地 1500、云端 3500、pending=1｜
R3 恢复：云端 1500、`tiger-kart` 恰好 1 条入账、owned=[moto,tiger-kart]、pending=0｜R4 再补偿仍 1500｜R5 零生产字节。

## 五、限制（如实）

- 服务端是**本机隔离网关**（独立子进程 + stateFile），不是生产；过闸仍是 fixture；上游事务由真实游戏结算产生，
  但**云端只到隔离网关**；未写生产存档/金币/ledger。
- 设备是同机三上下文（mom/grandma/ipad 命名空间），不是真机；**真机 Safari / PWA = null（未验）**。
- 比赛为无人值守脚本用鼠标/键盘真实驾驶完成（第 8 名），非人工试玩；无头软件渲染，性能不代表真机。
- 2 圈赛道的修复属**验收侧注入**，不是产品缺陷修复；生产入口不需要改，但若将来生产也用 `?course=` 深链且依赖
  查询参数取设备，则需同步评估（本轮未见此依赖）。
- 月测阈值仍待老板裁决（80% 与成绩覆盖规则未改）；碎片生产配置根因仍 null，不补发。

## 六、冰川独立小段的可访问链接（不公开部署、不扩图）

候选 `a594b3ad2975e8896412f66f0a6dec496fa16d94`（分支 `work/ago-wb-real-002-reviewn-ice-standalone-20261209`）：

- 截图 1（左半屏触摸左转）：`https://github.com/Sadkikyo0930/little-racing-v2/blob/a594b3ad2975e8896412f66f0a6dec496fa16d94/evidence/REVIEWN-ICE-mobile-01-touch-left.png`
- 截图 2（右半屏触摸右转）：`.../evidence/REVIEWN-ICE-mobile-02-touch-right.png`
- 截图 3（撞冰壁短暂减速）：`.../evidence/REVIEWN-ICE-mobile-03-collision-slowed.png`
- 视频（iPhone 13 视口真实触摸驾驶 WebM 668,868B）：`.../evidence/REVIEWN-ICE-mobile-drive.webm`
- 说明：`.../evidence/REVIEWN-ICE-STANDALONE.md`（本机运行方式、触屏说明、10/10 实测表）

本机运行（无需公网）：`node tools/build-ice-standalone.mjs && node tools/ice-standalone-serve.mjs` →
`http://127.0.0.1:8787/docs/ice-canyon-lab/index.html?drive=1`；手机同 Wi-Fi 需显式 `--lan`。
