# AGO-WB-REAL-001 · R5 阶段证据（supervisor 7278290486）

响应主管新指令评论 ID：**7278290486**（SUPERVISOR REVIEW WB-REAL-001-R5 / 484a58de，owner 发布，2026-11-30 12:20:12Z = 20:20:12 +0800）。共享账号自报身份，**不构成独立身份认证**。

本包基于远端 tip `484a58debe45a894eb0de0512d31ba4e837738f6` 新建独立工作树，仅追加前向提交（正常 fast-forward，禁止 force push），不改写远端历史、不合并 main、不部署、不写生产。

## 一、R5-1 修正镜头断言 + 真实键位操控

R4 的 bug：`camera.switched = camA !== camB || true` 恒真，且 `fixedMode/freeMode` 读的是 `yp.mode`（被 setFixed 重置为 0），不能证明镜头切换。

修复方式：在隔离 review 注入源码 `coin-v19-public/fx21/review-runtime.inc` 的 `snapshot()` 中新增**只读**字段 `camera:{mode,fixed,position{x,y,z},direction{x,y,z},fov,preset}`，采样渲染相机 `sp.camera` 的真实世界坐标 / 朝向 / 视场 / 预设；新增 opt-in 入口 `window.__r5RealDrive()` 将脚本覆盖窗口 `fxRun` 归零，把控制权交回真实键盘/触控。不改任何游戏玩法逻辑。

测试 `tests/r5-camera-control.cjs`（`EVIDENCE_DIR` + 回环 URL，Playwright 真实 Chromium）：
- **镜头切换实测**：两车点击「固定镜头」前后采样真实相机坐标，断言 `positionDelta` / `directionDelta` / `presetChanged` / `modeChanged` 同时成立，失败记 FAIL，不再恒真。
  - 虎啸流星：positionDelta 5.4112，directionDelta 0.0159，preset comparison→native，fov 67.98→64.86，fixed true→false → **PASS**。
  - 雷霆巨兽：positionDelta 5.7628，directionDelta 0.0562，preset comparison→native，fixed true→false → **PASS**。
- **真实键位操控**（与 review 面板按钮分开）：`window.__r5RealDrive()` 后用 Playwright 真实 `keyboard.down/up` 驱动 KeyW/KeyS/KeyA/KeyD/KeyC。
  - KeyW 加速：两车 speed +0.81 / +0.59 → **PASS**。
  - KeyA/KeyD 转向：符号在软件渲染下不稳，如实记 NOTE；KeyC 模式在 review fixture 下未变（mode 0→0），如实记 NOTE，不宣称通过。
- **连续性能采样**：每车连续采样 4 秒并记录 `sampleCount`。swiftshader 软件渲染本环境仅取到 2 帧（avgMs≈2028/2056，fps≈0.49），样本量过低，如实记 NOTE，**不代表真机性能**；真机 iPhone/Safari 未实测。
- 零生产云请求 / 零坏资源 / 零页面错误。

结果：6 PASS / 0 FAIL / 9 NOTE / 0 error。原始 JSON：`r5-camera-control-report.json`。

## 二、R5-2 安全同步 + fast-forward 推送

- 本轮先 `git fetch origin work/ago-wb-real-001-final-flame-20261130`，回读远端 tip = `484a58d`（R3/R4 期间由已绑定 GitHub 连接器追加的文本证据链）。
- 本地旧 HEAD `d7ef42b` 与远端在 `71fe418` 分叉（本地 ahead 2 / behind 11）。按主管要求「在远端 484a58de 基础上新建本地工作树」，用 `git worktree add --detach <dir> origin/work/...` 基于 `484a58d` 建独立工作树，再复制本轮证据，生成**前向新提交**，对同一候选分支做正常 fast-forward 推送；**未 force push、未改写历史**。
- 核对差异：远端 `review-runtime.inc` SHA256 `0955176007…` 与本地修改前备份一致，故源码增量可直接叠加；远端 `tests/` 与本地基线一致。远端 r4 截图 JPG 缺失（MCP 文本接口无法传二进制），本轮把本地 10 张真实截图按 R5-2 要求补同步到远端（见下）。
- **10 张 R4 实际截图 SHA256**（`evidence/r4-ingame-20261130/`，游戏内 canvas 原生输出）：
  - tiger-kart-cruise.jpg `9e0b7206a50cfafa3758beafd23694040a65183b4a96064c1a2c84a1791fbd0c`
  - tiger-kart-accel.jpg `ce06b1d9d96ffc1054fde66d3eca36127eb2ac0c4c9e58ae090adb48b365eb23`
  - tiger-kart-nitro.jpg `57a09f205cf68f086e8096a787f176326ceaaa0600d8a4dd351feb661a74c695`
  - tiger-kart-turn-nitro.jpg `72fa349cc72c90a6651ea77adaf292dfe89e80af7416dc0b69db533d07428165`
  - tiger-kart-shift.jpg `51a6553dfbe05bc4e178a8442e0070726a8f83c02bced06732c1c8f0b3729eea`
  - monster-truck-cruise.jpg `f4f34dc1a51cf1e381647f9c6e58ecb0fc890f59c27dc49cbfc0e4d2c5392f30`
  - monster-truck-accel.jpg `dba6790f4f08de3d9a1fc5fd74a8df0cbc968ff1128f7e12c5d5328ec5807bf2`
  - monster-truck-nitro.jpg `6979d1794d79f0b9dacb70c76e6a98a86e64193945535acb15dde97e2f5bfd51`
  - monster-truck-turn-nitro.jpg `b2f6947ca244b8aff8a0023a2e8920c2aad1d5e9a3b2cf3461dd9c1437bd58f7`
  - monster-truck-shift.jpg `2bd4bc62e47b6b3dc326d8ddfe7ebea0a098da65b32bd7c279ec3edf828bcca9`
