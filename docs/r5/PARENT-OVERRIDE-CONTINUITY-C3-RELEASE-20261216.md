# 家长换地图续接 — C3 独立最小发布候选（2026-12-16，指令 `7763224522`）

- 工单：`Sadkikyo0930/ai-growth-office#30`｜业务仓库：`Sadkikyo0930/little-racing-v2`
- 指令评论：`7763224522`（`SUPERVISOR-WEEKLY-PARENT-C2-REVIEW-20261216`）
- 独立最小发布候选分支：`work/ago-real002-20261216-parent-override-c3`
- 基线：正式 `main` = `3b57b7ec021798e37074305031560c3b0635bb7b`
- 状态：**仅隔离研发候选**；未合并、未部署、未写生产、未执行生产 DDL；真实三设备验收 = `null`

## 1. 与主线边界（最小增量）

相对 `main`，本候选仅包含家长放行会话续接所需文件（不夹带同步/冰雪/门禁恢复等累计分支内容）：

| 类别 | 文件 | 说明 |
| --- | --- | --- |
| 数据库候选（前） | `services/r5-gateway/candidates/20261214_override_session_continuity.sql` | 仅 `CREATE OR REPLACE` / 新增 4 参数重载与 `r5_override_pause`；零 DROP/零 DELETE 存量业务数据/零新增表 |
| 数据库回滚（后） | `services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql` | DROP 两个 4 参数重载与 pause；`r5_override_active` 逐字恢复生产 20261113110500 定义 |
| 网关（中） | `services/r5-gateway/index.js` | 仅 2 处：stop `reason` 白名单 + 普通/MD 统一 4 参数调用（+11/−1 行） |
| 前端（后） | `docs/r5/r5-online.mjs` | stop(reason) 透传：pagehide/PAUSED→navigate，其余→exit（+14/−4 行） |
| 测试 | `tests/parent-override-continuity-sql.test.mjs`、`tests/parent-override-continuity-pg.mjs`、`tests/parent-override-continuity-gateway-pg.mjs` | 19 项静态 + 29 项隔离 PG + 52 项网关真实路由 + PGlite |
| 证据 | `evidence/PARENT-OVERRIDE-CONTINUITY-C3-*.json`、`evidence/PARENT-OVERRIDE-CONTINUITY-C2-20261216.json` | 含只读生产基线快照 |

未触碰：月测、碎片、80% 日闸门、历史记录、其他候选。

## 2. 生产实际定义/版本核对（2026-12-16 16:12 北京时间，只读）

- 生产网关 health：`version = 1.9.3-weekly-tzfix-prod`（`session_binding=true`、`session_idle_seconds=45`、`weekly_assessment_families=[little-growth-family-001]`）。
- 仓库 `main` 的 `services/r5-gateway/index.js` health 常量仍为 `1.5.0-session-bound` ⇒ **生产已部署网关源码新于仓库 main**，禁止直接用仓库 main 网关文件覆盖生产；网关 4 参数/ reason 补丁必须合入实际 1.9.3 生产源码后再上线。
- 生产 `pg_proc`（只读）：`r5_game_action_v2` / `r5_game_action_md_v2` 仅存在 **3 参数**版本；`r5_override_pause` 与两个 4 参数重载均不存在。
- 生产 `r5_game_action_v2` / `r5_game_action_md_v2` 已升级为调用 `r5_weekly_gate_status(...)`（普通版 `engine='bound-weekly-1'`、reason 回退 `WEEKLY_ASSESSMENT_PASSED`），与仓库旧 migration `20261113111500` 不一致。
- 因此 C3 的 4 参数函数**逐段基于生产 `pg_get_functiondef` 正文重建**，保留 `r5_weekly_gate_status` / reason 回退 / engine 标识 / `known` 字段；`r5_override_active`、`r5_session_*`、`r5_override_*` 与生产定义逐字一致（10 个函数 body 对比 SAME）。

## 3. 本次修复（针对 `7763224522` 未通过项）

