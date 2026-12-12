// RESUME-09-A / P0-1 — 正式入口受控门禁回归（隔离，直接调用真实模块，零外网）。
// 主管要求：测试必须直接调用真实 evaluateOfficialGate，而非复刻 gateOf。
// 做法：用 node:test mock.module 把 official-sync-gate.mjs 的三个同目录依赖替换为
//       内存 stub（避免触碰真实 storage/设备凭据），随后 import 真实 gate 模块并调用。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// RESUME-22: mock.module 只有 --experimental-test-module-mocks 下可用。未带旗标时以同一
// Node 二进制自重启（stdio 继承、退出码透传），使「node --test isolation/*.mjs」与直接
// 运行本文件都得到真实断言结果——不跳过、不降级为静态正则。
if (typeof mock.module !== 'function' && process.env.R9G_REEXEC !== '1') {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath,
    ['--experimental-test-module-mocks', fileURLToPath(import.meta.url)],
    { stdio: 'inherit', env: { ...process.env, R9G_REEXEC: '1' } });
  process.exit(r.status ?? 1);
}

const GATE_URL = '../docs/r5/official-sync-gate.mjs';
// Node ESM 解析要求被 import 的 specifier 文件真实存在；本测试仅临时创建占位，
// mock.module 随后覆盖其导出，运行结束即删除，不把占位写入候选分支。
const DEPS = ['family-sync-controller.mjs', 'isolation-storage.mjs', 'grant.mjs'];
const created = [];
for (const d of DEPS) {
  const p = new URL('./' + d, new URL(GATE_URL, import.meta.url));
  if (!existsSync(p)) { writeFileSync(p, '// temp test placeholder\n'); created.push(p); }
}
process.on('exit', () => { for (const p of created) { try { unlinkSync(p); } catch {} } });
// 必须在 import gate 之前注册 mock（stub 路径用 file URL，避免跨模块 specifier 不一致）。
mock.module(new URL('./family-sync-controller.mjs', new URL(GATE_URL, import.meta.url)).href, {
  namedExports: {
    createSyncController: (o) => ({__controller: true, expectedFamily: o.expectedFamily, baseUrl: o.baseUrl}),
    TEST_FAMILY: 'r5-selftest-family',
    PRODUCTION_FAMILY: 'little-growth-family-001',
  },
});
mock.module(new URL('./isolation-storage.mjs', new URL(GATE_URL, import.meta.url)).href, {
  namedExports: {previewStorage: {getItem: () => null, setItem: () => {}}},
});
mock.module(new URL('./grant.mjs', new URL(GATE_URL, import.meta.url)).href, {
  namedExports: {getDevice: () => 'injected-test-device'},
});

const gate = await import(GATE_URL);
const {evaluateOfficialGate, parseControlledBase, isControlledBaseUrl} = gate;

const ALLOW = {
  migration: 'r5.family-sync.migration-confirmed.v1',
  guardian: 'r5.family-sync.guardian-confirmed.v1',
};
function storage(over = {}) {
  const m = {[ALLOW.migration]: 'true', [ALLOW.guardian]: 'true', ...over};
  return {getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null), setItem: () => {}};
}
const baseOpts = (base) => ({
  storage: storage(), baseUrl: base, family: 'r5-selftest-family', deviceToken: 'tok',
});

test('R9G-1 parseControlledBase 严格匹配：合法隔离 base 通过', () => {
  assert.equal(parseControlledBase('http://127.0.0.1/r5').ok, true);
  assert.equal(parseControlledBase('http://localhost:8899/sync').ok, true);
  assert.equal(parseControlledBase('https://r5-isolated.example.invalid/r5').ok, true);
  assert.equal(parseControlledBase('https://r5-isolated.example.invalid/r5/x').ok, true);
});

test('R9G-2 恶意前缀主机（localhost.example.invalid / 127.0.0.1.evil）一律拒绝', () => {
  for (const b of [
    'http://localhost.example.invalid/r5',
    'http://127.0.0.1.example.invalid/r5',
    'http://127.0.0.1.evil.com/r5',
    'https://r5-isolated.example.invalid.evil.com/r5',
  ]) {
    const p = parseControlledBase(b);
    assert.equal(p.ok, false, b);
    assert.equal(p.reason, 'ORIGIN_OR_PATH_NOT_ALLOWLISTED', b);
  }
});

