# 老板视频转 MP4（REVIEW-P ADDENDUM 7539374675 / 7541235199 执行记录）

**性质**：格式转换交付，非重录、非重新研发。画面/时长与原片一致（SSIM 实测），原 WebM 保留。

## 工具来源与校验（不装 C 盘、不改 PATH/注册表、不请求管理员权限、不付费）

- 渠道：**BtbN/FFmpeg-Builds**（ffmpeg.org 官方下载页列出的 Windows 构建渠道之一）GitHub Releases，`tag=latest`，发布时间 2026-12-08T13:58:31Z。
- 资产：`ffmpeg-n9.1-latest-win64-gpl-shared-9.1.zip`（92,160,707 B，GPL 构建，含 libx264）。
- 校验：同源发布页 `checksums.sha256` 中的期望值
  `4120911fdfd7c924e83fb4a82e355365a707f706be72d0e8f64ed767a73db740`，
  实际下载 `sha256sum` **逐字符一致**。
- 落盘：解压到 `E:/塔防/tools/ffmpeg`（`bin/ffmpeg.exe`、`bin/ffprobe.exe` + 同目录 DLL），
  `ffmpeg version n9.1-15-gf808c539ae-20261208`，`--enable-libx264` 已确认。
- 下载压缩包验证完毕后**已删除**，仅保留便携工具供复用。

> 说明：先用 gyan.dev 的 `ffmpeg-release-essentials.zip`，实测 **16 KB/s**（约需 1.5 小时），
> 改走 GitHub Releases 后 25s 完成 87.8MB。两者都是 ffmpeg.org 列出的渠道，最终用 BtbN。

## 转换命令（与指令原文一致）

```bash
ffmpeg -y -i REVIEWN-ICE-mobile-drive.webm \
       -c:v libx264 -pix_fmt yuv420p -movflags +faststart \
       REVIEWN-ICE-mobile-drive.mp4
```

原片无音轨（`ffprobe` 只有 1 条 video 流），故未加 `-c:a`。

## 结果比对

| 项 | 原片 WebM | 输出 MP4 |
|---|---|---|
| 容器/编码 | matroska / **vp8** | mp4 / **h264 (High)** |
| 分辨率 | 390×844 | 390×844 |
| 像素格式 | yuv420p | yuv420p |
| 帧率 | 25/1 | 25/1 |
| 帧数 | 240 | 240 |
| 时长 | 9.600000 s | 9.600000 s |
| 体积 | 668,868 B | 185,158 B |

- **全片解码验证**：`ffmpeg -v error -i out.mp4 -f null -` 退出码 0，**零错误零警告**。
- **画面一致性**：`ssim` 滤镜（原片 vs MP4）**All: 0.995745**（Y 0.995944 / U 0.995519 / V 0.995178）→ 转码无损观感差异，非重录。
- **faststart**：`moov` 位于偏移 36，`mdat` 位于 3733 → `moov` 在前，可边下边播。

## 兼容性

H.264 High@yuv420p + faststart 是 iPhone Safari / 相册 / 微信 的通用组合，无需装任何播放器。

## 文件

- 新增：`evidence/REVIEWN-ICE-mobile-drive.mp4`（185,158 B）
- 保留：`evidence/REVIEWN-ICE-mobile-drive.webm`（668,868 B，sha256 `55c11c9776a4e910c8099522beaebcf45e828b875121c1a7dc426bb0e4fae901`）
