# 回退口径｜20261214_override_session_continuity.sql（候选，未应用）

本候选只做 `CREATE OR REPLACE FUNCTION`（三个函数 + 一处 GRANT/REVOKE），不改表结构、不动存量数据。
因此回退不需要反向脚本，按下面顺序即可逐字复原：

1. **网关先退**（先断掉 4 参数调用，再动数据库）：
   把 `services/r5-gateway/index.js` 的 `gameAction` 还原为上一版
   （`git revert` 或 `git checkout <parent> -- services/r5-gateway/index.js`），重新部署云函数。
   此时网关只调 3 参数旧版，4 参数函数即使还在也不会被调用。
2. **数据库退**：按顺序重放原迁移（都是 `CREATE OR REPLACE`，幂等）：
   - `services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql`
     → `r5_override_active` 回到「entry 只认未消费票据」；
   - `services/r5-gateway/migrations/20261113111500_session_binding_guard.sql`
     → `r5_game_action_v2(3 参数)` 回到原实现。
3. `r5_override_pause` 是新增函数，**不要 DROP**（4 参数函数仍引用它；DROP 会让 4 参数版在下次
   被调用时报 `function does not exist`）。保留空转即可，它不会改变任何既有行为。
4. **前端不需回退**：`r5-online.mjs` 的 `stop(reason)` 只是多带一个字段，旧网关忽略该字段
   （`pick(body,'reason')` 不存在时按 `exit` 处理），行为等价于修复前。

线上验证回退成功的最小断言：
- `select public.r5_override_active('<family>','<device>', true)` 在「已消费 + 窗口未到期」时应为 `false`；
- 家长放行 → 进入游戏 → 刷新页面 → 仍弹「先去学习再来赛车」（即回到缺陷态，说明回退生效）。
