# REVIEW-K 第 2 项续接：赛车 4 项基线失败分流与清零（RESUME-22）

- 指令：SUPERVISOR REVIEW-K `7506847558`（2026-12-08T05:17:06Z）第 2 条「赛车6e1925 … 实际独立进程重启与 **4 项旧失败分流**」。
- 基线候选：`8ed4378a61868c467ae124d1ff98efeba84a193c`（分支 work/ago-wb-real-002-reviewk-racing-20261208，基于 6e1925be）。
- 本轮性质：**测试侧最小增量**，生产源码（`docs/**`）逐字节未改（手工 blob SHA 校验 43/43 一致）。
- 结果：赛车全套 `node --test isolation/*.mjs` **70/70 PASS / 0 FAIL**（此前 57/61，4 项失败）。
- 仅运行一次：是；未新增/延长调度，未合并、未部署、未写生产。

## 四项失败的真实根因（均为夹具/契约陈旧，非产品缺陷）

| 用例 | 失败表现 | 根因 | 处置 |
|---|---|---|---|
| test-rework03-entry-multidevice | `ERR_MODULE_NOT_FOUND parent-approval.mjs` | 夹具目录按「仓库根下必有 `.workbuddy/tmp`」拼接，测试树内拼成 `.workbuddy/tmp/.workbuddy/tmp`；且手写模块清单漏 `parent-approval.mjs` | 夹具目录改系统临时目录 + `RACING_TEST_TMP` 可覆盖；依赖闭包整体复制（`docs/r5/*.mjs`） |
| test-rework04-entry-multidevice | `prepareFamilyPreview() false !== true` | 只注入 `__R5_ISOLATION__`，缺 REWORK-05+ 要求的 `__R5_ISOLATED_ORIGIN__`/`__R5_PREVIEW_NAMESPACE__`/`__R5_TEST_DEVICE__`/`__R5_ALLOWED_TEST_BASES__`；断言读裸键，实际写入命名空间键 | 按隔离宿主职责注入四项；断言改读 `r5.isolation.<ns>.` 命名空间键；旧档/备份键同步命名空间 |
| test-rework06-acceptance | `ENOENT docs/index.html` | 最小验证树缺真实产品入口文件 | 由候选树取回真实 `docs/index.html`（blob `4394d6ff`，非改写）后 A6 真实原文断言通过 |
| test-rework09-official-gate | `mock.module is not a function` | `mock.module` 需 `--experimental-test-module-mocks`，裸跑不可用 | 未带旗标时以同一 Node 自重启并透传退出码，保留「直接调用真实 `evaluateOfficialGate`」的强断言（不跳过、不降级为静态正则） |

## 断言方向：加强而非削弱

- 家长审批用例（rework04 §9）原期望「v:1 字段令牌 + 无 verifySession」返回 `true` —— 那正是可伪造授权。
  现改为：`button 字符串` / `v:1` / `v:2 无 live verify` / `跨设备令牌` / `跨设备 live 回执` / `已使用令牌重放` 全部 fail-closed；
  仅「真实 live 回执 + 设备/家庭/操作/账号逐项一致」通过。数量由 3 条断言增至 8 条。
- 生产边界（rework03/04 §6）：非隔离设备不注入任何宿主项，`prepareFamilyPreview()` 必须 false 且网关零请求。
- 命名空间隔离（rework03/04 §7）：写入落 `r5.isolation.<ns>.` 前缀，裸键必须为 null。

## 复跑方式

```bash
cd E:/塔防/.workbuddy/tmp/r27_racing
node --test isolation/*.mjs                 # 期望 70/70 PASS
# 或单跑
node isolation/test-rework03-entry-multidevice.mjs
node isolation/test-rework04-entry-multidevice.mjs
node isolation/test-rework06-acceptance.mjs
node isolation/test-rework09-official-gate.mjs
# 夹具目录可用 RACING_TEST_TMP 覆盖（便于干净克隆复跑）
```

## 限制与诚实标注

- 以上为本机实跑（Node v22.23.4，Windows），**未经主管独立复跑**，不构成验收。
- 仍为隔离夹具：mock 网关为本机内存实现，非真实 CloudBase；三设备为三个独立命名空间存储实例，非真机 Safari/PWA。
- 真机 Safari/PWA 视觉与性能 = null；月测阈值待老板裁决未擅定；正式碎片配置根因未知，不补发。
