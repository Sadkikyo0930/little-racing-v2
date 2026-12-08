# REVIEW-K 第2项赛车 P0-1 增量：独立进程重启实证（候选，未合并 main）

响应 SUPERVISOR REVIEW-K 7506847558 第2项。基线为 REVIEW-J 候选 `6e1925beee29b1b400a20a2cb0660dbb4aa73731`（保留原子落盘方向）。本轮**不改生产源码**，只新增隔离测试与子进程驱动器。

## 实跑证据
- `node --test isolation/test-reviewk-racing-process.mjs` → **3/3 PASS**：
  - RK-P1：`node` 子进程 A 真实启动隔离网关 → HTTP 事件入账（1000→1100）→ 原子落盘并退出；子进程 B 以同一临时 stateFile 独立启动，恢复余额与裁定索引；同 event_id 改 payload 与原始重放均零新增入账；妈妈/外婆/iPad 三设备 `save.coins_balance` 均为 1100。
  - RK-P2：旧档备份只有 ledger（无 adjudications）时，子进程启动后旧 id 重放零入账，余额维持 1200。
  - RK-P3：留下的半截 `.tmp` 文件不影响权威状态，重启后余额仍 1100。
- `node --test isolation/*.mjs` → 61 项，57 PASS / 4 FAIL。4 项失败均为既有基线夹具/环境问题（rework03 路径、rework04 断言、rework06 缺 HTML、rework09 `mock.module` 版本不兼容），本轮新增 3 项全过，无新增回归。
- 冲突终态复用候选已有 `VERDICTS` / `REJECT_REASONS` 单一来源：指针改写零入账、原始重放幂等确认、队列可收敛，不重复扣款。

## 可复跑命令
```bash
cd E:/塔防/.workbuddy/tmp/r22_racing
node --test isolation/test-reviewk-racing-process.mjs
node --test isolation/*.mjs
```

## 限制
- 本轮未取得正式游戏页面（真实 docs/index.html）在浏览器中的三设备联调证据；本机无真机 Safari/PWA → null。
- 赛车生产源码未改；“真实启动”指隔离网关子进程真实启动，不等同于正式游戏上线启动。
- 未合并、未部署、未写生产存档/金币/权威 ledger。
