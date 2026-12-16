/**
 * AGO-WB-REAL-002 / REVIEW-L 第3项 — 赛车隔离网关子进程。
 *
 * 为什么必须是独立进程：验收要证明「服务端进程重启」后余额/权益/裁定仍在、
 * 同 event_id 零重复入账。同一进程内 new 一个实例只能证明内存对象可重建，
 * 不能证明进程重启。本子进程用真实 docs/r5/isolated-shared-gateway.mjs
 * + stateFile 原子落盘，父进程 kill 后再拉起 = 真实重启。
 *
 * 安全边界：只绑 127.0.0.1，只接 TEST_FAMILY 绑定设备，不写生产。
 * 参数：--port / --state / --coins / --delay
 *   --delay：REVIEW-P 7539068303 用，给网关应答加固定延迟，用于制造「同步仍在进行中」的窗口，
 *            以验证第二笔交易在 in-flight 期间不会被丢弃/重复入账。仅测试侧参数。
 */
import { createSharedGateway } from '../docs/r5/isolated-shared-gateway.mjs';

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};

const port = Number(arg('port', 0));
const stateFile = arg('state', '');
const coins = Number(arg('coins', 5000));
const delayMs = Number(arg('delay', 0));
/* REVIEW-RF：--cas strict 只在三设备断线重放证据里显式开启，用来验证客户端
   「REVISION_CONFLICT → 重新 GET → 重试」路径；默认 '' = off，其余用例行为不变。 */
const cas = arg('cas', '');
/* CONFLICT-CAS（2026-12-12）：--patch union 才让服务端保存客户端 patch 里的其它字段；
   默认 '' = off，save() 不多任何键，其余用例逐字节不变。 */
const patch = arg('patch', '');
/* 仅测试侧：预置服务端字段（JSON），用于「已有剧情进度 + 两端各自新增」的并集验证。 */
let initialFields = null;
try { const rawF = arg('fields', ''); if (rawF) initialFields = JSON.parse(rawF); } catch { initialFields = null; }

const gw = createSharedGateway({
  port, host: '127.0.0.1', initialCoins: coins,
  stateFile: stateFile || null,
  delayMs: Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0,
  expectedRevisionMode: cas === 'strict' ? 'strict' : 'off',
  patchMode: patch === 'union' ? 'union' : 'off',
  initialFields,
});

const actual = await gw.listen();
// 父进程只认这一行 JSON，避免解析日志噪声。
process.stdout.write(JSON.stringify({ ready: true, port: actual, pid: process.pid, cas: gw.expectedRevisionMode }) + '\n');

async function shutdown() {
  try { await gw.close(); } catch { /* ignore */ }
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
