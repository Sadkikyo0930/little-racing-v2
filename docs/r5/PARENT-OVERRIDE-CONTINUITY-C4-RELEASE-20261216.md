# 家长换地图会话续接 C4 — 真实生产 1.9.3 网关基线合入与发布/回滚说明

- 工单：`Sadkikyo0930/ai-growth-office#30`（AGO-WB-REAL-002）
- 指令：`7765005625`（`SUPERVISOR-WEEKLY-RELEASE-READY-PARENT-C3-20261216`）
- 仓库：`Sadkikyo0930/little-racing-v2`，候选分支 `work/ago-real002-20261216-parent-override-c4`（基于 main `3b57b7ec021798e37074305031560c3b0635bb7b`，在 C3 `d92df681` 之上增量）
- 状态：老板 `7770051136` 已授权独立正式发布；发布执行与核验见 §4–§5（本提交合并 `main` 即发布正式前端）
- 时间：2026-12-16（UTC+8 18:00–18:25）

## 1. 真实生产 1.9.3 源码定位（上轮阻塞解除）

- 上轮只读报告：线上 `/r5/health` 返回 `1.9.3-weekly-tzfix-prod`，而仓库 main `services/r5-gateway/index.js` 仅 `1.5.0-session-bound`。
- 本轮用**既有云函数只读接口**定位并取回实际部署源码（未改配置、未扩权、未部署、未写生产）：
  - 工具：CloudBase MCP `queryFunctions`：`action=listFunctions` → `r5-gateway`（FunctionId `lam-ie8suyaz`，env `normal-goose-d5g4qyzr8bb389a4a`，Runtime `Nodejs18.15`，`$LATEST`）；`action=getFunctionDownloadUrl` 获取代码下载链接；只读下载部署包（签名 URL 不落盘、不入库、不回帖）。
  - 部署包：`r5-gateway.zip`，3,590,128 B，SHA-256 `dc07b4f83b9590d4c52ffdf4952b5c411342f14b7a7041a2da0e29950e3079fd`，与接口返回 `codeSha256` **逐位一致**。
  - 解包 `index.js`：46,904 B，SHA-256 `2e758967bdbe2b478e756c6130c26e4c79de84affb618616c3d67805fd7c6398`，内部 `version: '1.9.3-weekly-tzfix-prod'`；`package.json` SHA-256 `5b5a66f3837e63b385de52a3203fba3724bb59e1386ed660af2921101e0c0b29`。
  - 隔离备份：候选分支 `services/r5-gateway/baseline/r5-gateway-1.9.3-weekly-tzfix-prod.index.js`（生产基线原件，逐字节）。
  - 说明：`listFunctions` 元数据 `ModTime` 显示 `2026-11-23 14:16:45`，但实际下载包内源码 `version` 为 `1.9.3-weekly-tzfix-prod` 且与线上 `/r5/health` 全部字段一致；以实际部署包源码与 SHA 为准，不以元数据时间推断。
- 真实基线包含的既有能力均已保留：周测闸门家庭 `WEEKLY_FAMILIES`、时区修复、`fragment_endpoints`、`strict_round_upload`、`R5_SAFE_ROUND_V5`、`retake_same_day_allowed`、`parent_override_endpoint=/v1/parent/session`、`session_binding`、MD 引擎、CloudBase 账号密码认证、racing save/fragment 路由等（共 26 条路由）。

## 2. 最小补丁（仅 reason 白名单 + 四参调用）

在 `services/r5-gateway/index.js` 中只改 `gameAction()`：

```js
const rawReason = pick(body, 'reason', 'stop_reason');
const stopReason = (String(rawReason || '').toLowerCase() === 'navigate') ? 'navigate' : 'exit';
const out = await runSql(sqlAs({ sub: device, role: 'authenticated' },
  `${DB}.${fn}(${lit(family)}, ${lit(action)}, ${litOrNull(sessionId)}, ${lit(action === 'stop' ? stopReason : 'exit')})`));
```

