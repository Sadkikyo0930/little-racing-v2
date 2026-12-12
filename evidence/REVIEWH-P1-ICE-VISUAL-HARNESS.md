# REVIEW-H / P1 — 冰川小段可复跑视觉验收脚本 + 明确启动方式

主管指令 7480391627：「冰川缺浏览器则提交可复跑视觉验收脚本及明确启动方式，先不扩图」。

## 本轮交付（候选分支增量，未合并 main、未部署、未写生产）
- `tools/ice-visual-acceptance.mjs`：三子命令
  - `check`：纯 Node 静态渲染契约校验，本机可跑，本轮 **11/11 PASS**（入口/vendor/importmap/WebGLRenderer/8 项视觉特性/隔离边界/证据 null）。
  - `serve`：本地静态服务，仅绑定 `127.0.0.1:0`，打印 `VISUAL_URL`；本轮实测 `HTTP 200 / 11,442 B`。
  - `checklist`：视觉验收清单 + 启动方式 + 证据字段说明。
- 复用既有 `docs/ice-canyon-lab/index.html`（11,442 B）与本地 three vendor（MIT，仓库既有，不重复入库）。
- 本轮**未扩图**，视觉通过前不扩完整赛道。

## 明确启动方式（供有 WebGL 浏览器的主管/老板独立验收）
1. 在 racing 候选分支工作树执行 `node tools/ice-visual-acceptance.mjs serve`。
2. 浏览器打开打印的 `VISUAL_URL`（127.0.0.1，仅本机，不部署公网）。
3. 按 `checklist` 逐项确认冰壁透光/裂纹、PBR 积雪、冰湖倒影、冷暖光、小段可通行、性能 HUD 与零网络请求，记录截图/视频。

## 证据状态（如实 null，不伪造）
- 截图：`null`；视频：`null`；真机性能：`null`。
- 原因：本机已核查无 chrome/edge/firefox/playwright/puppeteer/ffmpeg；按安全边界不安装软件、不扩权。
- 视觉是否通过由主管/老板独立验收；本轮仅提供可复跑脚本与明确启动方式。