test('R9G-3 URL 解析失败一律拒绝（原缺陷：URLSafeHost catch 返回空串仍放过）', () => {
  for (const b of ['not-a-url', '%%%%', 'http://', '://bad', 'http://[::1']) {
    const p = parseControlledBase(b);
    assert.equal(p.ok, false, b);
    assert.equal(p.reason, 'BASE_PARSE_FAILED', b);
  }
});

test('R9G-4 拒绝 userinfo（凭证不得嵌入 URL）', () => {
  const p = parseControlledBase('http://user:pass@127.0.0.1/r5');
  assert.equal(p.ok, false);
  assert.equal(p.reason, 'USERINFO_FORBIDDEN');
});

test('R9G-5 路径越界：r5 白名单仅允许 /r5 及子路径，拒绝 /r5x /other', () => {
  assert.equal(parseControlledBase('https://r5-isolated.example.invalid/r5x').ok, false);
  assert.equal(parseControlledBase('https://r5-isolated.example.invalid/other').ok, false);
  assert.equal(parseControlledBase('https://r5-isolated.example.invalid').ok, false);
});

test('R9G-6 协议错位：https 白名单不接受 http 同主机', () => {
  assert.equal(parseControlledBase('http://r5-isolated.example.invalid/r5').ok, false);
});

test('R9G-7 生产网关域名显式拒绝', () => {
  const p = parseControlledBase('https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5');
  assert.equal(p.ok, false);
  assert.equal(p.reason, 'PRODUCTION_GATEWAY_FORBIDDEN');
});

test('R9G-8 直接调用真实 evaluateOfficialGate：合法 base 且四项授权齐备才开门', () => {
  const open = evaluateOfficialGate(baseOpts('http://127.0.0.1/r5'));
  assert.equal(open.ok, true, JSON.stringify(open.checks));
  assert.equal(open.reason, 'GATE_OPEN_ISOLATED_ONLY');
  assert.equal(open.parsed.host, '127.0.0.1');
  // 恶意前缀 base：真实 gate 必须关闭，且 controlledBase=false、reason 可追溯。
  const shut = evaluateOfficialGate(baseOpts('http://localhost.example.invalid/r5'));
  assert.equal(shut.ok, false);
  assert.equal(shut.checks.controlledBase, false);
  assert.equal(shut.baseReason, 'ORIGIN_OR_PATH_NOT_ALLOWLISTED');
  // 解析失败 base：真实 gate 必须关闭（不再静默放过）。
  const bad = evaluateOfficialGate(baseOpts('not-a-url'));
  assert.equal(bad.ok, false);
  assert.equal(bad.baseReason, 'BASE_PARSE_FAILED');
});

test('R9G-9 真实 gate fail-closed 覆盖：缺任一授权 / 生产家庭 / 无令牌 / userinfo', () => {
  assert.equal(evaluateOfficialGate({...baseOpts('http://127.0.0.1/r5'),
    storage: storage({[ALLOW.migration]: 'false'})}).ok, false);
  assert.equal(evaluateOfficialGate({...baseOpts('http://127.0.0.1/r5'),
    storage: storage({[ALLOW.guardian]: 'false'})}).ok, false);
  assert.equal(evaluateOfficialGate({...baseOpts('http://127.0.0.1/r5'),
    family: 'little-growth-family-001'}).ok, false);
  assert.equal(evaluateOfficialGate({...baseOpts('http://127.0.0.1/r5'),
    deviceToken: ''}).ok, false);
  assert.equal(evaluateOfficialGate(baseOpts('http://u:p@127.0.0.1/r5')).ok, false);
});

test('R9G-10 跨源重定向拒绝：origin 必须逐项相等（不靠字符串前缀）', () => {
  // 规则内联复述被测契约：解析后比较 origin；base origin=http://127.0.0.1
  const baseOrigin = new URL('http://127.0.0.1/r5').origin;
  const badOrigin = new URL('http://127.0.0.1.evil.com/r5').origin;
  const hostOnly = new URL('http://localhost.example.invalid/r5').origin;
  assert.notEqual(baseOrigin, badOrigin);
  assert.notEqual(baseOrigin, hostOnly);
  assert.equal(isControlledBaseUrl('http://127.0.0.1/r5'), true);
  assert.equal(isControlledBaseUrl('http://127.0.0.1.evil.com/r5'), false);
  // 源码静态证据：不得再用 startsWith 判定 base 白名单。
  const src = readFileSync(new URL(GATE_URL, import.meta.url), 'utf8');
  assert.doesNotMatch(src, /CONTROLLED_BASES\.some\(b => base\.startsWith/);
  assert.match(src, /new URL\(base\)/);
});

console.log('\nR9-GATE-TESTS-DONE');
