# 赛车「事务触发同步」与产品自带 `scheduleFamilySync` 的重叠 — 根因与归因

性质：**隔离研发核查（只读生产源码 + 测试侧最小增量）**，不改生产代码、不合并、不部署、不写生产存档。
对象仓库 `Sadkikyo0930/little-racing-v2`，生产 main `3b57b7ec021798e37074305031560c3b0635bb7b`（2026-12-01T12:53:08Z）。
产生轮次：AGO-WB-REAL-002 主动推进（2026-12-09，无新主管指令轮）。

---

## 1. 结论（一句话）

**真实产品路径本来就在每次存档写入后触发同步**：`family-preview.mjs` 早已导出
`scheduleFamilySync()`（capture 微任务 + 300ms 后 `sync()`），游戏主包在每次写入的
`lo()` 里都会调用它。REVIEW-O/REVIEW-P 新增的 `sync-transaction-trigger`
（写入后 capture + 120ms 后 sync）是**同一机制的第二种实现**；
真实对局时产品路径的微任务 capture 先把事件收进 `pending`，触发器 flush 时自然「没有新事件」，
于是表现为 `triggerSyncs=0 / suppressed=24`。

因此 REVIEW-O 提出的「真实事务后不自动上云、只能靠 15s 轮询」**不是产品缺陷**，
而是当时验收跑的是 `official-entry-isolated` 分支（该分支不初始化 `family-preview`，
`scheduleFamilySync` 因 `controller` 未就绪直接 return）。

## 2. 生产 main 的源码事实（REST 回读，非推断）

| 文件 | main blob | 事实 |
| --- | --- | --- |
| `docs/r5/family-preview.mjs` | `d76baceb4ca4`（4,644 B） | 导出 `scheduleFamilySync()`；含 `queueMicrotask(capture)` 与 `setTimeout(sync, 300)`；另有 `setInterval(..., 15000)` 的兜底轮询 |
| `docs/assets/index-Cam3Integrated.js` | `81ef8ae92e7b`（793,882 B） | `import {scheduleFamilySync} from '../r5/family-preview.mjs'`；写入函数 `lo(e,t){ localStorage.setItem(e,t); scheduleFamilySync(); }`（`scheduleFamilySync` 全文出现 4 次） |

`scheduleFamilySync()` 原文（main）：

```js
export function scheduleFamilySync() {
  if (!controller?.joined()) return;                              // ① 隔离入口分支在此直接返回
  if (!controller.blocked()) render({status:'PENDING'});
  if (!captureQueued) { captureQueued = true;
    queueMicrotask(() => { captureQueued = false; controller.capture(); }); }   // ② 微任务先 capture
  clearTimeout(timer); timer = setTimeout(() => controller.sync(), 300);       // ③ 300ms 后上云
}
```

## 3. 两个既有实测数据点（互为 A/B）

| 轮次 | 场景 | 是否调用 `scheduleFamilySync` | 结果 |
| --- | --- | --- | --- |
| REVIEW-Q `c6201e68` P1.5 | 测试侧 `log.commit()` 直接写产品视图键 | **否** | 触发器 `triggerSyncs=2`、云档 1.5s 内更新 → 触发器单独可用 |
| REVIEW-Q `c6201e68` Q7 | **真实鼠标键盘对局**完赛 +40 | **是**（游戏 `lo()` 内） | 触发器 `triggerSyncs=0 / suppressed=24` |

两组唯一的差别就是 `scheduleFamilySync()`。前者证明触发器本身有效，后者证明它在真实路径上被产品机制压制。

## 4. 用可控时序把机制钉死（测试侧最小增量）

`tests/racing-sync-trigger-overlap.test.mjs`（3/3 PASS，`node --test`，无需浏览器）：

- **O1** 只有触发器：写入 → 119ms 不 capture → 120ms capture 一次并 `sync` 一次（`syncs=1 / suppressed=0`）。
- **O2** 产品路径先 capture（等价 `scheduleFamilySync` 的 `queueMicrotask` + 300ms `sync`）：
  微任务跑完 `pending=1`；触发器 120ms 到期时再 capture 也拿不到新事件 →
  `suppressed=1 / syncs=0`；上云由产品 300ms 的 `sync()` 完成。
- **O3** 去抖窗口内触发 `pagehide`：触发器立即结算并 `sync` 一次，事件不会丢到下一轮。

O2 的输出与 REVIEW-Q Q7 观测到的计数形态完全一致。

## 5. 影响与建议（**待主管裁定，本单不擅自处置**）

1. 现候选 `c6201e68` 中的触发器在真实产品路径上**基本是空转成本**（每笔事务多一次 capture + 一次去抖定时器），
   不产生重复入账（capture 幂等、事件 ID 稳定），但也没有额外收益。
