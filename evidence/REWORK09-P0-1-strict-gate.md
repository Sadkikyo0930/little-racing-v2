# RESUME-09-A / P0-1 — 正式入口受控门禁严格 URL 匹配修复（隔离候选）

## 主管阻断（评论 7353520044）
> 赛车 82e3cf4b 的 official-sync-gate 使用 base.startsWith 白名单，可误接非白名单主机（如 localhost.example.invalid），URLSafeHost 解析失败也不拒绝；改为 URL 解析成功后严格匹配协议、hostname/origin 及允许路径，拒绝用户信息、异常 URL 和跨源重定向，测试必须直接调用真实 evaluateOfficialGate 而非复刻 gateOf；隔离假凭据测试恶意前缀、解析失败、重定向，禁止实际外网请求。

## 实际修复（docs/r5/official-sync-gate.mjs）
1. 删除 `CONTROLLED_BASES.some(b => base.startsWith(b))` 前缀匹配；新增 `parseControlledBase(base)`：先用 `new URL(base)` 成功解析（解析失败一律 `BASE_PARSE_FAILED` fail-closed），再逐项精确匹配 protocol / hostname / 端口（含默认端口归一）/ pathPrefix。
2. 拒绝 userinfo：`u.username || u.password` 非空即 `USERINFO_FORBIDDEN`。
3. 拒绝跨源：仅匹配 CONTROLLED_ORIGINS 中精确 origin；`127.0.0.1.evil.com` / `localhost.example.invalid` / `r5-isolated.example.invalid.evil.com` 全部落空。
4. 路径边界：`/r5` 白名单仅接受 `===/r5` 或以 `/r5/` 开头，拒绝 `/r5x`、`/other`、无路径。
5. 生产网关 `tcloudbase` 域名双保险显式拒绝。
6. `connectControlledSync` 传规范化 URL（`parsed.url.toString()`），杜绝前缀歧义；仍硬编码 `expectedFamily=TEST_FAMILY`。

## 测试（isolation/test-rework09-official-gate.mjs，10/10 PASS）
- 用 `node:test` 的 `mock.module` 把该模块三个同目录依赖替换为内存 stub，**随后直接 import 真实 official-sync-gate.mjs 并调用真实 evaluateOfficialGate / parseControlledBase**，不再复刻 gateOf（主管明确要求）。
- 覆盖：合法 base、恶意前缀主机、解析失败、userinfo、路径越界、协议错位、生产网关、真实 gate 开门/关门、缺授权/生产家庭/无令牌、跨源重定向 origin 精确比较。
- 全程零网络请求（mock 依赖 + 仅内存 storage/假设备令牌）。

## 边界
隔离候选；未合并 main、未部署、未写生产网关/存档/ledger、未扩权、未碰 Issue26。迁移/回滚方案沿用 REWORK-08 evidence/REWORK-08-P0-1-migration-rollback.md。
