#!/usr/bin/env node
/** 只读：解析 tiger-kart-final.glb 的节点名与局部包围盒，判定车体长轴（模型朝向）与是否有前轮 pivot */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('C:/Users/Administrator/AppData/Local/npm-cache/_npx/bbb8a2c4738e2b0c/package.json');
const { chromium } = require('playwright');
const ROOT = path.resolve('E:/塔防/.workbuddy/tmp/r33_ice');
const PORT = 8792;
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.glb':'model/gltf-binary'};
const server = http.createServer((req, res) => {
  const fp = path.join(ROOT, decodeURIComponent(new URL(req.url,'http://x').pathname));
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, {'content-type': MIME[path.extname(fp)] || 'application/octet-stream'});
  fs.createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));
const browser = await chromium.launch({executablePath: 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1148/chrome-win/chrome.exe'});
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${PORT}/docs/ice-canyon-lab/index.html`, { waitUntil: 'load' });

const out = await page.evaluate(async () => {
  const T = await import('/docs/assets/vendor/three.module.js');
  const { t: GLTFLoader } = await import('/docs/assets/GLTFLoader-BaXP2m-J.js');
  const g = await new GLTFLoader().loadAsync('/docs/assets/karts/tiger-kart-final.glb');
  const root = g.scene;
  root.updateMatrixWorld(true);
  const bb = new T.Box3().setFromObject(root);
  const size = bb.getSize(new T.Vector3()), ctr = bb.getCenter(new T.Vector3());
  const names = [];
  root.traverse(n => names.push({ name: n.name, type: n.type, pos: n.position.toArray().map(v => +v.toFixed(3)) }));
  const wheelish = names.filter(n => /wheel|tyre|tire|pivot|steer|front|rear|rim|hub/i.test(n.name));
  // 每个 mesh 的骨骼/网格局部包围盒，找长轴
  const meshes = [];
  root.traverse(n => { if (n.isMesh) { const b = new T.Box3().setFromObject(n); const s = b.getSize(new T.Vector3());
    meshes.push({ name: n.name, size: s.toArray().map(v => +v.toFixed(2)) }); } });
  return { size: size.toArray().map(v => +v.toFixed(3)), center: ctr.toArray().map(v => +v.toFixed(3)),
    nodeCount: names.length, nodes: names.slice(0, 60), wheelish, meshes: meshes.slice(0, 40) };
});
console.log(JSON.stringify(out, null, 1));
await browser.close(); server.close();
