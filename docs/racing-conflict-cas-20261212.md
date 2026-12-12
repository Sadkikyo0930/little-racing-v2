# 赛车跨设备「并发冲突 / 响应丢失 / 冲突重试上限」真实证据（2026-12-12）

工单 AGO-WB-REAL-002（Issue30）P0-1 要求覆盖「旧档备份恢复、金币重复事件/断线重试/冲突」。
此前轮次已验三件，唯独**并发冲突**从未真实触发过：

| 已有覆盖 | 位置 | 说明 |
|---|---|---|
| 旧档保护（不静默丢弃、不覆盖云端） | 三设备验收 T8–T10 | 9999 旧档被拦为 `LOCAL_SAVE_REVIEW_REQUIRED` |
| 断线重试（网关不可达） | T14–T15 | 队列保留 → 恢复后只入账一次 |
| 同 `event_id` 改 payload | T13 | 永久拒绝、零入账、设备阻断 |
| 旧档备份恢复（完整性 + 配额回滚） | `tests/sync-crossdevice-integrate-20261212.test.mjs` I-19a/I-19b | 逐键 sha256 + manifest 校验，半写回滚 |
| **并发写冲突（`REVISION_CONFLICT`）** | —— | **此前从未触发**：T1–T17 用的是 `cas=off` 网关，服务端不做 CAS，冲突永远不会发生 |

本轮把最后一条真实跑出来，并同时给出它最容易掩盖的两个相邻缺陷：
「服务端已提交但响应丢失」与「冲突重试上限用尽时是否假报成功」。

## 一、做法（全部真实链路，只加开关、不加旁路）

- 真实入口：隔离副本 = 真实 `docs/index.html` 原文 + 注入隔离配置（不另写游戏页）；
- 真实 controller / SDK / localStorage / 浏览器 fetch；
- 独立网关子进程，新增两个**默认关闭**的测试开关：

| 开关 | 默认 | 作用 |
|---|---|---|
| `expectedRevisionMode='strict'`（`--cas strict`） | off | 对 `expected_revision` 做真实 CAS；冲突时零写入、零 revision 递增 |
| `patchMode='union'`（`--patch union`） | off | 把客户端 patch 里的其它字段（story/study/claims…）落到服务端存档；**off 时 `save()` 不多任何键，响应与上一版逐字节相同** |
| `initialFields`（`--fields`） | null | 预置「本家庭已有剧情进度」，避免用空档起手去测另一条规则 |
| 测试控制面 `POST /v1/racing/test/ctl`（需 `x-r5-test-ctl: 1`） | 不存在调用 | 确定性复现「另一台设备在 GET 与 POST 之间提交」与「已提交后丢响应」 |

控制面**不是**产品链路：它只在隔离夹具里存在，只绑回环，必须显式带测试头，且不参与任何游戏代码路径。

## 二、三个场景与结论（`evidence/conflict-cas-probe.json`，19/19 PASS）

### S1 并发写：妈妈手机「+30 金币」与 iPad「剧情 ch2」几乎同时提交

- 服务端 CAS 真实拒绝了一次过期 `expected_revision`（`conflictRejections=2`）；
- 客户端按既有逻辑**重新 GET → 拿新 revision → 重建补丁 → 重试**，两端最终 `SYNCED`；
- 云端余额 **5030**（+30 只入账一次，`applied` 里该 event_id 恰好 1 条）；
- 云端 `story` = `{seed, ch1, ch2}` —— **并发双方的新增键都还在，没有丢更新**；
- 两端本地剧情最终一致（各含 ch1+ch2），两端金币均为云端权威 5030。

### S2 响应丢失：服务端已提交，客户端只看到网络错误

网关先**真实完成**落盘（余额 5030、裁定、revision 递增），再把响应连接丢掉。这是最危险的不对称状态：

- 客户端如实 `ERROR`（不是 `SYNCED`），事件留在队列（`queued=1`），本地金币仍是 5000；
- 重试同 `event_id` → `duplicate` 幂等确认，云端**仍 5030（未变 5060）**，账本里只有 1 条；
- 重试后队列清空、本地金币落到 5030。

### S3 连续冲突：重试上限用尽后是否诚实

