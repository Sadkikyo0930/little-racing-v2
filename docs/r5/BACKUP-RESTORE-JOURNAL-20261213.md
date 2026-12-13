# 赛车 P0-1：旧档恢复 / 重置之后同步基线未失效（2026-12-13）

候选分支：`work/ago-real002-20261213-backup-journal`（父 `5bf45aa`，即上轮 RacingConflictCAS 候选）
边界：仅隔离研发。未改 main、未合并、未部署、未写生产数据库/正式存档/金币、未扩权、未新增调度。

## 1. 缺陷一：存档被整体替换后，同步日志仍声称「已接入」（P0-1「旧档备份恢复」）

### 现象（隔离实测，非推测）

`restoreRawBackup()` 只写 `SYNC_KEYS`，**不碰 `lrv2.sync.journal.v1`**。日志里的两条断言，
在存档被换掉之后都不再成立，但没有任何代码去撤销它：

- `joined: true` —— 断言「本机存档 == 云端基线」；
- `seen: [...]` —— 断言「这些 tx id 已经在当前这份存档里送过了」。

实测序列（零真实网络，假网关）：

| 步骤 | 本机金币 | 状态回报 |
| --- | --- | --- |
| 恢复旧档 | 500 | `ok:true, written:14` |
| 恢复后第一次 `sync()` | **5000**（云端旧值） | **`SYNCED`**（无任何提示） |

同一次 sync 还把**恢复前**那条 `tx-new-2(+4400)` 推给了云端 —— 用户刚把进度回滚掉，
回滚掉的金币反而被记到云端账上。也就是说：**「恢复旧档」在一次联网之后就等于没做**，
而且页面/状态都在报成功。

### 修法（fail-closed，不改任何业务口径）

1. 新增 `invalidateSyncJournal(storage, reason)`：把日志置 `joined:false, seen:[], pending:[]`，
   `quarantined` / `excluded` 审计记录原样保留，并写 `invalidated:{reason, at}`。
2. `restoreRawBackup()` 成功后调用它，返回 `journal_invalidated:true` / `review_required:true`；
   **失败路径（SHA 不符 / 配额半写回滚）一律不动日志**。
3. 同目录 `backup-restore.html`（家长实际用的页面）在「恢复成功」「重置成功」后同样失效日志，
   并在状态区明说：下次联网同步前需家长在游戏内重新确认，否则云端会把刚恢复的旧档盖回去。
4. controller 把 `lrv2.sync.restore-review.v1` 当门禁：`join()` / `run()` 见到即**零请求**返回
   `LOCAL_SAVE_REVIEW_REQUIRED`；只有 `join({confirmReplace:true})` 真的 GET→写入重建基线成功
   之后才撤销标记。取存储里的标记而不是只信内存里的 `journal.joined`，因此「同页先建 controller、
   后恢复」这种时序也被拦住（J5）。

未触：金币权威、`owned` 只认服务端、显式空/缺失语义、时长取大口径、1800 秒规则、80% 闸门、revision CAS。

## 2. 缺陷二：隔离存储视图没有 `length` / `key(i)`，备份页实际什么都没做

`createIsolatedStorage()` 原先只实现 `getItem/setItem/removeItem/clear`。而
`docs/backup-restore.html` 是照 Web Storage 接口写的：审计表、导出、重置清前缀全部依赖
`for (i < localStorage.length) localStorage.key(i)`。视图缺这两项 →

- 审计表恒「本机暂无存档」；
- 导出恒 **0 条**（`count:0`，manifest 为空串 SHA-256）；
- 重置恒「清除 0 个键」。

而且页面不报任何错：点「导出备份」仍然弹「已导出 0 条」，点「恢复备份」因为 `keys 为空` 才失败。
真实 Chromium 打开该页、只种 1 个隔离键时实测 `readAll()` 返回 `0`；补上 `length`/`key(i)` 之后
同一页面 `readAll()` 返回 1、导出 14 条、重置清除 14 个键。

修法：视图补 `length`（只数本命名空间的键）与 `key(i)`（返回**去掉前缀**的逻辑键），
`denyStorage` 的枚举面返回 `0` / `null`（打开页面只扫描，抛错会让整页崩；返回空仍是 fail-closed）。

## 3. 本轮证据

| 项 | 结果 |
| --- | --- |
| `tests/backup-restore-journal-invalidation.test.mjs` | **6/6** |
| `tests/isolated-storage-enumeration.test.mjs` | **6/6** |
| `tools/backup-restore-journal-probe.mjs`（真实 Chromium + 真实页面按钮） | **8/8** |
| 既有 `tests/sync-crossdevice-integrate-20261212.test.mjs` | 20/20（回归） |
| 既有 `tests/racing-sync-trigger-overlap.test.mjs` | 6/6（回归） |
| 既有 `tests/reviewrg-sync-capture.test.mjs` | 6/6（回归） |
| 既有 `tools/test-family-sync.mjs` | PASS（回归） |
| 既有 `tools/racing-3device-acceptance.mjs`（T1–T17） | **17/17（回归）** |
| 既有 `tools/racing-conflict-cas-probe.mjs`（S1–S3） | **19/19（回归）** |

页面探针的隔离口径：该页 `import {previewStorage as localStorage}`，即页面里的 `localStorage`
并非浏览器全局对象，而是 `r5.isolation.<namespace>.` 前缀视图。探针先声明命名空间
（`iso-journal-probe`）、按前缀落种子，并额外断言**裸产品键零写入**、零外网请求（B7）。

## 4. 仍未覆盖（如实记录，不充作已验）

- 真机 Safari / PWA 三设备：本机只有 Chromium（`chromium-1148`），未安装 WebKit，**null**。
- 生产侧「是否持久化 patch 字段 / 显式空是否权威清空」：只读通道查不到服务端策略，**null**。
- 云端是否接受本次变更（恢复后需家长确认）属于产品交互口径，需主管确认后再谈发布；
  本轮仅隔离候选，未合并、未部署。
