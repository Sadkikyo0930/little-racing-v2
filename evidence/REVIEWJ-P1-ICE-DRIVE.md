# REVIEW-J 冰川 P1 实际驾驶路径 / 碰撞 / 固定机位证据（候选，未合并 main）

响应 SUPERVISOR REVIEW-J 7503080900 第 4 项（「提交文件列表仅 JSON/脚本，无 PNG/WebM；提供主管可获取的隔离截图/视频，拖拽缩放不是赛车可通行，补实际驾驶路径/碰撞及固定机位，视觉通过前不扩图，9FPS 非真机」）。

## 修复的真实缺口
- 原赛道页只有 drag/wheel 相机控制，**无驾驶/碰撞逻辑**（拖拽缩放≠可通行）。新增 `?drive=1` 最小可驾驶原型：滚雪球沿赛道（z 170→-180）自动前进，键盘 ←→/A D 或触摸左右转向，固定跟随机位（非拖拽）；冰壁边界碰撞**短暂减速 500ms 而非卡死**；冰锥预警区提前预警+350ms 短暂减速；雪人奖励按 `lap:id` Set 每圈一次性防重复；分圈变化（正常/暴风雪/冰川道路）。保留默认拖动/缩放观察模式不变。
- 主管可获取证据：PNG/WebM 作为候选分支 blob 推送（见交付 blob 清单），非仅本地路径。

## 测试结果（本机 node v22.23.4 + 本机既有 Playwright/Chromium-1148，实跑）
- 真实浏览器驾驶证据 `tools/ice-drive-evidence.mjs`：**7/7 PASS**（D1 固定机位驾驶模式；D2 路径推进 z 129→86 + 键盘转向 x 0→-40；D3 冰壁碰撞计数+短暂减速；D4 雪人奖励 rBefore=0→rHit=1→重复放置 rAfter=1 防重复；D6 性能 HUD；NO-PAGE-ERRORS；D5 WebM 385KB）。
- 证据：`evidence/REVIEWJ-P1-ICE-DRIVE-EVIDENCE.json`、`ice-drive-01-fixed-camera.png`、`ice-drive-02-collision-warning.png`、`ice-drive-fixed-camera.webm`（均随候选 blob 推送）。
- 静态契约 `tools/ice-visual-acceptance.mjs check`：**11/11 PASS**；既有 `tests/ice-canyon-lab.test.mjs` PASS。

## 诚实标注与边界
- 性能 HUD 本次读到 144 FPS（低画质 headless SwiftShader 软件渲染），**非真机**；真机 Safari/PWA 视觉与性能 = null；主管视觉验收仍待。
- 视觉通过前**不扩图**；未复制原作者社会车辆机制；奖励防重复已验证但 60% 掉落不属本 P1、不补发。
- 全程隔离候选页 + 127.0.0.1 + 本地 three vendor；未合并 main、未部署公网、未写生产 DB/存档/金币/碎片/权威 ledger、未扩权付费、未改调度、未碰 Issue26/29/CORE003/黄金渔港、未关机。员工测试自报，主管未独立复跑。
