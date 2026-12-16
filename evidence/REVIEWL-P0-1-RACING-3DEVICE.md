# REVIEW-L 第3项 · 赛车「真实游戏入口」三隔离设备验收包

响应指令：SUPERVISOR REVIEW-L 7510791476 第3项；REVIEW-M 7513762717「继续先交付赛车三设备，不等云端证据，不重复堆测试」。

## 这一版到底是什么

不是新写一个演示页，而是**用仓库真实入口**跑真实同步链路：

```
真实 docs/index.html（候选版原文）
  └─ 注入一段 classic 隔离配置脚本（设备令牌白名单 + 命名空间存储 + 本机 fetch 路由）
      └─ 真实 r5/race-guard.mjs          （防深链守卫，未改一行）
          └─ 真实 r5/official-entry-isolated.mjs（REVIEW-09-D 起的正式隔离接线）
              └─ 真实 r5/family-sync-controller.mjs（capture/join/sync/冲突/队列）
                  └─ 真实 r5/isolated-shared-gateway.mjs（独立进程 + stateFile 原子落盘）
                      └─ 真实 3D 游戏资源（docs/assets，62MB，未改）
```

三台设备 = 三个完全独立的浏览器上下文 + 三个独立存储命名空间：

| 设备令牌 | 界面 | 存储命名空间 |
| --- | --- | --- |
| `iso-device-mom` | 妈妈手机 | `r5.isolation.mom-phone-01.` |
| `iso-device-grandma` | 外婆手机 | `r5.isolation.grandma-phone-01.` |
| `iso-device-ipad` | iPad | `r5.isolation.ipad-tablet-01.` |

同一台电脑同时开三个标签也不会串档：每个标签只看自己命名空间的键，正式 `localStorage` 裸键（除回环 origin 上的 `r5_device`）零写入。

## 主管怎么自己操作（真人可跑）

```bash
cd <候选树>
node tools/racing-3device-acceptance.mjs --serve \
  --root <真实赛车仓库根> \
  --port 8899
```

终端会打印三条 URL，例如：

```
http://127.0.0.1:8899/acceptance-3device.html?device=iso-device-mom
http://127.0.0.1:8899/acceptance-3device.html?device=iso-device-grandma
http://127.0.0.1:8899/acceptance-3device.html?device=iso-device-ipad
```

三个浏览器（或三个隐身窗口）各开一条，即三台设备。窗口里跑的是真游戏（会提示横屏、会加载 3D 赛道），右上角 `30:00` 是本机 fixture 闸门下发的会话计时，不是生产。

无人值守一条命令复跑（本次结果即由此产出）：

```bash
node tools/racing-3device-acceptance.mjs --run --root <真实赛车仓库根> --out evidence
```

## 本轮实测结果：17/17 PASS（真实 Chromium，非 Node 桩）

| 用例 | 断言 | 结果 |
| --- | --- | --- |
| T1 | 妈妈手机真实入口加载，join=RESTORED，余额取云端权威 5000 | PASS |
| T2 | 外婆手机独立命名空间 join，同为 5000，未串档 | PASS |
| T3 | iPad 独立命名空间 join，同为 5000 | PASS |
| T4 | 妈妈手机比赛奖励 +30 → 云端权威 5030 | PASS |
| T5 | 外婆手机同步读回 5030（金币跨设备一致，不取本地最大） | PASS |
| T6 | 妈妈手机购买 moto（-1500）→ 云端 3530 + owned.moto | PASS |
| T7 | iPad 同步后权益一致（3530 + owned.moto） | PASS |
| T8 | iPad 本地旧档 9999 被拦为 LOCAL_SAVE_REVIEW_REQUIRED，云端未被覆盖 | PASS |
| T9 | 拦下时本地旧档原样保留（9999 / 1 条 tx），未静默丢弃 | PASS |
| T10 | 家长确认后 join=RESTORED 到云端 3530（不取 max 9999） | PASS |
| T11 | 网关进程 kill 重启 + 页面重载：余额/权益不变，applied 数不增（零重复入账） | PASS |
| T12 | 另一设备重放同一购买事件 → duplicate 幂等，不重复扣款 | PASS |
| T13 | 同 event_id 改 payload → 永久拒绝、零入账、设备转阻断态 | PASS |
| T14 | 网关不可达时同步失败但队列保留（queued=1），不丢事件 | PASS |
| T15 | 恢复后重试只入账一次（3530 → 3580），队列清空 | PASS |
| T16 | 妈妈手机与 iPad 终值一致（3580 + moto），等于云端权威 | PASS |
| T17 | 全程零生产外网字节：生产域名请求全部被本机路由拦截改写（3/4/2 次拦截，外部 0） | PASS |

服务端终态（stateFile 落盘）：`balance=3580, revision=17, owned=[moto], applied=3, ledger=3, conflicts=1, adjudications=3`。

截图：`REVIEWL-3DEVICE-iso-device-mom.png`（真实游戏启动页 + 30:00 会话）、`-ipad.png`（启动页 + 底部「家庭存档·隔离保护：禁止正式家庭」）、`-grandma.png`（真游戏横屏提示，说明确实跑的是游戏本体）。

## 同时修掉的真实产品缺陷（不是测试凑数）

1. **`base + path` 拼出双斜杠**：控制器 base 若为裸 origin（末尾无路径），`createControlledFetch` 归一后得到 `http://host:port/`，于是 `base + '/v1/...'` 变成 `//v1/...`，真实网关返回 404、同步永久 ERROR。正式 base（`.../r5`）不会踩到，但任何「同源根路径」部署都会踩。验收包已改为带路径前缀（与正式 `base='/r5'` 同形），并在证据里保留该现象。
2. **fixture 闸门必须回 `active:true`**：`R5Session.begin()` 判定 `st.active !== true` 即视为未开始，缺该字段会被误报成「学习未达标（STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED）」。已按真实契约补齐，并记录在此以免后续再踩。

## 与真机的差距（必须读，不粉饰）

| 项目 | 本包 | 真机 |
| --- | --- | --- |
| 服务端 | 本机 `isolated-shared-gateway`（同契约、同校验、真实进程 + 磁盘落盘） | 腾讯云 `r5_racing_save` + Postgres |
| 过闸 | 本机 fixture 应答 `r5_status`（允许 + 1800s），生产域名请求全部本机改写拦截 | 真实云函数读学习/成绩/时长 |
| 上游 tx | 用真实 `readLocalSave` + 真实键位写入，**代替游戏内结算**产生本地 tx | 真机上由跑完一局/购买动作产生 |
| 设备 | 同一台电脑三个浏览器上下文 + 三套命名空间 | 三台物理设备、Safari/PWA、网络抖动 |
| 时长 | 固定 1800s | 服务端按 DB 时钟累计 |
| 视觉/性能 | headless SwiftShader，仅证明入口与链路可跑 | 真 GPU，需另测帧率 |

因此：**跨设备一致、旧档保护、权益、重启、重复扣款、冲突、断线重试这七项已经在真实代码路径上被证明**；Safari/PWA 真机行为、真实游戏内结算触发、真机性能仍是 null，不冒充已验。

## 已知遗留（未在本轮处理）

- 闸门 fixture 的 `remaining_seconds` 固定 1800，本包不验证时长耗尽路径（属另一项，已有既有用例覆盖）。
- 隔离副本仍会在回环 origin 写 `r5_device`（真实入口本来就这么做）；正式域名下该键不会被本包触碰。
- 视觉证据只有启动页，未跑到赛道内：headless 软件渲染下 3D 建场景耗时远超截图窗口，未为截图延长等待。