2. 三种可选处置，均需主管决定后再动：
   - (a) **撤销产品路径接线**，触发器只保留在隔离入口作对照；
   - (b) 保留但降级为**兜底**：`flush` 前先判断 `pending()` 是否已在增长，避免重复 capture（仍需证明不破坏 pagehide 结算）；
   - (c) 维持现状，但回报口径改为「产品路径已自带事务触发，本触发器仅为双保险」，不再宣称「修复了不自动上云」。
3. 与「不以刷新或定时轮询代替事务触发」的约束不冲突：产品路径的 300ms 由写入驱动，15s 只是兜底轮询。

## 6. 限制与未完成项（如实标注）

- 本轮的**浏览器 A/B 探针未跑通**：自建宿主在 `race-guard` 启动闸门处收到 403（`/v1/child/entry` 被错误路由到隔离网关），
  产品分支未进入，故未取得新的端到端时序数据。**未改任何生产代码**，探针脚本未入候选。
- O2 的「产品路径」是按其源码逐行等价的最小桩（`queueMicrotask` + `setTimeout`），不是 `family-preview` 模块本体；
  模块本体依赖 DOM 与网关，需真实浏览器整页（本轮条件不足）。
- 真机 Safari/PWA、真机性能仍为 `null`。
- 生产 main 之外的分支/候选状态未变；`b248284f`（月测）、`6f7f267d`（碎片）、`a53ce956`（三设备）保持冻结未动。

---

## REVIEW-R 收尾（2026-12-09）：触发器「让位」，同一事务只由一条机制同步

**结论（对上一节归因的处置）**：不改产品 main 的行为语义，而是把第二份实现降级为**兜底**——产品自带的 `scheduleFamilySync()` 已为本次写入排好 `queueMicrotask(capture)` / 300ms `sync` 时，事务触发器**直接让位**：不 capture、不 sync、也不挂额外的同步请求，只记 `handedOff`。

### 代码增量（2 个生产文件，均为最小改动）

1. `docs/r5/sync-transaction-trigger.mjs`
   - 新增可选注入 `productSyncScheduled: () => boolean`；
   - `flush()` 在 capture 之前先判定，`true` → `stats.handedOff += 1` 并直接返回（**零额外开销**，连 `capture()` 都不调用）；
   - `stats` 新增 `handedOff` 计数，便于验收断言。
2. `docs/r5/family-preview.mjs`
   - `installProductTransactionTrigger()` 注入 `productSyncScheduled: () => captureQueued === true || timer !== null`；
   - 附带修一个真实小缺陷：300ms 同步定时器回调里原先不回置 `timer`，句柄永远非空 → 让位判定会一直接管、兜底能力失效。现改为 `timer = setTimeout(() => { timer = null; controller.sync(); }, 300)`。

### 为什么不是「删掉接线」

删掉会让"产品未排程"的窗口（例如 controller 尚未 `joined()`、或在 `prepareFamilyPreview` 之外的启动分支）失去兜底；保留 + 让位同时满足两件事：产品路径不重复同步、异常路径仍有人接。

### 测试（本机实跑，非主管独立复跑）

`node --test tests/racing-sync-trigger-overlap.test.mjs` → **6/6 PASS**（新增 3 项）：

| 用例 | 断言 |
|---|---|
| O4 | 产品已排程 → `flushes=1 / handedOff=1 / syncs=0`，且 `controller.calls.capture===0`（证明零额外开销，不只是"压制"） |
| O5 | 产品未排程 → `capture=1 / syncs=1 / handedOff=0`（兜底未被削弱） |
| O6 | 同一进程内先让位后兜底：`handedOff=1`、第二笔 `syncs=1` |

`node --test isolation/*.mjs` → **84/84 PASS**（未为迁就测试改动任何生产逻辑）。

### 口径修正（避免再次误报）

- 之前 REVIEW-O/P 的"真实事务后不自动上云、只能等 15s 轮询"是**隔离入口分支**的产物（该分支不初始化 `family-preview`，`scheduleFamilySync` 因 controller 未就绪提前 return），**不是产品缺陷**；产品主路径本来就由写入驱动同步。
- 因此不再宣称"修复了不自动上云"；本轮交付的是**去重 + 兜底**，并明确产品 15s 只是兜底轮询、300ms 同步才是主路径。

### 限制

- 本轮未再跑真实浏览器整页 A/B（上一轮 REVIEW-Q `c6201e68` 已有 18/18 真实鼠标键盘证据），因此"让位在真实游戏包内生效"目前只有**单测级**证据（用最小桩复刻 `scheduleFamilySync` 时序），真实整页复核仍开放。
- 真机 Safari/PWA、真机性能 = `null`。
