# AGO-WB-REAL-002 · P0-1 跨设备同步核查报告

- 阶段：P0-1（设备同步），主管指令 `WB-REAL-002-START-01` / 评论 `7313388680`
- 执行：WorkBuddy 主会话，2026-12-01 21:57–22:05 +0800
- 性质：**只读核查 + 隔离家庭模拟测试**。未写生产数据库/正式存档/金币/碎片/权威 ledger，未合并、未部署。
- 基线：`origin/main = 320d97d74cc9f6c9fce1be123be3eb9bc791d9b9`；候选分支 `work/ago-wb-real-002-p0-1-device-sync-20261201`

## 一、"V6" 身份澄清（先定位对象）

| 项 | 结论 |
|---|---|
| 工作区内 V6 项目目录 / 分支 | **未找到**（`find E:/塔防 -iname '*v6*'` 仅命中无关 node_modules 与临时目录；`git branch -a` 无 v6） |
| V6 实际所指 | **学习平台** `https://sadkikyo0930.github.io/little-growth-workbench/v6/`，被正式赛车作为学习闸门跳转目标复用 |
| 证据 | `docs/r5/config.mjs:17-18`（learnUrl）、`docs/r5/guard-core.mjs:95,209,246`、`docs/r5/parent-accounts.mjs:6-17`（复用妈妈/爸爸/外婆三账号）、`services/r5-gateway/index.js:29`（复用 V6 CloudBase Auth） |
| 工作区外线索 | `C:/Users/Administrator/WorkBuddy/2026-11-08-13-47-44/repos/v6`（另有 v6g/v6s、r5-multidevice-audit-20261109.zip 等多设备审计包，不属本仓可改范围，仅记录） |

注意：`explore-v06` 是"自由探索地图 v06"，**不是** V6 学习平台，勿混淆。

## 二、核心代码路径（正式赛车，只读）

主仓 `E:/塔防/racing-AGO-WB-REAL-001`：

| 文件 | 职责 |
|---|---|
| `docs/r5/r5-family-sync.mjs`（331 行） | 客户端 SDK：本地存档读、事件生成、补丁构造、同步主流程 |
| `docs/r5/family-sync-controller.mjs`（175 行） | 生产接入控制器：join/sync、冻结快照、隔离校验 |
| `docs/r5/r5-online.mjs`（312 行） | 学习闸门 + 每日时长服务端权威会话 |
| `docs/r5/config.mjs` / `paths.mjs` | 家庭 ID / 云函数地址 / PWA 同源相对路径 |
| `services/r5-gateway/index.js`（760 行） | CloudBase 云函数：设备令牌鉴权、V6 家长登录、会话绑定 |
| `coin-v19-candidate/coin-garage.mjs` + `coin-shop.mjs` | 云端金币商店 / 车辆购买 / 装备同步（隔离预览） |

## 三、各字段权威来源（代码实证）

| 字段 | 权威来源 | 证据 |
|---|---|---|
| 金币 | **双轨**：游戏内本地 `lrv2.garage.coins`；云端商店额度 `coins_balance`。同步成功后云端写回本地（`writeLocalSave` 用 `coins_balance`） | `r5-family-sync.mjs:102-105,273`；`coin-garage.mjs:65-67` |
| 车辆 / 碎片 / 剧情 / 学习记录 | **云端权威**：同步 APPLIED 后 `writeLocalSave` 覆盖本地 owned/current/story/study/items/fragments | `r5-family-sync.mjs:93-121,273`；controller `:152` |
| 每日时长（30 分钟） | **服务端 DB 时钟唯一权威**；前端不计算、不缓存、不做本地重置，只显示 `remaining_seconds`；会话 ID 仅内存，防重放 | `r5-online.mjs:4-9,139`；`session_id` `:77` |
| 设备私有键（音乐/语音/r5_device） | **本地唯一，不上传、不被云端覆盖** | `r5-family-sync.mjs:30-34` |
| 生日车 | 永不在本地持久、永不上传，仅 GET 派生并在写回时剔除 | `r5-family-sync.mjs:7-8,36,97-99,142` |

同步键共 16 个（`SYNC_KEYS`，含车库 10 键 + 剧情 2 键 + 旧键 2 键 + items/fragments），明确列于 `r5-family-sync.mjs:21-28`。

## 四、冲突与并发策略（重点：无"取最大金币"、无"覆盖新存档"）

