# REWORK-02 · P0-2 真实 V6 题库与既有规范核查（AGO-WB-REAL-002）

- 指令：`7315316296`（WB-REAL-002-REWORK-02）
- 基线：`main 3b57b7ec`，候选分支 `work/ago-wb-real-002-rework02-p0-2-v6-monthly-20261201`，未合并/未部署。

## 一、推翻上一轮错误结论
上一轮报告"V6 本地目录空壳 → 题库不可得 → 只能给规则原型"。本轮按主管指示用**现有 GitHub 权限只读访问远端**：`Sadkikyo0930/little-growth-workbench`（公开仓库，API `GET /repos/...` 返回 200，`git/trees/main?recursive=1` 返回 542 项，`truncated=false`）。**真实题库与课程调度代码在远端可访问**，上一轮结论不成立。

## 二、读到的真实文件与规范（逐字核实）
- 课程表：`v6/november-subject-schedule.js` — `window.V6_NOV_SCHEDULE`，2026-11 共 30 天、每天两科，课时计数 英语17/科学9/语文17/数学17。
- 英语月末测评：`v6/english-monthly-assessment.html` — 20 题×5 分=100 分；**成绩存独立月测记录，明确"不会覆盖语文、数学、科学或原有英语学习记录"**；家长预览不保存；`score>=90` 只用于"表现出色"评语，**不是硬闸门**（V6 未定义月测 pass 阈值）。
- 周测：`v6/weekly-exam.js` — 四科各 6 题（共 24），`weeklyBestView()`：**每科分别取最佳（`Math.max`，云端合并也是 max）**，`passed = 每科 correct>=5`（即 5/6≈80%），注释"再挑战不会降低该结果"；正式周日从 `OFFICIAL_FIRST_DATE=2026-11-22` 起。
- 月末调度：`monthlyExamDay()` = `明天中午跨月`（即当月最后一天整天为月末测评日）；`assessmentDayLocked() = officialAllowed() || monthlyExamDay()`；月末测评日与周日都锁定两科学习，普通课程在非测评日继续。

## 三、与主管禁令的一致性（如实标注冲突，不擅自决定）
- 主管明令"不得自行确定 90 分、有限重试或改变既有 80% 学习闸门及成绩覆盖规则"。本轮**未**引入 90 分闸门、**未**加有限重试、**未**改 80%/取最佳/不覆盖规则；实现严格复用 V6 verbatim 逻辑。
- **冲突上报 1**：远端 V6 只有英语一份月测，语文/数学/科学三科月测**不存在**（`git/trees` 中 monthly 相关仅 `english-monthly-assessment.html` 两份副本）。按"不虚构题目"，模块将三科标为 `MISSING_SOURCE`，拒绝生成分数/记录，等待主管提供或 V6 负责人补齐。
- **冲突上报 2**：V6 月测没有定义 pass 阈值（90 仅为评语），模块 `passGate=undefined` + `conflict=PASS_GATE_UNDEFINED_IN_V6`，不替主管决定达标线。
- **冲突上报 3**：跨月"补测后进入下月"的权威数据字段在 V6 DB/云函数，本仓不可见；模块按真实课程表形状计算剩余课时，不硬编码假课程。

## 四、隔离候选代码与测试
- `isolation/v6-monthly-policy.mjs`：四科月测注册（仅英语 AVAILABLE，三科 MISSING_SOURCE）；verbatim 月末/周日判定；80% 取最佳周测；月测独立不覆盖；跨月剩余课时。
- `isolation/test-rework02-monthly.mjs`：**7/7 PASS**（月末最后一天判定、周日闸门+上海时区、月末/周日优先级、四科各≥5/6 取最佳不降级、三科缺题不虚构、月测独立不覆盖+预览不保存、跨月剩余课时）。
- 测试中真实发现并修正一处断言偏差：按 V6 verbatim，"明天中午跨月"使当月最后一天（11/30）全天都是测评日；已修正断言而非改实现迁就错误断言。
- `node --check`：PASS。

## 五、边界
- 全程只读访问远端 V6（未 push、未改 V6）；未写生产数据/存档/金币/ledger；未碰 Issue26；未改 main。
- 第二阶段（《写实峡谷》3D 实验）与第三阶段（3D 冰川峡谷）按主管指令**需等前两项整改经主管审核 + 独立实验工单/完整提示词**，本轮未启动、未混入 Issue30。
