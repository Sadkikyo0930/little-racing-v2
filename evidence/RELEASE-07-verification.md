# RELEASE-07 正式发布前验证记录

- 主管指令：ai-growth-office Issue29 评论 `7307120326`（SUPERVISOR RELEASE ORDER WB-REAL-001-RELEASE-07）
- 正式基线：`320d97d74cc9f6c9fce1be123be3eb9bc791d9b9`（main，回读未变）
- 候选基线：`279dc0a2a0f1f40296bfa35ce6f02f8aadb243fa`
- 范围：只把两车资产、正式车库注册/购买逻辑、C 尾焰组件与必要镜头增量移植到 `docs/`；隔离试玩、模拟金币/闸门/存档、实验室、dist 与 preview runtime 均未进入正式站点。

## 回归结果（实际执行）

| 检查 | 命令 / 方法 | 结果 |
| --- | --- | --- |
| 正式哈希清单与启动顺序 | `node --preserve-symlinks-main --preserve-symlinks tools/verify-cam3.mjs` | PASS：191 个 SHA256、启动顺序、31 条语音、两车与生日 GLB |
| 两车购买/解锁/碎片兼容/存档恢复 | `node --preserve-symlinks-main --preserve-symlinks tests/rigged-karts-contract.mjs` | PASS：余额不足/重复购买/刷新恢复/装备/8 轮关节/4 张内嵌图 |
| 家庭存档与离线保护 | `node --preserve-symlinks-main --preserve-symlinks tools/test-family-sync.mjs` | PASS：零真实云调用 |
| 学习闸门家长入口 | `node --preserve-symlinks-main --preserve-symlinks tools/check-parent-entry.mjs` | PASS：fail-closed、凭据不落地、session-binding |
| JS 语法 | `node --check` 三个变更 JS/MJS | PASS |
| 正式浏览器启动 | 本地回环 127.0.0.1:8795 + Chromium 手机视口 844×390 | 页面正常进入学习闸门 `gate.html?r5=NO_DEVICE`；零 pageerror、零生产写入请求；唯一 404 为既有 favicon.ico |
| C 尾焰真实 WebGL | Chromium + swiftshader 渲染 c-flame.mjs | 零 shader 编译错误、glError=0；参数 length=1/width=2/intensity=1.8；暖金车身主色 `[1,.30,.02]`；57,600 像素中近白像素 2、暖色像素 162，无白色光柱 |
| 两车正式挂载与镜头 | Chromium 加载两车 GLB 并调用 `createRiggedKart` | 两车各 4 轮关节、C 尾焰 `mounted=true`、legacy flames=0；虎车 cam 7.0/4.2、camShort 7.5/4.35；怪兽车 7.6/3.9、8.2/4.25；lookAhead 未改 |

## 如实标注

- 正式游戏完整驾驶需真实家庭学习闸门与生产凭证；本次未使用真实家庭凭证、未写生产数据库/存档，故未做生产环境下的完整比赛实机。
- 真实 iPhone/Safari 实机未测；浏览器证据为 Chromium 手机视口 + swiftshader 软件渲染。
- 正式资源的公网回读与 Pages 部署状态以 Issue29 发布回报为准。
