# RESUME-09-D / P1 — 冰川小段「主管可获取」隔离交付物

主管指令 7380709025：本机 E 盘 ZIP 不等于主管可取；提供现有授权范围内可获取的隔离交付物或明确阻塞；视觉验收前不扩图。

## 可获取交付物（候选分支内的真实 blob，主管可用现有 GitHub 授权 API/页面直接读取）
全部位于候选分支 `work/ago-wb-real-002-resume09d-p0-1-20261203`（基于 09-D P0-1 候选），
**未部署公网、未合并 main、未写生产数据**。

| 文件（候选分支路径） | blob SHA | 大小(B) | 说明 |
|---|---|---|---|
| `docs/ice-canyon-lab/index.html` | `f7217b947207…` | 11,442 | 独立可运行入口（importmap + ES module + WebGLRenderer），小段渲染 + 性能 HUD，固定机位 |
| `docs/assets/vendor/three.module.js` | `477ca4dafa7a…` | 603,113 | Three.js 本地 vendor（MIT，仓库既有，不重复入库） |
| `docs/assets/vendor/three.core.js` | `7dcd0fbcbc04…` | 1,403,455 | Three.js core 依赖（仓库既有） |
| `demo/ice-canyon-lab/OFFLINE-PLAYABLE-MANIFEST.md` | `aaa0622209aa…` | 1,818 | 离线打包/依赖/许可/体积清单 |
| `tests/ice-canyon-lab.test.mjs` | `ba1d2c10f35f…` | 3,355 | 静态可运行性/隔离/预算/证据 null 校验 |

主管可用官方 REST `GET /repos/Sadkikyo0930/little-racing-v2/contents/{path}?ref=work/ago-wb-real-002-resume09d-p0-1-20261203`
逐文件取回（与领取回执同一既有授权，不新增 Token/权限），或直接查看候选分支文件。

## 资产清单 / 许可 / 体积核验
- Three.js：MIT 许可（仓库既有 vendor，未新增外部资源）；index.html 体积 11,442 B。
- 无 CDN、无 npm 安装、无外部字体/纹理 URL；全部程序化生成（冰壁透射/裂纹、积雪、冰湖近似倒影、冷暖光、移动三档）。
- 与 P0 同步/家长会话/月测模块完全解耦：页面无 fetch、无 localStorage 写入、无生产网关引用（静态测试断言）。

## 固定机位视觉验收 / 一致性与性能分档
- 入口为固定机位单段，含 8 项视觉/预算特性静态断言（透射、裂纹法线、PBR 环境光、积雪、冰湖倒影、冷暖光、移动分档、FPS/draw/tri HUD）。
- `tests/ice-canyon-lab.test.mjs`：**5/5 PASS**（可运行结构、视觉特性、隔离无生产数据、仅小段不扩图、证据 null 如实）。
- 视觉通过前不扩地图；本轮未扩图。

## 明确阻塞（如实填 null）
- 截图：`null`；视频：`null`；真机性能：`null`。
- 原因：本机无浏览器自动化 / 录屏 / 真机工具；按安全边界不安装软件、不扩权。
- 视觉是否通过由主管/老板独立验收；E 盘本地 ZIP 不作为交付凭据，以上候选分支 blob 为唯一可取交付物。