- 普通版 `r5_game_action_v2` 与 MD 版 `r5_game_action_md_v2` 统一传 4 参数（SQL 候选提供 4 参数重载，3 参数旧版保留）。
- 除上述补丁块与调用行外，与生产基线**逐字节一致**（静态测试 B4 将补丁块还原后与基线原件 `===`）。
- 补丁后 `index.js`：47,935 B，SHA-256 `3cad4cf25148ade807fb30a74fd23f8df9bcdfa6ce236c1d81e9a000ac407f99`。
- SQL 候选（沿用 C3，未改）：`services/r5-gateway/candidates/20261214_override_session_continuity.sql`；回滚 `services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql`；前端 `docs/r5/r5-online.mjs` 沿用 C3。

## 3. 隔离验证（零生产连接、零生产写入）

| 测试 | 命令 | 结果 |
|---|---|---|
| 生产基线来源与最小补丁静态校验 | `node tests/parent-override-continuity-c4-baseline.test.mjs` | **6/6 ALL_OK**（证据 `evidence/PARENT-OVERRIDE-CONTINUITY-C4-BASELINE-PROVENANCE-20261216.json`） |
| 真实网关 `exports.main` 路由 + PGlite 隔离 PG | `node tests/parent-override-continuity-gateway-prod-pg.mjs` | **61/61 ALL_OK**（证据 `evidence/PARENT-OVERRIDE-CONTINUITY-C4-PROD-GATEWAY-PG-20261216.json`） |
| SQL 候选静态门禁 | `node tests/parent-override-continuity-sql.test.mjs` | **19/19 PASS** |
| SQL 隔离 PG（函数级） | `node tests/parent-override-continuity-pg.mjs` | **29/29 ALL_OK**（SQL 未改，沿用） |

- 网关路由测试使用**补丁后的真实生产 1.9.3 网关文件**，经 `exports.__internals.setSqlDriver` 仅替换云 API 传输为 PGlite 隔离库；`exports.main` 的真实路由解析、参数校验、返回处理全部为真实代码。
- 覆盖：
  - 既有 52 项普通/MD 会话绑定、换图续接、旧/空/错配 sid 的 stop/tick 拒绝且不关闭新会话/窗口、重复 stop 幂等、跨日/跨设备隔离、额度硬闸门、reason 白名单（任意自定义原因按 exit）。
  - 新增 P0：`GET /r5/health` 保留 `1.9.3-weekly-tzfix-prod` 及全部能力标识；26 条路由（周测/时区/MD/认证/碎片/存档/家长会话）完整；未知路由 404 `R5_NOT_FOUND`。
  - 新增 P1 正常学习放行：非周日、学习闸门 `allowed=true` 时无票据 `start` 建立 `study` 会话、`tick` 正常计费、`stop(exit)` 关闭会话。
  - 新增 P2 周日闸门：周日 `2026-12-20` 即使学习设置允许也无票据拒绝且 `reason=WEEKLY_ASSESSMENT_REQUIRED`；周日家长票据 override 仍可放行，当前 sid tick 正常，旧 sid 被拒且不影响当前会话。
- 夹具边界：PGlite 内存库 + 可控时钟；`r5_assert_member`/`r5_status`/`r5_gate_status_core`（含可按周几/开关返回的闸门桩）为最小桩；非生产数据库、非正式网关实例验证。

## 4. 实际换地图调用链与前端基线核对（指令 `7770018324` / `7770051136`）

