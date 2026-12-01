# AGO-WB-REAL-002 · P0-2 四科月底题库与课程调度核查报告

- 阶段：P0-2（月底测评），主管指令 `WB-REAL-002-START-01` / 评论 `7313388680`
- 执行：WorkBuddy 主会话，2026-12-01 22:07–22:20 +0800
- 性质：**只读核查 + 隔离原型**。未写生产数据、未合并、未部署、不冒充已上线。
- 基线：`origin/main = 3b57b7ec…`（RELEASE-07 后的最新 main）

## 一、核查结论（先说事实）

| 项 | 结论 |
|---|---|
| 四科月底题库数据 | **工作区内未找到**（无任何题目数据文件） |
| 课程调度核心逻辑（月底/周日/跨月） | **工作区内未找到** |
| 月底测评在赛车前端的状态 | **占位**：`docs/assets/index-Cam3Integrated.js:5315` 附近 `每月测评 >= 90 分 / 待开放 / done:false`，只读展示，不读题库 |
| 唯一"调度"实现 | 服务端闸门 `services/r5-gateway/migrations/20261113101500_parent_override_single_use.sql:189-287` 的 `r5_gate_status()`（按当日计划 r5_daily_plan + growth_learning_records 判定放行，80% 阈值） |
| 周测消费端 | `docs/gate.html:251` `WEEKLY_ASSESSMENT_*` 前缀 + `SUBJECT_LABELS={cn,ma,en,sc}`；`docs/r5/r5-online.mjs:47-51`；`docs/r5/guard-core.mjs` |
| V6 学习平台本地目录 | `C:/Users/Administrator/WorkBuddy/2026-11-08-13-47-44/repos/v6` 为 **空壳**（仅 .git，无 commits/源码），题库与调度代码**不可得** |

## 二、Issue30 规则逐条核查

| 规则 | 赛车仓内状态 |
|---|---|
| 月底非周日且课程未完 = 正常学习日 | 未找到（SQL 只按 study_date 取当日计划，无月底分支） |
| 周日且未完 = 周测 | 仅消费端原因码（生成逻辑在外部 V6） |
| 课程全部完成才可进入月底测评 | 未找到（前端恒 `待开放`；`all_pass` 只用于赛车放行，不是月底前置） |
| 跨月继续上月剩余课程并补测后进入下月 | 未找到（无 carry/rollover/补测字段与逻辑） |
| 周日优先级 | 未找到（前端仅按 reason 字符串分流） |
| 重复提交 | 仅计时会话 session_id（`r5-online.mjs:77`）与同步 event_id（`r5-family-sync.mjs:249-266`）幂等；测评防重未找到 |
| 学习闸门 | 已实现（SQL `:189-287` + `guard-core.mjs:307-344` fail-closed） |
| 跨月与时区 | 时区已实现（Asia/Shanghai，`SQL:194,304-305,315,374`）；跨月未找到 |
| 防死锁 | 未找到（仅 `FOR UPDATE` 行锁 + 20 秒心跳上限，无死锁解锁） |

## 三、"避免周测冒充"核查

- 赛车前端**没有**任何题目数据：既无月底专用题，也无周测题目实体；周测只有展示字段 `paper_week` / `exam_date`（`gate.html:258-259`）。
- 月度测评占位文案 `>= 90 分 / 待开放` 恒 `done:false`（亲自复核 `index-Cam3Integrated.js` 原文本），**不存在**用周测卷冒充月底卷的代码。
- 结论：目前不是"冒充"，而是**根本未开放**；题库实体在外部 V6，工作区无法补齐真实题目。

## 四、隔离原型（Issue30"若缺题库按当月课程补齐"的落地尝试）

在独立候选分支 `work/ago-wb-real-002-p0-2-monthly-assessment-20261201` 新增（**仅隔离，不接入正式站**）：
- `isolation/monthly-assessment.mjs`：按当月课程周次生成四科月底卷（显式 `kind='monthly'` + `month` 标识，与 `kind='weekly'` 严格区分）；`decidePhase()` 实现优先级 carryover > 周日周测 > 月底测评 > 正常学习日；`createAssessmentStore()` 实现 90 分阈值、同 assessmentId 幂等防刷、maxAttempts 后 LOCK_TIMEOUT 解锁防死锁；Asia/Shanghai 时区与月末窗口。
- `isolation/test-monthly-assessment.mjs`：9 项断言，**9/9 PASS**（含 UTC 跨日时区、月底全完成才进测评、月底未完成=正常日、周日优先、跨月补测优先、闸门 fail-closed、幂等防刷、低于 90 不发通行证、超时解锁）。
- 测试中真实发现并修复一处设计缺陷：初版 `BELOW_THRESHOLD` 也写入幂等表使重试无法累加、`LOCK_TIMEOUT` 不可达；已改为仅 PASSED 固化结果，未达标允许有限重试。

**定位**：这是可执行的规则原型与测试骨架，用于证明 Issue30 全部调度规则可实现；**不是**已上线的月底测评，真实题目仍需 V6 课程团队按当月课程填充，且需主管审核后再决定是否接入。

## 五、可用测试与生产边界

- 本地可跑：`node isolation/test-monthly-assessment.mjs`（无云、无生产写入）；`node tools/test-family-sync.mjs`（同步契约）。
- 需回环但无生产：`tests/r5-fixture-regression.cjs`（127.0.0.1:8791 + `/demo-r5/` mock）。
- 禁碰：正式 `docs/`、`services/r5-gateway/**`（含 migrations）、生产网关与家庭 `little-growth-family-001`、正式 V6 站点。

## 六、限制与待主管决策

1. 真实四科题库与课程调度代码在外部 V6 平台，本地目录为空壳；本轮**无法读取真实题库、无法"按当月课程补齐真实题目"**，只交付规则原型与题目骨架。
2. 若需真正补齐，须由主管提供 V6 源码/题库访问授权，或明确由 V6 团队实施；本任务不扩权、不访问未授权平台。
3. 跨月补测的"上月剩余课程"数据来源（DB 表/字段）在工作区未找到，原型以入参 `carryOver` 模拟，真实对接需服务端口径确认。
