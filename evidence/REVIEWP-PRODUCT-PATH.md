# REVIEW-P 7539068303 — 赛车「真实产品启动路径」事务触发同步（隔离候选说明）

**一句话**：上一轮触发器只装在 `official-entry-isolated`（我自己的隔离入口），产品真正走的那条启动路径
没有接。本轮把同一个触发器装进产品入口 `family-preview.mjs` 的 `prepareFamilyPreview()`，
并证明「普通 `localStorage` 方法拦截」在真实浏览器里确实能收到游戏写入——而不是靠测试注入的
store 对象代劳。全程隔离网关 + 生产网络硬阻断，未合并、未部署。

## 一、为什么上一轮的说法不成立（主管的阻断点）

`docs/index.html` 只有一个 module loader：

```js
if (globalThis.__R5_ISOLATION_ACTIVE__ === true) { bootOfficialStartup() }      // 我自己的隔离入口
if (!started) { prepareFamilyPreview(); await import('./assets/index-Cam3Integrated.js') }  // 产品入口
```

上一轮把 `installSyncTransactionTrigger` 写在 `bootOfficialStartup` 里，
那**只有在我打开隔离标志时**才会执行；生产环境永远走 `prepareFamilyPreview`。
所以「正式入口已接线」的说法确实不能成立。本轮改的正是后者。

## 二、本轮改动（4 个文件，生产同步/记账逻辑零改动）

| 文件 | 改动 |
| --- | --- |
| `docs/r5/family-preview.mjs` | 新增 `installProductTransactionTrigger()`，在 `prepareFamilyPreview()` 成功 join 后调用；安装点自报 `installSite=family-preview.prepareFamilyPreview`；幂等（重入不重复安装）；暴露 `__R5_PRODUCT_TRIGGER__` / `__R5_PRODUCT_STORAGE__` 供观测 |
| `docs/r5/sync-transaction-trigger.mjs` | ① 观察点收敛到**普通 Storage 方法**一层（`storage:null` 时不依赖注入视图）；② 新增按来源分计 `viewWrites` / `globalWrites`，让「裸 Storage 拦截是否真收到写入」可被断言；③ 读路径也按命名空间前缀，避免读到生产裸键；④ `pagehide` 立即结算未 flush 的写入（去抖窗口内关页不丢）；⑤ 重复安装守卫（`__r5TriggerWrapped`） |
| `tools/iso-gateway-child.mjs` | 新增测试侧 `--delay`，用于制造「同步仍在进行中」的窗口 |
| `tools/racing-product-path-acceptance.mjs` | 新增验收脚本：真实 `docs/index.html` 原文 + **不设** `__R5_ISOLATION_ACTIVE__` → 走产品路径；16 项断言 |

**没有改**：`family-sync-controller.mjs`、`r5-family-sync.mjs`、`isolated-shared-gateway.mjs`、
`sync-gate.mjs`、`guard-core.mjs`、`racing-vehicle-catalog.mjs`；`PASS_RATIO`、月测阈值、
碎片概率/上限一律未动。

## 三、怎么证明「不是测试注入替代产品接线」

1. **页面是产品原文**：`docs/index.html` 一字未改（只在最前面插一段宿主隔离配置）。
2. **分支是产品分支**：不设 `__R5_ISOLATION_ACTIVE__`，断言 `__R5_OFFICIAL_STARTUP__` 不存在（P1.2）。
3. **安装者是产品代码**：触发器句柄自报 `installSite=family-preview.prepareFamilyPreview`（P1.1）。
4. **拦截的是原生 Storage**：验收脚本传 `storage:null`，只有 `globalStorage=localStorage` 被包一层；
   实测 `globalWrites=15 / viewWrites=0 / watchedWrites=6`（P1.4）——写入确实从裸 Storage 层收到。
5. **写入走产品自己的视图**：交易写入用 `isolation-storage.mjs` 导出的 `previewStorage`
   （与游戏包内 `import {previewStorage as localStorage}` 同一实例），不是测试自建 store。

## 四、实测结果：16/16 PASS（单次运行，未挑结果）

命令：

```
node tools/racing-product-path-acceptance.mjs --run --root . --out evidence
```

| 断言 | 实测 |
| --- | --- |
| P1.1 触发器由 prepareFamilyPreview 安装 | installSite=family-preview.prepareFamilyPreview，prefix=r5.isolation.mom-phone-01. |
| P1.2 未走 official-entry-isolated | `__R5_OFFICIAL_STARTUP__` 不存在 |
| P1.3 join 后本地=云端 | 5000 = 5000 |
| P1.4 裸 Storage 拦截有效 | globalWrites 15 / viewWrites 0 / watchedWrites 6 |
| P1.5 事务后自动上云（无刷新/无手动 sync） | 5,040，时延 5,497ms（含网关注入 1,500ms 延迟），syncs=1 |
| P1.6 账本只记 1 条 | ledger=1 |
| P1.7 购买自动上云 | 3,540 + 服务端 owned=[moto]，ledger=2 |
| **P2a 同步进行中第二笔交易** | 3,540→3,560→3,565，账本 4 条（+40/−1500/+20/+5 各一次） |
| **P2c 旧档 vs 新档冲突** | 本机 9,999 旧档 → 出现家长检查闸门，未上传，云端仍 3,565 |
| **P2d 失败后 pending 保留** | 拦 sync：本地 3,576、云端 3,565、pending=1；放行后云端 3,576、账本 5 条（只入账一次） |
| **P2b 去抖窗口内关页** | 写入后立即导航离开 → 重开后收敛 3,583，账本 6 条，恢复耗时 3,284ms |
| **P2e 三设备读回** | 妈妈 / 外婆 / iPad 三个独立上下文均 3,583 + moto |
| P1.8 零直连生产 | prodRerouted=8、externalBlocked=0、生产路径命中 0 |
| P1.9 无页面脚本错误 | 0 |

证据文件：`evidence/REVIEWP-product-path-evidence.json`（完整 results + 每项 detail）。

## 五、必须说明的限制（不夸大）

1. **交易不是真人点 UI 产生的**：本轮用产品 `previewStorage` 写「金币 + tx（kind/vehicle_id）」这一组
   真实键位，等价于游戏车库落盘的那一步；**真实鼠标/键盘完赛-购买-同步**的证据仍在上一个候选
   `827f5e37`（11/11，含 3 圈完赛、真实购买、三设备读回）。本轮不重复跑它，只补「产品路径接线」这条断链。
2. **服务端是本机隔离网关**（独立子进程 + stateFile），不是真实云端；`--delay 1500` 是注入延迟。
3. **真机 Safari/PWA 未验**（本机无真机，未安装任何软件）；headless Chromium 131 不代表真机性能。
4. **P1.5 的 5.5s 时延**里含网关注入的 1.5s 与轮询粒度，不等于产品真实网络下时延；
   `lastSyncStatus` 在采样时仍为 null（Promise 回调尚未回填），因此断言以「云端已更新 + syncs≥1」为准，
   不以状态字符串为准。
5. 产品 `completeStartup()` 里原有的 15s 周期 `sync()` 未动（属产品既有行为，不是本触发器引入）；
   本轮只保证**事务提交后立即触发**，不靠它兜底。
