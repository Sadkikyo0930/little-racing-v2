# RESUME-09-D / P0-1 — 强制 redirect:error + 正式游戏 HTML 启动生命周期接入（隔离候选）

主管指令：SUPERVISOR REVIEW RESUME-09-D（评论 7380709025，2026-12-03T13:59:23Z）
基线：RESUME-09-C 候选 `2b0ef26f47551e85a1a57dcf94d435dc8bf87e1a`（分支 work/ago-wb-real-002-resume09c-p0-1-20261203）。
本轮最小增量候选，**未合并 main、未部署、未写生产存档/金币/碎片/权威 ledger、未扩权付费、未碰 Issue26**。

## D-1 发请求前强制 redirect:'error'，调用方不可覆盖
- `docs/r5/official-sync-gate.mjs::createControlledFetch.wrappedFetch`：在调用 `fetchImpl` 前构造
  `forcedInit = {...init, redirect:'error'}`；无论调用方传 `follow`/`manual`/不传，实际发出的 init.redirect 恒为 `error`。
  使用对象展开副本，不突变调用方 init 对象。返回值新增 `forcedRedirect:'error'` 供调用方/测试读取。
- fetch 层因 `redirect:'error'` 拒绝 3xx 时（Node undici 报 `fetch failed`，浏览器报 TypeError），
  统一包装为 `REDIRECT_FORBIDDEN_FETCH_ERROR`，保留原错误文本，便于审计；响应侧原有的
  `res.redirected`/3xx/跨源检查全部保留，双保险 fail-closed。
- 证据：`isolation/test-rework09d-startup-lifecycle.mjs` R9D-1（4 次调用 init.redirect 全部 error、调用方对象未被突变）。

## D-2 本地双端点验证「目标端零请求」
- R9D-2 用 Node `http` 在 127.0.0.1 上起两个真实端点：A 返回 `302 Location: B/r5/landing`，B 计数。
  `fetchImpl` 为真实 Node `fetch`（不是假实现），受控 fetch 强制 `redirect:'error'` 后：
  源端点 A 收到 1 次请求，**目标端点 B 收到 0 次请求**，302 被 `REDIRECT_FORBIDDEN` 拒绝。
- 全程仅 127.0.0.1 本机回环，无外网请求。

## D-3 真实正式入口 HTML/启动生命周期接入（不是仅预览模块）
- `docs/index.html` 的唯一 module loader 在 `ready` 后、隔离标志 `__R5_ISOLATION_ACTIVE__===true` 时：
  动态 import `./r5/official-entry-isolated.mjs` 并调用 `bootOfficialStartup()`；成功才加载真实游戏 bundle
  `./assets/index-Cam3Integrated.js`；非隔离环境维持原有 `prepareFamilyPreview()` 路径不变。
- `docs/r5/official-entry-isolated.mjs::bootOfficialStartup(opts)`：
  - 非隔离环境一律 `NOT_ISOLATED` 拒绝（R9D-7）；
  - base / fetchImpl / storage / deviceToken 必须由隔离宿主显式注入，缺一 `ISOLATED_DEPS_REQUIRED`；
  - 真实 `bootOfficialEntryIsolated` → `connectControlledSync` → 真实 `createSyncController`，
    受控 fetch 注入 controller 的每次 HTTP；
  - 启动生命周期先 `join()`（旧档未家长确认 → `LOCAL_SAVE_REVIEW_REQUIRED`，**不启动游戏**），
    恢复后再 `sync()`；安装 `online`/`pagehide` 钩子。
- 证据：R9D-3 读真实 `docs/index.html` 静态契约；R9D-4/5/6 经真实启动生命周期验证旧档备份恢复、
  金币幂等、三设备冲突；R9D-7 证明正式入口行为不变。

## 实测结果（Node v22.22.2）
- `isolation/test-rework09d-startup-lifecycle.mjs`：**7/7 PASS**（含本地双端点零请求）。
- 基线回归：`test-rework09-official-gate.mjs` **10/10 PASS**；`test-rework09c-official-entry.mjs` **9/9 PASS**。
- 真实浏览器 DOM 点击流 / 真机三设备并发：**null**（本机无浏览器自动化与真机，未安装软件、未扩权）。

## 迁移 / 回滚（保持 09-C 方案，本轮不执行）
- 迁移仅在主管批准后的隔离环境：备份入口引用 → 改调用 `bootOfficialStartup({注入隔离 base/fetch/storage/device})`
  → 先 `join({confirmReplace:false})` 验证旧档保护 → 家长确认后恢复 → 跑一轮 sync 核验金币=云端权威值。
- 回滚：入口恢复 `prepareFamilyPreview()` 引用；清空 `lrv2.sync.journal.v1`；旧档备份键
  `lrv2.garage.backup.cloud-restore.*` 从不上传，可逐键写回。
- 本轮不部署、不触正式家庭与网关、不改 main。

## 无法获取（如实 null）
- 正式生产网关联调 / 真机 Safari/PWA：null（安全边界禁止触生产）。
- 浏览器端到端截图/录屏：null（无工具，未安装）。
