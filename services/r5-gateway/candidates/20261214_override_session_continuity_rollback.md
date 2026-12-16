# 回退口径｜20261214_override_session_continuity.sql（候选，未应用）

> 2026-12-16 指令 7761876330 复审更新：本候选新增了两个 4 参数函数与 `r5_override_pause`，回退请使用
> 可执行脚本 **`services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql`**：
> 先回退网关（不再传 4 参数），再执行回滚 SQL（DROP 两个 4 参数重载与 pause，并把 `r5_override_active`
> 逐字恢复为 `20261113110500_session_binding.sql` 的生产定义）。3 参数旧版 v2 / md_v2 未被修改，无需改动。

1. **网关先退**：还原 `services/r5-gateway/index.js` 的 `gameAction`（恢复 3 参数调用），重新部署云函数。
2. **数据库退**：执行 `services/r5-gateway/candidates/20261216_parent_override_continuity_rollback.sql`。零表结构/数据改动。
3. **前端不需回退**：`r5-online.mjs` 的 `stop(reason)` 多带字段对旧网关等价于 `exit`。

原“重放 20261113101500 / 20261113111500 迁移”的旧说明已过时：生产 `r5_override_active` 现行定义来自
`20261113110500_session_binding.sql`，回滚脚本已逐字采用该版本。
