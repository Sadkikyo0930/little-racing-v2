# AGO-WB-REAL-002 · REVIEW-RF 三设备断线重放 + 生产网络硬阻断

**性质**：无人值守隔离研发巡检**阶段交付，非结项、非发布批准**。
**候选 commit**：`dbb4bff2ffcdf2b42fdffe091e3b81369555d15b`（父 `02ad16a1c2a4`，仓库 `Sadkikyo0930/little-racing-v2`，分支 `work/ago-wb-real-002-reviewrf-disconnect-replay-20261210`，**未合并 main**）。
**最终游戏使用版本**：**无**（本轮只改测试侧网关与证据工具，未改游戏运行包、未改生产同步代码语义）。

## 这轮补的是哪一条

SUPERVISOR-CLOSEOUT-20261210（`7578962602`）第 2 项点名、上轮未在真实游戏页跑到的：
「验证实际游戏页面的字段级旧档保留、金币幂等、车辆及生日车、**三设备断线重放**和**生产网络硬阻断**」。

## 一句话结论

一台设备断网攒事件、另两台真实推进服务端 revision、断网设备重连时 POST 被真实挂起制造 CAS 冲突 —— 客户端既有「重读 → 重试」路径跑通，云端按事件账本收敛到 5120（= 5000+30+40+50），事件只入账一次，本地余额取服务端权威值，字段级旧档不被抹空。**21/21 PASS**。

## 主管 7581049666 第 2 项点名的另外三处

| 项 | 处理 |
|---|---|
| `COIN_MAX=1e9` 无合同依据 | **已删除**。`validCoins()` 改为「非负 + `Number.isSafeInteger`」，不新增任何业务上限；上限由服务端合同决定，客户端不臆造（代码内已注明出处） |
| 重读 revision 不得倒退 | 冲突重读后 `revision = max(已知, 重读值)`；SYNCED 时上报的 revision 也取「响应值/重读值」较大者 |
| 服务端已应用事件重放不重复扣款 | D15：外婆手机重放妈妈手机同一 `event_id` 的购买事件 → 服务端 `duplicate_events` 幂等确认，云端仍 3620，`applied` 中该 id 只有一条 |

## 怎么复跑

```
node tools/racing-3device-disconnect-replay.mjs --root <赛车仓库根> --out evidence
```

## 文件清单

| 文件 | 性质 |
|---|---|
| `tools/racing-3device-disconnect-replay.mjs` | 新增：本轮证据主脚本（21 项断言） |
| `docs/r5/isolated-shared-gateway.mjs` | 改：新增**默认 off** 的 `expectedRevisionMode='strict'`（仅测试侧，不自定生产合并口径） |
| `tools/iso-gateway-child.mjs` | 改：`--cas strict` 透传 |
| `tools/racing-3device-acceptance.mjs` | 改：`startGateway({cas})` 可选参数，默认行为不变 |
| `docs/r5/r5-family-sync.mjs` | 改：删 `COIN_MAX=1e9`（改安全整数 + 非负）、revision 重读不倒退 |
| `tools/racing-owner-acceptance.mjs` | 改：生产指纹表更新为授权变更后的新 blob |
| `evidence/REVIEWRF-3DEVICE-DISCONNECT-REPLAY.json` | 新增：21/21 原始证据 |
| `evidence/RF-*.png` | 新增：三设备横屏截图（同步后 / 重载后各一组，共 6 张） |

## 回归（同一工作树）

- 三设备顺序验收 `racing-3device-acceptance --run`：**17/17**（CAS 默认 off，行为不变）
- `isolation/*.mjs`：**84/84**
- `racing-owner-acceptance --check`：**22/22**，生产文件指纹 5/5 与 main 一致

## 只报不改的三条发现

- **RF-F1（P2）** 真实 `docs/index.html` 第 27–33 行用 `<link rel=stylesheet>` 引 Google Fonts。资源型请求不走 `window.fetch`，页面内隔离路由拦不住；大陆网络通常不可达 → 字体回退/首屏变慢。零外网字节只能靠浏览器层阻断实现。
- **RF-F2（P1）** 本地 tx 若生成不出合法事件（本轮用生日车购买 tx 触发），`capture()` 会把它放进 `quarantined` 并把 `journal.blocked` 置 `REVIEW_REQUIRED`，该设备此后所有 sync 都先返回 REVIEW_REQUIRED，直到人工审核放行。
- **RF-F3（P1，观感）** 同步写入 localStorage 后运行中的游戏金币 HUD 不重绘：云端已是 3620，屏幕仍显示 5030 / 5000，重载后才变 3620（截图可直接对比）。是否进入车库或重开一局后自愈，本轮未验证。

## 未验 / 阻塞（如实）

- 真机 Safari / PWA：`null`（WebKit 未安装且禁装）
- 生产服务端是否对 `expected_revision` 做 CAS：**未知**（F4a/b 合同待主管裁决）；本轮只验证客户端既有代码路径，**不据此断言生产行为**，也不改后端合并口径
- 隔离网关**不读 patch**（既有事实）：本轮证明的是「事件账本收敛 + 客户端字段级写入」，不能证明生产端 patch 合并语义
- 每日时长 / 碎片真实只读核查：缺只读凭据入口
- 12 月真实课表缺失（月测内容阻塞，与本轮无关）
