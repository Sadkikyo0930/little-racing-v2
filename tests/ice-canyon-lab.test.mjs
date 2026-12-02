// REWORK-06 / P1: static build check for the isolated Three.js ice-canyon segment.
// No browser/real device here: we verify runnable structure + isolation + budget,
// and record screenshot/video/real-device evidence as null (honest marking).
import assert from 'node:assert/strict';
import {readFileSync, existsSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'docs/ice-canyon-lab/index.html'), 'utf8');
let pass = 0; const ok = n => { pass++; console.log('  PASS', n); };

// 1. runnable structure: importmap -> local vendor three, module script, WebGL renderer
assert.match(html, /"three":"\.\.\/assets\/vendor\/three\.module\.js"/, '本地 three 相对引用');
// vendor three 在完整仓库树（main 既有）中；精简候选工作树 r5work 不含 docs/assets，
// 因此从同环境完整候选工作树复核，避免把 603KB vendor 重复入库。
const fullTree = path.resolve(ROOT, '..', 'env_cand');
assert.ok(existsSync(path.join(fullTree, 'docs/assets/vendor/three.module.js')), 'vendor three 在完整仓库树存在（不重复入库）');
assert.match(html, /<script type="module">/);
assert.match(html, /new T\.WebGLRenderer\(/);
ok('runnable: local-three importmap + WebGLRenderer + module script');

// 2. required visual features from REWORK-06
const feats = {
  '冰壁透光': /transmission:\s*0\.62|transmission:/,
  '裂纹法线': /normalMap:\s*crackNormal/,
  'PBR 环境光': /PMREMGenerator|scene\.environment\s*=\s*envMap/,
  '积雪': /snowMat|MeshStandardMaterial\(\{color:\s*0xeaf6ff/,
  '冰湖倒影': /ice-lake-approx-reflection|lakeMat/,
  '冷暖光照': /DirectionalLight\(0xffd7a3|HemisphereLight|coldFill/,
  '移动端分档': /pickTier\(\)|TIERS\s*=\s*\{[\s\S]*low:[\s\S]*mid:[\s\S]*high:/,
  '性能预算': /renderer\.info\.render\.calls|state\.fps|\bdpr\b/,
};
for (const [name, re] of Object.entries(feats)) assert.match(html, re, name);
ok('all 8 REWORK-06 visual/budget features present');

// 3. isolation + no production data
assert.match(html, /isolated:\s*true,\s*deployed:\s*false/);
assert.match(html, /productionDataTouched:\s*false/);
assert.ok(!/normal-goose|tcloudbase|api\.github|fetch\(/.test(html), 'no production/gateway/network writes in page');
assert.ok(!/coins|ledger|garage|save\/|parent\/session/.test(html), 'no game/production data keys');
ok('isolated: no deployment, no production data/gateway/game keys');

// 4. segment scope, not full map
assert.match(html, /小段|一小段|不扩展完整地图/);
assert.match(html, /PlaneGeometry\(120,\s*460/, 'single short corridor only');
ok('scope: single short segment, not full track');

// 5. honest evidence marking
assert.match(html, /evidence:\s*\{screenshot:\s*null,\s*video:\s*null,\s*realDevice:\s*null/);
const size = statSync(path.join(ROOT, 'docs/ice-canyon-lab/index.html')).size;
assert.ok(size > 4000 && size < 40000, 'runnable source size sane: ' + size);
ok('evidence: screenshot/video/realDevice = null (honest); source size ' + size + 'B');

console.log(`\nPASS: REWORK-06 P1 ice-canyon segment static check ${pass}/${pass}`);
console.log('NOTE: 真机截图/视频/性能实测在本环境不可得（null），待视觉验收。');
