# AGO-WB-REAL-001 候选研发说明 · 两辆新车实装准备 + 最终尾焰优化

- 员工：workbuddy（共享 GitHub 账号自报身份，**不构成独立身份认证**）
- 工单：Sadkikyo0930/ai-growth-office#29（AGO-WB-REAL-001）
- 业务仓库：Sadkikyo0930/little-racing-v2
- 隔离候选分支：`work/ago-wb-real-001-final-flame-20261130`
- 研发基线：`feature/dual-car-backfire-20261122` @ `bfb3cf6258d30aa24afaecdf0418bf9c263f941e`（其基线为正式 main `320d97d74cc9f6c9fce1be123be3eb9bc791d9b9`）
- 生成时间：2026-11-30（Asia/Shanghai）

## 两辆新车实装准备（复用已验收候选，未改动资产）

工单点名的两辆车来自既有验收候选 `DUAL-KART-ACCEPTANCE.md`，本轮核实资产完整并保留原样：

| 车型 | ID | 价格 | GLB | 关键结构 |
|---|---|---:|---|---|
| 虎啸流星 | `tiger-kart` | 2000 | `tiger-kart-final.glb` 7,150,452 B | 主角驾驶员挂点 `DriverMount`、四轮关节、4 张内嵌贴图 |
| 雷霆巨兽 | `monster-truck` | 4000 | `monster-truck-final.glb` 8,239,976 B | 封闭车身（无驾驶员）、四轮关节、4 张内嵌贴图 |

沿用既有实现：`docs/assets/rigged-karts.mjs`（模型/镜头）、`kart-purchase-ui.mjs`（购买确认）、原生 `Ao`/`Mo` 购买与装备逻辑、`lrv2.garage.*` 同套存档、原生金币 ledger。本轮**未**修改任何 GLB、金币/碎片配置、存档结构或生产数据。

## 最终尾焰效果优化（本轮核心改动）

问题：既有 `rear-effects.mjs` 的轮廓细线（`linesFragment`）把线芯直接拉到近白色 `hot`，且随时间恒定（`mode>=4` 时 `moving=1.0`），在追尾镜头下呈"白色细光柱"；氮气射流核心高光上限 `core*.96` / `core*.77` 同样趋近纯白。

改动（仅着色器颜色权重与脉动，不动资源、uniform 接口与几何）：

1. `fx40/runtime/rear-effects.mjs`（`install_fx40` 最后注入 → **最终生效版本**）
   - 轮廓（`linesFragment`）：主体色改为 `mix(edgeColor, mainColor, ...)`，线芯 `hot` 贡献封顶为 `core*.34`，不再有满白核心；脉动改为 `moving=.26+.74*pow(...)` 并叠加 `mode*.9` 相位，避免静止白丝。
   - 氮气射流（`jetFragment`）：高光总和乘 `.82` 封顶，叠加的 `hot` 由 `.30` 降为 `.22`，保留暖金/冷蓝车辆身份色。
2. `fx21/rear-effects.mjs`（中间态，装配链中被 fx40 覆盖；为单独使用一致性同步修正）
   - 同样的轮廓去白芯 + 受限 `hot` 配方。
   - 射流 `core*.96` 配方同样乘 `.82` 封顶。

保留：`createExhaustEvents()` 交错回火时序（`timing` 表、`serial%2` 左右错相、nitro 独立冷却）、`prefers-reduced-motion` 降级、两车后排气锚点与冷热身份色（虎=暖金 `[1,.91,.59]`，怪兽=冷蓝 `[.79,.97,1]`）。

## 验证结果（全部真实执行）

| 测试 | 结果 |
|---|---|
| `tests/exhaust-vfx-contract.mjs`（16 项静态契约） | PASS |
| `tests/rigged-karts-contract.mjs`（既有两车购买/装备/GLB 契约） | PASS |
| `node --check` 两版 rear-effects + 新契约 | PASS |
| 注入链最小验证（`install_fx40` 语义复制 → SHA256 一致） | PASS，注入的着色器含优化标记 |
| `tests/exhaust-webgl-check.cjs`（真实 Chromium WebGL1 编译/链接） | PASS：jetVertex/jetFragment/linesVertex/linesFragment + 2 program 全部 OK，0 错误 |
| WebGL 配色截图 | `evidence/exhaust-webgl-check.png`：暖金→橙红渐变，无白色柱状 |

未完成的验证（如实标注）：
- 完整静态包装配 `coin-v19-public/assemble.py` 无法在本机运行：仓库缺少输入 `coin-v19-candidate/site`（候选分支既有构建输入缺失，与本轮改动无关）。
- **手机（iPhone/Safari）实机未实测**：全屏、触屏手感、连续比赛帧率/内存/多车切换仍待主管安排实机验收。

## 边界

本轮仅提交隔离候选分支 `work/ago-wb-real-001-final-flame-20261130`：**未**合并 main、未正式部署、未写生产数据库、未改存档/金币/碎片/赛车数据、未新增授权或付费、未修改其他项目、未领取或评论 Issue26。共享账号身份不构成独立认证，待主管实际回读本单与候选证据审核。
