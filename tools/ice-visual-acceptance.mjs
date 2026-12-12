#!/usr/bin/env node
/**
 * AGO-WB-REAL-002 / REVIEW-H / P1 — 冰川小段「可复跑视觉验收脚本 + 明确启动方式」
 * 响应 SUPERVISOR REVIEW-H 7480391627：「冰川缺浏览器则提交可复跑视觉验收脚本及明确启动方式，先不扩图」。
 *
 * 本机无浏览器/录屏/真机（已核查 chrome/edge/firefox/playwright/puppeteer/ffmpeg 均不可用），
 * 按安全边界不安装软件 → 截图/视频/真机性能证据 = null（如实）。
 * 本脚本提供：(1) 纯 Node 的静态渲染契约校验（可复跑，不依赖浏览器）；
 *             (2) 本地静态服务启动器 + 明确启动方式，供有浏览器的主管/老板独立视觉验收；
 *             (3) 结构化验收清单与证据字段（未验收前 null，不伪造）。
 *
 * 用法：
 *   node tools/ice-visual-acceptance.mjs check        # 静态渲染契约校验（本机可跑）
 *   node tools/ice-visual-acceptance.mjs serve        # 启动本地静态服务（127.0.0.1:0，打印 URL）
 *   node tools/ice-visual-acceptance.mjs checklist    # 打印视觉验收清单 + 启动方式
 * 服务启动后在有 WebGL 的浏览器打开打印的 URL/ice-canyon-lab/index.html，按 checklist 逐项确认。
 * 不部署公网、不写生产数据、不扩图、不安装软件。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const ENTRY = path.join(DOCS, 'ice-canyon-lab', 'index.html');
const VENDOR = path.join(DOCS, 'assets', 'vendor', 'three.module.js');
const CORE = path.join(DOCS, 'assets', 'vendor', 'three.core.js');

const CHECKS = {
  '入口存在': () => fs.existsSync(ENTRY),
  '本地 three vendor 存在（不重复入库）': () => fs.existsSync(VENDOR),
  'three core 依赖存在': () => fs.existsSync(CORE),
  'importmap 指向本地 three': () => /"three"\s*:\s*"\.\.\/assets\/vendor\/three\.module\.js"/.test(fs.readFileSync(ENTRY, 'utf8')),
  'WebGLRenderer 启动': () => /new T\.WebGLRenderer\(/.test(fs.readFileSync(ENTRY, 'utf8')),
  '冰壁透光/裂纹': () => /transmission:/.test(fs.readFileSync(ENTRY, 'utf8')) && /crackNormal/.test(fs.readFileSync(ENTRY, 'utf8')),
  'PBR 环境光 + 积雪': () => /PMREMGenerator|scene\.environment/.test(fs.readFileSync(ENTRY, 'utf8')) && /snowMat|0xeaf6ff/.test(fs.readFileSync(ENTRY, 'utf8')),
  '冰湖倒影 + 冷暖光': () => /lakeMat|ice-lake/.test(fs.readFileSync(ENTRY, 'utf8')) && /DirectionalLight\(0xffd7a3|HemisphereLight/.test(fs.readFileSync(ENTRY, 'utf8')),
  '移动端分档 + 性能 HUD': () => /pickTier\(\)/.test(fs.readFileSync(ENTRY, 'utf8')) && /renderer\.info\.render/.test(fs.readFileSync(ENTRY, 'utf8')),
  '隔离边界（无 fetch/生产网关/存档写入）': () => {
    const s = fs.readFileSync(ENTRY, 'utf8');
    return !/fetch\(|localStorage|normal-goose|tcloudbase|api\.github/.test(s);
  },
  '视觉证据如实为 null': () => /screenshot:\s*null/.test(fs.readFileSync(ENTRY, 'utf8')) && /video:\s*null/.test(fs.readFileSync(ENTRY, 'utf8')),
};

function check() {
  let pass = 0, fail = 0;
  for (const [name, fn] of Object.entries(CHECKS)) {
    let ok = false; try { ok = fn(); } catch { ok = false; }
    console.log((ok ? 'PASS ' : 'FAIL ') + name);
    ok ? pass++ : fail++;
  }
  console.log(`\n静态渲染契约：${pass} PASS / ${fail} FAIL（静态契约不含视觉；真实浏览器证据见 tools/ice-browser-evidence.mjs 与 evidence/，真机=null）`);
  process.exitCode = fail ? 1 : 0;
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '') || 'ice-canyon-lab/index.html';
    const file = path.resolve(DOCS, rel);
    if (!file.startsWith(DOCS + path.sep)) { res.writeHead(403); return res.end('DENIED'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('NOT_FOUND'); }
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  server.listen(0, '127.0.0.1', () => {
    const port = server.address().port;
    console.log('VISUAL_URL=http://127.0.0.1:' + port + '/ice-canyon-lab/index.html');
    console.log('服务仅绑定 127.0.0.1，Ctrl+C 结束；不部署公网。');
  });
}

function checklist() {
  console.log(`【冰川峡谷小段 · 可复跑视觉验收清单（REVIEW-H）】
启动方式（有 WebGL 浏览器）：
  1) cd <racing 候选工作树>
  2) node tools/ice-visual-acceptance.mjs serve   # 打印 VISUAL_URL
  3) 浏览器打开 VISUAL_URL，等待首帧（HUD 显示 FPS/draw/tri）
  4) 逐项确认下列视觉点，记录截图/视频：
     [ ] 冰壁呈半透明透光、表面可见裂纹
     [ ] PBR 环境光与积雪可见
     [ ] 冰湖近似倒影、冷暖光照对比
     [ ] 拖动平移/缩放正常，小段可通行无穿模
     [ ] HUD FPS/draw/tri 在移动端预算内（low/mid/high 三档）
     [ ] 无网络请求、无生产数据写入（DevTools Network 空）
  5) 视觉通过前不扩完整赛道/地图；通过后由主管/老板裁定。
证据字段（本机不可得，如实 null，不伪造）：
  screenshot=null  video=null  realDevice=null
  原因：本机无浏览器/录屏/真机工具，按安全边界不安装、不扩权。
本机可跑：node tools/ice-visual-acceptance.mjs check（静态渲染契约校验）`);
}

const cmd = process.argv[2] || 'check';
if (cmd === 'check') check();
else if (cmd === 'serve') serve();
else if (cmd === 'checklist') checklist();
else { console.error('用法: check | serve | checklist'); process.exitCode = 2; }
