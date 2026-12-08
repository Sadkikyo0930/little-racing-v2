/**
 * AGO-WB-REAL-002 REVIEW-K 第2项：赛车真实独立进程重启 / 三设备余额权益 / 旧档备份恢复 /
 * 冲突终态与重复扣款。子进程各自启动真实网关并写同一临时 stateFile，父进程只读回结果。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { atomicWriteState } from '../docs/r5/racing-persistent-state.mjs';

const CHILD = path.resolve('tools/reviewk-racing-child.mjs');
function run(phase, stateFile) {
  const r = spawnSync(process.execPath, [CHILD], { encoding: 'utf8', timeout: 30000,
    env: { ...process.env, REVIEWK_PHASE: phase, REVIEWK_STATE_FILE: stateFile } });
  assert.equal(r.status, 0, phase + ' exit=' + r.status + ' stderr=' + r.stderr.slice(0, 600));
  const line = (r.stdout || '').split('\n').find(x => x.startsWith('REVIEWK_CHILD='));
  assert.ok(line, phase + ' no child result: ' + (r.stdout || '').slice(0, 300));
  return JSON.parse(line.slice('REVIEWK_CHILD='.length));
}
function tmpState() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reviewk-racing-')), 'gateway-state.json');
}

test('RK-P1 独立进程真实启动→原子落盘→新进程恢复，冲突/重放零入账', () => {
  const sf = tmpState();
  const a = run('phase1', sf);
  assert.equal(a.applied, 1);
  assert.equal(a.balance, 1100);
  assert.ok(fs.existsSync(sf));
  const disk = JSON.parse(fs.readFileSync(sf, 'utf8'));
  assert.equal(disk.balance, 1100, '磁盘余额权威');
  const b = run('phase2', sf);
  assert.equal(b.conflictApplied, 0, '改 payload 冲突零入账');
  assert.equal(b.replayApplied, 0, '原始重放幂等零入账');
  assert.equal(b.balance, 1100, '跨进程余额不重复变动');
  assert.deepEqual(Object.values(b.devices), [1100, 1100, 1100], '三设备余额权益一致');
});

test('RK-P2 旧档备份恢复：旧 ledger（无裁定索引）重放不重复入账', () => {
  const sf = tmpState();
  atomicWriteState(sf, {
    ledger: [['legacy-proc-1', '{"coin_delta":200,"kind":"race_reward","vehicle":null,"payload":{"txId":"legacy-proc-1","reason":"比赛奖励"}}']],
    balance: 1200, revision: 3, owned: {},
  });
  const r = run('legacy', sf);
  assert.equal(r.replayApplied, 0, '旧 id 重放零入账');
  assert.equal(r.balance, 1200, '旧档恢复余额不变');
});

test('RK-P3 崩溃半截临时文件不损坏权威状态（原子 rename 边界）', () => {
  const sf = tmpState();
  run('phase1', sf);
  fs.writeFileSync(sf + '.tmp.stale', '{"balance":0');
  const before = fs.readFileSync(sf, 'utf8');
  const b = run('phase2', sf);
  assert.equal(b.balance, 1100);
  assert.equal(JSON.parse(fs.readFileSync(sf, 'utf8')).balance, 1100, '权威文件不被半截 tmp 污染');
});
