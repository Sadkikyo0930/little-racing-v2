// REWORK-07 / P0-1: verifySession 不得人工构造 ok:true；授权必须绑定真实服务端回执。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const ROOT = 'E:/塔防/.workbuddy/tmp/env_cand/docs/r5';
const src = readFileSync(ROOT + '/family-preview.mjs', 'utf8');
let pass = 0; const ok = n => { pass++; console.log('  PASS', n); };

// 1. 旧的人工构造 ok:true 路径必须消失
assert.ok(!/verifySession:\s*\(\)\s*=>\s*\(\{\s*ok:\s*true/.test(src),
  '不得人工构造 ok:true 的 verifySession');
assert.ok(!/remaining_seconds:\s*60/.test(src), '不得硬编码 remaining_seconds=60');
ok('no fabricated ok:true / hardcoded remaining_seconds');

// 2. 绑定真实服务端回执 __liveVerify
assert.match(src, /__liveVerify/, 'token 必须携带真实服务端 verify 回执');
assert.match(src, /const live = await sessionChecker\(\)\(approval\.token\.sessionId\)/,
  'replay 前必须实时查服务端');
assert.match(src, /Number\(live\.remaining_seconds\)\s*>\s*0/, '必须校验真实 remaining_seconds>0');
ok('bound to real gateway session verify result');

// 3. 缺回执 fail-closed
assert.match(src, /verifySession:\s*\(\)\s*=>\s*bound\s*\?\s*live\s*:\s*\{\s*ok:\s*false\s*\}/,
  '无真实回执时 verifySession 必须 ok:false');
ok('fail-closed when no live gateway receipt');

// 4. 功能安全：字段逐项绑定
assert.match(src, /live\.device === deviceToken/, '设备绑定');
assert.match(src, /live\.familyId === FAMILY_ID/, '家庭绑定');
assert.match(src, /live\.account === t\?\.account/, '账号绑定');
assert.match(src, /live\.operation === t\?\.operation/, '操作绑定');
ok('device/family/account/operation all bound to live receipt');

console.log(`\nPASS: REWORK-07 P0-1 approval binding ${pass}/${pass}`);