让 CAS 判定前连续两次 revision 前移（=「GET 与 POST 之间另一台设备提交了两次」）：

- 客户端用尽重试上限后**如实报 `REVISION_CONFLICT`**：不假报 `SYNCED`、不写本地（本地金币仍 5000）、不出队（`queued=1`）、云端仍 5000；
- 干扰消失后**一次同步即收敛**：云端 5030、账本仅 1 条、队列清空；
- 冲突被真实记录 2 次，证明不是靠「服务端放行」蒙过去。

## 三、本轮顺带暴露的一条语义后果（只报不改，需主管裁决）

调试 S1 时第一版夹具用「服务端空档 + iPad 本地剧情」起手，结果 iPad 的 `ch2` **没上去，本地也被清掉**。
追到根因，是既有（且已被 SUPERVISOR-1620 确认）的语义：

> 上传侧 `patchMap`：服务端该字段**缺失** → 用本地；**显式空** → 用空；**有值** → 并集。
> 拉取侧 `writeLocalSave` 同口径。

而客户端 patch **恒带** `story/study`（哪怕本地为空）。因此只要某次同步把「显式空 story」落到服务端，
**之后任何设备仅存于本地的剧情/学习记录，都会被判定为「陈旧、应被权威清空」而丢弃**，且不会报错。

这是规则的直接后果，不是实现 bug；两边口径也确实是自洽的。需要主管判断的是：
**真实生产服务端是否会把 patch 里的 `story/study` 落成显式空**。

- 本轮**无法核实**（生产只读通道只能查表里已有行，查不到「服务端对 patch 的持久化策略」）→ **null**；
- 若生产确实落空，则「设备离线攒了学习记录、上线后被云端空值清掉」是可复现的丢数据路径，
  需要产品口径（例如学习记录走事件而非 patch，或空值不落库）；
- 本轮**没有**改这条规则，也没有为了让它变绿而放宽检测——改的是夹具（预置一份已有进度），
  并在 `K6b` 里把「服务端空值不抹本地已有值」这一侧锁住。

## 四、边界与未验（一律 null，不臆造）

- 真机 Safari/PWA（妈妈手机、外婆手机、iPad）：**null**。本机只有 Chromium 1148，不能代表 iOS Safari。
- 生产服务端是否真的对 `expected_revision` 做 CAS：**null**（`--cas strict` 是隔离侧开关，用于跑通客户端既有重试路径，不代表生产已如此）。
- 生产服务端是否持久化 patch 字段：**null**（同上）。
- 旧档备份恢复：本轮未重复跑浏览器级（Node 级 I-19a/I-19b 已覆盖完整性校验与配额半写回滚）。
- 冰川/冰雪赛道：按主管「冰川保留」未动。

## 五、回归

| 套件 | 结果 |
|---|---|
| 跨设备原子/集成 `tests/sync-crossdevice-integrate-20261212.test.mjs` | **20/20** |
| 同步契约 `tools/test-family-sync.mjs` | **PASS**（restore/sync、章节、旧档保护、错家庭、离线保护；零真实云调用） |
| 三设备验收 `tools/racing-3device-acceptance.mjs --run` | **T1–T17 全 PASS**（默认 `cas=off`/`patch=off`，证明新增开关不改既有行为） |
| 新增 `tools/racing-conflict-cas-probe.mjs` | **19/19 PASS** |

## 六、文件

- `tools/racing-conflict-cas-probe.mjs`（新增，真实浏览器探针）
- `docs/r5/isolated-shared-gateway.mjs`（+ CAS 前置 advance、patch 落库、提交后丢响应的测试开关，全部默认关闭）
- `tools/iso-gateway-child.mjs` / `tools/racing-3device-acceptance.mjs`（只加参数透传，默认值不变）
- `evidence/conflict-cas-probe.json`、`evidence/conflict-s1.png`

安全边界：只绑 127.0.0.1；只接 `TEST_FAMILY` 绑定设备；生产域名请求被本机路由拦截改写（`prodRerouted` 计数、`externalBlocked=0`）；
不写生产存档/金币/权威 ledger；不改两仓 main、未合并、未部署。
