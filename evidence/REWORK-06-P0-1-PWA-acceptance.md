# REWORK-06 / P0-1 完整 PWA 回归验收（指令 7339929495）

- 仓库：`Sadkikyo0930/little-racing-v2`；基线 main=`3b57b7ec…`（真实远端 main tarball），候选=f981b607（REWORK-05）。
- 环境：同一环境内两个完整工作树（同一 `tests/pwa-fullscreen.test.mjs`、同一 Node v22.22.2）；为让测试内 `git show main:` 读到真实 main 基线，两树共用同一 .git 基线 ref。
- 命令：`node --test tests/pwa-fullscreen.test.mjs`（各自独立运行）。
- 性质：隔离研发验收，未合并 main、未部署、未写生产数据。

## 一、完整 PWA 测试结果（同一环境）

| 工作树 | 结果 | 失败断言 |
|---|---|---|
| 真实 main（工作树=main，git show main=main） | 19 PASS / **4 FAIL**（23 项） | A3, A4, D2, D3 |
| REWORK-05 候选 f981b607 | 18 PASS / **5 FAIL**（23 项） | A3, A4, **C5**, D2, D3 |

结论：**候选相对真实 main 唯一新增的失败是 C5**；其余 4 项在真实 main 上同样失败。

## 二、5 个失败断言逐项原因 + 归类

| 断言 | 真实 main | 候选 | 失败原因（实际错误） | 归类 |
|---|---|---|---|---|
| **A3** gate/index 都声明 manifest 且 href 一致 | FAIL | FAIL | 断言还要求「修复前 main 的 gate.html 完全没有 manifest」（`link(mainFile('docs/gate.html')) === undefined`），但真实 main 的 gate.html 已有 manifest（grep 得 6 处）。本地重建基线假设与真实 main 不符。 | **过时契约**（两树同失败，非候选回归） |
| **A4** 两页 iOS 全屏 meta 完整一致 | FAIL | FAIL | 同 A3：断言写死「修复前 gate.html 缺 3 项 meta」，真实 main 已具备；断言的基线对照失效。 | **过时契约**（两树同失败） |
| **C5** 每日 1800 秒服务端决定；config/r5-online/云同步/网关/迁移未改 | PASS | **FAIL** | 断言把 `docs/r5/family-sync-controller.mjs`、`family-preview.mjs`、`isolation-storage.mjs` 列入「不应改动」清单；而 REWORK-02~05 主管明确要求在隔离候选真实修改这些文件以修复跨设备同步/家长会话认证/命名空间隔离。候选 diff 显示 controller 新增 guardedFetch 白名单、`verifyApproval` 实时绑定、SYNC_DISABLED_PROD 等合规改动。 | **契约与合规改动冲突**（候选因主管要求的隔离整改而失败；不是功能回归——同样断言在真实 main 通过，候选的安全改动有独立验收测试 6/6 PASS 佐证）。需主管裁决是否更新 C5 冻结清单；本轮不擅自放宽断言过测。 |
| **D2** 本次分支只改 4 个既有文件（+新增测试） | FAIL | FAIL | 断言硬编码「gate.html / r5/paths.mjs / 两个 production-sha256.json」4 文件范围；真实 main 无改动故报「docs/gate.html 应当被修改」；候选因多轮 REWORK 隔离整改改动文件远超 4 个。 | **过时契约**（两树同失败，范围清单为 RELEASE-07 历史修复旧约束） |
| **D3** 生产哈希清单已登记两个改动文件新哈希 | FAIL | FAIL | 断言要求 gate.html 新哈希登记；真实 main gate.html 未改（哈希未登记）；候选登记的是 gate.html 当前哈希但仍与断言期望值不一致（见下 manifest 缺陷）。 | **过时契约 + 既有 manifest 缺陷**（两树同失败） |

## 三、正式入口接线核查（REWORK-06 要求）

- `docs/index.html:39` 实际内容：`<script type="module">import {ready} from "./r5/race-guard.mjs"; if (await ready) { const {prepareFamilyPreview} = await import("./r5/family-preview.mjs"); if (await prepareFamilyPreview()) await import("./assets/index-Cam3Integrated.js"); }</script>`。
- 结论：**正式入口接线仍仅为隔离预览门控**——只有在隔离 origin + namespace + 白名单网关 + 注入设备令牌全部满足时 `prepareFamilyPreview()` 才返回 true 并启动游戏；真实家庭/真实网关路径 fail-closed（`SYNC_DISABLED_PROD`）。符合"现阶段不正式部署、不写生产数据"的边界，未擅自接入正式家庭/网关。
- 安全正式接入候选方案（不发布，供主管审核）：保持 `race-guard → prepareFamilyPreview → startGame` 三段门控不变；正式环境需在服务端完成设备绑定与家长会话签发后，由宿主注入受控 base/namespace/device，删除测试家庭回退；本轮不改动该接线、不启用生产写入。

## 四、服务端审批/金币/旧档/拒绝路径验收

`isolation/test-rework06-acceptance.mjs`（真实入口模块 + DOM shim + 模拟隔离网关，三设备独立副本）：**6/6 PASS**
- A1 三设备 join + 命名空间隔离，生产设备键零触碰；
- A2 跨设备并发收敛、重复 event 幂等只扣一次、云端权威金币写回本地双轨；
- A3 服务端审批单次消费（同一 session 二次 verify 被拒）、伪造/已消费 token 拒绝；
- A4 旧档替换经家长会话认证、替换前逐键备份并校验、未授权不上传；
- A5 拒绝路径 fail-closed（生产网关/无凭证/无命名空间/零凭证泄露）；
- A6 正式入口接线=隔离预览门控（未正式接入）。

## 五、完整仓库原版 verify-cam3（如实报告未通过）

- 对真实 main tarball 与候选 tarball 各跑 `node tools/verify-cam3.mjs`：**均失败**（首错 `.gitkeep` 期望哈希 `7eb702…`=CRLF 内容，实际仓库文件为 LF `01ba47…`）。
- 系统核对：候选 `docs/production-sha256.json` 193 项中 **82 项与仓库真实 LF 文件哈希不符**（多为 CRLF/LF 差异，含 gate.html、index.html、全部 assets 与 r5 模块）；即使按 LF→CRLF 归一化，仍有约 88 项不符。
- 归类：**既有 manifest 缺陷**（REWORK-04/05 在本地 CRLF 工作树登记哈希，与 GitHub 真实文件不一致），非本轮改动引起。
- 处置：本轮**不批量重写 193 项清单**（会掩盖真实代码变更、超出最小增量边界、且无法在隔离环境确证每项应取 LF/CRLF），如实记为未通过项，提请主管裁决是否单独立项修复清单。专项测试与完整 verify-cam3 的差异在此明确披露，不以专项替代完整回归。

## 六、限制

- 真机 Safari/PWA/CloudBase 验收结果=null；三设备为独立模块上下文 + 内存模拟网关，未做真机同步。
- 无浏览器自动化工具（playwright/puppeteer/chromium 均不可用），P1 截图/视频/真机证据=null。
- 不写生产数据、不扩权付费、不合并 main、不碰 Issue26/ledger。
