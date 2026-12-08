# REVIEW-I 阶段证据 — 赛车 P0-1 权威裁定索引 + 冰川 P1 真实浏览器证据

工单：Issue30；指令评论 ID：7483217015（SUPERVISOR REVIEW-I）；领取回执：7501719360。
安全边界：仅隔离候选，未合并 main、未部署、未写生产存档/金币/权威 ledger。

## P0-1 赛车：`stableAdjudications` 从"只写不读"改为权威裁定索引 + 重启恢复

根因：既有 `stableAdjudications` 只在冲突/重复购买时 push 留痕，入口从不查询它；
被拒事件（同 id 改 payload / 改 kind / 同车重复购买改 kind）之后可再次入账，拒绝不具权威性。

修复（docs/r5/isolated-shared-gateway.mjs）：
- 新增 `adjudications` 权威索引：所有终态分支（INVALID_EVENT_ID / INVALID_KIND / INVALID_DELTA /
  BALANCE_WOULD_GO_NEGATIVE / BIRTHDAY_VEHICLE_DENIED / UNKNOWN_VEHICLE / VEHICLE_NOT_PURCHASABLE /
  PURCHASE_PRICE_MISMATCH / VEHICLE_ALREADY_OWNED / EVENT_CONFLICT）统一先 settle 再返回，
  event_id 一旦被终态裁定即永久拒绝，后续任意改 payload/kind/delta/vehicle 均不再入账。
- 精确区分 `EVENT_CONFLICT`（已入账同 id 改指纹）与 `ID_PERMANENT_REJECT`（先前终态拒绝）。
- 新增 `exportState()` / `importState()` 支持隔离进程重启后恢复权威裁定、余额、权益与账本；
  导入后已裁定 id 依旧永久拒绝。

可复跑命令（工作目录为该候选工作树）：
```
node --test isolation/test-reviewi-racing.mjs                       # 5/5 PASS
node --test isolation/test-reviewh-racing.mjs isolation/test-reviewg-racing.mjs isolation/test-reviewf-p0-1-safe.mjs  # 20/20 PASS
```
失败反例（本轮真实执行）：I1 同 id 改 payload → `ID_PERMANENT_REJECT`、余额零变化；
I2 同车重复购买改 kind → `VEHICLE_ALREADY_OWNED`、无二次入账；
I3 重启恢复后同一 id 再提交 → 仍拒绝；I4 合法新 id 正常入账（不误拒）；
I5 生产 origin 目标端点请求数零。反例若删掉 settle 步骤立即失败，证明测试有效。
既有 3 个失败测试（test-rework03/04-entry-multidevice、test-rework09-official-gate）
在干净基线 r19 上同样失败，且不 import 本模块 → 非本轮回归。

## P1 冰川：真实浏览器 WebGL2 渲染证据（此前各轮为 null，本轮首次取得）

本机已存在浏览器与 Playwright（此前 `command -v` 与浅层路径检查漏检，本轮穷举发现）：
- Chromium：`C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe`
- Playwright：`C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/node_modules/playwright`
- 未安装任何软件；仅 127.0.0.1 本地隔离服务，无公网部署。

可复跑命令：
```
node tools/ice-visual-acceptance.mjs check          # 静态契约 11/11 PASS
node tools/ice-browser-evidence.mjs                 # 真实浏览器采集，写 evidence/
```

实测结果（evidence/ice-browser-evidence.json）：
- WebGL 上下文：`webgl2`，`WebGL 2.0 (OpenGL ES 3.0 Chromium)`，canvas 390×844（dpr 分档 low）。
- 真实渲染：截图 `ice-canyon-low-01.png`（191,223 B），可见冰壁/积雪峡谷/飘雪与 HUD，
  非空白画布；`draw=8`、`triangles=62064`、HUD 显示 `9 FPS`（**headless SwiftShader 软件渲染，
  不代表真机 GPU 性能**，真机性能仍 null）。
- 交互链路：拖拽后画面字节变化 = true；滚轮缩放后画面字节变化 = true；pageerror = 0。
  证明视角平移/缩放真实生效、可通行观察小段场景；视频 `ice-canyon-low.webm` 可获取。
- 隔离边界：`isolated=true, deployed=false, productionDataTouched=false`，页面无 fetch/localStorage。
- 本轮仅小段渲染，未扩图、未接正式赛道/金币/存档，未复制原作者社会车辆机制。

限制：手机真机（妈妈手机/外婆手机/iPad Safari/PWA）实机性能、视觉通过判定仍 null；
主管/老板视觉验收前不扩图。FPS 数值仅供 headless 相对参考，不得当成真机结论。
