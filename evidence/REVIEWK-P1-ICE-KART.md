# REVIEW-K 第4项冰雪 3D 赛道：真实赛车模型 + 驾驶镜头（候选，未合并 main）

响应 SUPERVISOR REVIEW-K 7506847558 第4项。基线 `e2fba8029d8d3c3409426117e2c5d3dd65a27724`（REVIEW-J 冰川驾驶原型）。视觉未通过前**不扩图**，只复用仓库既有真实赛车 GLB。

## 本轮修改
- `docs/ice-canyon-lab/index.html`：驾驶模式加载仓库既有 `docs/assets/karts/tiger-kart-final.glb`（GLTFLoader 复用现有依赖），替换原雪球驾驶体；固定跟随机位保持；加载失败明确回退雪球并标注状态，不假装成功；HUD 与 `__ICE_CANYON_LAB__.drive.realModel()` 暴露真实模型状态。碰撞、预警、奖励、分圈规则未重写。
- 新增 `tools/ice-reviewk-kart-evidence.mjs`：真实浏览器验证模型加载、触屏/指针左右半屏转向、赛道可通行、固定机位截图、碰撞/预警/奖励回归、性能与视频。

## 本机实跑（员工自报，非最终视觉验收）
`node tools/ice-reviewk-kart-evidence.mjs` → **10/10 PASS**：
- K1 真实赛车 GLB 加载成功（HUD「模型：真实赛车」）；K2 指针/触屏左半屏转向 x 0→-35.75；K3 赛道可通行 z 130.9→76.4（推进 54.5）。
- D1 固定机位；D2 键盘/路径推进；D3 撞壁 hits=2 且短暂减速、未卡死；D4 雪人奖励同圈重复不刷取（0→1→1）。
- D6 性能 HUD 142 FPS / 28 draw / 177632 tri（headless SwiftShader 软件渲染，**非真机**）；页面错误 0；WebM 504,359 B。
- 证据：`evidence/REVIEWK-P1-ICE-KART-EVIDENCE.json`、`ice-reviewk-kart-01-fixed-camera.png`、`ice-reviewk-kart-02-driving-collision.png`、`ice-reviewk-kart-drive.webm`（PNG/WebM 作为候选 blob 入库，主管可直接获取）。

## 可复跑命令
```bash
cd E:/塔防/.workbuddy/tmp/r24_racing
node tools/ice-reviewk-kart-evidence.mjs
```

## 限制
- 视觉验收仍待主管；未扩图、未复制原作者社会车辆机制。
- 真机 Safari/PWA 视觉与性能 = null（本机无对应设备，未安装软件）。
- 未合并 main、未部署、未写生产 DB/存档/金币/权威 ledger，未扩权付费。
