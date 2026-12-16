# REVIEW-R 收尾｜赛车「事务触发器让位」真实整页 A/B 复核

- 生成时间：2026-12-09T08:0xZ（本机 UTC）
- 分支：`work/ago-wb-real-002-reviewr-b-handoff-ab-20261209`
- 父候选：`2e004424cda6deecefb5080f5b7b397ad7c3ae61`（REVIEW-R 赛车同步收尾，触发器让位）
- 生产代码改动：**零**（仅新增测试脚本与证据）

## 为什么补这一轮

REVIEW-R 的让位逻辑只有 Node 级假 controller 测试（O4/O5/O6，6/6）。主管口径要求真实整页证据，
且我当时在回报里自认「赛车让位需真实整页 A/B 复核」。本轮补上。

## 观测口径（不自我证明）

| 口径 | 来源 |
| --- | --- |
| 同步请求次数 | **服务端** requestLog（本脚本静态服务器真实收到的 `/v1/racing/save/sync`） |
| 触发器计数 | `window.__R5_PRODUCT_TRIGGER__.stats()` 的 `handedOff` / `syncs` |
| A 分支「产品排程」 | 调产品**自己导出的** `family-preview.scheduleFamilySync()`，即游戏包 `lo()` 里调的同一函数 |
| B 分支「产品未排程」 | 只写键、不调 `scheduleFamilySync` |

## 结果（单次运行，13/13 PASS）

| 分支 | handedOff | 触发器 syncs | 服务端 /save/sync | 云端 | 账本 |
| --- | --- | --- | --- | --- | --- |
| A（产品排程在场） | 0 → 1 | 0 → 0（不动作） | **1** | 5040（=5000+40） | 1 |
| B（产品未排程） | 1 → 1（不动作） | 0 → 1 | **1** | 5100（=5040+60） | 2 |

- 两笔事务各自**恰好 1 次** sync：证明让位后不会「产品同步一次 + 触发器再同步一次」双写。
- 客户端计数与服务端一致（2 = 2），无隐藏重试。
- 静态证据：游戏包 `index-Cam3Integrated.js` 的写入函数
  `function lo(e,t){try{return so()?.setItem(e,t),scheduleFamilySync(),!0}...}` 写后即调产品排程，
  故 A 分支口径与真实游戏一致（非测试伪造）。
- 隔离回归 `node --test isolation/*.mjs`：**84/84 PASS**。

## 限制（如实）

- 本机 headless Chromium（Chromium-1148）；服务端为本机隔离网关子进程（`--delay 200`）。
- 未重跑完整真实对局（Q3 那种 2–4 分钟比赛）；A 分支用产品导出的 `scheduleFamilySync()` 触发，
  与游戏 `lo()` 调用点等价，但不是「真人跑完一圈」。
- 真机 Safari/PWA = null（未验）。
- 未合并、未部署、未写生产存档/金币/权威 ledger。
