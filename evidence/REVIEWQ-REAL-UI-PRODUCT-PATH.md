# REVIEW-Q｜真实产品路径 + 真实鼠标键盘对局 + 真实车库购车 的合并验收

**性质**：隔离研发候选证据，**非发布批准、非最终验收**。两仓 main 未改，未部署、未写生产存档/金币/权威 ledger。

## 为什么做这一步

- REVIEW-O（7536866713）的验收句是：真实 UI 完赛 + 购买后**不刷新**即云端 3,540、第二设备读回车辆与余额、断线重试与重复事件零重复入账。
  但当时跑的是 `official-entry-isolated` 入口。
- REVIEW-P（7539068303）按裁定把触发器搬进**真实产品启动路径** `family-preview.prepareFamilyPreview()`，
  可那一轮只用 `commit()` 写真实键位，**不是真人对局**。
- 两者各占一半。本候选把两条合成一条：真实产品路径 + 真实鼠标/键盘 + 真实车库点击。

## 怎么跑（最小可复跑命令）

```bash
# 完整验收（真实对局约 5–6 分钟）
node tools/racing-product-path-acceptance.mjs --ui --root .

# 真人上手看（打印妈妈/外婆/iPad 三条本机 URL）
node tools/racing-product-path-acceptance.mjs --serve --root .

# 隔离回归
node --test isolation/*.mjs
```

证据：`evidence/REVIEWQ-product-path-ui-evidence.json`（18 项 results + 逐项 detail）、本文件、两张真实截图。

## 结果（单次运行，18/18 PASS）

| 项 | 断言 | 实测 |
|---|---|---|
| Q1.1 | 真实产品路径加载真实游戏 UI | `#playBtn` 存在、`我的车库` 可见、`__R5_GAME_STARTED__=true` |
| Q1.2 | 触发器由产品路径安装、未走隔离入口 | `installSite=family-preview.prepareFamilyPreview`、`__R5_OFFICIAL_STARTUP__` 不存在 |
| Q2.1 | 真实点击选道 + 选车手 | 3 条赛道、8 位车手，选中「老城海滨赛道 共 3 圈」 |
| Q2.2 | 正式比赛开始 | HUD 显示 `第 1 圈 / 共 3 圈` |
| Q3.1 | 真实对局跑完并结算 | 3 圈完赛、**第 8 名 +40**、本地 5,040（耗时 322s，脚本无视觉反馈驾驶） |
| Q4.1 | 不刷新即云端＝本地 | 云端 5,040，1.5s 内追上，无刷新 |
| Q4.2 | 上云发生在完赛结算窗口内 | 结果页前后 15s 内有 `/save/sync`（−3,233ms、−211ms） |
| Q4.3 | 触发器计数如实记录 | `triggerSyncs=0`、`suppressed=24`（见下方「必须说清的一点」） |
| Q4.4 | 账本仅 1 条 | ledger=1 |
| Q5.1 | 真实 UI 点击购车 | 卡片 idx=4、金币 5,040→3,540、`owned=[moto]` |
| Q6.1 | 购买由触发器上云 | 云端 3,540 + `owned.moto`，1.5s，**`triggerSyncs=2`** |
| Q6.2 | 账本 2 条 | ledger=2（完赛奖励 + 购车各一次，无重复扣款） |
| Q7.1 | 同事件重复 flush 幂等 | 连续 3 次 flush 后余额 3,540、ledger 仍 2 |
| Q8.1 | 外婆手机 / iPad 读回 | 两端均 3,540 + moto、pending=0 |
| Q9.1 | 断网时真实 UI 购车 | 本地 3,540→1,540、`pending=1`、云端仍 3,540 |
| Q9.2 | 恢复后只入账一次 | 云端 1,540、ledger=3（3.3s 收敛） |
| Q10.1 | 零直连生产、零外网字节 | `prodRerouted=40`、`externalBlocked=0`、生产路径命中 0 |
| Q10.2 | 无页面脚本错误 | 0 |

## 必须说清的一点：完赛奖励不是触发器送的

Q4.3 的 `triggerSyncs=0 / suppressed=24` 与 Q4.2 的时间线放在一起看，结论只能是：

- `/save/sync` 请求时间线是 **−93,226 / −78,234 / −63,239 / −48,234 / −33,236 / −18,242 ms…**，间隔稳定 15s
  —— 这是产品**原有**的 15 秒轮询（`completeStartup` 里的 `setInterval`，本轮**未改**），不是事务触发。
- 触发器的 24 次 flush 全部判 `gained=false`（`suppressed`），即它调 `capture()` 时待发事件没有变多，
  推测完赛奖励的 tx 已被 15s 轮询先 capture 掉；**但这是推测，本轮没有定位到确凿根因**。

所以我不把「完赛奖励事务触发」算作已通过。**触发器路径的独立证据是 Q6.1**：购买那一刻 `triggerSyncs` 从 0 涨到 2、
1.5s 内云端＝本地并带上 `owned.moto`，且账本没有重复扣款。

**待查项（下一轮）**：为什么完赛奖励写入后 `capture()` 不产生新事件（是键位/事件 id 派生差异，还是奖励写入走的
不是被观察的那条 Storage 路径）。在没有确凿证据前不改同步/记账逻辑，也不把轮询说成触发。

## 顺带修掉的一个真实缺陷

`docs/r5/sync-transaction-trigger.mjs` 的 `flushNow()` 结尾是 `return stats();`，而模块内 `stats` 是**对象**不是函数
（`stats()` 只存在于导出句柄 `handle.stats`）→ 任何调用 `flushNow()` 的代码都会抛 `TypeError: stats is not a function`。
本候选改为 `return {...stats};`。

- 该缺陷在第 Q7 项第一次运行时被真实打到（`page.evaluate` 报 `stats is not a function`），不是静态看出来的。
- 全仓检索：只有本工具与模块自身引用 `flushNow`，既有隔离测试未覆盖 → 属**未被测试覆盖的导出 API**，不是回归。

## 限制（不掩饰）

1. 本机 headless Chromium（chromium-1148），脚本**无视觉反馈**驾驶：本轮用 88 次左右修正 + 4 次 ↺ 复位才跑完 3 圈，
   名次第 8、耗时 322s，与真人手感无关。
2. 服务端是本机隔离网关**子进程** + stateFile，`--delay 1500` 是注入延迟，不等于真实云端时延。
3. 真机 Safari / PWA、真机性能 **= null**（本机无真机、未安装软件）。
4. 产品 `completeStartup()` 里既有 15s 轮询未动（产品原有行为），上面已说明它参与了完赛奖励上云。
5. 闸门与入口过闸仍是 fixture（`active:true` 等），不是生产 `r5_child_complete_course`。
6. 单次运行，未经主管独立复跑。

## 产物

- `tools/racing-product-path-acceptance.mjs`：新增 `--ui` 模式（默认 `--run` 的 16 项 REVIEW-P 路径**未改**）。
- `docs/r5/sync-transaction-trigger.mjs`：`flushNow()` 返回值类型修正（1 行）。
- `evidence/REVIEWQ-product-path-ui-evidence.json`、`REVIEWQ-racing-real-race-result.png`、`REVIEWQ-racing-real-garage-purchase.png`。
