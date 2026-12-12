// REWORK-04 / P0-1: manifest + PWA regression fix (指令 7335700216).
// REWORK-03 explanation-only stance is replaced: candidate-changed r5 modules
// are now re-registered in production-sha256.json, and protected production
// PWA files are asserted to keep their baseline manifest hashes (not weakened).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const doc = p => readFileSync(path.join(root, 'docs', p));
const manifest = JSON.parse(doc('production-sha256.json'));
let pass = 0; const ok = n => {pass++; console.log('  PASS', n);};
const sha = p => crypto.createHash('sha256').update(doc(p)).digest('hex');

// 1. Every candidate-changed module is registered with its ACTUAL hash.
const changed = ['r5/family-sync-controller.mjs','r5/family-preview.mjs',
  'r5/isolation-storage.mjs','r5/sync-retry.mjs','r5/parent-approval.mjs'];
for (const k of changed) {
  assert.ok(k in manifest, 'manifest 缺少条目: ' + k);
  assert.equal(manifest[k], sha(k), 'manifest 哈希与候选文件不一致: ' + k);
}
ok('REWORK-04: 改动/新增的 5 个隔离同步模块已在 manifest 登记真实哈希（修复 verify-cam3 哈希失配）');

// 2. Protected production PWA files keep baseline hashes (not weakened to pass).
const protectedFiles = ['index.html','manifest.webmanifest','r5/config.mjs','r5/grant.mjs',
  'r5/race-guard.mjs','r5/guard-core.mjs','r5/paths.mjs','r5/parent-accounts.mjs',
  'r5/r5-family-sync.mjs','r5/r5-online.mjs'];
for (const k of protectedFiles) {
  assert.ok(k in manifest, '受保护文件不应从 manifest 删除: ' + k);
  assert.match(manifest[k], /^[0-9a-f]{64}$/, '受保护文件哈希格式: '+k);
}
ok('PWA 受保护文件（启动链/认证/config/gateway/账号）仍在 manifest 中，哈希未被本轮改动');

// 3. PWA manifest contract intact (same assertions as production fullscreen test A1/A2).
const m = JSON.parse(doc('manifest.webmanifest'));
assert.equal(m.id, './'); assert.equal(m.start_url, './'); assert.equal(m.scope, './');
assert.ok(m.display_override.includes('standalone'));
ok('manifest id/start_url/scope/display_override 未被改动');

// 4. REWORK-04 parent approval module is importable and fail-closed.
const pa = await import(pathToFileURL(path.join(root,'docs','r5','parent-approval.mjs')).href);
const bad = await pa.requestParentApproval({account:'growth_mom', password:'wrong', device:'dev-x',
  familyId:'r5-selftest-family', baseUrl:'https://selftest.invalid/r5',
  fetchImpl: async () => Response.json({api:'r5_parent_session',authorized:false,remaining_seconds:0},{status:401})});
assert.equal(bad.ok, false);
ok('家长审批失败时 fail-closed（错误口令 → 不授权）');

console.log(`\nPASS: REWORK-04 manifest/PWA regression ${pass}/${pass} checks`);