1. **没有"简单取最大金币"逻辑（未找到）**：全仓库 `Math.max` 命中均为物理/火焰/格式化用途；金币只做 `Number(s.coins_balance || 0)` 与安全整数校验（`family-sync-controller.mjs:45`）。
2. **没有"覆盖为新本地存档"逻辑（未找到）**：只在服务端明确 APPLIED 后以云端存档覆盖本地，并用"冻结快照 + 只清已确认 event"保护同步期间的新玩法（controller `:105-108`、`:141-143`）。
3. 冲突处理 = **revision CAS + event_id 幂等**：`expected_revision` → `REVISION_CONFLICT` → 重读重试（最多 2 次，`r5-family-sync.mjs:249-260`）；被拒 event 进 `lrv2.sync.rejected` 隔离队列，不静默丢弃（`:256-266,274-278`）。
4. join 保护：本地已有旧进度且未 `confirmReplace` → `LOCAL_SAVE_REVIEW_REQUIRED`，**不发任何云请求**，恢复前写不可变备份，失败事务回滚（controller `:74-97`）。
5. 网关不采信客户端 `family_id`：真实值从服务端 `public.r5_device` 绑定表反查，设备令牌鉴权 + 数据库侧 `r5_assert_member`（`services/r5-gateway/index.js:203,217-219,272,291`）。
6. 隔离预览的本地/云合并 `mergeGarageOwnership`：**本地同 ID 记录胜出**，云端授予为增量（`coin-shop.mjs:13-15`；断言 `test-coin.mjs:106-108`）——仅隔离试玩 UI 用，非生产合并策略。

## 五、实际执行的隔离测试（真实运行，非推测）

| 测试 | 命令 | 结果 |
|---|---|---|
| 家庭存档同步契约 | `node tools/test-family-sync.mjs` | **PASS**：云端金币写回、剧情写回、旧档保护不覆盖、错误 family 拒绝、离线保护不写本地；`zero real cloud calls` |
| 金币/车辆双设备并发 | 启动 `python coin-v19-candidate/serve.py --bind 127.0.0.1 --port 8770`（内存 fixture）后 `node coin-v19-candidate/test-coin.mjs` | **21/21 PASS**：权威价格、空云保留五类本地进度、零钱包不发币、设备拒绝/离线/缺失/无效保留本地、点击锁 + 双设备并发购买幂等（只扣 2000 一次）、revision 冲突刷新重试与第二设备重载、响应丢失重试不二次扣款、异家庭/坏数据不覆盖本地、本地同 ID 胜出、闸门关闭/设备拒绝/403/断网后本地完好 |

隔离试玩入口（仅本机回环，未对外暴露）：`http://127.0.0.1:8770/`（fixture family `r5-selftest-coin-v19`）。

## 六、Safari / PWA 与三设备核查结果（如实标注限制）

- 已核对：`tests/pwa-fullscreen.test.mjs`（manifest id/start_url/scope=`./`、gate 与 index 声明 manifest、无 Service Worker、同域 scope 校验）、`tests/pwa-nav-chain.e2e.mjs`（桌面 Chromium + 拦截网关，断言最终 URL 落在 PWA scope）、`docs/r5/paths.mjs:10-28`（iOS 11.3+ 绝对 URL 跳出 standalone 的根因与相对路径修复）。
- **未找到**任何"妈妈手机 + 外婆手机 + iPad 三台设备 Safari/PWA 跨设备同步"的实测文档或脚本；`parent-accounts.mjs` 的三个账号是**登录身份**，不是设备同步测试。
- **本轮无法实测**：当前运行环境没有三台真实手机/iPad，也没有真实家庭凭证；主管安全边界禁止写生产数据。因此**不宣称**三设备真机同步通过。上述测试均为 mock / 回环 / 静态契约，可证明逻辑与隔离行为，不能替代真机 PWA 验证。

## 七、结论与限制

- 权威来源与冲突策略在代码层清晰：金币双轨、每日时长服务端唯一权威、其余进度云端权威、设备私有键本地、生日车例外；无简单取最大或覆盖新存档。
- 隔离家庭测试充分覆盖并发、冲突、异家庭、离线与旧档保护，全部通过，零真实云调用、零生产写入。
- 若需进入"三台真实设备 Safari/PWA 实测"，须由主管/老板在真实设备与授权凭证下安排；本阶段只交付代码审计与隔离模拟证据。

## 八、安全边界确认

未改正式 `docs/`、`services/` 与 Pages；未写生产数据库/存档/金币/碎片/ledger；未恢复或延长旧调度；未碰 Issue26/其他项目；未扩权付费；未关机。所有改动仅本候选工作树内的本报告文档。