- **换图调用确实传 `navigate`**（候选 `docs/r5/r5-online.mjs`）：
  - `docs/index.html` 的入口脚本先 `import { ready } from "./r5/race-guard.mjs"`；`race-guard.mjs` 在 `window.pagehide`（换地图/回菜单/离开页面/重开）且非 bfcache 时调用 `session.end('pagehide')`（进 bfcache 走 `pauseForPageCache()`，内部同样 `end('PAUSED')`）。
  - `R5Session.end(reason)` 将 `reason === 'pagehide' || reason === 'PAUSED'` 映射为 `stopReason = 'navigate'`，其余（`ENDED`/`END`/时间用完）为 `'exit'`；随后 `gate.stop(stopReason)` 发出 `POST /v1/game/action {action:'stop', reason:'navigate'}`。
  - 网关 `gameAction()` 仅把 `reason === 'navigate'`（含旧字段 `stop_reason`）白名单为 `navigate`，其余任意值一律按 `'exit'`；普通版与 MD 版统一走 4 参数重载 `r5_game_action_v2(..., p_reason)` / `r5_game_action_md_v2(..., p_reason)`。
- **发布前真实线上前端基线**（2026-12-16 21:08 北京时间，只读 HTTP 获取 `https://sadkikyo0930.github.io/little-racing-v2/...`，GitHub Pages `main` `/docs`，最近 Pages run `46650624964` success @ `3b57b7ec`）：
  - 线上 `r5/r5-online.mjs` = 12,813 B，SHA-256 `29ca4d1e93af5a4f64c8f2af8731d01967cc967f421a6b07e717bddca29b7f18`，与 `main` 逐字节一致。
  - 线上 `index.html` = 4,430 B，SHA-256 `f58f9b49d61fdcdf3d87d2c8b4e135e5d477cc9d24c818827596ec6985f20dad`，与 `main` 逐字节一致。
  - 线上 `r5/race-guard.mjs` = 3,441 B，SHA-256 `71338273429e61ed47a8a35cb1d2ceb591005f761ae4e5e38d82f60b63d09bcb`，与 `main` 逐字节一致。
- **候选相对 `main` 的运行时差异仅 1 个文件**：`docs/r5/r5-online.mjs`（12,813 B → 13,532 B，SHA-256 `32e5beee7e317837ee270f78dfbbee32d58ea7131061da886f76e56810551e03`，+14/−4 行：stop 透传 reason + `pagehide/PAUSED → navigate` 映射）；`docs/index.html`、`r5/race-guard.mjs` 及 `assets/*` 均未改，无其它覆盖。
- **缓存升级说明**：赛车前端为 GitHub Pages 静态站（无 Service Worker），响应头 `Cache-Control: max-age=600`；合并 `main` 后 Pages 重新构建，CDN 最长 10 分钟内自然过期。发布后用带随机查询串的请求核验线上 `r5/r5-online.mjs` 已等于候选哈希，并在缓存窗口后复核。

## 5. 正式发布清单（已获老板 `7770051136` 授权；2026-12-16 21:xx 北京时间执行）

