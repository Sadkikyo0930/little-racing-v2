/* 冰雪玩法原型 ICE-GP · 静态契约（不跑浏览器）：隔离边界 / 冻结区只读 / 无外发 / 预算 / 规则常量 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GP, SURFACES, ICICLES, SNOWMEN, PHASES, phaseForLap, surfaceAt, physicsMods } from '../docs/ice-gameplay-lab/js/gameplay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const LAB = 'docs/ice-gameplay-lab';
const html = read(LAB + '/index.html');
const main = read(LAB + '/js/main.mjs');
const rules = read(LAB + '/js/gameplay.mjs');
const design = read(LAB + '/DESIGN.md');

test('页面只引用本地 vendor three + 本地模块，无 CDN/外链', () => {
  assert.match(html, /"three":"\.\.\/assets\/vendor\/three\.module\.js"/);
  assert.match(html, /import '\.\/js\/main\.mjs'/);
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/assets/vendor/three.module.js')));
  assert.ok(!/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org[^"']*/g, '')), '页面无外部 URL');
  for (const [name, src] of [['main.mjs', main], ['gameplay.mjs', rules]]) {
    assert.ok(!/https?:\/\//.test(src), name + ' 无外部 URL');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/.test(src), name + ' 无网络请求');
    assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(src), name + ' 无本地/会话存储写入');
  }
});

test('玩法规则模块纯逻辑：无 Three/DOM/随机/时间/网络依赖', () => {
  assert.ok(!/\bfrom\s+['"]three['"]|document\.|window\./.test(rules));
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now/.test(rules));
  assert.ok(!/fetch\s*\(|XMLHttpRequest/.test(rules));
});

test('复用冻结 ICE-V1：只读 import ../ice-v1/js/*，不改其文件', () => {
  const imports = [...main.matchAll(/from\s+'\.\.\/\.\.\/ice-v1\/js\/([a-z]+\.mjs)'/g)].map(m => m[1]);
  for (const f of ['config.mjs', 'track.mjs', 'terrain.mjs', 'materials.mjs', 'decor.mjs', 'fx.mjs', 'vehicle.mjs', 'camera.mjs']) {
    assert.ok(imports.includes(f), '应复用 ' + f);
  }
  /* 实验室文件里不得出现写入 ice-v1 的行为（无 fs/无写入 API） */
  assert.ok(!/writeFile|appendFile|createWriteStream/.test(main + rules));
  /* 冻结区元数据仍在且未批准扩建 */
  const frozen = JSON.parse(read('docs/ice-v1/FROZEN-A-ZONE.json'));
  assert.equal(frozen.frozenZone, 'A');
  assert.equal(frozen.expansionApproved, false);
  assert.equal(frozen.trackLengthM, GP.trackLength);
});

test('不复制社会车辆机制 / 不接生产 / 不触正式存档', () => {
  assert.ok(!/social|对手车|排行榜|leaderboard|multiplayer/i.test(main + rules));
  assert.ok(!/r5\/v1|\/r5\/|supabase|cloudbase|tcloudbase|\.functions\/|workbuddy/i.test(main + rules + html));
  assert.ok(!/tiger-kart|\.glb/.test(main), '玩家为程序化雪球，未加载正式车模/不依赖额外资产');
  assert.match(main, /expansionApproved:\s*false/);
  assert.match(html, /未扩图.*未部署.*不接正式家庭/);
});

test('P1 规则常量与工单一致', () => {
  assert.equal(GP.icicle.lead, 1.6, '预警 1.6s');
  assert.equal(GP.slow.keep, 0.62, '命中保留 62% 速度');
  assert.equal(GP.slow.time, 0.8, '减速 0.8s');
  assert.equal(GP.gripFloor, 0.34, '抓地下限 0.34');
  assert.equal(GP.baseRadius, 0.55);
  assert.equal(GP.maxRadius, 1.0);
  assert.equal(ICICLES.length, 6);
  assert.equal(SNOWMEN.length, 4);
  assert.deepEqual(PHASES.map(p => p.id), ['normal', 'blizzard', 'glacier']);
  for (const ic of ICICLES) assert.equal(surfaceAt(ic.s).kind, 'ice');
  for (const sm of SNOWMEN) assert.notEqual(surfaceAt(sm.s).kind, 'ice');
  for (const p of PHASES) assert.ok(p.gripMul >= 0.86 && p.gripMul <= 1);
  assert.ok(physicsMods(190, 1, false).grip >= 0.34);
  assert.ok(physicsMods(84, 3, false).surface.glacierPatch, '冰川改道封冻原压实雪段');
});

test('HUD/玩法要素在页面上齐备：圈/阶段/抓地/雪球/雪人奖励/预警', () => {
  for (const id of ['id="lap"', 'id="phase"', 'id="grip"', 'id="rad"', 'id="score"', 'id="surf"', 'id="warn"']) {
    assert.ok(html.includes(id), '缺少 HUD ' + id);
  }
  assert.match(html, /冰锥预警/);
});

test('复用手机三档性能：页面使用 pickTier，低档仍开启体量可控对象', () => {
  assert.match(main, /pickTier\(Q,\s*innerWidth,\s*innerHeight,\s*navigator\.userAgent\)/);
  assert.match(main, /TIER\.shadow|TIER\.powder|TIER\.transmission/);
  assert.match(main, /new THREE\.SphereGeometry\(1, 28, 18\)/);
});

test('增量源码体积预算（不含 vendor three；仅新增玩法层与测试脚本）', () => {
  const files = [LAB + '/index.html', LAB + '/js/main.mjs', LAB + '/js/gameplay.mjs', LAB + '/DESIGN.md',
    'tests/ice-gameplay-rules.test.mjs', 'tests/ice-gameplay-contract.test.mjs', 'isolation/ice-gameplay-e2e.mjs', 'isolation/ice-gameplay-serve.mjs'];
  let bytes = 0;
  for (const f of files) { const p = path.join(ROOT, f); assert.ok(fs.existsSync(p), '缺文件 ' + f); bytes += fs.statSync(p).size; }
  assert.ok(bytes < 120 * 1024, '源码增量 < 120 KB，实际 ' + bytes);
});

test('证据文件存在且为 PNG（4 张）；证据 JSON 13/13 通过（若已生成）', () => {
  const dir = path.join(ROOT, 'evidence/ice-gameplay');
  const pngs = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.png')) : [];
  assert.equal(pngs.length, 4, '4 张截图');
  for (const f of pngs) {
    const b = fs.readFileSync(path.join(dir, f));
    assert.ok(b.length > 50000 && b[0] === 0x89 && b[1] === 0x50, f + ' 是有效 PNG');
  }
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'ice-gameplay-e2e.json'), 'utf8'));
  assert.equal(j.summary.pass, j.summary.total);
  assert.equal(j.summary.total, 13);
  assert.equal(j.errors.length, 0);
  assert.equal(j.perf.tier, 'low');
});