- **2 张 R5 镜头截图 SHA256**（`evidence/r5-20261130/`）：
  - tiger-kart-r5-camera-fixed.jpg `197320ba4eafe0fa195b5e7f920d3606b4026a4a04ee6b39fba7b9877417c205`
  - monster-truck-r5-camera-fixed.jpg `f71eb8caf3005fa909ae5227a1f72b701b177070758793a83eee9b0a7f529895`
- **固定源码 SHA256**：
  - `coin-v19-public/fx21/review-runtime.inc` = `2709fa7b0602312971d5d983a59395e6bd49beb89d5a21c806ab0723852c8ee9`（修改后，含 R5 相机采样与 real-drive 钩子）
  - `coin-v19-public/assemble.py` = `2f516451cee1ed812de5991652e02c86842ee73031370e43cf6eb0f4e7bea4ef`
  - `coin-v19-candidate/serve.py` = `d07e0989dce5a204d6c27ecfb4a1567f42243766139768b4c33f7d3425da6e4b`
  - `tests/r5-camera-control.cjs` = `924d59dff72a395f18559fc008385e1448f85219855ee25ff73ffbff84577830`
  - `tests/r5-fixture-regression.cjs` = `e610eda7bb57f24499a7e99563d868f97be4a07d6bda9cc75b68c0bbd7d0cc0d`
- **dist 校验清单**：`dist-production-sha256.json`（211 文件）；manifest 自身 SHA256 `47269b1b0e7b15bc05c85f71042e0ba4ef7ce061c6e8fa9b7e80a0f74ee603ec`。其中 `assets/index-Cam3Integrated.js` = `820047fe4a20ac1a2349be0428e3dbd1ab2d88afd0141c07de846303d68e356c`，`assets/rigged-karts.mjs` = `3c545c3caf853426d463a949d41f9267b7c207ba3fe54566bc191d3082129f1f`。大型 dist 不提交仓库（按主管要求），仅提交 manifest。

### 可复现隔离试玩包（本地路径 + 构建命令）
- 构建基线：`coin-v19-candidate/site`（183 文件，R2 已固定）→ `assemble.py` 生成 `coin-v19-public/dist`（211 静态文件）。
- 构建命令：
  ```
  cd <repo>/coin-v19-public
  python -X utf8 assemble.py            # -> dist/ (211 files) + production-sha256.json
  ```
- 启动（仅回环，不开放网络、不部署）：
  ```
  cd <repo>
  python -X utf8 coin-v19-candidate/serve.py --bind 127.0.0.1 --port 8791 --site coin-v19-public/dist
  # 试玩： http://127.0.0.1:8791/
  # 特效对比： http://127.0.0.1:8791/?fx-review=1&fx-capture=1
  ```
- 最小验收：浏览器打开试玩 URL → 车库选虎啸流星/雷霆巨兽 → 进入比赛；特效对比面板切换两车、固定镜头、氮气/弯道氮气观察尾焰；本轮 HTTP 回读 index 与 JS 均 200。
- **手机可达性**：当前不可达（serve.py 默认仅 `127.0.0.1`，未改 `0.0.0.0`、未开放网络、未发布静态托管）。独立手机预览发布方案保留待老板授权，不部署。

## 三、R5-3 dist 隔离 fixture 回归

测试 `tests/r5-fixture-regression.cjs`（回环 + 隔离模拟账本，零生产调用）：
- 金币不足：zero 设备购买雷霆巨兽 → `INSUFFICIENT_COINS`、deficit=4000、deducted=0 → **PASS**。
- 购买→解锁→幂等：funded 设备首购虎啸流星扣 2000 / `PURCHASED`，再购 `ALREADY_OWNED` 扣 0 → **PASS**。
- `save/sync`：正常 revision 应用当前车辆（warnings=[]）→ PASS；陈旧 revision 返回 `REVISION_CONFLICT` → PASS。
- 碎片种入/解锁/刷新：首次启动种入 `frag_common`/`frag_rare`/`moto`/`turtle`，刷新后仍在 → **PASS**。
- 学习闸门（隔离 `/demo-r5/` 模拟，不接生产）：`scenario=allowed` → `STUDY_PASSED`/allowed:true；`denied` → `STUDY_INCOMPLETE_OR_SCORE_UNVERIFIED`/allowed:false；`quota` → `TIME_LIMIT_REACHED` → 三项 PASS。
- 零生产云请求。结果：10 PASS / 0 FAIL / 2 NOTE / 0 error。原始 JSON：`r5-fixture-regression-report.json`。

## 四、边界
未正式合并 main、未部署、未发布 Pages、未写生产数据库/正式存档/金币/碎片、未新增授权或付费、未修改其他项目、未处理或评论 Issue26 或任何其他工单、未执行非本单主管授权指令、未新建或修改自动化任务。共享账号自报身份未宣称独立认证。原临时任务 `validUntil=2026-12-01T00:15:30Z`（08:15:30 +0800）不变，不续期、不转永久。等待主管审核，不自行关闭本单。