**正向顺序（SQL → 网关 → 前端 + 缓存）**
1. **发布前只读复核（已完成）**：`main` = `3b57b7ec021798e37074305031560c3b0635bb7b`；线上前端三文件与 `main` 逐字节一致（见 §4）；云函数 `r5-gateway`（FunctionId `lam-ie8suyaz`，`$LATEST`，Event，`index.main`，Nodejs18.15，Timeout 20，Memory 256，环境变量名保留）`getFunctionDownloadUrl.codeSha256` = `dc07b4f83b9590d4c52ffdf4952b5c411342f14b7a7041a2da0e29950e3079fd`（3,590,128 B，与原备份一致，无漂移）；生产 PG 函数快照：`r5_game_action_v2(3)` md5 `5f0ef0f3…`、`r5_game_action_md_v2(3)` md5 `c5d2841e…`、`r5_override_active(3)` md5 `f4c93afd…`，无 4 参数重载、无 `r5_override_pause`；`r5_weekly_*` 未动（`r5_weekly_answer_key_all()` 仍为 3 卷 `2026-11-15/11-22/11-29`）；完整生产网关原包、解包原件与补丁件均有备份。
2. **事务应用 SQL 候选（已完成）**：`BEGIN; … 20261214_override_session_continuity.sql … COMMIT;` 经 CloudBase MCP `managePgDatabase(action=execute, confirm=true)` 执行成功。只读复核：两 4 参数重载已建（`r5_game_action_v2(4)` md5 `459de186…` len 7586、`r5_game_action_md_v2(4)` md5 `d3ea23fd…` len 8143）、`r5_override_pause(text,text,integer)` 已建（md5 `6faed662…`，仅 `service_role` 可执行）、`r5_override_active` 更新为 md5 `97f77d18…`；**3 参数旧版 md5 未变**；`r5_weekly_*` / `r5_game_action_md_v2` 的周测、时区、MD 行为未动。
3. **更新生产网关为 C4 补丁版（已完成）**：生产原包仅替换 `index.js`（SHA-256 `3cad4cf25148ade807fb30a74fd23f8df9bcdfa6ce236c1d81e9a000ac407f99`，47,935 B；其余 2,132 条目逐字节不变），打包 SHA-256 `9c427c17…`；经 `manageFunctions(action=updateFunctionCode)` 发布（平台重整包 2,130 条目，3,656,090 B；`$LATEST` 下载核验 `codeSha256` = `3d6edaee8eaa78a554efbfdc2b72eda0fea90b26d49398372e9e9f5e4e21adaf`，包内 `index.js` 长度 47,935 且 SHA-256 = `3cad4cf2…`、`package.json` version `1.9.3-weekly-tzfix-prod`）。未用仓库 `main` 旧 1.5.0 整文件覆盖。
4. **发布赛车前端（本文件所在 `main` 合并即发布）**：快进合并候选（仅 `docs/r5/r5-online.mjs` 运行时变更 + 发布文档/证据/测试），GitHub Pages（`main` `/docs`）构建；核验 Pages run success、线上 `r5/r5-online.mjs` 等于 `32e5beee…`（缓存过期后复核）。
5. **发布后核验（真实只读 + 隔离测试）**：`/r5/health` 仍返回 `1.9.3-weekly-tzfix-prod` 及全部能力标识；云函数日志无 `does not exist` / `Could not choose a best candidate function` / 4 参数签名错误；重跑隔离网关 61/61 与 SQL 静态 19/19（真实只读 + PGlite 隔离，不写正式家庭记录、不改余额/历史、不重置每日 1800 秒）。

**反向回滚（先前端 → 再网关 → 最后 SQL）**
1. **前端**：把 `docs/r5/r5-online.mjs` 回退到 `3b57b7ec` 版本（不带 reason 版本；旧前端 + 新网关时服务端按 `'exit'` 处理，兼容），或直接 revert 本次合并提交触发 Pages 重建并核验线上哈希恢复。
2. **网关**：把 `r5-gateway` 代码恢复为生产基线包（`$LATEST` 包 SHA-256 `dc07b4f8…`，即原 3 参数调用版本）；核验 `/r5/health` 与 3 参数路径正常。此步 SQL 4 参数重载可保留（3 参数旧版未删除，兼容）。
3. **SQL**：执行 `services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql`：`DROP` 两个 4 参数重载与 `r5_override_pause`，逐字恢复 `r5_override_active` 为生产原定义（md5 应回到 `f4c93afd…`）。
4. 顺序不可颠倒：先回滚 SQL 而网关仍为 4 参数版会导致 `game/action` 找不到 4 参数函数失败。

## 6. 未完成 / 边界

- 真机三设备（妈妈手机 / 外婆手机 / iPad Safari-PWA）验收仍为 `null`，待家人真实设备验收；员工隔离验证不等于真机验收。
- 未修改 V6 周测题库、未应用周测 SQL（周测 12/20 正式发布为独立授权，另列流程）。
- 生产网关的家长账号密码登录（`/v1/parent/session`）未在隔离测试中走真实 CloudBase Auth；隔离验证集中于 `game/action` 4 参数与既有路由表保留。
- 未伪造正式家庭记录、未改余额/历史、未重置每日 1800 秒；生产写入仅限本清单第 2/3/4 步（SQL、网关代码、Pages 前端）。