1. **stop / tick 严格绑定今日本设备当前存活会话**：`p_session_id` 非空且等于当前 `r5_usage_session.session_id` 且 `live` 时才允许执行 `beat/touch/close/pause`。
2. **旧/空/重复/错配标识只拒绝不破坏**：返回 `SESSION_REQUIRED`，不关闭当前有效会话、不关闭/削弱已暂停的续接窗口；重复 stop 幂等，`exit` 关闭后重复 stop 不复活窗口。
3. **MD 与普通一致**：MD stop 不再无条件 `r5_session_close(...,NULL)`；MD tick 错 sid 不再无条件关闭新会话/override；普通版无 live 时迟到 exit/tick 不再关闭暂停窗口。
4. **跨日/跨设备自然拒绝**：按 `play_date=today` + `actor_key=md5(device)` 匹配；昨日/他设备标识匹配不到当前会话即拒绝，不影响今日票据/会话/窗口。
5. **额度用尽硬闸门保留**：末尾 `used_ms >= max_ms` 仍强制关闭窗口并返回 `TIME_LIMIT_REACHED`（含迟到错 sid tick）。
6. **网关 reason 白名单**：仅 `navigate` 保留限时窗口，其余一律按 `exit`；普通/MD 均走 4 参数无 DEFAULT 重载，3 参数旧版零变化。

## 4. 测试与证据

- 静态门禁：`node tests/parent-override-continuity-sql.test.mjs` → **19/19 PASS**（含 C17 绑定、C18 无无条件 bulk close、C19 生产定义一致性）。
- 原隔离 PG：`node tests/parent-override-continuity-pg.mjs` → **29/29 ALL_OK**（`evidence/PARENT-OVERRIDE-CONTINUITY-C2-20261216.json`）。
- 新真实网关路由 + PGlite：`node tests/parent-override-continuity-gateway-pg.mjs` → **52/52 ALL_OK**（`evidence/PARENT-OVERRIDE-CONTINUITY-C3-GATEWAY-PG-20261216.json`）。
  - 调用链：真实 `exports.main` 路由解析/参数校验/返回值处理/`sqlAs` → 仅 `ExecutePGSql` 传输层替换为 PGlite；普通家庭 `fam-1` 与 MD 家庭 `md-fam-1` 双引擎各 26 项。
  - 覆盖：换图新 sid 后旧 stop(navigate/exit)/空 stop/旧 tick/空 tick、重复 stop(navigate/exit)、exit 后重复 stop 不复活、跨日（昨日 sid + 今日票据/会话）、跨设备、额度用尽（错 sid 与当前 sid）、reason 白名单。
- A/B 基线（同测试对 C2 SQL `ceff919` 复跑）：**39/52 FAILED**（13 项失败：普通 N3b/N3c，MD M1d/M1e/M1f/M1g/M2a/M2b/M2c/M3b/M3c/M4c/M4d），证明测试命中 C2 真实缺陷。
- 夹具声明：隔离库内仅覆盖 `clock_timestamp()` 为可控时钟；`r5_assert_member`/`r5_status`/`r5_gate_status_core`/`r5_weekly_gate_status` 为最小桩；被测函数逐字取自生产快照/候选 SQL；零生产连接、零生产写入。
- 限制：未做真机三设备/家长真机验收（`null`）；未部署；未在生产执行 DDL。

## 5. 发布顺序、回滚与当前阻塞

**正向（先数据库兼容迁移 → 再网关 → 再必要前端）**
1. 先只读快照生产 `r5_game_action_v2(3)` / `r5_game_action_md_v2(3)` / `r5_override_active(3)` 与相关表，执行候选 SQL（仅新增 4 参数重载与 pause、更新 `r5_override_active`；3 参数旧版不变，对现网网关 1.9.3 向后兼容）。
2. 只读复核：两个 4 参数重载存在；`r5_weekly_gate_status` 引用正常；3 参数旧版 md5 未变；`r5_override_pause` 仅 service_role 可执行；无 `DEFAULT` 重载歧义。
3. 将本候选网关改动（stop `reason` 白名单 + 统一 4 参数调用）**合入实际生产 1.9.3 网关源码**后部署（⚠️ 阻塞：1.9.3 源码不在本仓库 main，需主管确认源码位置/授权方式；不得以仓库 main 网关直接覆盖）。
4. 最后发布 `docs/r5/r5-online.mjs`（stop(reason) 透传）。

**反向回滚（先前端 → 再网关 → 最后 SQL）**
1. 回退前端 `docs/r5/r5-online.mjs` 到不带 reason 版本（服务端按 exit 处理，旧行为）。
2. 回退网关到 3 参数调用（不依赖 4 参数重载与 pause）。
3. 执行 `20261216_parent_override_continuity_rollback.sql`：DROP 两个 4 参数重载与 pause，恢复生产 `r5_override_active` 原定义；零数据改动，3 参数旧版全程保留。

**未授权前不做**：合并 main、部署 Pages/网关、执行生产 DDL/写入、改月测/碎片历史。
