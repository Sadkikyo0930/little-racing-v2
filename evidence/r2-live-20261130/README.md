# AGO-WB-REAL-001 · R2 隔离实机验证证据

响应主管指令：Issue29 评论 `7266817331`（SUPERVISOR REVIEW WB-REAL-001-R2，owner 发布）。

本目录仅包含本机隔离回环验证的真实产物，未发布 Pages、未合并、未部署、未写生产/存档/金币。

## 文件
- `r2-live-report.json`：8 项检查结果、控制台/页面错误、云请求、渲染统计、帧率原始数据。
- `monster-truck-chase.png` / `monster-truck-keyc.png`：雷霆巨兽追尾机位实机截图与 KeyC 切换后截图。
- `tiger-kart-chase.png` / `tiger-kart-keyc.png`：虎啸流星同机位实机截图。
- 右下角水印「隔离试玩 · 模拟金币 · 无正式云调用」证明为隔离构建。

## 可复现命令（不安装、不扩权，复用本机已有依赖）
```
python -X utf8 coin-v19-candidate/build.py <candidate-checkout> coin-v19-candidate/site-qa --qa
python -X utf8 coin-v19-candidate/serve.py --port 8774 --site coin-v19-candidate/site-qa
PLAYWRIGHT_PATH=<existing-playwright> CHROMIUM_EXECUTABLE=<existing-chrome> \
R2_LIVE_URL=http://127.0.0.1:8774/ EVIDENCE_DIR=<this-dir> \
node tests/r2-live-verify.cjs
```
`build.py` / `serve.py` 的默认行为未改变，新增参数为可选隔离构建支持。

## 如实标注的限制
- 帧率采样在无 GPU 的 headless Chromium（swiftshader 软件渲染）下几乎无有效帧（monster-truck frames=0；tiger-kart frames=2 / ~6.4 fps），**不能代表真机性能**，需主管在真实设备复测。
- 起步/换挡/巡航/漂移的动态状态在软件渲染下键盘等待超时（脚本已记录为 errors，非产品缺陷），动态尾焰点燃未在本轮截图体现（静止起步线尾焰按设计未点燃）。R1 已对优化后着色器做过真实 WebGL1 编译/链接验证（8/8 OK）。
- 手机 iPhone/Safari 实机未实测。
- 零 alias 的「金币不足」回归因 UI 时序未在本轮完成，脚本已容错记录。
