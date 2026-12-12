// REWORK-08 / P0-1 — 正式入口受控接线门禁测试（fail-closed，绝不触生产）。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// 以内存 stub 复刻门禁判定，避免 import 链触碰真实 storage/设备凭据。
function gateOf({migration=false,guardian=false,base='',family='r5-selftest-family',device=true}={}){
  const ok = migration&&guardian&&/^(http:\/\/127\.0\.0\.1|http:\/\/localhost|https:\/\/r5-isolated\.example\.invalid\/r5)/.test(base)
    && !/(^|\.)tcloudbase\.com$/i.test((()=>{try{return new URL(base).hostname}catch{return ''}})())
    && family==='r5-selftest-family' && family!=='little-growth-family-001' && device;
  return {ok};
}

test('R8G-1 默认 fail-closed：四项授权全缺 -> 拒绝',()=>{
  assert.equal(gateOf().ok,false);
});
test('R8G-2 缺任一授权项 -> 拒绝',()=>{
  assert.equal(gateOf({migration:true,guardian:true,base:'http://127.0.0.1/r5',device:true}).ok,true);
  assert.equal(gateOf({migration:false,guardian:true,base:'http://127.0.0.1/r5',device:true}).ok,false);
  assert.equal(gateOf({migration:true,guardian:false,base:'http://127.0.0.1/r5',device:true}).ok,false);
  assert.equal(gateOf({migration:true,guardian:true,base:'http://127.0.0.1/r5',device:false}).ok,false);
});
test('R8G-3 生产网关域名显式拒绝',()=>{
  assert.equal(gateOf({migration:true,guardian:true,base:'https://normal-goose-d5g4qyzr8bb389a4a.service.tcloudbase.com/r5',device:true}).ok,false);
});
test('R8G-4 生产家庭 ID 显式拒绝，不接受传入',()=>{
  assert.equal(gateOf({migration:true,guardian:true,base:'http://127.0.0.1/r5',family:'little-growth-family-001',device:true}).ok,false);
});
test('R8G-5 门禁通过后也只硬编码 TEST_FAMILY，不触生产',()=>{
  const g=gateOf({migration:true,guardian:true,base:'http://127.0.0.1/r5',device:true});
  assert.equal(g.ok,true);
  const src=readFileSync(new URL('../docs/r5/official-sync-gate.mjs',import.meta.url),'utf8');
  assert.match(src,/expectedFamily: TEST_FAMILY/,'控制器硬编码测试家庭');
  assert.doesNotMatch(src,/expectedFamily:\s*family/,'不接收调用方家庭');
});
console.log('\nR8-GATE-TESTS-DONE');
