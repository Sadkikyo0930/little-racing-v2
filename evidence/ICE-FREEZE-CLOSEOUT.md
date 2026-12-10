# 冰雪大冒险 A 区 · 冻结候选说明（SUPERVISOR-CLOSEOUT-20261210）

**状态**：A 区 248.46 m **冻结为可试玩候选**，等老板视觉/操控验收。未获视觉批准前不扩建 B/C/D。

- 版本：`ICE-V1 A 区 v0.2.0`，候选提交 `dfecbd43ddc1c9cacfe5e2e85b652ccad61b1f27`（父 `e7db206b`）
- 冻结清单：`docs/ice-v1/FROZEN-A-ZONE.json`（赛道长度、驾驶模型、已知限制）
- 试玩入口：`node tools/ice-v1-owner-entry.mjs --serve --lan`
  - 打印 `http://<本机IP>:<port>/docs/ice-v1/index.html`，手机同一 Wi-Fi 可直接打开
  - 必须从仓库根提供服务：`docs/ice-v1/index.html` 的 importmap 指向 `../assets/vendor/three.module.js`
- 证据媒体（同一入口的 `/media/` 列表可直接点开）：
  - `evidence/ICEV1v2-manual-drive.mp4` — 正常材质 + 真实键位连续驾驶 30 s
  - `evidence/ICEV1v2-crash-recovery.mp4` — 三处撞击 → 抬键脱离 → 继续行驶
  - `evidence/icev1v2-shots/ICEV1v2-{entrance,curve,arch,canyon}.jpg`
  - `evidence/icev1v2-crash-shots/ICEV1v2-crash-{impact,recovered}.jpg`
  - `evidence/ICEV1-freeze-smoke.png` — **本轮**冻结产物实机渲染（390×844，25 km/h）

## 本轮冒烟（`tools/ice-v1-freeze-smoke.mjs`，5/5）

| 项 | 结果 |
|---|---|
| 世界构建 `ready=true`，`trackLength=248.5` | PASS |
| 画布 390×844（backing store 与视口一致，非 300×150） | PASS |
| 截图非空白 257 KB | PASS |
| 真实键盘 `w` 经**页面自身 rAF 循环**前进 5.17 m（`s` 8→13.17，v 7.09 m/s） | PASS |
| 无页面错误、非本机请求全部 abort | PASS |

## 已知限制（如实）

1. 本机 SwiftShader 软渲染（截图 5 FPS），**不代表手机 GPU 帧率**；真机未测（无权安装 WebKit，未扩权）。
2. 冰湖平面反射、SSAO 未实现；冰壁为中微尺度生长纹 + 层理，非写实冰川。
3. 证据视频为离线逐帧渲染（`captureStream` 实时仅 3–6 FPS），非录制真机。
4. 驾驶证据为脚本按键时间线（真实 CDP 键位、经页面自身物理），**非真人试玩**；真人试玩 = null。
5. 未做任何部署、未写正式存档、未改 main。
