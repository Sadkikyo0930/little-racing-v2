#!/usr/bin/env node
/* 冰雪玩法原型 ICE-GP · 本地隔离试玩静态服务（仅 127.0.0.1，不监听 0.0.0.0、不部署）
 * 用法：node isolation/ice-gameplay-serve.mjs [--port 8099]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const pi = args.indexOf('--port');
const PORT = pi >= 0 ? Number(args[pi + 1]) : 8099;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.css': 'text/css', '.glb': 'model/gltf-binary' };

const srv = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(u.pathname);
    if (p === '/') p = '/docs/ice-gameplay-lab/index.html';
    const abs = path.resolve(ROOT, '.' + p);
    if (!abs.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(abs).pipe(res);
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
srv.listen(PORT, '127.0.0.1', () => {
  console.log('ICE-GP 隔离试玩（仅本机 127.0.0.1）: http://127.0.0.1:' + PORT + '/docs/ice-gameplay-lab/index.html');
  console.log('可加 ?tier=low|mid|high；Ctrl+C 停止。未部署、不接正式家庭、不写生产。');
});
