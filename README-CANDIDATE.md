# CANDIDATE — AGO-WB-REAL-002 跨设备同步「从 main 起步 + a4c074ea 整合」

分支：`work/ago-wb-real-002-crossdevice-integrate-20261212`
基线：`main` = `3b57b7e`（`compare/3b57b7e...a4c074ea` = **ahead 34 / behind 0**，即 a4c074ea 全链都是 main 的后代）
状态：**隔离候选，不合并 main、不部署、不写生产存档/金币/权威 ledger**

## 1. 为什么这样建分支

上一轮候选 `49c0ada` 直接从 main 做起，单调并集写对了，但**整条已评审的累积安全候选链被丢掉了**：
`a4c074ea`（分支 `work/ago-wb-real-002-reviewrg-hud-reconcile-20261211`）领先 main 34 个提交，含
REWORK02→09D、REVIEW-F/G/H/I/J/K/L/N/O/P/Q/R/RC/RD/RF 的实际修复（正式隔离入口、受控 fetch、
生产硬阻断、缺字段保留、类型校验、生日车合法排除、HUD 重绘…）。

主管 `7646214181` 要求：**新分支从 main 起步，须与 a4c074ea 既有 HUD/生日排除及此前安全候选做差异整合，不能丢修复。**

本分支：以 main 为父提交，一次性铺入 a4c074ea 树的全部**文本文件**（代码/测试/隔离脚本/证据 md，不含二进制截图与视频），
再在其上做本轮增量。因此相对 main 内容 = a4c074ea 全链 + 本轮增量；相对 a4c074ea 只有本轮增量。

## 2. 本轮增量（对应主管第 ② ③ ④ ⑤ 项）

| 项 | 事实 | 证据 |
|---|---|---|
| ② CD-20 零 fetch | 整合 official-sync-gate 后，`productionBlocked()` / `REAL_GATEWAY_FALLBACK_BLOCKED` 在**本地**拦截，生产 baseUrl 一次都不发 | `tools/racing-cd20-prodblock-probe.mjs` 真实 Chromium **8/8**（fetchCalls=0 ×2、productionHits=0） |
| ③ 缺字段 vs 权威空值 | `items`/`fragments` **显式空 = 权威清空**（已耗尽碎片不复活）；缺字段才保留本地 | `tests/sync-crossdevice-integrate-20261212.test.mjs` I-1/I-2/I-3 |
| ④ owned 权益来源 | 上传前逐 id 核验：必须在真实车型目录内 + 有本地来源证据（purchase/grant/story/reward tx、reward-ledger、claims）；默认车 `red` 免凭据；生日车恒剔除 | I-8/I-9/I-10/I-11 |
| ⑤ 冲突重试 | `REVISION_CONFLICT` → 重读 → **按新基线重建补丁**再重试；两次仍冲突明确报 `REVISION_CONFLICT`，不假报 SYNCED、队列保留 | I-12/I-13 |
| ⑤ 旧档备份恢复 | 新增 `restoreRawBackup()`：manifestSha256 + 逐键 SHA256 全符才写，任何不符→零写入；只写 SYNC 键 | I-14/I-15/I-16 |
| ⑤ 时长合并 | 同键数值取较大者（不累加、不回退）；但服务端**显式空**仍按 F6b/T3 口径清空（空 ≠ 缺失） | I-4/I-5，F6b T1–T8 全绿 |
| ⑤ 真实入口接线 | a4c 链的 official-entry / official-gate 隔离测试实跑 | 09c **9/9**、09-gate **10/10**、09d **7/7**、rework02 **7/7**、rework08 **5/5** |

## 3. 未完成 / 阻塞（如实标注，不冒充）

- **真机三设备（妈妈/外婆手机、iPad Safari/PWA）**：本轮未做，需老板真机 → `null`。隔离脚本不等于真机。
- **冰雪大冒险 3D 赛道（P1）**：本轮未动（主管要求「先月测发布清单，再赛车；冰川保留不扩范围」）。
- `tests/ice-canyon-lab.test.mjs` 在本机克隆内因缺少 vendor three 目录而断言失败，属环境缺失，非代码回归。
- 远端提交 SHA 与本地不同（REST 重建 commit，message/日期归一），以 **tree SHA 相同**证明内容一致。

## 4. 复跑

```bash
node --test tests/sync-crossdevice-integrate-20261212.test.mjs   # 16/16
node --test tests/f6b-missing-field-preserve.test.mjs tests/f6b-controller-preserve.test.mjs \
            tests/reviewrg-sync-capture.test.mjs tests/racing-sync-trigger-overlap.test.mjs  # 24/24
node tools/racing-cd20-prodblock-probe.mjs                       # 8/8（真实 Chromium）
node isolation/test-rework09c-official-entry.mjs                 # 9/9
```
