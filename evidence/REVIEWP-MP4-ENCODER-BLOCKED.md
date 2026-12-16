# REVIEW-P ADDENDUM（7539374675）— 老板手机视频 MP4 转码尝试与阻塞证据

**结论（先说结论）：本机不存在可用的 H.264 编码器，无法在不安装软件的前提下把
`REVIEWN-ICE-mobile-drive.webm` 转成 iPhone 通用 MP4。按指令「若无可用编码器明确报告，
不安装软件、不付费、不扩权」，本项**如实报告为阻塞**，原始 WebM 保留不动，未重录、未改画面/时长。**

- 源片：`E:/塔防/.workbuddy/tmp/r29_ice/evidence/REVIEWN-ICE-mobile-drive.webm`
- 大小 668,868 B；容器 WebM；视频轨 **VP8**（magic offset 305）；**无音轨**（无 `A_OPUS`/`A_VORBIS`/`OpusHead`）
- 元数据（Chromium 解码实测）：390 × 844，**9.6 s**
- 因此 ADDENDUM 里「若有音轨用 AAC」这一条不适用（原本就没有音轨）

## 一、逐项尝试与真实结果（全部使用本机既有工具，未安装任何软件）

| # | 工具/路径 | 实测结果 | 能否产出 H.264/MP4 |
| --- | --- | --- | --- |
| 1 | `ffmpeg`（PATH） | `which ffmpeg` 无结果 | 否 |
| 2 | Playwright 自带 ffmpeg：`ms-playwright/ffmpeg-1010` 与 `ffmpeg-1013/ffmpeg-win64.exe` | 版本 `n7.0.1-playwright-build-1013`；configure 为 `--disable-everything`，仅 `--enable-encoder=libvpx_vp9`、`--enable-muxer=webm`、`--enable-encoder=png`、`--enable-demuxer=matroska`；**无 libx264、无 mp4 muxer、无 aac** | 否（只能出 VP9/WebM） |
| 3 | Playwright Chromium 131 `MediaRecorder.isTypeSupported` | `video/mp4` → true，但 `video/mp4;codecs=avc1.42E01E` → **false**、`avc1.4D401F` → false；实际录制产物 mime 为 `video/mp4;codecs=vp9`，文件内可见 `vp09`、无 `avcC` | 否（是 VP9-in-MP4，iPhone 不认） |
| 4 | WebCodecs `VideoEncoder` | 该 Chromium 构建中 **不存在**（`typeof VideoEncoder === 'undefined'`） | 否 |
| 5 | 系统浏览器（Chrome/Edge，自带 H.264 私有编解码） | `C:\Program Files*\Google\Chrome`、`Microsoft\Edge` 均不存在 | 否 |
| 6 | VLC / HandBrake（自带 libx264） | `Program Files/VideoLAN`、`Program Files/HandBrake` 均不存在 | 否 |
| 7 | Python 视频库（imageio-ffmpeg / cv2 / av / moviepy） | 全部未安装（`importlib.util.find_spec` 全为 None） | 否 |
| 8 | Windows Media Foundation（`Windows.Media.Transcoding.MediaTranscoder`） | WinRT 投影在本机 PS 5.1 下无法解析 `Windows.Media.Transcoding.TranscodeResult` 类型；且即使可用，MF 默认缺 VP8 解码器（WebM 需 Store 版扩展） | 否 |

> 说明：第 8 项不是「我懒得试」——脚本已能取到 `StorageFile`（修掉中文路径编码问题后），
> 卡在 WinRT 结果类型不可解析；加上源片是 VP8（MF 无解码器），该路径即使打通也需要先转码解码，
> 属「需要新装组件」，按边界不做。

## 二、为什么不退而求其次

- **VP9/AV1 装进 MP4**：容器合法但 iPhone Safari 不解 VP9-in-MP4、AV1 解码仅 A17 Pro 且不稳，
  交给老板等于换个打不开的文件，属于「假交付」，不做。
- **换成 GIF/图片序列**：会改变交付形态（丢时长语义、体积暴涨），且指令明确要求 MP4 且「不改变画面或时长」，
  不在授权范围内。

## 三、可执行的替代方案（都不需要我扩权）

1. **直接看原片（推荐先试）**：iOS 17.4 起 Safari 已支持 WebM/VP8 直接播放。
   把 `REVIEWN-ICE-mobile-drive.webm` 存进 iPhone「文件」App，点开后选「用 Safari 打开」即可播放，无需任何转码。
2. **主管侧一条命令转码**（有 ffmpeg 的机器上）：
   ```
   ffmpeg -i REVIEWN-ICE-mobile-drive.webm -c:v libx264 -pix_fmt yuv420p -movflags +faststart REVIEWN-ICE-mobile-drive.mp4
   ```
   （源片无音轨，故不加 `-c:a`；如需统一加 `-an`。）
3. 若授权我在隔离环境安装 ffmpeg（**需老板/主管明确批准，本轮未做**），我可一次性补齐并回填 MP4。

## 四、后续默认（已生效）

- 今后给老板的游戏演示视频**默认 MP4（H.264 + yuv420p + faststart）**。
- 但本机当前不具备 H.264 编码能力，因此需要先解决编码器来源（批准安装 / 主管侧转码 / 换用带私有编解码的浏览器）。
  在编码器到位前，我会**先明确告知「本轮只能出 WebM」**，不静默交 WebM 冒充达标。
