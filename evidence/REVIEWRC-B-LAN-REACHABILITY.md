# REVIEW-RC-B｜赛车「老板手机可达性」实测（局域网 origin）

- 时间：2026-12-09 19:00–19:20（+0800）／ UTC 11:00–11:20
- 性质：无人值守隔离研发巡检**阶段交付**，非结项、非发布批准。两仓 `main` 未改、未合并、未部署、未写生产存档/金币/权威 ledger。
- 触发：SUPERVISOR 7546370734「同步阶段收尾裁定」要求「给老板可操作的隔离验收入口，明确本机 URL ≠ 手机可达」。上一轮（REVIEW-RC，候选 `603be065`）交付了 `--serve --lan` 入口，但**未实测局域网 origin**。本轮实测发现该入口在手机上不可用，属真实缺陷，已修复。

## 1. 修复前的真实故障（可复现）

用真实 Chromium 以 `--serve --lan` 打印的局域网 URL 打开（`http://192.168.x.x:<port>/acceptance-3device.html?device=...`）：

| 项 | 结果 |
|---|---|
| 注入的隔离配置是否生效 | **否**，`window.__R5_ACCEPTANCE__` 在导航后不存在 |
| 页面最终落点 | `gate.html?r5=NO_DEVICE`，正文「还没有绑定设备／本设备尚未绑定」 |
| 三台设备 | 妈妈手机 / 外婆手机 / iPad **全部相同** |

根因链：注入脚本 `if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(location.origin)) return;`（`ORIGIN_NOT_LOOPBACK`）
→ 隔离 globals 不安装（含 `r5_device` 设备令牌、命名空间存储、本机 fetch 路由）
→ 真实 `race-guard` 用正式 base 判 `NO_DEVICE` → 跳 `gate.html`。

即：老板拿手机扫这三条 URL，看到的是「本设备尚未绑定」，验收台等于打不开。

## 2. 修复（仅测试侧工具，生产代码零改动）

改动文件：`tools/racing-3device-acceptance.mjs`、`tools/racing-owner-acceptance.mjs`（提示文案）、新增 `tools/racing-lan-reachability-probe.mjs`。

1. **origin 白名单改为「本次实际服务的 origin」**：注入时写入 `ALLOWED = ["http://<host>:<port>"]`，精确匹配（不接受其它 host/端口），回环时额外允许 `127.0.0.1`/`localhost` 两种写法。白名单必须等 `listen` 后生成（端口可能由系统分配），故页面改为懒构建。
2. **白名单外 fail-closed**：原先是静默 `return`（正是它导致真实 guard 去打正式 base）。现在安装拒绝一切的 `fetch` + 全屏遮罩说明，保证任何误用都不会落到生产网络。
3. **虚拟回环 base**：生产闸门 `docs/r5/official-sync-gate.mjs` 的 `CONTROLLED_ORIGINS` 只认回环 origin（安全约束，**未放宽**）。手机只能用局域网地址打开，故注入侧把「闸门看到的 base」固定为 `http://127.0.0.1:<port>`，真实字节仍走同源 `/__iso_gate__`（本机站点进程）。
4. **请求映射与响应合成**：注入 fetch 把 `127.0.0.1:<port>/__iso_gate__/...` 映射到 `location.origin + pathname`（base 已含前缀，**不再重复加前缀**，这是修复过程中踩到的第二个真实缺陷）；受控 fetch 会用「响应 `res.url` 的 origin」比对 base，直接返回原生响应会被判 `REDIRECT_FORBIDDEN`，故返回同源合成 `Response`（`url=''`、`redirected=false`），字节仍来自本机 fixture。

> 诚实标注：第 4 条的合成 Response 使受控 fetch 的「响应最终 URL origin 比对」在 `--lan` 分支被跳过（`res.url` 为空即跳过，与任何构造型 Response 同）。生产模块代码未改，回环路径行为不变；该跳过**仅存在于测试宿主的注入 fetch**，不代表生产路径放宽。

## 3. 修复后实测（真实 Chromium，390×844 手机视口，局域网 origin）

`node tools/racing-lan-reachability-probe.mjs` → **13 PASS / 0 FAIL**（单次运行）

| 设备 | 隔离配置 | 生产后端请求 | join |
|---|---|---|---|
| 妈妈手机 `mom-phone-01` | 生效 | 0 | `SYNCED` (rev 3) |
| 外婆手机 `grandma-phone-01` | 生效 | 0 | `SYNCED` (rev 5) |
| iPad `ipad-tablet-01` | 生效 | 0 | `SYNCED` (rev 7) |

- 观测口径：生产请求数由 Playwright 路由层统计（命中 `*.tcloudbase.com` 一律 abort 并计数），**不发任何字节到生产**。
- 页面最终停在真实游戏启动页（截图 `lan-iso-device-*.png`），左上角会话倒计时 `30:00` = fixture `remaining_seconds=1800`，不再是 `gate.html` 闸门页。
- 唯一外网尝试是页面自带的 Google Fonts 样式表（真实 `docs/index.html` 原有资源，非后端），已单列不计入生产请求。

## 4. 回归

- `node tools/racing-owner-acceptance.mjs --check` → **22 PASS / 0 FAIL**（含 5 个生产文件 git blob 指纹 5/5 一致）。
- 回环三设备 `--run` → **17/17 PASS**（余额 5000→5030→3530→3580、旧档 9999 拦截、网关重启幂等、同 id 改 payload 永久拒绝、断网队列、零生产外网）。
- `node --test isolation/*.mjs` → **84/84 PASS**（首轮 82/84 两项为沙箱 safe-delete shim 在并行负载下抛错，单独复跑 2/2 通过，整包复跑 84/84）。

## 5. 仍未验证 / 边界

- **真机 Safari / PWA 未验**（本机无真机）：`--lan` 的可达性还取决于 Windows 防火墙放行该端口与手机同一 Wi-Fi，这些属使用者环境。
- 未做公网部署；`--lan` 仅本机自开。
- 本机 IP 为动态分配，每次 `--serve --lan` 会打印当次 URL，端口随机。
