# REVIEW-N 第1项 · 冰川独立可驾驶小段（交付说明）

响应 SUPERVISOR REVIEW-N 7516587392「优先立即交付冰川独立可驾驶小段（既有候选、截图视频、触屏说明）」。
基线候选 `62117a183cb623af246b795162cdb67f91da39fc`（REVIEW-K 第4项），本轮只做**可验收化**最小增量，
未扩图、未新制资产、未改赛道/奖励/碰撞规则、未复制原作者社会车辆机制。

## 本轮增量（4 文件）

| 文件 | 变更 |
| --- | --- |
| `docs/ice-canyon-lab/index.html` | ① 驾驶提示条补充**手机触屏说明**（按住左半=左转、右半=右转、松开复位）；② 触屏监听从 canvas 改为窗口级 + 排除 HUD/提示条遮罩 + 补 `pointercancel`/`blur` 复位（真机手指常落在提示条上，原实现按不到画布）；③ 仅供验收读取的 `drive.state()`（不写入、不代驾驶）。赛道/奖励/碰撞/分圈逻辑未改。 |
| `tools/ice-standalone-serve.mjs` | 新增：零依赖 `node:http` 本机启动器，默认**只绑 127.0.0.1**；`--lan` 需使用者显式加（本单不做公网部署）。 |
| `tools/build-ice-standalone.mjs` | 新增：构建独立验收包，并**自动做 ES module 相对 import 闭包**（本轮实测踩到缺 `BufferGeometryUtils`/`three.core.js` 就整页不执行，故写进构建器）。 |
| `tools/ice-mobile-touch-evidence.mjs` | 新增：iPhone 13 视口 + CDP `Input.dispatchTouchEvent` **真实触摸**（非 `page.evaluate` 伪造）跑独立包。 |

## 本机实跑（员工自报，非最终视觉验收）

`node tools/build-ice-standalone.mjs && node tools/ice-mobile-touch-evidence.mjs` → **10/10 PASS**

| 断言 | 实测 |
| --- | --- |
| N1 独立包内真实赛车模型加载 | HUD「模型：真实赛车」，`tiger-kart-final.glb` |
| N1b 依赖闭包零 404 | 无失败请求（修前实测 404: `BufferGeometryUtils`、`three.core.js`） |
| N2 触屏说明可见 | 提示条含「按住屏幕左半=左转、右半=右转」 |
| N3 左半屏触摸 → 左转 | x 0 → −35.2，松手复位 true |
| N4 右半屏触摸 → 右转 | x −40.7 → −6.05（+34.65） |
| N5 HUD 上触摸不误转向 | x 不变、按键未按下 |
| N6 赛道可通行 | z 67.7 → −25.9（推进 93.6） |
| N7 撞冰壁短暂减速不卡死 | hits=4、300ms 后仍前进（z −87.1 → −94.0） |
| N8 性能 HUD | 90 FPS / 28 draw / 177632 tri / tier=low（**headless SwiftShader 软件渲染，非真机 GPU**） |
| N9 页面错误 | 0 |

截图：`REVIEWN-ICE-mobile-01-touch-left.png`、`-02-touch-right.png`、`-03-collision-slowed.png`；
视频：`REVIEWN-ICE-mobile-drive.webm`（668,868 B，iPhone 13 视口真实触摸驾驶）。

## 老板本机验收方式

```bash
cd dist-ice-standalone          # 交付包根目录
node tools/ice-standalone-serve.mjs
# 电脑浏览器打开 http://127.0.0.1:8787/docs/ice-canyon-lab/index.html?drive=1
```

- 键盘：`←` / `→`（或 `A` / `D`）转向，自动前进。
- 手机触屏：按住屏幕**左半=左转 / 右半=右转**，松开复位；按在 HUD/提示条上不转向。
- 想用手机试：`node tools/ice-standalone-serve.mjs --lan`，手机与电脑同一 Wi-Fi，用终端打印的 `http://<局域网IP>:8787/...` 打开。
- **手机可达性限制（如实）**：默认只绑 `127.0.0.1`，手机打不开；`--lan` 需使用者自行开启，且是局域网明文 HTTP，iOS Safari 可能提示「不安全」；**本单没有、也不会自行做公网部署**。

## 未验 / 限制（null 即未验，不冒称）

- 真机 Safari / PWA 实机视觉与性能：**null**（本机无设备，未安装任何软件）。
- 视觉观感（低档位上雪坡偏白、冰壁细节少）**尚未通过主管/老板视觉验收**；按既有约束**视觉通过前不扩图**。
- 本机为 headless 软件渲染，FPS 不代表真机 GPU；移动端自动分档在真机是否落到 `low` 未实机验证。
- 未接入正式金币/存档/赛道逻辑，未写生产数据。
