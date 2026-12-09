#!/usr/bin/env node
/**
 * 冰川峡谷小段 · 独立验收包构建（AGO-WB-REAL-002 / REVIEW-N 第1项）
 *
 * 只把"能直接跑起来的最小文件集"复制到 dist-ice-standalone/：
 *   docs/ice-canyon-lab/index.html
 *   docs/assets/vendor/three.module.js
 *   docs/assets/GLTFLoader-BaXP2m-J.js
 *   docs/assets/karts/tiger-kart-final.glb   (仓库既有真实赛车模型，不新制资产、不扩图)
 *   tools/ice-standalone-serve.mjs
 *   README-STANDALONE.md
 *
 * 大二进制 dist 不入 git（仅本机验收包 + manifest 入库）。
 * 用法：node tools/build-ice-standalone.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '..');
const OUT = path.resolve(SRC, 'dist-ice-standalone');

const ENTRY = [
  'docs/ice-canyon-lab/index.html',
  'docs/assets/vendor/three.module.js',
  'docs/assets/GLTFLoader-BaXP2m-J.js',
  'docs/assets/karts/tiger-kart-final.glb',
  'tools/ice-standalone-serve.mjs',
];

/** 依赖闭包：递归跟随 ES module 的相对 import，避免"少一个 chunk 整页不执行"（本机实测踩过两次）。 */
function expandClosure(entries) {
  const seen = new Set();
  const queue = [...entries];
  const re = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    if (!/\.(m?js|html)$/i.test(rel)) continue;
    const abs = path.join(SRC, rel);
    if (!fs.existsSync(abs)) continue;
    const src = fs.readFileSync(abs, 'utf8');
    let m;
    while ((m = re.exec(src))) {
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
      if (!seen.has(dep) && fs.existsSync(path.join(SRC, dep))) queue.push(dep);
    }
  }
  return [...seen];
}

const FILES = expandClosure(ENTRY);

const README = `# 冰川峡谷小段 · 独立可驾驶验收包（AGO-WB-REAL-002 / REVIEW-N 第1项）

最终游戏使用版本：**无**（这是隔离验收包，未部署、未并入正式赛道/金币/存档）。

## 启动（本机，零依赖）

\`\`\`bash
cd dist-ice-standalone
node tools/ice-standalone-serve.mjs
# 浏览器打开 http://127.0.0.1:8787/docs/ice-canyon-lab/index.html?drive=1
\`\`\`

换端口：\`--port 9000\`。想用手机试：\`node tools/ice-standalone-serve.mjs --lan\`，手机与电脑同一 Wi-Fi，
用终端打印的 \`http://<局域网IP>:8787/...\` 打开。**默认只绑 127.0.0.1；本单未做公网部署。**

## 驾驶与触屏

- 电脑键盘：\`←\` / \`→\`（或 \`A\` / \`D\`）转向，自动前进。
- 手机触屏：**按住屏幕左半 = 左转，按住右半 = 右转，松开复位**；手指按在 HUD / 提示条上不触发转向（本次已修）。
- 撞击冰壁/冰锥只短暂减速，不会卡死；雪人奖励每圈每只只算一次（防重复刷取）。
- 分圈：第 1 圈正常 → 第 2 圈暴风雪 → 第 3 圈冰川道路，循环。

## 包内文件

| 文件 | 说明 |
| --- | --- |
| \`docs/ice-canyon-lab/index.html\` | 冰川小段页面（真实赛车 GLB + 固定跟随机位 + 分圈） |
| \`docs/assets/vendor/three.module.js\` | 仓库既有 Three.js（MIT） |
| \`docs/assets/GLTFLoader-BaXP2m-J.js\` | 仓库既有 GLTFLoader（依赖 BufferGeometryUtils，缺则整页不执行） |
| \`docs/assets/BufferGeometryUtils-B1nfbDRm.js\` | 仓库既有 GLTFLoader 依赖块 |
| \`docs/assets/karts/tiger-kart-final.glb\` | 仓库既有真实赛车模型（复用，未新制） |
| \`tools/ice-standalone-serve.mjs\` | 本机静态服务器（node:http，零依赖） |
| \`MANIFEST.json\` | 文件清单 + 大小 + SHA256 |

## 已知限制（如实标注，未验即 null）

- 真机 Safari / PWA 实机视觉与性能：**null**（本机无对应设备，未安装任何软件）。
- 本机浏览器为 headless Chromium + SwiftShader **软件渲染**，FPS 不代表真机 GPU 表现。
- 移动端分档按 UA/内存/核数自动选择，真机上是否走 \`low\` 未实机验证。
- 视觉验收仍待主管/老板；**视觉通过前不扩图**。
- 未复制原作者社会车辆机制，未接入正式金币/存档/赛道逻辑。
`;

function sha256(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

fs.rmSync(OUT, { recursive: true, force: true });
const manifest = { builtAt: new Date().toISOString(), root: 'dist-ice-standalone', files: [] };
for (const rel of FILES) {
  const from = path.join(SRC, rel);
  const to = path.join(OUT, rel);
  if (!fs.existsSync(from)) {
    console.error('缺少文件：' + rel);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  const st = fs.statSync(to);
  manifest.files.push({ path: rel, bytes: st.size, sha256: sha256(to) });
}
fs.writeFileSync(path.join(OUT, 'README-STANDALONE.md'), README, 'utf8');
manifest.files.push({
  path: 'README-STANDALONE.md',
  bytes: Buffer.byteLength(README),
  sha256: crypto.createHash('sha256').update(README, 'utf8').digest('hex'),
});
fs.writeFileSync(path.join(OUT, 'MANIFEST.json'), JSON.stringify(manifest, null, 2), 'utf8');
const total = manifest.files.reduce((a, f) => a + f.bytes, 0);
console.log('[build-ice-standalone] 输出：' + OUT);
console.log('[build-ice-standalone] 条目：' + manifest.files.length + '，总字节：' + total);
for (const f of manifest.files) console.log('  ' + f.bytes + '\t' + f.path);
