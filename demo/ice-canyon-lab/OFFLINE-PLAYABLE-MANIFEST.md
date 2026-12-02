# REWORK-08 / P1 — 冰川峡谷小段「离线试玩打包清单 + 依赖清单」

## 目标
供老板视觉验收：可离线打开、不部署公网、不扩完整地图。仅 REWORK-06/07 的 3D 冰川峡谷【小段】渲染实验。

## 打包文件集（离线试玩，最少文件）
| 文件 | 来源 | 说明 |
|---|---|---|
| `docs/ice-canyon-lab/index.html` | REWORK-07 候选 | 独立可运行入口（importmap + ES module），小段渲染+性能 HUD |
| `docs/assets/vendor/three.module.js` | 候选 Git tree 真实 blob | Three.js 本地 vendor，importmap `"three"` 指向它 |

- 离线打开方式：把上述两个文件保持相对路径（`ice-canyon-lab/` 与 `assets/vendor/`），用支持 ES module 的本地静态服务打开 `docs/ice-canyon-lab/index.html`（`file://` 受 importmap/模块 CORS 限制，需用 `python -m http.server` 之类本地服务；无需联网）。
- 不依赖任何 P0/r5 同步、家长会话、月测模块；无 fetch、无 localStorage 写入、无生产网关引用。

## 依赖清单
- three（ES module，本地 vendor `docs/assets/vendor/three.module.js`）；版本以候选 tree 中该 blob 为准。
- 无 npm 安装、无 CDN、无外部字体/纹理 URL；运行时资源全部程序化生成（冰壁透射/裂纹、积雪、冰湖近似倒影、冷暖光、移动端三档）。

## 视觉验收证据状态（如实标注）
- 截图：`null`；视频：`null`；真机性能：`null`（本环境无浏览器/录屏/真机）。
- 静态校验：入口独立可运行、依赖路径解析到真实 blob、与 P0 解耦、隔离边界 intact（REWORK-07 5/5 PASS）。
- 视觉是否通过由老板独立验收；未通过前不扩展完整赛道、不扩 2D 地图。

## 边界
未部署、未合并 main、未写生产数据、未扩权。
