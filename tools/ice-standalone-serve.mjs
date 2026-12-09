#!/usr/bin/env node
/**
 * 冰川峡谷小段 · 独立可驾驶入口本机启动器（AGO-WB-REAL-002 / REVIEW-N 第1项）
 *
 * 零第三方依赖，只用 node:http。默认只绑 127.0.0.1（本机可用）；
 * 手机要访问必须显式加 --lan 由使用者自行决定（本单不自行公开部署、不上公网）。
 *
 * 用法：
 *   node tools/ice-standalone-serve.mjs                 # 本机 http://127.0.0.1:8787
 *   node tools/ice-standalone-serve.mjs --port 9000
 *   node tools/ice-standalone-serve.mjs --lan           # 绑 0.0.0.0，打印同 Wi-Fi 手机可达地址
 *   node tools/ice-standalone-serve.mjs --root dist-ice-standalone
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const getArg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const PORT = Number(getArg('--port', process.env.ICE_PORT || 8787));
const LAN = argv.includes('--lan');
const ROOT = path.resolve(HERE, '..', getArg('--root', '.'));
const PAGE = '/docs/ice-canyon-lab/index.html?drive=1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8',
};

const server = http.createServer((req, res) => {
  let rel;
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    rel = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (rel === '/' || rel === '') rel = PAGE.replace('?drive=1', '');
  const abs = path.resolve(ROOT, '.' + rel);
  // 目录穿越保护：解析后必须仍在 ROOT 内
  if (!abs.startsWith(ROOT + path.sep) && abs !== ROOT) {
    res.writeHead(403).end('forbidden');
    return;
  }
  fs.stat(abs, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('not found: ' + rel);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(abs).pipe(res);
  });
});

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('[ice-standalone] 根目录：' + ROOT);
  console.log('[ice-standalone] 本机入口：http://127.0.0.1:' + PORT + PAGE);
  if (LAN) {
    console.log('[ice-standalone] 已按 --lan 绑定 0.0.0.0（局域网可达，仍非公网部署）：');
    for (const ip of lanAddresses()) console.log('               http://' + ip + ':' + PORT + PAGE);
    console.log('[ice-standalone] 手机需与电脑同一 Wi-Fi；iOS Safari 首次可能提示"不安全"，属局域网明文 HTTP 正常现象。');
  } else {
    console.log('[ice-standalone] 仅本机可访问。手机要试需自行加 --lan（本单未做公网部署）。');
  }
  console.log('[ice-standalone] 停止：Ctrl+C');
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.error('[ice-standalone] 端口 ' + PORT + ' 被占用，用 --port 换一个');
    process.exit(2);
  }
  console.error('[ice-standalone] 启动失败：' + e.message);
  process.exit(1);
});
