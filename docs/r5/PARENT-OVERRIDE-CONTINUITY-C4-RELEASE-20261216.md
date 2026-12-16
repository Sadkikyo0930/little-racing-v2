# 家长换地图会话续接 C4 — 真实生产 1.9.3 网关基线合入与发布/回滚说明

- 工单：`Sadkikyo0930/ai-growth-office#30`（AGO-WB-REAL-002）
- 指令：`7765005625`（`SUPERVISOR-WEEKLY-RELEASE-READY-PARENT-C3-20261216`）
- 仓库：`Sadkikyo0930/little-racing-v2`，候选分支 `work/ago-real002-20261216-parent-override-c4`（基于 main `3b57b7ec021798e37074305031560c3b0635bb7b`，在 C3 `d92df681` 之上增量）
- 状态：**仅隔离研发候选；未合并 main、未部署生产网关/DDL/Pages、生产写入 0**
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

## 4. 部署顺序与反序回滚（**尚未获授权，禁止执行**）

> 生产网关、DDL、Pages 均未授权；以下仅为获批后的操作边界，必须等待主管/老板明确的发布授权。

**部署（先服务端 SQL，后网关代码）**
1. 发布前只读复核：线上 `/r5/health` 仍为 `1.9.3-weekly-tzfix-prod`；云函数 `$LATEST` 下载包 SHA-256 仍为 `dc07b4f8…`（若已漂移，停止并重新定位基线）；生产 `r5_override_active` 与三参数函数定义未变。
2. 事务应用 SQL 候选（`20261214_override_session_continuity.sql`：更新 `r5_override_active`、新增 `r5_override_pause`、新增普通/MD 4 参数重载），提交后用只读 SQL 验证：两 4 参数函数存在、3 参数旧版仍在、`r5_override_active` 行为与快照一致；此步后旧 3 参数网关仍可正常工作。
3. 更新云函数 `r5-gateway` 代码为补丁版（同生产包结构，仅 `index.js` 替换为 SHA-256 `3cad4cf2…`，保留原 `package.json`/`node_modules`/运行时 Nodejs18.15），**禁止**用仓库 main 1.5.0 整文件覆盖。
4. 发布后核验：`/r5/health` 仍返回 `1.9.3-weekly-tzfix-prod` 且字段完整；只读隔离/灰度家庭验证普通与 MD 的 start/tick/stop 4 参数路径、周测/时区/碎片/存档路由冒烟；观察云函数错误日志无 `does not exist`/`Could not choose a best candidate function`。

**回滚（与部署反序：先网关代码，后 SQL）**
1. 先把 `r5-gateway` 代码恢复为生产基线包（zip SHA-256 `dc07b4f8…`，即原 3 参数调用版本），核验 `/r5/health` 与旧 3 参数路径正常；**此时 SQL 4 参数重载仍可保留**（3 参数旧版未删除，兼容）。
2. 再执行 SQL 回滚（`20261216_parent_override_continuity_rollback.sql`）：`DROP` 两个 4 参数重载与 `r5_override_pause`，逐字恢复生产 `r5_override_active`；只读验证恢复与快照一致。
3. 顺序不可颠倒：若先回滚 SQL 而网关仍为 4 参数版，所有 `game/action` 会因找不到 4 参数函数失败。

## 5. 未完成 / 边界

- 真实生产网关部署、SQL 应用、Pages 发布均未授权，未执行；真机三设备验证仍为 `null`。
- 周测 12/20 正式发布仍等老板一次授权（冻结 `47cc99b9`，流程另列）。
- 生产网关的家长账号密码登录（`/v1/parent/session`）未在隔离测试中走真实 CloudBase Auth；本轮新增验证集中于 `game/action` 4 参数与既有路由表保留。
